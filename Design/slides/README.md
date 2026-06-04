# Slides — AntennaLab deck template

A 6-slide presentation template in the AntennaLab "Signal Lab" style, built on
the `deck-stage.js` shell (keyboard nav, thumbnail rail, print-to-PDF). Open
`index.html`. Default look is dark + mint; slides use the design tokens so they
stay on-brand.

## Slide types (edit these as your starting layouts)
| # | Label | Layout |
| --- | --- | --- |
| 1 | Title | Logo lockup, eyebrow, big display headline with mint highlight, lede. Graticule + hero glow. |
| 2 | Section | Full-bleed section divider — numbered eyebrow, huge two-tone heading, supporting line. Raised `--bg-1` background. |
| 3 | By the numbers | 4-up stat grid with large mono numerals (the data signature). |
| 4 | Comparison | Two cards side by side; the "winning" option carries the mint glow + badge. |
| 5 | Quote | Oversized pull-quote — used here for the honesty/disclaimer statement. |
| 6 | Closing | Logo + CTA capsule. |

## Notes
- Content is **static HTML** so headings/values are directly editable in the canvas.
- Entrance animations (`.anim` / `.anim2` / `.anim3`) gate on `[data-deck-active]`
  and `prefers-reduced-motion`, so print/PDF and reduced-motion show the end state.
  (They animate *from* hidden — screenshot tools that don't run CSS animations may
  capture the pre-animation frame; in a real browser they play on slide entry.)
- 1280×720 design size; `deck-stage` scales to any viewport and letterboxes.
- Fonts via Google Fonts; tokens from `../colors_and_type.css`.
- No speaker notes are included (add a `#speaker-notes` JSON script only if asked).
