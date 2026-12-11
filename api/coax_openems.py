"""Run the fixed classroom coax fixture in an existing local openEMS container."""

from contextlib import contextmanager
import json
import logging
import math
import os
from pathlib import Path
import re
from secrets import token_hex
import shutil
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory


_LOG = logging.getLogger(__name__)
_IMAGE = "antennalab-openems-reference:0.37.0"
_FIXTURE_DIR = Path(__file__).resolve().parents[1] / "solver" / "benchmarks" / "coax"
_FIXTURE_FILES = ("openems_fixture.py", "compare_coax.py", "read_coax_field.py", "run_openems_reference.py")
_LOAD_FIXTURE_FILES = ("openems_fixture.py", "run_openems_load.py")
_VERSION = re.compile(r"0\.37\.0(?:[.+-][A-Za-z0-9.+-]+)?")
_FREQUENCIES = range(300_000_000, 1_200_000_001, 10_000_000)
_MAX_OUTPUT_BYTES = 2 * 1024 * 1024
_MAX_LOAD_OUTPUT_BYTES = 128 * 1024
_MAX_TOUCHSTONE_BYTES = 32_768
_COAX_OUTER_RADIUS_M = 0.01 * math.exp(2 * math.pi * 50 / 376.730313668)
_CHECK_SECONDS = 4
_RUN_SECONDS = 45


class OpenEMSUnavailable(Exception):
    """The application cannot reach a supported, pre-existing local image."""


