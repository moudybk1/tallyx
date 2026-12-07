# 09 — TapeOut on X Layer: the facts this package relies on

Everything below was read from public repositories of other TapeOut Accelerate builders who tested against live X Layer
contracts, and cross-checked (selectors recomputed with keccak256) while preparing V4. Re-check anything marked
**verify** in the official TapeOut Accelerate Telegram before you spend OKB.

## Chain and addresses

| Item | Value | Source |
|---|---|---|
| Chain | X Layer mainnet, chain id 196, RPC `https://rpc.xlayer.tech` (fallback `https://xlayerrpc.okx.com`) | Traced, Lathe |
| TapeOut on testnet | **Not deployed.** Use mainnet, or an anvil fork of mainnet for rehearsals | Lathe preflight (2026-11-20) |
| Processor factory | `0x1f09DAeFA827f02CBb40967cc91b259763760761`, `isCPU(address)` | Lathe `test/fork/RunFork.t.sol`, PlotPass |
| USD₮0 (active) | `0x779Ded0c9e1022225f8E0630b35a9b54bE713736`, 6 decimals, `transfer` returns bool | Lathe preflight, OKX USDT0 FAQ |
| Old bridged USDT | `0x1e4a5963abfd975d8c9021ce480b42188849d41d` — dormant, do not use | Lathe preflight |
| Example public processor (mint price 0) | TapeFun circuits `0x39E44DbA62811E87fDe122CA4d6c082568a384D0` | PlotPass `js/deploy.js` (**verify** fees live) |
| Public RPC behaviour | returns HTTP 403 under bursts of ~24 parallel calls; batch cap 10 | Lathe, Traced |

## Processor (circuits contract) interface — TAP-02

| Function | Selector | Notes |
|---|---|---|
| `eval(uint256 id, bytes inputs) view returns (bytes)` | `0x934d06ea` | combinational only; reverts `has latch: use step` if `nState > 0` |
| `step(uint256 id, bytes state, bytes inputs) view returns (bytes newState, bytes outputs)` | `0xe8281a1a` | for LATCH circuits (not used by Tally) |
| `circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)` | `0x084d60f1` | |
| `netlist(uint256 id) view returns (bytes)` | `0x3fc4be56` | |
| `tapeout(bytes nl, uint32 nIn, uint32 nOut) payable` | `0x7bd3ac1d` | `msg.value` must equal `TAPEOUT_FEE()` exactly (0.0013 OKB on 2 Dec 2026, **verify**) |
| `TAPEOUT_FEE() view` | `0xadfb2b69` | |
| `nextId() view` | `0x61b8ce8c` | |
| `transistors() view returns (address)` | `0x6fbd1719` | the ERC-1155 transistor contract of this processor |

Transistor contract: `NAND()` `0x3bcce6c9` (token id), `mint(uint256 id, uint256 amount) payable` `0x1b2ef1ca`
(value = amount × `mintPrice()` + `protocolFee()`), `mintPrice()` `0x6817c76c`, `protocolFee()` `0xb0e21e8a`,
`balanceOf(address,uint256)` `0x00fdd58e`. Newer processors report a BEM-denominated protocol fee (raw ≈ 1e6) and need
a BEM approval; the tape-out script refuses those and asks you to pick an older public processor.

## Encoding rules

* **Bits are packed LSB-first:** input/output bit *i* is `(byte[i >> 3] >> (i & 7)) & 1` (TAP-02 §5).
* **Netlist:** NAND cells only for Tally; each cell is `0x00` + `a` (u24 big-endian) + `b` (u24 big-endian).
  Signal 0 = constant 0, signal 1 = constant 1, inputs are signals 2…2+nIn−1, gate *i* drives signal 2+nIn+i.
* **Outputs:** `eval()` returns the **last `nOut` gate signals**, in order. The generator appends one inverter per output
  so the five outputs are the last five gates.
* **Gas:** about 2,300–2,400 gas per gate inside `eval` (TAP-02 quotes 2,317). Tally's 94-gate circuit costs roughly
  220k gas per evaluation, well inside a normal transaction.

## Trust notes

* Processors are beacon proxies and the factory is owned by a 3-of-5 multisig (Lathe README, Nov 2026). The circuit
  bytes cannot change, but processor code can be upgraded by TapeOut. Tally's adapter therefore pins the processor
  (`isCPU`), the circuit shape, and the netlist hash at deploy, and `verifyPinnedNetlist()` can be called any time.
* TapeRelay (file network) needs a developer key funded with BEM (5 GiB / 90 days ≈ 0.005 BEM per server, per Spool's
  README). It is not "0 gas / free", and the official client is `@taperelay/client` / `@tapestore/client`. V4 does not
  claim TapeRelay storage; see `apps/tally-deweb/src/lib/storage.ts`.

## Public sources

* Traced — `github.com/defiprince-bit/traced` (`src/lib/xlayer.ts`, `src/lib/bits.ts`)
* Lathe — `github.com/damli40/lathe` (`src/ITapeOut.sol`, `src/BitLib.sol`, `evidence/2026-11-20-preflight.md`)
* PlotPass — `github.com/0andadream/plotpass` (`circuit/plotpass-score.md`, `DEPLOY.md`, `js/deploy.js`)
* Spool — `github.com/miracle352/spool` (`README.md`, `src/backends/taperelay.js`)
