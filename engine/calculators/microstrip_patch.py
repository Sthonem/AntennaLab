"""Rectangular microstrip patch — transmission-line model (Balanis, Ch. 14).

Computes initial geometry (W, L, εeff, ΔL, ground plane) plus a first-order feed
design: edge resistance, inset-feed depth y₀ for a target impedance, and the
matching microstrip feed-line width.

Validated against the Balanis worked example (RT/duroid 5880, 10 GHz):
W ≈ 11.86 mm, εeff ≈ 1.972, ΔL ≈ 0.81 mm, L ≈ 9.06 mm.  See tests/.
"""
from __future__ import annotations

import math

from ..base import AntennaCalculator, CalcResult, Field, Output, register, C
from ..warnings import patch_warnings


def microstrip_width_over_height(z0: float, er: float) -> float:
    """Synthesise the microstrip W/h for a target characteristic impedance Z0.

    Wheeler / Hammerstad closed form (Pozar, *Microwave Engineering*). The branch
    is chosen by the *resulting* strip W/h, not by any patch dimension.
    """
    # Wide-strip estimate (valid for W/h > 2).
    B = 377 * math.pi / (2 * z0 * math.sqrt(er))
    wh = (2 / math.pi) * (
        B - 1 - math.log(2 * B - 1)
        + (er - 1) / (2 * er) * (math.log(B - 1) + 0.39 - 0.61 / er)
    )
    if wh >= 2:
        return wh
    # Narrow-strip estimate (valid for W/h < 2). Note the (er-1)/(er+1) grouping.
    A = (z0 / 60) * math.sqrt((er + 1) / 2) + (er - 1) / (er + 1) * (0.23 + 0.11 / er)
    return 8 * math.exp(A) / (math.exp(2 * A) - 2)


SIGMA_CU = 5.8e7                 # copper conductivity [S/m]
MU0 = 4 * math.pi * 1e-7


def _patch_efficiency(f: float, h: float, eps_eff: float,
                      tan_d: float | None) -> float:
    """Radiation efficiency from the radiation / conductor / dielectric Q split.

    Q_c = h·√(πfμσ) (conductor), 1/Q_d = tanδ (dielectric),
    Q_rad = c·√εeff/(4fh); e = Q_loss/(Q_loss + Q_rad).  (Balanis Ch. 14.)
    """
    q_c = h * math.sqrt(math.pi * f * MU0 * SIGMA_CU)
    q_rad = (C * math.sqrt(eps_eff)) / (4 * f * h)
    inv_loss = 1.0 / q_c + (tan_d or 0.0)        # 1/Q_loss = 1/Q_c + tanδ
    q_loss = 1.0 / inv_loss
    return q_loss / (q_loss + q_rad)


def _s11_threshold_band(
    freqs_ghz: list[float], s11_db: list[float], center: int, threshold_db: float,
) -> dict[str, float] | None:
    """Interpolate both edges of the contiguous band containing the resonance."""
    if s11_db[center] > threshold_db:
        return None

    def crossing(direction: int) -> float | None:
        stop = len(s11_db) if direction > 0 else -1
        inside = center
        for outside in range(center + direction, stop, direction):
            if s11_db[outside] > threshold_db:
                fraction = (threshold_db - s11_db[inside]) / (s11_db[outside] - s11_db[inside])
                return freqs_ghz[inside] + fraction * (freqs_ghz[outside] - freqs_ghz[inside])
            inside = outside
        return None

    low = crossing(-1)
    high = crossing(1)
    if low is None or high is None or high <= low:
        return None

    return {
        "low_ghz": round(low, 7),
        "high_ghz": round(high, 7),
        "bandwidth_mhz": round((high - low) * 1000, 2),
    }


