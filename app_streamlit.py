"""AntennaLab — Streamlit demo.

A thin UI over the engine: every form is generated from each calculator's
``input_schema`` (no hard-coded forms). Frequency band presets and the substrate
library are convenience layers — the user can always edit values manually.

Run:  streamlit run app_streamlit.py
"""
from __future__ import annotations

import streamlit as st

from engine import all_antennas, to_hz
from engine.bands import BANDS, BAND_BY_NAME
from engine.materials import SUBSTRATES, SUBSTRATE_BY_NAME
from report import build_pdf, params_from

st.set_page_config(page_title="AntennaLab", page_icon="📡", layout="wide")


# --- SVG drawing (a UI concern, kept out of the engine) ----------------------
def patch_svg(g: dict) -> str:
    """Scaled technical drawing of the patch, ground plane and inset feed."""
    W, L, gw, gl = g["W"], g["L"], g["gw"], g["gl"]
    y0, feed_w = g.get("y0", 0.0), g.get("feed_w", 0.0)
    pad, box = 28, 320
    scale = box / max(gw, gl)
    sw, sl, sgw, sgl = W * scale, L * scale, gw * scale, gl * scale
    cx, cy = pad + sgw / 2, pad + sgl / 2
    px, py = cx - sw / 2, cy - sl / 2

    # Inset feed: a trace of width feed_w entering the patch bottom edge by y0,
    # with two etched gaps (ground-coloured) flanking it.
    feed = ""
    if feed_w > 0:
        sfw, sy0 = feed_w * scale, y0 * scale
        fx, ftop, fbot = cx - sfw / 2, py + sl - sy0, pad + sgl
        gap = sfw * 0.9
        feed = (
            f'<rect x="{fx - gap:.1f}" y="{ftop:.1f}" width="{gap:.1f}" '
            f'height="{sy0:.1f}" fill="#16324f"/>'
            f'<rect x="{fx + sfw:.1f}" y="{ftop:.1f}" width="{gap:.1f}" '
            f'height="{sy0:.1f}" fill="#16324f"/>'
            f'<rect x="{fx:.1f}" y="{ftop:.1f}" width="{sfw:.1f}" '
            f'height="{(fbot - ftop):.1f}" fill="#f5b301" stroke="#a67c00"/>'
            f'<text x="{fx + sfw + 6:.1f}" y="{ftop + sy0 / 2:.1f}" font-size="10" '
            f'fill="#9aa">y₀ {y0:.1f} mm</text>'
        )

    width, height = sgw + 2 * pad + 70, sgl + 2 * pad + 24
    return f"""
    <svg width="{width}" height="{height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="{pad}" y="{pad}" width="{sgw}" height="{sgl}" rx="3"
            fill="#16324f" stroke="#0d1b2a" stroke-width="1.5"/>
      <rect x="{px}" y="{py}" width="{sw}" height="{sl}" rx="2"
            fill="#f5b301" stroke="#a67c00" stroke-width="1.5"/>
      {feed}
      <text x="{cx}" y="{py - 6}" font-size="12" text-anchor="middle"
            fill="#e8e8e8">W = {W:.2f} mm</text>
      <text x="{px - 8}" y="{cy}" font-size="12" text-anchor="middle" fill="#e8e8e8"
            transform="rotate(-90 {px - 8} {cy})">L = {L:.2f} mm</text>
      <text x="{pad}" y="{pad + sgl + 16}" font-size="11"
            fill="#9aa">ground plane: {gw:.1f} × {gl:.1f} mm</text>
    </svg>"""


def polar_figure(patt: dict):
    """Plotly polar plot of a radiation pattern (dB, −40 dB floor)."""
    import plotly.graph_objects as go
    floor = -40
    r = [max(d, floor) - floor for d in patt["level_db"]]
    fig = go.Figure(go.Scatterpolar(
        theta=patt["angles_deg"], r=r, mode="lines", fill="toself",
        line=dict(color="#f5b301")))
    fig.update_layout(
        polar=dict(radialaxis=dict(range=[0, -floor], showticklabels=False),
                   angularaxis=dict(rotation=90, direction="clockwise")),
        showlegend=False, height=380, margin=dict(l=30, r=30, t=20, b=20))
    return fig


