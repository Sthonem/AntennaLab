"""Cover the fixed coax reference boundary and defensive output validation."""

from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import subprocess
from threading import Event

from fastapi.testclient import TestClient
import pytest

from api import coax_openems
from api.main import create_app


_URL = "/api/simulations/coax-openems"
_LOAD_URL = "/api/simulations/coax-load-openems"
_VERSION = "0.37.0.post1.dev1+g305df56aa"
_REFERENCE_DIR = (Path(__file__).resolve().parents[1] / "frontend" / "src" / "features"
                  / "simulations" / "references")


def _reference(mesh):
    return {
        "mesh": mesh,
        "engine_version": _VERSION,
        "touchstone": (_REFERENCE_DIR / f"openems-coax-{mesh}.s2p").read_text(encoding="ascii"),
    }


def _load_reference():
    times = [index * 0.025 for index in range(301)]
    return {
        "model_id": "coax-load-study-v1",
        "engine_version": _VERSION,
        "characteristic_ohm": 50,
        "load_ohm": 75,
        "expected_gamma": 0.2,
        "expected_delay_ns": 1.36 / 299_792_458 * 1e9,
        "meshes": {
            mesh: {
                "time_ns": times,
                "incident_v": [math.exp(-((time_ns - 1.73) / 0.16) ** 2) for time_ns in times],
                "reflected_v": [gamma * math.exp(-((time_ns - 6.27) / 0.16) ** 2) for time_ns in times],
                "measured_gamma": gamma,
                "measured_delay_ns": 4.54,
            }
            for mesh, gamma in (("4mm", 0.2003), ("2mm", 0.2001))
        },
    }


def test_load_reference_is_desktop_only_and_accepts_only_an_empty_request(monkeypatch):
    calls = []
    result = _load_reference()

    def run():
        calls.append(True)
        return result

    monkeypatch.setattr(coax_openems, "load_available", lambda: True)
    monkeypatch.setattr(coax_openems, "run_load_reference", run)
    with TestClient(create_app()) as web:
        assert web.get(_LOAD_URL).status_code == 404
        assert web.post(_LOAD_URL, json={}).status_code in (404, 405)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert desktop.get(_LOAD_URL).json() == {"available": True}
        for payload in ({"load_ohm": 50}, {"mesh": "4mm"}, {"input": "/tmp/model"}):
            assert desktop.post(_LOAD_URL, json=payload).status_code == 422
        assert desktop.post(_LOAD_URL, json={}, headers={"Origin": "https://example.test"}).status_code == 403
        response = desktop.post(_LOAD_URL, json={})
        assert response.status_code == 200
        assert response.json() == result
    assert calls == [True]


def test_load_reference_shares_openems_lock_with_through_line(monkeypatch):
    running, release = Event(), Event()

    def run_load():
        running.set()
        assert release.wait(timeout=5)
        return _load_reference()

    monkeypatch.setattr(coax_openems, "run_reference", _reference)
    monkeypatch.setattr(coax_openems, "run_load_reference", run_load)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop, ThreadPoolExecutor() as pool:
        attempt = pool.submit(desktop.post, _LOAD_URL, json={})
        try:
            assert running.wait(timeout=5)
            assert desktop.post(_URL, json={"mesh": "4mm"}).status_code == 409
            assert desktop.post(_LOAD_URL, json={}).status_code == 409
        finally:
            release.set()
        assert attempt.result(timeout=5).status_code == 200
        assert desktop.post(_URL, json={"mesh": "4mm"}).status_code == 200
        assert desktop.post(_LOAD_URL, json={}).status_code == 200


def test_unavailable_or_invalid_load_reference_does_not_disable_through_line(monkeypatch):
    def missing():
        raise coax_openems.OpenEMSUnavailable()

    monkeypatch.setattr(coax_openems, "load_available", lambda: False)
    monkeypatch.setattr(coax_openems, "run_load_reference", missing)
    monkeypatch.setattr(coax_openems, "run_reference", _reference)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert desktop.get(_LOAD_URL).json() == {"available": False}
        assert desktop.post(_LOAD_URL, json={}).status_code == 503
        for changes in ({"engine_version": "antennalab-fdtd/0.5.0"}, {"load_ohm": 100}, {"meshes": {}}):
            monkeypatch.setattr(coax_openems, "run_load_reference", lambda: {**_load_reference(), **changes})
            assert desktop.post(_LOAD_URL, json={}).status_code == 502
        assert desktop.post(_URL, json={"mesh": "4mm"}).status_code == 200


