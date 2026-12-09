"""A read-only example from a commercial Bluetooth filter's published data."""

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/measurements", tags=["Measurements"])


class MeasurementSource(BaseModel):
    label: str
    url: str


class FrequencyBand(BaseModel):
    start: float
    end: float


class MeasurementExample(BaseModel):
    id: str
    title: str
    description: str
    source: MeasurementSource
    band_mhz: FrequencyBand
    frequency_mhz: tuple[float, ...]
    s11_db: tuple[float, ...]
    s21_db: tuple[float, ...]


# Selected rows from the manufacturer's typical performance table.
# Each row contains frequency in MHz, insertion loss in dB, and return loss in dB.
_PUBLISHED_POINTS = (
    (2250.0, 8.52, 5.98),
    (2300.0, 3.98, 19.55),
    (2350.0, 2.71, 24.22),
    (2400.0, 2.23, 23.76),
    (2450.0, 2.03, 19.14),
    (2500.0, 1.93, 18.39),
    (2550.0, 1.93, 21.63),
    (2560.0, 3.22, 7.67),
    (2600.0, 2.25, 14.20),
    (2700.0, 4.91, 4.28),
    (2800.0, 9.12, 1.67),
)
_frequency_mhz, _insertion_loss_db, _return_loss_db = zip(*_PUBLISHED_POINTS)

_EXAMPLE = MeasurementExample(
    id="bfcn-2450",
    title="Mini-Circuits BFCN-2450+",
    description="Typical response of a commercial Bluetooth bandpass filter.",
    source=MeasurementSource(
        label="Mini-Circuits typical performance data",
        url="https://www.minicircuits.com/WebStore/dashboardPdf?model=BFCN-2450%2B#page=4",
    ),
    band_mhz=FrequencyBand(start=2400.0, end=2550.0),
    frequency_mhz=_frequency_mhz,
    s11_db=tuple(-loss for loss in _return_loss_db),
    s21_db=tuple(-loss for loss in _insertion_loss_db),
)


@router.get("/example")
def measurement_example() -> MeasurementExample:
    """Return the published magnitude samples and the datasheet passband."""
    return _EXAMPLE
