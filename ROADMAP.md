# 🗺️ AntennaLab — Roadmap

Gap-closing plan from a three-lens review (**researcher · engineer · end-user/product**),
ordered by ROI and dependency. Each phase notes the gap it closes and who asked for it.

---

## Phase 1 — Ship it 🚀  ✅ DONE (via Cursor) — live at <https://antennalab.onrender.com>

- [x] Git repo + **MIT license** — github.com/Sthonem/AntennaLab (private)
- [x] **GitHub Actions CI** — pytest + frontend build
- [x] **Single-service Docker deploy** on Render — multi-stage: Vite build + FastAPI
      serves the API *and* the static bundle → one URL, **same-origin, no CORS**.
      (`Dockerfile`, `render.yaml`, `requirements-api.txt`.)
- [ ] README: live-demo link, screenshots/GIF, badges  ← only piece left

> Closed the universal #1 gap: deployed, on GitHub, CI green. (Render free tier
> sleeps on inactivity; first hit ~50 s cold start.)

## Phase 2 — Product consolidation 🎯  ✅ DONE (via Cursor)
- [x] **Shareable design URLs** — state in the `#/app` URL + "Copy link"
- [x] Cold-start UX ("Waking up the engine…" on the free tier)
- [x] **Mobile-responsive + a11y** pass (keyboard, ARIA, aria-live results)
- [x] "About / how it's validated" surfaced *in the UI*

## Phase 3 — Engineering depth ⚙️  ✅ DONE (PR #1, merged + live)
- [x] **DXF export** for the patch → KiCad/CAD (`/export/{name}/dxf`)
- [x] **openEMS script export** — the bridge to real EM simulation
- [x] **Tolerance / sensitivity sweep** (εr, h → f₀ shift) with plots
- [x] **Radiation-efficiency** estimate (Q-decomposition) in the results
- [ ] Gerber export (DXF covers the KiCad path for now)
- [ ] Expanded validation table (vs a 2nd reference / openEMS round-trip)

## Phase 4 — Modern coverage 📡
- [ ] **PIFA / IFA** (the IoT & mobile workhorses)
- [ ] **mmWave / 5G FR2** bands (n257/n258/n260), UWB, NB-IoT presets
- [ ] Frequency-dependent εr (dispersion) for the patch

> Closes: *"textbook, not a modern set", "missing IoT/mmWave"* — engineer.

## Phase 5 — Stretch / research 🔬
- [ ] LLM "suggest an antenna from requirements" assistant
- [ ] **ML correction layer**: analytical → simulated/measured offset (needs a dataset)
- [ ] Saved designs / project history

> Closes: novelty, persistence — researcher + user.

---

## ✅ Done (current)
8 antennas · 9 substrates · 12 bands · severity warning engine · radiation patterns ·
S11 + scipy inset match · PDF report · Streamlit + FastAPI + React · FORMULAS.md · 25 tests · Balanis-validated.