def s11_figure(resp: dict):
    """Plotly line plot of the |S11| return-loss sweep."""
    import plotly.graph_objects as go
    fig = go.Figure(go.Scatter(x=resp["freqs_ghz"], y=resp["s11_db"],
                               mode="lines", line=dict(color="#1d6fe0", width=2)))
    fig.add_hline(y=-10, line_dash="dash", line_color="red")
    fig.add_vline(x=resp["f0_ghz"], line_dash="dot", line_color="gray")
    fig.update_layout(xaxis_title="Frequency (GHz)", yaxis_title="|S11| (dB)",
                      height=320, margin=dict(l=50, r=20, t=20, b=45))
    return fig


def freq_display(hz: float) -> tuple[float, str]:
    """Pick a human unit for a frequency in Hz."""
    if hz >= 1e9:
        return hz / 1e9, "GHz"
    if hz >= 1e6:
        return hz / 1e6, "MHz"
    return hz / 1e3, "kHz"


UNITS = ["GHz", "MHz", "kHz", "Hz"]

# --- header ------------------------------------------------------------------
st.title("📡 AntennaLab")
st.caption("Frequency-based RF antenna design assistant — analytical first-pass "
           "dimensions, no EM solver required.")

# --- sidebar: antenna + frequency preset + substrate library -----------------
antennas = {a.label: a for a in all_antennas()}
choice = st.sidebar.radio("Antenna type", list(antennas.keys()))
calc = antennas[choice]
st.sidebar.caption(calc.description)

st.sidebar.divider()
st.sidebar.markdown("**⚡ Frequency preset**")
band_choice = st.sidebar.selectbox(
    "Quick band", ["Manual"] + [b.name for b in BANDS],
    help="Fills the frequency field; you can still edit it below.")
active_band = None if band_choice == "Manual" else BAND_BY_NAME[band_choice]
if active_band and active_band.note:
    st.sidebar.caption("ℹ️ " + active_band.note)

st.sidebar.divider()
st.sidebar.markdown("**🧱 Substrate library**")
for s in SUBSTRATES:
    st.sidebar.caption(f"{s.name} — εr {s.er}, tanδ {s.tan_d}, ≤{s.max_freq_ghz:g} GHz")

col_form, col_out = st.columns([1, 1.25], gap="large")

