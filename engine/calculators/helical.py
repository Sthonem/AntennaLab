"""Axial-mode helical antenna (Kraus).

Closed-form design rules for the axial (end-fire) mode. The Kraus gain formula
is known to over-estimate by ~1 dB; treat the gain as a first estimate.
"""
from __future__ import annotations

import math

from ..base import (AntennaCalculator, CalcResult, Field, Note, Output,
                    register, C)


@register
class Helical(AntennaCalculator):
    name = "helical"
    label = "Helical Antenna (axial mode)"
    description = "Axial-mode helix: diameter, spacing, length, gain, beamwidth."
    formulas = [
        "lambda = c/f;  C = (C/lambda)*lambda;  D = C/pi",
        "S = C*tan(alpha);  axial_length = N*S",
        "gain ~ 6.2 * (C/lambda)^2 * N * (S/lambda)   [Kraus, approximate]",
        "HPBW ~ 52 / ((C/lambda)*sqrt(N*S/lambda)) deg;  R_in ~ 140*(C/lambda) ohm",
    ]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("turns", "Number of turns N", "number", 10, "", min=2, max=50),
            Field("pitch_angle", "Pitch angle α", "number", 13.0, "°",
                  min=8, max=18),
            Field("circumference_ratio", "Circumference C/λ", "number", 1.0, "",
                  min=0.7, max=1.4),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]
        n = inputs.get("turns", 10)
        alpha = math.radians(inputs.get("pitch_angle", 13.0))
        c_lam = inputs.get("circumference_ratio", 1.0)
        lam = C / f

        circ = c_lam * lam
        diam = circ / math.pi
        spacing = circ * math.tan(alpha)
        s_lam = spacing / lam
        axial = n * spacing

        ns = n * s_lam
        gain = 10 * math.log10(6.2 * c_lam ** 2 * ns) if (c_lam > 0 and ns > 0) else 0.0
        hpbw = 52 / (c_lam * math.sqrt(ns)) if ns > 0 else 0.0
        r_in = 140 * c_lam

        warnings = []
        if not 0.75 <= c_lam <= 1.33:
            warnings.append(Note(
                "WARNING",
                f"Axial mode needs 0.75 <= C/λ <= 1.33 (got {c_lam:g})."))
        if not 12 <= math.degrees(alpha) <= 14:
            warnings.append(Note(
                "WARNING", "Axial mode is best with a pitch angle of 12-14 deg."))
        warnings.append(Note(
            "INFO", "The Kraus gain formula tends to over-estimate; verify with "
            "simulation or measurement."))

        return CalcResult(
            outputs=[
                Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
                Output("circumference", "Circumference C", circ * 1000, "mm"),
                Output("diameter", "Diameter D", diam * 1000, "mm"),
                Output("spacing", "Turn spacing S", spacing * 1000, "mm"),
                Output("axial_length", "Axial length", axial * 1000, "mm"),
                Output("gain", "Estimated gain", gain, "dBi"),
                Output("hpbw", "Beamwidth HPBW", hpbw, "°"),
                Output("impedance", "Input impedance", r_in, "Ω"),
            ],
            warnings=warnings,
        )
