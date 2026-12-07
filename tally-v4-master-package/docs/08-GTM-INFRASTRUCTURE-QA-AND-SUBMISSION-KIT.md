# 08 — Go-to-market, runbook, QA and submission kit (V4)

## 1. Go-to-market

1. **Web3 service firms paid in stablecoins (months 1–2).** Dev studios, auditors and agencies invoicing DAOs and
   protocols on Net-30/60. They already hold wallets and USDT. Start with 5 suppliers and 3 payer treasuries that the
   vault owner gives credit lines to.
2. **X Layer USD₮0 holders as LPs (months 3–4).** Yield comes from invoice fees, not emissions. The public pitch to LPs:
   the advance policy is a TapeOut circuit anyone can audit, it cannot be changed without 7 days' notice (or ever, once
   frozen), and overdue principal is marked down the moment it is late.
3. **Cross-border SMEs in Southeast Asia (months 5–6).** Accounting-tool import (Xero / QuickBooks) and KYB-backed credit
   lines.

**Revenue:** 0.5 % protocol fee on every factored invoice (USD 1M monthly volume → USD 5,000 / month). LP yield is
1.5 % (≤30 days) or 2.8 % (31–60 days) of face value; the rest of the supplier reserve goes back to the supplier.
Avoid quoting an APR in the pitch: it depends entirely on utilization and default rate.

**Why suppliers pay and stay:** cash the day the client accepts, at a cost they can see in advance (2.0 % or 3.3 %), and
a better advance rate (70 → 80 → 90 %) as their clients build an on-time record. The record lives on chain, so it is
portable and cannot be faked by the supplier.

## 2. Runbook (X Layer mainnet — TapeOut has no testnet)

```bash
# 0. regenerate + check the circuit (stdlib Python)
python3 circuit/build_credit_policy.py

# 1. contracts
cd contracts
git init -q 2>/dev/null; forge install foundry-rs/forge-std   # first time only
forge build && forge test -vv

# 2. tape out the CreditPolicyGate (mints 94 NAND if needed; prints the circuit id)
export DEPLOYER_PRIVATE_KEY=0x... TAPEOUT_CIRCUITS=0x39E44DbA62811E87fDe122CA4d6c082568a384D0
forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url https://rpc.xlayer.tech --broadcast --slow

# 3. deploy Tally bound to the live circuit (+ a credit line for the demo client)
export TREASURY_ADDRESS=0x... CREDIT_POLICY_CIRCUIT_ID=<id> DEMO_CLIENT=0x... USDT_ADDRESS=   # empty = MockUSDT
forge script script/DeployXLayer.s.sol:DeployXLayer --rpc-url https://rpc.xlayer.tech --broadcast --slow

# 4. app -> single HTML file -> upload to your DeWEB container (TapeKit / tapeout.net)
cd ../apps/tally-deweb && cp ../../config/.env.example .env   # fill VITE_TALLY_PROTOCOL etc.
npm install && npm run build                                   # dist/index.html
```

If you deployed with the stand-in first: run `SwitchToLiveCircuit` **before** the first LP deposit (instant). After a
deposit it starts the 7-day timelock.

## 3. QA checklist

| ID | Check | Pass |
|---|---|---|
| QA-01 | `python3 circuit/build_credit_policy.py` | "2048/2048 inputs match" |
| QA-02 | `forge test` exhaustive test | netlist on mock processor == `CreditPolicyReference` for all 2,048 |
| QA-03 | Adapter deploy on mainnet | constructor passes `isCPU`, shape 11/5/0, netlist pin |
| QA-04 | `eval` from the app | right rail shows `CIRCUIT #<id>` (not STAND-IN) |
| QA-05 | New client, 400 USDT, 30 days, 2,000 USDT vault | advance 280 USDT (tier 1) |
| QA-06 | After 1 factored on-time settlement | next 400 invoice → 320 (tier 2); after 3 → 360 (tier 3) |
| QA-07 | Late settlement | next advance drops one tier |
| QA-08 | Client written off (Foundry) / new client over 25 % of vault (live) | circuit answers 010 |
| QA-09 | Client without credit line | `TALLY_CLIENT_CREDIT_LIMIT` |
| QA-10 | Accept with the public commitment | `TALLY_DOC_PROOF_MISMATCH`; with the decrypted file it passes |
| QA-11 | Second draw | `TALLY_CIRCUIT_100_ALREADY_FUNDED` |
| QA-12 | `flagOverdue` | share price drops at once; settles back above |
| QA-13 | Adapter swap after deposits | needs 7 days; `freezeCircuit` blocks it forever |
| QA-14 | Client on another device | opens link + `.tally.json`, decrypt + accept works |
| QA-15 | DeWEB | app served from your container, transactions go through |

