"""Compare fixed 50 Ω and 75 Ω radial loads on a closed air coax in openEMS."""

import json
import math
from pathlib import Path

import numpy as np
from CSXCAD import ContinuousStructure
from openEMS import __version__, openEMS

from openems_fixture import (
    COURANT,
    INNER_RADIUS_M,
    LENGTH_M,
    LIGHT_SPEED_M_S,
    MESHES,
    OUTER_RADIUS_M,
    PULSE_CENTER_S,
    REFERENCE_OHMS,
)


LOAD_OHMS = 75.0
DRIVE_M = 0.40
PROBE_M = 0.92
PULSE_SIGMA_S = 0.048 / LIGHT_SPEED_M_S
DISPLAY_STEP_NS = 0.025
DISPLAY_TIMES_NS = np.arange(301) * DISPLAY_STEP_NS
EXPECTED_GAMMA = (LOAD_OHMS - REFERENCE_OHMS) / (LOAD_OHMS + REFERENCE_OHMS)
INCIDENT_TIME_NS = (PROBE_M - DRIVE_M) / LIGHT_SPEED_M_S * 1e9
EXPECTED_DELAY_NS = 2 * (LENGTH_M - PROBE_M) / LIGHT_SPEED_M_S * 1e9
PEAK_GATE_NS = 0.65
PROBE_NAME = "load_voltage"


def run_fixture(mesh, load_ohms, output):
    dz_m, radial_cells, azimuth_cells = MESHES[mesh]
    dt_s = COURANT * dz_m / LIGHT_SPEED_M_S
    steps = math.ceil((DISPLAY_TIMES_NS[-1] * 1e-9 + PULSE_CENTER_S) / dt_s)
    simulation = openEMS(CoordSystem=1, NrTS=steps, EndCriteria=0, TimeStep=dt_s,
                         TimeStepMethod=1, OverSampling=256)
    simulation.SetBoundaryCond(["PEC", "PEC", "PMC", "PMC", "PEC", "PEC"])
    # Start the time-domain Gaussian near zero. A fixed offset moves its
    # center to t=0 on the same display axis as Rust's initialized pulse.
    # openEMS samples the hard excitation one update before the probe.
    simulation.SetCustomExcite(
        f"exp(-0.5*((t+{dt_s:.17g}-{PULSE_CENTER_S:.17g})/{PULSE_SIGMA_S:.17g})^2)",
        3e9, 3e9,
    )

    structure = ContinuousStructure(CoordSystem=1)
    simulation.SetCSX(structure)
    grid = structure.GetGrid()
    grid.SetDeltaUnit(1)
    grid.SetLines("r", np.linspace(INNER_RADIUS_M, OUTER_RADIUS_M, radial_cells + 1))
    grid.SetLines("a", np.linspace(0, np.pi / 2, azimuth_cells + 1))
    grid.SetLines("z", np.linspace(0, LENGTH_M, round(LENGTH_M / dz_m) + 1))

    source = structure.AddExcitation("tem_drive", exc_type=1, exc_val=[1, 0, 0])
    radial_integral = math.log(OUTER_RADIUS_M / INNER_RADIUS_M)
    source.SetWeightFunction([f"1/({radial_integral:.17g}*rho)", "0", "0"])
    source.AddBox([INNER_RADIUS_M, 0, DRIVE_M], [OUTER_RADIUS_M, np.pi / 2, DRIVE_M])

    # A physical quadrant has one quarter of the full annulus conductance.
    # The lumped box discretizer sums all N+1 angular nodes when computing
    # its conductance, whereas the PMC-symmetric wedge has N effective
    # intervals. Correct that geometric count without using measured data.
    quadrant_resistance = 4 * load_ohms * azimuth_cells / (azimuth_cells + 1)
    resistor = structure.AddLumpedElement("radial_load", ny=0, R=quadrant_resistance, caps=False)
    resistor.AddBox([INNER_RADIUS_M, 0, LENGTH_M], [OUTER_RADIUS_M, np.pi / 2, LENGTH_M])
    probe = structure.AddProbe(PROBE_NAME, p_type=0)
    probe.AddBox([INNER_RADIUS_M, np.pi / 4, PROBE_M], [OUTER_RADIUS_M, np.pi / 4, PROBE_M])

    output.mkdir()
    code = simulation.Run(str(output), verbose=2, numThreads=1, showProbeDiscretization=True)
    if code not in (None, 0):
        raise RuntimeError(f"openEMS setup returned {code}")

    raw = np.loadtxt(output / PROBE_NAME, comments="%", ndmin=2)
    expected_times_s = np.arange(steps + 1) * dt_s
    if (raw.shape != (len(expected_times_s), 2) or not np.isfinite(raw).all()
            or not np.allclose(raw[:, 0], expected_times_s, atol=1e-19, rtol=0)):
        raise ValueError(f"Unexpected openEMS probe data for {mesh} and {load_ohms:g} Ω.")
    return raw[:, 1], dt_s


