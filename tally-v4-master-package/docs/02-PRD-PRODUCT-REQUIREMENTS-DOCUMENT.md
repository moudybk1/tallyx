# 02 — Product requirements (V4)

## Problem
Service firms paid in stablecoins (dev studios, auditors, agencies) wait 30–60 days on approved invoices. Factoring
vaults that could pay them early ask LPs to trust an operator who sets advance rates and can change them at will.

## Users
| Persona | Needs | Tally gives |
|---|---|---|
| Supplier | cash now, document kept private | 70–90 % the moment the client accepts; cost known upfront (2.0 % ≤30 d, 3.3 % 31–60 d) |
| Client (payer) | to verify the invoice and pay at maturity | DeWEB page, decrypt locally, accept with document proof, pay 100 % at due date |
| LP | yield from real receivables, no hidden policy changes | fee income; policy is a TapeOut circuit, swappable only after 7 days or never once frozen |

## Functional requirements
| ID | Requirement |
|---|---|
| FR-01 | LP deposit / withdraw with virtual-offset share math |
| FR-02 | PDF encrypted in the browser; only ciphertext leaves; `.tally.json` handoff file |
| FR-03 | `createInvoice` stores `keccak256(sha256(pdf))`, never the plain hash; duplicates rejected |
| FR-04 | `acceptInvoice(id, sha256)` only by the client, only with the preimage |
| FR-05 | `requestAdvance` evaluates CreditPolicyGate; pays face × tier; reverts with the circuit's code otherwise |
| FR-06 | Credit line per client always enforced |
| FR-07 | Client record updated on every settlement (on-time / late), write-off (default) and recovery |
| FR-08 | Settlement waterfall: principal + LP fee + late penalty to vault, 0.5 % to treasury, rest to supplier |
| FR-09 | Late penalty 0.2 %/day of face, capped by the supplier reserve |
| FR-10 | `flagOverdue` (anyone) removes late principal from share price at once |
| FR-11 | `writeOffDefault` after 30-day grace (anyone); later payment accepted as recovery to LPs |
| FR-12 | Adapter pinned (factory `isCPU`, shape, netlist hash); swap time-locked 7 days after first deposit; `freezeCircuit` |
| FR-13 | App shows the 11 input bits, verdict, tier, advance amount, client record, and whether the circuit is live |

## Pricing
| Tenor | LP fee | Protocol fee | Supplier cost |
|---|---|---|---|
| ≤ 30 days | 1.5 % | 0.5 % | 2.0 % |
| 31–60 days | 2.8 % | 0.5 % | 3.3 % |
| > 60 days | rejected by the circuit (110) | | |

Advance (from the circuit): 70 % / 80 % / 90 %. Reserve = 100 % − advance − fees, paid back to the supplier at
settlement minus any late penalty.
