"""PDF report generation for AntennaLab.

Sits *above* the engine (imports `CalcResult`, never the reverse) and turns a
calculation into a one-page A4 PDF: parameters, results, warnings, the antenna
drawing and the disclaimer. Used by both the Streamlit app and the API.

Text is reduced to ASCII so the report renders with the built-in PDF fonts on
any machine — no font files required.
"""
from __future__ import annotations

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from engine import CalcResult

# --- ASCII sanitisation (core PDF fonts are latin-1 only) --------------------
_SUBST = {
    "λ": "lambda", "ε": "eps", "Ω": "ohm", "Δ": "d", "√": "sqrt", "π": "pi",
    "α": "alpha", "θ": "theta", "·": "*", "×": "x", "→": "->",
    "₀": "0", "₁": "1", "²": "2", "³": "3",
    "≈": "~", "≤": "<=", "≥": ">=", "°": "deg", "–": "-", "—": "-",
}


def ascii_safe(s) -> str:
    s = str(s)
    for k, v in _SUBST.items():
        s = s.replace(k, v)
    return s.encode("latin-1", "replace").decode("latin-1")


def _freq_display(hz: float):
    if hz >= 1e9:
        return hz / 1e9, "GHz"
    if hz >= 1e6:
        return hz / 1e6, "MHz"
    return hz / 1e3, "kHz"


def params_from(calc, inputs: dict) -> list[tuple[str, str]]:
    """Build a (label, value) parameter list from a calculator's input schema."""
    rows: list[tuple[str, str]] = []
    for fld in calc.input_schema():
        if fld.type == "frequency":
            v, u = _freq_display(inputs[fld.key])
            rows.append((fld.label, f"{v:.4g} {u}"))
        elif fld.type == "material":
            rows.append((fld.label, str(inputs.get("_material_name", "-"))))
        else:
            unit = f" {fld.unit}" if fld.unit else ""
            rows.append((fld.label, f"{inputs.get(fld.key, fld.default)}{unit}"))
    return rows


# --- palette -----------------------------------------------------------------
NAVY = (22, 50, 79)
GOLD = (245, 179, 1)
GOLD_DK = (217, 151, 0)
SEV_COLOR = {"CRITICAL": (200, 30, 30), "WARNING": (200, 120, 0),
             "INFO": (40, 90, 160)}


def _section(pdf: FPDF, title: str) -> None:
    pdf.set_font("Helvetica", "B", 12)
    pdf.set_text_color(*NAVY)
    pdf.cell(0, 8, ascii_safe(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0, 0, 0)


def _kv_table(pdf: FPDF, rows) -> None:
    pdf.set_font("Helvetica", "", 10)
    for k, v in rows:
        pdf.cell(75, 7, ascii_safe(k), border=1)
        pdf.cell(105, 7, ascii_safe(v), border=1,
                 new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _draw_geometry(pdf: FPDF, g: dict) -> None:
    W, L, gw, gl = g["W"], g["L"], g["gw"], g["gl"]
    scale = 100 / max(gw, gl)
    sgw, sgl, sw, sl = gw * scale, gl * scale, W * scale, L * scale

    if pdf.get_y() + sgl + 12 > pdf.h - pdf.b_margin:
        pdf.add_page()

    x0, y0 = pdf.l_margin + 15, pdf.get_y() + 2
    pdf.set_fill_color(*NAVY)
    pdf.rect(x0, y0, sgw, sgl, "F")
    pxx, pyy = x0 + (sgw - sw) / 2, y0 + (sgl - sl) / 2
    pdf.set_fill_color(*GOLD)
    pdf.rect(pxx, pyy, sw, sl, "F")

    fw, fy0 = g.get("feed_w", 0) * scale, g.get("y0", 0) * scale
    if fw > 0:
        fx, ftop = x0 + sgw / 2 - fw / 2, pyy + sl - fy0
        pdf.set_fill_color(*GOLD_DK)
        pdf.rect(fx, ftop, fw, (y0 + sgl) - ftop, "F")

    pdf.set_xy(x0, y0 + sgl + 1)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(0, 4, ascii_safe(
        f"patch {W:.1f} x {L:.1f} mm   |   ground {gw:.1f} x {gl:.1f} mm"),
        new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0, 0, 0)


def build_pdf(title: str, params, result: CalcResult, formulas=None) -> bytes:
    """Render a one-page design report. Returns the PDF as bytes."""
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(True, margin=15)
    pdf.add_page()

    # header band
    pdf.set_fill_color(*NAVY)
    pdf.rect(0, 0, 210, 22, "F")
    pdf.set_xy(pdf.l_margin, 5)
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_text_color(255, 255, 255)
    pdf.cell(0, 8, "AntennaLab - Design Report",
             new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_x(pdf.l_margin)
    pdf.set_font("Helvetica", "", 9)
    pdf.cell(0, 5, ascii_safe(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0, 0, 0)
    pdf.set_y(28)

    _section(pdf, "Input parameters")
    _kv_table(pdf, params)
    pdf.ln(3)

    _section(pdf, "Results")
    _kv_table(pdf, [
        (o.label, ((f"{int(o.value)}" if float(o.value).is_integer()
                    else f"{o.value:.3f}") + (f" {o.unit}" if o.unit else "")))
        for o in result.outputs])
    pdf.ln(3)

    if result.warnings:
        _section(pdf, "Engineering warnings")
        pdf.set_font("Helvetica", "", 9)
        for n in result.warnings:
            pdf.set_text_color(*SEV_COLOR.get(n.severity, (0, 0, 0)))
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(pdf.epw, 5, ascii_safe(f"[{n.severity}] {n.message}"))
        pdf.set_text_color(0, 0, 0)
        pdf.ln(2)

    if result.geometry and "W" in result.geometry:
        _section(pdf, "Geometry")
        _draw_geometry(pdf, result.geometry)
        pdf.ln(2)

    if formulas:
        _section(pdf, "Formulas used")
        pdf.set_font("Courier", "", 8)
        for fm in formulas:
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(pdf.epw, 4.5, ascii_safe(fm))
        pdf.ln(2)

    pdf.set_font("Helvetica", "I", 8)
    pdf.set_text_color(120, 120, 120)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(pdf.epw, 4, ascii_safe(
        "These are initial theoretical dimensions. Verify final performance with "
        "electromagnetic simulation (HFSS/CST/openEMS) or physical measurement."))
    pdf.set_text_color(0, 0, 0)

    return bytes(pdf.output())
