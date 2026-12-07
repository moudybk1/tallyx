# 06 — Security, cryptography and threat model (V4)

## What is private and what is public

| Data | Where | Who can read it |
|---|---|---|
| Invoice PDF | ciphertext only (AES-256-GCM, fresh 256-bit key and 96-bit IV per invoice), in a `.tally.json` file the supplier sends | whoever has the file **and** the `#k=` key |
| Decryption key | `#k=` part of the payment link; browsers never send the fragment to a server | whoever has the link |
| sha256(pdf) | revealed by the client in `acceptInvoice` calldata | public after acceptance |
| keccak256(sha256(pdf)) | `docCommitment` on chain and inside the ciphertext file | public |
| Supplier, client, face value, due date, advance | on chain | **public** |

So Tally keeps the **document** confidential, not the commercial relationship. The pitch must say exactly that.

## Proof of document access (fixes V3)

V3 stored `sha256(pdf)` on chain and asked the client to submit the same value as "proof of decryption" — anyone could
copy it from storage or events. V4 stores only `keccak256(sha256(pdf))`. `acceptInvoice(id, docSha256)` checks the
preimage, which the client can only get from the decrypted file (or from the supplier). It proves the accepting wallet
had access to the exact document; it cannot prove a human read it. The ciphertext file no longer carries the plain hash.

## Threats and mitigations

| Threat | Severity | Mitigation in V4 |
|---|---|---|
| **Fake client**: supplier invoices a second wallet it controls, accepts, draws the advance | Critical | Credit lines are **always enforced** (no switch). A client with no credit line set by the owner cannot be advanced against. Test: `test_SybilClientCannotDrainVault`. |
| Collusion with a whitelisted client | High | Credit line caps exposure per client; concentration bit C in the circuit; new clients start at 70 %; one default sets K = 1 and the circuit refuses that client from then on. |
| Operator loosens the credit policy | High | Policy lives in a taped-out circuit. Adapter swap after the first LP deposit waits `CIRCUIT_TIMELOCK` (7 days, event emitted so LPs can exit); `freezeCircuit()` makes it permanent (only allowed on a live TapeOut adapter). |
| Wrong or swapped circuit behind the adapter | High | `TapeOutCircuitAdapter` constructor requires `factory.isCPU(processor)`, shape 11/5/0, and (unless `SKIP_NETLIST_PIN`) `keccak256(netlist(id))` equal to the repo netlist. `verifyPinnedNetlist()` re-checks at any time. |
| TapeOut processor upgrade (beacon proxy, factory multisig) | Medium | Out of Tally's control; disclosed. Pinned netlist hash plus the exhaustive check script let anyone detect a behaviour change. |
| Double financing | Critical | `usedDocCommitments` blocks re-registering a document; circuit bit F returns 100 on a second draw. |
| Informed LPs exit at a stale price while an invoice is late | Medium | `flagOverdue(id)` is permissionless the second an invoice is late and removes its principal from `totalVaultAssets()` at once. |
| Default | High | 30-day grace, then permissionless `writeOffDefault`; late penalty 0.2 %/day comes out of the supplier reserve first; later payment is still accepted as a recovery to LPs. |
| Liquidity crunch | Medium | Advances only while deployed + 90 % ceiling ≤ 85 % of gross assets (bit L); `withdraw` needs liquid USDT. |
| First-depositor share inflation | High | Virtual offset 1e6 on both sides of the share math. |
| Re-entrancy | High | `nonReentrant` on deposit, withdraw, requestAdvance, settle, write-off; state written before transfers. |

## What V4 does **not** do (say so if asked)

* No KYB / legal enforcement of the receivable: credit lines are set by the vault owner off chain.
* No privacy for amounts or counterparties.
* Not audited. Not compiled in the authoring environment — run `forge build && forge test` before deploying.
