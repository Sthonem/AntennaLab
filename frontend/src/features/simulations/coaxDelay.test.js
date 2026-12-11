import assert from 'node:assert/strict'
import test from 'node:test'
import { coaxGroupDelayPs, summarizeCoaxDelay } from './coaxGroupDelay.ts'

const complex = angle => [Math.cos(angle), Math.sin(angle)]
const fixedDelay = 800
const response = hz => complex(-2 * Math.PI * hz * fixedDelay * 1e-12)

test('gets a constant delay across phase wrapping and a nonuniform frequency grid', () => {
  const frequencyHz = [300e6, 490e6, 510e6, 625e6, 650e6, 810e6, 1.2e9]
  const delay = coaxGroupDelayPs(frequencyHz, frequencyHz.map(response))
  assert.equal(delay.length, frequencyHz.length)
  assert(delay.every(value => Math.abs(value - fixedDelay) < 1e-10))
})

test('preserves missing phase and refuses to differentiate across it', () => {
  const frequencyHz = [300e6, 310e6, 320e6, 330e6, 340e6, 350e6]
  const transmission = frequencyHz.map(response)
  transmission[2] = [0, 0]
  const delay = coaxGroupDelayPs(frequencyHz, transmission)
  assert.deepEqual(delay.slice(1, 4), [null, null, null])
  assert(Math.abs(delay[0] - fixedDelay) < 1e-10)
  assert(Math.abs(delay[4] - fixedDelay) < 1e-10)
  assert(Math.abs(delay[5] - fixedDelay) < 1e-10)
  assert.deepEqual(summarizeCoaxDelay([null, 2, 3, 4], 3), { min: 2, max: 4, maxError: 1 })
  assert.equal(summarizeCoaxDelay([null], 3), null)
  assert.throws(() => coaxGroupDelayPs([1, 1], [response(1), response(1)]), /frequency order/)
})
