"""Linear array — uniform analysis plus Dolph-Chebyshev synthesis.

Uses scipy's Dolph-Chebyshev window (`chebwin`) for the optimal amplitude taper
that meets a target side-lobe level. Stores the weights in ``geometry`` so the
radiation-pattern feature can plot the array factor.
"""
from __future__ import annotations

import math
import warnings as _warnings

from ..base import (AntennaCalculator, CalcResult, Field, Note, Output,
                    register, C)


@register
class LinearArray(AntennaCalculator):
    name = "linear_array"
    label = "Linear Array"
    description = ("Uniform / Chebyshev linear array: spacing, directivity, "
                   "beamwidth and grating-lobe check.")
    formulas = [
        "d = spacing*lambda;  array_length = (N-1)*d",
        "D_uniform ~ 2*N*(d/lambda);  HPBW ~ 0.886*lambda/(N*d)",
        "grating-lobe free if  d < lambda / (1 + |sin(scan)|)",
        "Dolph-Chebyshev weights = chebwin(N, SLL_dB);  D_cheby = D_uniform * taper_eff",
    ]

    def input_schema(self) -> list[Field]:
        return [
            Field("frequency", "Frequency", "frequency", 2.4, "GHz", min=0),
            Field("n_elements", "Number of elements", "number", 8, "", min=2, max=64),
            Field("spacing", "Element spacing", "number", 0.5, "λ", min=0.1, max=1.0),
            Field("scan_angle", "Scan angle", "number", 0.0, "°", min=-90, max=90),
            Field("sidelobe_db", "Chebyshev side-lobe", "number", 20.0, "dB",
                  min=13, max=60),
        ]

    def calculate(self, inputs: dict) -> CalcResult:
        from scipy.signal.windows import chebwin

        f = inputs["frequency"]
        n = int(inputs.get("n_elements", 8))
        d_lam = inputs.get("spacing", 0.5)
        scan = inputs.get("scan_angle", 0.0)
        sll = inputs.get("sidelobe_db", 20.0)
        lam = C / f

        d = d_lam * lam
        length = (n - 1) * d
        d_uniform = 2 * n * d_lam
        hpbw = math.degrees(0.886 * lam / (n * d)) if n * d > 0 else 0.0
        d_max = lam / (1 + abs(math.sin(math.radians(scan))))

        # Dolph-Chebyshev optimal taper for the target side-lobe level.
        with _warnings.catch_warnings():
            _warnings.simplefilter("ignore")   # chebwin's <45 dB spectral-analysis note
            w = chebwin(n, at=sll)
        taper_eff = float((w.sum() ** 2) / (n * (w ** 2).sum()))
        d_cheby = d_uniform * taper_eff

        warnings = []
        if d_lam >= 1.0:
            warnings.append(Note(
                "WARNING", "Spacing ≥ 1λ: grating lobes appear even at broadside."))
        elif d > d_max * 1.001:
            warnings.append(Note(
                "WARNING", f"Spacing {d_lam:g}λ risks grating lobes at {scan:g}° "
                f"scan (keep < {d_max / lam:.2f}λ)."))

        return CalcResult(
            outputs=[
                Output("wavelength", "Wavelength λ", lam * 1000, "mm"),
                Output("element_spacing", "Element spacing", d * 1000, "mm"),
                Output("array_length", "Array length", length * 1000, "mm"),
                Output("directivity_uniform", "Directivity (uniform)",
                       10 * math.log10(d_uniform), "dBi"),
                Output("hpbw", "Beamwidth HPBW", hpbw, "°"),
                Output("taper_efficiency", "Chebyshev taper eff.",
                       taper_eff * 100, "%"),
                Output("directivity_cheby", "Directivity (Chebyshev)",
                       10 * math.log10(d_cheby), "dBi"),
            ],
            warnings=warnings,
            geometry={"array_n": n, "array_d_lam": d_lam, "array_scan": scan,
                      "array_weights": [float(x) for x in (w / w.max())]},
        )

    def pattern(self, inputs: dict) -> dict:
        import numpy as np
        from scipy.signal.windows import chebwin

        n = int(inputs.get("n_elements", 8))
        d_lam = inputs.get("spacing", 0.5)
        scan = math.radians(inputs.get("scan_angle", 0.0))
        sll = inputs.get("sidelobe_db", 20.0)
        with _warnings.catch_warnings():
            _warnings.simplefilter("ignore")
            w = chebwin(n, at=sll)
        phi = np.linspace(-np.pi / 2, np.pi / 2, 361)
        idx = np.arange(n)
        psi = 2 * np.pi * d_lam * (np.sin(phi) - np.sin(scan))
        af = np.abs(np.exp(1j * np.outer(psi, idx)) @ w)
        af /= af.max()
        db = 20 * np.log10(np.clip(af, 1e-2, None))
        return {"angles_deg": np.degrees(phi).round(2).tolist(),
                "level_db": db.round(2).tolist(),
                "plane": f"Array factor ({n} elements, {sll:g} dB Chebyshev)"}
