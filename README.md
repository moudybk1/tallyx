# Tally

Invoice factoring on X Layer. A supplier registers an invoice, the client accepts it on chain, and a vault funded by
liquidity providers advances 70, 80 or 90% of the face value. The rate is not chosen by a person: a 94-gate NAND circuit
taped out on TapeOut (`CreditPolicyGate`) reads eleven facts the contract measures and returns the verdict and the tier.

| Path | What it is |
|---|---|
| `app/` | The web app: Preact + viem, built into one HTML file for X Layer DeWEB |
| `contracts/` | `TallyProtocol`, the TapeOut adapter, deploy scripts, Foundry tests |
| `circuit/` | Generator and exhaustive check of the circuit (stdlib Python) |
| `tally-v4-master-package/` | The original spec and reference package, kept unchanged |

## For judges

The live app runs on X Layer mainnet and is served from DeWEB. Its vault uses a demo USDT with a faucet, so no real
money is involved: you need OKX Wallet (or another EVM wallet) on X Layer and a little OKB for gas.

<!-- Fill in after deploying, see "Deploy to X Layer mainnet". -->
| | |
|---|---|
| App | `https://<id>.tapekit.org` |
| Demo video | `<link>` |
| TallyProtocol | `0x…` |
| Credit policy | TapeOut circuit `#…` on processor `0x…` |
| Demo USDT | `0x…` |
| Credit line requests | `<Telegram or email>` |

On a phone, open the app link in the browser inside the OKX app. The phone's own browser has no wallet.

**In two minutes, no wallet needed**

- **Invoices.** The vault is seeded with paid and open invoices. Open one to see the circuit's verdict, the eleven input
  bits that produced it, and the client's record on chain.
- **Credit policy → Ask the circuit.** Set any of the eleven inputs and the page asks the taped-out circuit on X Layer, a
  free `eval`: the same call the vault makes before it pays an advance. All 2,048 combinations are open.
- **Vault.** Liquidity, share price, utilization, and every fee, loss and recovery since launch.

**As a liquidity provider, one account.** Connect, press **Get demo USDT** (10,000 per press), deposit on the **Vault**
page, then withdraw part of it.

**A full invoice round, two accounts.** The contract refuses an invoice whose supplier and client are the same wallet,
so add a second account in OKX Wallet.

1. **Account A, the supplier.** On **New invoice**, choose any PDF, PNG or JPEG (one document can back only one
   invoice), enter account B's address, 100 to 400 USDT and 30 days, then **Encrypt and register**. Keep the
   `.tally.json` file that downloads and copy the payment link.
2. **Account B, the client.** Open the payment link, choose the `.tally.json` file, press **Decrypt and compare with
   the chain**, then **Accept invoice**. Accepting reveals the document's SHA-256, which only the decrypted file gives.
3. **Account A.** The circuit now approves tier 1, 70% for a new client, and the page says the client has no credit
   line. That is the fraud rule at work: the vault advances nothing against a wallet its owner has not vetted, or a
   supplier could invoice a wallet it controls, which is exactly what account B is. Send account B's address to the
   contact above and we set a credit line as soon as we see it. Then **Draw**: the advance lands in account A.
4. **Account B.** Press **Get demo USDT**, then **Pay**. The vault keeps its fee, account A receives the rest of its
   reserve, and the client's record goes up: account B's next invoice is advanced at 80%, and at 90% after three
   on-time payments.

Worth trying on purpose: for a new client, an invoice above about a quarter of the vault (the Vault page shows its
size) is refused with verdict 010, and a due date more than 60 days out with 110.

Mainnet has no time travel, so late payment, the overdue mark-down, write-off and recovery cannot be tried live. The
Foundry tests cover them (`test_LateSettlementDropsOneTier`, `test_FlagOverdueMarksDownSharePriceAtOnce`,
`test_OverdueAndWriteOffWaitForTheirTime`, `test_RecoveryAfterWriteOffGoesToLps`), and a local run below can move the
clock.

## Try it locally

