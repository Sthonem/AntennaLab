"""Check that an extracted desktop package starts and serves its offline UI."""

import argparse
import cmath
import json
import math
from pathlib import Path
import platform
from subprocess import Popen, TimeoutExpired
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener


_LOCAL = build_opener(ProxyHandler({}))
_FDTD_SAMPLES = 400
_FDTD_MAX_ERROR = 0.001
_FDTD_PEAK_NS = 1e9 / 299_792_458
_FDTD_PEAK_TOLERANCE_NS = 0.016
_COAX_DELAY_PS = 0.24e12 / 299_792_458
_COAX_FREQUENCIES_HZ = tuple(range(300_000_000, 1_200_000_001, 10_000_000))
_COAX_PHASE_LIMITS_DEG = {"4mm": 0.25, "2mm": 0.08}
_COAX_DELAY_ERROR_LIMITS_PS = {"4mm": 1.5, "2mm": 0.45}


def check_coax(address):
    meshes = {}
    for mesh in _COAX_PHASE_LIMITS_DEG:
        request = Request(
            f"{address}/api/simulations/coax-through",
            data=json.dumps({"mesh": mesh}).encode(),
            headers={"Content-Type": "application/json", "Origin": address},
        )
        with _LOCAL.open(request, timeout=10) as response:
            coax = json.load(response)
        if (coax["model_id"] != "coax-through-v1" or coax["mesh"] != mesh
                or tuple(coax["frequency_hz"]) != _COAX_FREQUENCIES_HZ
                or not math.isclose(coax["reference_delay_ps"], _COAX_DELAY_PS, rel_tol=0, abs_tol=1e-6)):
            raise RuntimeError(f"The bundled coax returned unexpected model metadata for {mesh}.")

        traces = []
        for name in ("s11", "s21", "s12", "s22"):
            samples = coax[name]
            if len(samples) != len(_COAX_FREQUENCIES_HZ) or any(
                len(pair) != 2 or not all(map(math.isfinite, pair)) for pair in samples
            ):
                raise RuntimeError(f"The bundled coax returned invalid {name} samples for {mesh}.")
            traces.append([complex(*pair) for pair in samples])

        angular_frequencies = [math.tau * hz for hz in _COAX_FREQUENCIES_HZ]
        analytical = [cmath.exp(-1j * w * _COAX_DELAY_PS * 1e-12) for w in angular_frequencies]
        s11, s21, s12, s22 = traces
        transmission = s21 + s12
        if any(abs(value) == 0 for value in transmission):
            raise RuntimeError(f"The bundled coax returned zero transmission for {mesh}.")
        phase_errors = [[cmath.phase(actual / reference) for actual, reference in zip(trace, analytical)]
                        for trace in (s21, s12)]
        max_phase_deg = math.degrees(max(abs(error) for phase in phase_errors for error in phase))
        frequency_step = angular_frequencies[1] - angular_frequencies[0]
        max_delay_error_ps = max(
            abs(b - a) * 1e12 / frequency_step
            for phase in phase_errors
            for a, b in zip(phase, phase[1:])
        )
        max_magnitude_error_db = max(abs(20 * math.log10(abs(value))) for value in transmission)
        max_reflection = max(map(abs, s11 + s22))
        max_reciprocity_error = max(abs(a - b) for a, b in zip(s21, s12))
        max_power_error = max(
            abs(abs(a) ** 2 + abs(b) ** 2 - 1)
            for reflection, through in ((s11, s21), (s22, s12))
            for a, b in zip(reflection, through)
        )
        if (max_phase_deg > _COAX_PHASE_LIMITS_DEG[mesh]
                or max_delay_error_ps > _COAX_DELAY_ERROR_LIMITS_PS[mesh]
                or max_magnitude_error_db > 0.015 or max_reflection > 0.002
                or max_reciprocity_error > 0.002 or max_power_error > 0.005):
            raise RuntimeError(f"The bundled coax exceeded its analytical tolerances for {mesh}.")

        meshes[mesh] = {
            "solver_version": coax["solver_version"],
            "sample_count": len(s21),
            "max_transmission_phase_error_deg": max_phase_deg,
            "max_group_delay_error_ps": max_delay_error_ps,
            "max_transmission_magnitude_error_db": max_magnitude_error_db,
            "max_reflection_magnitude": max_reflection,
            "max_reciprocity_error": max_reciprocity_error,
            "max_power_balance_error": max_power_error,
        }
    if meshes["2mm"]["max_transmission_phase_error_deg"] >= meshes["4mm"]["max_transmission_phase_error_deg"]:
        raise RuntimeError("The bundled coax phase error did not decrease after mesh refinement.")
    return {"model_id": "coax-through-v1", "reference_delay_ps": _COAX_DELAY_PS, "meshes": meshes}


def wait_for_address(process, ready_file):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"The desktop process exited with code {process.returncode}.")
        if ready_file.is_file():
            address = ready_file.read_text(encoding="utf-8").strip()
            if address:
                parsed = urlsplit(address)
                if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port:
                    raise RuntimeError("The desktop app did not report a loopback address.")
                return address
        time.sleep(0.1)
    raise RuntimeError("The desktop did not become ready within 20 seconds.")


