//! Cartesian Yee TE101 study in a closed, perfectly conducting vacuum cavity.

use std::f64::consts::{PI, TAU};

use crate::LIGHT_SPEED_M_PER_S;

pub const DIMENSIONS_MM: [usize; 3] = [120, 80, 160];
pub const WORKBENCH_MODEL_ID: &str = "closed-lab-box-te101-v1";
const OUTPUT_STEP_NS: f64 = 0.02;
const OUTPUT_COUNT: usize = 401;
const SNAPSHOT_NS: f64 = 2.56;
pub(super) const VOLUME_STEP_MM: usize = 8;
const WORKBENCH_AXIS_MM: std::ops::RangeInclusive<usize> = 64..=192;
const WORKBENCH_AXIS_STEP_MM: usize = 16;
const WORKBENCH_SNAPSHOT_PERIODS: f64 = 4.0;

#[derive(Clone, Copy)]
pub enum CavityMesh {
    Coarse,
    Fine,
}

impl CavityMesh {
    pub(super) fn step_mm(self) -> usize {
        match self {
            Self::Coarse => 8,
            Self::Fine => 4,
        }
    }
}

pub struct CavityVolume {
    pub x_mm: Vec<usize>,
    pub y_mm: Vec<usize>,
    pub z_mm: Vec<usize>,
    pub time_ns: f64,
    /// Magnitude at grid nodes, ordered x then y then z (z varies fastest).
    pub electric_v_m: Vec<f64>,
}

pub struct CavityRun {
    pub frequency_hz: f64,
    pub time_ns: Vec<f64>,
    pub probe_ey_v_m: Vec<f64>,
    pub volume: CavityVolume,
}

pub fn expected_frequency_hz() -> f64 {
    te101_frequency_hz(DIMENSIONS_MM)
}

fn te101_frequency_hz(dimensions_mm: [usize; 3]) -> f64 {
    let [a, _, d] = dimensions_mm.map(|length| (length as f64) * 1e-3);
    LIGHT_SPEED_M_PER_S * a.recip().hypot(d.recip()) / 2.0
}

/// Bounded size choices for the sealed, vacuum TE101 workbench.
pub struct LabCavity {
    dimensions_mm: [usize; 3],
}

impl LabCavity {
    pub fn new(dimensions_mm: [usize; 3]) -> Option<Self> {
        dimensions_mm
            .iter()
            .all(|length| WORKBENCH_AXIS_MM.contains(length) && length % WORKBENCH_AXIS_STEP_MM == 0)
            .then_some(Self { dimensions_mm })
    }

    pub fn dimensions_mm(&self) -> [usize; 3] {
        self.dimensions_mm
    }

    pub fn expected_frequency_hz(&self) -> f64 {
        te101_frequency_hz(self.dimensions_mm)
    }

    pub fn run(&self, mesh: CavityMesh) -> Option<CavityRun> {
        let snapshot_ns = WORKBENCH_SNAPSHOT_PERIODS * 1e9 / self.expected_frequency_hz();
        solve(mesh, self.dimensions_mm, snapshot_ns)
    }
}

/// All components share a padded node index. Electric components live on
/// edges. Magnetic components live on the corresponding dual edges and are
/// multiplied by the vacuum impedance to express them in electric units.
struct YeeGrid {
    cells: [usize; 3],
    stride_x: usize,
    stride_y: usize,
    electric: [Vec<f64>; 3],
    magnetic: [Vec<f64>; 3],
}

impl YeeGrid {
    fn new(cells: [usize; 3]) -> Self {
        let [nx, ny, nz] = cells;
        let stride_y = nz + 1;
        let stride_x = (ny + 1) * stride_y;
        let count = (nx + 1) * stride_x;
        Self {
            cells,
            stride_x,
            stride_y,
            electric: std::array::from_fn(|_| vec![0.0; count]),
            magnetic: std::array::from_fn(|_| vec![0.0; count]),
        }
    }

    fn index(&self, x: usize, y: usize, z: usize) -> usize {
        x * self.stride_x + y * self.stride_y + z
    }

