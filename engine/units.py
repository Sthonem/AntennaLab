"""Unit helpers. The engine works in SI (Hz, metre); the UI works in GHz/mm."""
from __future__ import annotations

_FREQ = {"Hz": 1.0, "kHz": 1e3, "MHz": 1e6, "GHz": 1e9}


def to_hz(value: float, unit: str = "GHz") -> float:
    """Convert a frequency given in *unit* to Hz."""
    return value * _FREQ[unit]


def parse_frequency(text: str) -> float:
    """Parse free-form frequency text to Hz.

    Accepts '2.4 GHz', '915 MHz', '2400M', '5.8g', '2400000000', etc.
    """
    t = text.strip().replace(" ", "")
    for suffix, mult in (
        ("GHz", 1e9), ("MHz", 1e6), ("kHz", 1e3), ("Hz", 1.0),
        ("G", 1e9), ("M", 1e6), ("k", 1e3),
    ):
        if t.lower().endswith(suffix.lower()):
            return float(t[: -len(suffix)]) * mult
    return float(t)  # bare number -> assume Hz
