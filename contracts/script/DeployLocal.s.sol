// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/TallyProtocol.sol";
import "../src/TapeOutCircuitAdapter.sol";
import "../src/CreditPolicyNetlist.sol";
import "../src/MockUSDT.sol";
import "../test/mocks/MockTapeOut.sol";

/// @notice Local rehearsal on anvil only (never mainnet): MockUSDT, a mock processor that really executes the
///         CreditPolicyGate netlist, the pinned adapter, TallyProtocol, credit lines and demo balances.
///
///   anvil
///   forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast
///
/// Anvil accounts: 0 owner · 1 LP · 2 supplier · 3 client A · 4 client B · 5 wallet without a credit line.
contract DeployLocal is Script {
    // anvil's first default private key (public knowledge, worthless on any real chain)
    uint256 constant ANVIL_KEY_0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;

    function run() external {
        require(block.chainid == 31337, "DeployLocal is for anvil (chain 31337) only");
        string memory mnemonic = "test test test test test test test test test test test junk";

        vm.startBroadcast(ANVIL_KEY_0);
        MockUSDT usdt = new MockUSDT();
        MockTapeOutCircuits circuits = new MockTapeOutCircuits();
        uint256 id = circuits.tapeout(CreditPolicyNetlist.NETLIST, CreditPolicyNetlist.N_IN, CreditPolicyNetlist.N_OUT);
        // factory = 0 skips the isCPU check: there is no TapeOut factory on a local chain
        TapeOutCircuitAdapter adapter =
            new TapeOutCircuitAdapter(address(0), address(circuits), id, keccak256(CreditPolicyNetlist.NETLIST));
        TallyProtocol tally = new TallyProtocol(address(usdt), vm.addr(vm.deriveKey(mnemonic, 9)), address(adapter));

        tally.setClientCreditLimit(vm.addr(vm.deriveKey(mnemonic, 3)), 25_000e6);
        tally.setClientCreditLimit(vm.addr(vm.deriveKey(mnemonic, 4)), 25_000e6);
        for (uint32 i = 0; i < 6; i++) {
            usdt.mint(vm.addr(vm.deriveKey(mnemonic, i)), 50_000e6);
        }
        vm.stopBroadcast();

        console2.log("VITE_TALLY_PROTOCOL=%s", address(tally));
        console2.log("VITE_USDT_ADDRESS=%s", address(usdt));
    }
}
