<div align="center">

# 📡 AntennaLab

**RF antenna calculator and Touchstone measurement viewer**

Use AntennaLab in the browser or offline on Windows and macOS. The interface is
available in English and Turkish.

[![CI](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml/badge.svg)](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

[**Calculator demo**](https://antennalab.onrender.com/#/app) ·
[**Measurements demo**](https://antennalab.onrender.com/#/measurements) ·
[**Desktop releases**](https://github.com/Sthonem/AntennaLab/releases)

</div>

## Download the desktop preview

| Platform | Download | Open after extraction |
| --- | --- | --- |
| Windows 11 · x64 | [Windows ZIP](https://github.com/Sthonem/AntennaLab/releases/download/desktop-preview-2026-12-09/AntennaLab-Windows-x64.zip) | `AntennaLab.exe` |
| macOS 14+ · Apple Silicon | [macOS ZIP](https://github.com/Sthonem/AntennaLab/releases/download/desktop-preview-2026-12-09/AntennaLab-macOS-arm64.zip) | `AntennaLab.app` |

Both packages include the runtimes needed for offline use. The release page
includes SHA-256 checksums and platform verification details. [Release notes](https://github.com/Sthonem/AntennaLab/releases/tag/desktop-preview-2026-12-09)

The macOS package is an ad-hoc-signed, unnotarized preview. The Windows archive
has been verified. A native WebView2 window test remains open.

## What you can do

- **Calculate an initial antenna design.** Choose a frequency, an antenna type,
  and the relevant parameters in one panel. Review key dimensions, expandable
  graphs, and warnings. Export PDF, DXF, or openEMS files.
- **Inspect recorded RF measurements.** Open local Touchstone `.s1p` and `.s2p`
  files, compare compatible traces, and save the files, view and notes together
  in an `.antennalab` project.

![AntennaLab calculator with a single parameter panel, summary cards, geometry and modeled S11](docs/img/calculator-workspace.png)

> ⚠️ Results are **initial design dimensions**. Verify final performance with
> electromagnetic simulation (HFSS / CST / openEMS) or measurement.

---

## Capabilities

| Capability | Detail |
| --- | --- |
| **8 antenna types** | wavelength, half-wave dipole, λ/4 monopole, **microstrip patch** (flagship), Yagi-Uda, axial-mode helical, pyramidal horn, linear array |
| **Feed design** | edge resistance, inset-feed depth y₀ for a target Z₀, 50 Ω microstrip line width (Wheeler/Hammerstad), scipy-optimised match |
| **Real materials** | 9 laminates with datasheet εr / tanδ / max-frequency / standard thicknesses (FR-4, Rogers, Taconic, Arlon, alumina) |
| **Warning engine** | severity-tagged checks: TE1 surface-wave cutoff, substrate thickness rule, datasheet frequency limit, high-εr bandwidth, Chu–McLean electrically-small limit |
| **Analysis** | radiation patterns (incl. Dolph-Chebyshev array synthesis), \|S11\| sweep with separate analytical and modeled −10 dB bandwidth values, **radiation efficiency** (Q-decomposition), **εr/h tolerance sweep** |
| **Exports** | one-page **PDF** report · **DXF** (KiCad/CAD) · runnable **openEMS** FDTD script |
| **12 band presets** | Wi-Fi 2.4/5/5.8/6E, LoRa 433/868/915, GSM, GPS L1, 5G n78, BLE, NFC |
| **Measurements workspace** | published Bluetooth filter example, local Touchstone import, trace comparison and portable project files |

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
# Serve the frontend and API from one container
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

![Measurements workspace showing published Bluetooth filter transmission and reflection traces](docs/img/measurements-workspace.png)

### Windows desktop app

Windows 11 x64 is the primary desktop target. Extract the entire
`AntennaLab-Windows-x64.zip` archive to a local drive and open `AntennaLab.exe`.
The package contains the Windows Python runtime, Microsoft WebView2 Fixed
Version, and the UI fonts. Calculations, the Measurements workspace, project
files, and exports work offline. Reference links open in the system browser.
If the bundled WebView2 window cannot start, the launcher opens the local app
in your default browser. Keep the AntennaLab status window open while working.
Choose **TR** or **EN** in the header to change the interface language. The app
remembers the selection on the device.

To assemble the Windows package in the repository, install Node.js 24, Python
3.12 or later, uv, and the .NET 10 SDK. macOS uses its bundled `bsdtar` to extract the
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

To deploy the web app on Render, choose **New → Blueprint**. Render reads
`render.yaml` and builds the `Dockerfile`. An idle instance may take a moment to start.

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

**FR-4 example at 2.4 GHz.** The analytical bandwidth estimate is about
26.29 MHz. The modeled −10 dB bandwidth is about 17.53 MHz. The tolerance sweep
shows how changes in εr and substrate height shift the modeled resonant frequency.

| Radiation patterns | Tolerance sensitivity |
| --- | --- |
| ![Analytical radiation pattern examples](docs/img/patterns.png) | ![Modeled resonant frequency versus substrate tolerance](docs/img/sensitivity.png) |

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

See [ROADMAP.md](ROADMAP.md) for the development plan and
[GitHub Releases](https://github.com/Sthonem/AntennaLab/releases) for published changes.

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