def test_load_runner_mounts_only_fixed_files_and_caps_output(monkeypatch, tmp_path):
    docker = ["/usr/local/bin/docker", "--host", "unix:///var/run/docker.sock"]
    image = "sha256:" + "a" * 64
    for name in (*coax_openems._LOAD_FIXTURE_FILES, "excluded.py"):
        (tmp_path / name).write_text("", encoding="ascii")
    monkeypatch.setattr(coax_openems, "_FIXTURE_DIR", tmp_path)
    monkeypatch.setattr(coax_openems, "_fixture_and_image", lambda files: (docker, {}, image))
    result = _load_reference()
    mounts = []

    def run(command, **options):
        assert command[:len(docker) + 1] == [*docker, "run"]
        assert command[-2:] == [image, "/fixture/run_openems_load.py"]
        assert "--pull=never" in command and "--network=none" in command and "--read-only" in command
        assert options["timeout"] == 45
        fixture, output = (
            Path(value.split(",")[1].removeprefix("src=")) for value in command if value.startswith("type=bind,")
        )
        mounts.extend((fixture, output))
        assert sorted(path.name for path in fixture.iterdir()) == sorted(coax_openems._LOAD_FIXTURE_FILES)
        path = output / "result.json"
        if len(mounts) == 2:
            path.write_text(json.dumps(result), encoding="ascii")
        else:
            path.write_bytes(b"x" * (coax_openems._MAX_LOAD_OUTPUT_BYTES + 1))

    monkeypatch.setattr(coax_openems.subprocess, "run", run)
    assert coax_openems.run_load_reference() == result
    with pytest.raises(ValueError, match="unexpectedly large"):
        coax_openems.run_load_reference()
    assert all(not path.exists() for path in mounts)


def test_openems_run_is_desktop_only_and_has_a_closed_request_shape(monkeypatch):
    calls = []

    def run(mesh):
        calls.append(mesh)
        return _reference(mesh)

    monkeypatch.setattr(coax_openems, "available", lambda: True)
    monkeypatch.setattr(coax_openems, "run_reference", run)
    with TestClient(create_app()) as web:
        assert web.get(_URL).status_code == 404
        assert web.post(_URL, json={"mesh": "4mm"}).status_code in (404, 405)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert desktop.get(_URL).json() == {"available": True}
        assert desktop.post(_URL, json={"mesh": "4mm", "file": "/tmp/model"}).status_code == 422
        assert desktop.post(_URL, json={"mesh": "3mm"}).status_code == 422
        assert desktop.post(_URL, json={"mesh": "2mm"}, headers={"Origin": "https://example.test"}).status_code == 403
        response = desktop.post(_URL, json={"mesh": "2mm"})
        assert response.status_code == 200
        assert response.json() == _reference("2mm")
    assert calls == ["2mm"]


def test_image_unavailable_leaves_desktop_available(monkeypatch):
    def missing():
        raise coax_openems.OpenEMSUnavailable()

    monkeypatch.setattr(coax_openems, "_fixture_and_image", missing)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        assert desktop.get(_URL).json() == {"available": False}
        assert desktop.post(_URL, json={"mesh": "2mm"}).status_code == 503
        assert desktop.get("/api/simulations/status").status_code == 200


