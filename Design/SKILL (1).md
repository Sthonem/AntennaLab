---
name: antennalab-design
description: Use this skill to generate well-branded interfaces and assets for AntennaLab, an RF antenna design assistant, either for production or throwaway prototypes/mocks/etc. Contains essential design guidelines, colors, type, fonts, assets, and UI kit components for prototyping.
user-invocable: true
---

Read the `README.md` file within this skill, and explore the other available files.

AntennaLab is a frequency-based RF antenna design assistant ("Signal Lab" aesthetic:
dark scope-black surfaces, phosphor-mint signal accent `#34e6a0`, electric-cyan data
traces, instrument-amber warnings; Space Grotesk + IBM Plex Sans + JetBrains Mono).

Key files:
- `README.md` — product context, content/voice rules, visual foundations, iconography, index.
- `colors_and_type.css` — all design tokens + semantic type classes. Import this in any artifact.
- `assets/` — `logo-mark.svg`, `logo-wordmark.svg`.
- `preview/` — design-system reference cards (colors, type, spacing, components).
- `ui_kits/web_app/` — the calculator UI (live-computing React kit + components).
- `ui_kits/landing/` — the marketing landing page (React sections).

If creating visual artifacts (slides, mocks, throwaway prototypes, etc), copy assets
out and create static HTML files for the user to view — link `colors_and_type.css`,
load the three Google Fonts, and use Lucide for icons. If working on production code,
copy assets and read the rules here to become an expert in designing with this brand.

If the user invokes this skill without any other guidance, ask them what they want to
build or design, ask some questions, and act as an expert designer who outputs HTML
artifacts _or_ production code, depending on the need. Always keep the voice precise,
honest and numeric, and treat units/symbols as sacred (εr, tanδ, λ/4, 50 Ω, −10 dB).
