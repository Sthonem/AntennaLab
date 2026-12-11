"""Run AntennaLab's educational simulation models in a local process."""

import json
import logging
import math
from pathlib import Path
import re
import subprocess
import sys
from threading import Event, Lock, Thread
from time import monotonic
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from engine.base import C

from . import coax_openems


_LOG = logging.getLogger(__name__)
_SOLVER_DIR = Path(__file__).resolve().parents[1] / "solver"
_TIMEOUT = 10
_VERSION = re.compile(rb"antennalab-fdtd/\d+\.\d+\.\d+")
_JobState = Literal["running", "cancelling", "completed", "failed", "cancelled"]
_JobError = Literal["solver_failed", "invalid_output", "timed_out"]
_Resistance = Annotated[float, Field(strict=True, ge=0.01, le=100_000)]
_CoaxMesh = Literal["2mm", "4mm"]
_COAX_FREQUENCY_HZ = range(300_000_000, 1_200_000_001, 10_000_000)
_COAX_FIELD_OUTPUT_LIMIT = 2 * 1024 * 1024
_COAX_LOAD_STUDY_OUTPUT_LIMIT = 128 * 1024
_COAX_LOAD_SAMPLES = 301
_COAX_LOAD_ROUND_TRIP_NS = 2 * 0.68 / C * 1e9
_CLOSED_CAVITY_OUTPUT_LIMIT = 512 * 1024
_CAVITY_WORKBENCH_OUTPUT_LIMIT = 1024 * 1024
_CAVITY_TRACE_SAMPLES = 401
_CAVITY_VOLUME_STEP_MM = 8
_CAVITY_MIN_DIMENSION_MM = 64
_CAVITY_MAX_DIMENSION_MM = 192
_CAVITY_MIN_AXIS_SAMPLES = _CAVITY_MIN_DIMENSION_MM // _CAVITY_VOLUME_STEP_MM + 1
_CAVITY_MAX_AXIS_SAMPLES = _CAVITY_MAX_DIMENSION_MM // _CAVITY_VOLUME_STEP_MM + 1
_BOX_CAVITY_FIELD_LIMIT = 1.1
_ROUND_CAVITY_FIELD_LIMIT = 1.2
_WIRED_RF_OUTPUT_LIMIT = 128 * 1024
_WIRED_RF_SWEEP_LENGTH = len(_COAX_FREQUENCY_HZ)
_FiniteSample = Annotated[float, Field(strict=True, allow_inf_nan=False)]
_CoaxLoadSamples = Annotated[list[_FiniteSample], Field(min_length=_COAX_LOAD_SAMPLES, max_length=_COAX_LOAD_SAMPLES)]
_CavityTimeAxis = Annotated[list[_FiniteSample], Field(min_length=_CAVITY_TRACE_SAMPLES, max_length=_CAVITY_TRACE_SAMPLES)]
_CavitySignedField = Annotated[_FiniteSample, Field(ge=-_ROUND_CAVITY_FIELD_LIMIT, le=_ROUND_CAVITY_FIELD_LIMIT)]
_CavityFieldMagnitude = Annotated[_FiniteSample, Field(ge=0, le=_ROUND_CAVITY_FIELD_LIMIT)]
_CavityAxis = Annotated[
    list[_FiniteSample], Field(min_length=_CAVITY_MIN_AXIS_SAMPLES, max_length=_CAVITY_MAX_AXIS_SAMPLES)
]
_WorkbenchDimension = Annotated[
    int, Field(strict=True, ge=_CAVITY_MIN_DIMENSION_MM, le=_CAVITY_MAX_DIMENSION_MM, multiple_of=16)
]
_RoundOuterRadius = Annotated[int, Field(strict=True, ge=48, le=96, multiple_of=8)]
_RoundInnerRadius = Annotated[int, Field(strict=True, ge=0, le=64, multiple_of=8)]
_TolerancePercent = Annotated[_FiniteSample, Field(ge=0, le=5)]
_ComplexSweep = Annotated[
    list[tuple[_FiniteSample, _FiniteSample]], Field(min_length=_WIRED_RF_SWEEP_LENGTH, max_length=_WIRED_RF_SWEEP_LENGTH)
]
_EnvelopeSweep = Annotated[list[_FiniteSample], Field(min_length=_WIRED_RF_SWEEP_LENGTH, max_length=_WIRED_RF_SWEEP_LENGTH)]


class EmptyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AttenuatorInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    left_ohm: _Resistance
    shunt_ohm: _Resistance
    right_ohm: _Resistance


class CavityWorkbenchInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x_mm: _WorkbenchDimension
    y_mm: _WorkbenchDimension
    z_mm: _WorkbenchDimension


def _check_round_cavity_radii(outer_radius_mm: int, inner_radius_mm: int) -> None:
    if inner_radius_mm and (inner_radius_mm < 16 or outer_radius_mm - inner_radius_mm < 32):
        raise ValueError("The annular cavity requires a 16–64 mm inner radius and at least 32 mm of clearance.")


class RoundCavityWorkbenchInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outer_radius_mm: _RoundOuterRadius
    inner_radius_mm: _RoundInnerRadius
    height_mm: _WorkbenchDimension

    @model_validator(mode="after")
    def check_radii(self) -> "RoundCavityWorkbenchInputs":
        _check_round_cavity_radii(self.outer_radius_mm, self.inner_radius_mm)
        return self


class WiredRFInputs(AttenuatorInputs):
    tolerance_pct: _TolerancePercent

    @model_validator(mode="after")
    def check_tolerance_corners(self) -> "WiredRFInputs":
        span = self.tolerance_pct / 100
        resistors = (self.left_ohm, self.shunt_ohm, self.right_ohm)
        if min(resistors) * (1 - span) < 0.01 or max(resistors) * (1 + span) > 100_000:
            raise ValueError("Resistance tolerance corners must stay within 0.01–100000 Ω.")
        return self


class AttenuatorResult(BaseModel):
    model_id: Literal["resistive-t-pad-v1"] = "resistive-t-pad-v1"
    solver_version: str
    s11: tuple[float, float]
    s21: tuple[float, float]
    s12: tuple[float, float]
    s22: tuple[float, float]


class CoaxInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mesh: _CoaxMesh


class CoaxResult(BaseModel):
    model_id: Literal["coax-through-v1"] = "coax-through-v1"
    mesh: _CoaxMesh
    solver_version: str
    frequency_hz: list[int]
    s11: list[tuple[float, float]]
    s21: list[tuple[float, float]]
    s12: list[tuple[float, float]]
    s22: list[tuple[float, float]]
    reference_delay_ps: float = 0.24 / C * 1e12


class CoaxOpenEMSField(BaseModel):
    mesh: _CoaxMesh
    drive_port: Literal[1]
    phi_rad: float
    times_s: list[float]
    r_m: list[float]
    z_m: list[float]
    magnitude_vm: list[list[float]]


class CoaxRustFieldResult(CoaxResult):
    field: CoaxOpenEMSField


class CoaxLoadTrace(BaseModel):
    model_config = ConfigDict(extra="forbid")
    time_ns: _CoaxLoadSamples
    incident_v: _CoaxLoadSamples
    reflected_v: _CoaxLoadSamples
    measured_gamma: Annotated[_FiniteSample, Field(ge=-1, le=1)]
    measured_delay_ns: Annotated[_FiniteSample, Field(gt=0, le=7.5)]

    @model_validator(mode="after")
    def check_trace(self) -> "CoaxLoadTrace":
        if any(abs(time_ns - index * 0.025) > 1e-9 for index, time_ns in enumerate(self.time_ns)):
            raise ValueError("Unexpected sample time in the coaxial load study.")
        if not any(self.incident_v) or not any(self.reflected_v):
            raise ValueError("The coaxial load study is missing a pulse.")
        return self


