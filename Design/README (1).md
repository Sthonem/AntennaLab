# AntennaLab — Design System

> **"Signal Lab"** — a precision-instrument aesthetic for an RF antenna design tool.
> Deep scope-black surfaces, a phosphor-mint signal accent, electric-cyan data
> traces, and instrument-amber warnings. Dense, numeric, grid-aligned — it should
> feel like a well-made spectrum analyzer, not a generic SaaS dashboard.

---

## 1. Product context

**AntennaLab** is a *frequency-based RF antenna design assistant*. An engineer
enters a **target frequency**, a **substrate (PCB laminate)** and an **antenna
type**, and instantly gets the **initial theoretical design dimensions** from
accepted analytical formulas — no electromagnetic solver required.

It is explicitly a **first-pass / starting-point** tool. Every result carries the
caveat that final performance must be verified with EM simulation (HFSS / CST /
openEMS) or physical measurement. That honesty is part of the brand voice.

**What it computes** (8 antenna strategies):

| Type | Representative outputs |
| --- | --- |
| Wavelength | λ, λ/2, λ/4 |
| Half-wave dipole | total length, arm length |
| Quarter-wave monopole | length, min. ground radius |
| **Microstrip patch** *(flagship)* | W, L, εeff, ΔL, edge resistance, inset depth y₀, 50 Ω feed-line width, ground plane, S11 sweep |
| Yagi-Uda array | element lengths, spacings, boom length, gain estimate |
| Helical / Horn / Array | geometry + gain estimates |

**Supporting data layers**
- **Substrate library** — 9 laminates (FR-4, Rogers RT/duroid 5880 / RO4350B /
  RO3003, Taconic RF-35 / TLY-5, Arlon IsoClad, Alumina, Air) with datasheet
  `εr`, `tanδ`, recommended max frequency and standard thicknesses.
- **Frequency band presets** — 12 quick-select bands (NFC, LoRa 433/868/915,
  GSM 900, GPS L1, Wi-Fi 2.4/5/5.8/6E, BLE, 5G n78).
- **Severity-tagged warning engine** — TE1 surface-wave cutoff, thickness rules,
  substrate frequency limit, high-εr and Chu–McLean electrically-small checks.
- **PDF report export** — parameters, results, geometry drawing, formulas, disclaimer.

**Architecture** (for the reader who has the source): a pure-Python engine
(`engine/`, Strategy pattern, forms generated from each calculator's
`input_schema()`) sits under thin Streamlit and FastAPI layers; a React + Tailwind
frontend talks to the FastAPI service. This design system targets the **web app
(calculator)** and a new **marketing landing page**.

### Surfaces represented in this system
1. **Web app — the calculator** (`ui_kits/web_app/`): the working instrument —
   antenna picker, parameter form, live readouts, geometry / polar-pattern / S11 plots, warnings, PDF export.
2. **Landing page** (`ui_kits/landing/`): marketing surface — hero, what-it-does,
   antenna-type grid, substrate library, honesty/credibility section, CTA.

### Sources given
- **Codebase:** `AntennaLab/` (read-only, mounted) — FastAPI + React frontend
  (`frontend/src/App.jsx`), pure-Python `engine/` with `materials.json`,
  `bands.json`, per-antenna calculators, `warnings.py`, `FORMULAS.md`, tests.
- No Figma, no existing brand kit, no logo (the v1 UI used the 📡 emoji and a
  generic slate + amber Tailwind theme). The brand identity here is **new**,
  built to fit the product.

---

## 2. Content fundamentals

How AntennaLab writes. The voice is that of a **competent RF engineer who
respects your time and never overstates**.

- **Person:** Address the user as **you**; the tool refers to itself in the third
  person or not at all ("AntennaLab computes…", "Results are initial dimensions").
- **Tone:** Precise, plain, quietly confident. No marketing fluff, no hype words
  ("revolutionary", "magic"). Confidence comes from *specificity* — real numbers,
  named formulas, cited textbooks (Balanis, Pozar).
- **Honesty is a feature.** Always frame outputs as a *starting point*. The
  recurring disclaimer — *"Initial design dimensions. Verify with EM simulation
  or measurement."* — is load-bearing brand voice, not boilerplate to hide.
- **Casing:** Sentence case for everything — headings, buttons, labels. NOT
  Title Case. ("Download PDF report", "Radiation pattern", "Substrate library".)
- **Units & symbols are sacred.** Always typeset correctly and spaced:
  `2.4 GHz`, `11.85 mm`, `εr 4.4`, `tanδ 0.0009`, `50 Ω`, `−10 dB`, `λ/4`, `y₀`,
  `εeff`. Use real Unicode (ε, λ, Ω, δ, ₀, ², ×, −). Numbers are monospace.
