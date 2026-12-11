"""Validate two numerical S-matrices for the fixed ideal coax through-line."""

import argparse
import json
from pathlib import Path

import numpy as np

C = 299_792_458.0
COURANT = 0.25
DURATION_S = 5e-9
PROBE_OFFSET_M = 0.04
PLANES_M = (0.68, 0.92)
DELAY_S = (PLANES_M[1] - PLANES_M[0]) / C
FREQ_HZ = np.linspace(0.3e9, 1.2e9, 91)
OMEGA = 2 * np.pi * FREQ_HZ
EXPECTED = np.exp(-1j * OMEGA * DELAY_S)
COLUMNS = "time_s,v1_left,v1_right,v2_left,v2_right"
MESHES = {"4mm": 0.004, "2mm": 0.002}
PHASE_LIMIT_DEG = {"4mm": 0.25, "2mm": 0.08}
DELAY_LIMIT_PS = {"4mm": 1.5, "2mm": 0.45}
LIMITS = {
    "max_transmission_magnitude_error_db": 0.015,
    "max_reflection_abs": 0.002,
    "max_reciprocity_error_abs": 0.002,
    "max_power_balance_error": 0.005,
    "max_opposite_incidence_ratio": 0.002,
    "max_tail_fraction": 1e-4,
}
ENGINE_AGREEMENT_LIMIT = 0.001


def read_trace(path, dz_m):
    with path.open(encoding="utf-8") as trace_file:
        if trace_file.readline().strip() != COLUMNS:
            raise ValueError(f"Unexpected probe order in {path}")
        trace = np.loadtxt(trace_file, delimiter=",", ndmin=2)
    dt_s = COURANT * dz_m / C
    expected_time_s = np.arange(int(DURATION_S / dt_s) + 1) * dt_s
    if trace.shape != (len(expected_time_s), 5) or not np.isfinite(trace).all():
        raise ValueError(f"Invalid probe trace in {path}")
    if not np.allclose(trace[:, 0], expected_time_s, rtol=0, atol=1e-19):
        raise ValueError(f"Incorrect sample times in {path}")
    voltage = trace[:, 1:]
    peak = np.max(np.abs(voltage), axis=0)
    if np.any(peak < 0.1):
        raise ValueError(f"At least one probe captured no pulse in {path}")
    tail = voltage[trace[:, 0] > (DURATION_S - 0.25e-9)]
    max_tail = float(np.max(np.max(np.abs(tail), axis=0) / peak))
    return trace, max_tail


def waves_at_planes(trace, dz_m):
    time_s = trace[:, 0]
    # Fourier transform uses exp(-j omega t). No time shift or fitted gain.
    voltage = np.exp(-1j * OMEGA[:, None] * time_s) @ trace[:, 1:]
    ports = voltage.reshape(-1, 2, 2)
    left, right = ports[:, :, 0], ports[:, :, 1]

    # Use the 1-D Yee dispersion relation only to translate the two probes
    # onto each plane. The closed-form S21 uses continuum c over the DUT.
    dt_s = time_s[1] - time_s[0]
    k = (2 / dz_m) * np.arcsin(np.sin(OMEGA * dt_s / 2) / COURANT)
    kd = k[:, None] * PROBE_OFFSET_M
    if np.min(np.abs(np.sin(2 * kd))) < 0.4:
        raise ValueError("The probe pair is too close to a singular separation in this band")
    wave_sum = (left + right) / (2 * np.cos(kd))
    wave_diff = (left - right) / (2j * np.sin(kd))
    forward = (wave_sum + wave_diff) / 2
    reverse = (wave_sum - wave_diff) / 2
    return forward, reverse


def solve_two_port(paths, dz_m):
    incident = np.empty((len(FREQ_HZ), 2, 2), dtype=complex)
    outgoing = np.empty_like(incident)
    tails = []
    for drive, path in enumerate(paths):
        trace, tail = read_trace(path, dz_m)
        tails.append(tail)
        forward, reverse = waves_at_planes(trace, dz_m)
        incident[:, :, drive] = np.column_stack((forward[:, 0], reverse[:, 1]))
        outgoing[:, :, drive] = np.column_stack((reverse[:, 0], forward[:, 1]))

    main_drive = np.abs(np.diagonal(incident, axis1=1, axis2=2))
    if (np.any(main_drive < 0.25 * main_drive.max(axis=0))
            or np.any(main_drive.max(axis=0) < 1e-10)
            or np.max(np.linalg.cond(incident)) > 2):
        raise ValueError("Insufficient independent excitation at the two ports")
    opposite_drive = np.abs(np.column_stack((incident[:, 1, 0], incident[:, 0, 1])))
    # b = S a. Each column is captured in a separate numerical drive.
    s = np.linalg.solve(incident.swapaxes(1, 2), outgoing.swapaxes(1, 2)).swapaxes(1, 2)
    if not np.isfinite(s).all():
        raise ValueError("Non-finite S-parameters")
    return s, float(np.max(opposite_drive / main_drive)), max(tails)


