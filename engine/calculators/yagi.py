"""Yagi-Uda array — design-rule starting dimensions.

Yagi-Uda is an EMPIRICAL design: there is no exact closed form. These are
first-cut element lengths/spacings from accepted design rules; refine with the
NBS Technical Note 688 (Viezbicke) tables or a method-of-moments solver (4nec2).
"""
from __future__ import annotations

import math

from ..base import (AntennaCalculator, CalcResult, Field, Note, Output,
                    register, C)


@register
class YagiUda(AntennaCalculator):
    name = "yagi_uda"
    label = "Yagi-Uda Array"
    description = "Design-rule element lengths and spacings for a Yagi-Uda array."
    formulas = [
        "lambda = c/f",
        "reflector ~ 0.495*lambda;  driven ~ 0.473*lambda;  director ~ 0.44*lambda",
        "boom_lambda = reflector_spacing + n_directors*director_spacing",
        "gain_dBi ~ 10*log10(8 * boom_lambda)   [rough estimate]",
    ]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("n_directors", "Number of directors", "number", 3, "",
                  min=0, max=20),
            Field("reflector_spacing", "Reflector spacing", "number", 0.15, "λ",
                  min=0.1, max=0.25),
            Field("director_spacing", "Director spacing", "number", 0.25, "λ",
                  min=0.15, max=0.4),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]
        nd = int(inputs.get("n_directors", 3))
        rs = inputs.get("reflector_spacing", 0.15)
        ds = inputs.get("director_spacing", 0.25)
        lam = C / f

        boom_lam = rs + nd * ds
        n_elements = 2 + nd
        gain = 10 * math.log10(8 * boom_lam) if boom_lam > 0 else 0.0

        return CalcResult(
            outputs=[
                Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
                Output("reflector_len", "Reflector length", 0.495 * lam * 1000, "mm"),
                Output("driven_len", "Driven element length", 0.473 * lam * 1000, "mm"),
                Output("director_len", "Director length", 0.44 * lam * 1000, "mm"),
                Output("reflector_gap", "Reflector spacing", rs * lam * 1000, "mm"),
                Output("director_gap", "Director spacing", ds * lam * 1000, "mm"),
                Output("boom_len", "Boom length", boom_lam * lam * 1000, "mm"),
                Output("n_elements", "Total elements", float(n_elements), ""),
                Output("gain", "Estimated gain", gain, "dBi"),
            ],
            warnings=[Note(
                "INFO",
                "Yagi-Uda is empirical: these are design-rule starting values. "
                "Refine with NBS TN 688 tables or a MoM solver (e.g. 4nec2).")],
        )
