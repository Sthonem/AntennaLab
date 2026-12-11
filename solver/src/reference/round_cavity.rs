//! Lowest radial axial-electric mode of the two closed round lab cavities.

use std::f64::consts::{PI, TAU};

use crate::LIGHT_SPEED_M_PER_S;

use super::cavity::{CavityMesh, CavityRun, VOLUME_STEP_MM, collect_cavity_run};

const CYLINDER_MODEL: &str = "closed-lab-cylinder-tm010-v1";
const ANNULAR_MODEL: &str = "closed-lab-annular-tm010-v1";
const FIRST_J0_ZERO: f64 = 2.404_825_557_695_773;
const COURANT: f64 = 0.49;
const ODE_STEPS: usize = 512;

enum Mode {
    Cylinder,
    Annular {
        inner_over_gap: f64,
        radial_root: f64,
        center_value: f64,
    },
}

impl Mode {
    fn radial_root(&self) -> f64 {
        match self {
            Self::Cylinder => FIRST_J0_ZERO,
            Self::Annular { radial_root, .. } => *radial_root,
        }
    }

    /// Axial voltage-normalized electric shape and its radial derivative
    /// divided by the continuum wave number, at x=(r-inner)/gap.
    fn fields(&self, x: f64) -> (f64, f64) {
        match self {
            Self::Cylinder => {
                let argument = FIRST_J0_ZERO * x;
                (bessel_j(0, argument), -bessel_j(1, argument))
            }
            Self::Annular { inner_over_gap, radial_root, center_value } => {
                let [field, derivative] = annular_profile(*inner_over_gap, *radial_root, x);
                (field / center_value, derivative / (radial_root * center_value))
            }
        }
    }
}

pub struct RoundCavity {
    outer_mm: usize,
    inner_mm: usize,
    height_mm: usize,
    mode: Mode,
}

impl RoundCavity {
    pub fn new(outer_mm: usize, inner_mm: usize, height_mm: usize) -> Option<Self> {
        if !(48..=96).contains(&outer_mm) || outer_mm % 8 != 0
            || !(64..=192).contains(&height_mm) || height_mm % 16 != 0 {
            return None;
        }
        let mode = if inner_mm == 0 {
            Mode::Cylinder
        } else {
            if !(16..=64).contains(&inner_mm) || inner_mm % 8 != 0
                || outer_mm.checked_sub(inner_mm)? < 32 {
                return None;
            }
            let inner_over_gap = inner_mm as f64 / (outer_mm - inner_mm) as f64;
            let radial_root = first_annular_root(inner_over_gap);
            let center_value = annular_profile(inner_over_gap, radial_root, 0.5)[0];
            Mode::Annular { inner_over_gap, radial_root, center_value }
        };
        Some(Self { outer_mm, inner_mm, height_mm, mode })
    }

    pub fn model_id(&self) -> &'static str {
        match self.mode {
            Mode::Cylinder => CYLINDER_MODEL,
            Mode::Annular { .. } => ANNULAR_MODEL,
        }
    }

    pub fn dimensions_mm(&self) -> [usize; 3] {
        [self.outer_mm * 2, self.height_mm, self.outer_mm * 2]
    }

    pub fn radii_mm(&self) -> [usize; 3] {
        let probe_mm = if self.inner_mm == 0 { 0 } else { (self.inner_mm + self.outer_mm) / 2 };
        [self.inner_mm, self.outer_mm, probe_mm]
    }

    pub fn expected_frequency_hz(&self) -> f64 {
        let gap_m = (self.outer_mm - self.inner_mm) as f64 * 1e-3;
        LIGHT_SPEED_M_PER_S * self.mode.radial_root() / (TAU * gap_m)
    }

    pub fn run(&self, mesh: CavityMesh) -> Option<CavityRun> {
        let dr_mm = mesh.step_mm();
        // The axis row has a larger local coefficient than the annular
        // rows. C=0.49 stays below the stability bound including that row.
        let dt_s = COURANT * dr_mm as f64 * 1e-3 / LIGHT_SPEED_M_PER_S;
        let expected_hz = self.expected_frequency_hz();
        let phase = (-TAU * expected_hz * dt_s / 2.0).sin();
        let [inner_mm, outer_mm, probe_mm] = self.radii_mm();
        let cells = (outer_mm - inner_mm) / dr_mm;
        let mut electric = (0..=cells)
            .map(|index| self.mode.fields(index as f64 / cells as f64).0)
            .collect::<Vec<_>>();
        electric[cells] = 0.0;
        if inner_mm != 0 {
            electric[0] = 0.0;
        }
        let magnetic = (0..cells)
            .map(|index| phase * self.mode.fields((index as f64 + 0.5) / cells as f64).1)
            .collect();
        let grid = RadialGrid { inner_mm, outer_mm, dr_mm, electric, magnetic };
        collect_cavity_run(
            grid,
            self.dimensions_mm(),
            dt_s * 1e9,
            4e9 / expected_hz,
            RadialGrid::advance,
            |grid| grid.axial_electric(probe_mm as f64),
            |grid| grid.volume(self.height_mm),
        )
    }
}