- **Severity language** mirrors the engine: `CRITICAL` / `WARNING` / `INFO`,
  uppercase, each a terse one-liner. ("WARNING — substrate is electrically thick
  at this frequency; surface-wave losses likely.")
- **Eyebrows / overlines:** short, uppercase, mono, wide-tracked, often a value or
  a band name ("RF DESIGN ASSISTANT", "TRANSMISSION-LINE MODEL", "f = 2.4 GHz").
- **Emoji:** **Not used** in the redesign. The v1 app used 📡 ⚡ ⬇️ — these are
  *replaced* by Lucide line icons. (The only place a 📡 may survive is informal docs.)
- **Numbers over adjectives.** Prefer "9 substrates, 12 bands, results in <5 ms"
  to "comprehensive, fast". Let the data carry the credibility.

**Example copy**
- Hero: *"First-pass antenna dimensions, in milliseconds."* / *"Enter a frequency,
  pick a substrate, get analytical design values from textbook formulas — before
  you ever open an EM solver."*
- Button: `Download PDF report` · `Calculate` · `Pick a band`
- Disclaimer chip: *"Initial design dimensions. Verify with EM simulation (HFSS /
  CST / openEMS) or measurement before fabrication."*

---

## 3. Visual foundations

**Mood.** A darkened lab bench at night: a matte near-black chassis, a glowing
green trace on a scope, crisp white labels. Everything aligns to a grid. It is
*calm and exact*, never busy or decorative.

- **Color.** Dark-first. Surfaces step through four near-black blue-greys
  (`--bg-0…--bg-3`); plot wells get a faint green-black cast (`--bg-scope`). The
  single hero color is **phosphor mint `#34e6a0` (`--signal`)** — used for the
  active antenna, primary actions, the main data trace, and brand. **Electric
  cyan `#38bdf8` (`--trace`)** is the secondary data color (S11 curve, links).
  **Instrument amber `#f5b301`** is reserved for `WARNING` (a deliberate nod to
  the v1 theme), red for `CRITICAL`, soft blue for `INFO`. Color is *scarce* —
  most of the screen is greyscale, so a mint trace reads as signal.
- **Type.** Three families, strict roles. **Space Grotesk** for display/headings
  (geometric, a little technical character). **IBM Plex Sans** for body/UI.
  **JetBrains Mono** for *every* number, measurement, unit, token and code —
  always tabular figures. The mono numerals are the visual signature.
- **Spacing.** 4px base scale (`--sp-1…--sp-8`). Dense but breathable; forms and
  readouts pack tightly, sections get air (48–64px).
- **Backgrounds.** No photography, no gradients-as-decoration. The signature
  texture is a **faint graticule** — a subtle dotted or ruled grid
  (`--grid`) evoking scope/graph paper, used behind heroes and plot areas only.
  Optionally a single soft mint radial glow behind the hero mark. Never busy.
- **Animation.** Restrained and quick. Default `--ease` ~180ms. Traces may *draw
  in* (stroke-dashoffset) on first paint; readouts may count/tick up. Hovers are
  near-instant (110ms). No bounces, no parallax, no infinite decorative loops.
  Honor `prefers-reduced-motion`.
- **Hover states.** Raised surfaces lighten one step (`--bg-2`→`--bg-3`) and the
  border strengthens (`--line-1`→`--line-2`). Signal buttons brighten toward
  `--signal-bright`. Links / cyan items gain underline or glow.
- **Press states.** Subtle: translateY(1px) + slightly dimmer fill
  (`--signal`→`--signal-dim`). No large scale changes.
- **The "powered" glow.** The *active / focused* control earns a mint focus ring
  + soft outer glow (`--glow-signal`) — the one place light leaks, like a lit
  indicator. Used sparingly: focused input, selected antenna, live trace.
- **Borders.** 1px hairlines everywhere (`--line-0/1/2`). This is a
  border-led system, not a shadow-led one — instruments have seams and bezels.
- **Shadows.** Low and crisp, never soft/fluffy (`--shadow-sm/md/lg`). Panels sit
  flat with a hairline; only menus/modals float with `--shadow-lg`. A 1px inset
  top-highlight (`--shadow-inset`) gives surfaces a faint machined edge.
- **Corner radii.** Tight and technical. Inputs/buttons `--r-sm/md` (6–9px),
  cards `--r-lg` (14px), plot wells `--r-md`. Pills only for band/status chips.
  Nothing is very round.
- **Cards.** `--bg-1` fill, 1px `--line-0` border, `--r-lg`, `--shadow-sm` +
  `--shadow-inset`. A readout card puts a small mono eyebrow label on top and a
  large mono value below. No colored left-border-only cards.
- **Transparency / blur.** Sparingly: sticky header is `--bg-0` at ~70% with
  `backdrop-filter: blur(12px)`; tint fills (`--signal-soft`, `--warn-soft`) sit
  over surfaces for status. Plot fills are low-alpha versions of the trace color.
