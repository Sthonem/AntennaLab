import assert from 'node:assert/strict'
import test from 'node:test'
import { lReferenceSketch, matchesLReference } from './closedLReference.ts'

test('recognizes the exact L fixture, regardless of its start corner or winding', () => {
  const model = lReferenceSketch()
  assert(matchesLReference(model))
  assert(matchesLReference({ ...model, points: model.points.toReversed() }))
  assert(matchesLReference({ ...model, points: [...model.points.slice(1), model.points[0]] }))
  assert(matchesLReference({ ...model, points: model.points.map(([x, z]) => [x - 8, z + 8]) }))
})

test('neither approximates different sketches nor changes their height', () => {
  const model = lReferenceSketch()
  assert(!matchesLReference({ ...model, height: 128 }))
  assert(!matchesLReference({ ...model, points: model.points.map(([x, z], i) => [i === 4 ? x + 8 : x, z]) }))
  assert(!matchesLReference({ ...model, points: [[24, 24], [152, 24], [152, 152], [24, 152]] }))
})