def _local_docker():
    desktop_cli = Path("/Applications/Docker.app/Contents/Resources/bin/docker")
    executable = (str(desktop_cli) if sys.platform == "darwin" and desktop_cli.is_file()
                  else shutil.which("docker"))
    if executable is None or os.name != "posix":
        raise OpenEMSUnavailable()
    sockets = (Path.home() / ".docker" / "run" / "docker.sock", Path("/var/run/docker.sock"))
    socket = next((path for path in sockets if path.is_socket()), None)
    if socket is None:
        raise OpenEMSUnavailable()

    # An external Docker context could send local files to a remote daemon.
    environment = os.environ.copy()
    for variable in ("DOCKER_CONTEXT", "DOCKER_HOST", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"):
        environment.pop(variable, None)
    return [executable, "--host", f"unix://{socket}"], environment


def _fixture_and_image(files=_FIXTURE_FILES):
    if not all((_FIXTURE_DIR / name).is_file() for name in files):
        raise OpenEMSUnavailable()
    command, environment = _local_docker()
    try:
        image = subprocess.check_output(
            [*command, "image", "inspect", "--format", "{{.Id}}", _IMAGE],
            env=environment, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=_CHECK_SECONDS,
        ).decode("ascii").strip()
    except (OSError, subprocess.SubprocessError, UnicodeError) as error:
        raise OpenEMSUnavailable() from error
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
        raise OpenEMSUnavailable()
    return command, environment, image


def available() -> bool:
    try:
        _fixture_and_image()
    except OpenEMSUnavailable:
        return False
    return True


def load_available() -> bool:
    try:
        _fixture_and_image(_LOAD_FIXTURE_FILES)
    except OpenEMSUnavailable:
        return False
    return True


def _matches_axis(values, count, start, step, tolerance):
    return (isinstance(values, list) and len(values) == count
            and all(type(value) in (int, float)
                    and start + i * step - tolerance <= value <= start + i * step + tolerance
                    for i, value in enumerate(values)))


def _validate_field(field, mesh):
    radial_count = 17 if mesh == "2mm" else 9
    axial_count = 61
    time_count = 41
    keys = {"mesh", "drive_port", "phi_rad", "times_s", "r_m", "z_m", "magnitude_vm"}
    if (not isinstance(field, dict) or set(field) != keys or field["mesh"] != mesh
            or type(field["drive_port"]) is not int or field["drive_port"] != 1
            or type(field["phi_rad"]) not in (int, float)
            or not math.pi / 4 - 1e-9 <= field["phi_rad"] <= math.pi / 4 + 1e-9
            or not _matches_axis(field["times_s"], time_count, 1.2e-9, 0.05e-9, 2e-12)
            or not _matches_axis(field["r_m"], radial_count, 0.01,
                                 (_COAX_OUTER_RADIUS_M - 0.01) / (radial_count - 1), 1e-9)
            or not _matches_axis(field["z_m"], axial_count, 0.68, 0.004, 1e-9)):
        raise ValueError("Invalid openEMS coax field axes.")

    frames = field["magnitude_vm"]
    if (not isinstance(frames, list) or len(frames) != time_count or not all(
            isinstance(frame, list) and len(frame) == radial_count * axial_count
            and all(type(value) in (int, float) and 0 <= value <= 1_000 for value in frame)
            for frame in frames
    ) or not any(any(frame) for frame in frames)):
        raise ValueError("Invalid openEMS coax field frames.")


def _read_json_result(path: Path, max_bytes: int):
    # The container can write only to its own output directory. Accept a small
    # regular result file without following links outside that directory.
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as result_file:
        if not stat.S_ISREG(os.fstat(result_file.fileno()).st_mode):
            raise ValueError("The openEMS response must be a regular file.")
        raw = result_file.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise ValueError("The openEMS response is unexpectedly large.")
    return json.loads(raw)


def _read_result(path: Path, mesh: str) -> dict:
    result = _read_json_result(path, _MAX_OUTPUT_BYTES)
    if not isinstance(result, dict) or set(result) - {"field"} != {"mesh", "engine_version", "touchstone"}:
        raise ValueError("Invalid openEMS response.")
    version, touchstone = result["engine_version"], result["touchstone"]
    if (result["mesh"] != mesh or not isinstance(version, str) or not _VERSION.fullmatch(version)
            or not isinstance(touchstone, str) or len(touchstone) > _MAX_TOUCHSTONE_BYTES
            or not touchstone.isascii()):
        raise ValueError("Invalid openEMS provenance or Touchstone response.")

    header, planes, options, *rows = touchstone.splitlines()
    if (header != f"! openEMS {version}, coax TEM, {mesh} cells. Ideal lossless air coax transmission-line benchmark."
            or planes != "! Reference planes: port 1 at 0.68 m, port 2 at 0.92 m, 50 ohms."
            or options != "# Hz S RI R 50" or len(rows) != len(_FREQUENCIES)):
        raise ValueError("Invalid openEMS Touchstone header or sample count.")
    for frequency, row in zip(_FREQUENCIES, rows, strict=True):
        values = list(map(float, row.split()))
        if len(values) != 9 or values[0] != frequency or not all(
            math.hypot(values[index], values[index + 1]) <= 1.002 for index in (1, 3, 5, 7)
        ):
            raise ValueError("Invalid openEMS Touchstone sample.")
    if "field" in result:
        _validate_field(result["field"], mesh)
    return result


@contextmanager
def _reference_output(docker_config, files, script, *arguments):
    docker, environment, image = docker_config
    # A Docker-accessible path on macOS. Use a fresh private directory per run.
    with TemporaryDirectory(prefix="antennalab-openems-", dir=Path("/tmp").resolve()) as directory:
        root = Path(directory)
        fixture = root / "fixture"
        output = root / "output"
        fixture.mkdir()
        output.mkdir()
        for name in files:
            shutil.copyfile(_FIXTURE_DIR / name, fixture / name)

        container = f"antennalab-coax-{token_hex(10)}"
        try:
            subprocess.run(
                [*docker, "run", "--rm", "--name", container, "--pull=never", "--network=none",
                 "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only", "--memory=512m",
                 "--pids-limit=64", "--cpus=2", "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=16m",
                 "--env", "PYTHONDONTWRITEBYTECODE=1", "--env", "OPENBLAS_NUM_THREADS=1",
                 "--mount", f"type=bind,src={fixture},dst=/fixture,readonly",
                 "--mount", f"type=bind,src={output},dst=/output",
                 "--entrypoint", "/opt/openems/venv/bin/python", image,
                 f"/fixture/{script}", *arguments],
                env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=_RUN_SECONDS, check=True,
            )
        except subprocess.TimeoutExpired:
            # Killing the Docker client alone may leave its container running.
            try:
                subprocess.run(
                    [*docker, "rm", "--force", container], env=environment, stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=_CHECK_SECONDS,
                )
            except (OSError, subprocess.SubprocessError):
                _LOG.warning("Could not stop the timed-out openEMS container.")
            raise
        yield output / "result.json"


def run_reference(mesh: str) -> dict:
    if mesh not in ("2mm", "4mm"):
        raise ValueError("Unknown coax mesh.")
    with _reference_output(_fixture_and_image(), _FIXTURE_FILES, "run_openems_reference.py", "--mesh", mesh) as path:
        return _read_result(path, mesh)


def run_load_reference() -> dict:
    settings = _fixture_and_image(_LOAD_FIXTURE_FILES)
    with _reference_output(settings, _LOAD_FIXTURE_FILES, "run_openems_load.py") as path:
        result = _read_json_result(path, _MAX_LOAD_OUTPUT_BYTES)
    if not isinstance(result, dict):
        raise ValueError("Invalid openEMS load response.")
    return result
