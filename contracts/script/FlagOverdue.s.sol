// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/TallyProtocol.sol";

/// @notice Keeper: flags every advanced invoice that is past due, so its principal leaves the share price before an
///         LP who knows can exit at the old price. Anyone may run it; it sends nothing when nothing is late. Run it
///         every few minutes (cron or a shell loop), from a wallet holding a little OKB:
///
///   TALLY_PROTOCOL=0x... KEEPER_PRIVATE_KEY=0x... forge script script/FlagOverdue.s.sol:FlagOverdue \
///       --rpc-url https://rpc.xlayer.tech --broadcast
contract FlagOverdue is Script {
    function run() external {
        TallyProtocol tally = TallyProtocol(vm.envAddress("TALLY_PROTOCOL"));
        vm.startBroadcast(vm.envUint("KEEPER_PRIVATE_KEY"));
        uint256 flagged = flagAll(tally);
        vm.stopBroadcast();
        console2.log("Invoices flagged overdue:", flagged);
    }

    // Limitation: reads every invoice on each run; past a few thousand, keep a cursor or read InvoiceMarkedOverdue logs.
    function flagAll(TallyProtocol tally) public returns (uint256 flagged) {
        uint256 total = tally.nextInvoiceId() - 1;
        for (uint256 start = 1; start <= total; start += 50) {
            TallyProtocol.Invoice[] memory page = tally.getInvoicesRange(start, 50);
            for (uint256 i = 0; i < page.length; i++) {
                TallyProtocol.Invoice memory inv = page[i];
                if (inv.status == TallyProtocol.InvoiceStatus.FUNDED && block.timestamp > inv.dueDate && !inv.overdueMarked) {
                    tally.flagOverdue(inv.id);
                    flagged++;
                }
            }
        }
    }
}
