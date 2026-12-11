import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Box, FileDown, FolderOpen, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useTranslator } from '../../shared/language'
import CavityBlueprint from './CavityBlueprint'
import CavityRoundBlueprint from './CavityRoundBlueprint'
import CavityFreeSketch from './CavityFreeSketch'
import { CavityStudyResults } from './CavityWorkspace'
import type { CavityMesh, CavityStudy } from './CavityWorkspace'
import {
  BOX_MODEL, CYLINDER_MODEL, ANNULAR_MODEL, BOX_FILE_MAX_BYTES, BOX_MIN_MM, BOX_MAX_MM, BOX_STEP_MM,
  ROUND_OUTER_MIN_MM, ROUND_OUTER_MAX_MM, ROUND_INNER_MIN_MM, ROUND_INNER_MAX_MM, ROUND_STEP_MM,
  decodeCavityDesign, encodeCavityDesign, parseCavityDesign,
} from './cavityWorkbenchModel'
import type { BoxDimensions, CavityDesign, CavityShape } from './cavityWorkbenchModel'
import './CavityWorkbench.css'

const DEFAULTS: Record<CavityShape, string[]> = {
  box: ['128', '80', '160'],
  cylinder: ['72', '112', '0'],
  annular: ['88', '112', '32'],
}
const SHAPES = [['box', 'Box'], ['cylinder', 'Cylinder'], ['annular', 'Annular cylinder'], ['free', 'Free sketch']] as const
const HEIGHT = { label: 'Height Y (mm)', min: BOX_MIN_MM, max: BOX_MAX_MM, step: BOX_STEP_MM }
const BOX_FIELDS = [{ ...HEIGHT, label: 'Width X (mm)' }, HEIGHT, { ...HEIGHT, label: 'Depth Z (mm)' }]
const ROUND_FIELDS = [
  { label: 'Outer radius (mm)', min: ROUND_OUTER_MIN_MM, max: ROUND_OUTER_MAX_MM, step: ROUND_STEP_MM },
  HEIGHT,
  { label: 'Inner radius (mm)', min: ROUND_INNER_MIN_MM, max: ROUND_INNER_MAX_MM, step: ROUND_STEP_MM },
]
const DEFAULT_PREVIEWS = {
  box: { shape: 'box', dimensions: [128, 80, 160] },
  cylinder: { shape: 'cylinder', outer: 72, height: 112, inner: 0 },
  annular: { shape: 'annular', outer: 88, height: 112, inner: 32 },
} satisfies Record<CavityShape, CavityDesign>

const workbenchTr = {
  '3D Workbench': '3B Tasarım',
  Shape: 'Şekil',
  Box: 'Kutu',
  Cylinder: 'Silindir',
  'Annular cylinder': 'Halka kesitli silindir',
  'Free sketch': 'Serbest çizim',
  'Rectangular lab cavity': 'Dikdörtgen laboratuvar rezonatörü',
  'Round lab cavity': 'Silindirik laboratuvar rezonatörü',
  'Draw the radius and set the height to solve the first radial TM mode of a sealed vacuum cavity.':
    'Kapalı vakum rezonatörünün ilk radyal TM modunu çözmek için yarıçapı çiz ve yüksekliği ayarla.',
  'Outer radius (mm)': 'Dış yarıçap (mm)',
  'Inner radius (mm)': 'İç yarıçap (mm)',
  'Use 48–96 mm for the outer radius in 8 mm steps and 64–192 mm for height in 16 mm steps.':
    'Dış yarıçap için 48–96 mm aralığında 8 mm adım, yükseklik için 64–192 mm aralığında 16 mm adım kullanın.',
  'Use an inner radius of 16–64 mm in 8 mm steps. Leave at least 32 mm between the rims.':
    'İç yarıçap için 16–64 mm aralığında 8 mm adım kullanın. İki çember arasında en az 32 mm bırakın.',
  'The radii set the selected TM resonance. Height sets the volume.':
    'Seçili TM rezonansını yarıçaplar belirler. Yükseklik hacmi belirler.',
  'Draw the footprint, set the height, and solve the TE₁₀₁ mode of a sealed vacuum cavity with perfectly conducting walls.':
    'Tabanı çiz, yüksekliği ayarla ve mükemmel iletken duvarlı kapalı vakum rezonatörünün TE₁₀₁ modunu çöz.',
  'Width X (mm)': 'Genişlik X (mm)',
  'Height Y (mm)': 'Yükseklik Y (mm)',
  'Depth Z (mm)': 'Derinlik Z (mm)',
  'Use 64–192 mm in 16 mm steps.': '64–192 mm aralığında, 16 mm adımlarla değer girin.',
  'X and Z set the TE₁₀₁ resonant frequency. Y sets the cavity height.': 'TE₁₀₁ rezonansını X ve Z belirler. Y, kutunun yüksekliğini belirler.',
  'Solve model': 'Modeli çöz',
  'Solving both 3D grids…': 'İki 3B ağ çözülüyor…',
  'Both 3D grids solved': 'İki 3B ağ da çözüldü',
  'The model could not be solved.': 'Model çözülemedi.',
  'Save model': 'Modeli kaydet',
  'Open model': 'Modeli aç',
  'Reading model…': 'Model okunuyor…',
  'Model opened. Solve to calculate its field.': 'Model açıldı. Alanı hesaplamak için modeli çözün.',
  'The model file could not be opened.': 'Model dosyası açılamadı.',
  'Cavity grid': 'Rezonatör ağı',
  'Model geometry': 'Model geometrisi',
}

