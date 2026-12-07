# Tally

Invoice factoring on X Layer. A supplier registers an invoice, the client accepts it on chain, and a vault funded by
liquidity providers advances 70, 80 or 90% of the face value. The rate is not chosen by a person: a 94-gate NAND circuit
taped out on TapeOut (`CreditPolicyGate`) reads eleven facts the contract measures and returns the verdict and the tier.

![The landing page: the newest invoice on the vault lies on the circuit board, stamped with its advance](docs/landing.jpg)

| Path | What it is |
|---|---|
| `app/` | The web app: Preact + viem, built into one HTML file for X Layer DeWEB |
| `contracts/` | `TallyProtocol`, the TapeOut adapter, deploy scripts, Foundry tests |
| `circuit/` | Generator and exhaustive check of the circuit (stdlib Python) |
| `deploy-mainnet.sh`, `publish-deweb.sh` | One-command mainnet deploy; serving the page from the circuit's own DeWEB container |
| `tally-brand-identity-kit/` | Logo, colours and type the app follows |
| `tally-v4-master-package/` | The original spec and reference package, kept unchanged (its runbook and status notes predate this repo: follow this README) |

## For judges

The live app runs on X Layer mainnet; the page is one static file, served from GitHub Pages. Its vault uses a demo
USDT with a faucet, so no real money is involved: you need OKX Wallet (or another EVM wallet) on X Layer and a little
OKB for gas.

