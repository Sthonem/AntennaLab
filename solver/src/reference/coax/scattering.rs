//! Recover modal S-parameters at the two fixed reference planes.

use std::f64::consts::TAU;
use std::ops::{Add, Mul, Sub};

use super::{COURANT, DrivePort, LIGHT_SPEED_M_PER_S, PROBES_MM, ReferenceMesh};
use super::{cell_width_mm, voltage_trace};

const PROBE_OFFSET_M: f64 = (PROBES_MM[1] - PROBES_MM[0]) as f64 * 0.0005;
const FREQUENCIES_HZ: std::ops::RangeInclusive<u64> = 300_000_000..=1_200_000_000;
const FREQUENCY_STEP_HZ: usize = 10_000_000;

#[derive(Clone, Copy, Default)]
pub(super) struct Complex(f64, f64);

impl Complex {
    fn scale(self, factor: f64) -> Self {
        Self(self.0 * factor, self.1 * factor)
    }

    pub(super) fn reciprocal(self) -> Option<Self> {
        let norm_squared = self.0 * self.0 + self.1 * self.1;
        if !norm_squared.is_finite() || norm_squared < 1e-12 {
            return None;
        }
        Some(Self(self.0 / norm_squared, -self.1 / norm_squared))
    }

    pub(super) fn parts(self) -> [f64; 2] {
        [self.0, self.1]
    }
}

impl From<f64> for Complex {
    fn from(real: f64) -> Self {
        Self(real, 0.0)
    }
}

impl From<[f64; 2]> for Complex {
    fn from([real, imaginary]: [f64; 2]) -> Self {
        Self(real, imaginary)
    }
}

impl Add for Complex {
    type Output = Self;

    fn add(self, rhs: Self) -> Self {
        Self(self.0 + rhs.0, self.1 + rhs.1)
    }
}

impl Sub for Complex {
    type Output = Self;

    fn sub(self, rhs: Self) -> Self {
        Self(self.0 - rhs.0, self.1 - rhs.1)
    }
}

impl Mul for Complex {
    type Output = Self;

    fn mul(self, rhs: Self) -> Self {
        Self(self.0 * rhs.0 - self.1 * rhs.1, self.0 * rhs.1 + self.1 * rhs.0)
    }
}

fn waves_at_planes(
    trace: &[(f64, [f64; 4])],
    omega: f64,
    distance_phase: f64,
) -> ([Complex; 2], [Complex; 2]) {
    let mut voltage = [Complex::default(); 4];
    for &(time_s, probes) in trace {
        let (sin, cos) = (-omega * time_s).sin_cos();
        for (sum, probe) in voltage.iter_mut().zip(probes) {
            *sum = *sum + Complex(cos * probe, sin * probe);
        }
    }
    let (sin, cos) = distance_phase.sin_cos();
    let mut incoming = [Complex::default(); 2];
    let mut outgoing = [Complex::default(); 2];
    for (port, pair) in voltage.chunks_exact(2).enumerate() {
        let sum = (pair[0] + pair[1]).scale(0.5 / cos);
        let difference = (pair[0] - pair[1]) * Complex(0.0, -0.5 / sin);
        let forward = (sum + difference).scale(0.5);
        let reverse = (sum - difference).scale(0.5);
        (incoming[port], outgoing[port]) = if port == 0 {
            (forward, reverse)
        } else {
            (reverse, forward)
        };
    }
    (incoming, outgoing)
}

pub struct CoaxPoint {
    pub frequency_hz: u64,
    /// Real and imaginary components in Touchstone order: S11, S21, S12, S22.
    pub scattering: [[f64; 2]; 4],
}

/// Compute the fixed line's four complex S-parameters from both FDTD drives.
pub fn coax_response(mesh: ReferenceMesh) -> Option<Vec<CoaxPoint>> {
    let left = voltage_trace(mesh, DrivePort::One);
    let right = voltage_trace(mesh, DrivePort::Two);
    response_from_traces(mesh, &left, &right)
}

pub(super) fn response_from_traces(
    mesh: ReferenceMesh,
    left: &[(f64, [f64; 4])],
    right: &[(f64, [f64; 4])],
) -> Option<Vec<CoaxPoint>> {
    let dz_m = cell_width_mm(mesh) as f64 * 1e-3;
    let dt_s = COURANT * dz_m / LIGHT_SPEED_M_PER_S;
    FREQUENCIES_HZ
        .step_by(FREQUENCY_STEP_HZ)
        .map(|frequency_hz| {
            let omega = TAU * frequency_hz as f64;
            // Use the Yee dispersion relation only to translate probes to
            // the reference planes, as in the independent Python benchmark.
            let k = 2.0 * (f64::sin(omega * dt_s / 2.0) / COURANT).asin() / dz_m;
            let distance_phase = k * PROBE_OFFSET_M;
            let ([a11, a21], [b11, b21]) = waves_at_planes(left, omega, distance_phase);
            let ([a12, a22], [b12, b22]) = waves_at_planes(right, omega, distance_phase);
            // Each drive is a column in b = S a. Equal 50 Ω port normalizations cancel.
            let inv_det = (a11 * a22 - a12 * a21).reciprocal()?;
            let scattering = [
                (b11 * a22 - b12 * a21) * inv_det,
                (b21 * a22 - b22 * a21) * inv_det,
                (b12 * a11 - b11 * a12) * inv_det,
                (b22 * a11 - b21 * a12) * inv_det,
            ]
            .map(Complex::parts);
            Some(CoaxPoint {
                frequency_hz,
                scattering,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coax_response_matches_theory_and_improves_with_refinement() {
        let mut phase_errors = Vec::new();
        for mesh in [ReferenceMesh::Coarse, ReferenceMesh::Refined] {
            let points = coax_response(mesh).unwrap();
            assert_eq!(points.len(), 91);
            let mut worst_phase: f64 = 0.0;
            for (point, expected_hz) in points.iter().zip(FREQUENCIES_HZ.step_by(FREQUENCY_STEP_HZ)) {
                assert_eq!(point.frequency_hz, expected_hz);
                let phase = -TAU * expected_hz as f64 * 0.24 / LIGHT_SPEED_M_PER_S;
                let (sin, cos) = phase.sin_cos();
                let [s11, s21, s12, s22] = point.scattering;
                for [re, im] in [s11, s22] {
                    assert!(re.hypot(im) <= 0.002);
                }
                for [re, im] in [s21, s12] {
                    assert!((20.0 * re.hypot(im).log10()).abs() <= 0.015);
                    let error = Complex(re, im) * Complex(cos, -sin);
                    worst_phase = worst_phase.max(error.1.atan2(error.0).abs().to_degrees());
                }
                assert!((s21[0] - s12[0]).hypot(s21[1] - s12[1]) <= 0.002);
            }
            phase_errors.push(worst_phase);
        }
        assert!(phase_errors[0] <= 0.25);
        assert!(phase_errors[1] <= 0.08);
        assert!(phase_errors[1] < phase_errors[0]);
    }
}
