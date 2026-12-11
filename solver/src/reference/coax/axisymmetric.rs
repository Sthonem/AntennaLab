//! Axisymmetric Yee solve of the fixed air-filled coaxial benchmark.

use std::f64::consts::FRAC_PI_4;

use super::{
    CENTER_S, COURANT, DURATION_S, DrivePort, LENGTH_MM, LIGHT_SPEED_M_PER_S, PROBES_MM,
    ReferenceMesh, SIGMA_S, cell_width_mm, drive_position_mm,
};
use super::scattering::{CoaxPoint, response_from_traces};

const INNER_RADIUS_M: f64 = 0.01;
// Vacuum coaxial line: r_o = r_i exp(2π Z0 / η0), Z0 = 50 Ω.
const OUTER_RADIUS_M: f64 = 0.023023037165384192;
const SECTION_START_MM: usize = 680;
const SECTION_END_MM: usize = 920;
const SECTION_SPACING_MM: usize = 4;
const FRAME_COUNT: usize = 41;
const FIRST_FRAME_S: f64 = 1.2e-9;
const FRAME_SPACING_S: f64 = 0.05e-9;

type ProbeTrace = Vec<(f64, [f64; 4])>;

pub struct CoaxField {
    pub times_s: Vec<f64>,
    pub r_m: Vec<f64>,
    pub z_m: Vec<f64>,
    /// Electric magnitude in V/m; each frame is ordered by radius then z.
    pub magnitude_vm: Vec<Vec<f64>>,
}

impl CoaxField {
    pub const PHI_RAD: f64 = FRAC_PI_4;
}

pub struct AxisymmetricCoax {
    pub points: Vec<CoaxPoint>,
    pub field: CoaxField,
}

struct AnnularGrid {
    radius: Vec<f64>,
    mid_radius: Vec<f64>,
    radial_step_m: f64,
    c_dt_over_dr: f64,
    // E_r: radial edge centers and axial nodes.
    er: Vec<Vec<f64>>,
    // E_z: radial nodes and axial edge centers.
    ez: Vec<Vec<f64>>,
    // η0 H_phi: radial and axial edge centers.
    h: Vec<Vec<f64>>,
}

impl AnnularGrid {
    fn new(radial_cells: usize, axial_cells: usize, axial_step_m: f64) -> Self {
        let radial_step_m = (OUTER_RADIUS_M - INNER_RADIUS_M) / radial_cells as f64;
        let radius: Vec<_> = (0..=radial_cells)
            .map(|i| INNER_RADIUS_M + i as f64 * radial_step_m)
            .collect();
        let mid_radius = radius.windows(2).map(|r| (r[0] + r[1]) / 2.0).collect();
        Self {
            radius,
            mid_radius,
            radial_step_m,
            c_dt_over_dr: COURANT * axial_step_m / radial_step_m,
            er: vec![vec![0.0; axial_cells + 1]; radial_cells],
            ez: vec![vec![0.0; axial_cells]; radial_cells + 1],
            h: vec![vec![0.0; axial_cells]; radial_cells],
        }
    }

    fn advance(&mut self) {
        for ((h_row, er_row), ez_pair) in self.h.iter_mut().zip(&self.er).zip(self.ez.windows(2))
        {
            // Faraday: ∂t H_phi = (∂r E_z − ∂z E_r)/μ0.
            for (((h, er), z_lo), z_hi) in h_row
                .iter_mut()
                .zip(er_row.windows(2))
                .zip(&ez_pair[0])
                .zip(&ez_pair[1])
            {
                *h += self.c_dt_over_dr * (z_hi - z_lo) - COURANT * (er[1] - er[0]);
            }
        }
        for (er_row, h_row) in self.er.iter_mut().zip(&self.h) {
            let last = er_row.len() - 1;
            // Ampère radial component; PEC end walls keep tangential E_r zero.
            for (er, h) in er_row[1..last].iter_mut().zip(h_row.windows(2)) {
                *er -= COURANT * (h[1] - h[0]);
            }
        }
        let outer = self.ez.len() - 1;
        for (j, (ez_row, h_pair)) in self.ez[1..outer]
            .iter_mut()
            .zip(self.h.windows(2))
            .enumerate()
        {
            // Ampère axial component: the annular face receives a difference
            // of circumferential fluxes. Tangential E_z is zero at both walls.
            let radial_scale = self.c_dt_over_dr / self.radius[j + 1];
            let low = self.mid_radius[j];
            let high = self.mid_radius[j + 1];
            for ((ez, h_lo), h_hi) in ez_row.iter_mut().zip(&h_pair[0]).zip(&h_pair[1]) {
                *ez += radial_scale * (high * h_hi - low * h_lo);
            }
        }
    }

    fn set_drive(&mut self, source: usize, time_s: f64) {
        let pulse_offset = (time_s - CENTER_S) / SIGMA_S;
        let pulse = (-0.5 * pulse_offset.powi(2)).exp();
        for (row, radius) in self.er.iter_mut().zip(&self.mid_radius) {
            // The prescribed TEM hard source occupies this plane only.
            row[source] = pulse / radius;
        }
    }

    fn voltage_at(&self, z: usize) -> f64 {
        self.radial_step_m * self.er.iter().map(|row| row[z]).sum::<f64>()
    }

    fn electric_at(&self, r: usize, z: usize) -> f64 {
        let er = match r {
            0 => self.er[0][z],
            outer if outer == self.er.len() => self.er[outer - 1][z],
            _ => (self.er[r - 1][z] + self.er[r][z]) / 2.0,
        };
        // At a radial wall the tangential E_z row is exactly zero.
        let ez = (self.ez[r][z - 1] + self.ez[r][z]) / 2.0;
        er.hypot(ez)
    }
}