Needs Node 18+, [Foundry](https://getfoundry.sh) and Python 3. Three terminals:

```bash
anvil
```

```bash
cd contracts && forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast
```

The script prints `VITE_TALLY_PROTOCOL` and `VITE_USDT_ADDRESS`. On a fresh anvil they are always the same, so this file
works as is: `app/.env.development.local`

```ini
VITE_XLAYER_CHAIN_ID=31337
VITE_XLAYER_RPC_URL=http://127.0.0.1:8545
VITE_TALLY_PROTOCOL=0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9
VITE_USDT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3
VITE_ENABLE_MOCK_FAUCET=true
VITE_DEV_WALLET=true
```

```bash
cd app && npm install && npm run dev
```

`VITE_DEV_WALLET=true` replaces the browser wallet with anvil's unlocked accounts, picked by `?as=`, even when OKX
Wallet or MetaMask is installed. It only exists in `npm run dev`; production builds do not contain it.

| URL | Role |
|---|---|
| `localhost:5173/?as=1` | Liquidity provider |
| `localhost:5173/?as=2` | Supplier |
| `localhost:5173/?as=3`, `?as=4` | Clients with a 25,000 USDT credit line |
| `localhost:5173/?as=5` | A wallet with no credit line |
| `localhost:5173/?as=0` | Vault owner (sets credit lines) |

A full round: deposit as 1, register an invoice as 2 for client 3 (keep the downloaded `.tally.json` and the link),
open the link as 3, load the file, accept, go back to 2 and draw the advance, then pay as 3. The link drops `?as=`, so
put it back before the `#`: `localhost:5173/?as=3#inv=1&k=...`.

Late payment, overdue and write-off need the clock to move. This moves anvil 31 days ahead (the page follows chain
time); a fresh `anvil` plus the deploy script resets everything, at the same addresses.

```bash
cast rpc evm_increaseTime 2678400 --rpc-url http://127.0.0.1:8545 && cast rpc evm_mine --rpc-url http://127.0.0.1:8545
```

## Checks

```bash
python3 circuit/build_credit_policy.py
```

Rebuilds the netlist and compares the circuit with the reference logic on all 2,048 inputs.

```bash
cd contracts && forge test
```

```bash
cd app && npm run check:abi
```

Compares every function the app calls with the compiled contracts (run `forge build` first). `npm run build` also
type-checks.

## Deploy to X Layer mainnet

TapeOut exists on mainnet only (chain 196), so there is no testnet step. The deployer wallet needs OKB for gas.
Never put the private key in a file that is committed.

```bash
cd contracts
export DEPLOYER_PRIVATE_KEY=0x...
export TAPEOUT_CIRCUITS=0x39E44DbA62811E87fDe122CA4d6c082568a384D0
forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url https://rpc.xlayer.tech --broadcast --slow
```

That tapes out the circuit and prints its id. Then:

```bash
export TREASURY_ADDRESS=0x... CREDIT_POLICY_CIRCUIT_ID=<id> DEMO_CLIENT=0x...
export USDT_ADDRESS=   # empty deploys MockUSDT with a faucet; set 0x779Ded0c9e1022225f8E0630b35a9b54bE713736 for USD₮0
forge script script/DeployXLayer.s.sol:DeployXLayer --rpc-url https://rpc.xlayer.tech --broadcast --slow
```

Build the page:

```bash
cd ../app && cp .env.example .env
```

Fill `VITE_TALLY_PROTOCOL` (and `VITE_USDT_ADDRESS`, `VITE_ENABLE_MOCK_FAUCET=true` if you deployed MockUSDT), then:

```bash
npm install && npm run build
```

Upload `app/dist/index.html` to your DeWEB container. It is the whole app: no other files, no external requests except
the X Layer RPC.

If you deploy without `CREDIT_POLICY_CIRCUIT_ID`, the vault runs on a Solidity stand-in of the same policy and the app
says so. `SwitchToLiveCircuit` (same script file) moves it to the taped-out circuit: instantly before the first deposit,
with seven days' notice after. `cast send <protocol> "freezeCircuit()"` from the owner makes the current circuit
permanent.

### Before judging

Judges see an empty vault unless it is seeded. With the owner wallet and two client wallets you control:

1. On **Credit policy**, give both client wallets a credit line (25,000 is plenty).
2. Deposit 2,000 demo USDT on **Vault**.
3. Make one client seasoned: three invoices of 20 USDT to it, each drawn and paid at once. It now gets 90%, the other
   70%.
4. Record the demo video (script in `tally-v4-master-package/docs/08`, section 4), then top the vault up to about 10,000
   so several judges can draw at once without reaching the 85% cap.
5. Fill the table under "For judges", and watch its contact channel while judging runs: each request is one
   **Set credit line** on **Credit policy** (2,000 USDT per judge wallet covers the suggested invoices).

## What is and is not verified

Verified on a local chain through the real UI: deposit, register (encrypt, file handoff, link), document check, accept,
dispute, every circuit verdict and tier, draw, on-time and late payment, overdue mark-down, write-off, recovery,
withdrawals, input validation, narrow screens, and the production single-file build. Contract tests: 25 of 25, two
of them fuzzing the share accounting.

Not run from here: the mainnet tape-out and deployment (they need your key and OKB) and the DeWEB upload.

## Where the app departs from the reference package

The contracts and the circuit are unchanged. The app was rewritten, and where the docs and the code disagreed or the
docs led to a wrong result, the app follows the contract:

- Due dates and "days late" use the chain's clock, not the computer's.
- The new invoice id is read from the `InvoiceCreated` event, not guessed from the invoice count.
- The encrypted file is downloaded and the key remembered after the registration is known to be valid and before it is
  signed. A registered invoice whose key was lost could never be accepted, and a document cannot be registered twice.
- Decrypted documents open in the browser only if they are PDF, PNG or JPEG; anything else is download-only, so a
  supplier cannot run a page inside the app through a crafted file.
- The credit-line limit, which the contract enforces but the reference UI never showed, is explained before a draw.
- Withdrawals can be partial. Withdrawing everything reverts while part of the vault is out in advances.
- The look is not the "Institutional Clearinghouse" of `docs/07`. It follows the Raven site, turned to invoices: a
  circuit board in perspective behind every page (a canvas drawn in `app/src/art.tsx`) where the newest invoice on
  the vault lies as a glowing sheet, printed with its real number, dates, parties, total and document fingerprint
  (its items are encrypted, so they show redacted), and a bus of traces carries it to the credit-policy chip; three
  stamp blocks stand for the 70, 80 and 90% tiers. The camera glides between those scenes as the home page scrolls.
  The working content sits on a grey card set like a document: a perforated top edge, a header line on chain time,
  dotted leaders, and states as rubber stamps. The two fonts (Geist and Geist Mono, OFL, see
  `app/src/fonts/OFL.txt`) are subset and inlined into the single file, so there are still no external requests.
- Circuit bits are marked by whether they block the advance, not by whether they are 0. For three inputs 0 is the good
  value, and "already advanced" is not an error on an invoice that is advanced.
- `optional-phase2-ops` still validates the old V2 file format and was left out.
