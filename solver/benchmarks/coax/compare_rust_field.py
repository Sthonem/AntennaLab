"""Compare the fixed Rust coax case against two saved openEMS field captures."""

import argparse
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import platform
import subprocess
from time import perf_counter

import numpy as np

from compare_coax import (
    C, COURANT, DELAY_LIMIT_PS, DELAY_S, ENGINE_AGREEMENT_LIMIT, EXPECTED,
    FREQ_HZ, LIMITS, MESHES, OMEGA, PHASE_LIMIT_DEG, PLANES_M,
)

INNER_RADIUS_M = 0.01
OUTER_RADIUS_M = 0.023023037165384192
SOURCE_M = 0.4
SOURCE_CENTER_S = 0.9e-9
TARGET_TIMES_S = np.linspace(1.2e-9, 3.2e-9, 41)
CAPTURE_Z_M = np.linspace(*PLANES_M, 61)
RADIAL_NODES = {"4mm": 9, "2mm": 17}
COORDINATE_TOLERANCE_M = 1e-9
# The HDF5 time metadata is rounded. Match recorded indices to within 0.25 fs
# (under 0.02% of the finer 1.67 ps time step), with no resampling.
TIME_TOLERANCE_S = 2.5e-16
FIELD_LIMITS = {
    "bulk_relative_rms": 0.01,
    "bulk_max_abs_over_reference_peak": 0.025,
    "walls_relative_rms": 0.025,
    "walls_max_abs_over_reference_peak": 0.04,
}
MAGNITUDE_AGREEMENT_DB = LIMITS["max_transmission_magnitude_error_db"]
# One interval between saved frames bounds the combined arrival rounding.
# Allow the longest nominal frame gap plus a coarse simulation step.
PULSE_TIMING_LIMIT_S = 50e-12 + COURANT * MESHES["4mm"] / C
PHASE_AGREEMENT_DEG = 0.08


def scattering(rows, delimiter, source):
    samples = np.loadtxt(StringIO(rows), delimiter=delimiter, ndmin=2)
    if (samples.shape != (len(FREQ_HZ), 9) or not np.isfinite(samples).all()
            or not np.array_equal(samples[:, 0], FREQ_HZ)):
        raise ValueError(f"Unexpected frequency grid or S-parameter rows in {source}")
    return samples[:, 1::2] + 1j * samples[:, 2::2]


def read_reference(path, mesh):
    raw = path.read_bytes()
    result = json.loads(raw)
    lines = result["touchstone"].splitlines()
    if (result["mesh"] != mesh or not result["engine_version"]
            or not lines[0].startswith(f"! openEMS {result['engine_version']}, coax TEM, {mesh} cells.")
            or lines[1] != "! Reference planes: port 1 at 0.68 m, port 2 at 0.92 m, 50 ohms."
            or lines[2] != "# Hz S RI R 50"):
        raise ValueError(f"Unexpected openEMS fixture or Touchstone metadata in {path}")
    return result["engine_version"], scattering("\n".join(lines[3:]), None, path), result["field"], sha256(raw).hexdigest()


def run_solver(solver, mesh, runs):
    elapsed = []
    stdout = None
    for _ in range(runs):
        start = perf_counter()
        result = subprocess.run(
            [solver, "--coax-rust-field", mesh], check=True, capture_output=True, timeout=60,
        )
        elapsed.append(perf_counter() - start)
        if stdout is not None and result.stdout != stdout:
            raise ValueError(f"Non-deterministic Rust output on the {mesh} mesh")
        stdout = result.stdout
    lines = stdout.decode("ascii").splitlines()
    if len(lines) != len(FREQ_HZ) + 2 or not lines[0].startswith("antennalab-fdtd/"):
        raise ValueError(f"Unexpected Rust response format for {mesh}")
    return (
        lines[0].split("/", 1)[1],
        scattering("\n".join(lines[1:-1]), ",", solver),
        json.loads(lines[-1]),
        {
            "measurements_s": elapsed,
            "median_s": float(np.median(elapsed)),
            "stdout_bytes": len(stdout),
        },
    )


