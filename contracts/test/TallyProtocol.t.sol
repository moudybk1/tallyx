// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/TallyProtocol.sol";
import "../src/TapeOutCircuitAdapter.sol";
import "../src/CreditPolicyNetlist.sol";
import "../src/MockUSDT.sol";
import "./mocks/MockTapeOut.sol";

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

    function _acceptedInvoice(address payer, uint256 face, uint256 tenor) internal returns (uint256 id) {
        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        id = tally.createInvoice(payer, face, uint64(block.timestamp + tenor), commitment, "file:test");
        vm.prank(payer);
        tally.acceptInvoice(id, docSha);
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
        vm.startPrank(owner);
        TallyProtocol small = new TallyProtocol(address(usdt), treasury, address(adapter));
        small.setClientCreditLimit(client, 50_000e6);
        vm.stopPrank();
        vm.startPrank(lp);
        usdt.approve(address(small), type(uint256).max);
        small.deposit(2_000e6); // 25% cap = 500; a 1,000 invoice has a 900 ceiling
        vm.stopPrank();

        (bytes32 docSha, bytes32 commitment) = _newDoc();
        vm.prank(supplier);
        uint256 id = small.createInvoice(client, 1_000e6, uint64(block.timestamp + 30 days), commitment, "file:test");
        vm.prank(client);
        small.acceptInvoice(id, docSha);

        (uint8 verdict, uint8 tier,,,,,) = small.evaluateInvoiceDetailed(id);
        assertEq(verdict, 2); // 010: new client (base 1) minus concentration (1) = 0
        assertEq(tier, 0);
        vm.prank(supplier);
        vm.expectRevert("TALLY_CIRCUIT_010_CREDIT_POLICY");
        small.requestAdvance(id);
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
}
