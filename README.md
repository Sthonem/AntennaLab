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
| **Measurements workspace** | inspect a published Bluetooth filter example or open local Touchstone traces from fixed civilian RF components |

---

## Architecture

`engine/` contains the analytical antenna calculations shared by the browser app
and Streamlit. `api/main.py` assembles the antenna and measurement routers and
serves the built frontend. The React app uses the Signal Lab design tokens across
the antenna calculator and Measurements workspace. Docker serves the API and
the built React app on the same origin.

Each calculator declares its own `input_schema()`, so **forms are generated
from the engine** — adding an antenna automatically updates the React app, the
Streamlit tool, the API and the PDF report.

For a new workspace, add its page under `frontend/src/features/` and register it
in `frontend/src/workspaces.jsx`. If it needs server data, add a dedicated
FastAPI router and include it in `api/main.py` before the frontend mount. Keep
antenna calculations in `engine/` to preserve their existing API and shareable
`#/app?...` URLs.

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
| `GET /api/measurements/example` | published filter magnitudes, frequency in MHz, and source attribution |

Interactive docs at `/docs` (Swagger) when running locally.

The calculator and report exports depend on FastAPI. Serve the frontend and API
from the same origin, as the Docker image does, or build the frontend with
`VITE_API_URL` set to the API address. For a separate frontend, include its
exact origin in the API's comma-separated `ANTENNALAB_CORS_ORIGINS` setting.
GitHub Pages can serve the static frontend, but needs a separately hosted API
for calculators, exports, and the published measurement example.

---

## Quickstart

Local development uses Node.js 24 LTS and Python 3.12, matching CI and Docker.

```bash
# Full app in one container (what production runs)
docker build -t antennalab . && docker run -p 8000:8000 antennalab
# → http://localhost:8000

# API in one terminal
pip install -r requirements.txt
uvicorn api.main:app --reload

# Frontend in another terminal
npm --prefix frontend ci
npm --prefix frontend run dev

# Engine and API tests from the project root
pytest -q
npm --prefix frontend run lint
node --test frontend/src/features/measurements/*.test.js
```

### Local RF measurements

Open **Measurements → Touchstone file** to view magnitude and phase from
Touchstone 1.0 `.s1p` and `.s2p` files. The viewer accepts S-parameters in RI,
MA, and DB formats with one shared reference impedance. Each input is limited to
2 MiB and 10,000 points. The original files stay on the device.

Add a second file with the same port count and reference impedance. Confirm
that the fixture and port mapping match to display recorded samples over the
common sweep. Magnitude differences use exact matching frequencies only. Save
an `.antennalab` project to keep the original source text, view and notes
together. The published example remains available from the same workspace.

### Windows desktop app

Windows 11 x64 is the primary desktop target. Extract the entire
`AntennaLab-Windows-x64.zip` archive to a local drive and open `AntennaLab.exe`.
The package contains the Windows Python runtime, Microsoft WebView2 Fixed
Version, and the UI fonts. Calculations, the Measurements workspace, project
files, and exports work offline. Reference links open in the system browser.
Choose **TR** or **EN** in the header to change the interface language. The app
remembers the selection on the device.

To assemble the Windows package in the repository, install Node.js 24, Python
3.12 or later, uv, and a .NET SDK. macOS uses its bundled `bsdtar` to extract the
WebView2 cabinet. Windows uses `expand.exe`. Build from the project root.

```bash
python3 desktop/build-windows.py
```

Build downloads are cached in `build/windows-downloads/`. The archive is written
to `dist/desktop/AntennaLab-Windows-x64.zip`. The build requires internet access.

### macOS desktop preview

The Apple Silicon build runs the calculator and the Measurements workspace in a
native window. It bundles Python, the measurement example, and the UI fonts.
Calculations and PDF, DXF, and openEMS exports run locally. Reference links open
in the system browser.

To build the app on a Mac with Python 3.12 and Node.js 24 installed, run these
commands from the project root.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-desktop.txt
ANTENNALAB_BUILD_PYTHON=.venv/bin/python sh desktop/build-macos.sh
```

Extract `dist/desktop/AntennaLab-macOS-arm64.zip` and open `AntennaLab.app` in
Finder. The build dependencies require an internet connection. The resulting
app runs without Python or Node.js installed.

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
