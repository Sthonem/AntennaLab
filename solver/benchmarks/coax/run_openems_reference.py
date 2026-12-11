"""Generate a fresh two-port Touchstone result for the fixed openEMS coax fixture."""

import argparse
import json
from pathlib import Path

from compare_coax import MESHES, metrics, solve_two_port, touchstone
from openems_fixture import FIELD_DUMP_NAME, __version__, run
from read_coax_field import read_field


def run_reference(mesh, output):
    for drive in (1, 2):
        run(mesh, drive, output / f"drive-{drive}", capture_field=drive == 1)
    traces = [output / f"drive-{drive}" / "trace.csv" for drive in (1, 2)]
    s, leakage, tail = solve_two_port(traces, MESHES[mesh])
    if not metrics(s, leakage, tail, mesh)["passed"]:
        raise ValueError("The fixed openEMS coax fixture failed its analytical checks.")

    touchstone_path = output / "coax.s2p"
    touchstone(touchstone_path, s, f"openEMS {__version__}, coax TEM, {mesh} cells")
    result = {
        "mesh": mesh,
        "engine_version": __version__,
        "touchstone": touchstone_path.read_text(encoding="ascii"),
        "field": read_field(output / "drive-1" / f"{FIELD_DUMP_NAME}.h5", mesh),
    }
    (output / "result.json").write_text(json.dumps(result, separators=(",", ":"), allow_nan=False), encoding="ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mesh", choices=MESHES, required=True)
    args = parser.parse_args()
    run_reference(args.mesh, Path("/output"))
