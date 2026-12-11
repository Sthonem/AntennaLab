//! Fixed comparison of matched and resistively terminated laboratory coax lines.

use super::{COURANT, LENGTH_MM, LIGHT_SPEED_M_PER_S, ReferenceMesh, advance_tem, cell_width_mm};

pub const CHARACTERISTIC_OHM: f64 = 50.0;
pub const LOAD_OHM: f64 = 75.0;
pub const EXPECTED_GAMMA: f64 = (LOAD_OHM - CHARACTERISTIC_OHM) / (LOAD_OHM + CHARACTERISTIC_OHM);
const PROBE_MM: usize = 920;
const INITIAL_CENTER_M: f64 = 0.4;
const PULSE_WIDTH_M: f64 = 0.048;
const SAMPLE_COUNT: usize = 301;
const SAMPLE_STEP_NS: f64 = 0.025;
const DURATION_NS: f64 = (SAMPLE_COUNT - 1) as f64 * SAMPLE_STEP_NS;
pub const EXPECTED_DELAY_NS: f64 = 2.0 * (LENGTH_MM - PROBE_MM) as f64 * 1e6 / LIGHT_SPEED_M_PER_S;

pub struct LoadTrace {
    pub time_ns: Vec<f64>,
    pub incident_v: Vec<f64>,
    pub reflected_v: Vec<f64>,
    pub measured_gamma: f64,
    pub measured_delay_ns: f64,
}

fn initial_pulse(z_m: f64) -> f64 {
    let offset = (z_m - INITIAL_CENTER_M) / PULSE_WIDTH_M;
    (-0.5 * offset.powi(2)).exp()
}

fn trace(mesh: ReferenceMesh, resistance: f64) -> (f64, Vec<f64>) {
    let dz_mm = cell_width_mm(mesh);
    let dz_m = dz_mm as f64 * 1e-3;
    let dt_s = COURANT * dz_m / LIGHT_SPEED_M_PER_S;
    let dt_ns = dt_s * 1e9;
    let cells = LENGTH_MM / dz_mm;
    let probe = PROBE_MM / dz_mm;
    let steps = (DURATION_NS / dt_ns).ceil() as usize;

    let mut voltage: Vec<_> = (0..=cells).map(|i| initial_pulse(i as f64 * dz_m)).collect();
    // Z0 times the right-going current, stored on cell centers at t = −dt/2.
    let mut current: Vec<_> = (0..cells)
        .map(|i| initial_pulse((i as f64 + 0.5) * dz_m + LIGHT_SPEED_M_PER_S * dt_s / 2.0))
        .collect();
    // A left-end echo cannot return to the probe in the recorded interval.
    voltage[0] = 0.0;
    let load_admittance = CHARACTERISTIC_OHM / resistance;
    let load_weight = COURANT * load_admittance;

    let mut samples = Vec::with_capacity(steps + 1);
    samples.push(voltage[probe]);
    for _ in 0..steps {
        advance_tem(&mut voltage, &mut current, COURANT);
        // Current balance on the last half-cell with the load current set by
        // Ohm's law at the time midpoint. There is no prescribed reflected pulse.
        voltage[cells] = ((1.0 - load_weight) * voltage[cells]
            + 2.0 * COURANT * current[cells - 1])
            / (1.0 + load_weight);
        samples.push(voltage[probe]);
    }
    (dt_ns, samples)
}

fn pulse_peak(samples: &[f64], dt_ns: f64) -> Option<(f64, f64)> {
    let (index, &center) = samples.iter().enumerate().max_by(|a, b| a.1.abs().total_cmp(&b.1.abs()))?;
    let before = *samples.get(index.checked_sub(1)?)?;
    let after = *samples.get(index + 1)?;
    let curvature = before - 2.0 * center + after;
    let offset = (before - after) / (2.0 * curvature);
    let value = center - 0.25 * (before - after) * offset;
    let time_ns = (index as f64 + offset) * dt_ns;
    (time_ns.is_finite() && value.is_finite()).then_some((time_ns, value))
}