def test_openems_container_cleanup_and_local_only_options(monkeypatch):
    docker = ["/usr/local/bin/docker", "--host", "unix:///var/run/docker.sock"]
    image = "sha256:" + "a" * 64
    monkeypatch.setattr(coax_openems, "_fixture_and_image", lambda: (docker, {}, image))
    calls = []

    def timeout(command, **options):
        calls.append(command)
        if command[len(docker)] == "run":
            assert "--pull=never" in command and "--network=none" in command
            assert "--cap-drop=ALL" in command and "--security-opt=no-new-privileges" in command
            assert "--read-only" in command and command.count("--mount") == 2
            assert command[-3:] == ["/fixture/run_openems_reference.py", "--mesh", "4mm"]
            assert image in command and options["timeout"] == 45
            raise subprocess.TimeoutExpired(command, options["timeout"])

    monkeypatch.setattr(coax_openems.subprocess, "run", timeout)
    with pytest.raises(subprocess.TimeoutExpired):
        coax_openems.run_reference("4mm")
    container = calls[0][calls[0].index("--name") + 1]
    assert calls[1] == [*docker, "rm", "--force", container]
    mounts = [value.split(",")[1].removeprefix("src=") for value in calls[0] if value.startswith("type=bind,")]
    assert len(mounts) == 2 and all(not Path(path).exists() for path in mounts)


def test_openems_result_validates_mesh_provenance_shape_and_samples(tmp_path):
    path = tmp_path / "result.json"
    reference = _reference("4mm")
    path.write_text(json.dumps(reference), encoding="ascii")
    assert coax_openems._read_result(path, "4mm") == reference
    with pytest.raises(ValueError):
        coax_openems._read_result(path, "2mm")
    link = tmp_path / "link"
    link.symlink_to(path)
    with pytest.raises(OSError):
        coax_openems._read_result(link, "4mm")

    source = reference["touchstone"]
    malformed = [source.replace("# Hz S RI R 50", "# Hz S RI R 75"),
                 source.replace("300000000", "299000000", 1), source[:100], "x" * 33_000]
    lines = source.splitlines()
    first_row = lines[3].split()
    first_row[1] = "nan"
    lines[3] = " ".join(first_row)
    malformed.append("\n".join(lines))
    for touchstone in malformed:
        path.write_text(json.dumps({**reference, "touchstone": touchstone}), encoding="ascii")
        with pytest.raises(ValueError):
            coax_openems._read_result(path, "4mm")


def test_openems_field_payload_validates_axes_and_radial_major_frame_sizes(tmp_path, monkeypatch):
    mesh = "4mm"
    radial = [0.01 + i * (coax_openems._COAX_OUTER_RADIUS_M - 0.01) / 8 for i in range(9)]
    field = {
        "mesh": mesh,
        "drive_port": 1,
        "phi_rad": math.pi / 4,
        "times_s": [1.2e-9 + i * 0.05e-9 for i in range(41)],
        "r_m": radial,
        "z_m": [0.68 + i * 0.004 for i in range(61)],
        "magnitude_vm": [[1.0] * (9 * 61) for _ in range(41)],
    }
    path = tmp_path / "result.json"
    reference = {**_reference(mesh), "field": field}
    path.write_text(json.dumps(reference), encoding="ascii")
    assert coax_openems._read_result(path, mesh) == reference

    monkeypatch.setattr(coax_openems, "run_reference", lambda _: reference)
    with TestClient(create_app(desktop=True), base_url="http://127.0.0.1") as desktop:
        response = desktop.post(_URL, json={"mesh": mesh})
        assert response.status_code == 200
        assert response.json()["field"] == field

    for replacement in (
        {"drive_port": 2}, {"mesh": "2mm"}, {"phi_rad": 0.0},
        {"z_m": list(reversed(field["z_m"]))}, {"times_s": field["times_s"][:-1]},
        {"magnitude_vm": [field["magnitude_vm"][0][:-1], *field["magnitude_vm"][1:]]},
        {"magnitude_vm": [[0.0] * (9 * 61) for _ in range(41)]},
        {"magnitude_vm": [[-1.0, *field["magnitude_vm"][0][1:]], *field["magnitude_vm"][1:]]},
    ):
        malformed = {**reference, "field": {**field, **replacement}}
        path.write_text(json.dumps(malformed), encoding="ascii")
        with pytest.raises(ValueError):
            coax_openems._read_result(path, mesh)