class CoaxLoadFixture(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_id: Literal["coax-load-study-v1"]
    characteristic_ohm: Literal[50]
    load_ohm: Literal[75]
    expected_gamma: _FiniteSample
    expected_delay_ns: _FiniteSample
    meshes: dict[_CoaxMesh, CoaxLoadTrace]

    @model_validator(mode="after")
    def check_fixture(self) -> "CoaxLoadFixture":
        if self.meshes.keys() != {"2mm", "4mm"}:
            raise ValueError("Unexpected meshes in the coaxial load study.")
        if self.expected_gamma != 0.2 or abs(self.expected_delay_ns - _COAX_LOAD_ROUND_TRIP_NS) > 1e-9:
            raise ValueError("Unexpected analytical reference in the coaxial load study.")
        return self


class CoaxLoadStudyResult(CoaxLoadFixture):
    solver_version: Annotated[str, Field(pattern=r"\Aantennalab-fdtd/[0-9]+\.[0-9]+\.[0-9]+\z")]


class CoaxOpenEMSLoadResult(CoaxLoadFixture):
    engine_version: Annotated[str, Field(max_length=80)]

    @model_validator(mode="after")
    def check_version(self) -> "CoaxOpenEMSLoadResult":
        if not coax_openems._VERSION.fullmatch(self.engine_version):
            raise ValueError("Unexpected openEMS engine version in the coaxial load study.")
        return self


class CoaxOpenEMSResult(BaseModel):
    mesh: _CoaxMesh
    engine_version: str
    touchstone: str
    field: CoaxOpenEMSField | None = None


class CavityVolume(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x_mm: _CavityAxis
    y_mm: _CavityAxis
    z_mm: _CavityAxis
    time_ns: _FiniteSample
    electric_v_m: Annotated[
        list[_CavityFieldMagnitude], Field(min_length=_CAVITY_MIN_AXIS_SAMPLES**3, max_length=_CAVITY_MAX_AXIS_SAMPLES**3)
    ]

    def check_snapshot(self, dimensions_mm: tuple[int, int, int], time_ns: float, max_field_v_m: float) -> None:
        axes = (self.x_mm, self.y_mm, self.z_mm)
        if any(axis != list(range(0, dimension + 1, _CAVITY_VOLUME_STEP_MM))
               for axis, dimension in zip(axes, dimensions_mm)):
            raise ValueError("Unexpected volume coordinates in the closed-cavity study.")
        if (abs(self.time_ns - time_ns) > 1e-9 or len(self.electric_v_m) != math.prod(map(len, axes))
                or not 0 < max(self.electric_v_m) <= max_field_v_m):
            raise ValueError("Unexpected snapshot in the closed-cavity study.")


class CavityMeshResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    frequency_hz: _FiniteSample
    time_ns: _CavityTimeAxis
    probe_ey_v_m: Annotated[list[_CavitySignedField], Field(min_length=_CAVITY_TRACE_SAMPLES, max_length=_CAVITY_TRACE_SAMPLES)]
    volume: CavityVolume

    @model_validator(mode="after")
    def check_probe(self) -> "CavityMeshResult":
        if any(abs(time_ns - index * 0.02) > 1e-9 for index, time_ns in enumerate(self.time_ns)):
            raise ValueError("Unexpected probe times in the closed-cavity study.")
        if not any(self.probe_ey_v_m):
            raise ValueError("The closed-cavity study has no probe signal.")
        return self


class CavityStudy(BaseModel):
    model_config = ConfigDict(extra="forbid")
    solver_version: Annotated[str, Field(pattern=r"\Aantennalab-fdtd/[0-9]+\.[0-9]+\.[0-9]+\z")]
    expected_frequency_hz: _FiniteSample
    meshes: dict[Literal["8mm", "4mm"], CavityMeshResult]

    def check_fixture(
        self, dimensions_mm: tuple[int, int, int], time_ns: float, *, max_field_v_m: float = _BOX_CAVITY_FIELD_LIMIT,
    ) -> None:
        if self.meshes.keys() != {"8mm", "4mm"}:
            raise ValueError("Unexpected mesh in the closed-cavity study.")
        for result in self.meshes.values():
            if any(abs(sample) > max_field_v_m for sample in result.probe_ey_v_m):
                raise ValueError("Unexpected probe amplitude in the closed-cavity study.")
            result.volume.check_snapshot(dimensions_mm, time_ns, max_field_v_m)


class ClosedCavityStudyResult(CavityStudy):
    model_id: Literal["closed-cavity-te101-v1"]
    dimensions_mm: tuple[Literal[120], Literal[80], Literal[160]]

    @model_validator(mode="after")
    def check_study(self) -> "ClosedCavityStudyResult":
        analytical_frequency = C * math.hypot(1 / 0.12, 1 / 0.16) / 2
        if abs(self.expected_frequency_hz - analytical_frequency) > 1:
            raise ValueError("Unexpected analytical reference in the closed-cavity study.")
        if any(not 1e9 <= result.frequency_hz <= 2e9 for result in self.meshes.values()):
            raise ValueError("Unexpected computed frequency in the closed-cavity study.")
        self.check_fixture(self.dimensions_mm, 2.56)
        return self


class ClosedLCavityMeshResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    frequency_hz: Annotated[_FiniteSample, Field(ge=2e9, le=3.1e9)]
    volume: CavityVolume


class ClosedLCavityStudyResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_id: Literal["closed-l-reference-tm1-v1"]
    solver_version: Annotated[str, Field(pattern=r"\Aantennalab-fdtd/[0-9]+\.[0-9]+\.[0-9]+\z")]
    dimensions_mm: tuple[Literal[128], Literal[112], Literal[128]]
    meshes: dict[Literal["8mm", "4mm"], ClosedLCavityMeshResult]

    @model_validator(mode="after")
    def check_study(self) -> "ClosedLCavityStudyResult":
        if self.meshes.keys() != {"8mm", "4mm"}:
            raise ValueError("Unexpected mesh in the closed L-shaped cavity study.")
        for result in self.meshes.values():
            volume = result.volume
            volume.check_snapshot(self.dimensions_mm, 0, max_field_v_m=1 + 1e-9)
            if volume.time_ns != 0 or max(volume.electric_v_m) < 1 - 1e-9:
                raise ValueError("Unexpected normalized mode in the closed L-shaped cavity study.")
            y_count, z_count = len(volume.y_mm), len(volume.z_mm)
            if any(volume.electric_v_m[(x_index * y_count + y_index) * z_count + z_index] != 0
                   for x_index, x_mm in enumerate(volume.x_mm) if x_mm > 64
                   for y_index in range(y_count)
                   for z_index, z_mm in enumerate(volume.z_mm) if z_mm > 72):
                raise ValueError("Unexpected field outside the closed L-shaped cavity.")
        return self


class CavityWorkbenchResult(CavityStudy):
    model_id: Literal["closed-lab-box-te101-v1"]
    dimensions_mm: tuple[_WorkbenchDimension, _WorkbenchDimension, _WorkbenchDimension]

    @model_validator(mode="after")
    def check_study(self) -> "CavityWorkbenchResult":
        x_mm, _, z_mm = self.dimensions_mm
        analytical_frequency = C * math.hypot(1000 / x_mm, 1000 / z_mm) / 2
        if abs(self.expected_frequency_hz - analytical_frequency) > 1:
            raise ValueError("Unexpected analytical reference in the cavity workbench.")
        if any(abs(result.frequency_hz - analytical_frequency) > analytical_frequency * 0.02
               for result in self.meshes.values()):
            raise ValueError("Unexpected computed frequency in the cavity workbench.")
        self.check_fixture(self.dimensions_mm, 4e9 / analytical_frequency)
        return self


def _round_cavity_frequency_hz(outer_radius_mm: int, inner_radius_mm: int) -> float:
    from scipy.optimize import brentq
    from scipy.special import j0, y0

    if inner_radius_mm == 0:
        radial_root = brentq(j0, 2.0, 3.0)
    else:
        ratio = inner_radius_mm / outer_radius_mm

        def determinant(root):
            return j0(root * ratio) * y0(root) - y0(root * ratio) * j0(root)

        # The first annular root lies between the cylinder's first root and
        # the one-dimensional Dirichlet half wave across the radial clearance.
        radial_root = brentq(determinant, 2.0, math.pi / (1 - ratio))
    return C * radial_root / (2 * math.pi * (outer_radius_mm / 1000))


class RoundCavityWorkbenchResult(CavityStudy):
    model_id: Literal["closed-lab-cylinder-tm010-v1", "closed-lab-annular-tm010-v1"]
    outer_radius_mm: _RoundOuterRadius
    inner_radius_mm: _RoundInnerRadius
    probe_radius_mm: Annotated[int, Field(strict=True, ge=0, le=80, multiple_of=4)]
    dimensions_mm: tuple[_WorkbenchDimension, _WorkbenchDimension, _WorkbenchDimension]

    @model_validator(mode="after")
    def check_study(self) -> "RoundCavityWorkbenchResult":
        outer, inner = self.outer_radius_mm, self.inner_radius_mm
        _check_round_cavity_radii(outer, inner)
        expected_model = "closed-lab-annular-tm010-v1" if inner else "closed-lab-cylinder-tm010-v1"
        expected_probe = (outer + inner) // 2 if inner else 0
        if (self.model_id != expected_model or self.probe_radius_mm != expected_probe
                or self.dimensions_mm[::2] != (2 * outer, 2 * outer)):
            raise ValueError("Unexpected geometry or probe in the round-cavity workbench.")
        analytical_frequency = _round_cavity_frequency_hz(outer, inner)
        if abs(self.expected_frequency_hz / analytical_frequency - 1) > 1e-6:
            raise ValueError("Unexpected analytical reference in the round-cavity workbench.")
        if any(abs(result.frequency_hz / analytical_frequency - 1) > 0.05 for result in self.meshes.values()):
            raise ValueError("Unexpected computed frequency in the round-cavity workbench.")
        self.check_fixture(
            self.dimensions_mm, 4e9 / self.expected_frequency_hz, max_field_v_m=_ROUND_CAVITY_FIELD_LIMIT,
        )
        return self


class WiredRFStudyResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_id: Literal["wired-rf-chain-v1"]
    solver_version: Annotated[str, Field(pattern=r"\Aantennalab-fdtd/[0-9]+\.[0-9]+\.[0-9]+\z")]
    reference_ohm: Literal[50]
    coax_mesh: Literal["2mm"]
    resistors_ohm: tuple[_Resistance, _Resistance, _Resistance]
    tolerance_pct: _TolerancePercent
    frequency_hz: Annotated[list[int], Field(min_length=_WIRED_RF_SWEEP_LENGTH, max_length=_WIRED_RF_SWEEP_LENGTH)]
    pad_s: tuple[_FiniteSample, _FiniteSample, _FiniteSample, _FiniteSample]
    s11: _ComplexSweep
    s21: _ComplexSweep
    s12: _ComplexSweep
    s22: _ComplexSweep
    s21_min_db: _EnvelopeSweep
    s21_max_db: _EnvelopeSweep

    @model_validator(mode="after")
    def check_sweep(self) -> "WiredRFStudyResult":
        if self.frequency_hz != list(_COAX_FREQUENCY_HZ) or not all(abs(value) <= 1 for value in self.pad_s):
            raise ValueError("Unexpected frequency sweep or pad values in the wired RF study.")
        if any(math.hypot(real, imag) > 1.002 for sweep in (self.s11, self.s21, self.s12, self.s22) for real, imag in sweep):
            raise ValueError("Unexpected S-parameters in the wired RF study.")
        for (real, imag), lower, upper in zip(self.s21, self.s21_min_db, self.s21_max_db):
            magnitude = math.hypot(real, imag)
            if not magnitude or not -300 <= lower <= upper <= 0.02:
                raise ValueError("Unexpected tolerance envelope in the wired RF study.")
            nominal_db = 20 * math.log10(magnitude)
            if not lower - 1e-8 <= nominal_db <= upper + 1e-8:
                raise ValueError("Nominal S21 is outside the wired RF study tolerance envelope.")
        return self


class Trace(BaseModel):
    time_ns: list[float]
    electric_field: list[float]
    reference_field: list[float]
    max_error_v_per_m: float
    solver_version: str
    elapsed_seconds: float


class Job(BaseModel):
    state: _JobState
    error: _JobError | None = None
    result: Trace | None = None


def _find_solver() -> Path | None:
    name = "antennalab-fdtd.exe" if sys.platform == "win32" else "antennalab-fdtd"
    for directory in (_SOLVER_DIR, _SOLVER_DIR / "target" / "release"):
        executable = directory / name
        if executable.is_file():
            return executable
    return None


def _parse_trace(raw: bytes, duration: float) -> Trace:
    if len(raw) > 32_768:
        raise ValueError("Unexpected size for the FDTD trace.")
    header, _, data = raw.partition(b"\n")
    version = header.strip()
    if not _VERSION.fullmatch(version):
        raise ValueError("Unexpected FDTD result format.")

    times, field, reference = [], [], []
    for row in data.splitlines():
        time_s, electric = map(float, row.split(b","))
        if (not math.isfinite(electric) or not 0 <= time_s <= 6e-9
                or (times and time_s * 1e9 <= times[-1])):
            raise ValueError("Invalid FDTD sample.")
        times.append(time_s * 1e9)
        field.append(electric)
        # The Gaussian begins 1 m from the probe, with a standard deviation of 8 cm.
        reference.append(math.exp(-0.5 * ((1.0 - C * time_s) / 0.08) ** 2))
    if len(times) < 2 or not any(field):
        raise ValueError("The FDTD trace has no usable samples.")

    return Trace(
        time_ns=times, electric_field=field, reference_field=reference,
        max_error_v_per_m=max(abs(actual - expected) for actual, expected in zip(field, reference)),
        solver_version=version.decode("ascii"), elapsed_seconds=duration,
    )


def _parse_coax(raw: bytes, mesh: _CoaxMesh) -> CoaxResult:
    if len(raw) > 32_768:
        raise ValueError("Unexpected size for the coaxial line result.")
    lines = raw.splitlines()
    if len(lines) != len(_COAX_FREQUENCY_HZ) + 1 or not _VERSION.fullmatch(lines[0]):
        raise ValueError("Unexpected coaxial line solver output format.")

    s11, s21, s12, s22 = [], [], [], []
    for expected_hz, line in zip(_COAX_FREQUENCY_HZ, lines[1:], strict=True):
        frequency_hz, r11, i11, r21, i21, r12, i12, r22, i22 = map(float, line.split(b","))
        # Allow the small numerical error of the lossless simulation around |S| = 1.
        if frequency_hz != expected_hz or not all(
            math.hypot(real, imag) <= 1.002 for real, imag in (
                (r11, i11), (r21, i21), (r12, i12), (r22, i22),
            )
        ):
            raise ValueError("Invalid sample in the coaxial line result.")
        s11.append((r11, i11))
        s21.append((r21, i21))
        s12.append((r12, i12))
        s22.append((r22, i22))

    return CoaxResult(
        mesh=mesh, solver_version=lines[0].decode("ascii"), frequency_hz=list(_COAX_FREQUENCY_HZ),
        s11=s11, s21=s21, s12=s12, s22=s22,
    )


def _parse_coax_rust_field(raw: bytes, mesh: _CoaxMesh) -> CoaxRustFieldResult:
    if len(raw) > _COAX_FIELD_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the coaxial field result.")
    sweep, _, payload = raw.removesuffix(b"\n").rpartition(b"\n")
    result = _parse_coax(sweep, mesh)
    field = json.loads(payload)
    coax_openems._validate_field(field, mesh)
    return CoaxRustFieldResult(**result.model_dump(), field=field)


def _parse_coax_load_study(raw: bytes) -> CoaxLoadStudyResult:
    if len(raw) > _COAX_LOAD_STUDY_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the coaxial load study.")
    return CoaxLoadStudyResult.model_validate_json(raw)


def _parse_closed_cavity_study(raw: bytes) -> ClosedCavityStudyResult:
    if len(raw) > _CLOSED_CAVITY_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the closed-cavity study.")
    return ClosedCavityStudyResult.model_validate_json(raw)


def _parse_closed_l_cavity_study(raw: bytes) -> ClosedLCavityStudyResult:
    if len(raw) > _CLOSED_CAVITY_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the closed L-shaped cavity study.")
    return ClosedLCavityStudyResult.model_validate_json(raw)


def _parse_cavity_workbench(raw: bytes, inputs: CavityWorkbenchInputs) -> CavityWorkbenchResult:
    if len(raw) > _CAVITY_WORKBENCH_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the cavity workbench.")
    result = CavityWorkbenchResult.model_validate_json(raw)
    if result.dimensions_mm != (inputs.x_mm, inputs.y_mm, inputs.z_mm):
        raise ValueError("Unexpected dimensions in the cavity workbench result.")
    return result


def _parse_round_cavity_workbench(raw: bytes, inputs: RoundCavityWorkbenchInputs) -> RoundCavityWorkbenchResult:
    if len(raw) > _CAVITY_WORKBENCH_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the round-cavity workbench.")
    result = RoundCavityWorkbenchResult.model_validate_json(raw)
    if (result.outer_radius_mm, result.inner_radius_mm, result.dimensions_mm[1]) != (
        inputs.outer_radius_mm, inputs.inner_radius_mm, inputs.height_mm,
    ):
        raise ValueError("Unexpected dimensions in the round-cavity workbench result.")
    return result


def _parse_wired_rf_study(raw: bytes, inputs: WiredRFInputs) -> WiredRFStudyResult:
    if len(raw) > _WIRED_RF_OUTPUT_LIMIT:
        raise ValueError("Unexpected size for the wired RF study.")
    result = WiredRFStudyResult.model_validate_json(raw)
    if result.resistors_ohm != (inputs.left_ohm, inputs.shunt_ohm, inputs.right_ohm) or result.tolerance_pct != inputs.tolerance_pct:
        raise ValueError("Unexpected input values in the wired RF study result.")
    return result


class SimulationSession:
    """Own at most one local solver process and its most recent result."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._cancelled = Event()
        self._worker: Thread | None = None
        self._job: Job | None = None

    def status(self) -> dict:
        with self._lock:
            return {"available": _find_solver() is not None, "job": self._job}

    def start(self) -> Job:
        with self._lock:
            if self._job and self._job.state in ("running", "cancelling"):
                raise HTTPException(status_code=409, detail="A simulation is already running.")
            executable = _find_solver()
            if executable is None:
                raise HTTPException(status_code=503, detail="The AntennaLab FDTD engine is missing.")

            self._cancelled.clear()
            self._job = Job(state="running")
            self._worker = Thread(target=self._run, args=(executable,), daemon=True)
            self._worker.start()
            return self._job

    def cancel(self) -> Job:
        with self._lock:
            if self._job is None:
                raise HTTPException(status_code=409, detail="There is no simulation to cancel.")
            if self._job.state == "running":
                self._cancelled.set()
                self._job = Job(state="cancelling")
            return self._job

    def close(self) -> None:
        with self._lock:
            self._cancelled.set()
            worker = self._worker
        if worker is not None:
            worker.join(timeout=3)

    def _run(self, executable: Path) -> None:
        try:
            job = self._solve(executable)
        except OSError:
            _LOG.exception("Could not run the AntennaLab FDTD engine")
            job = Job(state="failed", error="solver_failed")
        with self._lock:
            self._job = Job(state="cancelled") if self._cancelled.is_set() else job

    def _solve(self, executable: Path) -> Job:
        start = monotonic()
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        with subprocess.Popen(
            [str(executable)], cwd=executable.parent, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=flags,
        ) as process:
            try:
                while True:
                    if self._cancelled.is_set():
                        return Job(state="cancelled")
                    if monotonic() - start > _TIMEOUT:
                        return Job(state="failed", error="timed_out")
                    try:
                        output, _ = process.communicate(timeout=0.05)
                        break
                    except subprocess.TimeoutExpired:
                        continue
            finally:
                if process.poll() is None:
                    process.kill()
                    process.communicate()

        if process.returncode != 0:
            return Job(state="failed", error="solver_failed")
        try:
            return Job(state="completed", result=_parse_trace(output, monotonic() - start))
        except ValueError:
            _LOG.exception("Could not read the AntennaLab FDTD trace")
            return Job(state="failed", error="invalid_output")


def create_router(session: SimulationSession) -> APIRouter:
    router = APIRouter(prefix="/api/simulations")
    calculation_lock = Lock()
    openems_lock = Lock()
    router.add_api_route("/status", session.status, methods=["GET"])

    def run_fixed_model(arguments: list[str], failure_detail: str) -> bytes:
        executable = _find_solver()
        if executable is None:
            raise HTTPException(status_code=503, detail="The AntennaLab solver is missing.")
        if not calculation_lock.acquire(blocking=False):
            raise HTTPException(status_code=409, detail="A local calculation is already running.")
        try:
            return subprocess.check_output(
                [str(executable), *arguments], cwd=executable.parent,
                stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                timeout=5,
            )
        except (OSError, subprocess.SubprocessError) as error:
            _LOG.exception("Could not run the local solver")
            raise HTTPException(status_code=502, detail=failure_detail) from error
        finally:
            calculation_lock.release()

    @router.post("/run", status_code=202)
    def run(_request: EmptyRequest) -> Job:
        return session.start()

    @router.post("/cancel")
    def cancel(_request: EmptyRequest) -> Job:
        return session.cancel()

    @router.post("/resistive-attenuator")
    def run_attenuator(inputs: AttenuatorInputs) -> AttenuatorResult:
        failure_detail = "The attenuator calculation failed."
        raw = run_fixed_model(
            ["--resistive-attenuator", str(inputs.left_ohm), str(inputs.shunt_ohm), str(inputs.right_ohm)],
            failure_detail,
        )
        try:
            if len(raw) > 1024:
                raise ValueError("An attenuator response should contain only one set of parameters.")
            version, values = raw.splitlines()
            if not _VERSION.fullmatch(version):
                raise ValueError("Unexpected attenuator solver output format.")
            s11, s21, s12, s22 = map(float, values.split(b","))
            if not all(-1 <= value <= 1 for value in (s11, s21, s12, s22)):
                raise ValueError("Invalid S-parameter in the attenuator response.")
            return AttenuatorResult(
                solver_version=version.decode("ascii"), s11=(s11, 0), s21=(s21, 0),
                s12=(s12, 0), s22=(s22, 0),
            )
        except ValueError as error:
            _LOG.exception("Could not run the AntennaLab attenuator model")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/coax-through")
    def run_coax(inputs: CoaxInputs) -> CoaxResult:
        failure_detail = "The coaxial line calculation failed."
        raw = run_fixed_model(["--coax-through", inputs.mesh], failure_detail)
        try:
            return _parse_coax(raw, inputs.mesh)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab coaxial line result")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/coax-rust-field")
    def run_coax_rust_field(inputs: CoaxInputs) -> CoaxRustFieldResult:
        failure_detail = (
            "The local Rust coaxial field calculation failed. Check that the desktop solver is up to date."
        )
        raw = run_fixed_model(["--coax-rust-field", inputs.mesh], failure_detail)
        try:
            return _parse_coax_rust_field(raw, inputs.mesh)
        except (ValueError, RecursionError) as error:
            _LOG.exception("Could not read the AntennaLab coaxial field result")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/coax-load-study")
    def run_coax_load_study(_request: EmptyRequest) -> CoaxLoadStudyResult:
        failure_detail = "The coaxial load study failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(["--coax-load-study"], failure_detail)
        try:
            return _parse_coax_load_study(raw)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab coaxial load study")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/closed-cavity-study")
    def run_closed_cavity_study(_request: EmptyRequest) -> ClosedCavityStudyResult:
        failure_detail = "The closed-cavity study failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(["--closed-cavity-study"], failure_detail)
        try:
            return _parse_closed_cavity_study(raw)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab closed-cavity study")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/closed-l-cavity-study")
    def run_closed_l_cavity_study(_request: EmptyRequest) -> ClosedLCavityStudyResult:
        failure_detail = "The closed L-shaped cavity study failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(["--closed-l-cavity-study"], failure_detail)
        try:
            return _parse_closed_l_cavity_study(raw)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab closed L-shaped cavity study")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/cavity-workbench")
    def run_cavity_workbench(inputs: CavityWorkbenchInputs) -> CavityWorkbenchResult:
        failure_detail = "The cavity workbench failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(["--cavity-workbench", str(inputs.x_mm), str(inputs.y_mm), str(inputs.z_mm)], failure_detail)
        try:
            return _parse_cavity_workbench(raw, inputs)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab cavity workbench result")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/round-cavity-workbench")
    def run_round_cavity_workbench(inputs: RoundCavityWorkbenchInputs) -> RoundCavityWorkbenchResult:
        failure_detail = "The round-cavity workbench failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(
            ["--round-cavity-workbench", str(inputs.outer_radius_mm), str(inputs.inner_radius_mm), str(inputs.height_mm)],
            failure_detail,
        )
        try:
            return _parse_round_cavity_workbench(raw, inputs)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab round-cavity workbench result")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.post("/wired-rf-study")
    def run_wired_rf_study(inputs: WiredRFInputs) -> WiredRFStudyResult:
        failure_detail = "The wired RF study failed. Check that the desktop solver is up to date."
        raw = run_fixed_model(
            ["--wired-rf-study", str(inputs.left_ohm), str(inputs.shunt_ohm), str(inputs.right_ohm), str(inputs.tolerance_pct)],
            failure_detail,
        )
        try:
            return _parse_wired_rf_study(raw, inputs)
        except ValueError as error:
            _LOG.exception("Could not read the AntennaLab wired RF study")
            raise HTTPException(status_code=502, detail=failure_detail) from error

    @router.get("/coax-openems")
    def openems_status() -> dict[str, bool]:
        return {"available": coax_openems.available()}

    @router.get("/coax-load-openems")
    def openems_load_status() -> dict[str, bool]:
        return {"available": coax_openems.load_available()}

    def run_openems_reference(run):
        if not openems_lock.acquire(blocking=False):
            raise HTTPException(status_code=409, detail="An openEMS reference run is already running.")
        try:
            return run()
        except coax_openems.OpenEMSUnavailable as error:
            raise HTTPException(status_code=503, detail="The local openEMS image is unavailable.") from error
        except subprocess.TimeoutExpired as error:
            raise HTTPException(status_code=504, detail="The openEMS reference timed out.") from error
        except (OSError, subprocess.SubprocessError, ValueError, RecursionError) as error:
            _LOG.exception("Could not run the fixed openEMS coaxial reference")
            raise HTTPException(status_code=502, detail="The openEMS reference calculation failed.") from error
        finally:
            openems_lock.release()

    @router.post("/coax-openems", response_model_exclude_none=True)
    def run_openems(inputs: CoaxInputs) -> CoaxOpenEMSResult:
        return run_openems_reference(lambda: CoaxOpenEMSResult(**coax_openems.run_reference(inputs.mesh)))

    @router.post("/coax-load-openems")
    def run_openems_load(_request: EmptyRequest) -> CoaxOpenEMSLoadResult:
        return run_openems_reference(lambda: CoaxOpenEMSLoadResult.model_validate(coax_openems.run_load_reference()))

    return router
