//! A fixed, one-dimensional TEM demonstration in vacuum.

pub mod attenuator;
pub mod reference;

pub const LIGHT_SPEED_M_PER_S: f64 = 299_792_458.0;
pub const PULSE_CENTER_M: f64 = 1.0;
pub const PULSE_WIDTH_M: f64 = 0.08;
pub const PROBE_M: f64 = 2.0;
const CELL_WIDTH_M: f64 = 0.005;
const CELLS: usize = 800;
const PROBE_INDEX: usize = 400;
const COURANT: f64 = 0.9;
const DURATION_S: f64 = 6e-9;

fn pulse(distance_m: f64) -> f64 {
    (-0.5 * (distance_m / PULSE_WIDTH_M).powi(2)).exp()
}

fn advance_tem(electric: &mut [f64], magnetic: &mut [f64], courant: f64) {
    for (h, e) in magnetic.iter_mut().zip(electric.windows(2)) {
        *h -= courant * (e[1] - e[0]);
    }
    let last = electric.len() - 1;
    for (e, h) in electric[1..last].iter_mut().zip(magnetic.windows(2)) {
        *e -= courant * (h[1] - h[0]);
    }
}

/// Return (time in seconds, E_y in volts per meter) at the fixed probe.
pub fn parallel_plate_trace() -> Vec<(f64, f64)> {
    let dt = COURANT * CELL_WIDTH_M / LIGHT_SPEED_M_PER_S;
    let steps = (DURATION_S / dt).floor() as usize;
    let mut electric: Vec<_> = (0..=CELLS)
        .map(|i| pulse(i as f64 * CELL_WIDTH_M - PULSE_CENTER_M))
        .collect();
    // Store -Z0 H_x on cell centers, staggered back by half a time step.
    let mut magnetic: Vec<_> = (0..CELLS)
        .map(|i| {
            let z = (i as f64 + 0.5) * CELL_WIDTH_M;
            pulse(z + LIGHT_SPEED_M_PER_S * dt / 2.0 - PULSE_CENTER_M)
        })
        .collect();
    // The run ends before the pulse reaches the far boundary. Both end nodes
    // are held at zero, and only the interior electric field is stepped.
    electric[0] = 0.0;
    electric[CELLS] = 0.0;

    let mut trace = Vec::with_capacity(steps + 1);
    trace.push((0.0, electric[PROBE_INDEX]));
    for step in 1..=steps {
        advance_tem(&mut electric, &mut magnetic, COURANT);
        trace.push((step as f64 * dt, electric[PROBE_INDEX]));
    }
    trace
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vacuum_trace_agrees_with_the_traveling_gaussian() {
        let trace = parallel_plate_trace();
        assert_eq!(trace.len(), 400);
        let mut max_error: f64 = 0.0;
        for (time, electric) in &trace {
            let expected = pulse(PROBE_M - PULSE_CENTER_M - LIGHT_SPEED_M_PER_S * time);
            assert!(time.is_finite() && electric.is_finite());
            max_error = max_error.max((expected - electric).abs());
        }
        assert!(max_error < 0.001, "peak error {max_error:.6} V/m");

        let peak_time = trace.iter().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0;
        let expected_time = (PROBE_M - PULSE_CENTER_M) / LIGHT_SPEED_M_PER_S;
        assert!((peak_time - expected_time).abs() < trace[1].0);
    }
}
