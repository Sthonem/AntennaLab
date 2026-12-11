import { validBoxDimension, validBoxDimensions } from './cavityWorkbenchModel.ts'
import type { BoxDimensions } from './cavityWorkbenchModel.ts'

export const SKETCH_MODEL = 'lab-footprint-sketch-v1'
export const SKETCH_MAX_MM = 192
export const SKETCH_STEP_MM = 8
export const SKETCH_MAX_POINTS = 64
export const SKETCH_FILE_MAX_BYTES = 8192
const SKETCH_VERSION = 1

export type SketchPoint = [x: number, z: number]
export type SketchModel = { points: SketchPoint[], height: number }

export const validSketchHeight = validBoxDimension

function validCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= 0 && value <= SKETCH_MAX_MM && value % SKETCH_STEP_MM === 0
}

function validPoint(value: unknown): value is SketchPoint {
  return Array.isArray(value) && value.length === 2
    && validCoordinate(value[0]) && validCoordinate(value[1])
}

function validPoints(value: unknown): value is SketchPoint[] {
  if (!Array.isArray(value) || value.length > SKETCH_MAX_POINTS) return false
  const seen = new Set<number>()
  for (const point of value) {
    if (!validPoint(point)) return false
    const key = point[0] * (SKETCH_MAX_MM + 1) + point[1]
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

function orientation(a: SketchPoint, b: SketchPoint, c: SketchPoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function inBounds(a: SketchPoint, b: SketchPoint, point: SketchPoint) {
  return point[0] >= Math.min(a[0], b[0]) && point[0] <= Math.max(a[0], b[0])
    && point[1] >= Math.min(a[1], b[1]) && point[1] <= Math.max(a[1], b[1])
}

function segmentsIntersect(a: SketchPoint, b: SketchPoint, c: SketchPoint, d: SketchPoint) {
  const abc = orientation(a, b, c)
  const abd = orientation(a, b, d)
  const cda = orientation(c, d, a)
  const cdb = orientation(c, d, b)
  return (abc * abd < 0 && cda * cdb < 0)
    || (abc === 0 && inBounds(a, b, c)) || (abd === 0 && inBounds(a, b, d))
    || (cda === 0 && inBounds(c, d, a)) || (cdb === 0 && inBounds(c, d, b))
}

function simpleEdges(points: SketchPoint[], closed: boolean) {
  const count = points.length
  const edges = closed ? count : count - 1
  for (let index = 0; index < edges; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % count]
    if (closed || index + 1 < edges) {
      const c = points[(index + 2) % count]
      // Adjacent edges may share an end point, but may not reverse along
      // the same segment, even when every vertex is distinct.
      const direction = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])
      if (orientation(a, b, c) === 0 && direction < 0) return false
    }
    // First and last are adjacent when the footprint is closed.
    const limit = closed && index === 0 ? edges - 1 : edges
    for (let other = index + 2; other < limit; other += 1) {
      if (segmentsIntersect(a, b, points[other], points[(other + 1) % count])) return false
    }
  }
  return true
}

export function canAppendPoint(points: SketchPoint[], point: SketchPoint): boolean {
  if (points.length >= SKETCH_MAX_POINTS) return false
  const path = [...points, point]
  return validPoints(path) && simpleEdges(path, false)
}

/** Area in square millimeters. The final edge joins the last point to the first. */
export function sketchArea(points: unknown): number | null {
  if (!validPoints(points) || points.length < 3 || !simpleEdges(points, true)) return null
  let twiceArea = 0
  for (const [index, [x, z]] of points.entries()) {
    const [nextX, nextZ] = points[(index + 1) % points.length]
    twiceArea += x * nextZ - z * nextX
  }
  const area = Math.abs(twiceArea) / 2
  return area > 0 ? area : null
}

/** Return workbench sizes only for an exact, supported four-corner rectangle. */
export function matchingBox({ points, height }: SketchModel): BoxDimensions | null {
  if (points.length !== 4 || sketchArea(points) === null) return null
  const xs = points.map(([x]) => x)
  const zs = points.map(([, z]) => z)
  const left = Math.min(...xs)
  const right = Math.max(...xs)
  const near = Math.min(...zs)
  const far = Math.max(...zs)
  const dimensions = [right - left, height, far - near]
  if (!validBoxDimensions(dimensions)) return null
  return points.every(([x, z]) => (x === left || x === right) && (z === near || z === far))
    ? dimensions : null
}

export function encodeSketch({ points, height }: SketchModel): string {
  if (!validSketchHeight(height) || sketchArea(points) === null) throw new Error('Invalid footprint sketch.')
  return JSON.stringify({
    model_id: SKETCH_MODEL, version: SKETCH_VERSION, height_mm: height, points_mm: points,
  }, null, 2) + '\n'
}

export function decodeSketch(text: string): SketchModel {
  if (text.length > SKETCH_FILE_MAX_BYTES || new TextEncoder().encode(text).byteLength > SKETCH_FILE_MAX_BYTES) {
    throw new Error('The sketch file is too large.')
  }
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error('The sketch file contains invalid JSON.')
  }
  if (!payload || typeof payload !== 'object' || Object.keys(payload).length !== 4) {
    throw new Error('Invalid footprint sketch.')
  }
  const { model_id, version, height_mm, points_mm } = payload as Record<string, unknown>
  if (model_id !== SKETCH_MODEL || version !== SKETCH_VERSION
    || !validSketchHeight(height_mm) || !validPoints(points_mm) || sketchArea(points_mm) === null) {
    throw new Error('Invalid footprint sketch.')
  }
  return { points: points_mm, height: height_mm }
}
