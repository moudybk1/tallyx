// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./TapeOutCircuitAdapter.sol";

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
}

/// @title TallyProtocol (V4)
/// @notice Invoice factoring vault on X Layer whose advance rate is decided by a TapeOut circuit.
/// @dev V4 changes against V3:
///      1. CreditPolicyGate: the circuit now decides HOW MUCH is advanced (70 / 80 / 90 % or nothing) from the
///         client's on-chain repayment record, not only whether six safety flags are all true.
///      2. Real TapeOut ABI (eval(uint256,bytes)) behind a pinned adapter; swapping the adapter after the first
///         LP deposit is time-locked for 7 days and can be frozen forever.
///      3. Client credit lines are always enforced (no switch): a supplier cannot draw against an unvetted
///         client wallet it controls.
///      4. Proof of document access: only keccak256(sha256(pdf)) is public; the client must submit sha256(pdf),
///         which it can only get by decrypting the invoice (or from the supplier).
///      5. Overdue principal can be flagged by anyone the second it is late and leaves the share price at once,
///         so informed LPs cannot exit at a stale price during the 30-day grace period.
///      6. A written-off invoice can still be paid later; the money goes to LPs as a recovery.
contract TallyProtocol {
    // -------------------------------------------------------------------------
    // FINANCIAL & RISK CONSTANTS
    // -------------------------------------------------------------------------
    uint256 public constant BPS = 10_000;
    uint256 public constant ADVANCE_TIER1_BPS = 7_000; // circuit tier 1
    uint256 public constant ADVANCE_TIER2_BPS = 8_000; // circuit tier 2
    uint256 public constant ADVANCE_TIER3_BPS = 9_000; // circuit tier 3 (ceiling)
    uint256 public constant LP_YIELD_TIER1_BPS = 150; // 1.50% LP yield for tenor <= 30 days
    uint256 public constant LP_YIELD_TIER2_BPS = 280; // 2.80% LP yield for tenor 31..60 days
    uint256 public constant PROTOCOL_FEE_BPS = 50; // 0.50% protocol fee
    uint256 public constant LATE_PENALTY_PER_DAY_BPS = 20; // 0.20%/day, taken from the supplier reserve
    uint256 public constant MAX_UTILIZATION_BPS = 8_500; // 85% max deployed share of vault assets
    uint256 public constant CONCENTRATION_CAP_BPS = 2_500; // one client above 25% of vault assets = risk flag

    uint256 public constant TIER1_MAX_TENOR = 30 days;
    uint256 public constant MAX_TENOR_SECONDS = 60 days;
    uint256 public constant DEFAULT_GRACE_PERIOD = 30 days;
    uint256 public constant CIRCUIT_TIMELOCK = 7 days;
    uint256 private constant VIRTUAL_OFFSET = 1e6; // ERC-4626 first-depositor inflation guard

    // CreditPolicyGate verdict codes (3 bits)
    uint8 public constant VERDICT_INVALID_UNKNOWN = 0; // 000
    uint8 public constant VERDICT_WAIT_CLIENT_ACCEPTANCE = 1; // 001
    uint8 public constant VERDICT_REJECT_CREDIT_POLICY = 2; // 010
    uint8 public constant VERDICT_APPROVE_ADVANCE = 3; // 011
    uint8 public constant VERDICT_REJECT_ALREADY_FUNDED = 4; // 100
    uint8 public constant VERDICT_REJECT_INSUFFICIENT_LIQ = 5; // 101
    uint8 public constant VERDICT_REJECT_TENOR_RISK = 6; // 110
    uint8 public constant VERDICT_HOLD_DISPUTED_OR_OVERDUE = 7; // 111

    enum InvoiceStatus {
        NONE,
        CREATED,
        ACCEPTED,
        FUNDED,
        SETTLED,
        DISPUTED,
        DEFAULTED,
        CANCELLED // withdrawn by the supplier before acceptance; its document can be registered again
    }

    struct Invoice {
        uint256 id;
        address supplier;
        address client;
        uint256 faceValue; // 100% nominal (6 decimals)
        uint256 advanceAmount; // set at funding from the circuit's tier
        uint256 lpYieldFee; // 1.5% or 2.8% of face value
        uint256 protocolFee; // 0.5% of face value
        uint64 createdAt;
        uint64 dueDate;
        uint64 fundedAt;
        uint64 settledAt;
        bytes32 docCommitment; // keccak256(abi.encodePacked(sha256(pdf)))
        string storageRef; // where the encrypted PDF lives (TapeRelay manifest, or file handoff reference)
        uint8 pricingTier; // 1 (<=30d) or 2 (>30d)
        uint8 advanceTier; // 0 until funded, then 1..3 from the circuit
        bool overdueMarked; // principal excluded from share price
        InvoiceStatus status;
    }

    struct ClientRecord {
        uint256 creditLimit;
        uint256 activeExposure;
        uint32 onTimeCount;
        uint32 lateCount;
        uint32 defaultCount;
        bool lastWasLate;
        uint256 onTimeVolume; // advance principal repaid on time: what the history bucket measures
        uint256 lateAdvance; // advance of the payment that set lastWasLate; only an on-time one as large clears it
    }

    // -------------------------------------------------------------------------
    // STATE
    // -------------------------------------------------------------------------
    address public immutable usdt;
    address public owner;
    address public pendingOwner; // two-step transfer: a mistyped address cannot take the vault's admin away
    address public treasury;
    ITallyCircuitAdapter public circuitAdapter;

    address public pendingAdapter;
    uint64 public pendingAdapterEta;
    bool public circuitFrozen;

    uint256 public totalShares;
    uint256 public totalPrincipalDeployed;
    uint256 public overduePrincipal;
    uint256 public totalYieldDistributed;
    uint256 public totalLatePenaltiesToLp;
    uint256 public totalProtocolFees;
    uint256 public totalBadDebtWrittenOff;
    uint256 public totalRecovered;
    mapping(address => uint256) public shareBalance;

    uint256 public nextInvoiceId = 1;
    mapping(uint256 => Invoice) internal invoices; // read with getInvoice / getInvoicesRange
    mapping(bytes32 => bool) public usedDocCommitments;
    mapping(uint256 => string) public disputeReason; // the client's words, for the supplier to read
    mapping(address => ClientRecord) public clients;

    uint256 private locked = 1;
    uint256 public constant MAX_REASON_BYTES = 280;
    uint256 public constant MAX_STORAGE_REF_BYTES = 128; // long refs would push invoice reads past the RPC's eth_call gas cap

    // -------------------------------------------------------------------------
    // EVENTS
    // -------------------------------------------------------------------------
    event VaultDeposited(address indexed lp, uint256 assets, uint256 shares);
    event VaultWithdrawn(address indexed lp, uint256 assets, uint256 shares);
    event InvoiceCreated(
        uint256 indexed id,
        address indexed supplier,
        address indexed client,
        uint256 faceValue,
        uint64 dueDate,
        uint8 pricingTier,
        bytes32 docCommitment,
        string storageRef
    );
    event InvoiceAccepted(uint256 indexed id, address indexed client, uint64 timestamp);
    event InvoiceDisputed(uint256 indexed id, address indexed client, string reason);
    event InvoiceCancelled(uint256 indexed id, address indexed supplier);
    event CreditPolicyEvaluated(uint256 indexed id, uint256 inputBits, uint8 verdict, uint8 tier);
    event AdvanceFunded(uint256 indexed id, address indexed supplier, uint256 advanceAmount, uint8 tier);
    event InvoiceSettled(
        uint256 indexed id,
        address indexed payer,
        bool wasFactored,
        uint256 baseLpYield,
        uint256 latePenaltyToLp,
        uint256 protocolFee,
        uint256 supplierPayout
    );
    event InvoiceMarkedOverdue(uint256 indexed id, uint256 principal);
    event InvoiceDefaultWrittenOff(uint256 indexed id, address indexed client, uint256 principalWrittenOff);
    event InvoiceRecovered(uint256 indexed id, address indexed payer, uint256 amount);
    event CircuitAdapterSet(address indexed adapter, address indexed processor, uint256 circuitId, bool live);
    event CircuitAdapterProposed(address indexed adapter, uint64 eta);
    event CircuitAdapterCancelled(address indexed adapter);
    event CircuitFrozen(address indexed adapter);
    event ClientCreditLimitUpdated(address indexed client, uint256 creditLimit);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);

    // -------------------------------------------------------------------------
    // MODIFIERS
    // -------------------------------------------------------------------------
    modifier onlyOwner() {
        require(msg.sender == owner, "TALLY_NOT_OWNER");
        _;
    }

    modifier nonReentrant() {
        require(locked == 1, "TALLY_REENTRANT");
        locked = 2;
        _;
        locked = 1;
    }

    constructor(address _usdt, address _treasury, address _circuitAdapter) {
        require(_usdt != address(0), "TALLY_ZERO_USDT");
        require(_treasury != address(0), "TALLY_ZERO_TREASURY");
        require(_circuitAdapter != address(0), "TALLY_ZERO_ADAPTER");
        owner = msg.sender;
        usdt = _usdt;
        treasury = _treasury;
        _setAdapter(_circuitAdapter);
    }

    // -------------------------------------------------------------------------
    // VAULT (ERC-4626-STYLE ACCOUNTING)
    // -------------------------------------------------------------------------
    function availableLiquidity() public view returns (uint256) {
        return IERC20Minimal(usdt).balanceOf(address(this));
    }

    /// @notice Liquid USDT plus performing principal. Principal flagged overdue is left out at once.
    function totalVaultAssets() public view returns (uint256) {
        return availableLiquidity() + totalPrincipalDeployed - overduePrincipal;
    }

    function utilizationBps() public view returns (uint256) {
        uint256 tvl = availableLiquidity() + totalPrincipalDeployed;
        if (tvl == 0) return 0;
        return (totalPrincipalDeployed * BPS) / tvl;
    }

    function convertToShares(uint256 assets) public view returns (uint256) {
        return (assets * (totalShares + VIRTUAL_OFFSET)) / (totalVaultAssets() + VIRTUAL_OFFSET);
    }

    function convertToAssets(uint256 shares) public view returns (uint256) {
        return (shares * (totalVaultAssets() + VIRTUAL_OFFSET)) / (totalShares + VIRTUAL_OFFSET);
    }

    function sharePriceE6() public view returns (uint256) {
        return convertToAssets(1e6);
    }

    /// @notice Paused while flagged overdue principal is out of the share price: otherwise anyone could flag a late
    ///         invoice, buy shares at the marked-down price and gain when the client pays a day later.
    function deposit(uint256 assets) external nonReentrant returns (uint256 shares) {
        require(assets > 0, "TALLY_ZERO_DEPOSIT");
        require(overduePrincipal == 0, "TALLY_DEPOSITS_PAUSED_OVERDUE");
        shares = convertToShares(assets);
        require(shares > 0, "TALLY_ZERO_SHARES");
        totalShares += shares;
        shareBalance[msg.sender] += shares;
        _safeTransferFrom(usdt, msg.sender, address(this), assets);
        emit VaultDeposited(msg.sender, assets, shares);
    }

    function withdraw(uint256 shares) external nonReentrant returns (uint256 assets) {
        require(shares > 0 && shares <= shareBalance[msg.sender], "TALLY_INVALID_SHARES");
        assets = convertToAssets(shares);
        require(assets <= availableLiquidity(), "TALLY_INSUFFICIENT_LIQUIDITY");
        shareBalance[msg.sender] -= shares;
        totalShares -= shares;
        _safeTransfer(usdt, msg.sender, assets);
        emit VaultWithdrawn(msg.sender, assets, shares);
    }

    // -------------------------------------------------------------------------
    // INVOICE LIFECYCLE
    // -------------------------------------------------------------------------
    /// @param _docCommitment keccak256(abi.encodePacked(sha256(pdfBytes))). The plain sha256 stays off-chain.
    function createInvoice(
        address _client,
        uint256 _faceValue,
        uint64 _dueDate,
        bytes32 _docCommitment,
        string calldata _storageRef
    ) external returns (uint256 invoiceId) {
        require(_client != address(0), "TALLY_ZERO_CLIENT");
        require(_client != msg.sender, "TALLY_SELF_INVOICE");
        require(_faceValue >= 10e6, "TALLY_MIN_FACE_VALUE_10_USDT");
        require(_dueDate > block.timestamp, "TALLY_DUE_DATE_PAST");
        require(_docCommitment != bytes32(0), "TALLY_ZERO_DOC_COMMITMENT");
        require(bytes(_storageRef).length > 0, "TALLY_EMPTY_STORAGE_REF");
        require(bytes(_storageRef).length <= MAX_STORAGE_REF_BYTES, "TALLY_STORAGE_REF_TOO_LONG");
        require(!usedDocCommitments[_docCommitment], "TALLY_DUPLICATE_DOCUMENT");

        usedDocCommitments[_docCommitment] = true;
        invoiceId = nextInvoiceId++;

        uint256 tenor = uint256(_dueDate) - block.timestamp;
        uint8 tier = tenor <= TIER1_MAX_TENOR ? 1 : 2;
        uint256 lpYieldBps = tier == 1 ? LP_YIELD_TIER1_BPS : LP_YIELD_TIER2_BPS;

        Invoice storage inv = invoices[invoiceId];
        inv.id = invoiceId;
        inv.supplier = msg.sender;
        inv.client = _client;
        inv.faceValue = _faceValue;
        inv.lpYieldFee = (_faceValue * lpYieldBps) / BPS;
        inv.protocolFee = (_faceValue * PROTOCOL_FEE_BPS) / BPS;
        inv.createdAt = uint64(block.timestamp);
        inv.dueDate = _dueDate;
        inv.docCommitment = _docCommitment;
        inv.storageRef = _storageRef;
        inv.pricingTier = tier;
        inv.status = InvoiceStatus.CREATED;

        emit InvoiceCreated(invoiceId, msg.sender, _client, _faceValue, _dueDate, tier, _docCommitment, _storageRef);
    }

    /// @notice The client accepts by revealing sha256(pdf), which only the decrypted file (or the supplier) gives.
    function acceptInvoice(uint256 _id, bytes32 _docSha256) external {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        require(msg.sender == inv.client, "TALLY_ONLY_CLIENT");
        require(inv.status == InvoiceStatus.CREATED, "TALLY_INVALID_STATUS");
        require(block.timestamp <= inv.dueDate, "TALLY_INVOICE_OVERDUE");
        require(keccak256(abi.encodePacked(_docSha256)) == inv.docCommitment, "TALLY_DOC_PROOF_MISMATCH");
        inv.status = InvoiceStatus.ACCEPTED;
        emit InvoiceAccepted(_id, msg.sender, uint64(block.timestamp));
    }

    function disputeInvoice(uint256 _id, string calldata _reason) external {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        require(msg.sender == inv.client, "TALLY_ONLY_CLIENT");
        require(
            inv.status == InvoiceStatus.CREATED || inv.status == InvoiceStatus.ACCEPTED, "TALLY_CANNOT_DISPUTE_NOW"
        );
        require(bytes(_reason).length <= MAX_REASON_BYTES, "TALLY_REASON_TOO_LONG");
        inv.status = InvoiceStatus.DISPUTED;
        disputeReason[_id] = _reason;
        emit InvoiceDisputed(_id, msg.sender, _reason);
    }

    /// @notice The supplier withdraws an invoice that was never advanced: one the client has not accepted (a typo, or
    ///         one that expired) or one the client disputed. The document commitment is released, so the same document
    ///         can be registered again.
    function cancelInvoice(uint256 _id) external {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        require(msg.sender == inv.supplier, "TALLY_ONLY_SUPPLIER");
        require(inv.status == InvoiceStatus.CREATED || inv.status == InvoiceStatus.DISPUTED, "TALLY_CANNOT_CANCEL_NOW");
        inv.status = InvoiceStatus.CANCELLED;
        usedDocCommitments[inv.docCommitment] = false;
        emit InvoiceCancelled(_id, msg.sender);
    }

    // -------------------------------------------------------------------------
    // CREDIT POLICY CIRCUIT INPUT (11 bits, bit 0 first: E D F A T L H0 H1 K Lt C)
    // -------------------------------------------------------------------------
    /// @notice The client's on-time record measured against this invoice's 90% ceiling, by principal repaid, not by
    ///         count: ten tiny invoices repaid in one block no longer buy the top tier for a large one.
    ///         0: under half the ceiling, 1: up to 2x, 2: up to 10x, 3: 10x or more.
    function historyBucket(address client, uint256 ceiling) public view returns (uint256) {
        uint256 v = clients[client].onTimeVolume;
        if (v * 2 < ceiling) return 0;
        if (v < 2 * ceiling) return 1;
        if (v < 10 * ceiling) return 2;
        return 3;
    }

    function maxAdvanceOf(uint256 _id) public view returns (uint256) {
        return (invoices[_id].faceValue * ADVANCE_TIER3_BPS) / BPS;
    }

    function encodeCreditPolicyInput(uint256 _id) public view returns (uint256 bits) {
        Invoice storage inv = invoices[_id];
        if (inv.supplier == address(0)) return 0;
        bits = _safetyBits(inv);
        bits |= _creditBits(inv.client, maxAdvanceOf(_id));
    }

    function _safetyBits(Invoice storage inv) private view returns (uint256 bits) {
        // Liquidity and utilization are checked against the 90% ceiling so any tier the circuit picks fits.
        uint256 ceiling = (inv.faceValue * ADVANCE_TIER3_BPS) / BPS;
        uint256 grossAssets = availableLiquidity() + totalPrincipalDeployed;
        bool liqOk = availableLiquidity() >= ceiling && grossAssets > 0
            && (totalPrincipalDeployed + ceiling) * BPS <= grossAssets * MAX_UTILIZATION_BPS;

        bits = 1; // E
        if (
            inv.status != InvoiceStatus.DISPUTED && inv.status != InvoiceStatus.DEFAULTED
                && inv.status != InvoiceStatus.CANCELLED && block.timestamp <= inv.dueDate
        ) {
            bits |= 1 << 1; // D
        }
        if (
            inv.status != InvoiceStatus.FUNDED && inv.status != InvoiceStatus.SETTLED
                && inv.status != InvoiceStatus.DEFAULTED
        ) {
            bits |= 1 << 2; // F
        }
        if (inv.status == InvoiceStatus.ACCEPTED) bits |= 1 << 3; // A
        if (inv.dueDate <= block.timestamp + MAX_TENOR_SECONDS) bits |= 1 << 4; // T
        if (liqOk) bits |= 1 << 5; // L
    }

    function _creditBits(address client, uint256 ceiling) private view returns (uint256 bits) {
        ClientRecord storage c = clients[client];
        bits = historyBucket(client, ceiling) << 6; // H0, H1
        if (c.defaultCount > 0) bits |= 1 << 8; // K
        if (c.lastWasLate) bits |= 1 << 9; // Lt
        uint256 assets = totalVaultAssets();
        if (assets == 0 || (c.activeExposure + ceiling) * BPS > assets * CONCENTRATION_CAP_BPS) {
            bits |= 1 << 10; // C
        }
    }

    function advanceBpsForTier(uint8 tier) public pure returns (uint256) {
        if (tier == 1) return ADVANCE_TIER1_BPS;
        if (tier == 2) return ADVANCE_TIER2_BPS;
        if (tier == 3) return ADVANCE_TIER3_BPS;
        return 0;
    }

    /// @notice What the circuit says right now for invoice `_id`, without sending a transaction.
    function evaluateInvoiceDetailed(uint256 _id)
        external
        view
        returns (
            uint8 verdict,
            uint8 tier,
            uint256 inputBits,
            uint256 advanceIfApproved,
            address processorAddr,
            uint256 circuitId,
            bool liveTapeOut
        )
    {
        inputBits = encodeCreditPolicyInput(_id);
        (verdict, tier) = circuitAdapter.evaluate(inputBits);
        advanceIfApproved = verdict == VERDICT_APPROVE_ADVANCE ? (invoices[_id].faceValue * advanceBpsForTier(tier)) / BPS : 0;
        processorAddr = circuitAdapter.processorAddress();
        circuitId = circuitAdapter.circuitId();
        liveTapeOut = circuitAdapter.isLiveTapeOut();
    }

    function requestAdvance(uint256 _id) external nonReentrant returns (uint8 verdict, uint8 tier) {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        require(msg.sender == inv.supplier, "TALLY_ONLY_SUPPLIER");

        uint256 bits = encodeCreditPolicyInput(_id);
        (verdict, tier) = circuitAdapter.evaluate(bits);
        emit CreditPolicyEvaluated(_id, bits, verdict, tier);

        if (verdict == VERDICT_WAIT_CLIENT_ACCEPTANCE) revert("TALLY_CIRCUIT_001_WAIT_CLIENT");
        if (verdict == VERDICT_REJECT_CREDIT_POLICY) revert("TALLY_CIRCUIT_010_CREDIT_POLICY");
        if (verdict == VERDICT_REJECT_ALREADY_FUNDED) revert("TALLY_CIRCUIT_100_ALREADY_FUNDED");
        if (verdict == VERDICT_REJECT_INSUFFICIENT_LIQ) revert("TALLY_CIRCUIT_101_INSUFFICIENT_LIQ");
        if (verdict == VERDICT_REJECT_TENOR_RISK) revert("TALLY_CIRCUIT_110_TENOR_EXCEEDS_60D");
        if (verdict == VERDICT_HOLD_DISPUTED_OR_OVERDUE) revert("TALLY_CIRCUIT_111_DISPUTED_OR_OVERDUE");
        require(verdict == VERDICT_APPROVE_ADVANCE && tier >= 1 && tier <= 3, "TALLY_CIRCUIT_REJECTED");

        // The circuit already refuses these; checked again so a faulty circuit cannot fund twice or before acceptance.
        require(inv.status == InvoiceStatus.ACCEPTED && block.timestamp <= inv.dueDate, "TALLY_NOT_ADVANCEABLE");

        uint256 advance = (inv.faceValue * advanceBpsForTier(tier)) / BPS;
        ClientRecord storage c = clients[inv.client];
        require(c.activeExposure + advance <= c.creditLimit, "TALLY_CLIENT_CREDIT_LIMIT");

        inv.status = InvoiceStatus.FUNDED;
        inv.fundedAt = uint64(block.timestamp);
        inv.advanceAmount = advance;
        inv.advanceTier = tier;
        totalPrincipalDeployed += advance;
        c.activeExposure += advance;

        _safeTransfer(usdt, inv.supplier, advance);
        emit AdvanceFunded(_id, inv.supplier, advance, tier);
    }

    // -------------------------------------------------------------------------
    // SETTLEMENT, OVERDUE, DEFAULT, RECOVERY
    // -------------------------------------------------------------------------
    function previewSettlement(uint256 _id)
        public
        view
        returns (
            uint256 daysLate,
            uint256 baseLpYield,
            uint256 latePenaltyToLp,
            uint256 protocolFee,
            uint256 finalSupplierRebate
        )
    {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        if (block.timestamp > inv.dueDate) {
            daysLate = ((block.timestamp - inv.dueDate) + 1 days - 1) / 1 days;
        }
        if (inv.status != InvoiceStatus.FUNDED) {
            return (daysLate, 0, 0, 0, inv.status == InvoiceStatus.ACCEPTED ? inv.faceValue : 0);
        }
        baseLpYield = inv.lpYieldFee;
        protocolFee = inv.protocolFee;
        uint256 baseRebate = inv.faceValue - inv.advanceAmount - baseLpYield - protocolFee;
        if (daysLate > 0) {
            uint256 rawPenalty = (inv.faceValue * LATE_PENALTY_PER_DAY_BPS * daysLate) / BPS;
            latePenaltyToLp = rawPenalty > baseRebate ? baseRebate : rawPenalty;
        }
        finalSupplierRebate = baseRebate - latePenaltyToLp;
    }

    /// @notice Anyone can flag a late funded invoice; its principal leaves the share price immediately.
    function flagOverdue(uint256 _id) external {
        Invoice storage inv = invoices[_id];
        require(inv.status == InvoiceStatus.FUNDED, "TALLY_NOT_FUNDED");
        require(block.timestamp > inv.dueDate, "TALLY_NOT_OVERDUE");
        require(!inv.overdueMarked, "TALLY_ALREADY_FLAGGED");
        inv.overdueMarked = true;
        overduePrincipal += inv.advanceAmount;
        emit InvoiceMarkedOverdue(_id, inv.advanceAmount);
    }

    function settleInvoice(uint256 _id) external nonReentrant {
        Invoice storage inv = invoices[_id];
        require(inv.supplier != address(0), "TALLY_NOT_FOUND");
        InvoiceStatus st = inv.status;
        if (st == InvoiceStatus.DEFAULTED) {
            _recover(inv);
        } else if (st == InvoiceStatus.ACCEPTED) {
            _settleDirect(inv);
        } else {
            require(st == InvoiceStatus.FUNDED, "TALLY_INVALID_SETTLE_STATUS");
            _settleFactored(inv);
        }
    }

    /// @dev Never factored: 100% straight to the supplier. It does not count toward the client's record,
    ///      so a supplier and client cannot build history by cycling money without the vault taking risk.
    function _settleDirect(Invoice storage inv) private {
        inv.status = InvoiceStatus.SETTLED;
        inv.settledAt = uint64(block.timestamp);
        _safeTransferFrom(usdt, msg.sender, address(this), inv.faceValue);
        _safeTransfer(usdt, inv.supplier, inv.faceValue);
        emit InvoiceSettled(inv.id, msg.sender, false, 0, 0, 0, inv.faceValue);
    }

    /// @dev Factored waterfall: principal + LP yield + late penalty stay in the vault, fee to treasury,
    ///      the rest of the supplier reserve back to the supplier.
    function _settleFactored(Invoice storage inv) private {
        (, uint256 baseLpYield, uint256 latePenaltyToLp, uint256 protoFee, uint256 supplierPayout) =
            previewSettlement(inv.id);

        inv.status = InvoiceStatus.SETTLED;
        inv.settledAt = uint64(block.timestamp);
        _recordRepayment(inv.client, block.timestamp > inv.dueDate, inv.advanceAmount);
        _releasePrincipal(inv);

        totalYieldDistributed += baseLpYield + latePenaltyToLp;
        totalLatePenaltiesToLp += latePenaltyToLp;
        totalProtocolFees += protoFee;

        _safeTransferFrom(usdt, msg.sender, address(this), inv.faceValue);
        _safeTransfer(usdt, treasury, protoFee);
        if (supplierPayout > 0) _safeTransfer(usdt, inv.supplier, supplierPayout);

        emit InvoiceSettled(inv.id, msg.sender, true, baseLpYield, latePenaltyToLp, protoFee, supplierPayout);
    }

    /// @dev Takes a funded invoice's principal out of the deployed/overdue totals and the client's exposure.
    function _releasePrincipal(Invoice storage inv) private {
        uint256 principal = inv.advanceAmount;
        totalPrincipalDeployed -= principal;
        if (inv.overdueMarked) {
            overduePrincipal -= principal;
            inv.overdueMarked = false;
        }
        ClientRecord storage c = clients[inv.client];
        c.activeExposure = c.activeExposure >= principal ? c.activeExposure - principal : 0;
    }

    /// @notice Permissionless write-off after the 30-day grace period. The client is marked as defaulted,
    ///         which the circuit reads as bit K on every later invoice to that client.
    function writeOffDefault(uint256 _id) external nonReentrant {
        Invoice storage inv = invoices[_id];
        require(inv.status == InvoiceStatus.FUNDED, "TALLY_NOT_FUNDED");
        require(block.timestamp > uint256(inv.dueDate) + DEFAULT_GRACE_PERIOD, "TALLY_GRACE_PERIOD_ACTIVE");

        inv.status = InvoiceStatus.DEFAULTED;
        _releasePrincipal(inv);
        totalBadDebtWrittenOff += inv.advanceAmount;
        clients[inv.client].defaultCount += 1;

        emit InvoiceDefaultWrittenOff(_id, inv.client, inv.advanceAmount);
    }

    /// @dev A defaulted invoice paid late: the whole face value stays in the vault for LPs. The supplier
    ///      reserve and the protocol fee are forfeited.
    function _recover(Invoice storage inv) private {
        inv.status = InvoiceStatus.SETTLED;
        inv.settledAt = uint64(block.timestamp);
        _recordRepayment(inv.client, true, inv.advanceAmount);
        totalRecovered += inv.faceValue;
        _safeTransferFrom(usdt, msg.sender, address(this), inv.faceValue);
        emit InvoiceRecovered(inv.id, msg.sender, inv.faceValue);
    }

    function _recordRepayment(address client, bool late, uint256 advance) private {
        ClientRecord storage c = clients[client];
        if (late) {
            c.lateCount += 1;
            c.lastWasLate = true;
            c.lateAdvance = advance;
        } else {
            c.onTimeCount += 1;
            c.onTimeVolume += advance;
            if (advance >= c.lateAdvance) c.lastWasLate = false; // a token payment cannot wash out a large late one
        }
    }

    // -------------------------------------------------------------------------
    // READ HELPERS FOR THE DEWEB APP (one call per panel)
    // -------------------------------------------------------------------------
    struct VaultMetrics {
        uint256 tvl;
        uint256 availLiq;
        uint256 deployed;
        uint256 utilBps;
        uint256 sharePrice;
        uint256 yieldDist;
        uint256 latePenalties;
        uint256 protoFees;
        uint256 badDebt;
        uint256 invoiceCount;
        uint256 overdue;
        uint256 recovered;
    }

    function getVaultMetrics() external view returns (VaultMetrics memory m) {
        m.tvl = totalVaultAssets();
        m.availLiq = availableLiquidity();
        m.deployed = totalPrincipalDeployed;
        m.utilBps = utilizationBps();
        m.sharePrice = sharePriceE6();
        m.yieldDist = totalYieldDistributed;
        m.latePenalties = totalLatePenaltiesToLp;
        m.protoFees = totalProtocolFees;
        m.badDebt = totalBadDebtWrittenOff;
        m.invoiceCount = nextInvoiceId - 1;
        m.overdue = overduePrincipal;
        m.recovered = totalRecovered;
    }

    function getInvoice(uint256 _id) external view returns (Invoice memory) {
        return invoices[_id];
    }

    function getClientProfile(address client)
        external
        view
        returns (
            uint256 creditLimit,
            uint256 activeExposure,
            uint32 onTimeCount,
            uint32 lateCount,
            uint32 defaultCount,
            bool lastWasLate,
            uint256 onTimeVolume
        )
    {
        ClientRecord storage c = clients[client];
        return (c.creditLimit, c.activeExposure, c.onTimeCount, c.lateCount, c.defaultCount, c.lastWasLate, c.onTimeVolume);
    }

    function getInvoicesRange(uint256 _startId, uint256 _limit) external view returns (Invoice[] memory list) {
        uint256 total = nextInvoiceId - 1;
        if (_startId == 0 || _startId > total || _limit == 0) return new Invoice[](0);
        uint256 remaining = total - _startId + 1;
        uint256 count = remaining < _limit ? remaining : _limit;
        list = new Invoice[](count);
        for (uint256 i = 0; i < count; i++) {
            list[i] = invoices[_startId + i];
        }
    }

    // -------------------------------------------------------------------------
    // ADMIN: credit lines and the circuit (time-locked once LPs are in)
    // -------------------------------------------------------------------------
    function setClientCreditLimit(address _client, uint256 _creditLimit) external onlyOwner {
        require(_client != address(0), "TALLY_ZERO_CLIENT");
        clients[_client].creditLimit = _creditLimit;
        emit ClientCreditLimitUpdated(_client, _creditLimit);
    }

    /// @notice Before the first LP deposit the adapter can be set at once (deploy with the stand-in, tape out,
    ///         then point at the live circuit). After that, a change waits CIRCUIT_TIMELOCK so LPs can leave.
    function setCircuitAdapter(address _newAdapter) external onlyOwner {
        require(!circuitFrozen, "TALLY_CIRCUIT_FROZEN");
        require(_newAdapter != address(0), "TALLY_ZERO_ADAPTER");
        if (totalShares == 0) {
            pendingAdapter = address(0); // an older proposal must not outlive this swap
            pendingAdapterEta = 0;
            _setAdapter(_newAdapter);
            return;
        }
        pendingAdapter = _newAdapter;
        pendingAdapterEta = uint64(block.timestamp + CIRCUIT_TIMELOCK);
        emit CircuitAdapterProposed(_newAdapter, pendingAdapterEta);
    }

    function executeCircuitAdapter() external onlyOwner {
        require(!circuitFrozen, "TALLY_CIRCUIT_FROZEN");
        address next = pendingAdapter;
        require(next != address(0), "TALLY_NO_PENDING_ADAPTER");
        require(block.timestamp >= pendingAdapterEta, "TALLY_TIMELOCK_ACTIVE");
        // a proposal lapses 7 days after it could first run: LPs are never held to a notice given long ago
        require(block.timestamp <= uint256(pendingAdapterEta) + CIRCUIT_TIMELOCK, "TALLY_PROPOSAL_EXPIRED");
        pendingAdapter = address(0);
        pendingAdapterEta = 0;
        _setAdapter(next);
    }

    function cancelCircuitAdapter() external onlyOwner {
        emit CircuitAdapterCancelled(pendingAdapter);
        pendingAdapter = address(0);
        pendingAdapterEta = 0;
    }

    /// @notice One-way: after this nobody, including the owner, can change the credit policy circuit.
    function freezeCircuit() external onlyOwner {
        require(circuitAdapter.isLiveTapeOut(), "TALLY_FREEZE_NEEDS_LIVE_CIRCUIT");
        circuitFrozen = true;
        pendingAdapter = address(0);
        pendingAdapterEta = 0;
        emit CircuitFrozen(address(circuitAdapter));
    }

    function setTreasury(address _newTreasury) external onlyOwner {
        require(_newTreasury != address(0), "TALLY_ZERO_TREASURY");
        emit TreasuryUpdated(treasury, _newTreasury);
        treasury = _newTreasury;
    }

    /// @notice Step one of two: the new owner must call acceptOwnership(). Proposing address(0) cancels.
    function transferOwnership(address _newOwner) external onlyOwner {
        pendingOwner = _newOwner;
        emit OwnershipTransferStarted(owner, _newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "TALLY_NOT_PENDING_OWNER");
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function _setAdapter(address _adapter) private {
        circuitAdapter = ITallyCircuitAdapter(_adapter);
        emit CircuitAdapterSet(
            _adapter,
            circuitAdapter.processorAddress(),
            circuitAdapter.circuitId(),
            circuitAdapter.isLiveTapeOut()
        );
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "TALLY_USDT_TRANSFER_FAILED");
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "TALLY_USDT_TRANSFER_FROM_FAILED");
    }
}
