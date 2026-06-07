"""FastAPI layer — the *same* engine, exposed over HTTP.

This file is deliberately tiny: it proves the architecture. The engine has zero
web dependencies, so Streamlit and this API share one source of truth. A React
frontend would consume exactly these two endpoints.

Run:  uvicorn api.main:app --reload
Docs: http://127.0.0.1:8000/docs
"""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from engine import all_antennas, get, SUBSTRATES, BANDS
from report import build_pdf, params_from
from export import export_dxf, export_openems

app = FastAPI(title="AntennaLab API", version="0.1.0")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)


@app.get("/antennas")
def list_antennas():
    """List antennas and their input schema (a React form can be built from this)."""
    return [
        {
            "name": a.name,
            "label": a.label,
            "description": a.description,
            "schema": [asdict(f) for f in a.input_schema()],
        }
        for a in all_antennas()
    ]


@app.get("/materials")
def list_materials():
    """Substrate library (εr, tanδ, recommended max frequency, standard heights)."""
    return [asdict(s) for s in SUBSTRATES]


@app.get("/bands")
def list_bands():
    """Frequency band presets (Wi-Fi, LoRa, GPS, cellular ...)."""
    return [asdict(b) for b in BANDS]


@app.post("/calculate/{name}")
def calculate(name: str, inputs: dict):
    """Run one antenna's analytical model. Frequency must be in Hz."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    res = calc.calculate(inputs)
    return {
        "results": [asdict(o) for o in res.outputs],
        "warnings": [asdict(n) for n in res.warnings],
        "geometry": res.geometry,
        "disclaimer": ("Initial theoretical dimensions. Verify final performance "
                       "with EM simulation or measurement."),
    }


@app.post("/report/{name}")
def report(name: str, inputs: dict):
    """Generate a one-page PDF design report for the given antenna + inputs."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    res = calc.calculate(inputs)
    pdf = build_pdf(calc.label, params_from(calc, inputs), res, calc.formulas)
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}_report.pdf"'},
    )


@app.post("/pattern/{name}")
def pattern(name: str, inputs: dict):
    """2D radiation-pattern data (angles + dB levels) for a polar plot."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    p = calc.pattern(inputs)
    if p is None:
        raise HTTPException(status_code=404, detail="No radiation pattern for this antenna")
    return p


@app.post("/response/{name}")
def response(name: str, inputs: dict):
    """Frequency response (|S11| sweep, bandwidth, matched feed) for a polar/line plot."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    r = calc.response(inputs)
    if r is None:
        raise HTTPException(status_code=404, detail="No frequency response for this antenna")
    return r


@app.post("/sensitivity/{name}")
def sensitivity(name: str, inputs: dict):
    """Tolerance / sensitivity sweep (e.g. εr, h -> resonant frequency)."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    s = calc.sensitivity(inputs)
    if s is None:
        raise HTTPException(status_code=404, detail="No sensitivity model for this antenna")
    return s


@app.post("/export/{name}/dxf")
def export_dxf_route(name: str, inputs: dict):
    """DXF drawing of the antenna geometry (import into KiCad / CAD)."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    geo = calc.calculate(inputs).geometry
    if not geo or "W" not in geo:
        raise HTTPException(status_code=404, detail="No 2D geometry to export for this antenna")
    return Response(
        content=export_dxf(geo), media_type="application/dxf",
        headers={"Content-Disposition": f'attachment; filename="{name}.dxf"'})


@app.post("/export/{name}/openems")
def export_openems_route(name: str, inputs: dict):
    """A runnable openEMS (Python) FDTD script for the design."""
    try:
        calc = get(name)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown antenna type: {name}")
    geo = calc.calculate(inputs).geometry
    if not geo or "W" not in geo:
        raise HTTPException(status_code=404, detail="openEMS export currently supports the patch")
    return Response(
        content=export_openems(inputs, geo), media_type="text/x-python",
        headers={"Content-Disposition": f'attachment; filename="{name}_openems.py"'})


# --- Serve the built React frontend (single-service deploy) ------------------
# Mounted last so the API routes above take precedence. In local dev the
# frontend runs on the Vite dev server, so this directory may not exist.
_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(_DIST), html=True), name="frontend")
