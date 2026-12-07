# 01 — Architecture (V4)

```text
 Supplier wallet                    Client wallet                      LP wallet
 1 encrypt PDF in browser           3 open link + .tally.json          0 deposit USD₮0
 2 createInvoice(commitment)        4 decrypt, acceptInvoice(sha256)   9 withdraw
 5 requestAdvance  ─────────┐       8 settleInvoice (100 %)
                            │
               ┌────────────▼──────────────────────────────────────────────────────┐
               │ Tally DeWEB app (single HTML file, served from an X Layer DeWEB     │
               │ container). Reads X Layer RPC directly; no backend.                │
               └────────────┬──────────────────────────────────────────────────────┘
                            │
 X Layer mainnet (196)      ▼
 ┌──────────────────────────────────────────────┐      ┌──────────────────────────────────┐
 │ TallyProtocol                                │ 6    │ TapeOutCircuitAdapter (pinned)   │
 │  vault shares, credit lines, client records  ├─────►│  isCPU + shape 11/5/0 + netlist  │
 │  measures 11 facts -> encodeCreditPolicyInput│      │  hash checked at deploy          │
 │  pays advance = face × tier (70/80/90 %)     │◄─────┤  eval(id, 2 bytes) -> 1 byte     │
 │  waterfall, flagOverdue, writeOff, recovery  │ 7    └───────────────┬──────────────────┘
 │  7-day timelock / freeze on the adapter      │                      ▼
 └──────────────────────────────────────────────┘      TapeOut processor (circuits contract)
                                                        CreditPolicyGate: 94 NAND, 11 in, 5 out
```

## What each piece is for

| Piece | Role | Why it is there |
|---|---|---|
| `TallyProtocol` | vault accounting, invoices, client records, payouts | holds funds; measures facts |
| **CreditPolicyGate** (TapeOut) | turns 11 facts into verdict + advance tier | the policy LPs must trust, fixed in a netlist anyone can test |
| `TapeOutCircuitAdapter` | calls `eval(uint256,bytes)` with LSB-first packing | pins processor, shape and netlist so the policy cannot be silently swapped |
| `PureBooleanCreditPolicy` | stand-in before tape-out | identical answers; UI labels it "STAND-IN" |
| X Layer DeWEB | serves the app | page survives the team's servers; nothing to host |
| Browser crypto | AES-256-GCM, sha256, keccak commitment | document stays private; acceptance proves access |

## Data that never leaves the browser
The PDF plaintext and the AES key (the key travels only in the `#k=` part of the link).

## Reads
`getVaultMetrics()` (one struct), `getInvoicesRange()`, `evaluateInvoiceDetailed(id)`, `getClientProfile(client)`.
Reads are sequential because the public X Layer RPC rejects bursts of parallel calls.
