import { COAX_PARAMETERS, validCoaxResult } from './coaxProject.ts'
import type { CoaxParameter, CoaxResult } from './coaxProject.ts'

export const COAX_CONVERGENCE_LIMIT = 0.0025

const SOLVER_VERSION = /^antennalab-fdtd\/\d+\.\d+\.\d+$/

type DeltaPeak = { value: number, frequencyHz: number }

export type CoaxConvergenceReport = {
  modelId: CoaxResult['model_id']
  solverVersion: string
  referenceDelayPs: number
  pass: boolean
  sampleCount: number
  frequencyHz: number[]
  limit: number
  worst: DeltaPeak & { parameter: CoaxParameter }
  byParameter: Record<CoaxParameter, DeltaPeak>
  deltas: Record<CoaxParameter, number[]>
}

export function buildCoaxConvergence(coarse: CoaxResult, fine: CoaxResult): CoaxConvergenceReport {
  if (!validCoaxResult(coarse, '4mm') || !validCoaxResult(fine, '2mm')
    || !SOLVER_VERSION.test(fine.solver_version) || coarse.solver_version !== fine.solver_version
    || coarse.reference_delay_ps !== fine.reference_delay_ps) {
    throw new Error('Incompatible coaxial mesh results.')
  }

  const frequencyHz = Array.from(fine.frequency_hz)
  if (!frequencyHz.every((hz, index) => Number.isFinite(hz) && hz === coarse.frequency_hz[index])) {
    throw new Error('Coaxial mesh results must use the same frequency grid.')
  }

  const byParameter = {} as Record<CoaxParameter, DeltaPeak>
  const deltas = {} as Record<CoaxParameter, number[]>
  let worst: CoaxConvergenceReport['worst'] = { parameter: 's11', value: 0, frequencyHz: frequencyHz[0] }

  for (const parameter of COAX_PARAMETERS) {
    let peak: DeltaPeak = { value: 0, frequencyHz: frequencyHz[0] }
    deltas[parameter] = frequencyHz.map((hz, index) => {
      const previous = coarse[parameter][index]
      const next = fine[parameter][index]
      if (!previous || !next) throw new Error('Missing coaxial S-parameter sample.')
      // Compare complex S directly so a phase change is visible even at constant magnitude.
      const value = Math.hypot(next[0] - previous[0], next[1] - previous[1])
      if (!Number.isFinite(value)) throw new Error('Invalid coaxial S-parameter sample.')
      if (value > peak.value) peak = { value, frequencyHz: hz }
      return value
    })
    byParameter[parameter] = peak
    if (peak.value > worst.value) worst = { parameter, ...peak }
  }

  return {
    modelId: fine.model_id,
    solverVersion: fine.solver_version,
    referenceDelayPs: fine.reference_delay_ps,
    pass: worst.value <= COAX_CONVERGENCE_LIMIT,
    sampleCount: frequencyHz.length,
    frequencyHz,
    limit: COAX_CONVERGENCE_LIMIT,
    worst,
    byParameter,
    deltas,
  }
}

export function encodeCoaxConvergenceCsv(report: CoaxConvergenceReport): string {
  const header = [
    'model_id', 'solver_version', 'coarse_mesh_mm', 'fine_mesh_mm', 'reference_impedance_ohm',
    'reference_delay_ps', 'max_delta_s_limit', 'within_limit', 'frequency_hz',
    ...COAX_PARAMETERS.map((parameter) => `delta_${parameter}`),
  ]
  const metadata = [
    report.modelId, report.solverVersion, 4, 2, 50, report.referenceDelayPs, report.limit, report.pass,
  ]
  // Reports are built from validated model and version identifiers, and finite numeric results.
  const rows = report.frequencyHz.map((hz, index) => (
    [...metadata, hz, ...COAX_PARAMETERS.map((parameter) => report.deltas[parameter][index])].join(',')
  ))
  return [header.join(','), ...rows, ''].join('\r\n')
}
