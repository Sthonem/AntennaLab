import assert from 'node:assert/strict'
import test from 'node:test'
import { compareCoaxReference, parseCoaxReference } from './coaxComparison.ts'

const radians = Math.PI / 180
const polar = (angle) => [Math.cos(angle * radians), Math.sin(angle * radians)]
const result = {
  frequency_hz: [600e6, 700e6, 800e6],
  reference_delay_ps: 1000,
  s11: [[0, 0], [1, 0], [0, 0]],
  s21: [polar(179), polar(108), polar(72)],
}

test('aligns imported transmission phase to the analytical branch at exact frequencies', () => {
  const reference = parseCoaxReference('reference.s2p', `# MHz S DB R 50
600 -70 0 -3 -179 0 0 -60 0
620 -70 0 -1 0 0 0 -60 0
700 -70 0 -1 108 0 0 -60 0`)
  const comparison = compareCoaxReference(result, reference, 's21')
  assert.deepEqual(comparison.frequencyHz, [600e6, 700e6])
  assert.deepEqual(comparison.trace.db, [-3, -1])
  assert(Math.abs(comparison.trace.phaseDeg[0] + 179) < 1e-10)
  assert(Math.abs(comparison.trace.phaseDeg[1] + 252) < 1e-10)
  assert.equal(comparison.matchedCount, 2)
  assert(Math.abs(comparison.maxMagnitudeDeltaDb - 3) < 1e-10)
  assert(Math.abs(comparison.maxPhaseDeltaDeg - 2) < 1e-10)
  assert(Math.abs(comparison.residual.db[0] + 3) < 1e-10)
  assert(Math.abs(comparison.residual.phaseDeg[0] - 2) < 1e-10)
})

test('preserves zeros as null and summarizes reflection magnitude only', () => {
  const reference = parseCoaxReference('reference.s2p', `# MHz S MA R 50
600 0 70 1 0 1 0 0 0
700 0.5 240 1 0 1 0 0 0
800 1 0 1 0 1 0 0 0`)
  const comparison = compareCoaxReference(result, reference, 's11')
  assert.deepEqual(comparison.trace.phaseDeg, [null, -120, 0])
  assert.deepEqual(comparison.trace.db, [null, 20 * Math.log10(0.5), 0])
  assert.equal(comparison.maxPhaseDeltaDeg, null)
  assert.deepEqual(comparison.residual.phaseDeg, [null, null, null])
  assert.equal(comparison.maxMagnitudeDeltaDb, Math.abs(20 * Math.log10(0.5)))
})

test('rejects other port references and preserves an empty exact overlap', () => {
  const row = '600.001 0 0 1 0 1 0 0 0'
  assert.throws(() => parseCoaxReference('reference.s1p', '# MHz S RI R 50\n600 0 0'), /two-port/)
  assert.throws(() => parseCoaxReference('reference.s2p', `# MHz S RI R 75\n${row}`), /50 Ω/)
  const reference = parseCoaxReference('reference.s2p', `# MHz S RI R 50\n${row}`)
  const comparison = compareCoaxReference(result, reference, 's21')
  assert.equal(comparison.matchedCount, 0)
  assert.equal(comparison.maxMagnitudeDeltaDb, null)
  assert.equal(comparison.maxPhaseDeltaDeg, null)
  assert.deepEqual(comparison.trace, { db: [], phaseDeg: [] })
})
