# UI Kit — Landing page

Marketing surface for AntennaLab. Communicates what the tool does, the breadth
of antenna types and substrates, and — centrally — its *honesty* (a first-pass
tool, not an EM solver). Single-page, centered ~1120px column, graticule-free
dark aesthetic with one soft mint hero glow.

## Files
| File | Role |
| --- | --- |
| `index.html` | Page shell, all CSS, React root. Open this. |
| `components.jsx` | Sections: `Nav`, `Hero` (+ live `ScopePanel`), `Steps`, `AntennaGrid`, `SubstrateLibrary`, `Credibility`, `CTA`, `Footer`. |

## Sections
1. **Nav** — sticky, blurred; brand, anchor links, primary CTA to the calculator.
2. **Hero** — display headline ("First-pass antenna dimensions, in milliseconds."),
   lede, dual CTA, a 3-stat strip, and a **scope panel** (a real S11 resonance
   dip + readout tiles) as the product visual.
3. **Steps** — three numbered cards: pick a frequency → choose a substrate → read the geometry.
4. **Antenna grid** — 8 types as cards with Lucide icons; the flagship microstrip
   patch is highlighted with the mint glow + "core" badge.
5. **Substrate library** — a 9-row datasheet table (εr / tanδ / max GHz), mono numerics.
6. **Credibility** — the disclaimer framed as a *feature*, plus textbook citations
   (Balanis, Pozar, McLean).
7. **CTA** + **Footer** — launch the calculator; footer repeats the honesty note.

## Voice
Sentence case throughout, numbers over adjectives ("8 · 9 · 12"), real units and
symbols (εr, tanδ, λ/4, −10 dB), no emoji. The disclaimer is load-bearing, not buried.

## Notes
- The hero CTA and nav button link to `../web_app/index.html` (the calculator kit).
- Fonts via Google Fonts; icons via Lucide CDN; tokens from `../../colors_and_type.css`.
- Responsive: 2-up then 1-up grids; nav links hide on small screens.
