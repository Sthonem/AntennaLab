use std::env;
use std::io::{self, BufWriter, ErrorKind, Write};

use antennalab_fdtd::reference::{ReferenceMesh, gaussian_reference_trace};

fn main() -> io::Result<()> {
    let arguments: Vec<_> = env::args().skip(1).collect();
    let mesh = match arguments.as_slice() {
        [choice] if choice == "5mm" => ReferenceMesh::Coarse,
        [choice] if choice == "2.5mm" => ReferenceMesh::Refined,
        _ => return Err(io::Error::new(ErrorKind::InvalidInput, "Choose 5mm or 2.5mm")),
    };

    let mut output = BufWriter::new(io::stdout().lock());
    writeln!(output, "time_s,ey_near_v_per_m,ey_far_v_per_m")?;
    for (time, near, far) in gaussian_reference_trace(mesh) {
        writeln!(output, "{time:.15e},{near:.15e},{far:.15e}")?;
    }
    output.flush()
}
