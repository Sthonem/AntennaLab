<div align="center">

# 📡 AntennaLab

**Frequency-based RF antenna design assistant** — analytical first-pass
dimensions, radiation patterns, S11 and CAD/EM exports, in milliseconds.

[![CI](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml/badge.svg)](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-blue.svg)](pyproject.toml)
[![Live demo](https://img.shields.io/badge/demo-antennalab.onrender.com-34e6a0)](https://antennalab.onrender.com)

**Live demo → <https://antennalab.onrender.com>**
*(free tier — first load may take ~50 s while the instance wakes)*

</div>

Enter a target frequency, pick a substrate and an antenna type. AntennaLab
returns the **initial theoretical design** from accepted analytical formulas
(Balanis, Pozar, Kraus) — with engineering warnings, radiation patterns, a
return-loss sweep, tolerance analysis, and one-click **PDF / DXF / openEMS**
exports. No EM solver required to get started.

> ⚠️ Results are **initial design dimensions**. Verify final performance with
> electromagnetic simulation (HFSS / CST / openEMS) or measurement.

| | |
|---|---|
| ![Radiation patterns](docs/img/patterns.png) | ![S11](docs/img/s11.png) |
| ![Tolerance sensitivity](docs/img/sensitivity.png) | ![DXF export](docs/img/dxf.png) |

*All four figures are real engine output (`docs/img/`, generated from the code in this repo).*

---

## What it does

| Capability | Detail |
| --- | --- |
| **8 antenna types** | wavelength, half-wave dipole, λ/4 monopole, **microstrip patch** (flagship), Yagi-Uda, axial-mode helical, pyramidal horn, linear array |
| **Feed design** | edge resistance, inset-feed depth y₀ for a target Z₀, 50 Ω microstrip line width (Wheeler/Hammerstad), scipy-optimised match |
| **Real materials** | 9 laminates with datasheet εr / tanδ / max-frequency / standard thicknesses (FR-4, Rogers, Taconic, Arlon, alumina) |
| **Warning engine** | severity-tagged checks: TE1 surface-wave cutoff, substrate thickness rule, datasheet frequency limit, high-εr bandwidth, Chu–McLean electrically-small limit |
| **Analysis** | radiation patterns (incl. Dolph-Chebyshev array synthesis), \|S11\| sweep + bandwidth, **radiation efficiency** (Q-decomposition), **εr/h tolerance sweep** |
| **Exports** | one-page **PDF** report · **DXF** (KiCad/CAD) · runnable **openEMS** FDTD script |
| **12 band presets** | Wi-Fi 2.4/5/5.8/6E, LoRa 433/868/915, GSM, GPS L1, 5G n78, BLE, NFC |

---

## Architecture

The calculation **engine is pure Python with zero UI dependencies**; everything
else is a thin layer over it. In production a single Docker service builds the
React app and serves it from FastAPI — **one URL, same origin, no CORS**.

```
                 ┌────────────────────────────────────┐
                 │  engine/   (pure Python + scipy)   │
   schema-driven │  • AntennaCalculator (Strategy)    │   CalcResult: outputs,
   forms  ◄──────┤  • REGISTRY — 8 antenna types      ├──► severity warnings,
                 │  • materials / bands / warnings    │   geometry, pattern,
                 │  • pattern · response · sensitivity│   S11, sensitivity
                 └──────────────┬─────────────────────┘
                                │
                 ┌──────────────┴─────────────────────┐
                 │  api/ (FastAPI)  + report.py (PDF) │
                 │                  + export.py (DXF, │
                 │                    openEMS script) │
                 └──────────────┬─────────────────────┘
                                │ serves frontend/dist (single service)
                 ┌──────────────┴─────────────────────┐
                 │  frontend/ (React + Vite)          │
                 │  "Signal Lab" design system ·      │
                 │  dark/light × mint/amber themes ·  │
                 │  shareable design URLs             │
                 └────────────────────────────────────┘
        (app_streamlit.py = local validation/dev tool over the same engine)
```

Each calculator declares its own `input_schema()`, so **forms are generated
from the engine** — adding an antenna automatically updates the React app, the
Streamlit tool, the API and the PDF report.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /antennas` · `/materials` · `/bands` | registry, substrate library, band presets |
| `POST /calculate/{name}` | dimensions + severity warnings + geometry |
| `POST /pattern/{name}` | normalized radiation pattern (polar data) |
| `POST /response/{name}` | \|S11\| sweep, bandwidth, scipy-matched inset |
| `POST /sensitivity/{name}` | εr / h tolerance sweep → resonant-frequency drift |
| `POST /report/{name}` | one-page PDF design report |
| `POST /export/{name}/dxf` · `/export/{name}/openems` | CAD drawing · FDTD script |

Interactive docs at `/docs` (Swagger) when running locally.

---

## Quickstart

```bash
# Full app in one container (what production runs)
docker build -t antennalab . && docker run -p 8000:8000 antennalab
# → http://localhost:8000

# Local development
pip install -r requirements.txt
uvicorn api.main:app --reload                 # API     http://127.0.0.1:8000
cd frontend && npm install && npm run dev     # React   http://127.0.0.1:5173

# Validation suite (30 tests, incl. the Balanis worked example)
pytest -q
```

Use the engine directly:

```python
from engine import get
res = get("microstrip_patch").calculate({"frequency": 2.4e9, "er": 4.4, "h": 1.6})
for o in res.outputs:
    print(f"{o.label}: {o.value:.2f} {o.unit}")
```

**Deploy** — push to GitHub → Render **New → Blueprint** (reads `render.yaml`,
builds the `Dockerfile`). Free instances sleep when idle (~50 s first wake).

---

## The math — validated, documented, auditable

📐 **[FORMULAS.md](FORMULAS.md)** documents *every* equation, constant and
limit check in the engine — each with the exact Python line, units, validity
range and literature citation, cross-linked to the source files.

**Validation** — the patch reproduces the Balanis *Antenna Theory* worked
example (RT/duroid 5880, 10 GHz, εr 2.2, h 1.588 mm), asserted in CI:

| Quantity | Balanis | AntennaLab |
| --- | --- | --- |
| W | 11.86 mm | 11.85 mm |
| εeff | 1.972 | 1.972 |
| ΔL | 0.81 mm | 0.81 mm |
| L | 9.06 mm | 9.05 mm |

**Engineering insight, not just numbers** (FR-4 patch @ 2.4 GHz):
radiation efficiency ≈ **55 %** (vs ≈ 99 % on RT/duroid) and f₀ drifts
**−26 MHz per +0.1 εr** — so FR-4's ±0.2 εr tolerance (±53 MHz) exceeds the
~26 MHz impedance bandwidth. That's why the tolerance sweep exists.

## Add a new antenna

```python
# engine/calculators/my_antenna.py
from ..base import AntennaCalculator, CalcResult, Field, Output, register, C

@register
class MyAntenna(AntennaCalculator):
    name, label = "my_antenna", "My Antenna"

    def input_schema(self):
        return [Field("frequency", "Frequency", "frequency", 2.4, "GHz")]

    def calculate(self, inputs):
        lam = C / inputs["frequency"]
        return CalcResult(outputs=[Output("len", "Length", lam * 500, "mm")])
```

Import it in `engine/calculators/__init__.py` — it appears in the React app,
Streamlit, the API and the PDF automatically. Then document it in
[FORMULAS.md](FORMULAS.md) and add a test.

## Roadmap

See **[ROADMAP.md](ROADMAP.md)**. Done: analytics engine, warning engine,
patterns + S11 + optimizer, PDF/DXF/openEMS exports, tolerance sweep, live
deploy with CI. Next: PIFA/IFA + mmWave bands, openEMS round-trip validation,
ML correction layer.

## References

- C. A. Balanis, *Antenna Theory: Analysis and Design* — patch model, ΔL,
  inset feed, horn, arrays (the validation baseline).
- D. M. Pozar, *Microwave Engineering* — W/h ↔ Z₀ synthesis, TE1 cutoff.
- J. D. Kraus, *Antennas* — dipole/monopole, axial-mode helix.
- J. S. McLean, IEEE TAP 1996 — electrically-small radiation-Q limit.
- C. L. Dolph, Proc. IRE 1946 — Chebyshev array synthesis.
- P. P. Viezbicke, NBS TN 688 — Yagi-Uda design tables.
- Material data: Rogers / Taconic / Arlon datasheets (typical values).

## License

[MIT](LICENSE) © 2026 Erdem Aslan
