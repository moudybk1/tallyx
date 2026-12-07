// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/TallyProtocol.sol";
import "../src/TapeOutCircuitAdapter.sol";
import "../src/CreditPolicyNetlist.sol";
import "../src/MockUSDT.sol";

/// @notice Deploys Tally on X Layer mainnet (chain 196). TapeOut is not on X Layer testnet.
///
/// Env:
///   TREASURY_ADDRESS                                         required
///   DEPLOYER_PRIVATE_KEY  or none, to sign in a browser wallet: forge script ... --browser --sender <deployer>
///   USDT_ADDRESS        USDT0 is 0x779Ded0c9e1022225f8E0630b35a9b54bE713736; leave empty to deploy MockUSDT
///   TAPEOUT_FACTORY     defaults to 0x1f09DAeFA827f02CBb40967cc91b259763760761
///   TAPEOUT_CIRCUITS + CREDIT_POLICY_CIRCUIT_ID   set both to bind the live circuit now; else the stand-in is used
///   SKIP_NETLIST_PIN    "true" only if the processor's netlist() bytes differ in format from the repo bytes
///   DEMO_CLIENT, DEMO_CLIENT_LIMIT                optional credit line for the demo client (6 decimals)
contract DeployXLayer is Script {
    address constant DEFAULT_FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;

    function run() external {
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        address treasury = vm.envAddress("TREASURY_ADDRESS");
        address usdtAddr = vm.envOr("USDT_ADDRESS", address(0));
        address factory = vm.envOr("TAPEOUT_FACTORY", DEFAULT_FACTORY);
        address circuitsAddr = vm.envOr("TAPEOUT_CIRCUITS", address(0));
        uint256 circuitId = vm.envOr("CREDIT_POLICY_CIRCUIT_ID", uint256(0));
        bool skipPin = vm.envOr("SKIP_NETLIST_PIN", false);
        address demoClient = vm.envOr("DEMO_CLIENT", address(0));
        uint256 demoLimit = vm.envOr("DEMO_CLIENT_LIMIT", uint256(25_000e6));
        require(block.chainid == 196, "DeployXLayer is for X Layer mainnet (chain 196)");
        // Half a circuit config would quietly deploy the stand-in, and one dust deposit then puts the live circuit
        // seven days away. Set both, or neither for a deliberate stand-in deploy.
        require(
            (circuitsAddr == address(0)) == (circuitId == 0), "Set TAPEOUT_CIRCUITS and CREDIT_POLICY_CIRCUIT_ID together"
        );

        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();

        if (usdtAddr == address(0)) {
            usdtAddr = address(new MockUSDT());
            console2.log("Deployed demo MockUSDT:", usdtAddr);
        }

        address adapterAddr;
        if (circuitsAddr != address(0) && circuitId != 0) {
            bytes32 pin = skipPin ? bytes32(0) : keccak256(CreditPolicyNetlist.NETLIST);
            adapterAddr = address(new TapeOutCircuitAdapter(factory, circuitsAddr, circuitId, pin));
            console2.log("Live TapeOut adapter (pinned):", adapterAddr);
        } else {
            adapterAddr = address(new PureBooleanCreditPolicy());
            console2.log("Stand-in policy (NOT a TapeOut circuit yet):", adapterAddr);
        }

        TallyProtocol protocol = new TallyProtocol(usdtAddr, treasury, adapterAddr);
        if (demoClient != address(0)) {
            protocol.setClientCreditLimit(demoClient, demoLimit);
        }
        vm.stopBroadcast();

        console2.log("TallyProtocol:", address(protocol));
        console2.log("USDT token:", usdtAddr);
        console2.log("Treasury:", treasury);
        if (demoClient != address(0)) console2.log("Credit line set for demo client:", demoClient);
    }
}

/// @notice Points an existing TallyProtocol at the live circuit. Instant before the first LP deposit,
///         otherwise it starts the 7-day timelock (run executeCircuitAdapter() after it).
contract SwitchToLiveCircuit is Script {
    address constant DEFAULT_FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;

    function run() external {
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        TallyProtocol protocol = TallyProtocol(vm.envAddress("TALLY_PROTOCOL"));
        address factory = vm.envOr("TAPEOUT_FACTORY", DEFAULT_FACTORY);
        address circuitsAddr = vm.envAddress("TAPEOUT_CIRCUITS");
        uint256 circuitId = vm.envUint("CREDIT_POLICY_CIRCUIT_ID");
        bool skipPin = vm.envOr("SKIP_NETLIST_PIN", false);

        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();
        bytes32 pin = skipPin ? bytes32(0) : keccak256(CreditPolicyNetlist.NETLIST);
        TapeOutCircuitAdapter live = new TapeOutCircuitAdapter(factory, circuitsAddr, circuitId, pin);
        protocol.setCircuitAdapter(address(live));
        vm.stopBroadcast();

        console2.log("Live adapter:", address(live));
        console2.log("Now active:", address(protocol.circuitAdapter()) == address(live));
    }
}
