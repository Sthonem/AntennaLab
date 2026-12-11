use std::env;
use std::io::{self, BufWriter, ErrorKind, Write};

use antennalab_fdtd::attenuator::resistive_t_pad;
use antennalab_fdtd::parallel_plate_trace;
use antennalab_fdtd::reference::cavity::{
    CavityMesh, CavityRun, CavityVolume, DIMENSIONS_MM, LabCavity, WORKBENCH_MODEL_ID, expected_frequency_hz,
    run_cavity,
};
use antennalab_fdtd::reference::closed_l_cavity::{self, run_closed_l_cavity};
use antennalab_fdtd::reference::coax::chain::{COAX_MESH, MODEL_ID, REFERENCE_OHM, WiredRfStudy, wired_rf_study};
use antennalab_fdtd::reference::{
    ReferenceMesh,
    coax::{CoaxField, CoaxPoint, axisymmetric_coax, coax_response},
};
use antennalab_fdtd::reference::coax::load::{
    CHARACTERISTIC_OHM, EXPECTED_DELAY_NS, EXPECTED_GAMMA, LOAD_OHM, LoadTrace, load_trace,
};
use antennalab_fdtd::reference::round_cavity::RoundCavity;

fn main() -> io::Result<()> {
    let arguments: Vec<_> = env::args().skip(1).collect();
    let mut output = BufWriter::new(io::stdout().lock());
    match arguments.as_slice() {
        [] => {
            write_version(&mut output)?;
            for (time, electric) in parallel_plate_trace() {
                writeln!(output, "{time:.15e},{electric:.15e}")?;
            }
        }
        [command, left, shunt, right] if command == "--resistive-attenuator" => {
            let [s11, s21, s12, s22] = resistive_t_pad(number(left)?, number(shunt)?, number(right)?)
                .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "Resistor values out of range"))?;
            write_version(&mut output)?;
            writeln!(output, "{s11:.17e},{s21:.17e},{s12:.17e},{s22:.17e}")?;
        }
        [command, mesh_name]
            if matches!(command.as_str(), "--coax-through" | "--coax-rust-field") =>
        {
            let mesh = match mesh_name.as_str() {
                "4mm" => ReferenceMesh::Coarse,
                "2mm" => ReferenceMesh::Refined,
                _ => return Err(io::Error::new(ErrorKind::InvalidInput, "Unknown coax mesh")),
            };
            let invalid_response = || io::Error::new(ErrorKind::InvalidData, "Invalid coax response");
            if command == "--coax-through" {
                let points = coax_response(mesh).ok_or_else(invalid_response)?;
                write_version(&mut output)?;
                write_coax_points(&mut output, &points)?;
            } else {
                let response = axisymmetric_coax(mesh).ok_or_else(invalid_response)?;
                write_version(&mut output)?;
                write_coax_points(&mut output, &response.points)?;
                write_field(&mut output, mesh_name, &response.field)?;
            }
        }
        [command] if command == "--coax-load-study" => {
            write_load_study(&mut output)?;
        }
        [command] if command == "--closed-cavity-study" => {
            write_cavity_study(
                &mut output, "closed-cavity-te101-v1", DIMENSIONS_MM, expected_frequency_hz(), None, run_cavity,
            )?;
        }
        [command] if command == "--closed-l-cavity-study" => {
            write_closed_l_study(&mut output)?;
        }
        [command, x, y, z] if command == "--cavity-workbench" => {
            let invalid = || io::Error::new(ErrorKind::InvalidInput, "Cavity axes must be 64–192 mm in increments of 16 mm");
            let dimension = |value: &str| value.parse::<usize>().map_err(|_| invalid());
            let cavity = LabCavity::new([dimension(x)?, dimension(y)?, dimension(z)?])
                .ok_or_else(invalid)?;
            write_cavity_study(
                &mut output, WORKBENCH_MODEL_ID, cavity.dimensions_mm(), cavity.expected_frequency_hz(), None,
                |mesh| cavity.run(mesh),
            )?;
        }
        [command, outer, inner, height] if command == "--round-cavity-workbench" => {
            let invalid = || io::Error::new(ErrorKind::InvalidInput, "Invalid closed round cavity dimensions");
            let dimension = |value: &str| value.parse::<usize>().map_err(|_| invalid());
            let cavity = RoundCavity::new(dimension(outer)?, dimension(inner)?, dimension(height)?)
                .ok_or_else(invalid)?;
            write_cavity_study(
                &mut output, cavity.model_id(), cavity.dimensions_mm(), cavity.expected_frequency_hz(),
                Some(cavity.radii_mm()), |mesh| cavity.run(mesh),
            )?;
        }
        [command, left, shunt, right, tolerance] if command == "--wired-rf-study" => {
            let result = wired_rf_study([number(left)?, number(shunt)?, number(right)?], number(tolerance)?)
                .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "Invalid wired study inputs or result"))?;
            write_wired_study(&mut output, &result)?;
        }
        _ => return Err(io::Error::new(ErrorKind::InvalidInput, "Unknown solver arguments")),
    }
    output.flush()
}