def capture(frame, mesh, engine):
    r_m = np.asarray(frame["r_m"], dtype=float)
    z_m = np.asarray(frame["z_m"], dtype=float)
    times_s = np.asarray(frame["times_s"], dtype=float)
    values = np.asarray(frame["magnitude_vm"], dtype=float)
    dt_s = COURANT * MESHES[mesh] / C
    r_expected = np.linspace(INNER_RADIUS_M, OUTER_RADIUS_M, RADIAL_NODES[mesh])
    expected_times = np.rint(TARGET_TIMES_S / dt_s) * dt_s
    axes = ((r_m, r_expected, COORDINATE_TOLERANCE_M),
            (z_m, CAPTURE_Z_M, COORDINATE_TOLERANCE_M),
            (times_s, expected_times, TIME_TOLERANCE_S))
    if (frame["mesh"] != mesh or frame["drive_port"] != 1
            or not np.isclose(frame["phi_rad"], np.pi / 4, atol=1e-9, rtol=0)
            or not all(actual.shape == expected.shape
                       and np.allclose(actual, expected, atol=tol, rtol=0)
                       for actual, expected, tol in axes)):
        raise ValueError(f"Unexpected {engine} field axes or capture times for {mesh}")
    if (values.shape != (expected_times.size, r_m.size * z_m.size)
            or not np.isfinite(values).all() or np.any(values < 0)
            or np.any(values.max(axis=0) <= 0)):
        raise ValueError(f"Invalid {engine} field capture for {mesh}")
    return r_m, z_m, times_s, values.reshape(times_s.size, r_m.size, z_m.size)


def pulse_metrics(times_s, r_m, z_m, values):
    center_r = r_m.size // 2
    plane_values = values[:, center_r, :][:, [0, -1]]
    arrivals_s = times_s[np.argmax(plane_values, axis=0)]
    analytical_arrivals_s = SOURCE_CENTER_S + (z_m[[0, -1]] - SOURCE_M) / C
    transit_s = arrivals_s[1] - arrivals_s[0]

    # Dimensionless profile against continuum 1/r, evaluated on a single
    # snapshot near the center of the capture. Full-field errors use raw V/m.
    center_z = z_m.size // 2
    peak_t = int(np.argmax(values[:, center_r, center_z]))
    radial_profile = values[peak_t, :, center_z] * r_m
    radial_error = np.abs(radial_profile / radial_profile[center_r] - 1)
    return {
        "plane_peak_times_ns": (arrivals_s * 1e9).tolist(),
        "plane_peak_errors_ps": ((arrivals_s - analytical_arrivals_s) * 1e12).tolist(),
        "transit_ps": float(transit_s * 1e12),
        "transit_error_ps": float((transit_s - DELAY_S) * 1e12),
        "continuum_max_radial_profile_error_bulk": float(radial_error[1:-1].max()),
        "continuum_max_radial_profile_error_walls": float(radial_error[[0, -1]].max()),
    }


def field_metrics(rust, reference):
    r_m, z_m, times_s, values = rust
    ref_r_m, ref_z_m, ref_times_s, ref_values = reference
    axis_deltas = {
        "radial_m": float(np.max(np.abs(r_m - ref_r_m))),
        "axial_m": float(np.max(np.abs(z_m - ref_z_m))),
        "time_s": float(np.max(np.abs(times_s - ref_times_s))),
    }
    if (max(axis_deltas["radial_m"], axis_deltas["axial_m"]) > COORDINATE_TOLERANCE_M
            or axis_deltas["time_s"] > TIME_TOLERANCE_S):
        raise ValueError(f"Rust/openEMS samples do not share the same axes: {axis_deltas}")
    errors = {}
    for label, nodes in (("all_nodes", slice(None)), ("bulk", slice(1, -1)), ("walls", [0, -1])):
        measured = ref_values[:, nodes, :]
        residual = values[:, nodes, :] - measured
        errors[f"{label}_relative_rms"] = float(np.linalg.norm(residual) / np.linalg.norm(measured))
        errors[f"{label}_max_abs_vm"] = float(np.max(np.abs(residual)))
        errors[f"{label}_max_abs_over_reference_peak"] = errors[f"{label}_max_abs_vm"] / float(measured.max())
    rust_pulse = pulse_metrics(times_s, r_m, z_m, values)
    reference_pulse = pulse_metrics(ref_times_s, ref_r_m, ref_z_m, ref_values)
    peak_delta_ps = float(np.max(np.abs(np.subtract(
        rust_pulse["plane_peak_times_ns"], reference_pulse["plane_peak_times_ns"],
    ))) * 1e3)
    timing_errors_ps = [peak_delta_ps]
    for pulse in (reference_pulse, rust_pulse):
        timing_errors_ps.extend(abs(error) for error in pulse["plane_peak_errors_ps"])
        timing_errors_ps.append(abs(pulse["transit_error_ps"]))
    return {
        "axis_max_abs_differences": axis_deltas,
        "capture_shape_time_r_z": list(values.shape),
        "errors": errors,
        "max_inter_solver_plane_peak_delta_ps": peak_delta_ps,
        "rust_pulse": rust_pulse,
        "openems_pulse": reference_pulse,
        "passed": (
            all(errors[key] <= limit for key, limit in FIELD_LIMITS.items())
            and max(timing_errors_ps) <= PULSE_TIMING_LIMIT_S * 1e12
        ),
    }


