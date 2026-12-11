import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SKETCH_FILE_MAX_BYTES, SKETCH_MAX_POINTS, SKETCH_MODEL, canAppendPoint, decodeSketch, encodeSketch,
  matchingBox, sketchArea, validSketchHeight,
} from './cavitySketchModel.ts'

const rectangle = [[8, 16], [136, 16], [136, 112], [8, 112]]
const concave = [[0, 0], [128, 0], [128, 64], [64, 64], [64, 128], [0, 128]]
const crossingClosure = [[0, 0], [64, 0], [64, 128], [128, 128]]

test('validates area in either winding and checks the closing edge', () => {
  assert.equal(sketchArea(rectangle), 128 * 96)
  assert.equal(sketchArea(concave), 128 * 128 - 64 * 64)
  assert.equal(sketchArea(concave.toReversed()), sketchArea(concave))
  assert(canAppendPoint(crossingClosure.slice(0, -1), crossingClosure.at(-1)))
  assert.equal(sketchArea(crossingClosure), null)
})

test('rejects crossing, touching, degenerate and backtracking paths', () => {
  assert(!canAppendPoint([[0, 0], [128, 0], [128, 128]], [64, 0]))
  assert(!canAppendPoint([[0, 0], [64, 0]], [32, 0]))
  assert(!canAppendPoint([[0, 0], [64, 0]], [0, 0]))
  const bow = [[0, 0], [128, 128], [0, 128], [128, 0]]
  assert(!canAppendPoint(bow.slice(0, -1), bow.at(-1)))
  assert(!canAppendPoint(rectangle, [137, 104]))
  assert(canAppendPoint(rectangle.slice(0, 2), [192, 16]))
  for (const points of [
    [[0, 0], [64, 0], [128, 0]],
    [[0, 0], [64, 0], [64, 64], [0, 64], [0, 32], [0, 48]],
    [...rectangle, rectangle[0]],
    [[0, 0], [NaN, 0], [64, 64]],
    [[0, 0], [200, 0], [64, 64]],
    [rectangle[0], [rectangle[1][0]], rectangle[2]],
    Array(3),
    bow,
  ]) assert.equal(sketchArea(points), null)
})

test('limits drafts to 64 vertices and matches only exact supported rectangles', () => {
  const path = [
    ...Array.from({ length: 25 }, (_, i) => [i * 8, 0]),
    ...Array.from({ length: 24 }, (_, i) => [192, (i + 1) * 8]),
    ...Array.from({ length: 16 }, (_, i) => [192 - (i + 1) * 8, 192]),
  ]
  assert(canAppendPoint(path.slice(0, SKETCH_MAX_POINTS - 1), path[SKETCH_MAX_POINTS - 1]))
  assert(!canAppendPoint(path.slice(0, SKETCH_MAX_POINTS), path[SKETCH_MAX_POINTS]))
  assert.deepEqual(matchingBox({ points: rectangle, height: 80 }), [128, 80, 96])
  assert.deepEqual(matchingBox({ points: rectangle.toReversed(), height: 192 }), [128, 192, 96])
  for (const points of [
    concave,
    [[64, 0], [128, 64], [64, 128], [0, 64]],
    [[0, 0], [72, 0], [72, 64], [0, 64]],
    [[0, 0], [64, 0], [128, 0], [128, 96], [0, 96]],
  ]) {
    assert(sketchArea(points) > 0)
    assert.equal(matchingBox({ points, height: 80 }), null)
  }
  assert.equal(matchingBox({ points: rectangle, height: 81 }), null)
})

test('decodes only closed sketches using versioned local geometry data', () => {
  const model = { points: concave, height: 96 }
  const saved = encodeSketch(model)
  assert.deepEqual(JSON.parse(saved), { model_id: SKETCH_MODEL, version: 1, height_mm: 96, points_mm: concave })
  assert.deepEqual(decodeSketch(saved), model)
  const data = JSON.parse(saved)
  for (const scene of [
    { ...data, version: 2 },
    { ...data, material: 'PEC' },
    { ...data, points_mm: crossingClosure },
    { ...data, height_mm: '96' },
    { ...data, height_mm: 88 },
    { ...data, points_mm: [[0, 0], [128, 0]] },
    { ...data, points_mm: [[0, 0], [128, 0], [128, 128, 0]] },
  ]) assert.throws(() => decodeSketch(JSON.stringify(scene)), /Invalid footprint sketch/u)
  assert.throws(() => encodeSketch({ points: crossingClosure, height: 80 }), /Invalid footprint sketch/u)
  assert.throws(() => decodeSketch('{"points_mm":'), /invalid JSON/u)
  assert.throws(() => decodeSketch(' '.repeat(SKETCH_FILE_MAX_BYTES + 1)), /too large/u)
  assert.throws(() => decodeSketch('ö'.repeat(SKETCH_FILE_MAX_BYTES / 2 + 1)), /too large/u)
  assert.equal(validSketchHeight(64), true)
  assert.equal(validSketchHeight(192), true)
  assert.equal(validSketchHeight(200), false)
})
