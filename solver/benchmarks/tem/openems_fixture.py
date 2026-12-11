"""Fixed vacuum TEM pulse benchmark for openEMS 0.37.0."""

import argparse
import json
import math
from pathlib import Path

import numpy as np

LIGHT_SPEED = 299_792_458.0
GUIDE_LENGTH = 4.0
TRANSVERSE_HALF_WIDTH = 0.02
SOURCE_Z = 0.5
NEAR_Z = 1.0
FAR_Z = 2.0
COURANT = 0.50
SIGMA_SECONDS = 0.08 / LIGHT_SPEED
CENTER_SECONDS = 4 * SIGMA_SECONDS
DURATION_SECONDS = 7e-9
PROBES = (("Ey_source_z0p5", SOURCE_Z), ("Ey_near_z1", NEAR_Z), ("Ey_far_z2", FAR_Z))


def read_electric_probe(path, expected_time):
    with path.open(encoding="utf-8") as probe:
        for line in probe:
            if line.split() == ["%", "t/s", "Ex/(V/m)", "Ey/(V/m)", "Ez/(V/m)"]:
                break
        else:
            raise ValueError(f"Missing time-domain electric field header in {path.name}")
        data = np.loadtxt(probe, comments="%", ndmin=2)
    if data.shape != (expected_time.size, 4) or not np.isfinite(data).all():
        raise ValueError(f"Unexpected sample count, column count, or nonfinite data in {path.name}")
    if not np.allclose(data[:, 0], expected_time, atol=1e-19, rtol=0):
        raise ValueError(f"{path.name} was not sampled on the requested timestep grid")
    return data


def run(dz, output):
    from CSXCAD import ContinuousStructure
    from openEMS import __version__, openEMS

    dt = COURANT * dz / LIGHT_SPEED
    steps = math.floor(DURATION_SECONDS / dt)
    sol = openEMS(NrTS=steps, EndCriteria=0, TimeStep=dt, TimeStepMethod=1, OverSampling=256)
    sol.SetBoundaryCond(["PMC", "PMC", "PEC", "PEC", "PEC", "PEC"])

    # The custom electric signal uses step n inside the update ending at n+1.
    # Advance its argument one step so the hard source equals g(t) after update.
    gaussian = f"exp(-0.5*((t+{dt:.17g}-{CENTER_SECONDS:.17g})/{SIGMA_SECONDS:.17g})^2)"
    sol.SetCustomExcite(gaussian, 3e9, 3e9)

    structure = ContinuousStructure()
    sol.SetCSX(structure)
    grid = structure.GetGrid()
    grid.SetDeltaUnit(1)
    transverse = np.linspace(-TRANSVERSE_HALF_WIDTH, TRANSVERSE_HALF_WIDTH, 5)
    grid.SetLines("x", transverse)
    grid.SetLines("y", transverse)
    grid.SetLines("z", np.linspace(0, GUIDE_LENGTH, round(GUIDE_LENGTH / dz) + 1))
    half = TRANSVERSE_HALF_WIDTH
    source = structure.AddExcitation("Gaussian_Ey", exc_type=1, exc_val=[0, 1, 0])
    source.AddBox([-half, -half, SOURCE_Z], [half, half, SOURCE_Z])
    for name, z in PROBES:
        probe = structure.AddProbe(name, p_type=2)
        probe.AddBox([0, 0, z], [0, 0, z])

    # Run creates several outputs with fixed names. Use a fresh directory.
    output.mkdir()
    code = sol.Run(str(output), verbose=2, numThreads=1, showProbeDiscretization=True)
    if code not in (None, 0):
        raise RuntimeError(f"openEMS setup returned {code}")

    expected_time = np.arange(steps + 1) * dt
    source_data, near_data, far_data = (
        read_electric_probe(output / name, expected_time) for name, _ in PROBES
    )
    probe_time = source_data[:, 0]
    for data in (near_data, far_data):
        if not np.array_equal(data[:, 0], probe_time):
            raise ValueError("The three probe timestamp arrays differ")
        if np.max(data[:, 2]) < 0.1:
            raise ValueError("Expected a positive Gaussian pulse at both propagation probes")
    imposed = np.exp(-0.5 * ((probe_time - CENTER_SECONDS) / SIGMA_SECONDS) ** 2)
    imposed[0] = 0
    source_error = float(np.max(np.abs(source_data[:, 2] - imposed)))
    if source_error >= 2e-5:
        raise ValueError(f"Hard-source timing/amplitude did not match g(t): {source_error:.6g} V/m")

    trace = np.column_stack((probe_time, source_data[:, 2], near_data[:, 2], far_data[:, 2]))
    np.savetxt(
        output / "trace.csv", trace, delimiter=",", fmt="%.17g",
        header="time_s,ey_source_v_m,ey_near_v_m,ey_far_v_m", comments="",
    )
    near_peak, far_peak = (
        float(data[np.argmax(data[:, 2]), 0]) for data in (near_data, far_data)
    )
    summary = {
        "openems_python_version": __version__,
        "guide_length_m": GUIDE_LENGTH,
        "transverse_half_width_m": TRANSVERSE_HALF_WIDTH,
        "source_z_m": SOURCE_Z,
        "near_probe_z_m": NEAR_Z,
        "far_probe_z_m": FAR_Z,
        "boundary_conditions_xyz": ["PMC", "PMC", "PEC", "PEC", "PEC", "PEC"],
        "dz_m": dz,
        "courant": COURANT,
        "requested_dt_s": dt,
        "recorded_first_t_s": float(probe_time[0]),
        "recorded_last_t_s": float(probe_time[-1]),
        "recorded_samples": int(probe_time.size),
        "requested_duration_s": DURATION_SECONDS,
        "gaussian_center_s": CENTER_SECONDS,
        "gaussian_sigma_s": SIGMA_SECONDS,
        "source_max_abs_error_v_m": source_error,
        "near_peak_s": near_peak,
        "far_peak_s": far_peak,
        "measured_peak_delay_s": far_peak - near_peak,
        "vacuum_transit_s": (FAR_Z - NEAR_Z) / LIGHT_SPEED,
    }
    (output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dz", type=float, choices=(0.005, 0.0025), required=True)
    parser.add_argument("--output", type=Path, required=True, help="new directory for probe output")
    args = parser.parse_args()
    run(args.dz, args.output.resolve())


if __name__ == "__main__":
    main()
