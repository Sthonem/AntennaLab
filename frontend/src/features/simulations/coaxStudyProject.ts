import { COAX_MODEL_ID, decodeCoaxProject, validCoaxMesh, validCoaxResult } from './coaxProject.ts'
import type { CoaxMesh, CoaxResult } from './coaxProject.ts'
import { buildCoaxConvergence } from './coaxConvergence.ts'
import { parseCoaxReference } from './coaxComparison.ts'
import { validCoaxField } from './coaxField.ts'
import type { CoaxField } from './coaxField.ts'

export const COAX_STUDY_MAX_BYTES = 13 * 1024 * 1024
export const EXTERNAL_SOLVERS = ['CST Studio Suite', 'Ansys HFSS', 'Keysight ADS', 'MATLAB', 'openEMS', 'VNA', 'Other'] as const
export type ExternalSolver = typeof EXTERNAL_SOLVERS[number]

type OpenemsReference = { mesh: CoaxMesh; version: string; text: string }

export type CoaxReferenceSource = (OpenemsReference & { kind: 'bundled' })
  | (OpenemsReference & { kind: 'local'; field?: CoaxField })
  | { kind: 'external'; solver: ExternalSolver; filename: string; text: string }

export type CoaxStudy = {
  mesh: CoaxMesh
  result: CoaxResult | null
  convergence: { coarse: CoaxResult; fine: CoaxResult } | null
  reference: CoaxReferenceSource | null
  rustField?: CoaxField
}

const FORMAT = 'antennalab-coax-through'
const VERSION = 3
const RUST_FIELD_VERSION = 4
const MODEL_FIELDS = ['model_id', 'mesh', 'solver_version', 'frequency_hz', 'reference_delay_ps', 's11', 's21', 's12', 's22']
const FIXTURE = { reference_impedance_ohm: 50, reference_planes_m: [0.68, 0.92] }
const SOLVER = /^antennalab-fdtd\/\d+\.\d+\.\d+$/
const OPENEMS = /^0\.37\.0(?:[.+-][a-zA-Z0-9.+-]{1,60})?$/
const REF_DELAY_PS = 0.24 / 299_792_458 * 1e12

function exactFields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key))
}

function validStoredResult(value: unknown, mesh: CoaxMesh): value is CoaxResult {
  return exactFields(value, MODEL_FIELDS) && validCoaxResult(value, mesh) && SOLVER.test(value.solver_version)
    && Math.abs(value.reference_delay_ps - REF_DELAY_PS) < 1e-9
}

export function isExternalSolver(value: unknown): value is ExternalSolver {
  return typeof value === 'string' && EXTERNAL_SOLVERS.some((solver) => solver === value)
}

export function decodeCoaxReferenceSource(value: unknown, mesh: CoaxMesh): CoaxReferenceSource {
  if (exactFields(value, ['kind', 'solver', 'filename', 'text']) && value.kind === 'external'
    && isExternalSolver(value.solver) && typeof value.filename === 'string'
    && /^[^\x00-\x1f\\/]{1,255}$/.test(value.filename) && typeof value.text === 'string') {
    parseCoaxReference(value.filename, value.text)
    return { kind: 'external', solver: value.solver, filename: value.filename, text: value.text }
  }
  const referenceFields = ['kind', 'mesh', 'version', 'text']
  const hasField = exactFields(value, [...referenceFields, 'field'])
  if ((hasField || exactFields(value, referenceFields))
    && (value.kind === 'bundled' || value.kind === 'local') && value.mesh === mesh
    && typeof value.version === 'string' && OPENEMS.test(value.version) && typeof value.text === 'string') {
    const reference = parseCoaxReference('openems.s2p', value.text)
    if (reference.frequencyHz.length !== 91
      || !reference.frequencyHz.every((frequency, index) => frequency === 300e6 + index * 10e6)) {
      throw new Error('Unsupported coaxial line project.')
    }
    const base = { mesh, version: value.version, text: value.text }
    if (hasField) {
      if (value.kind !== 'local' || !validCoaxField(value.field, mesh)) {
        throw new Error('Unsupported coaxial line project.')
      }
      return { kind: 'local', ...base, field: value.field }
    }
    return { kind: value.kind, ...base }
  }
  throw new Error('Unsupported coaxial line project.')
}

export function encodeCoaxStudy(study: CoaxStudy): string {
  return JSON.stringify({
    format: FORMAT, version: study.rustField ? RUST_FIELD_VERSION : VERSION, model_id: COAX_MODEL_ID, fixture: FIXTURE,
    inputs: { mesh: study.mesh }, result: study.result, convergence: study.convergence,
    reference: study.reference,
    ...(study.rustField ? { rust_field: study.rustField } : {}),
  }, null, 2) + '\n'
}

export function decodeCoaxStudy(text: string): CoaxStudy {
  if (new TextEncoder().encode(text).byteLength > COAX_STUDY_MAX_BYTES) {
    throw new Error('The project file is too large.')
  }
  let project
  try {
    project = JSON.parse(text)
  } catch {
    throw new Error('The project file contains invalid JSON.')
  }
  if (project?.version === 1) {
    return { mesh: decodeCoaxProject(text), result: null, convergence: null, reference: null }
  }
  const keys = ['format', 'version', 'model_id', 'fixture', 'inputs', 'result', 'convergence', 'reference']
  const hasRustField = project?.version === RUST_FIELD_VERSION
  if (!exactFields(project, hasRustField ? [...keys, 'rust_field'] : keys)
    || project.format !== FORMAT || (project.version !== 2 && project.version !== VERSION && !hasRustField)
    || project.model_id !== COAX_MODEL_ID
    || !exactFields(project.fixture, ['reference_impedance_ohm', 'reference_planes_m'])
    || project.fixture.reference_impedance_ohm !== FIXTURE.reference_impedance_ohm
    || !Array.isArray(project.fixture.reference_planes_m) || project.fixture.reference_planes_m.length !== 2
    || project.fixture.reference_planes_m[0] !== FIXTURE.reference_planes_m[0]
    || project.fixture.reference_planes_m[1] !== FIXTURE.reference_planes_m[1]
    || !exactFields(project.inputs, ['mesh']) || !validCoaxMesh(project.inputs.mesh)) {
    throw new Error('Unsupported coaxial line project.')
  }
  const mesh = project.inputs.mesh
  const result = project.result
  if (result !== null && !validStoredResult(result, mesh)) throw new Error('Unsupported coaxial line project.')

  let convergence: CoaxStudy['convergence'] = null
  if (project.convergence !== null) {
    if (!exactFields(project.convergence, ['coarse', 'fine'])
      || !validStoredResult(project.convergence.coarse, '4mm')
      || !validStoredResult(project.convergence.fine, '2mm')) {
      throw new Error('Unsupported coaxial line project.')
    }
    convergence = { coarse: project.convergence.coarse, fine: project.convergence.fine }
    buildCoaxConvergence(convergence.coarse, convergence.fine)
  }
  const reference = project.reference === null ? null : decodeCoaxReferenceSource(project.reference, mesh)
  if (reference && !result) throw new Error('Unsupported coaxial line project.')
  if (project.version === 2 && reference?.kind === 'local' && reference.field) {
    throw new Error('Unsupported coaxial line project.')
  }
  if (hasRustField) {
    if (!result || !validCoaxField(project.rust_field, mesh)) throw new Error('Unsupported coaxial line project.')
    return { mesh, result, convergence, reference, rustField: project.rust_field }
  }
  return { mesh, result, convergence, reference }
}