    fn initialize_te101(&mut self, dt_s: f64, dimensions_mm: [usize; 3]) {
        let [nx, ny, nz] = self.cells;
        let [a, _, d] = dimensions_mm.map(|length| length as f64 * 1e-3);
        let kx = PI / a;
        let kz = PI / d;
        let wave_number = kx.hypot(kz);
        let magnetic_phase = (-TAU * te101_frequency_hz(dimensions_mm) * dt_s / 2.0).sin();

        // Start with the electric mode at t = 0 and the magnetic mode at
        // t = -dt/2. The grid evolves the mode freely after initialization.
        for x in 1..nx {
            for y in 0..ny {
                for z in 1..nz {
                    let index = self.index(x, y, z);
                    self.electric[1][index] = (PI * x as f64 / nx as f64).sin()
                        * (PI * z as f64 / nz as f64).sin();
                }
                for z in 0..nz {
                    let index = self.index(x, y, z);
                    self.magnetic[0][index] = magnetic_phase * kz / wave_number
                        * (PI * x as f64 / nx as f64).sin()
                        * (PI * (z as f64 + 0.5) / nz as f64).cos();
                }
            }
        }
        for x in 0..nx {
            for y in 0..ny {
                for z in 1..nz {
                    let index = self.index(x, y, z);
                    self.magnetic[2][index] = -magnetic_phase * kx / wave_number
                        * (PI * (x as f64 + 0.5) / nx as f64).cos()
                        * (PI * z as f64 / nz as f64).sin();
                }
            }
        }
    }

    fn advance(&mut self, courant: f64) {
        let [nx, ny, nz] = self.cells;
        let dx = self.stride_x;
        let dy = self.stride_y;
        let [ex, ey, ez] = &mut self.electric;
        let [hx, hy, hz] = &mut self.magnetic;

        // Faraday's law on the three primary faces.
        for x in 0..=nx {
            for y in 0..ny {
                let start = x * dx + y * dy;
                for i in start..start + nz {
                    hx[i] -= courant * ((ez[i + dy] - ez[i]) - (ey[i + 1] - ey[i]));
                }
            }
        }
        for x in 0..nx {
            for y in 0..=ny {
                let start = x * dx + y * dy;
                for i in start..start + nz {
                    hy[i] -= courant * ((ex[i + 1] - ex[i]) - (ez[i + dx] - ez[i]));
                }
            }
        }
        for x in 0..nx {
            for y in 0..ny {
                let start = x * dx + y * dy;
                for i in start..=start + nz {
                    hz[i] -= courant * ((ey[i + dx] - ey[i]) - (ex[i + dy] - ex[i]));
                }
            }
        }

        // Ampère's law on interior dual faces. Tangential E on the cavity
        // walls remains zero because those edges are outside these ranges.
        for x in 0..nx {
            for y in 1..ny {
                let start = x * dx + y * dy;
                for i in start + 1..start + nz {
                    ex[i] += courant * ((hz[i] - hz[i - dy]) - (hy[i] - hy[i - 1]));
                }
            }
        }
        for x in 1..nx {
            for y in 0..ny {
                let start = x * dx + y * dy;
                for i in start + 1..start + nz {
                    ey[i] += courant * ((hx[i] - hx[i - 1]) - (hz[i] - hz[i - dx]));
                }
            }
        }
        for x in 1..nx {
            for y in 1..ny {
                let start = x * dx + y * dy;
                for i in start..start + nz {
                    ez[i] += courant * ((hy[i] - hy[i - dx]) - (hx[i] - hx[i - dy]));
                }
            }
        }
    }

    fn probe_ey(&self) -> f64 {
        let [nx, ny, nz] = self.cells;
        let left = self.index(nx / 2, ny / 2, nz / 2);
        let right = left + (nx % 2) * self.stride_x;
        // Ey is staggered in y. The coarse x grid also has two neighbors
        // around the center. y and z both have an even number of cells.
        let ey = &self.electric[1];
        (ey[left] + ey[left - self.stride_y] + ey[right] + ey[right - self.stride_y]) / 4.0
    }

    fn node_magnitude(&self, x: usize, y: usize, z: usize) -> f64 {
        let node = self.index(x, y, z);
        let coordinates = [x, y, z];
        let strides = [self.stride_x, self.stride_y, 1];
        let electric_components: [f64; 3] = std::array::from_fn(|axis| {
            let field = &self.electric[axis];
            let position = coordinates[axis];
            let stride = strides[axis];
            // At each normal wall, use the nearest interior edge.
            if position == 0 {
                field[node]
            } else if position == self.cells[axis] {
                field[node - stride]
            } else {
                (field[node - stride] + field[node]) / 2.0
            }
        });
        let [ex, ey, ez] = electric_components;
        (ex * ex + ey * ey + ez * ez).sqrt()
    }