- **Imagery vibe.** Cool, dark, technical. If a photo is ever used it should be
  desaturated/cool-toned PCB or lab macro — but the system prefers *generated
  data viz* (real plots) over stock imagery.
- **Layout rules.** App = fixed sticky header + 3-column work area (antenna
  picker rail · parameter form · results/plots). Landing = centered ~1120px
  column, generous vertical rhythm, graticule behind the hero only.

---

## 4. Iconography

- **System:** **[Lucide](https://lucide.dev)** — thin, consistent 1.75–2px stroke,
  rounded caps/joins. It matches the precise, hairline character of the UI and is
  CDN-available, so it is adopted wholesale. *(Substitution note: the v1 app had
  **no** real icon set — it used the emoji 📡 ⚡ ⬇️. Lucide replaces these. This is
  a deliberate addition, flagged here.)*
- **Load (CDN):** `<script src="https://unpkg.com/lucide@latest"></script>` then
  `lucide.createIcons()` — or per-icon SVG from `lucide-static`. Default stroke
  `1.75`, `currentColor`, so icons inherit `--fg-1` / `--signal` etc.
- **Common icons & meaning:** `radio` / `radio-tower` / `antenna` → antenna &
  brand-adjacent; `waves` / `audio-waveform` / `activity` → signal / pattern /
  S11; `ruler` → dimensions; `layers` → substrate;
  `zap` → frequency preset / band; `download` → PDF export; `triangle-alert` →
  WARNING; `octagon-alert` → CRITICAL; `info` → INFO; `circuit-board` /
  `cpu` → PCB context.
- **Sizing:** 16px inline with text, 18–20px in buttons/list rows, 24px feature.
  Icons are tinted, never multi-color. No emoji, no decorative illustration.
- **Brand mark:** `assets/logo-mark.svg` (radiating-arc transmit mark) and
  `assets/logo-wordmark.svg` (mark + "Antenna**Lab**"). Mark is phosphor mint on
  transparent; the wordmark's "Lab" is mint, "Antenna" is `--fg-0`.

---

## 5. Index — what's in this system

| Path | What it is |
| --- | --- |
| `README.md` | This file — context, voice, visual foundations, iconography, index. |
| `colors_and_type.css` | All design tokens: colors, surfaces, type scale, spacing, radii, shadows, motion + semantic type classes (`.ds-h1`, `.ds-readout`, …). Import this everywhere. **Supports 4 theme combinations** via `<html>` attributes — see Theme system below. |
| `theme-toggle.js` | Early-loaded switcher: applies persisted `data-theme`/`data-accent` to `<html>`, exposes `window.ALTheme`. |
| `theme-switch.jsx` | Shared React control (`window.ThemeSwitch`) — segmented dark/light + mint/amber toggle used in both kits. |
| `SKILL.md` | Agent-Skills entry point (portable to Claude Code). |
| `assets/` | `logo-mark.svg`, `logo-wordmark.svg`. |
| `preview/` | Design-system reference cards (colors, type, spacing, components) shown in the Design System tab. |
| `ui_kits/web_app/` | **Calculator** UI kit — `index.html` + JSX (`data.js`, `plots.jsx`, `components.jsx`, `screens.jsx`). 4 screens: **Calculator, Compare, Library, Settings** (tabbed). Live-computing. |
| `ui_kits/landing/` | **Landing page** UI kit — `index.html` + `components.jsx`. |
| `slides/` | **Deck template** — `index.html` (deck-stage) with 6 on-brand slide layouts + README. |

## Theme system

The CSS ships **dark + light** modes and **mint + amber** accents, set on `<html>`:

| Attribute | Values | Default |
| --- | --- | --- |
| `data-theme` | (unset) = dark · `light` = lab-paper light | dark |
| `data-accent` | (unset) = phosphor mint · `amber` = instrument amber (v1 nod) | mint |

All four combinations compose and are tuned for contrast (mint deepens to `#0f9d6e`
on light; amber becomes ochre `#b07c00` on light; warning shifts to orange under the
amber accent so it never collides with the accent). Load `theme-toggle.js` early to
apply the persisted choice before paint; drop in `<ThemeSwitch/>` for the UI control.
Author components against the tokens (never hard-code hex) so they follow the theme —
SVG plots included.

**Fonts:** Space Grotesk, IBM Plex Sans, JetBrains Mono — all open-source, loaded
from **Google Fonts** (see the `<link>` in `colors_and_type.css`). No local font
files are bundled; if you need offline/self-hosted fonts, download these three
families and drop them in `fonts/`. *(Flagged: fonts are CDN-loaded.)*

**Icons:** Lucide via CDN (`unpkg.com/lucide`). No local icon assets bundled.
