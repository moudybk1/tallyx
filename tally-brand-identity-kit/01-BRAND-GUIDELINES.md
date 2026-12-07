# TALLY — Brand Identity Guidelines (v1.0)

**Aesthetic Direction:** Silicon Cobalt — Institutional Clearinghouse Precision  
**Core Tagline:** *The Policy is the Chip*  
**Platform:** Deterministic Invoice Factoring on X Layer (Powered by TapeOut)

---

## 1. Brand Essence & Strategic Positioning

TALLY solves a concrete working-capital bottleneck in on-chain commerce: service firms paid in stablecoins (development studios, security auditors, and agencies) routinely wait 30 to 60 days for approved invoices to settle, while traditional factoring vaults force Liquidity Providers (LPs) to trust a human operator who can alter advance rates at will.

TALLY eliminates discretionary policy risk by compiling the underwriting rule directly into **CreditPolicyGate**, a 94-NAND combinational logic circuit taped out on X Layer. Once deployed and frozen, the advance policy is immutable, exhaustively testable across all 2,048 input combinations, and enforced at the hardware circuit layer.

### Core Brand Pillars
1. **Deterministic Trust:** Underwriting rules are fixed in silicon logic rather than mutable admin parameters.
2. **Instant Liquidity Velocity:** Suppliers draw 70%, 80%, or 90% of invoice face value in USD₮0 the moment the client accepts with cryptographic document proof.
3. **Confidential Document Integrity:** Invoice PDFs are encrypted client-side using AES-256-GCM; only ciphertext and cryptographic commitments touch public storage or chain state.
4. **Swiss Clearinghouse Clarity:** Every interface surface prioritizes legible numbers, crisp 1px structural rules, and zero visual clutter.

---

## 2. Verbal Identity & Messaging Framework

### Voice Attributes
* **Direct & Factual:** Lead with exact rates, tenors, and circuit guarantees. Avoid speculative hype or unverified yield promises.
* **Technically Grounded:** Explain *how* safety works in plain, concrete terms (e.g., 7-day circuit swap timelock, `freezeCircuit()`, permissionless overdue markdowns).
* **Calm Authority:** Write like a modern commercial clearinghouse—measured, transparent, and precise.

### Audience-Specific Messaging
* **For Suppliers (Studios, Auditors, Agencies):**  
  *"Turn accepted invoices into same-day USD₮0 liquidity—at a transparent upfront fee of 2.0% (≤30 days) or 3.3% (31–60 days), with your PDF kept encrypted end-to-end."*
* **For Clients / Payers (DAOs, Protocols, Treasuries):**  
  *"Verify encrypted invoices locally in your browser, prove document access on-chain without exposing sensitive PDFs, and settle cleanly at maturity."*
* **For Liquidity Providers (USD₮0 Holders):**  
  *"Earn real receivable fees governed by a taped-out X Layer circuit anyone can audit—protected by a 7-day swap timelock, permanent circuit freeze, and instant overdue principal markdowns."*

---

## 3. Logo Architecture: *The Dual-Fold T*

### Conceptual Meaning
The **Dual-Fold T** monogram fuses two physical and computational metaphors into a single geometric form built on an exact `1 : 3` architectural slant:
* **The Folded Ledger Plane:** Represents a physical commercial invoice folding seamlessly into an automated digital settlement instrument.
* **The Faceted Silicon Die:** The beveled crystal wing on the upper right evokes a taped-out logic gate evaluating inputs at hardware speed.
* **Forward Kinetic Slant:** The ~17.7° forward lean communicates rapid capital velocity from `ACCEPTED` to `FUNDED`.

### Official Lockup Variants
| Variant | File Name | Recommended Context |
| :--- | :--- | :--- |
| **Primary Horizontal + Tagline** | `tally-lockup-tagline-light.svg` / `-dark.svg` | Hero headers, pitch decks, README banners, documentation covers |
| **Horizontal Lockup** | `tally-lockup-horizontal-light.svg` / `-dark.svg` | Application top navigation bar (`apps/tally-deweb`), compact headers |
| **Stacked Lockup** | `tally-lockup-stacked-light.svg` / `-dark.svg` | Square social avatars, presentation title cards, splash screens |
| **Standalone Mark** | `tally-mark-light.svg` / `-dark.svg` | App icons, favicons, watermarks, compact mobile headers |
| **Strict 3-Color Flat Mark** | `tally-mark-3color-flat.svg` | Print silk-screening or strict 3-spot-color production |
| **Monochrome Stamps** | `tally-mark-mono-slate.svg` / `-white.svg` | Single-ink legal stamps, embossed merchandise, partner logo walls |

