# 📡 AntennaLab

**Frequency-based RF antenna design assistant.** Enter a target frequency,
substrate and antenna type, and get the *initial theoretical* design
dimensions from accepted analytical formulas — in milliseconds, no EM solver
required. Built to be **modular**: a new antenna type is one new file.

> ⚠️ Results are **initial design dimensions**. Final antenna performance
> should be verified with electromagnetic simulation (HFSS/CST/openEMS) or
> physical measurement.

---

## Why it's built this way

The calculation **engine is pure Python with zero UI dependencies**. The
Streamlit app and the FastAPI service are thin layers over the *same* engine —
that single source of truth is the core architectural idea.

```
              ┌──────────────────────────────┐
              │   engine/  (pure Python)      │
              │   • AntennaCalculator (ABC)   │
   forms ◄────┤   • REGISTRY (Strategy)       ├────► CalcResult
   from       │   • wavelength / dipole /     │      (outputs +
   schema     │     monopole / patch          │       warnings +
              │   • materials, units, warnings│       geometry)
              └───────────▲──────────▲────────┘
                          │          │
              ┌───────────┴───┐  ┌───┴───────────────┐
              │ app_streamlit │  │ api/  (FastAPI)   │  ──► React (future)
              └───────────────┘  └───────────────────┘
```

Each calculator declares its own `input_schema()`, so **forms are generated
from the engine** — add an antenna and the UI updates itself.

---

## Quickstart

```bash
pip install -r requirements.txt

# 1) Interactive demo
streamlit run app_streamlit.py

# 2) REST API  (docs at http://127.0.0.1:8000/docs)
uvicorn api.main:app --reload

# 3) Validation tests
pytest -q
```

### Use the engine directly

```python
from engine import get
res = get("microstrip_patch").calculate({"frequency": 2.4e9, "er": 4.4, "h": 1.6})
for o in res.outputs:
    print(f"{o.label}: {o.value:.2f} {o.unit}")
```

### Run the full app locally (React UI + API)

```bash
# terminal 1 — backend
uvicorn api.main:app --reload          # http://127.0.0.1:8000

# terminal 2 — frontend dev server
cd frontend && npm install && npm run dev   # http://127.0.0.1:5173
```

## Deploy (single service)

The `Dockerfile` builds the React frontend and serves it from FastAPI, so the
whole app runs as **one web service on one URL** (no CORS, no separate hosts).

