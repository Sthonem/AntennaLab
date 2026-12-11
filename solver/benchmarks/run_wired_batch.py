"""Run named cases of AntennaLab's fixed coax + resistor T-pad model."""

import argparse
import csv
import json
import math
from pathlib import Path
import re
import subprocess
from tempfile import NamedTemporaryFile


CASES = ("case_id", "left_ohm", "shunt_ohm", "right_ohm", "tolerance_pct")
PARAMETERS = ("s11", "s21", "s12", "s22")
FREQUENCIES = list(range(300_000_000, 1_200_000_001, 10_000_000))
COLUMNS = (
    "case_id", "solver_version", "model_id", "coax_mesh", "reference_ohm",
    *CASES[1:], "frequency_hz",
    *(f"{parameter}_{part}" for parameter in PARAMETERS for part in ("re", "im")),
    "s21_min_db", "s21_max_db",
)
DEFAULT_SOLVER = Path(__file__).resolve().parents[1] / "target" / "release" / "antennalab-fdtd"


def read_cases(source):
    with source.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != list(CASES):
            raise ValueError(f"Use this CSV header: {','.join(CASES)}.")
        ids = set()
        for row in reader:
            name = row["case_id"]
            if (
                set(row) != set(CASES) or name is None
                or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", name)
                or name in ids
            ):
                raise ValueError(f"Invalid or duplicate case identifier on line {reader.line_num}.")
            try:
                numeric = tuple(float(row[key]) for key in CASES[1:])
            except (TypeError, ValueError) as error:
                raise ValueError(f"Invalid numeric input on line {reader.line_num}.") from error
            left, shunt, right, tolerance = numeric
            fraction = tolerance / 100
            if not (
                all(math.isfinite(value) for value in numeric)
                and 0 <= tolerance <= 5
                and all(0.01 <= value * (1 - fraction) <= value * (1 + fraction) <= 100_000
                        for value in (left, shunt, right))
            ):
                raise ValueError(f"Resistor or tolerance range error on line {reader.line_num}.")
            ids.add(name)
            yield name, numeric
        if not ids:
            raise ValueError("The CSV contains no cases.")


def run_case(solver, name, inputs):
    process = subprocess.run(
        [str(solver), "--wired-rf-study", *(str(value) for value in inputs)],
        capture_output=True, check=False, timeout=10,
    )
    if process.returncode or not 0 < len(process.stdout) <= 256 * 1024:
        raise ValueError(f"The Rust solver could not compute case {name}.")
    try:
        result = json.loads(process.stdout)
        if not (
            result["model_id"] == "wired-rf-chain-v1"
            and re.fullmatch(r"antennalab-fdtd/\d+\.\d+\.\d+", result["solver_version"])
            and result["frequency_hz"] == FREQUENCIES
            and result["reference_ohm"] == 50 and result["coax_mesh"] == "2mm"
            and all(len(result[key]) == len(FREQUENCIES) for key in (*PARAMETERS, "s21_min_db", "s21_max_db"))
            and [*result["resistors_ohm"], result["tolerance_pct"]] == list(inputs)
        ):
            raise ValueError("Wrong model, input, or frequency grid.")
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(f"Invalid solver output for case {name}.") from error

    for i, hz in enumerate(FREQUENCIES):
        pairs = [result[key][i] for key in PARAMETERS]
        values = [*(part for pair in pairs for part in pair), result["s21_min_db"][i], result["s21_max_db"][i]]
        if len(values) != 10 or not all(type(value) in (int, float) and math.isfinite(value) for value in values):
            raise ValueError(f"Invalid complex sweep in case {name}.")
        yield (
            name, result["solver_version"], result["model_id"], result["coax_mesh"], result["reference_ohm"],
            *inputs, hz, *values,
        )


def export_batch(solver, source, output):
    if source.resolve() == output.resolve():
        raise ValueError("Choose a different path for the output CSV.")
    temp_path = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=output.parent, delete=False) as temp:
            temp_path = Path(temp.name)
            writer = csv.writer(temp)
            writer.writerow(COLUMNS)
            for name, inputs in read_cases(source):
                writer.writerows(run_case(solver, name, inputs))
        temp_path.replace(output)
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--solver", type=Path, default=DEFAULT_SOLVER, help="Path to the built AntennaLab Rust solver")
    parser.add_argument("--input", type=Path, required=True, help="Case CSV")
    parser.add_argument("--output", type=Path, required=True, help="Sweep CSV")
    args = parser.parse_args()
    try:
        export_batch(args.solver.resolve(), args.input, args.output)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
