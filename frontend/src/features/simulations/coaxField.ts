import type { CoaxMesh } from './coaxProject.ts'

export type CoaxField = {
  mesh: CoaxMesh
  drive_port: 1
  phi_rad: number
  times_s: number[]
  r_m: number[]
  z_m: number[]
  /** Each frame stores |E| in V/m at rIndex * z_m.length + zIndex. */
  magnitude_vm: number[][]
}

const FIELD_KEYS = ['mesh', 'drive_port', 'phi_rad', 'times_s', 'r_m', 'z_m', 'magnitude_vm']
const LENGTH_ROUNDING_M = 1e-9

function validAxis(value: unknown, maximumCount: number, lower: number, upper: number): value is number[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > maximumCount) return false
  let previous = -Infinity
  for (const sample of value) {
    if (typeof sample !== 'number' || !Number.isFinite(sample) || sample < lower
      || sample > upper || sample <= previous) return false
    previous = sample
  }
  return true
}

export function validCoaxField(value: unknown, mesh: CoaxMesh): value is CoaxField {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  if (Object.keys(value).length !== FIELD_KEYS.length || !FIELD_KEYS.every((key) => Object.hasOwn(value, key))) return false
  const field = value as Record<string, unknown>
  if (field.mesh !== mesh || field.drive_port !== 1 || typeof field.phi_rad !== 'number'
    || !Number.isFinite(field.phi_rad) || Math.abs(field.phi_rad - Math.PI / 4) > 1e-6) return false
  if (!validAxis(field.times_s, 60, 0, 5e-9)
    || !validAxis(field.r_m, 20, 0.01 - LENGTH_ROUNDING_M, 0.0230230372 + LENGTH_ROUNDING_M)
    || !validAxis(field.z_m, 125, 0.68 - LENGTH_ROUNDING_M, 0.92 + LENGTH_ROUNDING_M)) return false

  const samplesPerFrame = field.r_m.length * field.z_m.length
  const frames = field.magnitude_vm
  if (!Array.isArray(frames) || frames.length !== field.times_s.length) return false
  let hasSignal = false
  for (const frame of frames) {
    if (!Array.isArray(frame) || frame.length !== samplesPerFrame) return false
    for (const magnitude of frame) {
      if (typeof magnitude !== 'number' || !Number.isFinite(magnitude) || magnitude < 0) return false
      hasSignal ||= magnitude > 0
    }
  }
  return hasSignal
}

export function compareCoaxFields(rust: CoaxField, reference: CoaxField) {
  const axesMatch = (a: number[], b: number[], tolerance: number) =>
    a.length === b.length && a.every((sample, index) => Math.abs(sample - b[index]) <= tolerance)
  if (rust.mesh !== reference.mesh || !axesMatch(rust.r_m, reference.r_m, LENGTH_ROUNDING_M)
    || !axesMatch(rust.z_m, reference.z_m, LENGTH_ROUNDING_M)
    || !axesMatch(rust.times_s, reference.times_s, 2e-15)) return null

  let largest = 0
  let maximum = 0
  let differenceEnergy = 0
  let referenceEnergy = 0
  for (const [index, frame] of rust.magnitude_vm.entries()) {
    const expected = reference.magnitude_vm[index]
    for (const [node, value] of frame.entries()) {
      const difference = Math.abs(value - expected[node])
      largest = Math.max(largest, difference)
      maximum = Math.max(maximum, value, expected[node])
      differenceEnergy += difference * difference
      referenceEnergy += expected[node] * expected[node]
    }
  }
  const nrmse = Math.sqrt(differenceEnergy / referenceEnergy)
  if (!Number.isFinite(nrmse)) return null
  return { maximum, largest, nrmse, sampleCount: rust.times_s.length * rust.r_m.length * rust.z_m.length }
}