| | |
|---|---|
| Demo video | [youtube.com/watch?v=Bomw-w3jjsA](https://www.youtube.com/watch?v=Bomw-w3jjsA) |
| App | [moudybk1.github.io/tallyx](https://moudybk1.github.io/tallyx/) |
| On DeWEB | [10-2-101.tapekit.org/tally](https://10-2-101.tapekit.org/tally/), the same file stored on X Layer (DeWEB Launchpad). On a first visit open [10-2-101.tapekit.org](https://10-2-101.tapekit.org/) once: the gateway only loads its reader from the site root |
| TallyProtocol | [`0xCB47C27b92C21c0d5ae93a4cBf3F8fCc200aFf9E`](https://www.oklink.com/x-layer/evm/address/0xCB47C27b92C21c0d5ae93a4cBf3F8fCc200aFf9E) |
| Policy adapter | [`0x3F53997EE8ad7E83beFB083Db4F86d250adDA49d`](https://www.oklink.com/x-layer/evm/address/0x3F53997EE8ad7E83beFB083Db4F86d250adDA49d) |
| Credit policy | TapeOut circuit `#14` on processor `0x39E44DbA62811E87fDe122CA4d6c082568a384D0` (TapeFun) |
| Demo USDT | [`0x48103C1acf1a77FF7D05Ca9909c8B0567DC64086`](https://www.oklink.com/x-layer/evm/address/0x48103C1acf1a77FF7D05Ca9909c8B0567DC64086) |
| Verified source | Sourcify, exact match: [TallyProtocol](https://repo.sourcify.dev/196/0xCB47C27b92C21c0d5ae93a4cBf3F8fCc200aFf9E), [adapter](https://repo.sourcify.dev/196/0x3F53997EE8ad7E83beFB083Db4F86d250adDA49d), [demo USDT](https://repo.sourcify.dev/196/0x48103C1acf1a77FF7D05Ca9909c8B0567DC64086) |
| Credit line requests | [Open an issue](https://github.com/moudybk1/tallyx/issues/new?title=Credit%20line%20request&body=Wallet%3A%20) with your wallet address |

On a phone, open the app link in the browser inside the OKX app. The phone's own browser has no wallet.

**In two minutes, no wallet needed**

- **Invoices.** The vault is seeded with paid and open invoices. Open one to see the circuit's verdict, the eleven input
  bits that produced it, and the client's record on chain.
- **Credit policy → Ask the circuit.** Set any of the eleven inputs and the page asks the taped-out circuit on X Layer, a
  free `eval`: the same call the vault makes before it pays an advance. All 2,048 combinations are open.
- **Vault.** Liquidity, share price, utilization, and every fee, loss and recovery since launch.

![Invoice #4: the circuit's verdict, the eleven input bits behind it, and where the money goes](docs/invoice.jpg)

**As a liquidity provider, one account.** Connect, press **Get demo USDT** (10,000 per press; **Get USDT** on a phone),
deposit on the **Vault** page, then withdraw part of it. Deposits pause while an overdue advance is marked down in the
share price, so nobody buys in at that discount.

**A full invoice round, two accounts.** The contract refuses an invoice whose supplier and client are the same wallet,
so add a second account in OKX Wallet.

1. **Account A, the supplier.** On **New invoice**, choose any PDF, PNG or JPEG (one document can back only one
   invoice), enter account B's address, 100 to 400 USDT and 30 days, then **Encrypt and register**. Keep the
   `.tally.json` file that downloads and copy the payment link.
2. **Account B, the client.** Open the payment link, choose the `.tally.json` file, press **Decrypt and compare with
   the chain**, then **Accept**. Accepting reveals the document's SHA-256, which only the decrypted file gives.
3. **Account A.** The circuit now approves tier 1, 70% for a new client, and the page says the client has no credit
   line. That is the fraud rule at work: the vault advances nothing against a wallet its owner has not vetted, or a
   supplier could invoice a wallet it controls, which is exactly what account B is. Open a credit line request (link
   above) with account B's address and we set a line as soon as we see it. Then **Draw**: the advance lands in account
   A.
4. **Account B.** Press **Get demo USDT**, then **Pay**. The vault keeps its fee, account A receives the rest of its
   reserve, and the client's record goes up. The record is the USDT of advances repaid on time, measured against the
   next invoice's 90% advance: from half of it the circuit gives 80%, from twice 90%. Measuring volume rather than
   count means a run of tiny invoices cannot buy the top tier for a large one.

Worth trying on purpose: for a new client, an invoice above about a quarter of the vault (the Vault page shows its
size) is refused with verdict 010, and a due date more than 60 days out with 110.

Mainnet has no time travel, so late payment, the overdue mark-down, write-off and recovery cannot be tried live. The
Foundry tests cover them (`test_LateSettlementDropsOneTier`, `test_FlagOverdueMarksDownSharePriceAtOnce`,
`test_OverdueAndWriteOffWaitForTheirTime`, `test_RecoveryAfterWriteOffGoesToLps`), and a local run below can move the
clock.

## Try it locally

Needs Node 20+, [Foundry](https://getfoundry.sh) and Python 3. Three terminals:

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
cd contracts && XLAYER_RPC_URL=https://rpc.xlayer.tech forge test --match-contract TapeOutForkTest
```

The real tape-out on a copy of X Layer mainnet, sending nothing: it mints the NAND, tapes out on TapeFun, then checks
the circuit id, the shape and netlist the adapter pins, all 2,048 inputs through the live processor, and one advance
from a vault bound to it. Without `XLAYER_RPC_URL` these three tests are skipped; with it in `contracts/.env` (below),
plain `forge test` runs them too.

```bash
cd app && npm run check:abi
```

Compares every function the app calls with the compiled contracts (run `forge build` first). `npm run build` also
type-checks. The same checks, except the fork test, run on every push (`.github/workflows/ci.yml`).

## Deploy to X Layer mainnet

TapeOut exists on mainnet only (chain 196), so there is no testnet step: run the fork test above first. Leave
`--broadcast` off any `forge script` below to simulate it against mainnet first.

The whole deploy is one command once `contracts/.env` holds `XLAYER_RPC_URL`, `TAPEOUT_CIRCUITS` and
`TREASURY_ADDRESS`: `./deploy-mainnet.sh` asks for the deployer's private key (hidden as you paste it, never written),
tapes out the circuit, deploys, writes the circuit id and addresses into `contracts/.env` and `app/.env.production`,
builds the page, and skips any step already done when run again. The scripts also sign without a key in the env, with
any forge wallet option (`--browser`, `--account`). The steps it runs, by hand:

Put an RPC in `contracts/.env` (git ignores it, Foundry reads it): your own endpoint, or the public
`https://rpc.xlayer.tech`. The commands below reach it as `--rpc-url xlayer`.

```ini
XLAYER_RPC_URL=https://...
```

The deployer becomes the vault's owner. It needs a little OKB (about 0.003 covers the tape-out and the deploy: the
mainnet deploy cost 0.0021 OKB, nearly all of it TapeOut's fees) and must be a plain key: NAND transistors are
ERC-1155 tokens, which an address with code, such as an EIP-7702 smart-account delegation, refuses. `cast code
<deployer> --rpc-url xlayer` must print `0x`. Type keys in rather than writing them in a command, so they stay out of
shell history and files:

```bash
cd contracts
read -rs DEPLOYER_PRIVATE_KEY && export DEPLOYER_PRIVATE_KEY
export TAPEOUT_CIRCUITS=0x39E44DbA62811E87fDe122CA4d6c082568a384D0
forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url xlayer --broadcast --slow
```

That tapes out the circuit and prints its id. In the same shell:

```bash
export CREDIT_POLICY_CIRCUIT_ID=<id> TREASURY_ADDRESS=0x... DEMO_CLIENT=0x...
export USDT_ADDRESS=   # empty deploys MockUSDT with a faucet (the judging demo); USD₮0 is 0x779Ded0c9e1022225f8E0630b35a9b54bE713736
read -rs OKLINK_API_KEY && export OKLINK_API_KEY   # from oklink.com, so judges can read the verified source
forge script script/DeployXLayer.s.sol:DeployXLayer --rpc-url xlayer --broadcast --slow \
  --verify --verifier oklink --verifier-api-key $OKLINK_API_KEY \
  --verifier-url https://www.oklink.com/api/v5/explorer/contract/verify-source-code-plugin/XLAYER
```

The log must say `Live TapeOut adapter (pinned)`. The script refuses another chain, and refuses `TAPEOUT_CIRCUITS`
without `CREDIT_POLICY_CIRCUIT_ID` or the other way round. Note what it prints: TallyProtocol, the adapter, the USDT
token and the treasury. If verification fails (OKLink can need a minute after the deploy), verify each contract on its
own, with `src/TapeOutCircuitAdapter.sol:TapeOutCircuitAdapter` and `src/MockUSDT.sol:MockUSDT` as well:

```bash
forge verify-contract <address> src/TallyProtocol.sol:TallyProtocol --guess-constructor-args --rpc-url xlayer \
  --verifier oklink --verifier-api-key $OKLINK_API_KEY \
  --verifier-url https://www.oklink.com/api/v5/explorer/contract/verify-source-code-plugin/XLAYER
```

Sourcify verifies X Layer contracts without an API key: the same command with `--chain 196 --verifier sourcify` in
place of the three `--verifier` options.

Build the page:

```bash
cd ../app && cp .env.example .env.production
```

In `app/.env.production` (read by `npm run build` only, so `npm run dev` keeps its local chain) set
`VITE_TALLY_PROTOCOL`, `VITE_USDT_ADDRESS` (the "USDT token" line) and, for MockUSDT, `VITE_ENABLE_MOCK_FAUCET=true`.
Optional: `VITE_DEWEB_BASE_URL`, and your own `VITE_XLAYER_RPC_URL`, which is tried before the public RPCs. It is
baked into the public page, so use a keyed URL only if the provider restricts the key to your DeWEB domain; wallets
are never given it. Check the token matches the vault (the page also warns if it does not), then build:

```bash
cast call <TallyProtocol> "usdt()(address)" --rpc-url https://rpc.xlayer.tech
```

```bash
npm ci && npm run build && grep -ci <TallyProtocol> dist/index.html
```

The count must be 1 or more: a build without the address still succeeds and only shows a "No vault address" page.
Upload `app/dist/index.html` to your DeWEB container. It is the whole app: no other files, no external requests except
the X Layer RPC.

Keep a keeper running. It flags advances the moment they are late, so their principal leaves the share price before an
LP can exit at the old one; it sends nothing when nothing is late. Any wallet with a little OKB can run it:

```bash
cd ../contracts && read -rs KEEPER_PRIVATE_KEY && export KEEPER_PRIVATE_KEY
while true; do TALLY_PROTOCOL=<TallyProtocol> forge script script/FlagOverdue.s.sol:FlagOverdue --rpc-url xlayer --broadcast; sleep 300; done
```

Or let GitHub run it: `.github/workflows/keeper.yml` is scheduled every 5 minutes. GitHub treats schedules as best
effort: it can start a run late or skip it when busy, especially on a new repository, so before an invoice falls due
press **Run workflow** on the Actions tab, or keep the loop above running. In the repository's Settings > Secrets and
variables > Actions, add the secret `KEEPER_PRIVATE_KEY` (a wallet used only for this, with a little OKB) and the
variable `TALLY_PROTOCOL`; optionally a keyed RPC URL as the secret `XLAYER_RPC_URL`. Until `TALLY_PROTOCOL` is set
the job is skipped. Then press **Run workflow** on the Actions tab once and check the log says `Invoices flagged
overdue: 0`. GitHub pauses scheduled workflows after 60 days without a commit.

Circuit and admin, from `contracts/` with the deployer key exported:

- Deployed without the circuit (neither variable set), the vault runs on a Solidity stand-in of the same policy and the
  app says so. This moves it to the taped-out circuit, at once before the first deposit, with seven days' notice after
  (it reads `TAPEOUT_CIRCUITS` and `CREDIT_POLICY_CIRCUIT_ID` too):
  `TALLY_PROTOCOL=<TallyProtocol> forge script script/DeployXLayer.s.sol:SwitchToLiveCircuit --rpc-url xlayer --broadcast`.
  After the notice, within the next seven days:
  `cast send <TallyProtocol> "executeCircuitAdapter()" --rpc-url xlayer --private-key $DEPLOYER_PRIVATE_KEY`.
- `cast send <TallyProtocol> "freezeCircuit()" --rpc-url xlayer --private-key $DEPLOYER_PRIVATE_KEY` makes the live
  circuit permanent. It cannot be undone.
- Ownership moves in two steps: `transferOwnership(new)`, then `acceptOwnership()` from the new owner.

### Before judging

Judges see an empty vault unless it is seeded. One run of `script/SeedVault.s.sol` seeds it with demo USDT: the owner
deposits 10,000 USDT and gives a client wallet a 25,000 USDT credit line; three 400 USDT invoices are advanced and
repaid at once, so that client's on-time record (280 + 320 + 320 USDT) reaches the 90% tier; two more stay open, one
accepted and one advanced. The client wallet only signs its acceptances, and gets 0.0002 OKB for gas if it has none.

```bash
cd contracts && read -rs DEPLOYER_PRIVATE_KEY && read -rs CLIENT_PRIVATE_KEY && export DEPLOYER_PRIVATE_KEY CLIENT_PRIVATE_KEY
TALLY_PROTOCOL=<TallyProtocol> forge script script/SeedVault.s.sol:SeedVault --rpc-url xlayer --broadcast --slow
```

Then start the keeper, verify the contracts (`forge verify-contract` with Sourcify, above), record the demo video (script
in `tally-v4-master-package/docs/08`, section 4) and fill in the table under "For judges". While judging runs, answer
the credit line requests: one line per judge wallet (2,000 USDT covers the suggested invoices), set on the **Credit
policy** page from the owner's wallet, or with cast (6 decimals, so `2000000000` is 2,000 USDT):

```bash
cast send <TallyProtocol> "setClientCreditLimit(address,uint256)" <client> 2000000000 --rpc-url xlayer --private-key $DEPLOYER_PRIVATE_KEY
```

## What is and is not verified

Verified on a local chain through the real UI: deposit, register (encrypt, file handoff, link), document check,
accept, dispute, every circuit verdict and tier, draw, on-time and late payment, overdue mark-down, write-off,
recovery, withdrawals, input validation, narrow screens, and the production single-file build. Contract tests: 39,
three of them against a fork of X Layer mainnet and two fuzzing the share accounting. The fork test passes against the
live TapeOut processor on X Layer: the circuit gets the id the tape-out script prints (TapeOut's `nextId()` names the
newest circuit, so ours is the one after), its netlist matches the pin byte for byte, and its answers match the
reference on all 2,048 inputs. The source of all three contracts is verified on Sourcify, matching both the creation
and the runtime bytecode.

Done on X Layer mainnet on 7–8 Dec 2026 with these scripts: the tape-out (circuit #14 on TapeFun) and the deploy
(addresses at the top), the keeper workflow (run from the Actions tab; nothing was late, so it flagged nothing), the page on GitHub Pages
and on DeWEB, and the demo seed: 22 transactions of `script/SeedVault.s.sol`, in which a 10,000 USDT deposit funded
three 400 USDT invoices that were advanced and repaid on time while the client's tier rose from 70% to 80%, then 90%
for the two invoices left open. The DeWEB copy went up through the free DeWEB
Launchpad; when its relayer ran out of gas half way, `script/ResumeLaunchpad.s.sol` (the `finish-deweb-upload`
workflow) wrote the missing chunks, which LaunchpadV2 lets any wallet do within the hour of the signed session.
`./publish-deweb.sh` would instead serve the page from circuit #14's own container (a one-time 0.08 OKB), rehearsed on a
mainnet fork only.

## Where the app departs from the reference package

The circuit is unchanged. The contracts gained what running a vault for real needed, most of it from a review before
the mainnet deploy:

- The client's history (the circuit's H bits) measures USDT of advances repaid on time against the invoice being
  priced, not a count of payments: ten 10 USDT invoices repaid in one block used to buy the top tier for a 50,000 one.
  A late payment is only cleared by an on-time one at least as large.
- Deposits pause while flagged overdue principal is out of the share price, or anyone could flag a late invoice, buy
  shares at the discount and gain when the client pays a day later.
- `requestAdvance` itself also checks the invoice is accepted, not yet advanced and not past due, so a faulty circuit
  cannot fund twice. A circuit-change proposal lapses seven days after it could first run, and an instant swap clears
  it.
- `storageRef` is capped at 128 bytes (long ones pushed invoice reads past the RPC's gas cap), and only MockUSDT's
  deployer can `mint`: an open mint of 2^250 into the vault would have overflowed its share math for good. The faucet
  stays open.
- A supplier can cancel an invoice that was never advanced, waiting for the client or disputed (status `CANCELLED`); the
  document can then be registered again, so a typo in the amount is no longer permanent.
- A dispute keeps the client's reason on chain (`disputeReason`, up to 280 bytes) for the supplier to read.
- Ownership moves in two steps, and a treasury change emits an event.
- `foundry.toml` builds for Shanghai instead of Paris: the live TapeOut contracts use `PUSH0`, so scripts calling them
  reverted in simulation. X Layer mainnet runs Shanghai and Cancun opcodes.
- The tape-out script reads the circuit id after the tape-out: TapeOut's `nextId()` is the newest id, not the next one.
- `script/FlagOverdue.s.sol` is a keeper for overdue flags. `DeployXLayer` refuses another chain and half a circuit
  configuration, which used to deploy the stand-in quietly.

The app was rewritten, and where the docs and the code disagreed or the docs led to a wrong result, the app follows the
contract:

- Due dates and "days late" use the chain's clock, not the computer's.
- The new invoice id is read from the `InvoiceCreated` event, not guessed from the invoice count.
- The encrypted file is downloaded and the key remembered after the registration is known to be valid and before it is
  signed. A registered invoice whose key was lost could never be accepted, and a document cannot be registered twice.
- Decrypted documents open in the browser only if they are PDF, PNG or JPEG; anything else is download-only, so a
  supplier cannot run a page inside the app through a crafted file.
- The credit-line limit, which the contract enforces but the reference UI never showed, is explained before a draw.
- Withdrawals can be partial. Withdrawing everything reverts while part of the vault is out in advances.
- The look follows the Silicon Cobalt brand kit (`tally-brand-identity-kit/`): midnight slate, precision cobalt for
  actions, glacier sky for focus and lit circuit bits, and verdicts in their own green, amber and red. A circuit board
  in perspective sits behind every page (a canvas drawn in `app/src/art.tsx`) where the newest invoice on the vault
  lies as a glowing sheet, printed with its real number, dates, parties, total and document fingerprint (its items are
  encrypted, so they show redacted), and a bus of traces carries it to the credit-policy chip, which carries the
  Dual-Fold T mark; three stamp blocks stand for the 70, 80 and 90% tiers. The camera glides between those scenes as
  the home page scrolls. The working content sits on a white card set like a document: a perforated top edge, a header
  line on chain time, dotted leaders, and states as flat verdict badges. The two fonts (Geist and Geist Mono, OFL, see
  `app/src/fonts/OFL.txt`) are subset and inlined into the single file, so there are still no external requests.
- Circuit bits are marked by whether they block the advance, not by whether they are 0. For three inputs 0 is the good
  value, and "already advanced" is not an error on an invoice that is advanced.
- On a phone without a wallet, Connect offers to open the page, link key included, in the OKX app's browser.
- A payment link to an invoice older than the newest 500 still opens: that invoice is read on its own.
- Once a payment link is opened, its key is taken out of the address bar and history; it stays in the page's memory.
- A decrypted document is saved as `invoice-<id>.<pdf|png|jpg>`, named from its checked type, never from the
  supplier's file name, which is no longer stored.
- The page reads the vault's token and warns when its build points at another one.
- A **Guide** page walks through a full round (register, accept, draw, pay), the fees with a worked example, every
  verdict code and what to do about it. The sidebar groups the pages, shows the vault's liquidity and how close it is
  to the 85% cap, and folds to a rail of icons.
- The ledger links each invoice's latest transaction (its payment, advance or registration) to OKLink. The public RPCs
  return logs for at most 100 blocks, so instead of scanning from the deploy the page aims one query at the step's block,
  found from the time the contract keeps for it (X Layer makes one block a second), and keeps the hash in the browser.
- `optional-phase2-ops` still validates the old V2 file format and was left out.