    fn volume(&self, stride: usize) -> Vec<f64> {
        let [nx, ny, nz] = self.cells;
        let mut volume = Vec::with_capacity(
            (nx / stride + 1) * (ny / stride + 1) * (nz / stride + 1)
        );
        for x in (0..=nx).step_by(stride) {
            for y in (0..=ny).step_by(stride) {
                volume.extend((0..=nz).step_by(stride).map(|z| self.node_magnitude(x, y, z)));
            }
        }
        volume
    }
}

pub fn run_cavity(mesh: CavityMesh) -> Option<CavityRun> {
    solve(mesh, DIMENSIONS_MM, SNAPSHOT_NS)
}

fn solve(mesh: CavityMesh, dimensions_mm: [usize; 3], snapshot_ns: f64) -> Option<CavityRun> {
    let step_mm = mesh.step_mm();
    let mut grid = YeeGrid::new(dimensions_mm.map(|length| length / step_mm));
    let courant = 0.85 / 3.0_f64.sqrt();
    let dt_s = courant * step_mm as f64 * 1e-3 / LIGHT_SPEED_M_PER_S;
    grid.initialize_te101(dt_s, dimensions_mm);
    let stride = VOLUME_STEP_MM / step_mm;
    collect_cavity_run(
        grid,
        dimensions_mm,
        dt_s * 1e9,
        snapshot_ns,
        |grid| grid.advance(courant),
        YeeGrid::probe_ey,
        |grid| grid.volume(stride),
    )
}