## 4. Three-minute demo script (two browser windows side by side)

Before recording (mainnet has no time travel, so seed what you can do today): deposit **2,000 USDT** of LP liquidity
(25 % concentration line = 500); give credit lines to two clients; make one of them "seasoned" by factoring and repaying
**3 small invoices** (e.g. 20 USDT each, draw then settle at once). Use **400 USDT** invoices on camera (90 % ceiling 360,
under the 500 line).

* **0:00–0:20 Hook.** "Suppliers wait 30–60 days to get paid. Invoice-factoring vaults ask LPs to trust whoever sets the
  advance rate. Tally puts that rule on a chip."
* **0:20–0:50 Supplier.** Encrypt a PDF in the browser, register a 400 USDT invoice to the new client. Right rail:
  `#001 WAIT_CLIENT_ACCEPTANCE`.
* **0:50–1:20 Client (right window).** Open link + `.tally.json`, decrypt, "document matches X Layer", accept. Bits
  E D F A T L turn 1; H = 00 → circuit says **011, tier 70 %**. Supplier draws 280 USDT.
* **1:20–1:50 The policy is the circuit.** Same flow for the seasoned client → **90 %**. Show the bit table: only H
  changed. Show the circuit on the explorer and say: 94 NAND gates, 2,048 inputs, all public, `eval()` is free.
* **1:50–2:20 Risk.** The new client asks for 1,000 USDT (ceiling 900 > 25 % of the vault): concentration bit C = 1,
  score 0 → **010 REJECT_CREDIT_POLICY**. A wallet without a credit line → rejected. Defaults and overdue mark-downs:
  show the Foundry test run (`test_DefaultedClientIsRejectedByCircuit`, `test_FlagOverdueMarksDownSharePriceAtOnce`).
* **2:20–2:50 Close.** Settle: LP yield lands, share price rises. "The operator can't quietly change this policy: 7-day
  timelock, then frozen. Revenue: 0.5 % per invoice."

## 5. Google Form copy

* **Project:** Tally — invoice factoring on X Layer where a TapeOut circuit sets the advance rate.
* **What it is:** Suppliers get 70–90 % of an accepted invoice in USD₮0 the moment their client accepts. The advance rate
  is not a parameter an operator can tweak: it comes from **CreditPolicyGate**, a 94-NAND TapeOut circuit on X Layer
  that reads the client's on-chain repayment record (on-time history, last payment late, past default, concentration)
  plus six safety checks. The vault can only replace the circuit after a 7-day timelock, or never after it is frozen.
* **Target users and reach:** Web3 studios, auditors and agencies paid by DAOs/protocols on Net-30/60; first 5
  suppliers and 3 payer treasuries via direct outreach in the X Layer and OKX ecosystems; LPs are X Layer USD₮0 holders.
* **Revenue:** 0.5 % fee per factored invoice; LPs earn 1.5–2.8 % of face value per invoice.
* **Why they pay and stay:** same-day cash at a known cost, and a rate that improves as the client's on-chain record
  improves.
* **TapeOut features used:** taped-out circuit (`eval` from a contract on every advance), circuit pinned by factory
  `isCPU` + netlist hash, app served from X Layer DeWEB.
* **Addresses:** TallyProtocol `0x…`, adapter `0x…`, processor `0x…`, circuit id `…` (fill after deploy).

## 6. Judge Q&A

* **"Why does this need a circuit? Solidity could do it."** Solidity could compute it; the point is who can change
  it. The policy is a fixed netlist on X Layer that any LP can test exhaustively for free, and the vault itself cannot
  swap it without 7 days' notice, or at all after `freezeCircuit()`. Facts are measured in Solidity; the policy that
  prices them is the chip.
* **"What stops a supplier inventing a client?"** Credit lines are always on; an address without one cannot be drawn
  against. A client that defaults is refused by the circuit from then on.
* **"How do you know the client saw the invoice?"** Only keccak256(sha256(pdf)) is public. Accepting requires sha256(pdf),
  which comes from decrypting the file. It proves access to the exact document, not that someone read it.
* **"Is it private?"** The document is. Amounts and counterparties are on chain.
* **"Is TapeRelay used?"** Not in this version: TapeRelay uploads need a funded developer key that a public page must not
  embed. Encrypted file handoff works on any device today; TapeRelay is the next step.
