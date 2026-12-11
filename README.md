<div align="center">

# 📡 AntennaLab

**RF antenna calculator, Touchstone measurement viewer, and offline simulation workbench**

Use AntennaLab in the browser or offline on Windows and macOS. The interface is
available in English and Turkish.

[![CI](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml/badge.svg)](https://github.com/Sthonem/AntennaLab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

[**Calculator demo**](https://antennalab.onrender.com/#/app) ·
[**Measurements demo**](https://antennalab.onrender.com/#/measurements) ·
[**Desktop releases**](https://github.com/Sthonem/AntennaLab/releases)

</div>

New to the project? Start with the [AI README and architecture guide in Turkish](AI_README.md).

## Download the desktop preview

| Platform | Download | Open after extraction |
| --- | --- | --- |
| macOS 14+ · Apple Silicon | [v0.16.0 macOS ZIP](https://github.com/Sthonem/AntennaLab/releases/download/v0.16.0/AntennaLab-macOS-arm64-v0.16.0.zip) | `AntennaLab.app` |
| Windows 11 · x64 | [Earlier Windows preview](https://github.com/Sthonem/AntennaLab/releases/tag/desktop-preview-2026-12-09) | `AntennaLab.exe` |

The macOS v0.16.0 preview includes the Rust solver and runs offline. Its release
page includes the SHA-256 checksum and verification details. [v0.16.0 release notes](https://github.com/Sthonem/AntennaLab/releases/tag/v0.16.0)

The macOS preview is ad-hoc signed and unnotarized. Windows v0.16.0 packaging
and native WebView2 startup still need validation on a Windows machine.

## What you can do

- **Calculate an initial antenna design.** Choose a frequency, an antenna type,
  and the relevant parameters in one panel. Review key dimensions, expandable
  graphs, and warnings. Export PDF, DXF, or openEMS files.
- **Inspect recorded RF measurements.** Open local Touchstone `.s1p` and `.s2p`
  files, compare compatible traces, and save the files, view and notes together
  in an `.antennalab` project.
- **Run local RF simulations.** The macOS app bundles a Rust solver for passive
  laboratory fixtures, including waveguides, coaxial lines, and closed cavities.
  The included L-shaped cavity shows electric-field magnitude in three movable
  slice planes and compares its resonance with an independent numerical reference.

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

The desktop simulation process is a Rust executable in `solver/`. Python owns
the local job lifecycle and compares the returned samples with the analytical
reference. The simulation screen is written in React and TypeScript. The macOS
v0.16.0 package includes the native solver binary.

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

Local development uses Node.js 24 LTS and Python 3.12, matching Docker.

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
node --test frontend/src/features/measurements/*.test.js frontend/src/features/simulations/*.test.js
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

### Local FDTD simulation

Open **Simulations → Run simulation** in the macOS desktop app. The
one-dimensional TEM model uses a fixed Gaussian pulse in vacuum and a single
probe. The screen shows Eᵧ in V/m, the analytical pulse at the same location,
and the maximum discrepancy. The most recent result stays available until the
desktop session closes. **Download CSV** saves every simulated and analytical
sample, its absolute error, and the model and solver identifiers locally.
The [Yee method](https://doi.org/10.1109/TAP.1966.1138693)
provides the numerical basis. The benchmarks below compare the local solver
with analytical results and an independent openEMS run.

To build the solver in a source checkout with Rust 1.85 or later:

```bash
cargo test --manifest-path solver/Cargo.toml --offline --locked
cargo build --manifest-path solver/Cargo.toml --release --offline --locked
```

The packaged app runs this model offline without a separate solver installation.

#### Comparing the TEM reference with openEMS

The reference in `solver/benchmarks/tem/` drives a fixed vacuum TEM guide with
the same Gaussian electric field in both solvers. It records the field at two
probes one metre apart, at longitudinal cell sizes of 5 mm and 2.5 mm. The
comparison checks arrival times and the direct pulse waveform against the
analytical solution, then checks how both engines improve with refinement.

From the project root, with an independent openEMS v0.37.0 Python environment:

```bash
out=$(mktemp -d)
for level in 5mm 2.5mm; do
  dz=0.005
  [ "$level" = 2.5mm ] && dz=0.0025
  mkdir -p "$out/$level"
  cargo run --manifest-path solver/Cargo.toml --release --example tem_reference -- "$level" > "$out/$level/antennalab.csv"
  python solver/benchmarks/tem/openems_fixture.py --dz "$dz" --output "$out/$level/openems"
done
python solver/benchmarks/tem/compare_tem.py "$out"
```

The resulting `comparison.json` includes the configured tolerances, the
source-plane timing check, and both sets of errors for this vacuum TEM case.

#### Closed 3D cavity benchmark

Open **Simulations → Closed cavity** and run the fixed 120 × 80 × 160 mm
vacuum cavity with perfectly conducting walls. The Rust solver advances all
six field components on Cartesian Yee grids with 8 mm and 4 mm cell spacing.
The initial field is the known TE₁₀₁ standing-wave mode. The probe measures
its frequency from the evolved field. Each field snapshot has 3,696 sample
nodes at 2.56 ns, with the same display coordinates on both meshes. The app
shows one movable XY, XZ, or YZ slice in the rotatable box. The included
openEMS run independently checks the resonance frequency for the fixed box.
The two engines use different time steps, so their discretization errors
differ. [Rectangular cavity modes and resonances](https://ocw.mit.edu/courses/6-013-electromagnetics-and-applications-spring-2009/MIT6_013S09_chap09.pdf#page=34)

#### Draw and solve a closed cavity

Open **Simulations → 3D Workbench**. Click or drag on the XZ footprint grid
to set the width and depth. Arrow keys adjust the footprint while the grid
has focus. Set the Y height in the dimension panel and inspect the volume
preview. Each dimension ranges from 64 mm to 192 mm in 16 mm steps.

The workbench uses a sealed rectangular vacuum cavity with perfectly
conducting walls and the TE₁₀₁ mode. **Solve model** runs both the 8 mm and
4 mm Rust grids and compares the computed resonance with the analytical
frequency for that design. Use the three slice planes and depth slider to
inspect the calculated field. Each mesh captures a volume at four analytical
periods. The fixed closed-cavity benchmark has its own openEMS reference.
Save and reopen the dimensioned design as a local JSON file.

Use **Shape** in the same workbench to draw a sealed cylinder or annular
cylinder. Click or drag on the circular grid to set the outer radius. In
the annular design, select **Inner radius** to edit the central conductor.
The outer radius is 48–96 mm. The annular inner radius is 16–64 mm, with at
least 32 mm of radial clearance. Radii use 8 mm steps. The height uses the
same limits as the box. Round and rectangular designs each use their own
model identifiers in the same JSON workflow.

For the round designs, Rust solves the first radial TM mode with cylindrical
symmetry. The selected field is independent of height and azimuth. The app
maps the computed radial samples to a volume with curved walls and offers
XY, XZ, and YZ cuts. The resonance check uses the cylinder Bessel zero or the
annular radial boundary condition. [Cylindrical cavity modes](https://cas.web.cern.ch/sites/default/files/lectures/ebeltoft-2010/wolski-2.pdf#page=67)
· [Bessel cross-product zeros](https://dlmf.nist.gov/10.21#x)

Choose **Free sketch** in **3D Workbench** to place corners on the 8 mm XZ
grid. Click the first corner or select **Close footprint** to close the
outline. Set the height to view the extruded volume, footprint area, and
volume. The local sketch JSON stores the points and height. If the sketch
exactly matches a supported axis-aligned rectangle, **Open as box model**
transfers its three dimensions to the existing closed cavity model. Free
sketch geometry is used for the drawing and preview. **Load L-shaped example**
opens a fixed L-shaped vacuum cavity with perfectly conducting walls. This
exact outline at 112 mm height enables **Solve L-shaped model**. Rust solves
the transverse mode numerically on 8 mm and 4 mm grids and composes it with a
standing wave along Y. The 3D view shows the normalized electric-field
magnitude of that mode. The table compares both resonant frequencies with a
separate 0.5 mm numerical reference.

#### Comparing a two-port coaxial through-line

In the desktop app, open **Simulations → 50 Ω coaxial line**. Select the
2 mm or 4 mm longitudinal mesh and run the built-in solver. Compare the result
with the analytical reference, then download the four S-parameters as a 50 Ω
Touchstone file. A saved project records the selected mesh so it can be reopened
and run again. Projects preserve the calculated results, both convergence runs,
the original Touchstone reference and the captured fields when present.
Project versions 1–3 remain readable. **Show 3D geometry** opens
a rotatable cutaway of the 240 mm between the ports. The solver domain remains
1.6 m. Expand **Group delay** to inspect the S21 and S12 delay in picoseconds.
All of these operations run locally.

**Run Rust field solver** steps the radial and axial electric-field components
and the azimuthal magnetic-field component on an axisymmetric Yee grid in
the same fixed air-filled coax. It returns all four S-parameters and 41 frames
of electric-field magnitude for the first port excitation. The packaged Rust
solver runs offline. When both captures are present, switch sources in the
geometry panel to compare the shared color scale, largest sample difference
and normalized RMS error on matched positions and times. Project version 4
stores the Rust field and can also store the openEMS capture.

Select **Run mesh convergence** to compare fresh 4 mm and 2 mm runs of the 1D TEM solver. The
report gives the largest complex difference `|S_2mm − S_4mm|` for each of the
four S-parameters, the frequency where it occurs, and the overall maximum over
91 frequencies. This fixed coax example uses an absolute, unitless limit of
`0.0025` for the mesh change. The CSV records the difference at each frequency
and includes the solver version. This two-resolution check characterizes the
change between the chosen meshes. [Maximum Delta S in HFSS](https://ansyshelp.ansys.com/public/views/secured/electronics/v261/en/Subsystems/HFSS/Content/HFSS/AdaptiveMeshingMethodsInHFSS.htm)

This fixed benchmark uses an ideal, lossless 50 Ω air coax with reference
planes 240 mm apart. The 1D AntennaLab solver steps TEM voltage and current.
The axisymmetric AntennaLab solver integrates its radial electric field at
the same probe positions. openEMS solves a cylindrical quadrant bounded by perfect conductors
in radius and magnetic symmetry planes in azimuth. Each solver drives both
ports in separate runs and records voltage on either side of both planes.
The comparison recovers the four complex S-parameters over 300 MHz–1.2 GHz
and checks the phase, magnitude, reflection, reciprocity and power balance
against the matched TEM line. The 5 ns capture ends before the first far-end
reflection reaches a probe.

The validation follows the two-drive and mesh-refinement workflow illustrated
by Fairbeam. The benchmark uses radial voltage probes and analytical 50 Ω
normalization. Its Touchstone files contain ideal or simulated data for this
fixture. They have no physical VNA measurements.
[Fairbeam reference](https://fairbeam.org/docs/validation.html#7-microstrip-line-two-port-reference) ·
[openEMS cylindrical coordinates](https://docs.openems.de/en/stable/concepts/modeling.html#coordinate-systems)

With Rust and openEMS v0.37.0 with NumPy installed, run from the project root:

```bash
out=$(mktemp -d)
for mesh in 4mm 2mm; do
  mkdir -p "$out/$mesh"
  for drive in 1 2; do
    cargo run --manifest-path solver/Cargo.toml --release --example coax_reference -- "$mesh" "$drive" > "$out/$mesh/antennalab-$drive.csv"
    python solver/benchmarks/coax/openems_fixture.py --mesh "$mesh" --drive "$drive" --output "$out/$mesh/openems-$drive"
  done
done
python solver/benchmarks/coax/compare_coax.py "$out"
```

The result directory holds `comparison.json`, the raw voltage traces and
50 Ω `.s2p` files for both solvers on each mesh and the analytical solution.

#### Checking a 75 Ω coaxial termination

In **Simulations → 75 Ω Coaxial Load**, select **Run reflection study**.
The built-in Rust TEM solver runs both longitudinal meshes for an ideal 50 Ω
air line. The probe sits 680 mm before the termination. A matched 50 Ω run
records the incident voltage. Subtracting it from the 75 Ω run isolates the
reflected voltage at the same probe. The desktop app overlays a bundled
openEMS capture and can refresh it with **Run openEMS locally** using the
prepared Docker image. Each solver's incident peak supplies the scale for
both of its plotted pulses. The table compares each solver and mesh with
the analytical voltage reflection coefficient of +0.2 and a round-trip
delay of about 4.5365 ns. The displayed time grid is 25 ps. Peak metrics use
the solvers' finer time steps.

The openEMS calculation uses a radial lumped resistor across the closed
cylindrical coax. It applies a fixed geometry correction to the angular
node count in the quadrant. A small late wave in the matched control remains
visible. The reflection trace subtracts the control on the same mesh, before
any display scaling. The comparison measures peak ratios and round-trip times.
[CSXCAD lumped-element documentation](https://docs.openems.de/en/latest/octave/autogenerated/CSXCAD/AddLumpedElement.html)

To recheck the bundled capture against the release Rust executable, run from
the project root with NumPy installed.

```bash
python solver/benchmarks/coax/compare_load.py \
  --solver solver/target/release/antennalab-fdtd \
  --openems frontend/src/features/simulations/references/openems-coax-load.json \
  --report /tmp/antennalab-load-comparison.json
```

#### Comparing results from other RF tools

After running the coaxial simulation, select **Show bundled openEMS reference**
to overlay the validated openEMS v0.37.0 data for the selected mesh. Both
bundled files come from the two-port through-line benchmark. To refresh them, rerun the
benchmark and copy each `openems.s2p` to
`frontend/src/features/simulations/references/openems-coax-<mesh>.s2p`.

On macOS, **Run openEMS locally** also runs both port excitations for the fixed
coax model on the selected mesh. It uses Docker Desktop and a prebuilt local
openEMS image. Prepare the image once from the source checkout:

```bash
docker build -t antennalab-openems-reference:0.37.0 solver/benchmarks/coax
```

Image preparation fetches the pinned upstream source and build dependencies.
The application uses the prepared image with networking disabled and can show
the bundled reference on machines where the live runner is unavailable.

The live run captures the electric-field magnitude in V/m for the Port 1
excitation on one longitudinal plane at 45° between the two reference planes.
The geometry panel uses the same color scale at every sampled time. The values
come from the openEMS field dump. Save the project to keep the sampled field
alongside the Touchstone result and inspect it again offline.
[openEMS field dump format](https://docs.openems.de/en/stable/concepts/dump.html)

For an external run, choose its source and open its `.s2p` file. Use the same
ideal air-filled coax, 50 Ω normalization, port order and 240 mm spacing
between reference planes. The exported file needs two ports, a single 50 Ω
reference, Touchstone 1.x syntax in RI, MA or DB format and frequencies on the
same grid as the AntennaLab model. Comparison uses exact common frequencies,
retains the imported data locally and reports magnitude and transmission phase
differences. The source label records the user's selection.

- **CST Studio Suite** exports S-parameter results through the Touchstone
  post-processing workflow. [CST Studio Suite feature guide](https://ducc.du.ac.in/wp3/wp-content/uploads/2024/06/CST-Studio-Suite_details.pdf#page=27)
- **Ansys HFSS** exports the S matrix from Network Data Explorer. Choose
  Touchstone 1.0 and verify the reference impedance and port order before
  export. [HFSS export documentation](https://ansyshelp.ansys.com/public/Views/Secured/Electronics/v251/en/Subsystems/HFSS/Content/ndExplorer/ExportSYZData.htm)
- **Keysight ADS** writes Touchstone from an S-parameter dataset using Data
  File Tool. [ADS export documentation](https://edadownload.software.keysight.com/eedl/ads/2011_01/pdf/cktsim.pdf#page=107)
- **MATLAB RF Toolbox** writes an S-parameter network to `.s2p` with `rfwrite`.
  [MathWorks documentation](https://www.mathworks.com/help/rf/ref/rfwrite.html)

### Wired 50 Ω attenuator lab

In the desktop app, open **Simulations → Resistive T-pad**. Enter the three
resistance values to calculate the four S-parameters of an ideal two-port.
The starting values approximate a matched 6 dB pad. The [T-pad reference
derivation](https://espace2.etsmtl.ca/id/eprint/13096/1/ETS-RT-2016-003.pdf#page=81)
gives the nominal resistor values for a known attenuation. The desktop smoke
test checks the model with those unrounded values.

**Save project** records the model and resistance values in a versioned JSON
file. **Open project** restores the inputs so you can run the calculation again.
Keep measurement files with the project when saving work for later.
**Resistor tolerance study** evaluates the lower and upper tolerance corners
of the three ideal resistors at a shared tolerance from 0% to 5%.

After calculating, open **Compare with a measurement** and choose a two-port
Touchstone 1.0 `.s2p` file with 50 Ω reference impedance. The chart overlays
the ideal S21 magnitude at the recorded frequencies and reports `measured −
model` in dB. The [LibreVNA VAT-6+ measurement](https://github.com/jankae/LibreVNA/blob/c813f1c193f40e271c90a1124acc6b20f6c529ef/Documentation/Measurements/Mini-circuits_VAT-6%2B.s2p)
can be downloaded beforehand and opened offline. LibreVNA documents the
measurement setup in its [example notes](https://github.com/jankae/LibreVNA/blob/c813f1c193f40e271c90a1124acc6b20f6c529ef/Documentation/Measurements/Measurements.md#mini-circuits_vat-6).
The ideal resistance model has no connector, package, or calibration effects.

### Wired RF chain and batch sweeps

Open **Simulations → Wired RF chain**. The fixed 50 Ω network connects the
axisymmetric coaxial simulation at its two reference planes to an ideal
resistive T-pad. The Rust solver cascades their complex two-port S-parameters.
The schematic shows the fixed topology. Edit the three resistances and their
shared tolerance from 0% to 5% to compare transmission magnitude and phase or
input reflection. The tolerance envelope uses the eight independent resistor
corners. Download CSV to export the four complex S-parameters and envelope
at all 91 frequencies from 300 MHz to 1.2 GHz.

To run multiple named cases with the same Rust model, prepare a CSV with
the following columns. The example assumes the release solver is built.

```csv
case_id,left_ohm,shunt_ohm,right_ohm,tolerance_pct
nominal,16.61,66.93,16.61,0
tolerance_5pct,16.61,66.93,16.61,5
```

```bash
python solver/benchmarks/run_wired_batch.py --input cases.csv --output wired-results.csv
```

Use `--solver` to specify another local copy of the AntennaLab Rust binary.
The output records the case identifier, inputs, solver version, and full
frequency sweep. It can be read with MATLAB's `readtable` or a CSV library.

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
3.12 or later, uv, the .NET 10 SDK, and the Rust Windows x64 toolchain. A build
from another operating system accepts the prebuilt Windows x64 FDTD worker
through `--solver-binary`. Build from the project root.

```bash
python3 desktop/build-windows.py
```

Build downloads are cached in `build/windows-downloads/`. The archive is written
to `dist/desktop/AntennaLab-Windows-x64.zip`. The build requires internet access.

### macOS desktop preview

The Apple Silicon build runs the Calculator, Measurements, and Simulations
workspaces in a native window. It bundles Python, the Rust solver, the
measurement example, and the UI fonts. Calculations and PDF, DXF, and openEMS
exports run locally. Reference links open in the system browser.

To build the app on a Mac with Python 3.12, Node.js 24, and Rust installed,
run these commands from the project root.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-desktop.txt
ANTENNALAB_BUILD_PYTHON=.venv/bin/python sh desktop/build-macos.sh
```

Extract `dist/desktop/AntennaLab-macOS-arm64.zip` and open `AntennaLab.app` in
Finder. The build dependencies require an internet connection. The resulting
app runs without Python or Node.js installed.

To verify an extracted macOS package through its local API, run the smoke test
with the app's executable path. It checks the calculator, measurement example,
FDTD sample count and accuracy, and the nominal 6 dB attenuator. The report is
optional.

```bash
python3 desktop/smoke.py --report macos-check.json ./AntennaLab.app/Contents/MacOS/AntennaLab
```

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
