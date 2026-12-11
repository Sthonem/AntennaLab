//! Fixed verification examples for independent solver comparisons.

pub mod cavity;
pub mod closed_l_cavity;
pub mod coax;
pub mod round_cavity;

use super::{LIGHT_SPEED_M_PER_S, PULSE_WIDTH_M, advance_tem};

const COURANT: f64 = 0.5;
const DURATION_S: f64 = 7e-9;

#[derive(Clone, Copy)]
pub enum ReferenceMesh {
    Coarse,
    Refined,
}

/// Return (time, E_y at z=1 m, E_y at z=2 m), in seconds and V/m.
pub fn gaussian_reference_trace(mesh: ReferenceMesh) -> Vec<(f64, f64, f64)> {
    let cells_per_m = match mesh {
        ReferenceMesh::Coarse => 200,
        ReferenceMesh::Refined => 400,
    };
    let cells = 4 * cells_per_m;
    let source = cells_per_m / 2;
    let near = cells_per_m;
    let far = 2 * cells_per_m;
    let dt = COURANT / (cells_per_m as f64 * LIGHT_SPEED_M_PER_S);
    let steps = (DURATION_S / dt).floor() as usize;
    let sigma_s = PULSE_WIDTH_M / LIGHT_SPEED_M_PER_S;
    let gaussian = |time_s: f64| (-0.5 * (time_s / sigma_s - 4.0).powi(2)).exp();

    let mut electric = vec![0.0; cells + 1];
    let mut magnetic = vec![0.0; cells];
    let mut trace = Vec::with_capacity(steps + 1);
    trace.push((0.0, 0.0, 0.0));
    for step in 1..=steps {
        let time_s = step as f64 * dt;
        advance_tem(&mut electric, &mut magnetic, COURANT);
        // Hold E_y at the source plane. The trace ends before a right-end
        // reflection returns to either downstream probe.
        electric[source] = gaussian(time_s);
        trace.push((time_s, electric[near], electric[far]));
    }
    trace
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_probe_delay_agrees_with_light_speed_at_both_resolutions() {
        for mesh in [ReferenceMesh::Coarse, ReferenceMesh::Refined] {
            let trace = gaussian_reference_trace(mesh);
            let near = trace.iter().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap();
            let far = trace.iter().max_by(|a, b| a.2.total_cmp(&b.2)).unwrap();
            let delay = far.0 - near.0;
            assert!((delay - 1.0 / LIGHT_SPEED_M_PER_S).abs() < trace[1].0);
            assert!((near.1 - 1.0).abs() < 0.01 && (far.2 - 1.0).abs() < 0.01);
        }
    }
}
