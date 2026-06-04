"""Substrate library.

Loads ``materials.json`` into typed :class:`Substrate` records. Values come from
manufacturer datasheets (Rogers, Taconic, Arlon) and standard references; edit
the JSON to add materials — no code change needed.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

_PATH = Path(__file__).parent / "materials.json"


@dataclass(frozen=True)
class Substrate:
    id: str
    name: str
    manufacturer: str
    er: float                       # dielectric constant εr
    tan_d: float                    # loss tangent tanδ
    max_freq_ghz: float             # recommended practical upper frequency
    thicknesses_mm: list = field(default_factory=list)
    note: str = ""


def _load() -> list[Substrate]:
    raw = json.loads(_PATH.read_text(encoding="utf-8"))
    return [
        Substrate(
            id=s["id"],
            name=s["name"],
            manufacturer=s.get("manufacturer", ""),
            er=s["dielectric_constant"],
            tan_d=s["loss_tangent"],
            max_freq_ghz=s.get("recommended_max_freq_ghz", 1e9),
            thicknesses_mm=list(s.get("standard_thicknesses_mm", [])),
            note=s.get("note", ""),
        )
        for s in raw["substrates"]
    ]


SUBSTRATES: list[Substrate] = _load()
SUBSTRATE_BY_NAME: dict[str, Substrate] = {s.name: s for s in SUBSTRATES}
