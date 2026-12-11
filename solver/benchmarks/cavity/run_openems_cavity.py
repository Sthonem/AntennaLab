"""Measure the TE101 resonance in a fixed closed vacuum cavity with openEMS."""

import argparse
import json
import math
from pathlib import Path

import numpy as np

LIGHT_SPEED_M_S = 299_792_458.0
DIMENSIONS_MM = (120, 80, 160)
DIMENSIONS_M = np.array(DIMENSIONS_MM) * 1e-3
PROBE_M = (0.056, 0.040, 0.080)
MESHES_MM = (8, 4)
COURANT = 0.4
SOURCE_CENTER_S = 1.25e-9
SOURCE_SIGMA_S = 0.18e-9
FIT_START_S = 3.0e-9
DURATION_S = 21e-9
REFERENCE_HZ = 0.5 * LIGHT_SPEED_M_S * math.hypot(
    1 / DIMENSIONS_M[0], 1 / DIMENSIONS_M[2],
)


def estimate_frequency(time_s, signal):
    """Fit positive zero crossings after the transient excitation has ended."""
    free = time_s >= FIT_START_S
    time_s = time_s[free]
    signal = signal[free]
    rms = float(np.sqrt(np.mean(signal**2)))
    if rms < 1e-6:
        raise ValueError("The fixed cavity electric probe is effectively silent.")

    crossings = np.flatnonzero((signal[:-1] <= 0) & (signal[1:] > 0))
    if len(crossings) < 20:
        raise ValueError("Insufficient positive zero crossings in the cavity trace.")
    start = signal[crossings]
    end = signal[crossings + 1]
    times_ns = time_s[crossings] * 1e9
    times_ns -= start / (end - start) * (time_s[crossings + 1] - time_s[crossings]) * 1e9
    period_ns = float(np.polyfit(np.arange(len(crossings)), times_ns, 1)[0])
    if period_ns <= 0:
        raise ValueError("The cavity trace has an invalid period.")
    resonance_hz = 1e9 / period_ns
    phase = time_s * (2 * np.pi * resonance_hz)
    design = np.column_stack((np.sin(phase), np.cos(phase), np.ones_like(phase)))
    coefficients = np.linalg.lstsq(design, signal, rcond=None)[0]
    residual = float(np.sqrt(np.mean((signal - design @ coefficients)**2)) / rms)
    if abs(resonance_hz / REFERENCE_HZ - 1) > 0.01 or residual > 0.02:
        raise ValueError("The fixed cavity trace did not match the expected single resonance.")
    return resonance_hz, residual, int(len(crossings))


def run_fixture(step_mm, output):
    from CSXCAD import ContinuousStructure
    from openEMS import openEMS

    dt_s = COURANT * step_mm * 1e-3 / LIGHT_SPEED_M_S
    steps = math.floor(DURATION_S / dt_s)
    simulation = openEMS(NrTS=steps, EndCriteria=0, TimeStep=dt_s, TimeStepMethod=1,
                         OverSampling=64)
    simulation.SetBoundaryCond(["PEC"] * 6)
    simulation.SetCustomExcite(
        f"exp(-0.5*((t-{SOURCE_CENTER_S:.17g})/{SOURCE_SIGMA_S:.17g})^2)", 3e9, 3e9,
    )

    structure = ContinuousStructure()
    simulation.SetCSX(structure)
    grid = structure.GetGrid()
    grid.SetDeltaUnit(1)
    for axis, length_m, length_mm in zip("xyz", DIMENSIONS_M, DIMENSIONS_MM, strict=True):
        grid.SetLines(axis, np.linspace(0, length_m, length_mm // step_mm + 1))

    # A finite-duration soft excitation uses the analytical mode's spatial
    # shape. The measured frequency comes from the subsequent free oscillation.
    source = structure.AddExcitation("te101_soft_ey", exc_type=0, exc_val=[0, 1, 0])
    kx, kz = np.pi / DIMENSIONS_M[[0, 2]]
    source.SetWeightFunction(["0", f"sin({kx:.17g}*x)*sin({kz:.17g}*z)", "0"])
    source.AddBox([0, 0, 0], DIMENSIONS_M.tolist())
    probe = structure.AddProbe("center_ey", p_type=2)
    probe.AddBox(PROBE_M, PROBE_M)

    output.mkdir()
    code = simulation.Run(str(output), verbose=2, numThreads=1, showProbeDiscretization=True)
    if code not in (None, 0):
        raise RuntimeError(f"openEMS returned {code} for the {step_mm} mm mesh.")
    data = np.loadtxt(output / "center_ey", comments="%", ndmin=2)
    expected_time = np.arange(steps + 1) * dt_s
    if (data.shape != (len(expected_time), 4) or not np.isfinite(data).all()
            or not np.allclose(data[:, 0], expected_time, atol=1e-19, rtol=0)):
        raise ValueError(f"Invalid time or field samples for the {step_mm} mm mesh.")

    frequency_hz, residual, crossings = estimate_frequency(data[:, 0], data[:, 2])
    return {
        "frequency_hz": frequency_hz,
        "signal_fit_relative_rms": residual,
        "positive_crossings": crossings,
        "time_step_s": dt_s,
    }


def run_reference(output):
    from openEMS import __version__

    result = {
        "model_id": "closed-cavity-te101-v1",
        "engine_version": __version__,
        "dimensions_mm": list(DIMENSIONS_MM),
        "expected_frequency_hz": REFERENCE_HZ,
        "meshes": {f"{step_mm}mm": run_fixture(step_mm, output / f"{step_mm}mm")
                   for step_mm in MESHES_MM},
    }
    errors = [abs(result["meshes"][f"{step_mm}mm"]["frequency_hz"] - REFERENCE_HZ)
              for step_mm in MESHES_MM]
    if errors[1] >= errors[0]:
        raise ValueError("Expected the finer mesh to reduce the fixed cavity resonance error.")
    (output / "result.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n",
                                        encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("/output"))
    args = parser.parse_args()
    run_reference(args.output.resolve())
