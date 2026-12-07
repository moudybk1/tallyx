# 07 — Design System: "Institutional Clearinghouse" (Anti-AI-Slop)

* **Aesthetic Direction:** Swiss commercial clearinghouse ledger & archival paper—rejecting neon dark-mode gradients, glassmorphism, pill clutter, and UI emojis.
* **Color System (`design/clearinghouse-tokens.css`):**
  * Surfaces: `#F7F5F0` warm ledger paper · `#FFFFFF` crisp data panels · `#EDEAE2` inset audit rail.
  * Ink & Rules: `#121312` carbon ink · `#52524E` stone labels · `#D5D1C8` sharp `1px` rules (`0–2px` border radius).
  * Semantic Circuit Verdicts: Clearing Green (`#0D5C3E` / `#E9F5EF` for `#011`), Ochre (`#854D0E` / `#FEF7E6` for `#000/#001`), Crimson (`#991B1B` / `#FCEAEA` for `#010/#100/#101/#110/#111`).
* **Typography:** Editorial serif (`Iowan Old Style` / `Georgia`) for titles + `tabular-nums` monospace (`SFMono-Regular` / `IBM Plex Mono`) for every USDT amount, Tier rate, Share Price, Utilization %, and 11-bit circuit vector. Zero external CDN font requests for 100% TapeKit DeWEB sandbox purity.
* **Prototype:** `design/legacy-v3-prototype.html` is the V3 visual mock (6-bit gate, fixed 85 % advance). The real V4 app is `apps/tally-deweb`; use the prototype only for look and feel.
