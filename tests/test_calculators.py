"""Validation tests.

The patch test reproduces the worked example from Balanis, *Antenna Theory*
(rectangular microstrip patch, transmission-line model) — a published
reference, which is the strongest evidence the formulas are implemented right.
"""
import math

import pytest

from engine import (get, all_antennas, to_hz,
                    SUBSTRATES, SUBSTRATE_BY_NAME, BANDS, BAND_BY_NAME)


def test_balanis_patch_example():
    """RT/duroid 5880: f = 10 GHz, εr = 2.2, h = 1.588 mm.

    Balanis: W ≈ 11.86 mm, εeff ≈ 1.972, ΔL ≈ 0.81 mm, L ≈ 9.06 mm.
    """
    res = get("microstrip_patch").calculate(
        {"frequency": 10e9, "er": 2.2, "h": 1.588}
    )
    out = {o.key: o.value for o in res.outputs}
    assert out["width"] == pytest.approx(11.86, rel=0.01)
    assert out["eps_eff"] == pytest.approx(1.972, rel=0.01)
    assert out["delta_L"] == pytest.approx(0.81, rel=0.02)
    assert out["length"] == pytest.approx(9.06, rel=0.01)


def test_fr4_patch_2g4_sanity():
    """FR-4 patch at 2.4 GHz lands in the textbook ~38 × ~29 mm range."""
    res = get("microstrip_patch").calculate(
        {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "tan_d": 0.02}
    )
    out = {o.key: o.value for o in res.outputs}
    assert out["width"] == pytest.approx(38.04, rel=0.02)
    assert out["length"] == pytest.approx(29.44, rel=0.02)


def test_wavelength_2g4():
    out = {o.key: o.value for o in
           get("wavelength").calculate({"frequency": 2.4e9}).outputs}
    assert out["wavelength"] == pytest.approx(124.91, rel=0.005)
    assert out["quarter"] == pytest.approx(31.23, rel=0.005)


def test_dipole_arm_is_quarter_wave():
    out = {o.key: o.value for o in
           get("dipole").calculate({"frequency": 2.4e9, "k": 1.0}).outputs}
    # With k = 1 each arm is exactly λ/4.
    assert out["arm_length"] == pytest.approx(out["wavelength"] / 4, rel=1e-6)


def test_freq_units():
    assert to_hz(2.4, "GHz") == pytest.approx(2.4e9)
    assert to_hz(915, "MHz") == pytest.approx(915e6)


def test_registry_has_all_four():
    names = {a.name for a in all_antennas()}
    assert {"wavelength", "dipole", "monopole", "microstrip_patch"} <= names


def test_high_er_triggers_warning():
    res = get("microstrip_patch").calculate(
        {"frequency": 2.4e9, "er": 9.8, "h": 0.635, "tan_d": 0.0001}
    )
    assert any("εr" in n.message for n in res.warnings)


def test_substrate_library_loaded():
    names = {s.name for s in SUBSTRATES}
    assert "FR-4 (Standard)" in names
    assert "Rogers RT/duroid 5880" in names
    assert "Taconic RF-35" in names
    fr4 = SUBSTRATE_BY_NAME["FR-4 (Standard)"]
    assert fr4.er == 4.4 and fr4.tan_d == 0.02
    assert 1.6 in fr4.thicknesses_mm
    assert fr4.max_freq_ghz == 3.0


def test_band_presets_loaded():
    names = {b.name for b in BANDS}
    assert "Wi-Fi 2.4 GHz" in names
    assert "LoRa 868 MHz (EU)" in names
    assert BAND_BY_NAME["GPS L1"].frequency_hz == pytest.approx(1575.42e6)


def test_freq_beyond_substrate_max_warns():
    """FR-4 (≤3 GHz) used at 5.8 GHz should flag the frequency limit."""
    fr4 = SUBSTRATE_BY_NAME["FR-4 (Standard)"]
    res = get("microstrip_patch").calculate(
        {"frequency": 5.8e9, "er": fr4.er, "h": 1.6,
         "tan_d": fr4.tan_d, "max_freq_ghz": fr4.max_freq_ghz}
    )
    assert any("exceeds" in n.message for n in res.warnings)


def test_inset_feed_outputs():
    """FR-4 patch at 2.4 GHz: edge resistance, inset depth and 50 Ω line are sane."""
    out = {o.key: o.value for o in get("microstrip_patch").calculate(
        {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 50}).outputs}
    assert out["edge_resistance"] > 50                 # so an inset is needed
    assert 0 < out["inset_depth"] < out["length"]      # inset sits inside the patch
    assert 2.5 < out["feed_line_width"] < 3.5          # ~3 mm on 1.6 mm FR-4