def scattering_metrics(s, mesh):
    through = s[:, 1:3]
    magnitude_db = 20 * np.log10(np.abs(through))
    phase_error = np.angle(through / EXPECTED[:, None], deg=True)
    group_delay_s = -np.gradient(np.unwrap(np.angle(through), axis=0), OMEGA, axis=0)
    metrics = {
        "max_transmission_phase_error_deg": float(np.max(np.abs(phase_error))),
        "max_transmission_magnitude_error_db": float(np.max(np.abs(magnitude_db))),
        "max_transmission_complex_error_abs": float(np.max(np.abs(through - EXPECTED[:, None]))),
        "max_reflection_abs": float(np.max(np.abs(s[:, [0, 3]]))),
        "max_reciprocity_error_abs": float(np.max(np.abs(through[:, 0] - through[:, 1]))),
        "max_power_balance_error": float(np.max(np.abs(np.sum(np.abs(s.reshape(-1, 2, 2)) ** 2, axis=2) - 1))),
        "max_group_delay_error_ps": float(np.max(np.abs(group_delay_s - DELAY_S)) * 1e12),
    }
    metrics["passed"] = (
        metrics["max_transmission_phase_error_deg"] <= PHASE_LIMIT_DEG[mesh]
        and metrics["max_group_delay_error_ps"] <= DELAY_LIMIT_PS[mesh]
        and all(metrics[key] <= LIMITS[key] for key in LIMITS if key in metrics)
    )
    return metrics


def compare_scattering(rust, reference, mesh):
    if any(np.any(np.abs(s[:, 1:3]) == 0) for s in (rust, reference)):
        raise ValueError(f"Missing through signal in the {mesh} S-parameters")
    complex_delta = float(np.max(np.abs(rust - reference)))
    through_ratio = rust[:, 1:3] / reference[:, 1:3]
    phase_delta_deg = float(np.max(np.abs(np.angle(through_ratio, deg=True))))
    magnitude_delta_db = float(np.max(np.abs(20 * np.log10(np.abs(through_ratio)))))
    rust_metrics = scattering_metrics(rust, mesh)
    ref_metrics = scattering_metrics(reference, mesh)
    return {
        "inter_solver_max_complex_s_delta": complex_delta,
        "inter_solver_through_magnitude_delta_db": magnitude_delta_db,
        "inter_solver_through_phase_delta_deg": phase_delta_deg,
        "rust": rust_metrics,
        "openems": ref_metrics,
        "passed": (
            complex_delta <= ENGINE_AGREEMENT_LIMIT and magnitude_delta_db <= MAGNITUDE_AGREEMENT_DB
            and phase_delta_deg <= PHASE_AGREEMENT_DEG and rust_metrics["passed"] and ref_metrics["passed"]
        ),
    }


