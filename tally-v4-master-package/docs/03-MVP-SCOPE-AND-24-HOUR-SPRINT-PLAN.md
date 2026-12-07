# 03 — Remaining-time plan (deadline 7 Dec 2026 23:59 UTC = 8 Dec 06:59 WIB, provisional)

| Block (WIB, 7 Dec → 8 Dec) | Do | Done when |
|---|---|---|
| 06:00–07:00 | Ask the official Telegram: is TapeFun (or another public processor) still mint-price 0 with a native OKB fee? Is `netlist()` returned byte-for-byte? Fund the deployer with ~0.02 OKB on X Layer. | answers noted |
| 07:00–08:30 | `python3 circuit/build_credit_policy.py`; `forge install forge-std`; `forge build && forge test`. Fix any compile error first (this package was not compiled where it was written). | all tests green |
| 08:30–09:30 | Rehearse on a mainnet fork: `anvil --fork-url https://rpc.xlayer.tech` then run `TapeOutCreditPolicy` and `DeployXLayer` against `http://127.0.0.1:8545`. | circuit id printed, "byte-identical: true" |
| 09:30–10:30 | Same two scripts on mainnet. Record processor, circuit id, adapter, TallyProtocol addresses. | addresses on OKLink |
| 10:30–14:00 | App: `.env`, `npm install`, `npm run dev`, run the full flow once with two wallets. Then `npm run build` and upload `dist/index.html` to your DeWEB container. | flow works from the DeWEB URL |
| 14:00–16:00 | Seed the demo: 2,000 USDT LP deposit; credit lines for two clients; factor and repay 3 small invoices for the "seasoned" client. Default / overdue cannot be shown live (no time travel on mainnet): show those Foundry tests instead. | 70 % / 90 % / 010 visible with 400 and 1,000 USDT invoices |
| 16:00–20:00 | Record the 3-minute video (docs/08 §4). | video uploaded |
| 20:00–23:00 | README with addresses, GitHub public, Google Form (docs/08 §5). | submitted |
| 23:00–06:59 | Buffer. | |

## Scope
**Must:** contracts + tests green, CreditPolicyGate taped out and bound, app on DeWEB, demo video.
**Should:** freeze the circuit after the demo is recorded (shows the guarantee is real).
**Won't (say so):** TapeRelay storage, KYB, amount privacy, audits.
