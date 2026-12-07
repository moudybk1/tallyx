// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice TapeOut circuits contract of a processor (an ERC-721 whose tokens are circuits).
/// @dev Signatures and selectors match the live X Layer contracts (TAP-02):
///      eval(uint256,bytes)            0x934d06ea  - combinational run, reverts for circuits with LATCH state
///      circuitInfo(uint256)           0x084d60f1  - (nIn, nOut, nState, gateCount)
///      netlist(uint256)               0x3fc4be56  - the taped-out NAND cells
///      Input/output bits are packed LSB-first: bit i lives in byte i>>3 at position i&7.
interface ITapeOutCircuits {
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);

    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);

    function netlist(uint256 id) external view returns (bytes memory);
}

/// @notice TapeOut processor factory on X Layer mainnet: 0x1f09DAeFA827f02CBb40967cc91b259763760761.
interface ITapeOutFactory {
    function isCPU(address) external view returns (bool);
}

/// @notice What TallyProtocol needs from a credit policy: 11 input bits in, (verdict, advance tier) out.
interface ITallyCircuitAdapter {
    function evaluate(uint256 inputBits) external view returns (uint8 verdict, uint8 tier);

    function processorAddress() external view returns (address);

    function circuitId() external view returns (uint256);

    function isLiveTapeOut() external view returns (bool);
}

/// @title CreditPolicyReference
/// @notice The CreditPolicyGate written out in Solidity. It is the readable spec of the circuit, and the
///         fallback used before tape-out. circuit/build_credit_policy.py checks the NAND netlist against the
///         same rules for all 2,048 inputs, and the Foundry suite checks this library against the netlist too.
library CreditPolicyReference {
    uint256 internal constant N_IN = 11;
    uint256 internal constant N_OUT = 5;

    /// @param x 11-bit word: E D F A T L H0 H1 K Lt C (bit 0 first)
    function evaluate(uint256 x) internal pure returns (uint8 verdict, uint8 tier) {
        uint8 safety = _safety(x);
        if (safety != 3) return (safety, 0);
        uint256 score = _score(x);
        if (score == 0) return (2, 0); // 010 REJECT_CREDIT_POLICY
        return (3, uint8(score));
    }

    /// @dev Safety verdict, unchanged from the V3 UnderwriteGate. 011 only when all six safety bits are 1.
    function _safety(uint256 x) private pure returns (uint8) {
        uint256 e = x & 1;
        uint256 d = (x >> 1) & 1;
        uint256 f = (x >> 2) & 1;
        uint256 a = (x >> 3) & 1;
        uint256 t = (x >> 4) & 1;
        uint256 l = (x >> 5) & 1;
        uint256 y0 = e & ((1 - d) | (f & ((1 - a) | t)));
        uint256 y1 = e & ((1 - d) | (f & a & ((1 - t) | l)));
        uint256 y2 = e & ((1 - d) | (1 - f) | (a & ((1 - t) | (1 - l))));
        return uint8((y2 << 2) | (y1 << 1) | y0);
    }

    /// @dev Credit score 0..3: base from on-time history (1 / 2 / 3 / 3), minus one step for a late last
    ///      settlement, minus one step for concentration (skipped for 10+ on-time clients); a past default
    ///      makes it 0.
    function _score(uint256 x) private pure returns (uint256) {
        if (((x >> 8) & 1) == 1) return 0; // K: client has defaulted before
        uint256 bucket = (x >> 6) & 3; // H1 H0
        uint256 base = bucket == 0 ? 1 : (bucket == 1 ? 2 : 3);
        uint256 penalty = ((x >> 9) & 1) + (bucket == 3 ? 0 : ((x >> 10) & 1));
        return base > penalty ? base - penalty : 0;
    }
}

/// @title TapeOutCircuitAdapter
/// @notice Runs Tally's CreditPolicyGate on a real TapeOut processor on X Layer, pinned at deploy time:
///         the processor must be one the TapeOut factory created, the circuit must have the exact shape
///         (11 in, 5 out, no LATCH), and, unless disabled, its netlist must be byte-identical to the one in
///         this repository.
contract TapeOutCircuitAdapter is ITallyCircuitAdapter {
    address public immutable override processorAddress;
    uint256 public immutable override circuitId;
    bytes32 public immutable netlistHash;

    constructor(address factory, address processor, uint256 id, bytes32 expectedNetlistHash) {
        require(processor != address(0), "TALLY_ZERO_PROCESSOR");
        if (factory != address(0)) {
            require(ITapeOutFactory(factory).isCPU(processor), "TALLY_NOT_A_TAPEOUT_PROCESSOR");
        }
        (uint32 nIn, uint32 nOut, uint32 nState,) = ITapeOutCircuits(processor).circuitInfo(id);
        require(
            nIn == CreditPolicyReference.N_IN && nOut == CreditPolicyReference.N_OUT && nState == 0,
            "TALLY_CIRCUIT_SHAPE"
        );
        bytes32 h = keccak256(ITapeOutCircuits(processor).netlist(id));
        if (expectedNetlistHash != bytes32(0)) {
            require(h == expectedNetlistHash, "TALLY_NETLIST_MISMATCH");
        }
        processorAddress = processor;
        circuitId = id;
        netlistHash = h;
    }

    function evaluate(uint256 inputBits) external view override returns (uint8 verdict, uint8 tier) {
        bytes memory input = new bytes(2); // 11 bits -> 2 bytes, LSB-first
        input[0] = bytes1(uint8(inputBits & 0xFF));
        input[1] = bytes1(uint8((inputBits >> 8) & 0x07));
        bytes memory out = ITapeOutCircuits(processorAddress).eval(circuitId, input);
        require(out.length >= 1, "TALLY_BAD_CIRCUIT_OUTPUT");
        uint8 o = uint8(out[0]);
        verdict = o & 0x07;
        tier = (o >> 3) & 0x03;
    }

    /// @notice True while the circuit's netlist on X Layer still hashes to the value pinned at deploy.
    function verifyPinnedNetlist() external view returns (bool) {
        return keccak256(ITapeOutCircuits(processorAddress).netlist(circuitId)) == netlistHash;
    }

    function isLiveTapeOut() external pure override returns (bool) {
        return true;
    }
}

/// @title PureBooleanCreditPolicy
/// @notice Pre-tape-out stand-in with the same answers as the circuit. isLiveTapeOut() is false so the UI can
///         say plainly that the decision is not coming from a TapeOut circuit yet.
contract PureBooleanCreditPolicy is ITallyCircuitAdapter {
    function evaluate(uint256 inputBits) external pure override returns (uint8 verdict, uint8 tier) {
        return CreditPolicyReference.evaluate(inputBits);
    }

    function processorAddress() external view override returns (address) {
        return address(this);
    }

    function circuitId() external pure override returns (uint256) {
        return 0;
    }

    function isLiveTapeOut() external pure override returns (bool) {
        return false;
    }
}
