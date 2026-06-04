"""Free-space wavelength and common fractions."""
from __future__ import annotations

from ..base import AntennaCalculator, CalcResult, Field, Output, register, C


@register
class Wavelength(AntennaCalculator):
    name = "wavelength"
    label = "Wavelength Calculator"
    description = "Free-space wavelength λ and the λ/2, λ/4 fractions."
    formulas = ["lambda = vf * c / f", "half = lambda/2", "quarter = lambda/4"]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0,
                  help="Operating frequency"),
            Field("velocity_factor", "Velocity factor", "number", 1.0, "",
                  min=0.1, max=1.0,
                  help="1.0 = free space; < 1 inside a medium or cable"),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]                      # Hz
        vf = inputs.get("velocity_factor", 1.0)
        lam = vf * C / f                             # metre
        return CalcResult(outputs=[
            Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
            Output("half", "λ / 2", lam * 500, "mm"),
            Output("quarter", "λ / 4", lam * 250, "mm"),
        ])
