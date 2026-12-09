"""HTTP endpoints for the analytical antenna calculators and exports."""

from dataclasses import asdict
from math import isfinite
from numbers import Real

from fastapi import APIRouter, HTTPException, Response

from engine import BANDS, SUBSTRATES, AntennaCalculator, CalcResult, Field, all_antennas, get
from export import export_dxf, export_openems
from report import build_pdf, params_from

from .antenna_locale import (
    DisplayLanguage, calculator_metadata, display_text, output_label, pattern_labels, warning_text,
)

router = APIRouter(tags=["Antennas"])

_WHOLE_NUMBER_FIELDS = {"n_elements", "n_directors"}
_PATCH_OPTIONAL_FIELDS = (
    Field("tan_d", "Loss tangent", min=0),
    Field("max_freq_ghz", "Recommended maximum frequency", min=0, unit="GHz"),
)
_EXCLUSIVE_ZERO_FIELDS = {"frequency", "max_freq_ghz"}


def _number_error(field: Field, value: object, language: str) -> tuple[str, str] | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "float_type", display_text("Enter a number.", language)
    try:
        number = float(value)
    except OverflowError:
        return "finite_number", display_text("Enter a finite number.", language)
    if not isfinite(number):
        return "finite_number", display_text("Enter a finite number.", language)
    if field.key in _EXCLUSIVE_ZERO_FIELDS and number <= 0:
        unit = "Hz" if field.type == "frequency" else field.unit
        return "greater_than", display_text("Enter a number greater than 0 {unit}.", language, unit=unit)
    if field.min is not None and number < field.min:
        return "greater_than_equal", display_text(
            "Enter a number greater than or equal to {limit:g}.", language, limit=field.min,
        )
    if field.max is not None and number > field.max:
        return "less_than_equal", display_text(
            "Enter a number less than or equal to {limit:g}.", language, limit=field.max,
        )
    if field.key in _WHOLE_NUMBER_FIELDS and not number.is_integer():
        return "int_from_float", display_text("Enter a whole number.", language)
    return None


def _validate_inputs(calc: AntennaCalculator, inputs: dict, language: str) -> None:
    fields = calc.input_schema()
    required = {field.key for field in fields if field.type == "frequency"}
    if calc.name == "microstrip_patch":
        fields = [*fields, *_PATCH_OPTIONAL_FIELDS]
        required.update({"er", "h"})

    errors = []
    for field in fields:
        if field.type == "material":
            continue
        if field.key not in inputs:
            error = ("missing", display_text("Field required.", language)) if field.key in required else None
        elif inputs[field.key] is None and field in _PATCH_OPTIONAL_FIELDS:
            continue
        else:
            error = _number_error(field, inputs[field.key], language)
        if error is not None:
            error_type, message = error
            errors.append({"type": error_type, "loc": ["body", field.key], "msg": message})
    if errors:
        raise HTTPException(status_code=422, detail=errors)


def _calculator(name: str, inputs: dict, language: str) -> AntennaCalculator:
    try:
        calc = get(name)
    except KeyError as exc:
        message = display_text("Unknown antenna type: {name}", language, name=name)
        raise HTTPException(status_code=404, detail=message) from exc
    _validate_inputs(calc, inputs, language)
    return calc


