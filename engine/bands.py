"""Frequency band presets (Wi-Fi, LoRa, GPS, cellular ...).

A convenience layer: presets fill the frequency field; the user can always edit
it afterwards or pick "Manual". Edit ``bands.json`` to add bands.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

_PATH = Path(__file__).parent / "bands.json"


@dataclass(frozen=True)
class Band:
    id: str
    name: str
    frequency_hz: float
    note: str = ""


def _load() -> list[Band]:
    raw = json.loads(_PATH.read_text(encoding="utf-8"))
    return [
        Band(b["id"], b["name"], b["frequency_mhz"] * 1e6, b.get("note", ""))
        for b in raw["bands"]
    ]


BANDS: list[Band] = _load()
BAND_BY_NAME: dict[str, Band] = {b.name: b for b in BANDS}