struct RadialGrid {
    inner_mm: usize,
    outer_mm: usize,
    dr_mm: usize,
    electric: Vec<f64>,
    magnetic: Vec<f64>,
}

impl RadialGrid {
    fn advance(&mut self) {
        // Yee staggering: E_y at radial nodes, impedance-scaled H_phi at
        // ring-face centers. Both PEC end faces are normal to E_y.
        for (magnetic, electric) in self.magnetic.iter_mut().zip(self.electric.windows(2)) {
            *magnetic += COURANT * (electric[1] - electric[0]);
        }
        if self.inner_mm == 0 {
            // The dual cell at the axis is a disk. Its perimeter/area
            // ratio at r=dr/2 is 4/dr, the regular axis limit.
            self.electric[0] += 4.0 * COURANT * self.magnetic[0];
        }
        let inner_cells = (self.inner_mm / self.dr_mm) as f64;
        for (index, magnetic) in self.magnetic.windows(2).enumerate() {
            let node = index + 1;
            let radius = inner_cells + node as f64;
            self.electric[node] += COURANT / radius
                * ((radius + 0.5) * magnetic[1] - (radius - 0.5) * magnetic[0]);
        }
        // The outer wall, and the inner wall when present, remain PEC.
    }

    fn axial_electric(&self, radius_mm: f64) -> f64 {
        if radius_mm < self.inner_mm as f64 || radius_mm > self.outer_mm as f64 {
            return 0.0;
        }
        let offset = (radius_mm - self.inner_mm as f64) / self.dr_mm as f64;
        let left = offset.floor() as usize;
        let right = (left + 1).min(self.electric.len() - 1);
        self.electric[left] + (offset - left as f64) * (self.electric[right] - self.electric[left])
    }

    fn volume(&self, height_mm: usize) -> Vec<f64> {
        let radius = self.outer_mm as f64;
        let transverse = 2 * self.outer_mm;
        let width = transverse / VOLUME_STEP_MM + 1;
        let height = height_mm / VOLUME_STEP_MM + 1;
        let mut volume = Vec::with_capacity(width * height * width);
        for x in (0..=transverse).step_by(VOLUME_STEP_MM) {
            let row = (0..=transverse).step_by(VOLUME_STEP_MM)
                .map(|z| self.axial_electric((x as f64 - radius).hypot(z as f64 - radius)).abs())
                .collect::<Vec<_>>();
            for _ in 0..height {
                volume.extend_from_slice(&row);
            }
        }
        volume
    }
}

fn bessel_j(order: usize, argument: f64) -> f64 {
    // Only J0 and J1 are used, for |argument| <= first J0 zero.
    let mut term = if order == 0 { 1.0 } else { argument / 2.0 };
    let mut sum = term;
    let ratio = -argument * argument / 4.0;
    for n in 1..=16 {
        term *= ratio / (n * (n + order)) as f64;
        sum += term;
    }
    sum
}

