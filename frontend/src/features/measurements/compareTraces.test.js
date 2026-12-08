import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTraces } from './compareTraces.js'

function sweep(frequencyHz, db, phaseDeg = frequencyHz.map(() => 0)) {
  return { ports: 2, resistanceOhms: 50, frequencyHz, traces: { S21: { db, phaseDeg } } }
}

test('clips overlays to original rows in the common range and uses exact dB pairs', () => {
  const first = sweep([100, 200, 300, 400], [-9, -8, null, -5], [20, 10, null, 25])
  const second = sweep([150, 200, 250, 300, 400, 500], [-7, -6, -4, -3, -9, -2])

  assert.deepEqual(compareTraces(first, second, 'S21'), {
    ok: true,
    rangeHz: [150, 400],
    first: { frequencyHz: [200, 300, 400], trace: { db: [-8, null, -5], phaseDeg: [10, null, 25] } },
    second: { frequencyHz: [150, 200, 250, 300, 400], trace: { db: [-7, -6, -4, -3, -9], phaseDeg: [0, 0, 0, 0, 0] } },
    deltaDb: { sampleCount: 2, meanDb: -1, maxAbsDb: 4 },
  })
  assert.deepEqual(first.frequencyHz, [100, 200, 300, 400])
  assert.deepEqual(second.frequencyHz, [150, 200, 250, 300, 400, 500])
})

test('staggered overlapping samples do not produce interpolated deltas', () => {
  const first = sweep([100, 200, 300, 400], [-6, -5, -4, -3])
  const second = sweep([150, 250, 350, 450], [-5, -4, -3, -2])

  const result = compareTraces(first, second, 'S21')
  assert.equal(result.ok, true)
  assert.deepEqual(result.rangeHz, [150, 400])
  assert.deepEqual(result.first.frequencyHz, [200, 300, 400])
  assert.deepEqual(result.second.frequencyHz, [150, 250, 350])
  assert.equal(result.deltaDb, null)
})

test('shared endpoints permit an exact single-point comparison', () => {
  const first = sweep([100, 200], [-4, -3])
  const second = sweep([200, 300], [-3, -2])

  const result = compareTraces(first, second, 'S21')
  assert.equal(result.ok, true)
  assert.deepEqual(result.rangeHz, [200, 200])
  assert.deepEqual(result.deltaDb, { sampleCount: 1, meanDb: 0, maxAbsDb: 0 })
})

test('does not report a non-finite magnitude difference as a numeric result', () => {
  const first = sweep([100], [-1e308])
  const second = sweep([100], [1e308])
  assert.deepEqual(compareTraces(first, second, 'S21').deltaDb, { sampleCount: 1, meanDb: null, maxAbsDb: null })
})

test('rejects differences in port count, reference impedance and missing traces', () => {
  const first = sweep([100, 200], [-4, -3])
  const second = sweep([100, 200], [-3, -2])

  assert.deepEqual(compareTraces(first, { ...second, ports: 1 }, 'S21'), { ok: false, reason: 'port-count' })
  assert.deepEqual(compareTraces(first, { ...second, resistanceOhms: 75 }, 'S21'), { ok: false, reason: 'reference-impedance' })
  assert.deepEqual(compareTraces(first, second, 'S12'), { ok: false, reason: 'trace' })
})

test('rejects disjoint sweeps and an overlapping range with no recorded rows from one sweep', () => {
  const first = sweep([100, 500], [-8, -7])
  const disjoint = sweep([600, 700], [-5, -4])
  const betweenSamples = sweep([200, 300], [-3, -2])

  assert.deepEqual(compareTraces(first, disjoint, 'S21'), { ok: false, reason: 'no-overlap' })
  assert.deepEqual(compareTraces(first, betweenSamples, 'S21'), { ok: false, reason: 'no-overlap-samples' })
})
