import pytest

from engine import get
from engine.calculators.microstrip_patch import _s11_threshold_band


def test_patch_response_reports_analytical_and_modeled_bandwidths():
    response = get("microstrip_patch").response(
        {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 50}
    )

    band = response["s11_threshold_band"]
    assert response["bandwidth_mhz"] == 26.29
    assert response["fractional_bw_pct"] == 1.096
    assert response["s11_threshold_db"] == -10
    assert band["bandwidth_mhz"] == pytest.approx(17.53, abs=0.01)
    assert band["low_ghz"] == pytest.approx(2.3912531, abs=0.000005)
    assert band["high_ghz"] == pytest.approx(2.4087803, abs=0.000005)


def test_threshold_band_contains_only_the_contiguous_resonance_interval():
    band = _s11_threshold_band(
        [1, 2, 3, 4, 5, 6, 7], [-5, -15, -5, -15, -10, -5, -15], 3, -10,
    )

    assert band == {"low_ghz": 3.5, "high_ghz": 5, "bandwidth_mhz": 1500}


@pytest.mark.parametrize(
    "s11_db",
    [
        [-12, -15, -5],  # lower edge clipped
        [-5, -15, -12],  # upper edge clipped
        [-15, -5, -15],  # resonance above threshold
        [-5, -10, -5],   # touches the threshold at a single point
    ],
)
def test_threshold_band_is_unknown_without_two_resolved_edges(s11_db):
    assert _s11_threshold_band([2.3, 2.4, 2.5], s11_db, 1, -10) is None
