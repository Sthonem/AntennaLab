import assert from 'node:assert/strict'
import test from 'node:test'
import { tPadToleranceCorners } from './resistorToleranceStudy.ts'

const pad = { left_ohm: 100, shunt_ohm: 1000, right_ohm: 200 }

test('changes each resistor independently over its lower and upper tolerance limits', () => {
  const corners = tPadToleranceCorners(pad, 5)
  assert.equal(corners.length, 8)
  assert.equal(new Set(corners.map(corner => JSON.stringify(corner))).size, 8)
  assert(corners.some(c => c.left_ohm === 95 && c.shunt_ohm === 1050 && c.right_ohm === 190))
  assert(corners.some(c => c.left_ohm === 105 && c.shunt_ohm === 950 && c.right_ohm === 210))
  assert.deepEqual(tPadToleranceCorners(pad, 0), [pad])
})

test('rejects out-of-bounds tolerances and resistance corners rather than clipping them', () => {
  assert.equal(tPadToleranceCorners(pad, -1), null)
  assert.equal(tPadToleranceCorners(pad, 5.01), null)
  assert.equal(tPadToleranceCorners(pad, NaN), null)
  assert.equal(tPadToleranceCorners({ ...pad, left_ohm: 0.01 }, 1), null)
  assert.equal(tPadToleranceCorners({ ...pad, shunt_ohm: 100000 }, 1), null)
})
