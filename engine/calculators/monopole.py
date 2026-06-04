"""Quarter-wave monopole over a ground plane."""
from __future__ import annotations

from ..base import AntennaCalculator, CalcResult, Field, Output, register, C


@register
class Monopole(AntennaCalculator):
    name = "monopole"
    label = "Quarter-Wave Monopole"
    description = "Quarter-wave monopole length over a ground plane."
    formulas = ["lambda = c/f", "L = k * lambda/4", "r_ground ~ lambda/4"]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("k", "Shortening factor", "number", 0.95, "",
                  min=0.80, max=1.0, help="End-effect factor ≈ 0.95"),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]
        k = inputs.get("k", 0.95)
        lam = C / f
        length = k * lam / 4
        return CalcResult(outputs=[
            Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
            Output("length", "Monopole length", length * 1000, "mm"),
            Output("ground_radius", "Min. ground-plane radius (≈ λ/4)",
                   lam * 250, "mm"),
        ])

    def pattern(self, inputs: dict) -> dict:
        import numpy as np
        th = np.linspace(1e-3, np.pi - 1e-3, 180)   # upper-hemisphere elevation cut
        f = np.abs(np.cos(np.pi / 2 * np.cos(th)) / np.sin(th))
        f /= f.max()
        db = 20 * np.log10(np.clip(f, 1e-2, None))
        return {"angles_deg": np.degrees(th).round(2).tolist(),
                "level_db": db.round(2).tolist(),
                "plane": "Elevation cut (over ground plane)"}