# --- schema-driven form ------------------------------------------------------
inputs: dict = {}
selected_substrate = None
with col_form:
    st.subheader("Parameters")
    for fld in calc.input_schema():

        if fld.type == "frequency":
            if active_band:
                disp_val, disp_unit = freq_display(active_band.frequency_hz)
                fkey = f"freq_{active_band.id}"
            else:
                disp_val, disp_unit = float(fld.default), fld.unit or "GHz"
                fkey = "freq_manual"
            c1, c2 = st.columns([2, 1])
            val = c1.number_input(fld.label, value=float(disp_val),
                                  min_value=0.0, help=fld.help, key=f"{fkey}_v")
            unit = c2.selectbox("Unit", UNITS, index=UNITS.index(disp_unit),
                                key=f"{fkey}_u")
            inputs[fld.key] = to_hz(val, unit)

        elif fld.type == "material":
            name = st.selectbox(fld.label, [s.name for s in SUBSTRATES],
                                help=fld.help, key="material")
            selected_substrate = SUBSTRATE_BY_NAME[name]
            inputs["tan_d"] = selected_substrate.tan_d
            inputs["max_freq_ghz"] = selected_substrate.max_freq_ghz
            st.caption(f"{selected_substrate.manufacturer} · "
                       f"εr {selected_substrate.er} · tanδ {selected_substrate.tan_d} · "
                       f"≤ {selected_substrate.max_freq_ghz:g} GHz")
            if selected_substrate.note:
                st.caption("ℹ️ " + selected_substrate.note)

        elif fld.key == "er" and selected_substrate:
            inputs["er"] = st.number_input(
                "Dielectric constant εr", value=float(selected_substrate.er),
                min_value=1.0, help="Auto-filled from the material; override if needed",
                key=f"er_{selected_substrate.id}")

        elif fld.key == "h" and selected_substrate and selected_substrate.thicknesses_mm:
            opts = [f"{t:g} mm" for t in selected_substrate.thicknesses_mm] + ["Custom…"]
            pick = st.selectbox("Substrate height h (standard)", opts,
                                help="Standard thicknesses for this laminate",
                                key=f"h_{selected_substrate.id}")
            if pick == "Custom…":
                inputs["h"] = st.number_input(
                    "Custom h (mm)", value=float(selected_substrate.thicknesses_mm[-1]),
                    min_value=0.01, key=f"hc_{selected_substrate.id}")
            else:
                inputs["h"] = float(pick.split()[0])

        else:  # plain number
            label = f"{fld.label} ({fld.unit})" if fld.unit else fld.label
            # Streamlit requires value/min/max/step to share one type. Keep
            # integer fields (e.g. director/turn counts) integer, others float.
            int_field = (isinstance(fld.default, int) and not isinstance(fld.default, bool)
                         and (fld.min is None or float(fld.min).is_integer())
                         and (fld.max is None or float(fld.max).is_integer()))
            cast = int if int_field else float
            inputs[fld.key] = st.number_input(
                label, value=cast(fld.default),
                step=1 if int_field else None, key=f"{fld.key}_n",
                min_value=None if fld.min is None else cast(fld.min),
                max_value=None if fld.max is None else cast(fld.max),
                help=fld.help)

# --- results -----------------------------------------------------------------
with col_out:
    st.subheader("Results")
    result = calc.calculate(inputs)

    metric_cols = st.columns(2)
    for i, o in enumerate(result.outputs):
        suffix = f" {o.unit}" if o.unit else ""
        text = f"{int(o.value)}" if float(o.value).is_integer() else f"{o.value:.3f}"
        metric_cols[i % 2].metric(o.label, text + suffix)

    icon = {"CRITICAL": "🛑", "WARNING": "⚠️", "INFO": "ℹ️"}
    for n in result.warnings:
        msg = f"{icon.get(n.severity, '•')} {n.message}"
        if n.severity == "CRITICAL":
            st.error(msg)
        elif n.severity == "WARNING":
            st.warning(msg)
        else:
            st.info(msg)

    if result.geometry and "W" in result.geometry:
        st.subheader("Geometry")
        st.markdown(patch_svg(result.geometry), unsafe_allow_html=True)

    patt = calc.pattern(inputs)
    if patt:
        st.subheader("Radiation pattern")
        st.caption(patt["plane"])
        st.plotly_chart(polar_figure(patt), use_container_width=True)

    resp = calc.response(inputs)
    if resp:
        st.subheader("Return loss (S11)")
        m = st.columns(3)
        m[0].metric("Matched inset y₀", f"{resp['matched_inset_mm']:.2f} mm")
        m[1].metric("Bandwidth", f"{resp['bandwidth_mhz']:.1f} MHz")
        m[2].metric("Fractional BW", f"{resp['fractional_bw_pct']:.2f} %")
        st.caption("Inset depth optimised with scipy for a 50 Ω match.")
        st.plotly_chart(s11_figure(resp), use_container_width=True)

    st.info("ℹ️ These are **initial theoretical** dimensions. Verify final "
            "performance with electromagnetic simulation or measurement.")

    pdf_inputs = {**inputs,
                  "_material_name": selected_substrate.name if selected_substrate else ""}
    st.download_button(
        "⬇️ Download PDF report",
        data=build_pdf(calc.label, params_from(calc, pdf_inputs), result,
                       getattr(calc, "formulas", None)),
        file_name=f"{calc.name}_report.pdf", mime="application/pdf")
