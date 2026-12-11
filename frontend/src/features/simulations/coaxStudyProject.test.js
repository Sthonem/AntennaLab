import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { decodeCoaxStudy, encodeCoaxStudy, COAX_STUDY_MAX_BYTES } from './coaxStudyProject.ts'
import { encodeCoaxProject } from './coaxProject.ts'

function solution(mesh) {
  const frequency_hz = Array.from({ length: 91 }, (_, index) => 300e6 + 10e6 * index)
  const zero = frequency_hz.map(() => [0, 0])
  const through = frequency_hz.map(() => [1, 0])
  return {
    mesh, model_id: 'coax-through-v1', solver_version: 'antennalab-fdtd/0.3.0',
    frequency_hz, reference_delay_ps: 0.24 / 299_792_458 * 1e12,
    s11: zero, s21: through, s12: through, s22: zero,
  }
}

const raw = readFileSync(new URL('./references/openems-coax-2mm.s2p', import.meta.url), 'utf8')

test('restores a previous project and round-trips the raw reference, run and meshes', () => {
  assert.deepEqual(decodeCoaxStudy(encodeCoaxProject('4mm')), {
    mesh: '4mm', result: null, convergence: null, reference: null,
  })
  const study = {
    mesh: '2mm', result: solution('2mm'),
    convergence: { coarse: solution('4mm'), fine: solution('2mm') },
    reference: { kind: 'external', solver: 'VNA', filename: 'ölçüm.s2p', text: raw.replaceAll('\n', '\r\n') },
  }
  assert.deepEqual(decodeCoaxStudy(encodeCoaxStudy(study)), study)
  study.reference = { kind: 'local', mesh: '2mm', version: '0.37.0.post1.dev1+g305df56aa', text: raw }
  assert.deepEqual(decodeCoaxStudy(encodeCoaxStudy(study)), study)
  const version2 = JSON.parse(encodeCoaxStudy(study))
  version2.version = 2
  assert.deepEqual(decodeCoaxStudy(JSON.stringify(version2)), study)
  study.reference.field = {
    mesh: '2mm', drive_port: 1, phi_rad: Math.PI / 4,
    times_s: [1e-9, 2e-9], r_m: [.011, .022], z_m: [.68, .92],
    magnitude_vm: [[0, 0, 0, 0], [3, 2, 1.5, 1]],
  }
  assert.deepEqual(decodeCoaxStudy(encodeCoaxStudy(study)), study)
  const invalid = JSON.parse(encodeCoaxStudy(study))
  invalid.reference.field.magnitude_vm[1].pop()
  assert.throws(() => decodeCoaxStudy(JSON.stringify(invalid)), /Unsupported/)

  study.rustField = { ...study.reference.field, magnitude_vm: [[0, 0, 0, 0], [3, 2, 1.4, 1]] }
  const version4 = JSON.parse(encodeCoaxStudy(study))
  assert.equal(version4.version, 4)
  assert.deepEqual(decodeCoaxStudy(JSON.stringify(version4)), study)
  assert.throws(() => decodeCoaxStudy(JSON.stringify({ ...version4, result: null })), /Unsupported/)
  assert.throws(() => decodeCoaxStudy(JSON.stringify({ ...version4, rust_field: null })), /Unsupported/)
  assert.throws(() => decodeCoaxStudy(JSON.stringify({ ...version4, version: 3 })), /Unsupported/)
})

test('rejects changed geometry, mixed meshes and reference impedance before restoring a project', () => {
  const study = { mesh: '2mm', result: solution('2mm'), convergence: null, reference: null }
  const encoded = JSON.parse(encodeCoaxStudy(study))
  for (const change of [
    { ...encoded, fixture: { ...encoded.fixture, reference_planes_m: [0.67, 0.92] } },
    { ...encoded, result: solution('4mm') },
    { ...encoded, convergence: { coarse: solution('2mm'), fine: solution('4mm') } },
    { ...encoded, reference: { kind: 'external', solver: 'openEMS', filename: 'wrong.s2p', text: raw.replace('R 50', 'R 75') } },
    { ...encoded, reference: { kind: 'local', mesh: '4mm', version: '0.37.0', text: raw } },
  ]) {
    assert.throws(() => decodeCoaxStudy(JSON.stringify(change)))
  }
  assert.throws(() => decodeCoaxStudy(' '.repeat(COAX_STUDY_MAX_BYTES + 1)), /too large/)
})
