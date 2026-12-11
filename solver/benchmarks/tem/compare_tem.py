"""Compare two fixed TEM pulse traces against the same analytical reference."""

import argparse
from bisect import bisect_left
import csv
import json
from math import exp, isfinite, sqrt
from pathlib import Path

C = 299_792_458.0
SIGMA_S = 0.08 / C
SOURCE_CENTER_S = 4 * SIGMA_S
TRANSIT_S = 1 / C
NRMSE_LIMIT = 0.01
PROBES = (("near", 1.0), ("far", 2.0))


def read_trace(path, near_column, far_column):
    with path.open(newline='', encoding='utf-8') as handle:
        rows = list(csv.DictReader(handle))
    times = [float(row['time_s']) for row in rows]
    fields = {key: [float(row[column]) for row in rows]
              for key, column in (("near", near_column), ("far", far_column))}
    if (len(times) < 2 or times[0] != 0 or not all(a < b for a, b in zip(times, times[1:]))
            or not all(isfinite(value) for values in (times, *fields.values()) for value in values)):
        raise ValueError(f'Invalid trace: {path}')
    return times, fields


def interpolate(times, values, time):
    index = bisect_left(times, time)
    if index == 0 or index == len(times):
        raise ValueError('Cannot compare outside the shared time range.')
    fraction = (time - times[index - 1]) / (times[index] - times[index - 1])
    return values[index - 1] + fraction * (values[index] - values[index - 1])


def gaussian(time, peak_time):
    return exp(-0.5 * ((time - peak_time) / SIGMA_S) ** 2)


def nrmse(left, right, analytical):
    return sqrt(sum((a - b) ** 2 for a, b in zip(left, right, strict=True)) / sum(x * x for x in analytical))


def compare(root):
    open_summary = json.loads((root / 'openems/summary.json').read_text())
    rust_times, rust = read_trace(root / 'antennalab.csv', 'ey_near_v_per_m', 'ey_far_v_per_m')
    open_times, openems = read_trace(root / 'openems/trace.csv', 'ey_near_v_m', 'ey_far_v_m')
    sample_interval = max(rust_times[1], open_times[1])
    results = {
        'openEMS_python_version': open_summary['openems_python_version'],
        'dz_m': open_summary['dz_m'],
        'sample_interval_ps': sample_interval * 1e12,
        'source_plane_max_error_v_per_m': open_summary['source_max_abs_error_v_m'],
        'sample_counts': {'antennalab': len(rust_times), 'openems': len(open_times)},
        'probes': {},
    }
    passed = True
    for probe, z in PROBES:
        analytical_peak = SOURCE_CENTER_S + (z - 0.5) / C
        indices = [index for index, time in enumerate(rust_times)
                   if abs(time - analytical_peak) <= 3 * SIGMA_S and open_times[0] < time < open_times[-1]]
        analytical = [gaussian(rust_times[index], analytical_peak) for index in indices]
        rust_values = [rust[probe][index] for index in indices]
        open_values = [interpolate(open_times, openems[probe], rust_times[index]) for index in indices]
        peak_times = {name: times[max(range(len(field[probe])), key=field[probe].__getitem__)]
                      for name, times, field in (('antennalab', rust_times, rust), ('openems', open_times, openems))}
        error_rust = nrmse(rust_values, analytical, analytical)
        error_open = nrmse(open_values, analytical, analytical)
        parity = nrmse(rust_values, open_values, analytical)
        peak_errors = {name: abs(time - analytical_peak) for name, time in peak_times.items()}
        passed &= max(parity, error_rust, error_open) <= NRMSE_LIMIT and max(peak_errors.values()) <= sample_interval
        results['probes'][probe] = {
            'z_m': z,
            'window_sample_count': len(indices),
            'peak_ns': {name: time * 1e9 for name, time in {'analytical': analytical_peak, **peak_times}.items()},
            'analytic_nrmse_percent': {'antennalab': error_rust * 100, 'openems': error_open * 100},
            'inter_solver_nrmse_percent': parity * 100,
            'inter_solver_max_abs_v_per_m': max(abs(a - b) for a, b in zip(rust_values, open_values, strict=True)),
        }
    near = results['probes']['near']['peak_ns']
    far = results['probes']['far']['peak_ns']
    results['inter_probe_delay_ns'] = {name: far_at - near[name] for name, far_at in far.items()}
    passed &= all(abs(value - TRANSIT_S * 1e9) <= sample_interval * 1e9
                  for value in results['inter_probe_delay_ns'].values())
    results['passed'] = passed
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('results', type=Path)
    args = parser.parse_args()
    levels = {mesh: compare(args.results / mesh) for mesh in ('5mm', '2.5mm')}
    converged = all(
        levels['2.5mm']['probes'][probe]['analytic_nrmse_percent'][engine]
        < levels['5mm']['probes'][probe]['analytic_nrmse_percent'][engine]
        for probe, _ in PROBES for engine in ('antennalab', 'openems')
    )
    report = {
        'case': 'Fixed vacuum parallel-plate TEM Gaussian pulse',
        'expected_inter_probe_delay_ns': TRANSIT_S * 1e9,
        'waveform_error_limit_percent': NRMSE_LIMIT * 100,
        'peak_error_limit': 'One coarser output sample for each mesh',
        'window': 'Analytical pulse center ±3 sigma per probe, with no fitted time or gain shift',
        'error_normalization': 'Analytical waveform energy within the comparison window',
        'refinement_analytic_error_decreased': converged,
        'passed': converged and all(level['passed'] for level in levels.values()),
        'meshes': levels,
    }
    summary = json.dumps(report, indent=2) + '\n'
    (args.results / 'comparison.json').write_text(summary, encoding='utf-8')
    print(summary)
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