**Render (free tier):**
1. Push this repo to GitHub.
2. On [render.com](https://render.com) → **New → Blueprint** → pick the repo.
   Render reads `render.yaml` and builds the `Dockerfile` automatically.
3. Open the URL it gives you — that's the live app.

The frontend talks to the API on the same origin in production. To point it at a
different backend, set the `VITE_API_URL` build-time env var.

> Free instances sleep after ~15 min idle; the first request then takes ~50 s to
> wake. That's expected and fine for demos.

---

## Antenna types (MVP)

| Type | Inputs | Outputs |
| --- | --- | --- |
| Wavelength | f, velocity factor | λ, λ/2, λ/4 |
| Half-wave dipole | f, shortening factor | total length, arm length |
| Quarter-wave monopole | f, shortening factor | length, min. ground radius |
| **Microstrip patch** | f, εr, h, material | W, L, εeff, ΔL, ground plane + warnings |

Planned: Yagi-Uda, helical, horn, array spacing, inset-feed impedance match.

---

## Microstrip patch — the math (transmission-line model)

> 📐 **[FORMULAS.md](FORMULAS.md)** is the full engineering reference — *every*
> equation, constant and limit check in the engine, each linked to its source
> file and literature citation. Audit / extend formulas there.

$$W = \frac{c}{2f_0}\sqrt{\frac{2}{\epsilon_r+1}}
\qquad
\epsilon_{eff} = \frac{\epsilon_r+1}{2}+\frac{\epsilon_r-1}{2}\left[1+\frac{12h}{W}\right]^{-1/2}$$

$$\Delta L = 0.412\,h\,\frac{(\epsilon_{eff}+0.3)(W/h+0.264)}{(\epsilon_{eff}-0.258)(W/h+0.8)}
\qquad
L = \frac{c}{2f_0\sqrt{\epsilon_{eff}}} - 2\Delta L$$

Fringing fields make the patch look electrically longer than it is, so the
physical length subtracts `2·ΔL`. The engine computes everything in SI
internally (exact `c = 299 792 458 m/s`) and returns millimetres.

### Validation

Reproduces the Balanis *Antenna Theory* worked example
(RT/duroid 5880, f = 10 GHz, εr = 2.2, h = 1.588 mm):

| Quantity | Balanis | AntennaLab |
| --- | --- | --- |
| W | 11.86 mm | 11.85 mm |
| εeff | 1.972 | 1.972 |
| ΔL | 0.81 mm | 0.81 mm |
| L | 9.06 mm | 9.05 mm |

(`pytest` asserts these.)

---

## Add a new antenna

```python
# engine/calculators/my_antenna.py
from ..base import AntennaCalculator, CalcResult, Field, Output, register, C

@register
class MyAntenna(AntennaCalculator):
    name = "my_antenna"
    label = "My Antenna"

    def input_schema(self):
        return [Field("frequency", "Frequency", "frequency", 2.4, "GHz")]

    def calculate(self, inputs):
        lam = C / inputs["frequency"]
        return CalcResult(outputs=[Output("len", "Length", lam * 500, "mm")])
```

Import it in `engine/calculators/__init__.py` and it shows up everywhere.

---

## Data layer

- **Substrate library** (`engine/materials.json`): 9 laminates with datasheet
  `εr`, `tanδ`, `recommended_max_freq_ghz` and `standard_thicknesses_mm`
  (FR-4, Rogers RT/duroid 5880 / RO4350B / RO3003, Taconic RF-35 / TLY-5,
  Arlon IsoClad, alumina, air). The warning engine reads the recommended max
  frequency directly from this data.
- **Frequency band presets** (`engine/bands.json`): 12 quick-select bands
  (Wi-Fi 2.4/5/5.8/6E, LoRa 433/868/915, GSM, GPS L1, 5G n78, BLE). Presets
  fill the frequency field; manual entry is always available.
- Exposed over the API as `GET /materials` and `GET /bands`.

## Roadmap

- [x] Substrate library (datasheet εr / tanδ / max freq / standard thicknesses)
- [x] Frequency band presets (Wi-Fi, LoRa, GPS, cellular ...)
- [x] Severity-tagged warning engine (TE1 surface-wave cutoff, thickness rule,
      substrate frequency limit, high εr, Chu–McLean electrically-small check)
- [x] Inset-feed match: edge resistance, inset depth y₀, 50 Ω feed-line width
- [x] PDF report export (parameters, results, drawing, formulas, disclaimer)
- [x] More antennas: Yagi-Uda, helical, pyramidal horn, linear array
- [x] React + Tailwind frontend on the FastAPI API
- [x] Radiation-pattern polar plots + Dolph-Chebyshev array synthesis (scipy)
- [x] scipy impedance-match optimizer + S11 return-loss & bandwidth
- [ ] Export geometry to openEMS / scikit-rf for a real EM sweep
- [ ] ML correction layer: learn the analytical-vs-simulated frequency offset

## References & data sources

**Formula ground truth**
- C. A. Balanis, *Antenna Theory: Analysis and Design* — Ch. 14 (Microstrip
  Antennas): the transmission-line model, fringing extension ΔL and inset-feed
  equations used here. The patch test reproduces a worked example from this text.
- R. Garg, P. Bhartia et al., *Microstrip Antenna Design Handbook* — reference
  for additional geometries (circular, triangular) and arrays (future modules).
- D. M. Pozar, *Microwave Engineering* — microstrip W/h ↔ Z₀ synthesis (the
  feed-line width) and the TE1 surface-wave cutoff used by the warning engine.
- J. S. McLean, "A re-examination of the fundamental limits on the radiation Q
  of electrically small antennas," IEEE TAP, 1996 — the Chu–McLean check.
- [antenna-theory.com](https://www.antenna-theory.com) — clean, code-friendly
  algorithm write-ups used while prototyping.

**Material data** — manufacturer datasheets (Rogers, Taconic, Arlon) and
standard references. Values are typical; verify against the exact laminate
datasheet for production work.

**Validation / future EM libraries**
- [`scikit-rf`](https://github.com/scikit-rf/scikit-rf) — transmission-line and
  impedance cross-checks in tests (planned).
- [`Dollarhyde/AntennaCalculator`](https://github.com/Dollarhyde/AntennaCalculator)
  — reference implementation; feed-point matching and Gerber/DXF export ideas.
- [`LyceanEM`](https://pypi.org/project/LyceanEM/) — radiation-pattern modelling
  for the future pattern-visualisation feature.
