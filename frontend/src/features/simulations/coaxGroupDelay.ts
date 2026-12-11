import type { ComplexPair } from './coaxProject.ts'

const TAU = 2 * Math.PI

function validPhase(pair: ComplexPair): number | null {
  const [real, imag] = pair
  if (!Number.isFinite(real) || !Number.isFinite(imag) || (real === 0 && imag === 0)) return null
  return Math.atan2(imag, real)
}

function principalDifference(left: number, right: number): number {
  const delta = right - left
  if (delta > Math.PI) return delta - TAU
  if (delta < -Math.PI) return delta + TAU
  return delta
}

export function coaxGroupDelayPs(frequencyHz: number[], transmission: ComplexPair[]): (number | null)[] {
  if (frequencyHz.length !== transmission.length) throw new Error('Mismatched coaxial transmission samples.')
  const phase = transmission.map(validPhase)
  const intervals = frequencyHz.slice(1).map((hz, index) => {
    const stepHz = hz - frequencyHz[index]
    if (!Number.isFinite(stepHz) || stepHz <= 0) throw new Error('Invalid coaxial frequency order.')
    const left = phase[index]
    const right = phase[index + 1]
    const slope = left === null || right === null ? null : principalDifference(left, right) / stepHz
    return { stepHz, slope }
  })

  // The benchmark's fine frequency spacing makes the adjacent phase change
  // unambiguous. Never differentiate across an undefined phase sample.
  return phase.map((value, index) => {
    if (value === null) return null
    const before = intervals[index - 1]
    const after = intervals[index]
    if (before?.slope === null || after?.slope === null) return null
    // At interior points, this weighted estimate also works for nonuniform spacing.
    const derivative = before && after
      ? (before.slope * after.stepHz + after.slope * before.stepHz) / (before.stepHz + after.stepHz)
      : (before ?? after)?.slope
    return derivative === undefined ? null : -1e12 * derivative / TAU
  })
}

export function summarizeCoaxDelay(delayPs: (number | null)[], referencePs: number) {
  const defined = delayPs.filter((value): value is number => value !== null && Number.isFinite(value))
  if (!defined.length) return null
  const min = Math.min(...defined)
  const max = Math.max(...defined)
  return { min, max, maxError: Math.max(Math.abs(min - referencePs), Math.abs(max - referencePs)) }
}
