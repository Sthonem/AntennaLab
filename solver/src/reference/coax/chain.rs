//! Fixed wired cascade: the verified 50 Ω coax through-line followed by a passive T-pad.

use super::ReferenceMesh;
use super::axisymmetric::axisymmetric_response;
use super::scattering::{CoaxPoint, Complex};
use crate::attenuator::resistive_t_pad;

pub const MODEL_ID: &str = "wired-rf-chain-v1";
pub const REFERENCE_OHM: u32 = 50;
pub const COAX_MESH: &str = "2mm";

pub struct ChainPoint {
    pub nominal: CoaxPoint,
    pub s21_min_db: f64,
    pub s21_max_db: f64,
}

pub struct WiredRfStudy {
    pub resistors_ohm: [f64; 3],
    pub tolerance_pct: f64,
    /// T-pad without the line, in Touchstone order S11, S21, S12, S22.
    pub pad_s: [f64; 4],
    pub points: Vec<ChainPoint>,
}

fn cascade(line: [[f64; 2]; 4], pad: [f64; 4]) -> Option<[[f64; 2]; 4]> {
    let [a11, a21, a12, a22] = line.map(Complex::from);
    let [b11, b21, b12, b22] = pad.map(Complex::from);
    // Eliminate the two waves at the connection between the equal-impedance
    // ports, retaining multiple reflections when both networks are mismatched.
    let inverse = (Complex::from(1.0) - a22 * b11).reciprocal()?;
    Some([
        a11 + a12 * b11 * a21 * inverse,
        b21 * a21 * inverse,
        a12 * b12 * inverse,
        b22 + b21 * a22 * b12 * inverse,
    ]
    .map(Complex::parts))
}

fn transmission_db([real, imaginary]: [f64; 2]) -> f64 {
    20.0 * real.hypot(imaginary).log10()
}

pub fn wired_rf_study(resistors: [f64; 3], tolerance_pct: f64) -> Option<WiredRfStudy> {
    if !(0.0..=5.0).contains(&tolerance_pct) {
        return None;
    }
    let evaluate = |[left, shunt, right]: [f64; 3]| resistive_t_pad(left, shunt, right);
    let pad_s = evaluate(resistors)?;
    let tolerance = tolerance_pct / 100.0;
    let corners = if tolerance == 0.0 {
        Vec::new()
    } else {
        (0..8)
            .map(|corner| {
                evaluate(std::array::from_fn(|index| {
                    let sign = if (corner & (1 << index)) == 0 { -1.0 } else { 1.0 };
                    resistors[index] * (1.0 + sign * tolerance)
                }))
            })
            .collect::<Option<Vec<_>>>()?
    };
    let line = axisymmetric_response(ReferenceMesh::Refined, None)?;
    let points = line.into_iter().map(|point| {
        let nominal = cascade(point.scattering, pad_s)?;
        let mut min_db = transmission_db(nominal[1]);
        let mut max_db = min_db;
        for pad in &corners {
            let candidate = transmission_db(cascade(point.scattering, *pad)?[1]);
            if !candidate.is_finite() {
                return None;
            }
            min_db = min_db.min(candidate);
            max_db = max_db.max(candidate);
        }
        if !nominal.iter().flatten().all(|value| value.is_finite())
            || !min_db.is_finite() || !max_db.is_finite() {
            return None;
        }
        Some(ChainPoint {
            nominal: CoaxPoint { frequency_hz: point.frequency_hz, scattering: nominal },
            s21_min_db: min_db,
            s21_max_db: max_db,
        })
    }).collect::<Option<Vec<_>>>()?;
    Some(WiredRfStudy { resistors_ohm: resistors, tolerance_pct, pad_s, points })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(actual: [f64; 2], expected: [f64; 2], limit: f64) {
        assert!((actual[0] - expected[0]).hypot(actual[1] - expected[1]) < limit);
    }

    #[test]
    fn matched_line_rotates_reflection_twice_and_transmission_once() {
        let phase: f64 = -0.7;
        let line = [[0.0, 0.0], [phase.cos(), phase.sin()], [phase.cos(), phase.sin()], [0.0, 0.0]];
        let pad = resistive_t_pad(10.0, 75.0, 30.0).unwrap();
        let points = cascade(line, pad).unwrap();
        near(points[0], [pad[0] * (phase * 2.0).cos(), pad[0] * (phase * 2.0).sin()], 1e-15);
        near(points[1], [pad[1] * phase.cos(), pad[1] * phase.sin()], 1e-15);
        near(points[2], points[1], 1e-15);
        near(points[3], [pad[3], 0.0], 1e-15);
    }

    #[test]
    fn mismatch_preserves_the_internal_reflection_series() {
        let a = [[0.08, 0.0], [0.4, 0.0], [0.4, 0.0], [-0.1, 0.0]];
        let b = [0.3, 0.7, 0.7, -0.2];
        let [s11, s21, s12, s22] = cascade(a, b).unwrap();
        let series = (0..24).map(|order| (-0.03_f64).powi(order)).sum::<f64>();
        near(s11, [0.08 + 0.4 * 0.3 * 0.4 * series, 0.0], 1e-15);
        near(s21, [0.7 * 0.4 * series, 0.0], 1e-15);
        near(s12, s21, 1e-15);
        near(s22, [-0.2 - 0.7 * 0.1 * 0.7 * series, 0.0], 1e-15);
    }

    #[test]
    fn sweeps_two_ports_and_eight_tolerance_corners() {
        let pad = [25.0, 37.5, 25.0];
        let nominal = wired_rf_study(pad, 0.0).unwrap();
        let corners = wired_rf_study(pad, 5.0).unwrap();
        assert_eq!(nominal.points.len(), 91);
        assert_eq!(nominal.points[0].nominal.frequency_hz, 300_000_000);
        assert_eq!(nominal.points[90].nominal.frequency_hz, 1_200_000_000);
        for (index, base) in nominal.points.iter().enumerate() {
            let variation = &corners.points[index];
            let s21_db = transmission_db(base.nominal.scattering[1]);
            assert!((s21_db - 20.0 * f64::log10(1.0 / 3.0)).abs() < 1e-5);
            assert_eq!(base.s21_min_db, s21_db);
            assert_eq!(base.s21_max_db, s21_db);
            assert_eq!(base.nominal.scattering, variation.nominal.scattering);
            assert!(variation.s21_min_db < s21_db && s21_db < variation.s21_max_db);
            near(base.nominal.scattering[0], [0.0, 0.0], 1e-5);
        }
    }

    #[test]
    fn rejects_invalid_values_and_keeps_extreme_valid_s21_finite() {
        assert!(wired_rf_study([0.01, 37.5, 25.0], 1.0).is_none());
        assert!(wired_rf_study([100_000.0, 37.5, 25.0], 0.01).is_none());
        assert!(wired_rf_study([25.0, 37.5, 25.0], f64::INFINITY).is_none());
        assert!(wired_rf_study([25.0, 37.5, 25.0], 5.01).is_none());
        let study = wired_rf_study([100_000.0, 0.01, 100_000.0], 0.0).unwrap();
        assert!(study.points.iter().all(|point| point.s21_min_db.is_finite() && point.s21_max_db < -100.0));
    }
}
