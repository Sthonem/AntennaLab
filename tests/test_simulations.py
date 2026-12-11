"""Cover the desktop solver boundary, process lifecycle, and wire format."""

import json
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event

import pytest
from fastapi.testclient import TestClient

from api import coax_openems, simulations
from api.main import create_app


URL = "/api/simulations"
RUST_COAX_FIELD_URL = f"{URL}/coax-rust-field"
COAX_LOAD_STUDY_URL = f"{URL}/coax-load-study"
CLOSED_CAVITY_STUDY_URL = f"{URL}/closed-cavity-study"
CLOSED_L_CAVITY_STUDY_URL = f"{URL}/closed-l-cavity-study"
CAVITY_WORKBENCH_URL = f"{URL}/cavity-workbench"
ROUND_CAVITY_WORKBENCH_URL = f"{URL}/round-cavity-workbench"
WIRED_RF_STUDY_URL = f"{URL}/wired-rf-study"


def wait_for_job(client, state):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        job = client.get(f"{URL}/status").json()["job"]
        if job["state"] not in ("running", "cancelling"):
            assert job["state"] == state, job
            return job
        time.sleep(0.025)
    raise AssertionError(f"Solver did not reach {state}.")


def test_web_cannot_run_solver_and_desktop_requires_local_binary(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: None)
    with TestClient(create_app()) as web, TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert web.get(f"{URL}/status").status_code == 404
        assert web.post(f"{URL}/run", json={}).status_code in (404, 405)
        assert web.post(f"{URL}/coax-through", json={"mesh": "2mm"}).status_code in (404, 405)
        assert web.post(RUST_COAX_FIELD_URL, json={"mesh": "2mm"}).status_code in (404, 405)
        assert web.post(COAX_LOAD_STUDY_URL, json={}).status_code in (404, 405)
        assert web.post(CLOSED_CAVITY_STUDY_URL, json={}).status_code in (404, 405)
        assert web.post(CLOSED_L_CAVITY_STUDY_URL, json={}).status_code in (404, 405)
        assert web.post(CAVITY_WORKBENCH_URL, json={"x_mm": 128, "y_mm": 80, "z_mm": 160}).status_code in (404, 405)
        assert web.post(WIRED_RF_STUDY_URL, json={}).status_code in (404, 405)
        assert desktop.get(f"{URL}/status").json() == {"available": False, "job": None}
        assert desktop.post(f"{URL}/run", json={}).status_code == 503
        assert desktop.post(f"{URL}/coax-through", json={"mesh": "2mm"}).status_code == 503
        assert desktop.post(RUST_COAX_FIELD_URL, json={"mesh": "2mm"}).status_code == 503
        assert desktop.post(COAX_LOAD_STUDY_URL, json={}).status_code == 503
        assert desktop.post(CLOSED_CAVITY_STUDY_URL, json={}).status_code == 503
        assert desktop.post(CLOSED_L_CAVITY_STUDY_URL, json={}).status_code == 503
        assert desktop.post(CAVITY_WORKBENCH_URL, json={"x_mm": 128, "y_mm": 80, "z_mm": 160}).status_code == 503
        assert desktop.post(f"{URL}/run", json={"model": "custom.xml"}).status_code == 422
        assert desktop.post(f"{URL}/run", json={}, headers={"Origin": "https://example.com"}).status_code == 403


