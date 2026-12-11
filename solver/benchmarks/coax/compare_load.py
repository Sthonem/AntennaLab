"""Compare the fixed 75-ohm coax load in Rust and an independently run openEMS capture."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

import numpy as np

C_M_S = 299_792_458
LINE_OHM = 50
LOAD_OHM = 75
LOAD_M = 1.6
PROBE_M = 0.92
MODEL_ID = "coax-load-study-v1"
MESHES = ("4mm", "2mm")
EXPECTED_GAMMA = (LOAD_OHM - LINE_OHM) / (LOAD_OHM + LINE_OHM)
EXPECTED_DELAY_NS = 2 * (LOAD_M - PROBE_M) / C_M_S * 1e9
DISPLAY_TIMES_NS = np.arange(301) * 0.025
MAX_FILE_BYTES = 128 * 1024
VERSION_PATTERNS = {
    "rust": r"antennalab-fdtd/\d+\.\d+\.\d+",
    "openems": r"0\.37\.0(?:[.+-][A-Za-z0-9.+-]+)?",
}
LIMITS = {
    "rust_vs_theory": {"abs_gamma": 0.001, "abs_delay_ps": 10.0},
    # 30 ps is slightly more than a round trip across a 4 mm cell (26.7 ps).
    # One absolute percentage point allows a small load discretization error.
    "openems_vs_theory": {"abs_gamma": 0.01, "abs_delay_ps": 30.0},
    "between_engines": {"abs_gamma": 0.01, "abs_delay_ps": 30.0},
    # Round-trip consistency when re-estimating native peaks from the display samples.
    "display_vs_native": {"abs_gamma": 0.002, "abs_delay_ps": 25.0},
}


def finite_number(value):
    return type(value) in (int, float) and np.isfinite(value)


def read_study(raw, engine):
    if len(raw) > MAX_FILE_BYTES:
        raise ValueError(f"The {engine} study exceeds {MAX_FILE_BYTES} bytes.")
    result = json.loads(raw)
    version_key = "solver_version" if engine == "rust" else "engine_version"
    keys = {
        "model_id", "characteristic_ohm", "load_ohm", "expected_gamma",
        "expected_delay_ns", "meshes", version_key,
    }
    if (
        not isinstance(result, dict) or set(result) != keys or result["model_id"] != MODEL_ID
        or result["characteristic_ohm"] != LINE_OHM or result["load_ohm"] != LOAD_OHM
        or not isinstance(result[version_key], str)
        or not re.fullmatch(VERSION_PATTERNS[engine], result[version_key])
        or not finite_number(result["expected_gamma"])
        or not finite_number(result["expected_delay_ns"])
        or abs(result["expected_gamma"] - EXPECTED_GAMMA) > 1e-12
        or abs(result["expected_delay_ns"] - EXPECTED_DELAY_NS) > 1e-8
        or not isinstance(result["meshes"], dict) or set(result["meshes"]) != set(MESHES)
    ):
        raise ValueError(f"The {engine} study does not match the fixed 75-ohm fixture.")
    return result, result[version_key]


def peak(times, samples):
    # Preserve the pulse sign. A larger negative artifact must not pass a
    # positive-load-reflection check just because its magnitude is right.
    index = int(np.argmax(np.abs(samples)))
    if index in (0, len(samples) - 1):
        raise ValueError("A pulse peak falls at an endpoint of the capture.")
    left, center, right = samples[index - 1:index + 2]
    denominator = left - 2 * center + right
    offset = 0.5 * (left - right) / denominator if denominator else 0.0
    estimate = center - 0.25 * (left - right) * offset
    return float(times[index] + offset * (times[1] - times[0])), float(estimate)


def delta_metrics(actual_gamma, actual_delay, reference_gamma, reference_delay, limits):
    delta_gamma = actual_gamma - reference_gamma
    delta_ps = (actual_delay - reference_delay) * 1000
    return {
        "gamma_delta": delta_gamma,
        "delay_delta_ps": delta_ps,
        "passed": abs(delta_gamma) <= limits["abs_gamma"] and abs(delta_ps) <= limits["abs_delay_ps"],
    }


def read_capture(run, engine, mesh):
    if not isinstance(run, dict) or set(run) != {
        "time_ns", "incident_v", "reflected_v", "measured_gamma", "measured_delay_ns",
    }:
        raise ValueError(f"Unexpected {engine} capture fields on the {mesh} mesh.")
    channels = []
    for key in ("time_ns", "incident_v", "reflected_v"):
        values = run[key]
        if (
            not isinstance(values, list) or len(values) != DISPLAY_TIMES_NS.size
            or not all(finite_number(value) for value in values)
        ):
            raise ValueError(f"Invalid {engine} {key} on the {mesh} mesh.")
        channels.append(np.asarray(values, dtype=float))
    times, incident, reflected = channels
    if not np.allclose(times, DISPLAY_TIMES_NS, atol=1e-9, rtol=0):
        raise ValueError(f"{engine} does not share the fixed display grid on the {mesh} mesh.")
    inc_time, inc_peak = peak(times, incident)
    ref_time, ref_peak = peak(times, reflected)
    native_gamma, native_delay = run["measured_gamma"], run["measured_delay_ns"]
    if not (
        inc_peak > 0 and ref_peak > 0 and ref_time > inc_time
        and finite_number(native_gamma) and 0 < native_gamma < 1
        and finite_number(native_delay) and 0 < native_delay < DISPLAY_TIMES_NS[-1]
    ):
        raise ValueError(f"Missing or invalid {engine} pulse on the {mesh} mesh.")
    native_gamma, native_delay = float(native_gamma), float(native_delay)
    return {
        "gamma": native_gamma,
        "round_trip_delay_ns": native_delay,
        "vs_theory": delta_metrics(
            native_gamma, native_delay, EXPECTED_GAMMA, EXPECTED_DELAY_NS, LIMITS[f"{engine}_vs_theory"],
        ),
        "display_peak_estimate": {
            "incident_time_ns": inc_time, "incident_peak_v": inc_peak,
            "reflected_time_ns": ref_time, "reflected_peak_v": ref_peak,
            "vs_native": delta_metrics(
                ref_peak / inc_peak, ref_time - inc_time, native_gamma, native_delay, LIMITS["display_vs_native"],
            ),
        },
    }


def compare(solver, reference):
    rust_bytes = subprocess.run(
        [solver, "--coax-load-study"], check=True, capture_output=True, timeout=10,
    ).stdout
    with reference.open("rb") as capture_file:
        openems_bytes = capture_file.read(MAX_FILE_BYTES + 1)
    rust, rust_version = read_study(rust_bytes, "rust")
    openems, openems_version = read_study(openems_bytes, "openems")

    levels = {}
    for mesh in MESHES:
        r = read_capture(rust["meshes"][mesh], "rust", mesh)
        o = read_capture(openems["meshes"][mesh], "openems", mesh)
        engines = delta_metrics(
            o["gamma"], o["round_trip_delay_ns"], r["gamma"], r["round_trip_delay_ns"], LIMITS["between_engines"],
        )
        levels[mesh] = {
            "rust": r,
            "openems": o,
            "openems_minus_rust": engines,
            "passed": (
                r["vs_theory"]["passed"] and o["vs_theory"]["passed"] and engines["passed"]
                and r["display_peak_estimate"]["vs_native"]["passed"]
                and o["display_peak_estimate"]["vs_native"]["passed"]
            ),
        }
    refinement = {
        engine: {
            key: abs(levels["2mm"][engine]["vs_theory"][key]) < abs(levels["4mm"][engine]["vs_theory"][key])
            for key in ("gamma_delta", "delay_delta_ps")
        }
        for engine in ("rust", "openems")
    }
    return {
        "case": MODEL_ID,
        "rust_version": rust_version,
        "openems_version": openems_version,
        "rust_stdout_sha256": sha256(rust_bytes).hexdigest(),
        "openems_result_sha256": sha256(openems_bytes).hexdigest(),
        "fixture": {
            "line_ohm": LINE_OHM, "load_ohm": LOAD_OHM, "probe_m": PROBE_M, "load_m": LOAD_M,
            "analytical_gamma": EXPECTED_GAMMA, "analytical_round_trip_delay_ns": EXPECTED_DELAY_NS,
        },
        "method": (
            "Compare signed reflected-to-incident peak ratios and within-engine peak-to-peak times. "
            "The source time origin and absolute amplitude cancel within each engine. "
            "The 25 ps display grid independently checks the native peak estimates. "
            "No time-domain pointwise residual is asserted because the pulse initialization differs."
        ),
        "limits": LIMITS,
        "mesh_refinement_reduces_absolute_error": refinement,
        "meshes": levels,
        "passed": all(level["passed"] for level in levels.values()),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--solver", required=True, type=Path, help="Rust release executable")
    parser.add_argument("--openems", required=True, type=Path, help="Result JSON from the local openEMS fixture")
    parser.add_argument("--report", required=True, type=Path, help="Output path for the JSON comparison")
    args = parser.parse_args()
    report = compare(args.solver.resolve(), args.openems)
    content = json.dumps(report, indent=2, allow_nan=False) + "\n"
    args.report.write_text(content, encoding="utf-8")
    print(content, end="")
    raise SystemExit(0 if report["passed"] else 1)