pub(super) fn collect_cavity_run<Grid>(
    mut grid: Grid,
    dimensions_mm: [usize; 3],
    dt_ns: f64,
    snapshot_ns: f64,
    advance: impl Fn(&mut Grid),
    read_probe: impl Fn(&Grid) -> f64,
    read_volume: impl Fn(&Grid) -> Vec<f64>,
) -> Option<CavityRun> {
    let time_ns: Vec<_> = (0..OUTPUT_COUNT).map(|index| index as f64 * OUTPUT_STEP_NS).collect();
    let steps = (time_ns.last()? / dt_ns).ceil() as usize;
    let snapshot_step = (snapshot_ns / dt_ns).ceil() as usize;
    let mut electric_v_m = Vec::new();
    let mut probe_ey_v_m = Vec::with_capacity(OUTPUT_COUNT);
    let mut downward_crossings = Vec::new();
    let mut prior_probe = read_probe(&grid);
    probe_ey_v_m.push(prior_probe);

    for step in 1..=steps {
        let prior_time = (step - 1) as f64 * dt_ns;
        let current_time = step as f64 * dt_ns;
        if step == snapshot_step {
            electric_v_m = read_volume(&grid);
        }
        advance(&mut grid);
        if step == snapshot_step {
            let mix = (snapshot_ns - prior_time) / dt_ns;
            for (before, after) in electric_v_m.iter_mut().zip(read_volume(&grid)) {
                *before += (after - *before) * mix;
            }
        }

        let probe = read_probe(&grid);
        if prior_probe > 0.0 && probe <= 0.0 {
            downward_crossings.push(prior_time + dt_ns * prior_probe / (prior_probe - probe));
        }
        while let Some(&sample_time) = time_ns.get(probe_ey_v_m.len()) {
            if sample_time > current_time {
                break;
            }
            let mix = (sample_time - prior_time) / dt_ns;
            probe_ey_v_m.push(prior_probe + (probe - prior_probe) * mix);
        }
        prior_probe = probe;
    }

    let period_ns = (downward_crossings.last()? - downward_crossings.first()?)
        / (downward_crossings.len() - 1) as f64;
    let frequency_hz = 1e9 / period_ns;
    if !frequency_hz.is_finite() || frequency_hz <= 0.0
        || probe_ey_v_m.len() != OUTPUT_COUNT || electric_v_m.is_empty() {
        return None;
    }
    let [x_mm, y_mm, z_mm] = dimensions_mm.map(|length| (0..=length).step_by(VOLUME_STEP_MM).collect());
    Some(CavityRun {
        frequency_hz,
        time_ns,
        probe_ey_v_m,
        volume: CavityVolume { x_mm, y_mm, z_mm, time_ns: snapshot_ns, electric_v_m },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vector_y_update_and_pec_boundaries() {
        let mut grid = YeeGrid::new([4, 4, 4]);
        let interior = grid.index(2, 2, 2);
        grid.magnetic[2][interior] = 1.0;
        grid.advance(0.25);
        // A transverse gradient of Hz drives Ex across y and Ey across x.
        assert_eq!(grid.electric[0][interior], 0.25);
        assert_eq!(grid.electric[0][grid.index(2, 3, 2)], -0.25);
        assert_eq!(grid.electric[1][interior], -0.25);
        assert_eq!(grid.electric[1][grid.index(3, 2, 2)], 0.25);
        for x in 0..4 {
            for y in 0..4 {
                assert_eq!(grid.electric[0][grid.index(x, y, 0)], 0.0);
                assert_eq!(grid.electric[1][grid.index(x, y, 4)], 0.0);
            }
        }
    }

    #[test]
    fn resonance_converges_and_volume_respects_closed_mode() {
        let expected = expected_frequency_hz();
        let coarse = run_cavity(CavityMesh::Coarse).unwrap();
        let fine = run_cavity(CavityMesh::Fine).unwrap();
        let coarse_error = (coarse.frequency_hz - expected).abs();
        let fine_error = (fine.frequency_hz - expected).abs();
        assert!(coarse_error / expected < 0.002);
        assert!(fine_error < coarse_error * 0.35);
        assert_eq!(fine.time_ns, coarse.time_ns);
        assert_eq!(fine.probe_ey_v_m.len(), OUTPUT_COUNT);
        for run in [coarse, fine] {
            let volume = run.volume;
            let [nx, ny, nz] = [volume.x_mm.len(), volume.y_mm.len(), volume.z_mm.len()];
            assert_eq!(volume.electric_v_m.len(), nx * ny * nz);
            let index = |x, y, z| (x * ny + y) * nz + z;
            let center = volume.electric_v_m[index(nx / 2, ny / 2, nz / 2)];
            assert!((0.98..1.01).contains(&center));
            assert_eq!(volume.electric_v_m[index(0, ny / 2, nz / 2)], 0.0);
            assert_eq!(volume.electric_v_m[index(nx / 2, ny / 2, nz - 1)], 0.0);
            assert!((volume.electric_v_m[index(nx / 2, 0, nz / 2)] - center).abs() < 1e-12);
        }
    }

    #[test]
    fn sized_box_uses_selected_axes_and_resolves_te101() {
        let cavity = LabCavity::new([64, 112, 96]).unwrap();
        let expected = LIGHT_SPEED_M_PER_S * 0.064_f64.recip().hypot(0.096_f64.recip()) / 2.0;
        assert!((cavity.expected_frequency_hz() - expected).abs() < 1e-6);
        assert_eq!(LabCavity::new([64, 192, 96]).unwrap().expected_frequency_hz(), expected);
        let coarse = cavity.run(CavityMesh::Coarse).unwrap();
        let fine = cavity.run(CavityMesh::Fine).unwrap();
        assert!((fine.frequency_hz - expected).abs() < (coarse.frequency_hz - expected).abs());
        assert_eq!(coarse.time_ns, fine.time_ns);
        assert_eq!(fine.probe_ey_v_m.len(), OUTPUT_COUNT);
        for run in [coarse, fine] {
            let volume = run.volume;
            assert_eq!(volume.x_mm, (0..=64).step_by(8).collect::<Vec<_>>());
            assert_eq!(volume.y_mm, (0..=112).step_by(8).collect::<Vec<_>>());
            assert_eq!(volume.z_mm, (0..=96).step_by(8).collect::<Vec<_>>());
            assert_eq!(volume.electric_v_m.len(), 9 * 15 * 13);
            assert!((volume.time_ns - 4e9 / expected).abs() < 1e-12);
            assert!((0.98..=1.01).contains(&volume.electric_v_m[(4 * 15 + 7) * 13 + 6]));
        }
    }

    #[test]
    fn sized_box_bounds_cover_all_axes() {
        for axis in 0..3 {
            for value in [0, 63, 65, 104, 193, 208, usize::MAX] {
                let mut dimensions = [64, 64, 64];
                dimensions[axis] = value;
                assert!(LabCavity::new(dimensions).is_none());
            }
        }
        let largest = LabCavity::new([192; 3]).unwrap();
        let coarse = largest.run(CavityMesh::Coarse).unwrap();
        assert_eq!(coarse.volume.electric_v_m.len(), 25_usize.pow(3));
        assert_eq!(coarse.volume.x_mm.last(), Some(&192));
        assert!((coarse.frequency_hz / largest.expected_frequency_hz() - 1.0).abs() < 0.001);
    }
}
