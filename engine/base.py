"""Core abstractions for AntennaLab.

Every antenna type is a *Strategy* that subclasses :class:`AntennaCalculator`
and registers itself with :func:`register`. Frontends (Streamlit, FastAPI,
React) never import a concrete calculator — they iterate the ``REGISTRY`` and
render forms from each calculator's :meth:`input_schema`. Adding a new antenna
is therefore one new file + one ``@register`` decorator; no other file changes.

Unit contract for :meth:`AntennaCalculator.calculate`:
    * ``frequency``  -> Hz   (UI converts GHz/MHz to Hz before calling)
    * every other quantity -> the unit declared in its schema ``Field`` (e.g. h in mm)
The engine itself works in SI internally and returns display units (mm).
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field

# Speed of light — exact SI value. Using 3e8 introduces a ~0.07 % error that
# makes results disagree with online calculators (Pasternack/everythingRF).
C: float = 299_792_458.0  # m/s


@dataclass(frozen=True)
class Field:
    """One input field. Frontends render forms directly from a list of these."""

    key: str
    label: str
    type: str = "number"            # "number" | "frequency" | "material"
    default: float | str = 0.0
    unit: str = ""
    min: float | None = None
    max: float | None = None
    help: str = ""


@dataclass(frozen=True)
class Output:
    """One computed value, ready to display."""

    key: str
    label: str
    value: float
    unit: str = "mm"


@dataclass(frozen=True)
class Note:
    """A severity-tagged engineering message from the warning engine."""

    severity: str            # "CRITICAL" | "WARNING" | "INFO"
    message: str


@dataclass
class CalcResult:
    """Everything a frontend needs to render one calculation."""

    outputs: list[Output] = field(default_factory=list)
    warnings: list[Note] = field(default_factory=list)
    geometry: dict | None = None     # optional data for the SVG / drawing layer


class AntennaCalculator(ABC):
    """Base Strategy. Subclass, set ``name``/``label``, implement the two methods."""

    name: str
    label: str
    description: str = ""
    formulas: list[str] = []          # plain-text formulas, shown in the PDF report

    @abstractmethod
    def input_schema(self) -> list[Field]:
        """Declare the inputs this antenna needs. The UI is built from this."""

    @abstractmethod
    def calculate(self, inputs: dict) -> CalcResult:
        """Run the analytical model. See the unit contract in the module docstring."""

    def pattern(self, inputs: dict) -> dict | None:
        """Optional normalized 2D radiation pattern for a polar plot.

        Returns ``{'angles_deg': [...], 'level_db': [...], 'plane': str}`` or
        ``None`` when no analytical pattern is implemented for this antenna.
        """
        return None

    def response(self, inputs: dict) -> dict | None:
        """Optional frequency response (e.g. an |S11| return-loss sweep with a
        bandwidth and a matched feed). Returns a dict or ``None``.
        """
        return None

    def sensitivity(self, inputs: dict) -> dict | None:
        """Optional tolerance/sensitivity sweep (e.g. how the resonant frequency
        drifts with εr and h). Returns a dict or ``None``.
        """
        return None


# --- registry ----------------------------------------------------------------
REGISTRY: dict[str, "AntennaCalculator"] = {}


def register(cls):
    """Class decorator: instantiate the calculator and add it to the registry."""
    instance = cls()
    REGISTRY[instance.name] = instance
    return cls


def get(name: str) -> "AntennaCalculator":
    if name not in REGISTRY:
        raise KeyError(f"Unknown antenna type: {name!r}")
    return REGISTRY[name]


def all_antennas() -> list["AntennaCalculator"]:
    return list(REGISTRY.values())