fn value_at(samples: &[f64], step: f64) -> f64 {
    let previous = step.floor() as usize;
    let fraction = step - previous as f64;
    let next = (previous + 1).min(samples.len() - 1);
    samples[previous] + fraction * (samples[next] - samples[previous])
}

/// Compare the same right-going pulse with 50 Ω and 75 Ω at the far end.
pub fn load_trace(mesh: ReferenceMesh) -> Option<LoadTrace> {
    let (dt_ns, incident) = trace(mesh, CHARACTERISTIC_OHM);
    let (_, loaded) = trace(mesh, LOAD_OHM);
    // Calibrate at the same probe with the 50 Ω control, removing its small
    // numerical reflection and the unchanged incoming pulse.
    let reflected: Vec<_> = loaded.iter().zip(&incident).map(|(a, b)| a - b).collect();
    let (incident_time, incident_peak) = pulse_peak(&incident, dt_ns)?;
    let (reflection_time, reflection_peak) = pulse_peak(&reflected, dt_ns)?;
    if incident_peak <= 0.0 || reflection_time <= incident_time {
        return None;
    }

    // Display both resolutions on the same time grid. Peak metrics use the
    // native time steps above so plot resampling cannot move the result.
    let time_ns: Vec<_> = (0..SAMPLE_COUNT).map(|i| i as f64 * SAMPLE_STEP_NS).collect();
    let values = |samples: &[f64]| time_ns.iter().map(|time| value_at(samples, time / dt_ns)).collect();
    Some(LoadTrace {
        incident_v: values(&incident),
        reflected_v: values(&reflected),
        time_ns,
        measured_gamma: reflection_peak / incident_peak,
        measured_delay_ns: reflection_time - incident_time,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_matched_control_leaves_no_significant_return() {
        for mesh in [ReferenceMesh::Coarse, ReferenceMesh::Refined] {
            let (dt_ns, control) = trace(mesh, CHARACTERISTIC_OHM);
            let first_peak = (1e-3 * PROBE_MM as f64 - INITIAL_CENTER_M) * 1e9 / LIGHT_SPEED_M_PER_S;
            let (peak_time, peak_voltage) = pulse_peak(&control, dt_ns).unwrap();
            assert!((peak_time - first_peak).abs() < 0.003);
            assert!((peak_voltage - 1.0).abs() < 0.001);
            let return_start = ((first_peak + EXPECTED_DELAY_NS - 0.5) / dt_ns) as usize;
            assert!(control[return_start..].iter().all(|sample| sample.abs() < 0.001));
        }
    }

    #[test]
    fn a_resistive_load_returns_a_positive_pulse_and_refinement_reduces_error() {
        let coarse = load_trace(ReferenceMesh::Coarse).unwrap();
        let fine = load_trace(ReferenceMesh::Refined).unwrap();
        assert_eq!(coarse.time_ns, fine.time_ns);
        for report in [&coarse, &fine] {
            assert_eq!(report.time_ns.len(), SAMPLE_COUNT);
            assert!((report.measured_gamma - EXPECTED_GAMMA).abs() < 0.001);
            assert!((report.measured_delay_ns - EXPECTED_DELAY_NS).abs() < 0.01);
            let reflected_peak = report.reflected_v.iter().copied().fold(0.0_f64, f64::max);
            assert!((reflected_peak - 0.2).abs() < 0.001);
            assert!(report.reflected_v[..100].iter().all(|sample| sample.abs() < 1e-10));
        }
        assert!((fine.measured_gamma - EXPECTED_GAMMA).abs() < (coarse.measured_gamma - EXPECTED_GAMMA).abs());
        assert!((fine.measured_delay_ns - EXPECTED_DELAY_NS).abs() < (coarse.measured_delay_ns - EXPECTED_DELAY_NS).abs());
    }
}
