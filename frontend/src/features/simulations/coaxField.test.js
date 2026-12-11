import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareCoaxFields, validCoaxField } from './coaxField.ts'

function example() {
  return {
    mesh: '2mm',
    drive_port: 1,
    phi_rad: Math.PI / 4,
    times_s: [1.5e-9, 2e-9, 2.5e-9],
    r_m: [0.01, 0.0165, 0.0230230372],
    z_m: [0.68, 0.92],
    magnitude_vm: [
      [0, 0, 0, 0, 0, 0],
      [45, 0, 29, 0, 21, 0],
      [0, 44, 0, 29, 0, 21],
    ],
  }
}

test('accepts a nonzero cutaway series on the requested mesh', () => {
  assert(validCoaxField(example(), '2mm'))
  assert(validCoaxField({ ...example(), mesh: '4mm' }, '4mm'))
  assert(!validCoaxField(example(), '4mm'))
})

test('rejects invalid provenance, shape and coordinates outside the fixed fixture', () => {
  for (const changes of [
    { extra: true },
    { drive_port: 2 },
    { phi_rad: Math.PI / 2 },
    { phi_rad: Infinity },
    { times_s: [-1e-9, 2e-9, 3e-9] },
    { times_s: [1.5e-9, 1.5e-9, 2e-9] },
    { times_s: [1.5e-9, 2e-9, 5.01e-9] },
    { times_s: Array.from({ length: 61 }, (_, index) => index * 5e-11) },
    { r_m: [0.0099, 0.02] },
    { r_m: [0.0231, 0.01] },
    { z_m: [0.67, 0.92] },
    { z_m: [0.68, 0.93] },
    { z_m: [0.8] },
  ]) {
    assert(!validCoaxField({ ...example(), ...changes }, '2mm'), JSON.stringify(changes))
  }
})

test('rejects incomplete, nonfinite, negative and all-zero field samples', () => {
  for (const changes of [
    (field) => field.magnitude_vm.pop(),
    (field) => field.magnitude_vm[0].pop(),
    (field) => { delete field.magnitude_vm[0][1] },
    (field) => { field.magnitude_vm[0][1] = NaN },
    (field) => { field.magnitude_vm[0][1] = -1 },
    (field) => { field.magnitude_vm = field.magnitude_vm.map((frame) => frame.map(() => 0)) },
  ]) {
    const field = example()
    changes(field)
    assert(!validCoaxField(field, '2mm'))
  }
})

test('compares matched samples on a common scale without resampling', () => {
  const reference = example()
  const native = example()
  native.magnitude_vm[1][0] = 50
  const comparison = compareCoaxFields(native, reference)
  assert.equal(comparison.sampleCount, 18)
  assert.equal(comparison.largest, 5)
  assert.equal(comparison.maximum, 50)
  assert.equal(comparison.nrmse, 5 / Math.hypot(...reference.magnitude_vm.flat()))
  assert.equal(compareCoaxFields({ ...native, z_m: [0.68, 0.91] }, reference), null)
  assert.equal(compareCoaxFields(example(), reference).nrmse, 0)
})
