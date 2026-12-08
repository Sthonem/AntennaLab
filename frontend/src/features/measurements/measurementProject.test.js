import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeMeasurementProject, encodeMeasurementProject, PROJECT_NOTES_LIMIT } from './measurementProject.js'

function fixture() {
  return {
    files: [
      { filename: 'fixture-a.s1p', text: '! Run A\r\n# GHz S DB R 50\r\n1 -15 25\r\n' },
      { filename: 'fixture-b.s1p', text: '! Run B\n# MHz S MA R 50\n1000 0.1 30\n' },
    ],
    parameter: 'S11', mode: 'phaseDeg', fixtureConfirmed: true, notes: 'Same fixture. Second cable sample.',
  }
}

test('round trips original source text, notes and the view for two recorded files', () => {
  const input = fixture()
  const restored = decodeMeasurementProject(encodeMeasurementProject(input))
  assert.deepEqual(restored.files.map(({ filename, text }) => ({ filename, text })), input.files)
  assert.equal(restored.parameter, input.parameter)
  assert.equal(restored.mode, input.mode)
  assert.equal(restored.fixtureConfirmed, true)
  assert.equal(restored.notes, input.notes)
  assert.deepEqual(restored.files.map(({ data }) => data.frequencyHz[0]), [1e9, 1e9])
  assert.deepEqual(restored.files.map(({ data }) => data.traces.S11.phaseDeg[0]), [25, 30])
})

test('opens a single-file project and refuses incompatible view settings', () => {
  const input = fixture()
  input.files.pop()
  input.fixtureConfirmed = false
  assert.equal(decodeMeasurementProject(encodeMeasurementProject(input)).files.length, 1)
  assert.throws(() => decodeMeasurementProject(encodeMeasurementProject({ ...input, parameter: 'S21' })), /view settings/)
  assert.throws(() => decodeMeasurementProject(encodeMeasurementProject({ ...input, fixtureConfirmed: true })), /view settings/)
  assert.throws(() => decodeMeasurementProject(encodeMeasurementProject({ ...input, notes: 'x'.repeat(PROJECT_NOTES_LIMIT + 1) })), /view settings/)
})

test('refuses unknown versions, invalid filenames and corrupted embedded sweeps', () => {
  assert.throws(() => decodeMeasurementProject('['), /invalid JSON/)
  const raw = JSON.parse(encodeMeasurementProject(fixture()))
  assert.throws(() => decodeMeasurementProject(JSON.stringify({ ...raw, version: 2 })), /format or version/)
  const badName = { ...raw.files[0], filename: '../trace.s1p' }
  assert.throws(() => decodeMeasurementProject(JSON.stringify({ ...raw, files: [badName] })), /invalid name/)
  raw.files[1].text = '# MHz S RI R 50\n1 x 0\n'
  assert.throws(() => decodeMeasurementProject(JSON.stringify(raw)), /fixture-b.s1p: Line 2/)
})