export default function CavityWorkbench() {
  const t = useTranslator(workbenchTr)
  const id = useId()
  const [shape, setShape] = useState<CavityShape>('box')
  const [freeMode, setFreeMode] = useState(false)
  const [drafts, setDrafts] = useState(DEFAULTS)
  const [previews, setPreviews] = useState<Record<CavityShape, CavityDesign>>(DEFAULT_PREVIEWS)
  const [study, setStudy] = useState<CavityStudy | null>(null)
  const [mesh, setMesh] = useState<CavityMesh>('4mm')
  const [busy, setBusy] = useState<'solve' | 'open' | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [issue, setIssue] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  const reading = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const draft = drafts[shape]
  const design = parseCavityDesign(shape, draft.map((raw) => raw.trim() ? Number(raw) : NaN))
  const preview = design ?? previews[shape]
  const fields = shape === 'box' ? BOX_FIELDS : shape === 'cylinder' ? ROUND_FIELDS.slice(0, 2) : ROUND_FIELDS

  useEffect(() => () => request.current?.abort(), [])

  function clearResult() {
    setStudy(null)
    setStatus(null)
    setIssue(null)
  }

  function applyDraft(next: string[], kind = shape) {
    setDrafts((prior) => ({ ...prior, [kind]: next }))
    const valid = parseCavityDesign(kind, next.map(Number))
    if (valid) setPreviews((prior) => ({ ...prior, [kind]: valid }))
    clearResult()
  }

  function drawFootprint(x: number, z: number) {
    if (request.current || reading.current) return
    if (draft[0] === String(x) && draft[2] === String(z)) return
    applyDraft([String(x), draft[1], String(z)])
  }

  function drawRadius(key: 'outer' | 'inner', value: number) {
    if (request.current || reading.current) return
    const index = key === 'outer' ? 0 : 2
    if (draft[index] === String(value)) return
    applyDraft(draft.map((entry, i) => i === index ? String(value) : entry))
  }

  async function solve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!design || request.current || reading.current) return
    const isBox = design.shape === 'box'
    const modelId = isBox ? BOX_MODEL : design.shape === 'cylinder' ? CYLINDER_MODEL : ANNULAR_MODEL
    const dimensions = isBox ? design.dimensions : [design.outer * 2, design.height, design.outer * 2]
    const body = isBox
      ? { x_mm: dimensions[0], y_mm: dimensions[1], z_mm: dimensions[2] }
      : { outer_radius_mm: design.outer, inner_radius_mm: design.inner, height_mm: design.height }
    const controller = new AbortController()
    request.current = controller
    setBusy('solve')
    setStatus('Solving both 3D grids…')
    setIssue(null)
    try {
      const response = await fetch(API + '/api/simulations/' + (isBox ? 'cavity-workbench' : 'round-cavity-workbench'), {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error('Could not solve model.')
      const next: CavityStudy = await response.json()
      if (next.model_id !== modelId || next.dimensions_mm?.length !== 3
        || !next.dimensions_mm.every((value, index) => value === dimensions[index])
        || (!isBox && (next.outer_radius_mm !== design.outer || next.inner_radius_mm !== design.inner))
        || !next.meshes?.['8mm']?.volume || !next.meshes?.['4mm']?.volume) {
        throw new Error('Unexpected model result.')
      }
      if (!controller.signal.aborted) {
        setStudy(next)
        setStatus('Both 3D grids solved')
      }
    } catch {
      if (!controller.signal.aborted) {
        setStatus(null)
        setIssue('The model could not be solved.')
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  function save() {
    if (!design) return
    const blob = new Blob([encodeCavityDesign(design)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'antennalab-cavity-model.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function open(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || request.current || reading.current) return
    setIssue(null)
    setStatus(null)
    if (file.size > BOX_FILE_MAX_BYTES) {
      setIssue('The model file could not be opened.')
      return
    }
    reading.current = true
    setBusy('open')
    setStatus('Reading model…')
    try {
      const model = decodeCavityDesign(await file.text())
      setShape(model.shape)
      const values = model.shape === 'box' ? model.dimensions : [model.outer, model.height, model.inner]
      applyDraft(values.map(String), model.shape)
      setStatus('Model opened. Solve to calculate its field.')
    } catch {
      setStatus(null)
      setIssue('The model file could not be opened.')
    } finally {
      reading.current = false
      setBusy(null)
    }
  }

  const disabled = busy !== null
  const currentShape = freeMode ? 'free' : shape
  const shapeControls = (
    <div className="al-chips cavity-shape-picker" role="group" aria-label={t('Shape')}>
      {SHAPES.map(([key, label]) => <button type="button" key={key} aria-pressed={key === currentShape}
        className={'al-chip' + (key === currentShape ? ' on' : '')} disabled={disabled}
        onClick={() => {
          setFreeMode(key === 'free')
          if (key !== 'free' && key !== shape) { setShape(key); clearResult() }
        }}>{t(label)}</button>)}
    </div>
  )

  function openBox(dimensions: BoxDimensions) {
    applyDraft(dimensions.map(String), 'box')
    setShape('box')
    setFreeMode(false)
  }

  return (
    <>
      <div hidden={!freeMode}>
        <CavityFreeSketch shapes={shapeControls} openBox={openBox} />
      </div>
      <div hidden={freeMode}>
        <div className="simulation-layout coax-layout cavity-workbench">
          <section className="al-panel simulation-model" aria-labelledby={id + '-heading'}>
            <h2 id={id + '-heading'}>{t(shape === 'box' ? 'Rectangular lab cavity' : 'Round lab cavity')}</h2>
            {shapeControls}
            <p className="ds-body">{t(shape === 'box'
              ? 'Draw the footprint, set the height, and solve the TE₁₀₁ mode of a sealed vacuum cavity with perfectly conducting walls.'
              : 'Draw the radius and set the height to solve the first radial TM mode of a sealed vacuum cavity.')}</p>
            <form className="cavity-workbench-form" onSubmit={solve}>
              {fields.map(({ label, min, max, step }, i) => (
                <label className="al-field" key={label}>
                  <span>{t(label)}</span>
                  <span className="al-input">
                    <input type="number" inputMode="numeric" min={min} max={max} step={step}
                      required disabled={disabled} value={draft[i]} aria-describedby={id + '-limits'}
                      onChange={(event) => applyDraft(draft.map((value, index) => index === i ? event.currentTarget.value : value))} />
                  </span>
                </label>
              ))}
              <p className="coax-convergence-scope" id={id + '-limits'}>
                {t(shape === 'box' ? 'Use 64–192 mm in 16 mm steps.'
                  : 'Use 48–96 mm for the outer radius in 8 mm steps and 64–192 mm for height in 16 mm steps.')}
                {shape === 'annular' && <> {t('Use an inner radius of 16–64 mm in 8 mm steps. Leave at least 32 mm between the rims.')}</>}
              </p>
              <div className="al-actions simulation-actions">
                <button type="submit" className="al-btn primary" disabled={disabled || !design}>
                  <Play size={16} aria-hidden="true" /> {t('Solve model')}
                </button>
              </div>
            </form>
            <p className="cavity-workbench-mode-note">{t(shape === 'box' ? 'X and Z set the TE₁₀₁ resonant frequency. Y sets the cavity height.'
              : 'The radii set the selected TM resonance. Height sets the volume.')}</p>
            <div className="coax-project-actions">
              <input type="file" hidden ref={picker} accept=".json,application/json" onChange={open} />
              <button type="button" className="al-btn ghost sm" disabled={disabled} onClick={() => picker.current?.click()}>
                <FolderOpen size={15} aria-hidden="true" /> {t('Open model')}
              </button>
              <button type="button" className="al-btn ghost sm" disabled={disabled || !design} onClick={save}>
                <FileDown size={15} aria-hidden="true" /> {t('Save model')}
              </button>
            </div>
            {status && <p className="coax-status" role="status">{t(status)}</p>}
            {issue && <p className="al-error" role="alert">{t(issue)}</p>}
            {study && <div className="al-chips" role="group" aria-label={t('Cavity grid')}>
              {(['8mm', '4mm'] as const).map((item) => <button key={item} type="button" aria-pressed={item === mesh}
                className={'al-chip' + (item === mesh ? ' on' : '')} onClick={() => setMesh(item)}>
                {item === '8mm' ? '8 mm' : '4 mm'}
              </button>)}
            </div>}
          </section>
          <div className="cavity-study-stack">
            <section className="al-viz-card simulation-result" aria-labelledby={id + '-geometry'}>
              <h2 id={id + '-geometry'} className="al-panel-head">
                <Box size={17} aria-hidden="true" /> {t('Model geometry')}
              </h2>
              {preview.shape === 'box'
                ? <CavityBlueprint dimensions={preview.dimensions} onFootprint={drawFootprint} disabled={disabled} />
                : <CavityRoundBlueprint key={shape} design={preview} onRadius={drawRadius} disabled={disabled} />}
            </section>
            {study && <CavityStudyResults study={study} mesh={mesh} />}
          </div>
        </div>
      </div>
    </>
  )
}