def test_attenuator_accepts_only_three_bounded_resistances(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []

    def check_output(arguments, **_options):
        calls.append(arguments[1:])
        return b"antennalab-fdtd/0.2.0\n0,0.5,0.5,0\n"

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        endpoint = f"{URL}/resistive-attenuator"
        values = {"left_ohm": 16.6, "shunt_ohm": 66.9, "right_ohm": 16.6}
        for invalid in ({"shunt_ohm": 0}, {"right_ohm": "not a number"}, {"left_ohm": 100001}, {"model": "other"}):
            assert client.post(endpoint, json={**values, **invalid}).status_code == 422
        assert client.post(endpoint, json=values, headers={"Origin": "https://example.com"}).status_code == 403
        response = client.post(endpoint, json=values)
        assert response.status_code == 200
        assert response.json()["s21"] == [0.5, 0]
        assert response.json()["model_id"] == "resistive-t-pad-v1"
        assert calls == [["--resistive-attenuator", "16.6", "66.9", "16.6"]]


def _coax_output():
    return b"antennalab-fdtd/0.2.0\n" + b"".join(
        f"{frequency},0.0001,0.0002,0.8,-0.6,0.7,0.7,0.0003,0.0004\n".encode("ascii")
        for frequency in range(300_000_000, 1_200_000_001, 10_000_000)
    )


def _coax_field(mesh):
    radial_count = 17 if mesh == "2mm" else 9
    radial_step = (coax_openems._COAX_OUTER_RADIUS_M - 0.01) / (radial_count - 1)
    return {
        "mesh": mesh,
        "drive_port": 1,
        "phi_rad": math.pi / 4,
        "times_s": [1.2e-9 + i * 0.05e-9 for i in range(41)],
        "r_m": [0.01 + i * radial_step for i in range(radial_count)],
        "z_m": [0.68 + i * 0.004 for i in range(61)],
        "magnitude_vm": [[1.0] * (radial_count * 61) for _ in range(41)],
    }


def _coax_field_output(field):
    return _coax_output() + json.dumps(field, separators=(",", ":")).encode("ascii") + b"\n"


def _coax_load_study():
    times = [index * 0.025 for index in range(301)]
    return {
        "model_id": "coax-load-study-v1",
        "solver_version": "antennalab-fdtd/0.5.0",
        "characteristic_ohm": 50,
        "load_ohm": 75,
        "expected_gamma": 0.2,
        "expected_delay_ns": 1.36 / 299_792_458 * 1e9,
        "meshes": {
            mesh: {
                "time_ns": times,
                "incident_v": [math.exp(-((time_ns - 2.6) / 0.15) ** 2) for time_ns in times],
                "reflected_v": [0.2 * math.exp(-((time_ns - 7.136) / 0.15) ** 2) for time_ns in times],
                "measured_gamma": gamma,
                "measured_delay_ns": 4.536,
            }
            for mesh, gamma in (("4mm", 0.2003), ("2mm", 0.2001))
        },
    }


def _coax_load_study_output(study):
    return json.dumps(study, separators=(",", ":")).encode("ascii") + b"\n"


def test_coax_load_study_accepts_empty_request_and_returns_both_fixed_meshes(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []
    study = _coax_load_study()

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return _coax_load_study_output(study)

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({"load_ohm": 50}, {"mesh": "2mm"}, {"geometry": []}):
            assert client.post(COAX_LOAD_STUDY_URL, json=invalid).status_code == 422
        assert client.post(
            COAX_LOAD_STUDY_URL, json={}, headers={"Origin": "https://example.com"},
        ).status_code == 403
        response = client.post(COAX_LOAD_STUDY_URL, json={})
        assert response.status_code == 200
        assert response.json() == study
    assert calls == [["--coax-load-study"]]


@pytest.mark.parametrize("invalid_output", [
    lambda study: b"x" * (simulations._COAX_LOAD_STUDY_OUTPUT_LIMIT + 1),
    lambda study: b"[" * 5_000 + b"]" * 5_000,
    lambda study: _coax_load_study_output({**study, "load_ohm": 100}),
    lambda study: _coax_load_study_output({**study, "expected_delay_ns": 5.0}),
    lambda study: _coax_load_study_output({**study, "meshes": {"2mm": study["meshes"]["2mm"]}}),
    lambda study: _coax_load_study_output(study).replace(b'"measured_gamma":0.2001', b'"measured_gamma":NaN', 1),
    lambda study: _coax_load_study_output(study).replace(b'"time_ns":[0.0,0.025', b'"time_ns":[0.0,0.05', 1),
    lambda study: _coax_load_study_output(study).replace(b'"time_ns":[0.0,0.025', b'"time_ns":[0.0', 1),
])
def test_invalid_coax_load_solver_output_is_rejected(invalid_output, monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    raw = invalid_output(_coax_load_study())
    monkeypatch.setattr(simulations.subprocess, "check_output", lambda *_args, **_options: raw)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        response = client.post(COAX_LOAD_STUDY_URL, json={})
        assert response.status_code == 502
        assert response.json() == {
            "detail": "The coaxial load study failed. Check that the desktop solver is up to date.",
        }


def _closed_cavity_study(dimensions_mm=(120, 80, 160), *, workbench=False):
    width_mm, _, depth_mm = dimensions_mm
    expected_frequency_hz = 299_792_458 * math.hypot(1000 / width_mm, 1000 / depth_mm) / 2
    times = [index * 0.02 for index in range(401)]
    snapshot_ns = 4e9 / expected_frequency_hz if workbench else 2.56
    x_mm, y_mm, z_mm = (list(range(0, limit + 1, 8)) for limit in dimensions_mm)
    return {
        "model_id": "closed-lab-box-te101-v1" if workbench else "closed-cavity-te101-v1",
        "solver_version": "antennalab-fdtd/0.7.0" if workbench else "antennalab-fdtd/0.6.0",
        "dimensions_mm": list(dimensions_mm),
        "expected_frequency_hz": expected_frequency_hz,
        "meshes": {
            mesh: {
                "frequency_hz": frequency,
                "time_ns": times.copy(),
                "probe_ey_v_m": [math.cos(2 * math.pi * frequency * time_ns * 1e-9) for time_ns in times],
                "volume": {
                    "x_mm": x_mm.copy(), "y_mm": y_mm.copy(), "z_mm": z_mm.copy(), "time_ns": snapshot_ns,
                    "electric_v_m": [
                        abs(math.sin(math.pi * x / width_mm) * math.sin(math.pi * z / depth_mm))
                        for x in x_mm for _ in y_mm for z in z_mm
                    ],
                },
            }
            for mesh, frequency in (("8mm", expected_frequency_hz * 0.999), ("4mm", expected_frequency_hz * 0.9997))
        },
    }


def test_closed_cavity_study_is_fixed_and_returns_both_volumes(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []
    study = _closed_cavity_study()

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return json.dumps(study).encode("ascii")

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({"dimensions_mm": [120, 80, 160]}, {"mesh": "4mm"}, {"material": "vacuum"}, {"ports": []}):
            assert client.post(CLOSED_CAVITY_STUDY_URL, json=invalid).status_code == 422
        assert client.post(
            CLOSED_CAVITY_STUDY_URL, json={}, headers={"Origin": "https://example.com"},
        ).status_code == 403
        response = client.post(CLOSED_CAVITY_STUDY_URL, json={})
        assert response.status_code == 200
        assert response.json() == study
    assert calls == [["--closed-cavity-study"]]


@pytest.mark.parametrize(("path", "value"), [
    (("dimensions_mm", 0), 128),
    (("expected_frequency_hz",), 1e9),
    (("meshes", "8mm", "time_ns", 1), 0.03),
    (("meshes", "4mm", "probe_ey_v_m", 1), math.nan),
    (("meshes", "8mm", "volume", "y_mm", 1), 1),
    (("meshes", "4mm", "volume", "time_ns"), 2.55),
    (("meshes", "4mm", "volume", "electric_v_m"), [0.25]),
    (("meshes", "4mm", "volume", "electric_v_m", 20), -0.25),
])
def test_closed_cavity_study_rejects_invalid_volume_and_fixture_data(path, value):
    study = _closed_cavity_study()
    field = study
    for key in path[:-1]:
        field = field[key]
    field[path[-1]] = value
    with pytest.raises(ValueError):
        simulations._parse_closed_cavity_study(json.dumps(study).encode("ascii"))


def test_closed_cavity_study_rejects_oversized_output(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    output = b"x" * (simulations._CLOSED_CAVITY_OUTPUT_LIMIT + 1)
    monkeypatch.setattr(simulations.subprocess, "check_output", lambda *_args, **_options: output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        assert client.post(CLOSED_CAVITY_STUDY_URL, json={}).status_code == 502


def _closed_l_cavity_study():
    x_mm = z_mm = list(range(0, 129, 8))
    y_mm = list(range(0, 113, 8))
    valid_field = [0.0] * (len(x_mm) * len(y_mm) * len(z_mm))
    valid_field[(4 * len(y_mm) + 7) * len(z_mm) + 4] = 1.0
    return {
        "model_id": "closed-l-reference-tm1-v1",
        "solver_version": "antennalab-fdtd/0.9.0",
        "dimensions_mm": [128, 112, 128],
        "meshes": {
            mesh: {
                "frequency_hz": frequency,
                "volume": {
                    "x_mm": x_mm.copy(), "y_mm": y_mm.copy(), "z_mm": z_mm.copy(),
                    "time_ns": 0, "electric_v_m": valid_field.copy(),
                },
            }
            for mesh, frequency in (("8mm", 2.4e9), ("4mm", 2.41e9))
        },
    }


def test_closed_l_cavity_study_has_a_fixed_fixture_and_returns_both_volumes(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []
    study = _closed_l_cavity_study()

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return json.dumps(study).encode("ascii")

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({"dimensions_mm": [128, 112, 128]}, {"mesh": "8mm"}, {"material": "vacuum"}, {"ports": []}):
            assert client.post(CLOSED_L_CAVITY_STUDY_URL, json=invalid).status_code == 422
        assert client.post(
            CLOSED_L_CAVITY_STUDY_URL, json={}, headers={"Origin": "https://example.com"},
        ).status_code == 403
        response = client.post(CLOSED_L_CAVITY_STUDY_URL, json={})
        assert response.status_code == 200
        assert response.json() == study
        study["meshes"]["4mm"]["volume"]["electric_v_m"][(10 * 15 + 7) * 17 + 10] = 0.01
        assert client.post(CLOSED_L_CAVITY_STUDY_URL, json={}).status_code == 502
    assert calls == [["--closed-l-cavity-study"], ["--closed-l-cavity-study"]]


@pytest.mark.parametrize(("key", "value"), [
    ("x_mm", [0, 8, 16]), ("time_ns", 1), ("electric_v_m", [1.0] * 12),
    ("electric_v_m", [1.0, math.nan] + [0.0] * 4333), ("electric_v_m", [0.0] * 4335),
])
def test_closed_l_cavity_study_rejects_invalid_normalized_volume(key, value):
    study = _closed_l_cavity_study()
    study["meshes"]["4mm"]["volume"][key] = value
    with pytest.raises(ValueError):
        simulations._parse_closed_l_cavity_study(json.dumps(study).encode("ascii"))


_CAVITY_WORKBENCH_INPUTS = {"x_mm": 128, "y_mm": 80, "z_mm": 160}


def test_cavity_workbench_accepts_only_bounded_integer_box_dimensions(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []
    study = _closed_cavity_study((128, 80, 160), workbench=True)

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return json.dumps(study).encode("ascii")

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({"x_mm": 63}, {"x_mm": 184}, {"y_mm": 193}, {"z_mm": 160.0}, {"z_mm": "160"},
                        {"x_mm": True}, {"material": "vacuum"}, {"geometry": []}):
            assert client.post(CAVITY_WORKBENCH_URL, json={**_CAVITY_WORKBENCH_INPUTS, **invalid}).status_code == 422
        assert client.post(CAVITY_WORKBENCH_URL, json={"x_mm": 128, "y_mm": 80}).status_code == 422
        assert client.post(
            CAVITY_WORKBENCH_URL, json=_CAVITY_WORKBENCH_INPUTS, headers={"Origin": "https://example.com"},
        ).status_code == 403
        response = client.post(CAVITY_WORKBENCH_URL, json=_CAVITY_WORKBENCH_INPUTS)
        assert response.status_code == 200
        assert response.json() == study
    assert calls == [["--cavity-workbench", "128", "80", "160"]]


def test_cavity_workbench_checks_output_dimensions_and_snapshot(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    min_dimensions = (64, 64, 64)
    max_dimensions = (192, 192, 192)
    lower = _closed_cavity_study(min_dimensions, workbench=True)
    upper = _closed_cavity_study(max_dimensions, workbench=True)
    for dimensions, study, expected_samples in ((min_dimensions, lower, 9**3), (max_dimensions, upper, 25**3)):
        inputs = simulations.CavityWorkbenchInputs(**dict(zip(_CAVITY_WORKBENCH_INPUTS, dimensions)))
        validated = simulations._parse_cavity_workbench(json.dumps(study).encode("ascii"), inputs)
        assert all(len(mesh.volume.electric_v_m) == expected_samples for mesh in validated.meshes.values())

    volume = lower["meshes"]["4mm"]["volume"]
    altered = dict(lower)
    altered["meshes"] = {**lower["meshes"], "4mm": {**lower["meshes"]["4mm"], "volume": {**volume, "time_ns": 2.56}}}
    for output in (json.dumps(altered).encode("ascii"), json.dumps(upper).encode("ascii"),
                   b"x" * (simulations._CAVITY_WORKBENCH_OUTPUT_LIMIT + 1)):
        monkeypatch.setattr(simulations.subprocess, "check_output", lambda *_args, **_options: output)
        with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
            assert client.post(CAVITY_WORKBENCH_URL, json={"x_mm": 64, "y_mm": 64, "z_mm": 64}).status_code == 502


_WIRED_RF_INPUTS = {"left_ohm": 16.6, "shunt_ohm": 66.9, "right_ohm": 16.6, "tolerance_pct": 1}


def _wired_rf_study():
    return {
        "solver_version": "antennalab-fdtd/0.6.0", "model_id": "wired-rf-chain-v1",
        "reference_ohm": 50, "coax_mesh": "2mm", "resistors_ohm": [16.6, 66.9, 16.6], "tolerance_pct": 1,
        "frequency_hz": list(range(300_000_000, 1_200_000_001, 10_000_000)),
        "pad_s": [0, 0.5, 0.5, 0], "s11": [[0, 0]] * 91, "s21": [[0.5, 0]] * 91,
        "s12": [[0.5, 0]] * 91, "s22": [[0, 0]] * 91,
        "s21_min_db": [-6.2] * 91, "s21_max_db": [-5.8] * 91,
    }


def test_wired_rf_study_accepts_only_bounded_resistors_and_tolerance(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []
    result = _wired_rf_study()

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return json.dumps(result).encode("ascii")

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({"left_ohm": 0.01}, {"right_ohm": 100_000}, {"shunt_ohm": True},
                        {"tolerance_pct": 5.1}, {"components": []}, {"coax_mesh": "2mm"}):
            assert client.post(WIRED_RF_STUDY_URL, json={**_WIRED_RF_INPUTS, **invalid}).status_code == 422
        assert client.post(
            WIRED_RF_STUDY_URL, json=_WIRED_RF_INPUTS, headers={"Origin": "https://example.com"},
        ).status_code == 403
        response = client.post(WIRED_RF_STUDY_URL, json=_WIRED_RF_INPUTS)
        assert response.status_code == 200
        assert response.json() == result
    assert calls == [["--wired-rf-study", "16.6", "66.9", "16.6", "1.0"]]


@pytest.mark.parametrize("changes", [
    {"reference_ohm": 75}, {"tolerance_pct": 2}, {"resistors_ohm": [16.6, 66.9, 17]},
    {"frequency_hz": [30_000] * 91}, {"s11": [[1.2, 0]] * 91}, {"s21": [[0.5, math.nan]] * 91},
    {"s21_min_db": [-5.9] * 91}, {"s21_min_db": [-0.1] * 90},
])
def test_wired_rf_study_rejects_invalid_solver_data(changes):
    study = {**_wired_rf_study(), **changes}
    with pytest.raises(ValueError):
        simulations._parse_wired_rf_study(
            json.dumps(study).encode("ascii"), simulations.WiredRFInputs(**_WIRED_RF_INPUTS),
        )


def test_coax_accepts_only_the_two_fixed_meshes_and_returns_complex_pairs(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return _coax_output()

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        endpoint = f"{URL}/coax-through"
        for invalid in ({}, {"mesh": "1mm"}, {"mesh": ["2mm"]}, {"mesh": "4mm", "model": "custom.xml"}):
            assert client.post(endpoint, json=invalid).status_code == 422
        assert client.post(endpoint, json={"mesh": "2mm"}, headers={"Origin": "https://example.com"}).status_code == 403
        for mesh in ("2mm", "4mm"):
            response = client.post(endpoint, json={"mesh": mesh})
            assert response.status_code == 200
            result = response.json()
            assert result["model_id"] == "coax-through-v1"
            assert result["mesh"] == mesh
            assert result["solver_version"] == "antennalab-fdtd/0.2.0"
            assert result["frequency_hz"] == list(range(300_000_000, 1_200_000_001, 10_000_000))
            assert result["reference_delay_ps"] == pytest.approx(800.553828475565)
            assert result["s11"] == [[0.0001, 0.0002]] * 91
            assert result["s21"] == [[0.8, -0.6]] * 91
            assert result["s12"] == [[0.7, 0.7]] * 91
            assert result["s22"] == [[0.0003, 0.0004]] * 91
    assert calls == [["--coax-through", "2mm"], ["--coax-through", "4mm"]]


def test_rust_coax_field_returns_the_fixed_sweep_and_field_for_both_meshes(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    calls = []

    def check_output(arguments, **options):
        calls.append(arguments[1:])
        assert options["timeout"] == 5
        return _coax_field_output(_coax_field(arguments[-1]))

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        for invalid in ({}, {"mesh": "3mm"}, {"mesh": "2mm", "geometry": []}):
            assert client.post(RUST_COAX_FIELD_URL, json=invalid).status_code == 422
        cross_origin = client.post(
            RUST_COAX_FIELD_URL, json={"mesh": "2mm"}, headers={"Origin": "https://example.com"},
        )
        assert cross_origin.status_code == 403
        for mesh in ("2mm", "4mm"):
            response = client.post(RUST_COAX_FIELD_URL, json={"mesh": mesh})
            assert response.status_code == 200
            result = response.json()
            assert result.pop("field") == _coax_field(mesh)
            assert result == simulations._parse_coax(_coax_output(), mesh).model_dump(mode="json")
    assert calls == [["--coax-rust-field", "2mm"], ["--coax-rust-field", "4mm"]]


@pytest.mark.parametrize("invalid_output", [
    lambda field: _coax_output(),
    lambda field: _coax_output() + b"x" * simulations._COAX_FIELD_OUTPUT_LIMIT,
    lambda field: _coax_field_output(field).replace(b"310000000", b"300000000", 1),
    lambda field: _coax_field_output({**field, "mesh": "4mm"}),
    lambda field: _coax_field_output({**field, "times_s": field["times_s"][:-1]}),
    lambda field: _coax_field_output(field).replace(b"[1.0,1.0,", b"[NaN,1.0,", 1),
    lambda field: _coax_output() + b"[" * 5_000 + b"]" * 5_000,
])
def test_invalid_rust_coax_field_output_is_rejected(invalid_output, monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    raw = invalid_output(_coax_field("2mm"))
    monkeypatch.setattr(simulations.subprocess, "check_output", lambda *_args, **_options: raw)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        response = client.post(RUST_COAX_FIELD_URL, json={"mesh": "2mm"})
        assert response.status_code == 502
        assert response.json() == {
            "detail": "The local Rust coaxial field calculation failed. Check that the desktop solver is up to date.",
        }


@pytest.mark.parametrize("invalid_output", [
    lambda output: b"",
    lambda output: output + b"x" * 32_768,
    lambda output: output.replace(b"antennalab-fdtd", b"other-engine", 1),
    lambda output: output.replace(b"310000000", b"300000000", 1),
    lambda output: output.replace(b"0.8,-0.6", b"nan,-0.6", 1),
    lambda output: output.replace(b"0.8,-0.6", b"1.8,-0.6", 1),
    lambda output: output.replace(b"0.8,-0.6", b"0.8", 1),
    lambda output: output.split(b"1200000000")[0],
])
def test_invalid_coax_solver_output_is_rejected(invalid_output, monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    monkeypatch.setattr(simulations.subprocess, "check_output", lambda *_args, **_options: invalid_output(_coax_output()))
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        response = client.post(f"{URL}/coax-through", json={"mesh": "2mm"})
        assert response.status_code == 502
        assert response.json() == {"detail": "The coaxial line calculation failed."}


def test_coax_solver_rejects_a_concurrent_request_and_can_run_again(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    running, release = Event(), Event()

    def check_output(arguments, **_options):
        running.set()
        assert release.wait(timeout=5)
        if arguments[1] == "--coax-rust-field":
            return _coax_field_output(_coax_field(arguments[-1]))
        if arguments[1] == "--coax-load-study":
            return _coax_load_study_output(_coax_load_study())
        if arguments[1] == "--closed-cavity-study":
            return json.dumps(_closed_cavity_study()).encode("ascii")
        if arguments[1] == "--closed-l-cavity-study":
            return json.dumps(_closed_l_cavity_study()).encode("ascii")
        if arguments[1] == "--cavity-workbench":
            return json.dumps(_closed_cavity_study((128, 80, 160), workbench=True)).encode("ascii")
        if arguments[1] == "--wired-rf-study":
            return json.dumps(_wired_rf_study()).encode("ascii")
        return _coax_output()

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    endpoint = f"{URL}/coax-through"
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client, ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(client.post, endpoint, json={"mesh": "2mm"})
        try:
            assert running.wait(timeout=5)
            assert client.post(endpoint, json={"mesh": "4mm"}).status_code == 409
            assert client.post(RUST_COAX_FIELD_URL, json={"mesh": "4mm"}).status_code == 409
            assert client.post(COAX_LOAD_STUDY_URL, json={}).status_code == 409
            assert client.post(CLOSED_CAVITY_STUDY_URL, json={}).status_code == 409
            assert client.post(CLOSED_L_CAVITY_STUDY_URL, json={}).status_code == 409
            assert client.post(CAVITY_WORKBENCH_URL, json=_CAVITY_WORKBENCH_INPUTS).status_code == 409
            assert client.post(WIRED_RF_STUDY_URL, json=_WIRED_RF_INPUTS).status_code == 409
        finally:
            release.set()
        assert first.result(timeout=5).status_code == 200
        assert client.post(endpoint, json={"mesh": "4mm"}).status_code == 200
        assert client.post(RUST_COAX_FIELD_URL, json={"mesh": "4mm"}).status_code == 200
        assert client.post(COAX_LOAD_STUDY_URL, json={}).status_code == 200
        assert client.post(CLOSED_CAVITY_STUDY_URL, json={}).status_code == 200
        assert client.post(CLOSED_L_CAVITY_STUDY_URL, json={}).status_code == 200
        assert client.post(CAVITY_WORKBENCH_URL, json=_CAVITY_WORKBENCH_INPUTS).status_code == 200
        assert client.post(WIRED_RF_STUDY_URL, json=_WIRED_RF_INPUTS).status_code == 200


def test_solver_output_can_be_read_and_a_run_can_be_cancelled(monkeypatch):
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))
    script = "print('antennalab-fdtd/0.1.0\\n0,0\\n2e-9,-0.5')"
    original_popen = simulations.subprocess.Popen

    def start_test_solver(command, **options):
        return original_popen([*command, "-c", script], **options)

    monkeypatch.setattr(simulations.subprocess, "Popen", start_test_solver)

    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as client:
        first = client.post(f"{URL}/run", json={})
        assert first.status_code == 202
        trace = wait_for_job(client, "completed")["result"]
        assert trace["time_ns"] == [0, 2]
        assert trace["electric_field"] == [0, -0.5]
        assert trace["solver_version"] == "antennalab-fdtd/0.1.0"
        assert trace["reference_field"][0] < 1e-30
        assert trace["max_error_v_per_m"] >= 0.5

        script = "import time\ntime.sleep(30)"
        assert client.post(f"{URL}/run", json={}).status_code == 202
        assert client.post(f"{URL}/run", json={}).status_code == 409
        assert client.post(f"{URL}/cancel", json={}).json()["state"] == "cancelling"
        assert wait_for_job(client, "cancelled")["result"] is None


@pytest.mark.parametrize("data", [b"0,0\n1e-9,nan", b"1e-9,1\n1e-9,0", b"0,0\n1e-9,0", b""])
def test_invalid_traces_are_rejected(data):
    with pytest.raises(ValueError):
        simulations._parse_trace(b"antennalab-fdtd/0.1.0\n" + data, 0.1)


@pytest.mark.parametrize("inner_radius", (0, 24))
def test_round_cavity_only_runs_the_fixed_mode_on_two_grids(monkeypatch, inner_radius):
    inputs = {"outer_radius_mm": 64, "inner_radius_mm": inner_radius, "height_mm": 80}
    expected = simulations._round_cavity_frequency_hz(64, inner_radius)
    study = _closed_cavity_study((128, 80, 128), workbench=True)
    study.update({
        "model_id": "closed-lab-annular-tm010-v1" if inner_radius else "closed-lab-cylinder-tm010-v1",
        "outer_radius_mm": 64, "inner_radius_mm": inner_radius,
        "probe_radius_mm": (64 + inner_radius) // 2 if inner_radius else 0, "expected_frequency_hz": expected,
    })
    for mesh in study["meshes"].values():
        mesh["frequency_hz"] = expected * 0.998
        mesh["volume"]["time_ns"] = 4e9 / expected
    calls = []
    monkeypatch.setattr(simulations, "_find_solver", lambda: Path(sys.executable))

    def check_output(arguments, **_options):
        calls.append(arguments[1:])
        return json.dumps(study).encode("ascii")

    monkeypatch.setattr(simulations.subprocess, "check_output", check_output)
    with TestClient(create_app()) as web:
        assert web.post(ROUND_CAVITY_WORKBENCH_URL, json=inputs).status_code in (404, 405)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert desktop.post(ROUND_CAVITY_WORKBENCH_URL, json=inputs, headers={"Origin": "https://example.com"}).status_code == 403
        for overrides in ({"inner_radius_mm": 8}, {"inner_radius_mm": 40}, {"outer_radius_mm": "64"},
                          {"height_mm": 84}, {"ports": []}):
            assert desktop.post(ROUND_CAVITY_WORKBENCH_URL, json={**inputs, **overrides}).status_code == 422
        response = desktop.post(ROUND_CAVITY_WORKBENCH_URL, json=inputs)
        assert response.status_code == 200, response.text[:200]
        assert response.json()["probe_radius_mm"] == study["probe_radius_mm"]
        assert calls == [["--round-cavity-workbench", "64", str(inner_radius), "80"]]
        study["probe_radius_mm"] += 4
        assert desktop.post(ROUND_CAVITY_WORKBENCH_URL, json=inputs).status_code == 502
