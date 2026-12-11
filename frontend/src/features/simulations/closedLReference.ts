import type { SketchModel, SketchPoint } from './cavitySketchModel'

export const L_REFERENCE_ID = 'closed-l-reference-tm1-v1'
export const L_HEIGHT_MM = 112
export const L_SECTION_MM: readonly SketchPoint[] = [
  [0, 0], [128, 0], [128, 72], [64, 72], [64, 128], [0, 128],
]

export function lReferenceSketch(): SketchModel {
  return { height: L_HEIGHT_MM, points: L_SECTION_MM.map(([x, z]) => [x + 24, z + 24]) }
}

export function matchesLReference(model: SketchModel): boolean {
  const { points } = model
  if (model.height !== L_HEIGHT_MM || points.length !== L_SECTION_MM.length) return false
  const x0 = Math.min(...points.map(([x]) => x))
  const z0 = Math.min(...points.map(([, z]) => z))
  const zero = points.findIndex(([x, z]) => x === x0 && z === z0)
  if (zero < 0) return false
  return [1, -1].some((direction) => L_SECTION_MM.every(([x, z], index) => {
    const [actualX, actualZ] = points[(zero + index * direction + points.length) % points.length]
    return actualX - x0 === x && actualZ - z0 === z
  }))
}
