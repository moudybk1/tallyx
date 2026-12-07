# Tally — invoice factoring on X Layer where a TapeOut circuit sets the advance rate

**Hackathon:** X Layer Build X Series — TapeOut Accelerate (deadline 7 Dec 2026 23:59 UTC, provisional)
**One line:** Suppliers get 70–90 % of an accepted invoice in USD₮0 at once; how much is decided by **CreditPolicyGate**,
a 94-NAND TapeOut circuit that reads the client's on-chain repayment record — a policy the vault operator cannot quietly
change.

> *Name:* for centuries merchants split a wooden tally stick in two so neither side could forge the debt. Here the
> invoice record lives on X Layer and the rule that prices it lives on a chip.

## What V4 changed (see `FIXES-V4.md` for the full list)

| V3 problem | V4 |
|---|---|
| Adapter called `evaluate(uint256,uint256)`, which TapeOut processors do not have | Real ABI `eval(uint256,bytes)` with LSB-first packing; adapter pins processor (`isCPU`), shape and netlist hash |
| Circuit was a 6-input AND with labels | **CreditPolicyGate**: 11 inputs → verdict + advance tier (70/80/90 %), from on-time history, late flag, defaults, concentration |
| Whitelist off by default → vault could be drained with a fake client | Credit lines always enforced, no switch |
| "Proof of decryption" used a hash already public on chain | Only `keccak256(sha256(pdf))` is public; accepting needs `sha256(pdf)` |
| Owner could swap the circuit at any time | Instant only before the first LP deposit; then 7-day timelock; `freezeCircuit()` makes it permanent |
| Late principal kept counting at full value for 30 days | `flagOverdue` (anyone) removes it from the share price at once; recovery after write-off goes to LPs |
| TapeRelay upload was a guessed REST endpoint with a silent `localStorage` fallback | Honest storage: encrypted `.tally.json` handoff (works across devices) or labelled one-browser rehearsal |
| Default USDT was the dormant bridged token | USD₮0 `0x779Ded0c9e1022225f8E0630b35a9b54bE713736` |

## Repository

| Path | What |
|---|---|
| `circuit/build_credit_policy.py` | builds and checks the circuit (Python stdlib): BLIF, netlist bytes, 2,048 vectors, Solidity constant |
| `circuit/credit_policy_gate.blif` | NAND-only BLIF for the tapeout.net canvas |
| `circuit/credit_policy_gate.netlist.json` | TAP-02 bytes for a direct `tapeout(bytes,uint32,uint32)` |
| `contracts/src/TallyProtocol.sol` | vault, invoices, client records, waterfall, overdue/default/recovery, adapter timelock |
| `contracts/src/TapeOutCircuitAdapter.sol` | pinned live adapter, `CreditPolicyReference`, stand-in |
| `contracts/src/CreditPolicyNetlist.sol` | generated netlist constant |
| `contracts/test/` | Foundry tests incl. a mock processor that **executes** the NAND netlist for all 2,048 inputs |
| `contracts/script/TapeOutCreditPolicy.s.sol` | mints NAND and tapes out on an existing processor |
| `contracts/script/DeployXLayer.s.sol` | `DeployXLayer` and `SwitchToLiveCircuit` |
| `apps/tally-deweb/` | Preact + viem app, builds to one HTML file for DeWEB |
| `docs/` | architecture, PRD, plan, flows, circuit spec, security, design, submission kit, TapeOut facts |

## Quick start

```bash
python3 circuit/build_credit_policy.py          # "OK: 94 NAND gates ... 2048/2048 inputs match"
cd contracts && git init -q 2>/dev/null; forge install foundry-rs/forge-std
forge build && forge test -vv
```

Then follow `docs/08` §2 (tape-out, deploy, app build, DeWEB upload) and `docs/03` for the remaining hours.

## Honest status

* The Solidity and TypeScript were written and reviewed but **not compiled** in the authoring environment (no Foundry,
  no npm network there). The circuit netlist, the Solidity reference logic, the mock processor logic and the adapter's
  bit packing were cross-checked in Python on all 2,048 inputs. Run `forge build && forge test` first.
* TapeOut facts come from other builders' tested public repos (`docs/09`); confirm fees and processor choice in the
  official Telegram before spending OKB.
* Not audited. Amounts and counterparties are public on chain; only the document is private.
