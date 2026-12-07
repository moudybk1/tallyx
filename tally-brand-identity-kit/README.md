# TALLY — Complete Brand Identity Kit (v1.0)

**Visual Direction:** Silicon Cobalt — Institutional Clearinghouse Precision  
**Tagline:** *The Policy is the Chip*  
**Protocol:** Deterministic Invoice Factoring on X Layer (Powered by TapeOut)

---

## Package Contents

```text
tally-brand-identity-kit/
├── README.md                                  # Quick-start guide & directory index
├── 01-BRAND-GUIDELINES.md                     # Full brand strategy, voice, logo & UI guidelines
├── 02-TALLY-BRAND-MANUAL.pdf                  # Printable / shareable 4-page PDF Brand Manual
├── logos/
│   ├── svg/                                   # Resolution-independent vector logos (font-free paths)
│   │   ├── tally-mark-light.svg               # Dual-Fold T standalone mark (light backgrounds)
│   │   ├── tally-mark-dark.svg                # Dual-Fold T standalone mark (dark #0F172A backgrounds)
│   │   ├── tally-mark-3color-flat.svg         # Strict 3-color flat variant (#0F172A, #2563EB, #38BDF8)
│   │   ├── tally-mark-mono-slate.svg          # Single-ink Midnight Slate stamp
│   │   ├── tally-mark-mono-white.svg          # Single-ink pure white stamp
│   │   ├── tally-lockup-horizontal-light.svg  # Primary navbar horizontal lockup (light)
│   │   ├── tally-lockup-horizontal-dark.svg   # Primary navbar horizontal lockup (dark)
│   │   ├── tally-lockup-tagline-light.svg     # Hero horizontal lockup + "THE POLICY IS THE CHIP"
│   │   ├── tally-lockup-tagline-dark.svg      # Dark hero lockup + "THE POLICY IS THE CHIP"
│   │   ├── tally-lockup-stacked-light.svg     # Vertical stacked emblem + wordmark (light)
│   │   └── tally-lockup-stacked-dark.svg      # Vertical stacked emblem + wordmark (dark)
│   ├── png/                                   # High-resolution transparent PNG exports (SSAA)
│   │   ├── tally-mark-light-1024.png
│   │   ├── tally-mark-dark-1024.png
│   │   ├── tally-app-icon-light-1024.png
│   │   ├── tally-app-icon-dark-1024.png
│   │   ├── tally-lockup-horizontal-light-2400.png
│   │   ├── tally-lockup-horizontal-dark-2400.png
│   │   ├── tally-lockup-stacked-light-1600.png
│   │   └── tally-lockup-stacked-dark-1600.png
│   └── favicon/                               # Web & DeWEB container favicon bundle
│       ├── favicon.svg
│       ├── favicon-16x16.png
│       ├── favicon-32x32.png
│       ├── apple-touch-icon-180x180.png
│       ├── icon-512x512.png
│       └── site.webmanifest
├── tokens/                                    # Production UI design tokens
│   ├── tally-tokens.css                       # Zero-CDN CSS variables, dark mode & verdict badges
│   ├── tally-tokens.json                      # W3C Design Tokens JSON
│   └── tailwind.preset.js                     # Tailwind CSS theme configuration
└── templates/                                 # Ready-to-use visual templates
    ├── brand-specimen.html                    # Self-contained HTML brand & UI component showcase
    ├── social-banner-1500x500.svg             # Vector X/Twitter & GitHub social header
    └── social-banner-1500x500.png             # Raster 1500×500 social header
```

---

## Quick Integration (`apps/tally-deweb`)

1. **Styles & Tokens:** Copy `tokens/tally-tokens.css` into your DeWEB application styles and import it before component rules.
2. **Inline Navbar Logo:** Embed `logos/svg/tally-lockup-horizontal-light.svg` (or `-dark.svg`) directly into your HTML header so the single-file `dist/index.html` build stays 100% self-contained with zero external asset requests.
3. **Favicons:** Copy the contents of `logos/favicon/` to your public root and link `favicon.svg` and `site.webmanifest` in `<head>`.
