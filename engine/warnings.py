"""Engineering warning engine.

This is what turns a calculator into a *design assistant*: each check is a
literature-backed boundary equation, returned as a severity-tagged
:class:`~engine.base.Note` so the UI can colour-code it.
"""
from __future__ import annotations

import math

from .base import C, Note


def patch_warnings(f: float, er: float, h: float, W: float, L: float,
                   tan_d: float | None = None,
                   max_freq_ghz: float | None = None) -> list[Note]:
    """Warnings for a rectangular microstrip patch.

    f in Hz; h, W, L in metre. Returns a list of severity-tagged Notes.
    """
    out: list[Note] = []
    lam0 = C / f

    # 1) TE1 surface-wave cutoff — the rigorous limit. Above it, power leaks
    #    into the first higher-order surface-wave mode.  fc = c / (4h√(εr−1)).
    if er > 1.0:
        fc_te1 = C / (4 * h * math.sqrt(er - 1))
        if f > fc_te1:
            out.append(Note(
                "CRITICAL",
                f"Above the TE1 surface-wave cutoff ({fc_te1 / 1e9:.2f} GHz): "
                "power leaks into surface waves and efficiency drops sharply."))

    # 2) Substrate thickness design rule (εr-aware): h ≤ 0.06·λ0/√εr.
    h_max = 0.06 * lam0 / math.sqrt(er)
    if h > h_max:
        out.append(Note(
            "WARNING",
            f"Substrate is thick (h = {h * 1000:.2f} mm > recommended "
            f"{h_max * 1000:.2f} mm): surface-wave loss / lower efficiency."))

    # 3) Frequency beyond the substrate's datasheet recommendation (data-driven).
    if max_freq_ghz is not None and f > max_freq_ghz * 1e9:
        out.append(Note(
            "WARNING",
            f"Frequency ({f / 1e9:.2f} GHz) exceeds this substrate's recommended "
            f"max (~{max_freq_ghz:g} GHz): higher dielectric loss / dispersion."))

    # 4) High permittivity -> narrow impedance bandwidth.
    if er > 9:
        out.append(Note("INFO",
                        f"High εr ({er}): narrow impedance bandwidth expected."))

    # 5) Electrically small (Chu–McLean). Enclosing sphere from the in-plane
    #    dimensions W and L (NOT the substrate height): a = ½·√(W² + L²).
    a = 0.5 * math.sqrt(W ** 2 + L ** 2)
    ka = (2 * math.pi / lam0) * a
    if ka < 0.5:
        out.append(Note(
            "INFO",
            f"Electrically small (ka = {ka:.2f} < 0.5): high radiation Q, so the "
            "impedance bandwidth may be very narrow (Chu–McLean limit)."))

    return out