### Clear Space & Minimum Size
* **Clear Space (`X`):** Maintain a minimum protective margin equal to **50% of the height of the crossbar (`X`)** on all four sides of the mark or lockup.
* **Minimum Digital Size:**
  * Standalone Mark: `24px × 24px` (or `16px × 16px` in dedicated favicon container)
  * Horizontal Lockup: `120px` width
  * Tagline Lockup: `200px` width (below `200px`, omit the tagline so monospace text remains crisp)

### Logo Misuse (Do Not)
* Do **not** apply drop shadows, outer glows, neon gradients, or 3D bevel filters.
* Do **not** rotate, skew, stretch, or alter the `1 : 3` slant angle of the mark.
* Do **not** place the light-mode mark (`#0F172A` stem) on dark backgrounds without switching to the dark-mode variant (`#F8FAFC` stem).
* Do **not** substitute unapproved brand colors or outline the geometry with strokes.

---

## 4. Three-Color System: *Silicon Cobalt*

TALLY uses a disciplined **60 / 30 / 10** color proportion across brand communications and product interfaces:

| Role | Color Name | Hex | RGB | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **60% Brand Anchor** | **Midnight Slate** | `#0F172A` | `15, 23, 42` | Primary ink, light-mode logo stem, dark-mode background canvas, ledger headers |
| **30% Brand Primary** | **Precision Cobalt** | `#2563EB` | `37, 99, 235` | Primary action buttons (`Request Advance`, `Settle`), active tabs, logo crossbar |
| **10% Brand Accent** | **Glacier Sky** | `#38BDF8` | `56, 189, 248` | Logo fold wing, keyboard focus rings, active bit highlights in the 11-bit inspector |
| *Tonal Support* | *Deep Cobalt Fold* | `#1D4ED8` | `29, 78, 216` | Button hover states and inner origami fold facet |
| *Tonal Support* | *Ice Sky* | `#7DD3FC` | `125, 211, 252` | Upper bevel crystal highlight |

### Neutral Surfaces & Hairline Rules
* **Light Mode:** Canvas `#F8FAFC` · Data Panels `#FFFFFF` · Inset Audit Rail `#F1F5F9` · Hairline Rules `#E2E8F0`
* **Dark Mode:** Canvas `#0B1120` · Data Panels `#0F172A` · Inset Audit Rail `#1E293B` · Hairline Rules `#1E293B`

### Semantic Circuit Verdicts (Isolated from Brand Blue)
To prevent operators or LPs from confusing brand actions with hardware circuit outcomes, **CreditPolicyGate** verdicts use dedicated semantic colors:
* **Approve (`011` — Tier 1 / 2 / 3):** Foreground `#0D5C3E` on Surface `#E9F5EF`
* **Pending / Invalid (`000`, `001`):** Foreground `#854D0E` on Surface `#FEF7E6`
* **Rejected / Halted (`010`, `100`–`111`):** Foreground `#991B1B` on Surface `#FCEAEA`

---

## 5. Zero-CDN Typography System

Because TALLY's frontend compiles into a self-contained single-file HTML bundle (`dist/index.html`) hosted on an X Layer DeWEB container, **external font CDN requests are prohibited**. All typography relies on crisp local system font stacks:

* **UI & Headings:** `-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
  * Page Titles: `24px–28px`, Weight `700–800`, Letter-spacing `-0.02em`
  * Section Labels: `11px–12px`, Monospace uppercase, Letter-spacing `+0.10em`
* **Financial Figures, Rates & 11-Bit Vectors:** `"SFMono-Regular", "IBM Plex Mono", ui-monospace, Menlo, Monaco, Consolas, monospace`
  * **Mandatory Rule:** Every USD₮0 amount, advance percentage (`70% / 80% / 90%`), share price, utilization ratio, and 11-bit input vector (`E D F A T L H0 H1 K Lt C`) must apply `font-variant-numeric: tabular-nums` so columns align vertically with zero horizontal jitter.

---

## 6. UI Architecture & Anti-AI-Slop Standards

1. **Flat Structural Grid:** Use sharp `1px` borders (`#E2E8F0`) and minimal border radii (`2px` for cards/badges, `4px` for interactive buttons/inputs).
2. **No Visual Noise:** Reject glassmorphism, heavy drop shadows, floating pill clutter, decorative neon gradients, and UI emojis.
3. **Circuit Transparency First:** Always surface the active adapter state (`LIVE CIRCUIT #<id>` vs. `STAND-IN`), netlist pin verification status, and the 11 input bits alongside every advance quote.
