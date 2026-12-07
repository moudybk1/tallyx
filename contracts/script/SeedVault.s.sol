// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/TallyProtocol.sol";

interface IFaucetToken {
    function faucet(uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @notice Seeds the demo vault for judges (README, "Before judging"), with demo USDT only:
///         the owner deposits 10,000 USDT and gives the demo client a 25,000 USDT credit line; three 400 USDT
///         invoices are accepted, advanced and repaid at once, so the client's on-time record (280 + 320 + 320 USDT)
///         lifts it to the 90% tier; two more are left open, one accepted and one advanced.
///         The owner is the supplier and pays the invoices (anyone may pay; the record goes to the client), so the
///         client only signs its acceptances. A client without gas money gets 0.0002 OKB from the owner.
///
/// Env: TALLY_PROTOCOL, DEPLOYER_PRIVATE_KEY (the owner) and CLIENT_PRIVATE_KEY, or, on a fork with --unlocked,
///      OWNER_ADDRESS and CLIENT_ADDRESS instead of the keys.
contract SeedVault is Script {
    uint256 ownerKey;
    uint256 clientKey;
    address owner;
    address client;

    function run() external {
        TallyProtocol tally = TallyProtocol(vm.envAddress("TALLY_PROTOCOL"));
        IFaucetToken usdt = IFaucetToken(tally.usdt());
        ownerKey = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        clientKey = vm.envOr("CLIENT_PRIVATE_KEY", uint256(0));
        owner = ownerKey != 0 ? vm.addr(ownerKey) : vm.envAddress("OWNER_ADDRESS");
        client = clientKey != 0 ? vm.addr(clientKey) : vm.envAddress("CLIENT_ADDRESS");
        require(tally.owner() == owner, "DEPLOYER_PRIVATE_KEY is not the vault owner");
        require(client != owner, "The client must be another wallet");
        bytes32 salt = keccak256(abi.encode(block.timestamp, client)); // fresh documents on every run

        _as(ownerKey, owner);
        usdt.faucet(20_000e6);
        usdt.approve(address(tally), type(uint256).max);
        tally.deposit(10_000e6);
        tally.setClientCreditLimit(client, 25_000e6);
        if (client.balance < 0.0001 ether) payable(client).transfer(0.0002 ether);
        vm.stopBroadcast();

        // three invoices repaid on time: tier 1 (70%), then 2 (80%), then 2, leaving a record for tier 3 (90%)
        for (uint256 k = 0; k < 3; k++) {
            uint256 id = _invoice(tally, salt, k);
            _as(ownerKey, owner);
            tally.requestAdvance(id);
            tally.settleInvoice(id);
            vm.stopBroadcast();
        }
        // left open for judges: one accepted (ready to draw at 90%), one advanced and not yet paid
        _invoice(tally, salt, 3);
        uint256 drawn = _invoice(tally, salt, 4);
        _as(ownerKey, owner);
        tally.requestAdvance(drawn);
        vm.stopBroadcast();

        console2.log("Owner (supplier):", owner);
        console2.log("Demo client:", client);
        console2.log("Invoices now:", tally.nextInvoiceId() - 1);
    }

    /// Owner registers a 400 USDT, 30-day invoice to the client; the client accepts it with the document's SHA-256.
    function _invoice(TallyProtocol tally, bytes32 salt, uint256 k) internal returns (uint256 id) {
        bytes32 docSha = keccak256(abi.encode("tally demo invoice", salt, k));
        _as(ownerKey, owner);
        id = tally.createInvoice(
            client, 400e6, uint64(block.timestamp + 30 days), keccak256(abi.encodePacked(docSha)), "file:demo-seed-invoice"
        );
        vm.stopBroadcast();
        _as(clientKey, client);
        tally.acceptInvoice(id, docSha);
        vm.stopBroadcast();
    }

    function _as(uint256 key, address who) internal {
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast(who);
    }
}
