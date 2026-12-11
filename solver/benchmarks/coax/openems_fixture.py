"""Fixed air-filled 50-ohm coaxial through-line benchmark for openEMS 0.37.0."""

import argparse
import json
import math
from pathlib import Path

import numpy as np
from CSXCAD import ContinuousStructure
from openEMS import __version__, openEMS

LIGHT_SPEED_M_S = 299_792_458.0
REFERENCE_OHMS = 50.0
VACUUM_IMPEDANCE_OHMS = 376.730313668
INNER_RADIUS_M = 0.01
OUTER_RADIUS_M = INNER_RADIUS_M * math.exp(2 * math.pi * REFERENCE_OHMS / VACUUM_IMPEDANCE_OHMS)
LENGTH_M = 1.6
COURANT = 0.25
DURATION_S = 5e-9
PULSE_CENTER_S = 0.9e-9
PULSE_SIGMA_S = 0.16e-9
DRIVE_M = (0.4, 1.2)
PROBES_M = (0.64, 0.72, 0.88, 0.96)
PROBE_NAMES = ("v1_left", "v1_right", "v2_left", "v2_right")
MESHES = {"4mm": (0.004, 8, 4), "2mm": (0.002, 16, 8)}
FIELD_DUMP_NAME = "coax_Et"
FIELD_PHI_RAD = math.pi / 4
FIELD_Z_M = (0.68, 0.92)


def run(mesh, drive_port, output, *, capture_field=False):
    dz_m, radial_cells, azimuth_cells = MESHES[mesh]
    dt_s = COURANT * dz_m / LIGHT_SPEED_M_S
    steps = math.floor(DURATION_S / dt_s)
    sol = openEMS(CoordSystem=1, NrTS=steps, EndCriteria=0, TimeStep=dt_s,
                  TimeStepMethod=1, OverSampling=256)
    # Cylindrical PEC radial walls bound the coax. Two PMC symmetry planes
    # retain the azimuthally uniform TEM mode in one quadrant.
    sol.SetBoundaryCond(["PEC", "PEC", "PMC", "PMC", "PEC", "PEC"])
    # openEMS evaluates electric excitation one step before the voltage probe.
    sol.SetCustomExcite(
        f"exp(-0.5*((t+{dt_s:.17g}-{PULSE_CENTER_S:.17g})/{PULSE_SIGMA_S:.17g})^2)",
        3e9, 3e9,
    )
    structure = ContinuousStructure(CoordSystem=1)
    sol.SetCSX(structure)
    grid = structure.GetGrid()
    grid.SetDeltaUnit(1)
    grid.SetLines("r", np.linspace(INNER_RADIUS_M, OUTER_RADIUS_M, radial_cells + 1))
    grid.SetLines("a", np.linspace(0, np.pi / 2, azimuth_cells + 1))
    grid.SetLines("z", np.linspace(0, LENGTH_M, round(LENGTH_M / dz_m) + 1))

    source_z = DRIVE_M[drive_port - 1]
    source = structure.AddExcitation("tem_drive", exc_type=1, exc_val=[1, 0, 0])
    source.SetWeightFunction(["1/rho", "0", "0"])
    source.AddBox([INNER_RADIUS_M, 0, source_z], [OUTER_RADIUS_M, np.pi / 2, source_z])
    for name, z_m in zip(PROBE_NAMES, PROBES_M, strict=True):
        probe = structure.AddProbe(name, p_type=0)
        probe.AddBox([INNER_RADIUS_M, np.pi / 4, z_m], [OUTER_RADIUS_M, np.pi / 4, z_m])

    if capture_field:
        # Record one longitudinal cut through the air gap. Use node interpolation,
        # and keep 4 mm axial output spacing on both simulation meshes.
        dump = structure.AddDump(FIELD_DUMP_NAME, dump_type=0, file_type=1, dump_mode=1,
                                 sub_sampling=[1, 1, round(0.004 / dz_m)])
        dump.AddBox([INNER_RADIUS_M, FIELD_PHI_RAD, FIELD_Z_M[0]],
                    [OUTER_RADIUS_M, FIELD_PHI_RAD, FIELD_Z_M[1]])

    output.mkdir()
    code = sol.Run(str(output), verbose=2, numThreads=1, showProbeDiscretization=True)
    if code not in (None, 0):
        raise RuntimeError(f"openEMS setup returned {code}")
    expected_time = np.arange(steps + 1) * dt_s
    voltages = []
    for name in PROBE_NAMES:
        trace = np.loadtxt(output / name, comments="%", ndmin=2)
        if trace.shape != (len(expected_time), 2) or not np.isfinite(trace).all():
            raise ValueError(f"Invalid voltage data or sample count for {name}")
        if not np.allclose(trace[:, 0], expected_time, atol=1e-19, rtol=0):
            raise ValueError(f"Unexpected voltage probe timestamps for {name}")
        if np.max(np.abs(trace[:, 1])) < 0.1:
            raise ValueError(f"Missing coaxial pulse at {name}")
        voltages.append(trace[:, 1])
    np.savetxt(output / "trace.csv", np.column_stack((expected_time, *voltages)),
               delimiter=",", fmt="%.17g", header="time_s," + ",".join(PROBE_NAMES), comments="")
    summary = {
        "openems_python_version": __version__,
        "drive_port": drive_port,
        "dz_m": dz_m,
        "dt_s": dt_s,
        "radial_cells": radial_cells,
        "azimuth_cells": azimuth_cells,
        "sample_count": len(expected_time),
        "geometry_end_m": LENGTH_M,
        "inner_radius_m": INNER_RADIUS_M,
        "outer_radius_m": OUTER_RADIUS_M,
        "voltage_probe_m": PROBES_M,
        "source_m": source_z,
    }
    (output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mesh", choices=MESHES, required=True)
    parser.add_argument("--drive", choices=(1, 2), type=int, required=True)
    parser.add_argument("--output", type=Path, required=True, help="new directory for probe output")
    args = parser.parse_args()
    run(args.mesh, args.drive, args.output.resolve())