def metrics(s, leakage, tail, mesh):
    reflection = np.diagonal(s, axis1=1, axis2=2)
    transmission = np.column_stack((s[:, 1, 0], s[:, 0, 1]))
    phase_error = np.angle(transmission / EXPECTED[:, None], deg=True)
    group_delay_s = -np.gradient(np.unwrap(np.angle(transmission), axis=0), OMEGA, axis=0)
    summary = {
        "max_transmission_phase_error_deg": float(np.max(np.abs(phase_error))),
        "max_transmission_magnitude_error_db": float(np.max(np.abs(20 * np.log10(np.abs(transmission))))),
        "max_transmission_complex_error_abs": float(np.max(np.abs(transmission - EXPECTED[:, None]))),
        "max_reflection_abs": float(np.max(np.abs(reflection))),
        "max_reciprocity_error_abs": float(np.max(np.abs(transmission[:, 0] - transmission[:, 1]))),
        "max_power_balance_error": float(np.max(np.abs(np.sum(np.abs(s) ** 2, axis=1) - 1))),
        "max_group_delay_error_ps": float(np.max(np.abs(group_delay_s - DELAY_S)) * 1e12),
        "max_opposite_incidence_ratio": leakage,
        "max_tail_fraction": tail,
    }
    summary["passed"] = (summary["max_transmission_phase_error_deg"] <= PHASE_LIMIT_DEG[mesh]
                         and summary["max_group_delay_error_ps"] <= DELAY_LIMIT_PS[mesh]
                         and all(summary[key] <= limit for key, limit in LIMITS.items()))
    return summary


def touchstone(path, s, label):
    data = [FREQ_HZ]
    for response in (s[:, 0, 0], s[:, 1, 0], s[:, 0, 1], s[:, 1, 1]):
        data.extend((response.real, response.imag))
    header = (f"! {label}. Ideal lossless air coax transmission-line benchmark.\n"
              "! Reference planes: port 1 at 0.68 m, port 2 at 0.92 m, 50 ohms.\n"
              "# Hz S RI R 50")
    np.savetxt(path, np.column_stack(data), fmt="%.16g", comments="", header=header)


def compare(results):
    levels = {}
    for mesh, dz_m in MESHES.items():
        root = results / mesh
        configs = [json.loads((root / f"openems-{drive}/summary.json").read_text(encoding="utf-8"))
                   for drive in (1, 2)]
        if [c["drive_port"] for c in configs] != [1, 2] or any(c["dz_m"] != dz_m for c in configs):
            raise ValueError(f"Mismatch in openEMS fixture metadata for {mesh}")
        versions = {c["openems_python_version"] for c in configs}
        if len(versions) != 1:
            raise ValueError(f"Mixed openEMS versions for the two drives at {mesh}")
        version = versions.pop()
        rust, *rust_diagnostics = solve_two_port([root / f"antennalab-{drive}.csv" for drive in (1, 2)], dz_m)
        openems, *open_diagnostics = solve_two_port([root / f"openems-{drive}/trace.csv" for drive in (1, 2)], dz_m)
        touchstone(root / "antennalab.s2p", rust, f"AntennaLab TEM, {mesh} cells")
        touchstone(root / "openems.s2p", openems, f"openEMS {version}, coax TEM, {mesh} cells")
        engine_delta = float(np.max(np.abs(rust - openems)))
        levels[mesh] = {
            "antennalab": metrics(rust, *rust_diagnostics, mesh),
            "openems": metrics(openems, *open_diagnostics, mesh),
            "openems_mesh_and_version": configs,
            "inter_solver_max_complex_s_error": engine_delta,
        }
    analytical = np.zeros((len(FREQ_HZ), 2, 2), dtype=complex)
    analytical[:, 0, 1] = analytical[:, 1, 0] = EXPECTED
    touchstone(results / "analytical.s2p", analytical, "Analytical lossless matched coax")
    error_key = "max_transmission_complex_error_abs"
    converged = all(levels["2mm"][solver][error_key] < levels["4mm"][solver][error_key]
                    for solver in ("antennalab", "openems"))
    passed = converged and all(
        level["openems"]["passed"] and level["antennalab"]["passed"]
        and level["inter_solver_max_complex_s_error"] <= ENGINE_AGREEMENT_LIMIT
        for level in levels.values()
    )
    return {
        "case": "Fixed lossless, shielded, air-filled coax TEM through-line",
        "reference_planes_m": PLANES_M,
        "reference_impedance_ohms": 50,
        "first_far_end_round_trip_arrival_s": (1.6 - 0.4 + 1.6 - 0.96) / C,
        "capture_duration_s": DURATION_S,
        "frequency_min_hz": float(FREQ_HZ[0]),
        "frequency_max_hz": float(FREQ_HZ[-1]),
        "frequency_points": len(FREQ_HZ),
        "analytical_delay_ps": DELAY_S * 1e12,
        "physical_measurement": None,
        "limits_both_meshes": LIMITS,
        "transmission_phase_limit_deg": PHASE_LIMIT_DEG,
        "group_delay_error_limit_ps": DELAY_LIMIT_PS,
        "inter_solver_complex_s_limit": ENGINE_AGREEMENT_LIMIT,
        "refinement_reduced_complex_transmission_error": converged,
        "passed": passed,
        "meshes": levels,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    args = parser.parse_args()
    report = compare(args.results)
    content = json.dumps(report, indent=2, allow_nan=False) + "\n"
    (args.results / "comparison.json").write_text(content, encoding="utf-8")
    print(content)
    raise SystemExit(0 if report["passed"] else 1)