@register
class MicrostripPatch(AntennaCalculator):
    name = "microstrip_patch"
    label = "Microstrip Patch Antenna"
    description = ("Rectangular patch initial dimensions plus inset-feed depth "
                   "and matching feed-line width.")
    formulas = [
        "W = c/(2f) * sqrt(2/(er+1))",
        "eps_eff = (er+1)/2 + (er-1)/2 * (1 + 12h/W)^-0.5",
        "dL = 0.412h * ((eps_eff+0.3)(W/h+0.264)) / ((eps_eff-0.258)(W/h+0.8))",
        "L = c/(2f*sqrt(eps_eff)) - 2*dL",
        "R_in(0) = 1/(2*G1);  y0 = (L/pi)*acos(sqrt(Z0/R_in(0)))",
        "feed W/h: Wheeler/Hammerstad synthesis for Z0",
        "efficiency e = Q_loss/(Q_loss+Q_rad); Q_c=h*sqrt(pi*f*mu*sigma), Q_d=1/tand, Q_rad=c*sqrt(eps_eff)/(4fh)",
    ]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("material", "Substrate", "material", "FR-4",
                  help="Picks εr and tanδ from the material library"),
            Field("er", "Dielectric constant εr", "number", 4.4, "", min=1.0,
                  help="Auto-filled from the material; override if needed"),
            Field("h", "Substrate height h", "number", 1.6, "mm", min=0.01,
                  help="PCB / substrate thickness"),
            Field("target_impedance", "Target feed impedance", "number", 50.0,
                  "Ω", min=1.0,
                  help="Inset-feed match target (usually 50 Ω)"),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]                 # Hz
        er = inputs["er"]                        # unitless
        h = inputs["h"] / 1000.0                 # mm -> m  (engine works in SI)
        z0 = inputs.get("target_impedance", 50.0)
        tan_d = inputs.get("tan_d")
        max_freq_ghz = inputs.get("max_freq_ghz")
        lam0 = C / f

        # 1) Width, effective permittivity, fringing extension, physical length.
        W = (C / (2 * f)) * math.sqrt(2 / (er + 1))
        eps_eff = (er + 1) / 2 + (er - 1) / 2 * (1 + 12 * h / W) ** -0.5
        dL = 0.412 * h * ((eps_eff + 0.3) * (W / h + 0.264)) \
                       / ((eps_eff - 0.258) * (W / h + 0.8))
        L = C / (2 * f * math.sqrt(eps_eff)) - 2 * dL

        # 2) Edge resistance from the single-slot conductance G1 (mutual
        #    conductance neglected -> slight overestimate; Balanis 14-17).
        w_lam = W / lam0
        G1 = (1 / 90) * w_lam ** 2 if w_lam < 1 else (1 / 120) * w_lam
        r_edge = 1 / (2 * G1)

        # 3) Inset-feed depth y0 to transform r_edge down to z0:
        #    R_in(y0) = R_in(0)·cos²(πy0/L).
        if z0 < r_edge:
            y0 = (L / math.pi) * math.acos(math.sqrt(z0 / r_edge))
        else:
            y0 = 0.0   # z0 already ≥ edge resistance: feed at the edge

        # 4) Matching microstrip feed-line width for z0.
        feed_w = microstrip_width_over_height(z0, er) * h

        # 5) Radiation efficiency (conductor + dielectric loss).
        eff = _patch_efficiency(f, h, eps_eff, tan_d)

        gw, gl = W + 6 * h, L + 6 * h
        return CalcResult(
            outputs=[
                Output("width", "Patch width W", W * 1000, "mm"),
                Output("length", "Patch length L", L * 1000, "mm"),
                Output("eps_eff", "Effective εeff", eps_eff, ""),
                Output("delta_L", "Length extension ΔL", dL * 1000, "mm"),
                Output("edge_resistance", "Edge resistance R_in(0)", r_edge, "Ω"),
                Output("inset_depth", "Inset-feed depth y₀", y0 * 1000, "mm"),
                Output("feed_line_width", f"{z0:g} Ω feed-line width",
                       feed_w * 1000, "mm"),
                Output("efficiency", "Radiation efficiency", eff * 100, "%"),
                Output("ground_width", "Ground width", gw * 1000, "mm"),
                Output("ground_length", "Ground length", gl * 1000, "mm"),
            ],
            warnings=patch_warnings(f, er, h, W, L, tan_d, max_freq_ghz),
            geometry={"W": W * 1000, "L": L * 1000, "gw": gw * 1000,
                      "gl": gl * 1000, "y0": y0 * 1000, "feed_w": feed_w * 1000},
        )

    def response(self, inputs: dict) -> dict:
        """scipy-optimised inset match + a resonant S11 magnitude sweep in dB."""
        import numpy as np
        from scipy.optimize import minimize_scalar

        f0 = inputs["frequency"]
        er = inputs["er"]
        h = inputs["h"] / 1000.0
        z0 = inputs.get("target_impedance", 50.0)

        W = (C / (2 * f0)) * math.sqrt(2 / (er + 1))
        eps_eff = (er + 1) / 2 + (er - 1) / 2 * (1 + 12 * h / W) ** -0.5
        dL = 0.412 * h * ((eps_eff + 0.3) * (W / h + 0.264)) \
                       / ((eps_eff - 0.258) * (W / h + 0.8))
        L = C / (2 * f0 * math.sqrt(eps_eff)) - 2 * dL
        lam0 = C / f0
        w_lam = W / lam0
        g1 = (1 / 90) * w_lam ** 2 if w_lam < 1 else (1 / 120) * w_lam
        r_edge = 1 / (2 * g1)

        # Optimiser: tune the inset depth y0 to match z0 at f0 (target-driven).
        def mismatch(y0):
            r = r_edge * math.cos(math.pi * y0 / L) ** 2
            return abs((r - z0) / (r + z0))
        y0_opt = float(minimize_scalar(mismatch, bounds=(0, L / 2),
                                       method="bounded").x)
        r0 = r_edge * math.cos(math.pi * y0_opt / L) ** 2

        # Resonant RLC model -> |S11| sweep. Fractional BW estimate (Balanis).
        fbw = 3.77 * ((er - 1) / er ** 2) * (W / L) * (h / lam0)
        q = 1.0 / max(fbw, 1e-4)
        fs = np.linspace(f0 * (1 - 3 * fbw), f0 * (1 + 3 * fbw), 401)
        zin = r0 / (1 + 1j * q * (fs / f0 - f0 / fs))
        s11_db = 20 * np.log10(np.clip(np.abs((zin - z0) / (zin + z0)), 1e-4, None))
        freqs_ghz = (fs / 1e9).round(5).tolist()
        s11_db_samples = s11_db.round(2).tolist()
        threshold_db = -10

        return {
            "freqs_ghz": freqs_ghz,
            "s11_db": s11_db_samples,
            "s11_threshold_db": threshold_db,
            "s11_threshold_band": _s11_threshold_band(
                freqs_ghz, s11_db_samples, len(freqs_ghz) // 2, threshold_db,
            ),
            "f0_ghz": round(f0 / 1e9, 5),
            "matched_inset_mm": round(y0_opt * 1000, 3),
            "matched_resistance_ohm": round(r0, 1),
            "fractional_bw_pct": round(fbw * 100, 3),
            "bandwidth_mhz": round(fbw * f0 / 1e6, 2),
            "q_factor": round(q, 1),
        }

    def sensitivity(self, inputs: dict) -> dict:
        """How the resonant frequency drifts with εr and h tolerances.

        The patch is designed at f0 (fixed physical W, L); εr and h are then
        perturbed ±10 % and the resonant frequency is recomputed.
        """
        import numpy as np
        f0 = inputs["frequency"]
        er0 = inputs["er"]
        h0_mm = inputs["h"]
        h0 = h0_mm / 1000.0
        W = (C / (2 * f0)) * math.sqrt(2 / (er0 + 1))
        eps0 = (er0 + 1) / 2 + (er0 - 1) / 2 * (1 + 12 * h0 / W) ** -0.5
        dL0 = 0.412 * h0 * ((eps0 + 0.3) * (W / h0 + 0.264)) \
                         / ((eps0 - 0.258) * (W / h0 + 0.8))
        L = C / (2 * f0 * math.sqrt(eps0)) - 2 * dL0      # fixed physical length

        def f_res(er, h):
            eps = (er + 1) / 2 + (er - 1) / 2 * (1 + 12 * h / W) ** -0.5
            dL = 0.412 * h * ((eps + 0.3) * (W / h + 0.264)) \
                           / ((eps - 0.258) * (W / h + 0.8))
            return C / (2 * math.sqrt(eps) * (L + 2 * dL))

        er_sweep = np.linspace(er0 * 0.9, er0 * 1.1, 41)
        h_sweep = np.linspace(h0_mm * 0.9, h0_mm * 1.1, 41)
        d_er, d_h = 0.01 * er0, 0.01 * h0
        df_de = (f_res(er0 + d_er, h0) - f_res(er0 - d_er, h0)) / (2 * d_er)
        df_dh = (f_res(er0, h0 + d_h) - f_res(er0, h0 - d_h)) / (2 * d_h)
        return {
            "f0_ghz": round(f0 / 1e9, 5),
            "er_nominal": er0,
            "h_nominal_mm": h0_mm,
            "er_sweep": [round(float(x), 4) for x in er_sweep],
            "er_fres_ghz": [round(f_res(x, h0) / 1e9, 5) for x in er_sweep],
            "h_sweep_mm": [round(float(x), 4) for x in h_sweep],
            "h_fres_ghz": [round(f_res(er0, x / 1000.0) / 1e9, 5) for x in h_sweep],
            "mhz_per_0p1_er": round(df_de * 0.1 / 1e6, 2),
            "mhz_per_0p1mm_h": round(df_dh * 1e-4 / 1e6, 2),
        }
