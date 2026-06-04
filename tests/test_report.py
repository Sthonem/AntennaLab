"""PDF report smoke tests."""
from engine import get
from report import build_pdf, params_from


def test_pdf_generates_for_patch():
    calc = get("microstrip_patch")
    inputs = {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 50,
              "_material_name": "FR-4 (Standard)"}
    res = calc.calculate(inputs)
    pdf = build_pdf(calc.label, params_from(calc, inputs), res, calc.formulas)
    assert isinstance(pdf, (bytes, bytearray))
    assert bytes(pdf[:5]) == b"%PDF-"
    assert len(pdf) > 1500


def test_pdf_generates_for_simple_antenna():
    calc = get("wavelength")
    inputs = {"frequency": 915e6, "velocity_factor": 1.0}
    res = calc.calculate(inputs)
    pdf = build_pdf(calc.label, params_from(calc, inputs), res, calc.formulas)
    assert bytes(pdf[:5]) == b"%PDF-"
