import { validAttenuatorInputs } from './attenuatorProject.ts'
import type { AttenuatorInputs } from './attenuatorProject.ts'

export const MAX_T_PAD_TOLERANCE = 5

export function tPadToleranceCorners(nominal: AttenuatorInputs, percent: number): AttenuatorInputs[] | null {
  if (!validAttenuatorInputs(nominal) || !Number.isFinite(percent) || percent < 0 || percent > MAX_T_PAD_TOLERANCE) {
    return null
  }
  if (percent === 0) return [nominal]

  const span = percent / 100
  const factors = [1 - span, 1 + span]
  const corners = factors.flatMap(left => factors.flatMap(shunt => factors.map(right => ({
    left_ohm: nominal.left_ohm * left,
    shunt_ohm: nominal.shunt_ohm * shunt,
    right_ohm: nominal.right_ohm * right,
  }))))
  return corners.every(validAttenuatorInputs) ? corners : null
}