fn solve(mesh: ReferenceMesh, drive: DrivePort, field: Option<&mut CoaxField>) -> ProbeTrace {
    let dz_mm = cell_width_mm(mesh);
    let axial_cells = LENGTH_MM / dz_mm;
    let radial_cells = match mesh {
        ReferenceMesh::Coarse => 8,
        ReferenceMesh::Refined => 16,
    };
    let dz_m = dz_mm as f64 * 1e-3;
    let dt_s = COURANT * dz_m / LIGHT_SPEED_M_PER_S;
    let steps = (DURATION_S / dt_s).floor() as usize;
    let source = drive_position_mm(drive) / dz_mm;
    let probes = PROBES_MM.map(|z| z / dz_mm);
    let z_ticks: Vec<_> = (SECTION_START_MM..=SECTION_END_MM)
        .step_by(SECTION_SPACING_MM)
        .collect();
    let capture_steps: Vec<_> = (0..FRAME_COUNT)
        .map(|i| ((FIRST_FRAME_S + i as f64 * FRAME_SPACING_S) / dt_s).round() as usize)
        .collect();

    let mut grid = AnnularGrid::new(radial_cells, axial_cells, dz_m);
    let mut field = field;
    if let Some(recording) = field.as_deref_mut() {
        recording.r_m.clone_from(&grid.radius);
        recording.z_m = z_ticks.iter().map(|z| *z as f64 / 1000.0).collect();
    }
    let mut trace = Vec::with_capacity(steps + 1);
    trace.push((0.0, [0.0; 4]));
    for step in 1..=steps {
        let time_s = step as f64 * dt_s;
        grid.advance();
        grid.set_drive(source, time_s);
        trace.push((time_s, probes.map(|z| grid.voltage_at(z))));
        if let Some(recording) = field.as_deref_mut() {
            if capture_steps.get(recording.times_s.len()) == Some(&step) {
                let mut frame = Vec::with_capacity(grid.radius.len() * z_ticks.len());
                for r in 0..grid.radius.len() {
                    frame.extend(z_ticks.iter().map(|z| grid.electric_at(r, z / dz_mm)));
                }
                recording.times_s.push(time_s);
                recording.magnitude_vm.push(frame);
            }
        }
    }
    trace
}

/// Solve both port excitations. Retain the electric slice for the first drive.
pub fn axisymmetric_coax(mesh: ReferenceMesh) -> Option<AxisymmetricCoax> {
    let mut field = CoaxField {
        times_s: Vec::with_capacity(FRAME_COUNT),
        r_m: Vec::new(),
        z_m: Vec::new(),
        magnitude_vm: Vec::with_capacity(FRAME_COUNT),
    };
    let points = axisymmetric_response(mesh, Some(&mut field))?;
    Some(AxisymmetricCoax { points, field })
}

pub(super) fn axisymmetric_response(mesh: ReferenceMesh, field: Option<&mut CoaxField>) -> Option<Vec<CoaxPoint>> {
    let left = solve(mesh, DrivePort::One, field);
    let right = solve(mesh, DrivePort::Two, None);
    response_from_traces(mesh, &left, &right)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn axial_electric_field_responds_to_radial_magnetic_flux() {
        let mut grid = AnnularGrid::new(8, 16, 0.004);
        grid.h[1][7] = 1.0;
        grid.advance();
        assert!(grid.ez[1][7] > 0.0);
        assert!(grid.ez[2][7] < 0.0);
        assert_eq!(grid.ez[0][7], 0.0);
        assert_eq!(grid.ez[8][7], 0.0);
        assert_eq!(grid.er[1][0], 0.0);
        assert_eq!(grid.er[1][16], 0.0);
    }

    #[test]
    fn solved_pulse_crosses_the_cut_and_returns_the_expected_scattering() {
        for (mesh, radial_count) in [(ReferenceMesh::Coarse, 9), (ReferenceMesh::Refined, 17)] {
            let result = axisymmetric_coax(mesh).unwrap();
            let field = result.field;
            assert_eq!(field.times_s.len(), FRAME_COUNT);
            assert_eq!(field.r_m.len(), radial_count);
            assert_eq!(field.z_m.len(), 61);
            assert!(field.magnitude_vm.iter().all(|frame| {
                frame.len() == radial_count * 61
                    && frame.iter().all(|value| value.is_finite() && *value >= 0.0)
            }));
            let mid = radial_count / 2 * 61;
            let peak_time = |idx: usize| {
                let frame = (0..FRAME_COUNT)
                    .max_by(|a, b| {
                        field.magnitude_vm[*a][idx].total_cmp(&field.magnitude_vm[*b][idx])
                    })
                    .unwrap();
                field.times_s[frame]
            };
            let delay = peak_time(mid + 60) - peak_time(mid);
            assert!((delay - 0.24 / LIGHT_SPEED_M_PER_S).abs() < FRAME_SPACING_S);
            assert!((peak_time(mid) - (CENTER_S + 0.28 / LIGHT_SPEED_M_PER_S)).abs() < FRAME_SPACING_S);
            assert_eq!(result.points.len(), 91);

            // The independently stepped axisymmetric grid must reduce to the
            // 1-D vacuum solution for this pure, symmetric TEM excitation.
            let reference = super::super::coax_response(mesh).unwrap();
            for (actual, expected) in result.points.iter().zip(&reference) {
                assert_eq!(actual.frequency_hz, expected.frequency_hz);
                for ([ar, ai], [er, ei]) in actual.scattering.iter().zip(expected.scattering) {
                    assert!((*ar - er).hypot(*ai - ei) < 1e-7);
                }
            }
        }
    }
}
