// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/TallyProtocol.sol";
import "../src/TapeOutCircuitAdapter.sol";
import "../src/CreditPolicyNetlist.sol";
import "../src/MockUSDT.sol";
import "../script/TapeOutCreditPolicy.s.sol"; // ITapeOutCircuitsWrite, ITapeOutTransistors

/// @notice The real tape-out, on a fork of X Layer mainnet: mints the NAND transistors, tapes out the circuit on the
///         live processor and checks it against the reference, so a wrong assumption about TapeOut shows up before any
///         OKB is spent. Skipped unless XLAYER_RPC_URL is set:
///
///   XLAYER_RPC_URL=https://rpc.xlayer.tech forge test --match-contract TapeOutForkTest -vv
///
/// TAPEOUT_CIRCUITS picks another processor, as in the tape-out script.
contract TapeOutForkTest is Test {
    address constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address constant TAPEFUN_CIRCUITS = 0x39E44DbA62811E87fDe122CA4d6c082568a384D0;

    bool internal forked;
    ITapeOutCircuitsWrite internal circuits;
    uint256 internal newestBefore;
    uint256 internal circuitId;

    function setUp() public {
        string memory rpc = vm.envOr("XLAYER_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;

        circuits = ITapeOutCircuitsWrite(vm.envOr("TAPEOUT_CIRCUITS", TAPEFUN_CIRCUITS));
        ITapeOutTransistors trans = ITapeOutTransistors(circuits.transistors());
        uint256 gates = CreditPolicyNetlist.GATES;

        // An address without code: transistors are ERC-1155 tokens, which a contract could only receive with a hook.
        address deployer = makeAddr("deployer");
        vm.deal(deployer, 1 ether);
        vm.startPrank(deployer);
        trans.mint{value: gates * trans.mintPrice() + trans.protocolFee()}(trans.NAND(), gates);
        newestBefore = circuits.nextId();
        circuits.tapeout{value: circuits.TAPEOUT_FEE()}(
            CreditPolicyNetlist.NETLIST, CreditPolicyNetlist.N_IN, CreditPolicyNetlist.N_OUT
        );
        vm.stopPrank();
        circuitId = circuits.nextId();
    }

    /// The adapter as DeployXLayer builds it, minus the netlist pin (checked on its own below).
    function _adapter() internal returns (TapeOutCircuitAdapter) {
        return new TapeOutCircuitAdapter(FACTORY, address(circuits), circuitId, bytes32(0));
    }

    function test_LiveTapeOutHasTheShapeAndNetlistTheAdapterPins() public {
        vm.skip(!forked);
        // nextId() names the newest circuit, so the tape-out script expects nextId() + 1
        assertEq(circuitId, newestBefore + 1, "circuit id");
        (uint32 nIn, uint32 nOut, uint32 nState,) = circuits.circuitInfo(circuitId);
        assertEq(nIn, 11, "nIn");
        assertEq(nOut, 5, "nOut");
        assertEq(nState, 0, "nState");
        // If this fails, netlist() returns another byte format: deploy with SKIP_NETLIST_PIN=true.
        assertEq(keccak256(circuits.netlist(circuitId)), keccak256(CreditPolicyNetlist.NETLIST), "netlist bytes");
        new TapeOutCircuitAdapter(FACTORY, address(circuits), circuitId, keccak256(CreditPolicyNetlist.NETLIST));
    }

    function test_LiveCircuitMatchesTheReferenceOnAll2048Inputs() public {
        vm.skip(!forked);
        TapeOutCircuitAdapter adapter = _adapter();
        vm.pauseGasMetering(); // 2,048 real evals
        for (uint256 x = 0; x < 2048; ++x) {
            (uint8 vChip, uint8 tChip) = adapter.evaluate(x);
            (uint8 vRef, uint8 tRef) = CreditPolicyReference.evaluate(x);
            if (vChip != vRef || tChip != tRef) {
                emit log_named_uint("first mismatching input", x);
                assertEq(vChip, vRef, "verdict");
                assertEq(tChip, tRef, "tier");
            }
        }
    }

    function test_VaultAdvancesThroughTheLiveCircuit() public {
        vm.skip(!forked);
        MockUSDT usdt = new MockUSDT();
        TallyProtocol tally = new TallyProtocol(address(usdt), makeAddr("treasury"), address(_adapter()));
        address lp = makeAddr("lp");
        address supplier = makeAddr("supplier");
        address client = makeAddr("client");
        tally.setClientCreditLimit(client, 10_000e6);

        usdt.mint(lp, 10_000e6);
        vm.startPrank(lp);
        usdt.approve(address(tally), type(uint256).max);
        tally.deposit(10_000e6);
        vm.stopPrank();

        bytes32 docSha = sha256(bytes("fork invoice"));
        vm.prank(supplier);
        uint256 id = tally.createInvoice(
            client, 1_000e6, uint64(block.timestamp + 30 days), keccak256(abi.encodePacked(docSha)), "file:fork"
        );
        vm.prank(client);
        tally.acceptInvoice(id, docSha);

        vm.prank(supplier);
        (uint8 verdict, uint8 tier) = tally.requestAdvance(id);
        assertEq(verdict, 3);
        assertEq(tier, 1); // new client: 70%
        assertEq(usdt.balanceOf(supplier), 700e6);
        assertTrue(tally.circuitAdapter().isLiveTapeOut());
    }
}
