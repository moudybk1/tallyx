// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/CreditPolicyNetlist.sol";

/// @dev Selectors checked against live X Layer processors (see docs/09):
///      transistors() 0x6fbd1719, NAND() 0x3bcce6c9, mint(uint256,uint256) 0x1b2ef1ca, mintPrice() 0x6817c76c,
///      protocolFee() 0xb0e21e8a, balanceOf(address,uint256) 0x00fdd58e, TAPEOUT_FEE() 0xadfb2b69,
///      nextId() 0x61b8ce8c, tapeout(bytes,uint32,uint32) 0x7bd3ac1d.
interface ITapeOutCircuitsWrite {
    function transistors() external view returns (address);
    function TAPEOUT_FEE() external view returns (uint256);
    function nextId() external view returns (uint256);
    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external payable;
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
    function netlist(uint256 id) external view returns (bytes memory);
}

interface ITapeOutTransistors {
    function NAND() external view returns (uint256);
    function mintPrice() external view returns (uint256);
    function protocolFee() external view returns (uint256);
    function balanceOf(address account, uint256 id) external view returns (uint256);
    function mint(uint256 id, uint256 amount) external payable;
}

/// @notice Mints the NAND transistors and tapes out Tally's CreditPolicyGate on an existing TapeOut processor.
///         You do not need your own processor. Older public processors with mint price 0 (for example
///         TapeFun, circuits 0x39e44dba62811e87fde122ca4d6c082568a384d0) take about 0.00066 OKB per mint call
///         plus TAPEOUT_FEE() (0.0013 OKB on 2 Dec 2026). Re-read the logged fees before broadcasting.
///
///  forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url https://rpc.xlayer.tech \
///      --broadcast --slow   (env: DEPLOYER_PRIVATE_KEY, TAPEOUT_CIRCUITS)
contract TapeOutCreditPolicy is Script {
    function run() external {
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address me = vm.addr(key);
        ITapeOutCircuitsWrite circuits = ITapeOutCircuitsWrite(vm.envAddress("TAPEOUT_CIRCUITS"));
        ITapeOutTransistors trans = ITapeOutTransistors(circuits.transistors());

        uint256 gates = CreditPolicyNetlist.GATES;
        uint256 nandId = trans.NAND();
        uint256 price = trans.mintPrice();
        uint256 proto = trans.protocolFee();
        uint256 fee = circuits.TAPEOUT_FEE();
        uint256 have = trans.balanceOf(me, nandId);
        uint256 expectedId = circuits.nextId();

        console2.log("Transistors contract:", address(trans));
        console2.log("NAND token id:", nandId);
        console2.log("NAND needed / held:", gates, have);
        console2.log("mintPrice (wei):", price);
        console2.log("protocolFee (raw):", proto);
        console2.log("TAPEOUT_FEE (wei):", fee);
        console2.log("Expected circuit id:", expectedId);
        // Newer processors charge the protocol fee in BEM (raw value around 1e6) and need a BEM approval.
        require(proto == 0 || proto > 1e9, "Processor wants BEM for minting: pick an older public processor");

        vm.startBroadcast(key);
        if (have < gates) {
            uint256 toMint = gates - have;
            trans.mint{value: toMint * price + proto}(nandId, toMint);
        }
        circuits.tapeout{value: fee}(
            CreditPolicyNetlist.NETLIST, CreditPolicyNetlist.N_IN, CreditPolicyNetlist.N_OUT
        );
        vm.stopBroadcast();

        (uint32 nIn, uint32 nOut, uint32 nState, uint32 g) = circuits.circuitInfo(expectedId);
        bool same = keccak256(circuits.netlist(expectedId)) == keccak256(CreditPolicyNetlist.NETLIST);
        console2.log("Circuit id:", expectedId);
        console2.log("Shape nIn/nOut/nState/gates:", nIn, nOut);
        console2.log("  ", nState, g);
        console2.log("Netlist byte-identical to repo:", same);
        console2.log("Next: TAPEOUT_CIRCUITS + CREDIT_POLICY_CIRCUIT_ID into .env, then DeployXLayer or SwitchToLiveCircuit");
    }
}
