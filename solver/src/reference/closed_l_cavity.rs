//! The one sealed L-shaped vacuum laboratory reference, in its TM_y p=1 mode.

use std::f64::consts::{PI, TAU};

use crate::LIGHT_SPEED_M_PER_S;

use super::cavity::{CavityMesh, CavityVolume, VOLUME_STEP_MM};

pub const MODEL_ID: &str = "closed-l-reference-tm1-v1";
pub const DIMENSIONS_MM: [usize; 3] = [128, 112, 128];
const SIDE_MM: usize = DIMENSIONS_MM[0];
const HEIGHT_MM: usize = DIMENSIONS_MM[1];
const NOTCH_X_MM: usize = 64;
const NOTCH_Z_MM: usize = 72;
const TOLERANCE: f64 = 1e-9;
const ITERATION_LIMIT: usize = 8000;

pub struct ClosedLRun {
    pub frequency_hz: f64,
    pub volume: CavityVolume,
}

fn air_node(x_mm: usize, z_mm: usize) -> bool {
    x_mm > 0 && x_mm < SIDE_MM && z_mm > 0 && z_mm < SIDE_MM
        && (x_mm < NOTCH_X_MM || z_mm < NOTCH_Z_MM)
}

struct TransverseGrid {
    spacing_mm: usize,
    width: usize,
    air_nodes: Vec<usize>,
}

impl TransverseGrid {
    fn new(mesh: CavityMesh) -> Self {
        let spacing_mm = mesh.step_mm();
        let width = SIDE_MM / spacing_mm + 1;
        let mut air_nodes = Vec::new();
        for x in 1..width - 1 {
            for z in 1..width - 1 {
                if air_node(x * spacing_mm, z * spacing_mm) {
                    air_nodes.push(x * width + z);
                }
            }
        }
        Self { spacing_mm, width, air_nodes }
    }

    fn negative_laplacian(&self, mode: &[f64], index: usize) -> f64 {
        4.0 * mode[index] - mode[index - 1] - mode[index + 1]
            - mode[index - self.width] - mode[index + self.width]
    }

    fn residual(&self, mode: &[f64]) -> (f64, f64) {
        let mut rayleigh = 0.0;
        let mut norm = 0.0;
        for &index in &self.air_nodes {
            rayleigh += mode[index] * self.negative_laplacian(mode, index);
            norm += mode[index] * mode[index];
        }
        let eigenvalue = rayleigh / norm;
        let error = self.air_nodes.iter().map(|&index| {
            (self.negative_laplacian(mode, index) - eigenvalue * mode[index]).powi(2)
        }).sum::<f64>();
        (eigenvalue, (error / norm).sqrt())
    }

    fn lowest_mode(&self) -> Option<(f64, Vec<f64>)> {
        // Only the fixed notched footprint is iterated. Values on its PEC
        // boundary and in the removed quadrant stay exactly zero.
        let mut mode = vec![0.0; self.width * self.width];
        let mut next = mode.clone();
        for &index in &self.air_nodes {
            mode[index] = 1.0;
        }
        for iteration in 0..ITERATION_LIMIT {
            let mut max: f64 = 0.0;
            for &index in &self.air_nodes {
                // 8I - L shifts the smallest Dirichlet eigenvalue of L to
                // the largest positive eigenvalue of the iteration matrix.
                next[index] = 8.0 * mode[index] - self.negative_laplacian(&mode, index);
                max = max.max(next[index]);
            }
            if max <= 0.0 || !max.is_finite() {
                return None;
            }
            for &index in &self.air_nodes {
                next[index] /= max;
            }
            std::mem::swap(&mut mode, &mut next);
            if iteration % 32 == 0 {
                let (eigenvalue, residual) = self.residual(&mode);
                if eigenvalue > 0.0 && residual <= TOLERANCE * eigenvalue {
                    return Some((eigenvalue, mode));
                }
            }
        }
        None
    }

    /// Axial scalar shape and its transverse derivatives in reciprocal
    /// meters at this native node. A PEC side permits only the normal
    /// component. At a corner, both sides constrain the shown node to zero.
    fn field_shape(&self, mode: &[f64], x_mm: usize, z_mm: usize) -> [f64; 3] {
        let index = (x_mm / self.spacing_mm) * self.width + z_mm / self.spacing_mm;
        let over_two_step_m = 500.0 / self.spacing_mm as f64;
        if air_node(x_mm, z_mm) {
            return [
                (mode[index + self.width] - mode[index - self.width]) * over_two_step_m,
                mode[index],
                (mode[index + 1] - mode[index - 1]) * over_two_step_m,
            ];
        }
        if x_mm == 0 && z_mm > 0 && z_mm < SIDE_MM {
            return [(4.0 * mode[index + self.width] - mode[index + 2 * self.width]) * over_two_step_m, 0.0, 0.0];
        }
        if (x_mm == SIDE_MM && z_mm > 0 && z_mm < NOTCH_Z_MM)
            || (x_mm == NOTCH_X_MM && z_mm > NOTCH_Z_MM && z_mm < SIDE_MM) {
            return [(mode[index - 2 * self.width] - 4.0 * mode[index - self.width]) * over_two_step_m, 0.0, 0.0];
        }
        if z_mm == 0 && x_mm > 0 && x_mm < SIDE_MM {
            return [0.0, 0.0, (4.0 * mode[index + 1] - mode[index + 2]) * over_two_step_m];
        }
        if (z_mm == SIDE_MM && x_mm > 0 && x_mm < NOTCH_X_MM)
            || (z_mm == NOTCH_Z_MM && x_mm > NOTCH_X_MM && x_mm < SIDE_MM) {
            return [0.0, 0.0, (mode[index - 2] - 4.0 * mode[index - 1]) * over_two_step_m];
        }
        [0.0; 3]
    }
}