def peak(t_ns, voltage, center_ns):
    indices = np.flatnonzero(np.abs(t_ns - center_ns) <= PEAK_GATE_NS)
    local_index = int(np.argmax(voltage[indices]))
    if not 0 < local_index < len(indices) - 1:
        raise ValueError("The pulse peak is outside its expected time window.")
    index = indices[local_index]
    before, center, after = voltage[index - 1:index + 2]
    curvature = before - 2 * center + after
    if curvature >= 0 or center <= 0:
        raise ValueError("The pulse peak could not be located.")
    offset = (before - after) / (2 * curvature)
    return float(t_ns[index] + offset * (t_ns[1] - t_ns[0])), float(center - 0.25 * (before - after) * offset)


def compare_mesh(mesh, output):
    matched, dt_s = run_fixture(mesh, REFERENCE_OHMS, output / f"{mesh}-matched")
    loaded, _ = run_fixture(mesh, LOAD_OHMS, output / f"{mesh}-loaded")
    time_ns = (np.arange(len(matched)) * dt_s - PULSE_CENTER_S) * 1e9
    reflected = loaded - matched
    expected_return = INCIDENT_TIME_NS + EXPECTED_DELAY_NS
    incident_time, incident_peak = peak(time_ns, matched, INCIDENT_TIME_NS)
    reflected_time, reflected_peak = peak(time_ns, reflected, expected_return)
    return_gate = np.abs(time_ns - expected_return) <= PEAK_GATE_NS
    matched_residual = float(np.max(np.abs(matched[return_gate])))
    gamma = reflected_peak / incident_peak
    delay_ns = reflected_time - incident_time
    if (not 0.95 < incident_peak < 1.05 or matched_residual > 0.02
            or np.max(np.abs(reflected[time_ns < expected_return - PEAK_GATE_NS])) > 0.002
            or abs(gamma - EXPECTED_GAMMA) > 0.01 or abs(delay_ns - EXPECTED_DELAY_NS) > 0.03):
        raise ValueError(f"The openEMS load study failed its fixed-fixture checks on {mesh}.")

    # Both traces retain volt units. The late echo present in the matched
    # control remains visible; same-mesh subtraction removes it from the
    # returned 75 Ω difference trace.
    def display(trace):
        return np.interp(DISPLAY_TIMES_NS, time_ns, trace).tolist()

    return {
        "time_ns": DISPLAY_TIMES_NS.tolist(),
        "incident_v": display(matched),
        "reflected_v": display(reflected),
        "measured_gamma": gamma,
        "measured_delay_ns": delay_ns,
    }, {
        "time_step_s": dt_s,
        "incident_peak_v": incident_peak,
        "reflected_peak_v": reflected_peak,
        "incident_peak_ns": incident_time,
        "reflected_peak_ns": reflected_time,
        "matched_return_max_v": matched_residual,
    }


def run_reference(output):
    solutions = {}
    diagnostics = {}
    for mesh in MESHES:
        solutions[mesh], diagnostics[mesh] = compare_mesh(mesh, output)
    result = {
        "engine_version": __version__,
        "model_id": "coax-load-study-v1",
        "characteristic_ohm": REFERENCE_OHMS,
        "load_ohm": LOAD_OHMS,
        "expected_gamma": EXPECTED_GAMMA,
        "expected_delay_ns": EXPECTED_DELAY_NS,
        "meshes": solutions,
    }
    provenance = {
        "engine_version": __version__,
        "source_time_shift_ns": PULSE_CENTER_S * 1e9,
        "drive_plane_m": DRIVE_M,
        "probe_plane_m": PROBE_M,
        "termination_plane_m": LENGTH_M,
        "amplitude_normalization": "1 V continuous TEM radial source integral; no normalization to sampled peaks",
        "reflection_isolation": "75 Ω run minus 50 Ω control at the same mesh and probe",
        "meshes": diagnostics,
    }
    for name, data in (("result", result), ("diagnostics", provenance)):
        (output / f"{name}.json").write_text(
            json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8",
        )


if __name__ == "__main__":
    run_reference(Path("/output"))
