// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Stands in for the TapeOut processor factory (isCPU only).
contract MockTapeOutFactory {
    mapping(address => bool) public isCPU;

    function setCPU(address p, bool on) external {
        isCPU[p] = on;
    }
}

/// @notice Stands in for a TapeOut processor's circuits contract. Unlike a lookup-table mock, it really runs
///         the TAP-02 NAND cells it was given, with the same conventions as X Layer: signal 0 = 0, signal 1 = 1,
///         inputs from signal 2, eval() returns the last nOut gate signals, bits packed LSB-first.
contract MockTapeOutCircuits {
    struct Circuit {
        bytes netlist;
        uint32 nIn;
        uint32 nOut;
    }

    mapping(uint256 => Circuit) internal circuits;
    uint256 public nextId = 1;

    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external returns (uint256 id) {
        require(nl.length > 0 && nl.length % 7 == 0, "bad netlist");
        require(nOut > 0 && nOut <= nl.length / 7, "bad nOut");
        id = nextId++;
        Circuit storage c = circuits[id];
        c.netlist = nl;
        c.nIn = nIn;
        c.nOut = nOut;
    }

    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount) {
        Circuit storage c = circuits[id];
        return (c.nIn, c.nOut, 0, uint32(c.netlist.length / 7));
    }

    function netlist(uint256 id) external view returns (bytes memory) {
        return circuits[id].netlist;
    }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory out) {
        Circuit storage c = circuits[id];
        require(c.netlist.length > 0, "no circuit");
        bytes memory nl = c.netlist;
        uint256 nIn = c.nIn;
        uint256 nOut = c.nOut;
        uint256 gates = nl.length / 7;
        bytes memory v = new bytes(2 + nIn + gates);
        v[1] = 0x01;
        for (uint256 i = 0; i < nIn; ++i) {
            uint256 byteIndex = i >> 3;
            if (byteIndex < inputs.length && ((uint8(inputs[byteIndex]) >> (i & 7)) & 1) == 1) {
                v[2 + i] = 0x01;
            }
        }
        for (uint256 k = 0; k < gates; ++k) {
            uint256 o = k * 7;
            require(nl[o] == 0x00, "only NAND");
            uint256 a = _u24(nl, o + 1);
            uint256 b = _u24(nl, o + 4);
            require(a < 2 + nIn + k && b < 2 + nIn + k, "forward ref");
            if (!(v[a] == 0x01 && v[b] == 0x01)) v[2 + nIn + k] = 0x01;
        }
        out = new bytes((nOut + 7) / 8);
        uint256 first = 2 + nIn + gates - nOut;
        for (uint256 j = 0; j < nOut; ++j) {
            if (v[first + j] == 0x01) {
                out[j >> 3] = bytes1(uint8(out[j >> 3]) | uint8(1 << (j & 7)));
            }
        }
    }

    function _u24(bytes memory b, uint256 at) private pure returns (uint256) {
        return (uint256(uint8(b[at])) << 16) | (uint256(uint8(b[at + 1])) << 8) | uint256(uint8(b[at + 2]));
    }
}
