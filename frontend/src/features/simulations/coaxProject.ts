export const COAX_MODEL_ID = 'coax-through-v1'
export const COAX_PROJECT_MAX_BYTES = 4096
export const COAX_PARAMETERS = ['s11', 's21', 's12', 's22'] as const

export type CoaxMesh = '4mm' | '2mm'
export type CoaxParameter = typeof COAX_PARAMETERS[number]
export type ComplexPair = [number, number]
export type CoaxResult = Record<CoaxParameter, ComplexPair[]> & {
  model_id: typeof COAX_MODEL_ID
  mesh: CoaxMesh
  solver_version: string
  frequency_hz: number[]
  reference_delay_ps: number
}

const PROJECT_FORMAT = 'antennalab-coax-through'
const PROJECT_VERSION = 1

export function validCoaxMesh(value: unknown): value is CoaxMesh {
  return value === '4mm' || value === '2mm'
}

export function encodeCoaxProject(mesh: CoaxMesh): string {
  return JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    model_id: COAX_MODEL_ID,
    inputs: { mesh },
  }, null, 2) + '\n'
}

export function decodeCoaxProject(text: string): CoaxMesh {
  if (new TextEncoder().encode(text).byteLength > COAX_PROJECT_MAX_BYTES) {
    throw new Error('The project file is too large.')
  }
  let project
  try {
    project = JSON.parse(text)
  } catch {
    throw new Error('The project file contains invalid JSON.')
  }
  if (project?.format !== PROJECT_FORMAT || project.version !== PROJECT_VERSION || project.model_id !== COAX_MODEL_ID
      || Object.keys(project).length !== 4 || !project.inputs || Object.keys(project.inputs).length !== 1
      || !validCoaxMesh(project.inputs.mesh)) {
    throw new Error('Unsupported coaxial line project.')
  }
  return project.inputs.mesh
}

export function validCoaxResult(value: unknown, mesh: CoaxMesh): value is CoaxResult {
  if (typeof value !== 'object' || value === null) return false
  const result = value as Record<string, unknown>
  const frequencies = result.frequency_hz
  if (result.model_id !== COAX_MODEL_ID || result.mesh !== mesh
      || typeof result.solver_version !== 'string' || !result.solver_version
      || typeof result.reference_delay_ps !== 'number' || !Number.isFinite(result.reference_delay_ps)
      || result.reference_delay_ps <= 0 || !Array.isArray(frequencies) || frequencies.length !== 91
      || !frequencies.every((frequency, index) => frequency === 300e6 + index * 10e6)) return false

  return COAX_PARAMETERS.every((parameter) => {
    const series = result[parameter]
    return Array.isArray(series) && series.length === frequencies.length
      && series.every((pair) => Array.isArray(pair) && pair.length === 2
        && pair.every((component) => Number.isFinite(component) && Math.abs(component) <= 1.01))
  })
}

export function encodeCoaxTouchstone(result: CoaxResult): string {
  const rows = result.frequency_hz.map((frequency, index) => (
    [frequency, ...COAX_PARAMETERS.flatMap((parameter) => result[parameter][index])].join(' ')
  ))
  return [
    `! AntennaLab simulation · ideal 50 ohm air coax · mesh ${result.mesh}`,
    '! Ports use reference planes 240 mm apart. S11, S21, S12, S22.',
    '# Hz S RI R 50',
    ...rows,
    '',
  ].join('\n')
}
