// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/TallyProtocol.sol";
import "../src/TapeOutCircuitAdapter.sol";
import "../src/CreditPolicyNetlist.sol";
import "../src/MockUSDT.sol";
import "./mocks/MockTapeOut.sol";
import "../script/FlagOverdue.s.sol";

contract TallyProtocolTest is Test {
    MockUSDT internal usdt;
    MockTapeOutFactory internal factory;
    MockTapeOutCircuits internal circuits;
    TapeOutCircuitAdapter internal adapter;
    TallyProtocol internal tally;
    uint256 internal circuitId;

    address internal owner = address(0xA11CE);
    address internal treasury = address(0x7EA5);
    address internal lp = address(0x1111);
    address internal supplier = address(0x2222);
    address internal client = address(0x3333);
    address internal sybil = address(0x6666);

    uint256 internal docNonce;

    function setUp() public {
        usdt = new MockUSDT();
        factory = new MockTapeOutFactory();
        circuits = new MockTapeOutCircuits();
        circuitId = circuits.tapeout(CreditPolicyNetlist.NETLIST, CreditPolicyNetlist.N_IN, CreditPolicyNetlist.N_OUT);
        factory.setCPU(address(circuits), true);
        adapter = new TapeOutCircuitAdapter(
            address(factory), address(circuits), circuitId, keccak256(CreditPolicyNetlist.NETLIST)
        );

        vm.startPrank(owner);
        tally = new TallyProtocol(address(usdt), treasury, address(adapter));
        tally.setClientCreditLimit(client, 50_000e6);
        vm.stopPrank();

        usdt.mint(lp, 200_000e6);
        usdt.mint(client, 200_000e6);
        usdt.mint(sybil, 200_000e6);

        vm.startPrank(lp);
        usdt.approve(address(tally), type(uint256).max);
        tally.deposit(100_000e6);
        vm.stopPrank();

        vm.prank(client);
        usdt.approve(address(tally), type(uint256).max);
        vm.prank(sybil);
        usdt.approve(address(tally), type(uint256).max);
    }

    // ------------------------------------------------------------------ helpers
    function _newDoc() internal returns (bytes32 docSha, bytes32 commitment) {
        docSha = sha256(abi.encodePacked("INVOICE-PDF-", ++docNonce));
        commitment = keccak256(abi.encodePacked(docSha));
    }

    function _acceptedInvoice(address payer, uint256 face, uint256 tenor) internal returns (uint256) {
        return _acceptedInvoice(tally, payer, face, tenor);
    }

    function _acceptedInvoice(TallyProtocol v, address payer, uint256 face, uint256 tenor) internal returns (uint256 id) {
        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        id = v.createInvoice(payer, face, uint64(block.timestamp + tenor), commitment, "file:test");
        vm.prank(payer);
        v.acceptInvoice(id, docSha);
    }

    /// A second vault on the same adapter, with the client's 50,000 line and `liquidity` from the LP (0 = empty).
    function _vault(uint256 liquidity) internal returns (TallyProtocol v) {
        vm.startPrank(owner);
        v = new TallyProtocol(address(usdt), treasury, address(adapter));
        v.setClientCreditLimit(client, 50_000e6);
        vm.stopPrank();
        if (liquidity > 0) {
            vm.startPrank(lp);
            usdt.approve(address(v), type(uint256).max);
            v.deposit(liquidity);
            vm.stopPrank();
        }
    }

    function _fund(uint256 id) internal returns (uint256 advance) {
        uint256 before = usdt.balanceOf(supplier);
        vm.prank(supplier);
        tally.requestAdvance(id);
        advance = usdt.balanceOf(supplier) - before;
    }

    function _settle(uint256 id) internal {
        vm.prank(client);
        tally.settleInvoice(id);
    }

    // ------------------------------------------------------------------ circuit
    function test_Exhaustive2048_TapedOutNetlistMatchesReference() public view {
        for (uint256 x = 0; x < 2048; ++x) {
            (uint8 vChip, uint8 tChip) = adapter.evaluate(x);
            (uint8 vRef, uint8 tRef) = CreditPolicyReference.evaluate(x);
            assertEq(vChip, vRef, "verdict");
            assertEq(tChip, tRef, "tier");
        }
    }

    function test_AdapterRefusesWrongNetlistAndNonProcessor() public {
        vm.expectRevert("TALLY_NETLIST_MISMATCH");
        new TapeOutCircuitAdapter(address(factory), address(circuits), circuitId, keccak256("something else"));

        MockTapeOutCircuits rogue = new MockTapeOutCircuits();
        uint256 rid = rogue.tapeout(CreditPolicyNetlist.NETLIST, 11, 5);
        vm.expectRevert("TALLY_NOT_A_TAPEOUT_PROCESSOR");
        new TapeOutCircuitAdapter(address(factory), address(rogue), rid, bytes32(0));
    }

    // ------------------------------------------------------------------ credit policy in action
    function test_NewClientGets70Percent() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id), 700e6);
        assertEq(tally.getInvoice(id).advanceTier, 1);
    }

    function test_TierRisesWithOnTimeHistory() public {
        uint256 id1 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id1), 700e6);
        _settle(id1); // 1 on time -> bucket 1 -> 80%

        uint256 id2 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id2), 800e6);
        _settle(id2);
        uint256 id3 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id3), 800e6);
        _settle(id3); // 3 on time -> bucket 2 -> 90%

        uint256 id4 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id4), 900e6);
    }

    function test_LateSettlementDropsOneTier() public {
        uint256 id1 = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id1);
        _settle(id1); // on time: bucket 1

        uint256 id2 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id2), 800e6);
        vm.warp(block.timestamp + 32 days);
        _settle(id2); // late

        uint256 id3 = _acceptedInvoice(client, 1_000e6, 30 days);
        assertEq(_fund(id3), 700e6); // base 2 - late 1 = tier 1
    }

    function test_DefaultedClientIsRejectedByCircuit() public {
        uint256 id1 = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id1);
        vm.warp(block.timestamp + 61 days);
        tally.writeOffDefault(id1);

        uint256 id2 = _acceptedInvoice(client, 1_000e6, 30 days);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_010_CREDIT_POLICY");
        tally.requestAdvance(id2);
    }

    function test_ConcentrationRejectsNewClientInSmallVault() public {
        TallyProtocol small = _vault(2_000e6); // 25% cap = 500; a 1,000 invoice has a 900 ceiling
        uint256 id = _acceptedInvoice(small, client, 1_000e6, 30 days);

        (uint8 verdict, uint8 tier,,,,,) = small.evaluateInvoiceDetailed(id);
        assertEq(verdict, 2); // 010: new client (base 1) minus concentration (1) = 0
        assertEq(tier, 0);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_010_CREDIT_POLICY");
        small.requestAdvance(id);
    }

    // ------------------------------------------------------------------ safety verdicts
    function test_UtilizationCapGivesVerdict101() public {
        TallyProtocol small = _vault(1_000e6);
        uint256 id = _acceptedInvoice(small, client, 1_000e6, 30 days);
        // 1,000 liquid covers the 900 ceiling, but 900 out of 1,000 is above the 85% cap
        (uint8 verdict,,,,,,) = small.evaluateInvoiceDetailed(id);
        assertEq(verdict, 5);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_101_INSUFFICIENT_LIQ");
        small.requestAdvance(id);
    }

    function test_TenorAndPastDueVerdicts() public {
        uint256 far = _acceptedInvoice(client, 1_000e6, 90 days);
        (uint8 verdict,,,,,,) = tally.evaluateInvoiceDetailed(far);
        assertEq(verdict, 6);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_110_TENOR_EXCEEDS_60D");
        tally.requestAdvance(far);

        vm.warp(block.timestamp + 31 days); // now 59 days out: the same invoice is approved
        (verdict,,,,,,) = tally.evaluateInvoiceDetailed(far);
        assertEq(verdict, 3);

        uint256 soon = _acceptedInvoice(client, 1_000e6, 10 days);
        vm.warp(block.timestamp + 11 days);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_111_DISPUTED_OR_OVERDUE");
        tally.requestAdvance(soon);
    }

    function test_DisputeStopsAdvanceAndPayment() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        vm.prank(supplier);
        vm.expectRevert("TALLY_ONLY_CLIENT");
        tally.disputeInvoice(id, "supplier cannot");

        vm.prank(client);
        vm.expectRevert("TALLY_REASON_TOO_LONG");
        tally.disputeInvoice(id, string(new bytes(281)));
        vm.prank(client);
        tally.disputeInvoice(id, "wrong amount");
        assertEq(tally.disputeReason(id), "wrong amount"); // the supplier can read why
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_111_DISPUTED_OR_OVERDUE");
        tally.requestAdvance(id);
        vm.prank(client);
        vm.expectRevert("TALLY_INVALID_SETTLE_STATUS");
        tally.settleInvoice(id);

        uint256 funded = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(funded);
        vm.prank(client);
        vm.expectRevert("TALLY_CANNOT_DISPUTE_NOW");
        tally.disputeInvoice(funded, "too late");
    }

    // ------------------------------------------------------------------ fraud and proof
    function test_SybilClientCannotDrainVault() public {
        uint256 id = _acceptedInvoice(sybil, 20_000e6, 30 days);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CLIENT_CREDIT_LIMIT");
        tally.requestAdvance(id);
    }

    function test_AcceptNeedsTheDocumentHashNotThePublicCommitment() public {
        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        uint256 id = tally.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, "file:test");

        vm.prank(client);
        vm.expectRevert("TALLY_DOC_PROOF_MISMATCH");
        tally.acceptInvoice(id, commitment); // copying the on-chain value does not work

        vm.prank(client);
        tally.acceptInvoice(id, docSha);
        assertEq(uint8(tally.getInvoice(id).status), uint8(TallyProtocol.InvoiceStatus.ACCEPTED));
    }

    function test_SecondAdvanceIsRejected() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_100_ALREADY_FUNDED");
        tally.requestAdvance(id);
    }

    // ------------------------------------------------------------------ accounting
    function test_OnTimeWaterfallPaysEveryone() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        uint256 adv = _fund(id);
        uint256 priceBefore = tally.sharePriceE6();
        uint256 supBefore = usdt.balanceOf(supplier);
        _settle(id);
        // tier-1 pricing: LP 1.5%, fee 0.5%, reserve = 100% - 70% - 2% = 28%
        assertEq(usdt.balanceOf(treasury), 5e6);
        assertEq(usdt.balanceOf(supplier) - supBefore, 1_000e6 - adv - 15e6 - 5e6);
        assertGt(tally.sharePriceE6(), priceBefore);
    }

    function test_FlagOverdueMarksDownSharePriceAtOnce() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id);
        vm.warp(block.timestamp + 31 days);
        uint256 beforeFlag = tally.sharePriceE6();
        tally.flagOverdue(id);
        uint256 afterFlag = tally.sharePriceE6();
        assertLt(afterFlag, beforeFlag);

        _settle(id); // late payment brings principal, yield and penalty back
        assertEq(tally.overduePrincipal(), 0);
        assertGt(tally.sharePriceE6(), beforeFlag);
    }

    function test_RecoveryAfterWriteOffGoesToLps() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id);
        vm.warp(block.timestamp + 61 days);
        tally.writeOffDefault(id);
        uint256 priceAfterLoss = tally.sharePriceE6();
        _settle(id);
        assertEq(tally.totalRecovered(), 1_000e6);
        assertGt(tally.sharePriceE6(), priceAfterLoss);
    }

    function test_SupplierCancelsBeforeAcceptanceAndCanRegisterTheDocumentAgain() public {
        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        uint256 id = tally.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, "file:test");

        vm.prank(client);
        vm.expectRevert("TALLY_ONLY_SUPPLIER");
        tally.cancelInvoice(id);
        vm.prank(supplier);
        tally.cancelInvoice(id);
        assertEq(uint8(tally.getInvoice(id).status), uint8(TallyProtocol.InvoiceStatus.CANCELLED));
        vm.prank(client);
        vm.expectRevert("TALLY_INVALID_STATUS");
        tally.acceptInvoice(id, docSha);
        (uint8 verdict,,,,,,) = tally.evaluateInvoiceDetailed(id);
        assertEq(verdict, 7); // held, like a disputed invoice

        vm.prank(supplier); // the same document again, now for the right amount
        uint256 again = tally.createInvoice(client, 900e6, uint64(block.timestamp + 30 days), commitment, "file:test");
        vm.prank(client);
        tally.acceptInvoice(again, docSha);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CANNOT_CANCEL_NOW"); // accepted: the client has committed to pay
        tally.cancelInvoice(again);
    }

    function test_DirectPaymentPaysSupplierInFullAndBuildsNoHistory() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        uint256 supBefore = usdt.balanceOf(supplier);
        uint256 vaultBefore = usdt.balanceOf(address(tally));
        _settle(id);
        assertEq(usdt.balanceOf(supplier) - supBefore, 1_000e6);
        assertEq(usdt.balanceOf(address(tally)), vaultBefore);
        assertEq(usdt.balanceOf(treasury), 0);
        (,, uint32 onTime,,,,) = tally.getClientProfile(client);
        assertEq(onTime, 0); // the vault took no risk, so the client earns no record
    }

    function test_LatePenaltyStopsAtTheReserveAndCreditIsReleased() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id); // 700 advance, 15 LP fee, 5 protocol fee: 280 reserve
        (, uint256 exposure,,,,,) = tally.getClientProfile(client);
        assertEq(exposure, 700e6);

        vm.warp(block.timestamp + 30 days + 200 days); // 0.2% a day for 200 days = 400, more than the reserve
        (uint256 daysLate,, uint256 penalty,, uint256 payout) = tally.previewSettlement(id);
        assertEq(daysLate, 200);
        assertEq(penalty, 280e6);
        assertEq(payout, 0);

        uint256 supBefore = usdt.balanceOf(supplier);
        _settle(id);
        assertEq(usdt.balanceOf(supplier), supBefore);
        assertEq(tally.totalLatePenaltiesToLp(), 280e6);
        (, exposure,,,,,) = tally.getClientProfile(client);
        assertEq(exposure, 0);
    }

    function test_OverdueAndWriteOffWaitForTheirTime() public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        vm.expectRevert("TALLY_NOT_FUNDED");
        tally.flagOverdue(id);
        _fund(id);
        vm.expectRevert("TALLY_NOT_OVERDUE");
        tally.flagOverdue(id);

        vm.warp(block.timestamp + 30 days + 1);
        tally.flagOverdue(id);
        vm.expectRevert("TALLY_ALREADY_FLAGGED");
        tally.flagOverdue(id);

        vm.warp(block.timestamp + 30 days - 1); // exactly due date + 30 days: grace still running
        vm.expectRevert("TALLY_GRACE_PERIOD_ACTIVE");
        tally.writeOffDefault(id);
        vm.warp(block.timestamp + 1);
        tally.writeOffDefault(id);
        assertEq(tally.overduePrincipal(), 0);
        assertEq(tally.totalPrincipalDeployed(), 0);
        assertEq(tally.totalBadDebtWrittenOff(), 700e6);
    }

    function test_KeeperFlagsOnlyLateAdvances() public {
        uint256 late = _acceptedInvoice(client, 1_000e6, 10 days);
        _fund(late);
        uint256 notYet = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(notYet);
        _acceptedInvoice(client, 1_000e6, 10 days); // late too, but never advanced: no principal to mark down
        vm.warp(block.timestamp + 11 days);

        FlagOverdue keeper = new FlagOverdue();
        assertEq(keeper.flagAll(tally), 1);
        assertTrue(tally.getInvoice(late).overdueMarked);
        assertFalse(tally.getInvoice(notYet).overdueMarked);
        assertEq(keeper.flagAll(tally), 0); // a second run sends nothing
    }

    function test_WithdrawIsLimitedToLiquidUsdt() public {
        uint256 id = _acceptedInvoice(client, 10_000e6, 30 days);
        _fund(id); // 7,000 out in an advance, 93,000 liquid, the LP's 100,000 position intact
        uint256 shares = tally.shareBalance(lp);
        vm.startPrank(lp);
        vm.expectRevert("TALLY_INSUFFICIENT_LIQUIDITY");
        tally.withdraw(shares);
        uint256 got = tally.withdraw(shares / 2);
        vm.stopPrank();
        assertEq(got, 50_000e6);
    }

    // ------------------------------------------------------------------ circuit governance
    function test_AdapterSwapIsTimelockedOnceLpsAreIn() public {
        PureBooleanCreditPolicy standIn = new PureBooleanCreditPolicy();
        vm.startPrank(owner);
        tally.setCircuitAdapter(address(standIn));
        assertEq(address(tally.circuitAdapter()), address(adapter)); // not yet
        vm.expectRevert("TALLY_TIMELOCK_ACTIVE");
        tally.executeCircuitAdapter();
        vm.warp(block.timestamp + 7 days);
        tally.executeCircuitAdapter();
        assertEq(address(tally.circuitAdapter()), address(standIn));
        vm.expectRevert("TALLY_FREEZE_NEEDS_LIVE_CIRCUIT");
        tally.freezeCircuit();
        vm.stopPrank();
    }

    function test_FreezeMakesThePolicyPermanent() public {
        PureBooleanCreditPolicy standIn = new PureBooleanCreditPolicy();
        vm.startPrank(owner);
        tally.freezeCircuit();
        vm.expectRevert("TALLY_CIRCUIT_FROZEN");
        tally.setCircuitAdapter(address(standIn));
        vm.stopPrank();
    }

    function test_OwnershipMovesInTwoSteps() public {
        address next = address(0x0E1);
        vm.prank(owner);
        tally.transferOwnership(next);
        assertEq(tally.owner(), owner); // nothing changes until the new owner accepts
        vm.prank(lp);
        vm.expectRevert("TALLY_NOT_PENDING_OWNER");
        tally.acceptOwnership();
        vm.prank(next);
        tally.acceptOwnership();
        assertEq(tally.owner(), next);
        assertEq(tally.pendingOwner(), address(0));
    }

    function test_AdapterSwapIsInstantBeforeDepositsAndCanBeCancelled() public {
        PureBooleanCreditPolicy standIn = new PureBooleanCreditPolicy();
        TallyProtocol fresh = _vault(0);
        vm.prank(owner);
        fresh.setCircuitAdapter(address(standIn));
        assertEq(address(fresh.circuitAdapter()), address(standIn)); // no LPs yet: at once

        vm.startPrank(owner);
        tally.setCircuitAdapter(address(standIn));
        tally.cancelCircuitAdapter();
        vm.warp(block.timestamp + 7 days);
        vm.expectRevert("TALLY_NO_PENDING_ADAPTER");
        tally.executeCircuitAdapter();
        vm.stopPrank();
        assertEq(address(tally.circuitAdapter()), address(adapter));

        vm.prank(lp);
        vm.expectRevert("TALLY_NOT_OWNER");
        tally.setCircuitAdapter(address(standIn));
    }

    // ------------------------------------------------------------------ fixes from the pre-deploy review
    function test_OnlyTheDeployerMintsDemoUsdt() public {
        vm.prank(sybil);
        vm.expectRevert("MOCK_ONLY_MINTER");
        usdt.mint(address(tally), 2 ** 250); // would have overflowed the vault's share math for good
        vm.prank(sybil);
        usdt.faucet(1_000e6); // the capped faucet stays open to everyone
        assertEq(usdt.balanceOf(sybil), 201_000e6);
    }

    function test_StorageRefIsCapped() public {
        (, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        vm.expectRevert("TALLY_STORAGE_REF_TOO_LONG");
        tally.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, string(new bytes(129)));
        vm.prank(supplier);
        tally.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, string(new bytes(128)));
    }

    function test_TinyRepaymentsDoNotBuyATier() public {
        // ten 10 USDT invoices advanced and repaid at once: about 2 USDT of fees
        for (uint256 i = 0; i < 10; i++) {
            uint256 small = _acceptedInvoice(client, 10e6, 30 days);
            _fund(small);
            _settle(small);
        }
        (,, uint32 onTime,,,, uint256 volume) = tally.getClientProfile(client);
        assertEq(onTime, 10);
        assertLt(volume, 100e6);

        // a 50,000 invoice (45,000 ceiling, above 25% of the vault) is still refused, as for a new client
        uint256 big = _acceptedInvoice(client, 50_000e6, 30 days);
        (uint8 verdict,,,,,,) = tally.evaluateInvoiceDetailed(big);
        assertEq(verdict, 2);
    }

    function test_SmallOnTimePaymentDoesNotClearALargeLateOne() public {
        uint256 first = _acceptedInvoice(client, 10_000e6, 30 days);
        _fund(first);
        _settle(first); // 7,000 repaid on time
        uint256 late = _acceptedInvoice(client, 10_000e6, 30 days);
        _fund(late);
        vm.warp(block.timestamp + 31 days);
        _settle(late); // 8,000 repaid late

        uint256 token = _acceptedInvoice(client, 10e6, 30 days);
        _fund(token);
        _settle(token); // 8 USDT on time
        (,,,,, bool lastWasLate,) = tally.getClientProfile(client);
        assertTrue(lastWasLate);

        uint256 real = _acceptedInvoice(client, 12_000e6, 30 days);
        assertEq(_fund(real), 8_400e6); // tier 1 (the late flag still costs a tier), at least the late 8,000
        _settle(real); // on time and as large as the late one: the record recovers
        (,,,,, lastWasLate,) = tally.getClientProfile(client);
        assertFalse(lastWasLate);
    }

    function test_DepositsPauseWhileOverduePrincipalIsMarkedDown() public {
        uint256 id = _acceptedInvoice(client, 10_000e6, 30 days);
        _fund(id);
        vm.warp(block.timestamp + 30 days + 1);
        tally.flagOverdue(id); // the share price drops by the 7,000 principal
        usdt.mint(sybil, 93_000e6);
        vm.prank(sybil);
        vm.expectRevert("TALLY_DEPOSITS_PAUSED_OVERDUE"); // no buying in at the marked-down price
        tally.deposit(93_000e6);

        _settle(id);
        vm.prank(sybil);
        tally.deposit(93_000e6);
    }

    function test_AdvanceNeedsAcceptanceEvenIfTheCircuitSaysYes() public {
        vm.startPrank(owner);
        TallyProtocol loose = new TallyProtocol(address(usdt), treasury, address(new AlwaysApproveTier3()));
        loose.setClientCreditLimit(client, 50_000e6);
        vm.stopPrank();
        vm.startPrank(lp);
        usdt.approve(address(loose), type(uint256).max);
        loose.deposit(10_000e6);
        vm.stopPrank();

        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        uint256 id = loose.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, "file:test");
        vm.prank(supplier);
        vm.expectRevert("TALLY_NOT_ADVANCEABLE"); // not accepted
        loose.requestAdvance(id);

        vm.prank(client);
        loose.acceptInvoice(id, docSha);
        vm.prank(supplier);
        loose.requestAdvance(id);
        vm.prank(supplier);
        vm.expectRevert("TALLY_NOT_ADVANCEABLE"); // already funded
        loose.requestAdvance(id);
        assertEq(loose.totalPrincipalDeployed(), 900e6);
    }

    function test_AdapterProposalsExpireAndDoNotOutliveAnInstantSwap() public {
        PureBooleanCreditPolicy standIn = new PureBooleanCreditPolicy();
        vm.prank(owner);
        tally.setCircuitAdapter(address(standIn));
        vm.warp(block.timestamp + 14 days + 1);
        vm.prank(owner);
        vm.expectRevert("TALLY_PROPOSAL_EXPIRED");
        tally.executeCircuitAdapter();

        TallyProtocol fresh = _vault(1_000e6);
        vm.prank(owner);
        fresh.setCircuitAdapter(address(standIn)); // LPs are in: only proposed
        uint256 shares = fresh.shareBalance(lp);
        vm.prank(lp);
        fresh.withdraw(shares);
        vm.prank(owner);
        fresh.setCircuitAdapter(address(adapter)); // no LPs left: instant, and the old proposal is gone
        assertEq(fresh.pendingAdapter(), address(0));
        vm.prank(owner);
        vm.expectRevert("TALLY_NO_PENDING_ADAPTER");
        fresh.executeCircuitAdapter();
    }

    function test_DisputedInvoiceCanBeCancelledAndItsDocumentReused() public {
        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        uint256 id = tally.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, "file:test");
        vm.prank(client);
        tally.disputeInvoice(id, "wrong amount");
        vm.prank(supplier);
        tally.cancelInvoice(id);
        assertEq(uint8(tally.getInvoice(id).status), uint8(TallyProtocol.InvoiceStatus.CANCELLED));
        assertEq(tally.disputeReason(id), "wrong amount"); // the reason stays readable

        vm.prank(supplier);
        uint256 again = tally.createInvoice(client, 900e6, uint64(block.timestamp + 30 days), commitment, "file:test");
        vm.prank(client);
        tally.acceptInvoice(again, docSha);
    }

    // ------------------------------------------------------------------ share accounting (fuzzed)
    function testFuzz_DepositThenWithdrawNeverProfits(uint256 amount) public {
        uint256 id = _acceptedInvoice(client, 1_000e6, 30 days);
        _fund(id);
        _settle(id); // fee in the vault: share price above 1
        amount = bound(amount, 1e6, 1_000_000e6);
        address a = address(0x4444);
        usdt.mint(a, amount);
        vm.startPrank(a);
        usdt.approve(address(tally), amount);
        uint256 back = tally.withdraw(tally.deposit(amount));
        vm.stopPrank();
        assertLe(back, amount);
    }

    function testFuzz_FirstDepositorCannotStealFromTheNext(uint256 donation) public {
        donation = bound(donation, 1, 1_000_000e6);
        TallyProtocol fresh = _vault(0);
        address attacker = address(0x4444);
        address victim = address(0x5555);
        usdt.mint(attacker, donation + 1);
        usdt.mint(victim, 1_000e6);

        vm.startPrank(attacker);
        usdt.approve(address(fresh), 1);
        fresh.deposit(1);
        usdt.transfer(address(fresh), donation); // raises the share price without minting shares
        vm.stopPrank();

        vm.startPrank(victim);
        usdt.approve(address(fresh), 1_000e6);
        uint256 shares = fresh.deposit(1_000e6);
        vm.stopPrank();
        // the 1e6 virtual offset leaves the victim at most one share of rounding, worth about donation / 1e6
        assertGe(fresh.convertToAssets(shares), 1_000e6 - donation / 1e6 - 2);
    }
}

/// @notice A circuit that approves everything at 90%: stands for a faulty or swapped processor.
contract AlwaysApproveTier3 is ITallyCircuitAdapter {
    function evaluate(uint256) external pure returns (uint8 verdict, uint8 tier) {
        return (3, 3);
    }

    function processorAddress() external view returns (address) {
        return address(this);
    }

    function circuitId() external pure returns (uint256) {
        return 0;
    }

    function isLiveTapeOut() external pure returns (bool) {
        return false;
    }
}
