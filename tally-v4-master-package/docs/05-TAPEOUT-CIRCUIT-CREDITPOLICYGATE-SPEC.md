# 05 — CreditPolicyGate: the TapeOut circuit that decides the advance

## Why a circuit, and why this one

V3's `UnderwriteGate` only answered "are all six safety flags 1?" — a 6-input AND with error labels. Solidity had
already computed every flag, so the circuit added nothing a judge could not replace with one `require`.

V4 moves the **credit policy** into the circuit: how much of an invoice the vault advances (70 %, 80 %, 90 % or nothing)
given the client's on-chain repayment record. That rule is exactly what LPs need to trust and what an operator would be
tempted to loosen quietly. Taped out, it cannot be edited; anyone can run all 2,048 inputs through `eval()` for free and
see the whole policy; and the vault can only swap it after a 7-day timelock, or never once `freezeCircuit()` is called.

Division of labour: **Solidity measures facts** (is the client late, how many on-time payments, how big is its share of
the vault). **The circuit decides policy** (what those facts are worth).

## Interface

* 11 inputs, 5 outputs, 0 LATCH, **94 NAND gates**, 658 netlist bytes (`circuit/credit_policy_gate.netlist.json`).
* Input word, bit 0 first (packed into 2 bytes, LSB-first):

| Bit | Name | 1 means | Measured in `TallyProtocol` as |
|---|---|---|---|
| 0 | E | invoice exists | `inv.supplier != 0` |
| 1 | D | not disputed, not defaulted, not past due | status and `block.timestamp <= dueDate` |
| 2 | F | not funded yet | status not FUNDED / SETTLED / DEFAULTED |
| 3 | A | client accepted with document proof | status == ACCEPTED |
| 4 | T | tenor within 60 days | `dueDate <= now + 60 days` |
| 5 | L | liquidity and 85 % utilization cap hold **for the 90 % ceiling** | `_safetyBits` |
| 6–7 | H0, H1 | on-time history bucket: 0 = none, 1 = 1–2, 2 = 3–9, 3 = 10+ | `historyBucket(client)` |
| 8 | K | client has defaulted before | `defaultCount > 0` |
| 9 | Lt | client's last settlement was late | `lastWasLate` |
| 10 | C | client exposure + 90 % ceiling > 25 % of vault assets | `_creditBits` |

* Outputs, bit 0 first (1 byte): `y0 y1 y2` = verdict, `t0 t1` = advance tier.

| Verdict | Code | Meaning |
|---|---|---|
| 000 | 0 | invalid / unknown invoice |
| 001 | 1 | wait for client acceptance |
| **010** | 2 | **rejected by credit policy** (was reserved in V3) |
| 011 | 3 | approve — advance at `tier` |
| 100 | 4 | already funded (anti double-financing) |
| 101 | 5 | not enough liquidity / utilization cap |
| 110 | 6 | tenor above 60 days |
| 111 | 7 | disputed, defaulted or overdue |

| Tier | Advance | Supplier reserve left (30-day invoice) |
|---|---|---|
| 1 | 70 % | 28.0 % |
| 2 | 80 % | 18.0 % |
| 3 | 90 % | 8.0 % |

## The policy, in one paragraph

Safety first: unless E, D, F, A, T and L are all 1, the circuit returns the V3 safety verdict and tier 0. Otherwise it
scores the client: base 1 with no history, 2 with 1–2 on-time payments, 3 with 3 or more; minus 1 if the last
settlement was late; minus 1 if the client would exceed 25 % of the vault (clients with 10+ on-time payments skip this
step); any past default makes the score 0. Score 0 → verdict 010; score 1–3 → verdict 011 with that tier.

Distribution over all 2,048 inputs: 1,024 invalid, 512 hold, 256 already funded, 128 wait, 64 tenor, 32 liquidity,
**20 credit-policy rejections, 4 × 70 %, 5 × 80 %, 3 × 90 %**.

## How it is built and checked

* `python3 circuit/build_credit_policy.py` (stdlib only) builds the NAND netlist from the single reference function,
  simulates it on all 2,048 inputs, and writes the BLIF, the netlist JSON, `test_vectors.json` and
  `contracts/src/CreditPolicyNetlist.sol`. It stops on the first mismatch.
* `contracts/src/TapeOutCircuitAdapter.sol` holds `CreditPolicyReference`, the same rules in Solidity.
* `forge test` tapes the real netlist bytes into `MockTapeOutCircuits`, which **executes the NAND cells** (not a lookup
  table), and checks all 2,048 inputs against `CreditPolicyReference`.

## Tape-out

Two ways, both on X Layer mainnet:
1. `forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url https://rpc.xlayer.tech --broadcast`
   with `TAPEOUT_CIRCUITS` set: mints 94 NAND if needed and calls `tapeout(netlist, 11, 5)`, then prints the circuit id
   and whether the stored netlist is byte-identical.
2. Import `circuit/credit_policy_gate.blif` on the tapeout.net canvas and tape out there (note: other builders report
   the mobile OKX browser hides BLIF import; use desktop).

Then bind it: `DeployXLayer` with `TAPEOUT_CIRCUITS` + `CREDIT_POLICY_CIRCUIT_ID`, or `SwitchToLiveCircuit` on an
existing deployment (instant before the first LP deposit, 7-day timelock after).