fn number(value: &str) -> io::Result<f64> {
    value.parse().map_err(|_| io::Error::new(ErrorKind::InvalidInput, "Invalid numeric input"))
}

fn write_version(output: &mut impl Write) -> io::Result<()> {
    writeln!(output, "antennalab-fdtd/{}", env!("CARGO_PKG_VERSION"))
}

fn write_wired_study(output: &mut impl Write, result: &WiredRfStudy) -> io::Result<()> {
    write!(output,
        "{{\"model_id\":\"{MODEL_ID}\",\"solver_version\":\"antennalab-fdtd/{}\",\"reference_ohm\":{REFERENCE_OHM},\
         \"coax_mesh\":\"{COAX_MESH}\",\"resistors_ohm\":{:?},\"tolerance_pct\":{},\"frequency_hz\":[",
        env!("CARGO_PKG_VERSION"), result.resistors_ohm, result.tolerance_pct)?;
    for (index, point) in result.points.iter().enumerate() {
        if index != 0 {
            write!(output, ",")?;
        }
        write!(output, "{}", point.nominal.frequency_hz)?;
    }
    write!(output, "],\"pad_s\":")?;
    write_number_array(output, &result.pad_s)?;
    for (parameter, name) in ["s11", "s21", "s12", "s22"].iter().enumerate() {
        write!(output, ",\"{name}\":[")?;
        for (index, point) in result.points.iter().enumerate() {
            if index != 0 {
                write!(output, ",")?;
            }
            write_number_array(output, &point.nominal.scattering[parameter])?;
        }
        write!(output, "]")?;
    }
    write!(output, ",\"s21_min_db\":")?;
    write_number_array(output, &result.points.iter().map(|point| point.s21_min_db).collect::<Vec<_>>())?;
    write!(output, ",\"s21_max_db\":")?;
    write_number_array(output, &result.points.iter().map(|point| point.s21_max_db).collect::<Vec<_>>())?;
    writeln!(output, "}}")
}

fn write_cavity_study(
    output: &mut impl Write, model_id: &str, dimensions_mm: [usize; 3], expected_frequency_hz: f64,
    radii_mm: Option<[usize; 3]>,
    run: impl Fn(CavityMesh) -> Option<CavityRun>,
) -> io::Result<()> {
    let invalid = || io::Error::new(ErrorKind::InvalidData, "Invalid cavity result");
    let coarse = run(CavityMesh::Coarse).ok_or_else(invalid)?;
    let fine = run(CavityMesh::Fine).ok_or_else(invalid)?;
    write!(output,
        "{{\"model_id\":\"{model_id}\",\"solver_version\":\"antennalab-fdtd/{}\",\
         \"dimensions_mm\":{dimensions_mm:?},\"expected_frequency_hz\":{expected_frequency_hz}",
        env!("CARGO_PKG_VERSION"))?;
    if let Some([inner, outer, probe]) = radii_mm {
        write!(output, ",\"inner_radius_mm\":{inner},\"outer_radius_mm\":{outer},\"probe_radius_mm\":{probe}")?;
    }
    write!(output, ",\"meshes\":{{\"8mm\":")?;
    write_cavity_run(output, &coarse)?;
    write!(output, ",\"4mm\":")?;
    write_cavity_run(output, &fine)?;
    writeln!(output, "}}}}")
}

fn write_cavity_run(output: &mut impl Write, result: &CavityRun) -> io::Result<()> {
    write!(output, "{{\"frequency_hz\":{},\"time_ns\":", result.frequency_hz)?;
    write_number_array(output, &result.time_ns)?;
    write!(output, ",\"probe_ey_v_m\":")?;
    write_number_array(output, &result.probe_ey_v_m)?;
    write!(output, ",\"volume\":")?;
    write_cavity_volume(output, &result.volume)?;
    write!(output, "}}")
}

fn write_cavity_volume(output: &mut impl Write, volume: &CavityVolume) -> io::Result<()> {
    write!(output,
        "{{\"x_mm\":{:?},\"y_mm\":{:?},\"z_mm\":{:?},\"time_ns\":{},\"electric_v_m\":",
        volume.x_mm, volume.y_mm, volume.z_mm, volume.time_ns)?;
    write_number_array(output, &volume.electric_v_m)?;
    write!(output, "}}")
}

