"""Read sampled field magnitudes from the fixed coax fixture's openEMS dump."""

import numpy as np
from openEMS.utilities import HDF5Dump

from openems_fixture import FIELD_PHI_RAD, FIELD_Z_M, INNER_RADIUS_M, MESHES, OUTER_RADIUS_M


def read_field(path, mesh):
    """Return r-major |E| samples in V/m at the recorded times, in seconds."""
    _, radial_cells, _ = MESHES[mesh]
    expected_radial = np.linspace(INNER_RADIUS_M, OUTER_RADIUS_M, radial_cells + 1)
    expected_axial = np.linspace(*FIELD_Z_M, 61)
    # The pulse crosses the two reference planes around 1.83 and 2.63 ns.
    # Keep 41 recorded frames covering both arrivals and the pulse tails.
    target_times = np.linspace(1.2e-9, 3.2e-9, 41)

    with HDF5Dump(path) as dump:
        coordinates = dump.GetMesh()
        radial, phi, axial = coordinates["lines"]
        if (coordinates["type"] != 1 or coordinates["names"] != ["rho", "alpha", "z"]
                or not dump.IsTD() or int(dump.file.attrs.get("dump_type", -1)) != 0
                or radial.shape != expected_radial.shape or axial.shape != expected_axial.shape
                or phi.shape != (1,) or not np.isclose(phi[0], FIELD_PHI_RAD, rtol=0, atol=1e-9)
                or not np.allclose(radial, expected_radial, rtol=0, atol=1e-9)
                or not np.allclose(axial, expected_axial, rtol=0, atol=1e-9)):
            raise ValueError("Unexpected openEMS coax electric-field coordinates.")

        times = dump.GetTimes()
        if times.size < 2 or not np.isfinite(times).all() or not np.all(np.diff(times) > 0):
            raise ValueError("Invalid openEMS field time axis.")
        indexes = [int(np.argmin(np.abs(times - target))) for target in target_times]
        selected_times = times[indexes]
        if len(set(indexes)) != len(target_times) or np.max(np.abs(selected_times - target_times)) > 2e-12:
            raise ValueError("Missing openEMS field frames near the requested times.")

        magnitudes = []
        for index in indexes:
            vector = dump.GetFieldAtIndex(t_idx=index)
            if vector.shape != (3, radial.size, 1, axial.size) or not np.isfinite(vector).all():
                raise ValueError("Invalid openEMS electric-field vector samples.")
            # HDF5Dump returns components first in physical mesh order. For
            # |E| the vector basis does not affect the Euclidean norm.
            magnitudes.append(np.linalg.norm(vector[:, :, 0, :], axis=0))

    if not np.max(magnitudes) > 0:
        raise ValueError("The openEMS electric-field recording is empty.")

    return {
        "mesh": mesh,
        "drive_port": 1,
        "phi_rad": float(phi[0]),
        "times_s": selected_times.tolist(),
        "r_m": radial.tolist(),
        "z_m": axial.tolist(),
        "magnitude_vm": [frame.ravel().tolist() for frame in magnitudes],
    }
