"""Verify the fixed closed L-shaped vacuum teaching cavity with SciPy."""

import argparse
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import eigsh


MODEL_ID = "closed-l-reference-tm1-v1"
DIMENSIONS_MM = (128, 112, 128)
FOOTPRINT_MM = ((0, 0), (128, 0), (128, 72), (64, 72), (64, 128), (0, 128))
STEPS_MM = (8, 4, 1, 0.5)
LIGHT_SPEED_M_S = 299_792_458
LONGITUDINAL_K_M = math.pi / (DIMENSIONS_MM[1] * 1e-3)


def interior_mask(x_mm, z_mm):
    return ((x_mm > 0) & (x_mm < 128) & (z_mm > 0) & (z_mm < 128)
            & ((x_mm < 64) | (z_mm < 72)))


def solve_transverse(step_mm):
    coordinates = np.arange(0, 128 + step_mm, step_mm)
    mask = interior_mask(coordinates[:, None], coordinates[None, :])
    count = int(mask.sum())
    keys = np.full(mask.shape, -1)
    keys[mask] = np.arange(count)
    rows = [np.arange(count)]
    columns = [rows[0]]
    values = [np.full(count, 4.0)]
    for first, second in ((keys[:-1, :], keys[1:, :]), (keys[:, :-1], keys[:, 1:])):
        edge = (first >= 0) & (second >= 0)
        a, b = first[edge], second[edge]
        rows.extend((a, b))
        columns.extend((b, a))
        values.extend((np.full(a.size, -1.0), np.full(a.size, -1.0)))
    matrix = coo_matrix((np.concatenate(values),
                         (np.concatenate(rows), np.concatenate(columns))),
                        shape=(count, count)).tocsc()
    eigenvalue, eigenvector = eigsh(
        matrix, k=1, sigma=0, which="LM", tol=1e-11, v0=np.ones(count),
    )
    discrete_eigenvalue = float(eigenvalue[0])
    shape = eigenvector[:, 0]
    if not math.isfinite(discrete_eigenvalue) or discrete_eigenvalue <= 0:
        raise ValueError("Failed to verify the fixed L transverse eigenvalue.")
    residual = float(np.linalg.norm(matrix @ shape - discrete_eigenvalue * shape)
                     / discrete_eigenvalue)
    if not math.isfinite(residual) or residual > 1e-8:
        raise ValueError("Unexpected residual in the fixed L transverse eigenproblem.")
    u = np.zeros(mask.shape)
    u[mask] = shape / shape[np.argmax(np.abs(shape))]
    step_m = step_mm * 1e-3
    transverse_eigenvalue_m2 = discrete_eigenvalue / step_m**2
    frequency_hz = LIGHT_SPEED_M_S / (2 * math.pi) * math.sqrt(
        transverse_eigenvalue_m2 + LONGITUDINAL_K_M**2,
    )
    return {
        "frequency_hz": frequency_hz,
        "transverse_eigenvalue_m2": transverse_eigenvalue_m2,
        "interior_nodes": count,
        "eigen_residual": residual,
    }, u


