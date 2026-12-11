use antennalab_fdtd::reference::{
    ReferenceMesh,
    coax::{DrivePort, voltage_trace},
};
use std::env;
use std::io::{self, BufWriter, Write};
use std::process::ExitCode;

fn main() -> io::Result<ExitCode> {
    let args: Vec<_> = env::args().skip(1).collect();
    let (mesh, drive) = match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["4mm", "1"] => (ReferenceMesh::Coarse, DrivePort::One),
        ["4mm", "2"] => (ReferenceMesh::Coarse, DrivePort::Two),
        ["2mm", "1"] => (ReferenceMesh::Refined, DrivePort::One),
        ["2mm", "2"] => (ReferenceMesh::Refined, DrivePort::Two),
        _ => {
            eprintln!("Usage: coax_reference <4mm|2mm> <1|2>");
            return Ok(ExitCode::FAILURE);
        }
    };
    let mut output = BufWriter::new(io::stdout().lock());
    writeln!(output, "time_s,v1_left,v1_right,v2_left,v2_right")?;
    for (time, [v1_left, v1_right, v2_left, v2_right]) in voltage_trace(mesh, drive) {
        writeln!(output, "{time:.17e},{v1_left:.17e},{v1_right:.17e},{v2_left:.17e},{v2_right:.17e}")?;
    }
    output.flush()?;
    Ok(ExitCode::SUCCESS)
}
