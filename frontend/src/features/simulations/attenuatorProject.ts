export const ATTENUATOR_MODEL_ID = 'resistive-t-pad-v1'
export const ATTENUATOR_PROJECT_MAX_BYTES = 4096
export const RESISTANCE_MIN = 0.01
export const RESISTANCE_MAX = 100000
export const RESISTANCE_KEYS = ['left_ohm', 'shunt_ohm', 'right_ohm'] as const
export type AttenuatorInputs = Record<typeof RESISTANCE_KEYS[number], number>

const PROJECT_FORMAT = 'antennalab-attenuator'
const PROJECT_VERSION = 1

function validResistance(value: unknown): value is number {
  return typeof value === 'number' && value >= RESISTANCE_MIN && value <= RESISTANCE_MAX
}

export function parseResistance(text: string): number | null {
  const value = text.trim()
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value)) return null
  const resistance = Number(value.replace(',', '.'))
  return validResistance(resistance) ? resistance : null
}

export function validAttenuatorInputs(value: unknown): value is AttenuatorInputs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const inputs = value as Record<string, unknown>
  return Object.keys(inputs).length === RESISTANCE_KEYS.length
    && RESISTANCE_KEYS.every((key) => Object.hasOwn(inputs, key) && validResistance(inputs[key]))
}

export function encodeAttenuatorProject({ left_ohm, shunt_ohm, right_ohm }: AttenuatorInputs): string {
  return JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    model_id: ATTENUATOR_MODEL_ID,
    inputs: { left_ohm, shunt_ohm, right_ohm },
  }, null, 2) + '\n'
}

export function decodeAttenuatorProject(text: string): AttenuatorInputs {
  if (new TextEncoder().encode(text).byteLength > ATTENUATOR_PROJECT_MAX_BYTES) {
    throw new Error('The project file is too large.')
  }
  let project
  try {
    project = JSON.parse(text)
  } catch {
    throw new Error('The project file contains invalid JSON.')
  }
  if (project?.format !== PROJECT_FORMAT || project.version !== PROJECT_VERSION || project.model_id !== ATTENUATOR_MODEL_ID) {
    throw new Error('Unsupported attenuator project format or version.')
  }
  if (!validAttenuatorInputs(project.inputs)) {
    throw new Error('The project contains invalid resistance values.')
  }
  return project.inputs
}
