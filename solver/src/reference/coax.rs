//! Fixed TEM voltage traces for an ideal 50-ohm air coaxial laboratory line.

use super::{LIGHT_SPEED_M_PER_S, ReferenceMesh, advance_tem};

mod axisymmetric;
pub mod chain;
pub mod load;
mod scattering;
pub use axisymmetric::{AxisymmetricCoax, CoaxField, axisymmetric_coax};
pub use scattering::{CoaxPoint, coax_response};

const COURANT: f64 = 0.25;
const DURATION_S: f64 = 5e-9;
const CENTER_S: f64 = 0.9e-9;
const SIGMA_S: f64 = 0.16e-9;
const LENGTH_MM: usize = 1600;
const PROBES_MM: [usize; 4] = [640, 720, 880, 960];

#[derive(Clone, Copy)]
pub enum DrivePort {
    One,
    Two,
}

fn cell_width_mm(mesh: ReferenceMesh) -> usize {
    match mesh {
        ReferenceMesh::Coarse => 4,
        ReferenceMesh::Refined => 2,
    }
}

fn drive_position_mm(drive: DrivePort) -> usize {
    match drive {
        DrivePort::One => 400,
        DrivePort::Two => 1200,
    }
}

/// Return seconds and the voltage at each of the four axial probes, in volts.
/// The trace ends before the first end-wall echo reaches a probe.
pub fn voltage_trace(mesh: ReferenceMesh, drive: DrivePort) -> Vec<(f64, [f64; 4])> {
    let dz_mm = cell_width_mm(mesh);
    let cells = LENGTH_MM / dz_mm;
    let source = drive_position_mm(drive) / dz_mm;
    let probes = PROBES_MM.map(|z| z / dz_mm);
    let dt_s = COURANT * (dz_mm as f64 * 1e-3) / LIGHT_SPEED_M_PER_S;
    let steps = (DURATION_S / dt_s).floor() as usize;

    let mut voltage = vec![0.0; cells + 1];
    // The TEM update uses line current scaled to voltage units by Z0.
    let mut scaled_current = vec![0.0; cells];
    let mut trace = Vec::with_capacity(steps + 1);
    trace.push((0.0, [0.0; 4]));
    for step in 1..=steps {
        let time_s = step as f64 * dt_s;
        advance_tem(&mut voltage, &mut scaled_current, COURANT);
        let pulse_offset = (time_s - CENTER_S) / SIGMA_S;
        voltage[source] = (-0.5 * pulse_offset.powi(2)).exp();
        trace.push((time_s, probes.map(|index| voltage[index])));
    }
    trace
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coax_drives_are_mirrored_with_correct_flight_times() {
        for mesh in [ReferenceMesh::Coarse, ReferenceMesh::Refined] {
            let left = voltage_trace(mesh, DrivePort::One);
            let right = voltage_trace(mesh, DrivePort::Two);
            assert_eq!(left.len(), right.len());
            for ((time_left, left), (time_right, right)) in left.iter().zip(&right) {
                assert_eq!(time_left, time_right);
                for (a, b) in left.iter().zip(right.iter().rev()) {
                    assert!((a - b).abs() < 1e-12);
                }
            }

            for (probe, z_mm) in PROBES_MM.iter().enumerate() {
                let (peak_s, v) = left.iter().max_by(|a, b| a.1[probe].total_cmp(&b.1[probe])).unwrap();
                let expected_s = CENTER_S + (*z_mm as f64 - 400.0) * 1e-3 / LIGHT_SPEED_M_PER_S;
                assert!((peak_s - expected_s).abs() <= 2.0 * left[1].0);
                assert!((v[probe] - 1.0).abs() <= 0.005);
            }
        }
    }
}
