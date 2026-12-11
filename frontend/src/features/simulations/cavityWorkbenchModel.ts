export const BOX_MODEL = 'closed-lab-box-te101-v1'
export const BOX_MIN_MM = 64
export const BOX_MAX_MM = 192
export const BOX_STEP_MM = 16
export const BOX_FILE_MAX_BYTES = 4096
export const CYLINDER_MODEL = 'closed-lab-cylinder-tm010-v1'
export const ANNULAR_MODEL = 'closed-lab-annular-tm010-v1'
export const ROUND_STEP_MM = 8
export const ROUND_OUTER_MIN_MM = 48
export const ROUND_OUTER_MAX_MM = 96
export const ROUND_INNER_MIN_MM = 16
export const ROUND_INNER_MAX_MM = 64
export const ROUND_GAP_MIN_MM = 32

export type BoxDimensions = [x: number, y: number, z: number]
export type CavityShape = 'box' | 'cylinder' | 'annular'
export type RoundDesign = { shape: 'cylinder' | 'annular', outer: number, height: number, inner: number }
export type CavityDesign = { shape: 'box', dimensions: BoxDimensions } | RoundDesign

export function validBoxDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= BOX_MIN_MM
    && value <= BOX_MAX_MM && value % BOX_STEP_MM === 0
}

export function validBoxDimensions(value: unknown): value is BoxDimensions {
  return Array.isArray(value) && value.length === 3
    && validBoxDimension(value[0]) && validBoxDimension(value[1]) && validBoxDimension(value[2])
}

export function snapBoxDimension(value: number) {
  return Math.min(BOX_MAX_MM, Math.max(BOX_MIN_MM, Math.round(value / BOX_STEP_MM) * BOX_STEP_MM))
}

export function snapRadius(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value / ROUND_STEP_MM) * ROUND_STEP_MM))
}

export function parseCavityDesign(shape: CavityShape, values: number[]): CavityDesign | null {
  if (shape === 'box') return validBoxDimensions(values) ? { shape, dimensions: values } : null
  const [outer, height, inner] = values
  const innerValid = shape === 'cylinder' ? inner === 0
    : Number.isInteger(inner) && inner >= ROUND_INNER_MIN_MM && inner <= ROUND_INNER_MAX_MM
      && inner % ROUND_STEP_MM === 0 && outer - inner >= ROUND_GAP_MIN_MM
  if (values.length !== 3 || !validBoxDimension(height) || !Number.isInteger(outer)
    || outer < ROUND_OUTER_MIN_MM || outer > ROUND_OUTER_MAX_MM || outer % ROUND_STEP_MM !== 0 || !innerValid) return null
  return { shape, outer, height, inner }
}

export function encodeBoxModel(dimensions: BoxDimensions) {
  return JSON.stringify({ model_id: BOX_MODEL, version: 1, dimensions_mm: dimensions }, null, 2) + '\n'
}

function readModel(text: string) {
  if (new TextEncoder().encode(text).byteLength > BOX_FILE_MAX_BYTES) {
    throw new Error('The model file is too large.')
  }
  const model = JSON.parse(text)
  if (!model || typeof model !== 'object' || Array.isArray(model) || model.version !== 1) throw new Error('Invalid cavity model.')
  return model
}

function boxFromModel(model: Record<string, unknown>): BoxDimensions {
  if (Object.keys(model).length !== 3 || model.model_id !== BOX_MODEL || !validBoxDimensions(model.dimensions_mm)) {
    throw new Error('Invalid cavity model.')
  }
  return model.dimensions_mm
}

export function decodeBoxModel(text: string): BoxDimensions {
  return boxFromModel(readModel(text))
}

export function encodeCavityDesign(design: CavityDesign) {
  if (design.shape === 'box') return encodeBoxModel(design.dimensions)
  return JSON.stringify({ model_id: design.shape === 'cylinder' ? CYLINDER_MODEL : ANNULAR_MODEL,
    version: 1, outer_radius_mm: design.outer, inner_radius_mm: design.inner, height_mm: design.height }, null, 2) + '\n'
}

export function decodeCavityDesign(text: string): CavityDesign {
  const model = readModel(text)
  if (model.model_id === BOX_MODEL) return { shape: 'box', dimensions: boxFromModel(model) }
  if (Object.keys(model).length !== 5 || ![CYLINDER_MODEL, ANNULAR_MODEL].includes(model.model_id)) {
    throw new Error('Invalid cavity model.')
  }
  const design = parseCavityDesign(model.model_id === CYLINDER_MODEL ? 'cylinder' : 'annular',
    [model.outer_radius_mm, model.height_mm, model.inner_radius_mm])
  if (!design) throw new Error('Invalid cavity model.')
  return design
}
