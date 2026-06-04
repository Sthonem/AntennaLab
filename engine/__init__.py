"""AntennaLab calculation engine — pure Python, UI-independent.

Importing this package registers every calculator in ``REGISTRY``.
"""
from __future__ import annotations

from .base import (
    C,
    AntennaCalculator,
    CalcResult,
    Field,
    Output,
    REGISTRY,
    register,
    get,
    all_antennas,
)
from .units import to_hz, parse_frequency
from .materials import Substrate, SUBSTRATES, SUBSTRATE_BY_NAME
from .bands import Band, BANDS, BAND_BY_NAME
from . import calculators  # noqa: F401  (side effect: registers all calculators)

__all__ = [
    "C",
    "AntennaCalculator",
    "CalcResult",
    "Field",
    "Output",
    "REGISTRY",
    "register",
    "get",
    "all_antennas",
    "to_hz",
    "parse_frequency",
    "Substrate",
    "SUBSTRATES",
    "SUBSTRATE_BY_NAME",
    "Band",
    "BANDS",
    "BAND_BY_NAME",
]