def test_feedline_synthesis_known_value():
    from engine.calculators.microstrip_patch import microstrip_width_over_height
    assert microstrip_width_over_height(50, 4.4) == pytest.approx(1.9, abs=0.15)


def test_te1_surface_wave_is_critical():
    """Thick, high-εr substrate at high frequency crosses the TE1 cutoff."""
    res = get("microstrip_patch").calculate(
        {"frequency": 20e9, "er": 10.0, "h": 2.0})
    assert any(n.severity == "CRITICAL" for n in res.warnings)


def test_warnings_are_structured_notes():
    res = get("microstrip_patch").calculate(
        {"frequency": 5.8e9, "er": 4.4, "h": 1.6, "max_freq_ghz": 3.0})
    assert res.warnings
    assert all(hasattr(n, "severity") and hasattr(n, "message")
               for n in res.warnings)


def test_yagi_uda():
    out = {o.key: o.value for o in get("yagi_uda").calculate(
        {"frequency": 2.4e9, "n_directors": 3}).outputs}
    assert out["wavelength"] == pytest.approx(124.91, rel=0.01)
    assert out["reflector_len"] == pytest.approx(0.495 * 124.91, rel=0.01)
    assert out["n_elements"] == 5            # reflector + driven + 3 directors
    assert out["gain"] > 0


def test_helical_axial_mode():
    out = {o.key: o.value for o in get("helical").calculate(
        {"frequency": 2.4e9, "turns": 10, "pitch_angle": 13,
         "circumference_ratio": 1.0}).outputs}
    assert out["circumference"] == pytest.approx(124.91, rel=0.01)   # C = 1·λ
    assert out["diameter"] == pytest.approx(124.91 / math.pi, rel=0.01)
    assert out["gain"] > 0 and out["hpbw"] > 0


def test_registry_has_eight_antennas():
    names = {a.name for a in all_antennas()}
    assert {"wavelength", "dipole", "monopole", "microstrip_patch", "yagi_uda",
            "helical", "pyramidal_horn", "linear_array"} <= names


def test_pyramidal_horn():
    out = {o.key: o.value for o in get("pyramidal_horn").calculate(
        {"frequency": 10e9, "target_gain": 20}).outputs}
    assert out["gain"] == pytest.approx(20, abs=0.5)        # achieves the target
    assert out["aperture_width"] > out["aperture_height"]   # a1 > b1
    assert out["horn_length"] > 0


def test_linear_array_uniform_and_chebyshev():
    out = {o.key: o.value for o in get("linear_array").calculate(
        {"frequency": 2.4e9, "n_elements": 8, "spacing": 0.5,
         "scan_angle": 0, "sidelobe_db": 20}).outputs}
    assert out["element_spacing"] == pytest.approx(124.91 / 2, rel=0.01)   # λ/2
    assert out["directivity_uniform"] == pytest.approx(10 * math.log10(8), rel=0.05)
    assert 0 < out["taper_efficiency"] <= 100
    # The Chebyshev taper trades directivity for lower side lobes.
    assert out["directivity_cheby"] <= out["directivity_uniform"] + 1e-6


def test_array_grating_lobe_warning():
    res = get("linear_array").calculate(
        {"frequency": 2.4e9, "n_elements": 8, "spacing": 1.0, "scan_angle": 0})
    assert any("grating" in n.message.lower() for n in res.warnings)


def test_radiation_patterns():
    for name in ("dipole", "monopole", "linear_array"):
        p = get(name).pattern({"frequency": 2.4e9})
        assert p is not None
        assert len(p["angles_deg"]) == len(p["level_db"]) > 10
        assert max(p["level_db"]) == pytest.approx(0.0, abs=0.1)   # normalized
    assert get("wavelength").pattern({"frequency": 2.4e9}) is None


def test_chebyshev_sidelobe_level():
    import numpy as np
    p = get("linear_array").pattern(
        {"frequency": 2.4e9, "n_elements": 12, "sidelobe_db": 25})
    ang = np.array(p["angles_deg"]); db = np.array(p["level_db"])
    # side lobes sit at the design level
    assert db[np.abs(ang) > 12].max() == pytest.approx(-25, abs=1.5)


def test_patch_s11_response_and_optimizer():
    r = get("microstrip_patch").response(
        {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 50})
    assert r["matched_resistance_ohm"] == pytest.approx(50, abs=2)   # scipy matched
    assert min(r["s11_db"]) < -20                                     # resonance dip
    assert r["bandwidth_mhz"] > 0
    assert len(r["freqs_ghz"]) == len(r["s11_db"])
    # the scipy optimum agrees with the analytical inset depth
    out = {o.key: o.value for o in get("microstrip_patch").calculate(
        {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 50}).outputs}
    assert r["matched_inset_mm"] == pytest.approx(out["inset_depth"], rel=0.02)
    assert get("dipole").response({"frequency": 2.4e9}) is None