def verify_volume(run, step_mm, reference, transverse):
    volume = run["volume"]
    axes = [np.asarray(volume[name]) for name in ("x_mm", "y_mm", "z_mm")]
    for axis, end in zip(axes, DIMENSIONS_MM, strict=True):
        if not np.array_equal(axis, np.arange(0, end + 8, 8)):
            raise ValueError("Unexpected fixed L volume axes.")
    x, y, z = axes
    field = np.asarray(volume["electric_v_m"], dtype=float).reshape(
        (len(x), len(y), len(z)),
    )
    if (volume["time_ns"] != 0 or not np.isfinite(field).all()
            or field.min() < 0 or abs(field.max() - 1) > 1e-9):
        raise ValueError("Unexpected fixed L field normalization.")

    missing = (x[:, None] > 64) & (z[None, :] > 72)
    if np.max(abs(field[missing[:, None, :].repeat(len(y), axis=1)])) > 1e-12:
        raise ValueError("The removed corner contains a field sample.")
    # Interior samples keep the independent centered gradient. Wall probes
    # are excluded because a solver may use different one-sided sampling.
    interior = interior_mask(x[:, None], z[None, :])
    stride = 8 // step_mm
    ux, uz = np.gradient(transverse, step_mm * 1e-3)
    axial_phase = y[None, :, None] * (1e-3 * LONGITUDINAL_K_M)
    axial_field = transverse[::stride, ::stride][:, None, :] * np.cos(axial_phase)
    transverse_field = (np.hypot(ux, uz)[::stride, ::stride][:, None, :]
                        * np.sin(axial_phase) * (LONGITUDINAL_K_M / reference["transverse_eigenvalue_m2"]))
    predicted = np.hypot(axial_field, transverse_field).transpose(0, 2, 1)[interior]
    actual = field.transpose(0, 2, 1)[interior]
    fit = np.vdot(actual, predicted) / np.vdot(predicted, predicted)
    shape_error = float(np.linalg.norm(actual - fit * predicted) / np.linalg.norm(actual))
    if shape_error > 0.005:
        raise ValueError("The fixed L field disagrees with its independent discrete mode.")
    return {
        "volume_shape": list(field.shape),
        "removed_corner_samples": int(missing.sum()) * len(y),
        "relative_interior_field_rms_error": shape_error,
    }


def verify_worker(executable, references, shapes):
    result = json.loads(subprocess.check_output(
        [executable, "--closed-l-cavity-study"], timeout=15,
    ))
    if (result["model_id"] != MODEL_ID
            or result["dimensions_mm"] != list(DIMENSIONS_MM)
            or set(result["meshes"]) != {"8mm", "4mm"}):
        raise ValueError("Unexpected solver result for the fixed L fixture.")
    checks = {}
    for step in (8, 4):
        mesh = f"{step}mm"
        run = result["meshes"][mesh]
        expected = references[step]["frequency_hz"]
        error = run["frequency_hz"] - expected
        if abs(error) > expected * 2e-6:
            raise ValueError("The fixed L frequency disagrees with its discrete reference.")
        checks[mesh] = {
            "solver_frequency_hz": run["frequency_hz"],
            "difference_to_matching_discrete_reference_hz": error,
            "difference_to_half_millimeter_reference_hz": (
                run["frequency_hz"] - references[0.5]["frequency_hz"]
            ),
            **verify_volume(run, step, references[step], shapes[step]),
        }
    return {"solver_version": result["solver_version"], "mesh_checks": checks}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--solver", type=Path, help="Check the local Rust executable as well.")
    parser.add_argument("--output", type=Path, help="Write the verification report to this file.")
    args = parser.parse_args()
    references, shapes = {}, {}
    for step in STEPS_MM:
        references[step], shapes[step] = solve_transverse(step)
    frequencies = [ref["frequency_hz"] for ref in references.values()]
    differences = np.diff(frequencies)
    if not (np.all(differences < 0) or np.all(differences > 0)):
        raise ValueError("Refining the fixed L reference did not produce a monotone sequence.")
    report = {
        "model_id": MODEL_ID,
        "dimensions_mm": DIMENSIONS_MM,
        "footprint_xz_mm": FOOTPRINT_MM,
        "method": "Independent SciPy sparse Dirichlet eigenproblem plus a fixed p=1 along Y.",
        "reference_steps": {f"{step:g}mm": reference for step, reference in references.items()},
        "half_millimeter_reference_hz": references[0.5]["frequency_hz"],
        "one_to_half_millimeter_abs_change_hz": abs(frequencies[-1] - frequencies[-2]),
        "reference_note": "The 0.5 mm value is a refined numerical estimate.",
        "worker_verified": bool(args.solver),
    }
    if args.solver:
        report.update(verify_worker(args.solver.resolve(), references, shapes))
    report["passed"] = True
    payload = json.dumps(report, indent=2, allow_nan=False) + "\n"
    if args.output:
        args.output.write_text(payload, encoding="utf-8")
    print(payload, end="")


if __name__ == "__main__":
    main()