fn write_closed_l_study(output: &mut impl Write) -> io::Result<()> {
    let invalid = || io::Error::new(ErrorKind::InvalidData, "The fixed L cavity mode did not converge");
    let coarse = run_closed_l_cavity(CavityMesh::Coarse).ok_or_else(invalid)?;
    let fine = run_closed_l_cavity(CavityMesh::Fine).ok_or_else(invalid)?;
    write!(output,
        "{{\"model_id\":\"{}\",\"solver_version\":\"antennalab-fdtd/{}\",\"dimensions_mm\":{:?},\"meshes\":{{",
        closed_l_cavity::MODEL_ID, env!("CARGO_PKG_VERSION"), closed_l_cavity::DIMENSIONS_MM)?;
    for (index, (mesh, run)) in [("8mm", coarse), ("4mm", fine)].into_iter().enumerate() {
        if index != 0 {
            write!(output, ",")?;
        }
        write!(output, "\"{mesh}\":{{\"frequency_hz\":{},\"volume\":", run.frequency_hz)?;
        write_cavity_volume(output, &run.volume)?;
        write!(output, "}}")?;
    }
    writeln!(output, "}}}}")
}

fn write_coax_points(output: &mut impl Write, points: &[CoaxPoint]) -> io::Result<()> {
    for point in points {
        write!(output, "{}", point.frequency_hz)?;
        for [real, imag] in point.scattering {
            write!(output, ",{real:.17e},{imag:.17e}")?;
        }
        writeln!(output)?;
    }
    Ok(())
}

fn write_load_study(output: &mut impl Write) -> io::Result<()> {
    let invalid_trace = || io::Error::new(ErrorKind::InvalidData, "Invalid coaxial load trace");
    let coarse = load_trace(ReferenceMesh::Coarse).ok_or_else(invalid_trace)?;
    let fine = load_trace(ReferenceMesh::Refined).ok_or_else(invalid_trace)?;
    write!(
        output,
        "{{\"solver_version\":\"antennalab-fdtd/{}\",\"model_id\":\"coax-load-study-v1\",\
         \"characteristic_ohm\":{CHARACTERISTIC_OHM},\"load_ohm\":{LOAD_OHM},\
         \"expected_gamma\":{EXPECTED_GAMMA},\"expected_delay_ns\":{EXPECTED_DELAY_NS},\
         \"meshes\":{{\"4mm\":",
        env!("CARGO_PKG_VERSION")
    )?;
    write_load_mesh(output, &coarse)?;
    write!(output, ",\"2mm\":")?;
    write_load_mesh(output, &fine)?;
    writeln!(output, "}}}}")
}

fn write_load_mesh(output: &mut impl Write, result: &LoadTrace) -> io::Result<()> {
    write!(
        output,
        "{{\"measured_gamma\":{},\"measured_delay_ns\":{},\"time_ns\":",
        result.measured_gamma, result.measured_delay_ns
    )?;
    write_number_array(output, &result.time_ns)?;
    write!(output, ",\"incident_v\":")?;
    write_number_array(output, &result.incident_v)?;
    write!(output, ",\"reflected_v\":")?;
    write_number_array(output, &result.reflected_v)?;
    write!(output, "}}")
}

fn write_field(output: &mut impl Write, mesh: &str, field: &CoaxField) -> io::Result<()> {
    write!(
        output,
        "{{\"mesh\":\"{mesh}\",\"drive_port\":1,\"phi_rad\":{},\"times_s\":",
        CoaxField::PHI_RAD
    )?;
    write_number_array(output, &field.times_s)?;
    write!(output, ",\"r_m\":")?;
    write_number_array(output, &field.r_m)?;
    write!(output, ",\"z_m\":")?;
    write_number_array(output, &field.z_m)?;
    write!(output, ",\"magnitude_vm\":[")?;
    for (index, frame) in field.magnitude_vm.iter().enumerate() {
        if index != 0 {
            write!(output, ",")?;
        }
        write_number_array(output, frame)?;
    }
    writeln!(output, "]}}")
}

fn write_number_array(output: &mut impl Write, values: &[f64]) -> io::Result<()> {
    write!(output, "[")?;
    for (index, value) in values.iter().enumerate() {
        if !value.is_finite() {
            return Err(io::Error::new(ErrorKind::InvalidData, "Non-finite solver sample"));
        }
        if index != 0 {
            write!(output, ",")?;
        }
        write!(output, "{value:.15e}")?;
    }
    write!(output, "]")
}
