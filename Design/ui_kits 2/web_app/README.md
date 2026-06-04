# UI Kit — Web app (calculator)

High-fidelity, **live-computing** recreation of the AntennaLab calculator. The
analytical engine is ported to JS, so readouts, geometry, radiation pattern and
the S11 sweep update in real time as you change inputs — this is a working
instrument, not a static mock.

## Files
| File | Role |
| --- | --- |
| `index.html` | App shell, all CSS, React root + wiring (tabs + view switching). Open this. |
| `data.js` | `window.AL` — materials, bands, antenna registry + ported physics (patch transmission-line model, S11, pattern synthesis). |
| `plots.jsx` | SVG data-viz: `GeometryPlot`, `PolarPattern`, `S11Chart` (token-driven, theme-aware). |
| `components.jsx` | UI: `Header`, `AntennaPicker`, `ParameterForm`, `ReadoutGrid`, `WarningList`, `Disclaimer`, `Icon`. |
| `screens.jsx` | Extra screens: `Tabs`, `Library` (saved designs), `Compare` (side-by-side + S11 overlay), `Settings`. |

## Screens (tabbed)
1. **Calculator** — the working instrument (default).
2. **Compare** — pick two saved designs; diffed dimension table + overlaid S11 traces (mint vs cyan).
3. **Library** — saved-design cards with live-computed metrics; click to open in the calculator; search + "New design".
4. **Settings** — units, default substrate/impedance, precision, theme + accent, disclaimer toggle.

The header carries the brand lockup, status pills, and the **theme/accent switch**
(`<ThemeSwitch/>`) — dark/light + mint/amber, persisted.

## What the Calculator demonstrates
- **Sticky header** with the brand lockup + status pills (blurred translucent bar).
- **Antenna picker rail** — 8 types as list rows; selected row gets the mint
  "powered" glow; "core" flag on the flagship microstrip patch.
- **Band preset chips** — 12 quick-select bands; active chip is mint.
- **Schema-driven parameter form** — frequency (value + unit), substrate select
  (auto-fills εr/tanδ/limit), number fields; focused input earns the glow.
- **Readout grid** — mono tabular design dimensions, first value + key metrics tinted.
- **Severity-tagged warnings** — real checks (substrate limit, electrical
  thickness, high εr, loss tangent) driven by the live numbers.
- **Geometry drawing**, **polar radiation pattern**, **S11 return-loss sweep** —
  all SVG, brand-styled, recomputed live.
- **PDF report** action (mocked with a toast) + Reset.

## Component coverage
Buttons (primary / ghost), inputs (text/number/select, focused), list rows, pills,
readout cards, status callouts, SVG plots, sticky header, toast. Reuse these as
the building blocks for any AntennaLab app screen.

## Notes
- Physics is faithful (validated against the Balanis worked example in the source
  engine) but simplified for the browser — it's a *cosmetic + behavioral*
  recreation, not the production engine. The PDF export is mocked.
- Fonts via Google Fonts; icons via Lucide CDN; tokens from `../../colors_and_type.css`.
- Fully responsive: collapses to a single column below 980px.