def compare(solver, reference_dir, runs):
    levels = {}
    rust_versions = set()
    openems_versions = set()
    for mesh in MESHES:
        ref_ver, ref_s, ref_field, ref_sha = read_reference(reference_dir / mesh / "result.json", mesh)
        rust_ver, rust_s, rust_field, timing = run_solver(solver, mesh, runs)
        rust_versions.add(rust_ver)
        openems_versions.add(ref_ver)
        levels[mesh] = {
            "openems_result_sha256": ref_sha,
            "field": field_metrics(capture(rust_field, mesh, "Rust"), capture(ref_field, mesh, "openEMS")),
            "scattering": compare_scattering(rust_s, ref_s, mesh),
            "rust_wall_time": timing,
        }
    if len(rust_versions) != 1 or len(openems_versions) != 1:
        raise ValueError("Both meshes must use the same build of each solver")

    coarse, fine = levels["4mm"], levels["2mm"]
    refinement = {
        engine: {
            "through_complex_error_reduced": (
                fine["scattering"][engine]["max_transmission_complex_error_abs"]
                < coarse["scattering"][engine]["max_transmission_complex_error_abs"]
            ),
            **{
                f"continuum_radial_error_reduced_{region}": (
                    fine["field"][f"{engine}_pulse"][f"continuum_max_radial_profile_error_{region}"]
                    < coarse["field"][f"{engine}_pulse"][f"continuum_max_radial_profile_error_{region}"]
                ) for region in ("bulk", "walls")
            },
        } for engine in ("rust", "openems")
    }
    passed = (
        all(all(checks.values()) for checks in refinement.values())
        and all(level["field"]["passed"] and level["scattering"]["passed"] for level in levels.values())
    )
    return {
        "case": "Fixed lossless, shielded, air-filled 50-ohm coax TEM through-line",
        "rust_version": rust_versions.pop(),
        "rust_executable_sha256": sha256(solver.read_bytes()).hexdigest(),
        "openems_version": openems_versions.pop(),
        "reference_planes_m": PLANES_M,
        "analytical_transit_ps": DELAY_S * 1e12,
        "frequency_min_hz": float(FREQ_HZ[0]),
        "frequency_max_hz": float(FREQ_HZ[-1]),
        "frequency_points": len(FREQ_HZ),
        "measurement": None,
        "comparison_method": (
            "Direct V/m sample comparison on coincident coordinates and saved time indices. "
            "No spatial or temporal resampling, fitted amplitude, or fitted delay."
        ),
        "limits": {
            "coordinate_tolerance_m": COORDINATE_TOLERANCE_M,
            "time_tolerance_s": TIME_TOLERANCE_S,
            "field": FIELD_LIMITS,
            "pulse_peak_and_transit_tolerance_ps": PULSE_TIMING_LIMIT_S * 1e12,
            "scattering_analytical": {key: LIMITS[key] for key in LIMITS
                                      if key not in ("max_opposite_incidence_ratio", "max_tail_fraction")},
            "analytical_phase_deg_by_mesh": PHASE_LIMIT_DEG,
            "analytical_group_delay_ps_by_mesh": DELAY_LIMIT_PS,
            "inter_solver_complex_s": ENGINE_AGREEMENT_LIMIT,
            "inter_solver_through_magnitude_db": MAGNITUDE_AGREEMENT_DB,
            "inter_solver_through_phase_deg": PHASE_AGREEMENT_DEG,
        },
        "timing": {
            "host": f"{platform.system()} {platform.machine()}",
            "rust_task": "Process startup, two drives, field and S-parameter generation, stdout capture",
            "openems_wall_time_s": None,
            "note": (
                "Saved references contain no wall-time metadata. A comparable timing would need "
                "both openEMS drives, Docker startup and HDF5 write/read and extraction accounted for. "
                "Rust's axisymmetric grid and the openEMS cylindrical wedge have different work sizes."
            ),
        },
        "refinement_4mm_to_2mm": refinement,
        "meshes": levels,
        "passed": passed,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--solver", required=True, type=Path, help="Path to the Rust release binary")
    parser.add_argument("--reference", required=True, type=Path, help="Directory with {2mm,4mm}/result.json")
    parser.add_argument("--report", required=True, type=Path, help="Output path for the JSON comparison")
    parser.add_argument("--runs", type=int, default=3, help="Number of timing runs for each Rust mesh")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be at least 1")
    report = compare(args.solver.resolve(), args.reference, args.runs)
    content = json.dumps(report, indent=2, allow_nan=False) + "\n"
    args.report.write_text(content, encoding="utf-8")
    print(content, end="")
    raise SystemExit(0 if report["passed"] else 1)
