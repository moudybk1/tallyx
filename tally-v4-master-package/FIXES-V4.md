# FIXES-V4 — what changed from tally-v3 and what you still need to check

## Fixed

1. **Adapter ABI (was a blocker).** V3 called `evaluate(uint256,uint256)`; TapeOut processors expose
   `eval(uint256 id, bytes inputs) returns (bytes)` (selector `0x934d06ea`). The V3 tests passed only because the mock
   copied the wrong interface. `TapeOutCircuitAdapter` now packs the 11 input bits LSB-first into 2 bytes and reads
   verdict (bits 0–2) and tier (bits 3–4) from the first output byte.
2. **Adapter pinning.** Constructor checks `factory.isCPU(processor)`, `circuitInfo == (11, 5, 0, *)` and
   `keccak256(netlist(id))` against the repo netlist (`SKIP_NETLIST_PIN=true` turns off only the last check).
   `verifyPinnedNetlist()` re-checks later.
3. **Circuit with a real job.** `UnderwriteGate` (6-input AND) → **CreditPolicyGate**: 11 inputs, 5 outputs, 94 NAND.
   It decides the advance tier 70 / 80 / 90 % or rejects (code 010, previously reserved). Spec: `docs/05`.
4. **Vault drain via fake client.** `enforceClientWhitelist` (default off) removed; credit lines are always enforced.
5. **Fake "proof of decryption".** Chain stores `keccak256(sha256(pdf))`; `acceptInvoice` needs `sha256(pdf)`.
   The encrypted file no longer carries the plain hash either.
6. **Owner could swap the circuit freely.** `setCircuitAdapter` is instant only while `totalShares == 0`; afterwards it
   proposes, `executeCircuitAdapter` after 7 days, `cancelCircuitAdapter`, and one-way `freezeCircuit()` (live adapter
   only).
7. **Stale share price during the grace period.** `flagOverdue(id)` (permissionless) removes late principal from
   `totalVaultAssets()` immediately; settle / write-off clear the flag.
8. **No recovery path.** A `DEFAULTED` invoice can still be settled; the full face value goes to the vault.
9. **Client record.** On-time / late / default counts per client, written on factored settlements, write-offs and
   recoveries. Invoices paid without an advance do not count (no history by cycling money).
10. **Stack-depth risks.** `getVaultMetrics` returns a struct; the invoice mapping is internal (`getInvoice`); the
    settlement path is split into small functions.
11. **USDT.** Defaults to USD₮0 `0x779Ded0c9e1022225f8E0630b35a9b54bE713736` (the old bridged USDT is dormant).
12. **TapeRelay claims.** Removed the guessed endpoint and silent `localStorage` fallback. Storage is an encrypted
    `.tally.json` handoff by default, or an explicitly labelled one-browser rehearsal mode.
13. **Frontend build.** Added `src/vite-env.d.ts` (V3 had `import.meta.env` without Vite types, so `tsc --noEmit` would
    fail) and typed-array casts needed by TypeScript ≥ 5.7.
14. **Docs.** Rewritten without "air-gapped", "0 gas", fixed-85 % and APR claims; new `docs/05` (circuit) and `docs/09`
    (TapeOut facts with sources). `design/tally-console-prototype.html` renamed `legacy-v3-prototype.html`.
15. **Tooling.** `TapeOutCreditPolicy.s.sol` (mint NAND + tape out), `SwitchToLiveCircuit`, generator script.

## Verified here

* `python3 circuit/build_credit_policy.py`: the 94-gate NAND netlist equals the reference on all 2,048 inputs.
* A Python transliteration of `CreditPolicyReference` (Solidity), of `MockTapeOutCircuits.eval` and of the adapter's
  packing agree with the netlist on all 2,048 inputs.
* Every selector in `docs/09` recomputed with keccak256; factory and USD₮0 addresses pass EIP-55 checksum.
* The app type-checks with stub types for viem/preact (catches syntax and local type errors, not viem-specific ones).

## Not verified here — do this first

1. `forge build && forge test -vv` (Foundry was not available where this was written).
2. `npm install && npm run build` in `apps/tally-deweb`.
3. In the official Telegram: which public processor to use and its current fees; whether `netlist(id)` returns the
   exact bytes passed to `tapeout` (if not, deploy with `SKIP_NETLIST_PIN=true`).
4. Rehearse tape-out + deploy on an anvil fork of X Layer mainnet before the real broadcast.
