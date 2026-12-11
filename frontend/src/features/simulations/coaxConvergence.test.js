import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COAX_CONVERGENCE_LIMIT, buildCoaxConvergence, encodeCoaxConvergenceCsv,
} from './coaxConvergence.ts'

function makeResult(mesh) {
  return {
    model_id: 'coax-through-v1',
    solver_version: 'antennalab-fdtd/0.3.0',
    mesh,
    reference_delay_ps: 800.553828475565,
    frequency_hz: Array.from({ length: 91 }, (_, index) => 300e6 + 10e6 * index),
    s11: Array.from({ length: 91 }, () => [0, 0]),
    s21: Array.from({ length: 91 }, () => [1, 0]),
    s12: Array.from({ length: 91 }, () => [1, 0]),
    s22: Array.from({ length: 91 }, () => [0, 0]),
  }
}

test('reports the largest complex change and its frequency for every S-parameter', () => {
  const coarse = makeResult('4mm')
  const fine = makeResult('2mm')
  fine.s11[5] = [0.001, 0]
  fine.s12[81] = [Math.cos(0.003), Math.sin(0.003)]

  const report = buildCoaxConvergence(coarse, fine)
  const expected = Math.hypot(Math.cos(0.003) - 1, Math.sin(0.003))
  assert.equal(report.sampleCount, 91)
  assert.equal(report.pass, false)
  assert.deepEqual(report.worst, { parameter: 's12', frequencyHz: 1110e6, value: expected })
  assert.deepEqual(report.byParameter.s11, { frequencyHz: 350e6, value: 0.001 })
  assert.deepEqual(report.byParameter.s22, { frequencyHz: 300e6, value: 0 })
  assert.equal(report.deltas.s12[81], expected)
})

test('accepts the declared boundary and exports every frequency without display rounding', () => {
  const coarse = makeResult('4mm')
  const fine = makeResult('2mm')
  fine.s22[90] = [COAX_CONVERGENCE_LIMIT, 0]

  const report = buildCoaxConvergence(coarse, fine)
  assert.equal(report.pass, true)
  const rows = encodeCoaxConvergenceCsv(report).trimEnd().split('\r\n')
  assert.equal(rows.length, 92)
  assert.equal(rows[0], 'model_id,solver_version,coarse_mesh_mm,fine_mesh_mm,reference_impedance_ohm,reference_delay_ps,max_delta_s_limit,within_limit,frequency_hz,delta_s11,delta_s21,delta_s12,delta_s22')
  assert.equal(rows.at(-1), 'coax-through-v1,antennalab-fdtd/0.3.0,4,2,50,800.553828475565,0.0025,true,1200000000,0,0,0,0.0025')
})

test('rejects wrong meshes, incompatible metadata and malformed samples', () => {
  const coarse = makeResult('4mm')
  const fine = makeResult('2mm')
  assert.throws(() => buildCoaxConvergence(fine, coarse), /Incompatible/)
  assert.throws(() => buildCoaxConvergence(coarse, { ...fine, solver_version: 'antennalab-fdtd/0.3.1' }), /Incompatible/)
  assert.throws(() => buildCoaxConvergence(coarse, { ...fine, reference_delay_ps: 1000 }), /Incompatible/)
  const spreadsheetFormula = '=1+1'
  assert.throws(() => buildCoaxConvergence({ ...coarse, solver_version: spreadsheetFormula },
    { ...fine, solver_version: spreadsheetFormula }), /Incompatible/)
  delete fine.frequency_hz[2]
  assert.throws(() => buildCoaxConvergence(coarse, fine), /same frequency grid/)
  fine.frequency_hz[2] = 320e6
  fine.s21[1] = [1, ,]
  assert.throws(() => buildCoaxConvergence(coarse, fine), /Invalid coaxial S-parameter sample/)
})