def check_app(address):
    with _LOCAL.open(address, timeout=5) as response:
        if b'id="root"' not in response.read() or not response.headers.get("Content-Security-Policy"):
            raise RuntimeError("The desktop frontend or its content policy is missing.")
    calculation = Request(
        f"{address}/calculate/wavelength",
        data=json.dumps({"frequency": 2.4e9}).encode(),
        headers={"Content-Type": "application/json", "Origin": address},
    )
    with _LOCAL.open(calculation, timeout=5) as response:
        result = json.load(response)
        wavelength = next(item["value"] for item in result["results"] if item["key"] == "wavelength")
        if not 124 < wavelength < 126:
            raise RuntimeError("The bundled calculation returned an unexpected result.")
    with _LOCAL.open(f"{address}/api/measurements/example", timeout=5) as response:
        measurement_points = len(json.load(response)["frequency_mhz"])
        if measurement_points != 11:
            raise RuntimeError("The bundled measurement example is incomplete.")

    start = Request(f"{address}/api/simulations/run", data=b"{}",
                    headers={"Content-Type": "application/json", "Origin": address})
    with _LOCAL.open(start, timeout=5) as response:
        job = json.load(response)
    deadline = time.monotonic() + 10
    while job["state"] == "running" and time.monotonic() < deadline:
        time.sleep(0.05)
        with _LOCAL.open(f"{address}/api/simulations/status", timeout=5) as response:
            job = json.load(response)["job"]
    if job["state"] != "completed":
        raise RuntimeError(f"The bundled FDTD example ended in state {job['state']} ({job.get('error')}).")

    trace = job["result"]
    times, field, reference = (trace[key] for key in ("time_ns", "electric_field", "reference_field"))
    if not (len(times) == len(field) == len(reference) == _FDTD_SAMPLES):
        raise RuntimeError("The bundled FDTD example returned an unexpected number of samples.")
    if not all(math.isfinite(value) for series in (times, field, reference) for value in series):
        raise RuntimeError("The bundled FDTD example returned a non-finite sample.")
    if times[0] != 0 or not all(start < end for start, end in zip(times, times[1:])):
        raise RuntimeError("The FDTD sample times must increase from zero.")
    max_error = max(abs(actual - expected) for actual, expected in zip(field, reference))
    peak_time = times[field.index(max(field))]
    if not math.isclose(max_error, trace["max_error_v_per_m"], abs_tol=1e-12) or max_error >= _FDTD_MAX_ERROR:
        raise RuntimeError(f"The bundled FDTD example exceeded the error tolerance ({max_error:.6g} V/m).")
    if abs(peak_time - _FDTD_PEAK_NS) > _FDTD_PEAK_TOLERANCE_NS:
        raise RuntimeError(f"The FDTD pulse peaked at {peak_time:.6g} ns, outside its arrival-time tolerance.")

    # A 6 dB symmetric T pad with the midpoint connected through one shunt resistor.
    ratio = 10 ** (6 / 20)
    series = 50 * (ratio - 1) / (ratio + 1)
    shunt = 100 * ratio / (ratio ** 2 - 1)
    attenuator = Request(
        f"{address}/api/simulations/resistive-attenuator",
        data=json.dumps({"left_ohm": series, "shunt_ohm": shunt, "right_ohm": series}).encode(),
        headers={"Content-Type": "application/json", "Origin": address},
    )
    with _LOCAL.open(attenuator, timeout=5) as response:
        pad = json.load(response)
    s21_db = 20 * math.log10(math.hypot(*pad["s21"]))
    if (not math.isclose(s21_db, -6, abs_tol=1e-10) or pad["s12"] != pad["s21"]
            or any(math.hypot(*pad[key]) >= 1e-12 for key in ("s11", "s22"))):
        raise RuntimeError("The nominal 6 dB T-pad did not match its analytical reference.")

    return {
        "calculator_wavelength_mm": wavelength,
        "measurement_sample_count": measurement_points,
        "simulation": {
            "model_id": "parallel-plate-tem-v1",
            "solver_version": trace["solver_version"],
            "sample_count": len(times),
            "peak_time_ns": peak_time,
            "expected_peak_time_ns": _FDTD_PEAK_NS,
            "max_absolute_error_v_per_m": max_error,
        },
        "resistive_attenuator": {
            "model_id": pad["model_id"],
            "solver_version": pad["solver_version"],
            "s21_db": s21_db,
            "expected_s21_db": -6,
            "s11_magnitude": math.hypot(*pad["s11"]),
        },
        "coax_through_line": check_coax(address),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, help="save the result as JSON")
    parser.add_argument("command", nargs="+", help="packaged app or Python executable and entry script")
    options = parser.parse_args()
    report = {"platform": platform.system(), "architecture": platform.machine()}
    try:
        with TemporaryDirectory() as directory:
            ready_file = Path(directory) / "ready.txt"
            with Popen([*options.command, "--serve", "--ready-file", str(ready_file)]) as process:
                try:
                    report.update(check_app(wait_for_address(process, ready_file)))
                finally:
                    if process.poll() is None:
                        process.terminate()
                        try:
                            process.wait(timeout=5)
                        except TimeoutExpired:
                            process.kill()
        report["passed"] = True
    except (OSError, RuntimeError, ValueError, KeyError, StopIteration) as error:
        report.update(passed=False, error=str(error))

    output = json.dumps(report, indent=2)
    if options.report:
        options.report.write_text(output + "\n", encoding="utf-8")
    print(output)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
