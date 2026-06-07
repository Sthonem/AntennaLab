"""Phase 3 — engineering depth: efficiency, sensitivity sweep, DXF, openEMS."""
import pytest

from engine import get
from export import export_dxf, export_openems


def _patch(**over):
    inp = {"frequency": 2.4e9, "er": 4.4, "h": 1.6,
           "target_impedance": 50, "tan_d": 0.02}
    inp.update(over)
    return inp


def test_efficiency_in_outputs_and_range():
    out = {o.key: o.value for o in get("microstrip_patch").calculate(_patch()).outputs}
    assert "efficiency" in out
    assert 30 < out["efficiency"] < 75            # FR-4 patch is lossy


def test_efficiency_low_loss_beats_fr4():
    rt = {o.key: o.value for o in get("microstrip_patch").calculate(
        {"frequency": 10e9, "er": 2.2, "h": 1.588, "tan_d": 0.0009}).outputs}
    fr4 = {o.key: o.value for o in get("microstrip_patch").calculate(_patch()).outputs}
    assert rt["efficiency"] > 90                   # RT/duroid 5880 is efficient
    assert fr4["efficiency"] < rt["efficiency"]


def test_sensitivity_shape_and_sign():
    s = get("microstrip_patch").sensitivity(_patch())
    assert len(s["er_sweep"]) == len(s["er_fres_ghz"]) == 41
    mid = s["er_fres_ghz"][len(s["er_fres_ghz"]) // 2]
    assert mid == pytest.approx(2.4, abs=0.01)     # nominal reproduces f0
    assert s["mhz_per_0p1_er"] < 0                 # higher εr -> lower f_res
    assert get("dipole").sensitivity({"frequency": 2.4e9}) is None


def test_dxf_export():
    geo = get("microstrip_patch").calculate(_patch()).geometry
    data = export_dxf(geo)
    assert isinstance(data, bytes) and len(data) > 500
    assert b"SECTION" in data and b"LWPOLYLINE" in data


def test_openems_export_embeds_dims():
    res = get("microstrip_patch").calculate(_patch())
    script = export_openems(_patch(), res.geometry)
    assert script.startswith("#!/usr/bin/env python3")
    assert "openEMS" in script and "AddLumpedPort" in script
    assert f"{res.geometry['W']:.4f}" in script     # computed width is embedded
