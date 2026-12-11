import assert from 'node:assert/strict'
import test from 'node:test'
import { BOX_MODEL, decodeBoxModel, encodeBoxModel, snapBoxDimension } from './cavityWorkbenchModel.ts'

test('restores a saved closed cavity on the drawing grid', () => {
  assert.deepEqual(decodeBoxModel(encodeBoxModel([144, 112, 176])), [144, 112, 176])
  assert.equal(snapBoxDimension(142), 144)
  assert.equal(snapBoxDimension(59), 64)
  assert.equal(snapBoxDimension(214), 192)
})

test('rejects malformed, out-of-grid and unsupported model files', () => {
  for (const value of [
    { model_id: BOX_MODEL, version: 1, dimensions_mm: [144, 79, 176] },
    { model_id: BOX_MODEL, version: 1, dimensions_mm: [144, '80', 176] },
    { model_id: BOX_MODEL, version: 1, dimensions_mm: [144, 80, 208] },
    { model_id: BOX_MODEL, version: 2, dimensions_mm: [144, 80, 176] },
    { model_id: BOX_MODEL, version: 1, dimensions_mm: [144, 80, 176], material: 'metal' },
  ]) {
    assert.throws(() => decodeBoxModel(JSON.stringify(value)), /Invalid cavity model/u)
  }
  assert.throws(() => decodeBoxModel(' '.repeat(4097)), /too large/u)
})

test('round designs preserve radii and still open legacy box files', async () => {
  const { decodeCavityDesign, encodeCavityDesign, parseCavityDesign, snapRadius } = await import('./cavityWorkbenchModel.ts')
  assert.deepEqual(decodeCavityDesign(encodeBoxModel([144, 112, 176])), { shape: 'box', dimensions: [144, 112, 176] })
  for (const model of [{ shape: 'cylinder', outer: 80, height: 112, inner: 0 },
    { shape: 'annular', outer: 96, height: 112, inner: 48 }]) {
    assert.deepEqual(decodeCavityDesign(encodeCavityDesign(model)), model)
  }
  assert.equal(parseCavityDesign('annular', [64, 112, 40]), null)
  assert.equal(parseCavityDesign('cylinder', [80, 112, 16]), null)
  assert.equal(snapRadius(50, 16, 48), 48)
})