pub fn run_closed_l_cavity(mesh: CavityMesh) -> Option<ClosedLRun> {
    let grid = TransverseGrid::new(mesh);
    let (eigenvalue, mode) = grid.lowest_mode()?;
    let k_transverse_sq = eigenvalue / (grid.spacing_mm as f64 * 1e-3).powi(2);
    let k_axial = PI / (HEIGHT_MM as f64 * 1e-3);
    let frequency_hz = LIGHT_SPEED_M_PER_S * (k_transverse_sq + k_axial * k_axial).sqrt() / TAU;

    let [x_mm, y_mm, z_mm]: [Vec<usize>; 3] =
        DIMENSIONS_MM.map(|extent| (0..=extent).step_by(VOLUME_STEP_MM).collect());
    let mut electric_v_m = Vec::with_capacity(x_mm.len() * y_mm.len() * z_mm.len());
    let mut max: f64 = 0.0;
    for &x in &x_mm {
        let shape: Vec<_> = z_mm.iter().map(|&z| grid.field_shape(&mode, x, z)).collect();
        for &y in &y_mm {
            // E_y = ψ cos(πy/H) and E_t = -(k_y/k_t²) ∇_t ψ sin(πy/H).
            // Tangential E is exactly zero on the PEC end caps.
            let (sin_y, cos_y) = match y {
                0 => (0.0, 1.0),
                HEIGHT_MM => (0.0, -1.0),
                _ => (PI * y as f64 / HEIGHT_MM as f64).sin_cos(),
            };
            let transverse = -k_axial / k_transverse_sq * sin_y;
            for &[x_derivative, axial, z_derivative] in &shape {
                let ex = x_derivative * transverse;
                let ey = axial * cos_y;
                let ez = z_derivative * transverse;
                let magnitude = (ex * ex + ey * ey + ez * ez).sqrt();
                max = max.max(magnitude);
                electric_v_m.push(magnitude);
            }
        }
    }
    if max <= 0.0 || !max.is_finite() || !frequency_hz.is_finite() {
        return None;
    }
    // A mode has no physical excitation level. Use a peak of 1 V/m.
    for sample in &mut electric_v_m {
        *sample /= max;
    }
    Some(ClosedLRun {
        frequency_hz,
        volume: CavityVolume { x_mm, y_mm, z_mm, time_ns: 0.0, electric_v_m },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_discrete_mode_meets_pec_and_eigenvalue_residual() {
        for mesh in [CavityMesh::Coarse, CavityMesh::Fine] {
            let grid = TransverseGrid::new(mesh);
            let (lambda, mode) = grid.lowest_mode().unwrap();
            let (_, residual) = grid.residual(&mode);
            assert!(residual < lambda * TOLERANCE);
            assert!(grid.air_nodes.iter().all(|&index| mode[index] > 0.0));
            assert_eq!(grid.field_shape(&mode, 64, 72), [0.0; 3]);
            assert_eq!(grid.field_shape(&mode, 80, 80), [0.0; 3]);
            let [x, y, z] = grid.field_shape(&mode, 64, 96);
            assert!(x.abs() > 0.0);
            assert_eq!([y, z], [0.0; 2]);
            let [x, y, z] = grid.field_shape(&mode, 96, 72);
            assert!(z.abs() > 0.0);
            assert_eq!([x, y], [0.0; 2]);
        }
    }

    #[test]
    fn mesh_refinement_returns_fixed_lattice_and_axial_standing_field() {
        let coarse = run_closed_l_cavity(CavityMesh::Coarse).unwrap();
        let fine = run_closed_l_cavity(CavityMesh::Fine).unwrap();
        assert!((2e9..3e9).contains(&fine.frequency_hz));
        assert!((fine.frequency_hz - coarse.frequency_hz).abs() / fine.frequency_hz < 0.02);
        assert_eq!(coarse.volume.x_mm, fine.volume.x_mm);
        assert_eq!(coarse.volume.y_mm, fine.volume.y_mm);
        assert_eq!(coarse.volume.z_mm, fine.volume.z_mm);
        let volume = fine.volume;
        let index = |x_mm: usize, y_mm: usize, z_mm: usize| ((x_mm / 8) * 15 + y_mm / 8) * 17 + z_mm / 8;
        assert_eq!(volume.electric_v_m.len(), 17 * 15 * 17);
        assert_eq!(volume.electric_v_m.iter().copied().fold(0.0, f64::max), 1.0);
        for y in (0..=112).step_by(8) {
            assert_eq!(volume.electric_v_m[index(80, y, 96)], 0.0);
        }
        for y in [0, 112] {
            assert_eq!(volume.electric_v_m[index(64, y, 96)], 0.0);
        }
        assert!(volume.electric_v_m[index(64, 56, 96)] > 0.01);
        assert!(volume.electric_v_m[index(48, 0, 48)] > 0.5);
        assert_eq!(volume.electric_v_m[index(48, 0, 48)], volume.electric_v_m[index(48, 112, 48)]);
    }
}