def _finite_model_output(value: object) -> bool:
    if isinstance(value, CalcResult):
        return all(isfinite(output.value) for output in value.outputs) and _finite_model_output(value.geometry)
    if isinstance(value, dict):
        return all(_finite_model_output(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return all(_finite_model_output(item) for item in value)
    return not isinstance(value, Real) or isfinite(value)


def _run_model(operation, inputs: dict, language: str):
    try:
        result = operation(inputs)
        if _finite_model_output(result):
            return result
    except (ArithmeticError, ValueError):
        # The model's closed-form equations can reject a combination of individually valid inputs.
        pass
    raise HTTPException(status_code=422, detail=[{
        "type": "model_range",
        "loc": ["body"],
        "msg": display_text("The values are outside this model's numerical range.", language),
    }])


@router.get("/antennas")
def list_antennas(language: DisplayLanguage, response: Response):
    """List antennas and their input schema (a React form can be built from this)."""
    response.headers["Vary"] = "Accept-Language"
    return [calculator_metadata(calc, language) for calc in all_antennas()]


@router.get("/materials")
def list_materials():
    """Substrate library (εr, tanδ, recommended max frequency, standard heights)."""
    return [asdict(s) for s in SUBSTRATES]


@router.get("/bands")
def list_bands():
    """Frequency band presets (Wi-Fi, LoRa, GPS, cellular ...)."""
    return [asdict(b) for b in BANDS]


@router.post("/calculate/{name}")
def calculate(name: str, inputs: dict, language: DisplayLanguage):
    """Run one antenna's analytical model. Frequency must be in Hz."""
    calc = _calculator(name, inputs, language)
    res = _run_model(calc.calculate, inputs, language)
    return {
        "results": [{**asdict(o), "label": output_label(calc.name, o, language)} for o in res.outputs],
        "warnings": [{**asdict(n), "message": warning_text(n.message, language)} for n in res.warnings],
        "geometry": res.geometry,
        "disclaimer": display_text(
            "Initial theoretical dimensions. Verify final performance with EM simulation or measurement.", language,
        ),
    }


@router.post("/report/{name}")
def report(name: str, inputs: dict, language: DisplayLanguage):
    """Generate a one-page PDF design report for the given antenna + inputs."""
    calc = _calculator(name, inputs, language)
    res = _run_model(calc.calculate, inputs, language)
    pdf = build_pdf(calc.label, params_from(calc, inputs), res, calc.formulas)
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}_report.pdf"'},
    )


@router.post("/pattern/{name}")
def pattern(name: str, inputs: dict, language: DisplayLanguage):
    """2D radiation-pattern data (angles + dB levels) for a polar plot."""
    calc = _calculator(name, inputs, language)
    p = _run_model(calc.pattern, inputs, language)
    if p is None:
        raise HTTPException(status_code=404, detail=display_text("No radiation pattern for this antenna", language))
    return pattern_labels(calc.name, p, language)


@router.post("/response/{name}")
def response(name: str, inputs: dict, language: DisplayLanguage):
    """Frequency response (|S11| sweep, bandwidth, matched feed) for a polar/line plot."""
    calc = _calculator(name, inputs, language)
    r = _run_model(calc.response, inputs, language)
    if r is None:
        raise HTTPException(status_code=404, detail=display_text("No frequency response for this antenna", language))
    return r


@router.post("/sensitivity/{name}")
def sensitivity(name: str, inputs: dict, language: DisplayLanguage):
    """Tolerance / sensitivity sweep (e.g. εr, h -> resonant frequency)."""
    calc = _calculator(name, inputs, language)
    s = _run_model(calc.sensitivity, inputs, language)
    if s is None:
        raise HTTPException(status_code=404, detail=display_text("No sensitivity model for this antenna", language))
    return s


@router.post("/export/{name}/dxf")
def export_dxf_route(name: str, inputs: dict, language: DisplayLanguage):
    """DXF drawing of the antenna geometry (import into KiCad / CAD)."""
    calc = _calculator(name, inputs, language)
    geo = _run_model(calc.calculate, inputs, language).geometry
    if not geo or "W" not in geo:
        raise HTTPException(status_code=404, detail=display_text("No 2D geometry to export for this antenna", language))
    return Response(
        content=export_dxf(geo), media_type="application/dxf",
        headers={"Content-Disposition": f'attachment; filename="{name}.dxf"'})


@router.post("/export/{name}/openems")
def export_openems_route(name: str, inputs: dict, language: DisplayLanguage):
    """A runnable openEMS (Python) FDTD script for the design."""
    calc = _calculator(name, inputs, language)
    geo = _run_model(calc.calculate, inputs, language).geometry
    if not geo or "W" not in geo:
        raise HTTPException(status_code=404, detail=display_text("openEMS export currently supports the patch", language))
    return Response(
        content=export_openems(inputs, geo), media_type="text/x-python",
        headers={"Content-Disposition": f'attachment; filename="{name}_openems.py"'})
