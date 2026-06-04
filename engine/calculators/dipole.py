"""Resonant half-wave dipole."""
from __future__ import annotations

from ..base import AntennaCalculator, CalcResult, Field, Output, register, C


@register
class Dipole(AntennaCalculator):
    name = "dipole"
    label = "Half-Wave Dipole"
    description = "Half-wave dipole total length and per-arm length."
    formulas = ["lambda = c/f", "L_total = k * lambda/2", "L_arm = L_total/2"]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("k", "Shortening factor", "number", 0.95, "",
                  min=0.80, max=1.0,
                  help="End-effect factor; a real thin-wire dipole resonates "
                       "at ≈ 0.95 × λ/2"),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]
        k = inputs.get("k", 0.95)
        lam = C / f
        total = k * lam / 2
        return CalcResult(outputs=[
            Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
            Output("total_length", "Total length", total * 1000, "mm"),
            Output("arm_length", "Each arm", total / 2 * 1000, "mm"),
        ])

    def pattern(self, inputs: dict) -> dict:
        import numpy as np
        th = np.linspace(1e-3, 2 * np.pi - 1e-3, 360)
        f = np.abs(np.cos(np.pi / 2 * np.cos(th)) / np.sin(th))   # half-wave dipole
        f /= f.max()
        db = 20 * np.log10(np.clip(f, 1e-2, None))
        return {"angles_deg": np.degrees(th).round(2).tolist(),
                "level_db": db.round(2).tolist(),
                "plane": "E-plane (dipole axis vertical)"}
