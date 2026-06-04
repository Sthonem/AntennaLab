"""Pyramidal horn — optimum-gain initial design (Balanis, Ch. 13).

Quick optimum-gain design from a target gain (aperture efficiency ≈ 0.51,
optimum aperture phase errors). A full pyramidal design balances the E- and
H-plane lengths through the feed-waveguide match; here the long-horn
approximation L_E ≈ L_H ≈ L gives a self-consistent first cut.
"""
from __future__ import annotations

import math

from ..base import (AntennaCalculator, CalcResult, Field, Note, Output,
                    register, C)

EAP = 0.51  # optimum pyramidal horn aperture efficiency


@register
class PyramidalHorn(AntennaCalculator):
    name = "pyramidal_horn"
    label = "Pyramidal Horn"
    description = "Optimum-gain pyramidal horn aperture and length from a target gain."
    formulas = [
        "g = 10^(G0/10)",
        "L = g*lambda / (0.51 * 4pi * sqrt(6))        [axial length]",
        "a1 = sqrt(3*lambda*L);  b1 = sqrt(2*lambda*L)  [optimum apertures]",
        "G = 0.51 * 4pi * a1*b1 / lambda^2",
    ]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("target_gain", "Target gain", "number", 17.0, "dBi", min=8, max=30),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        f = inputs["frequency"]
        g0 = inputs.get("target_gain", 17.0)
        lam = C / f
        g = 10 ** (g0 / 10)

        L = g * lam / (EAP * 4 * math.pi * math.sqrt(6))   # axial length
        a1 = math.sqrt(3 * lam * L)                          # H-plane aperture
        b1 = math.sqrt(2 * lam * L)                          # E-plane aperture
        theta_e = math.degrees(math.atan((b1 / 2) / L))
        theta_h = math.degrees(math.atan((a1 / 2) / L))
        gain = 10 * math.log10(EAP * 4 * math.pi * a1 * b1 / lam ** 2)

        warnings = []
        if g0 < 10:
            warnings.append(Note(
                "INFO", "Below ~10 dBi the aperture is < λ; the optimum-horn "
                "approximation is weak."))

        return CalcResult(outputs=[
            Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
            Output("aperture_width", "Aperture width a1", a1 * 1000, "mm"),
            Output("aperture_height", "Aperture height b1", b1 * 1000, "mm"),
            Output("horn_length", "Horn axial length", L * 1000, "mm"),
            Output("flare_e", "E-plane flare half-angle", theta_e, "°"),
            Output("flare_h", "H-plane flare half-angle", theta_h, "°"),
            Output("gain", "Gain (achieved)", gain, "dBi"),
        ], warnings=warnings)