fn annular_profile(inner_over_gap: f64, radial_root: f64, x: f64) -> [f64; 2] {
    // Continuum shooting solution of u'' + u'/(inner/gap + x) + k²u = 0,
    // with u(0)=0, u'(0)=1. This RK4 integration does not use the FDTD mesh.
    let rhs = |x: f64, u: [f64; 2]| [u[1], -u[1] / (inner_over_gap + x) - radial_root.powi(2) * u[0]];
    let advance = |u: [f64; 2], v: [f64; 2], step: f64| [u[0] + step * v[0], u[1] + step * v[1]];
    let h = x / ODE_STEPS as f64;
    let mut state = [0.0, 1.0];
    for step in 0..ODE_STEPS {
        let x = step as f64 * h;
        let k1 = rhs(x, state);
        let k2 = rhs(x + h / 2.0, advance(state, k1, h / 2.0));
        let k3 = rhs(x + h / 2.0, advance(state, k2, h / 2.0));
        let k4 = rhs(x + h, advance(state, k3, h));
        for component in 0..2 {
            state[component] += h / 6.0 * (k1[component] + 2.0 * k2[component] + 2.0 * k3[component] + k4[component]);
        }
    }
    state
}

fn first_annular_root(inner_over_gap: f64) -> f64 {
    // With w=√r u, the Dirichlet equation has the potential -1/(4r²).
    // In the bounded geometry, the first root lies below π and the second
    // above π. This follows by comparing the potential to its fixed bounds.
    let mut lower = 0.0;
    let mut upper = PI;
    for _ in 0..45 {
        let middle = (lower + upper) / 2.0;
        if annular_profile(inner_over_gap, middle, 1.0)[0] > 0.0 {
            lower = middle;
        } else {
            upper = middle;
        }
    }
    (lower + upper) / 2.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn radius_limits_and_height_steps_are_enforced() {
        for (outer, inner, height) in [(47, 0, 64), (97, 0, 64), (50, 0, 64), (64, 8, 64),
            (64, 40, 64), (96, 72, 64), (64, 96, 64), (64, 0, 63), (64, 0, 193), (64, 0, 72)] {
            assert!(RoundCavity::new(outer, inner, height).is_none());
        }
        assert!(RoundCavity::new(48, 0, 64).is_some());
        assert!(RoundCavity::new(96, 64, 192).is_some());
    }

    #[test]
    fn continuum_modes_hold_pec_values_at_the_radial_walls() {
        assert!(bessel_j(0, FIRST_J0_ZERO).abs() < 1e-14);
        assert_eq!(bessel_j(0, 0.0), 1.0);
        assert_eq!(bessel_j(1, 0.0), 0.0);
        let annulus = RoundCavity::new(96, 16, 128).unwrap();
        assert_eq!(annulus.mode.fields(0.0).0, 0.0);
        assert!((annulus.mode.fields(0.5).0 - 1.0).abs() < 1e-14);
        assert!(annulus.mode.fields(1.0).0.abs() < 1e-12);
    }

    #[test]
    fn both_shapes_converge_and_capture_the_actual_radial_field() {
        for inner in [0, 24] {
            let cavity = RoundCavity::new(80, inner, 64).unwrap();
            let expected = cavity.expected_frequency_hz();
            let coarse = cavity.run(CavityMesh::Coarse).unwrap();
            let fine = cavity.run(CavityMesh::Fine).unwrap();
            assert!((fine.frequency_hz - expected).abs() < (coarse.frequency_hz - expected).abs());
            assert!((fine.frequency_hz / expected - 1.0).abs() < 0.006);
            assert_eq!(fine.time_ns, coarse.time_ns);
            assert_eq!(fine.time_ns.len(), 401);
            assert_eq!(fine.volume.time_ns, 4e9 / expected);
            let volume = fine.volume.electric_v_m;
            // 21 x 9 x 21. For radius R=80 the square corners are
            // outside. The center is air only for the filled cylinder.
            let index = |x: usize, y: usize, z: usize| (x * 9 + y) * 21 + z;
            assert_eq!(volume[index(0, 4, 0)], 0.0);
            assert_eq!(volume[index(0, 4, 10)], 0.0);
            assert_eq!(volume[index(10, 0, 15)], volume[index(10, 8, 15)]);
            assert!(volume[index(10, 4, 15)] > 0.3);
            if inner == 0 {
                assert!(volume[index(10, 4, 10)] > 0.98);
            } else {
                assert_eq!(volume[index(10, 4, 10)], 0.0);
                assert_eq!(volume[index(10, 4, 13)], 0.0);
            }
        }
    }
}
