import { useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { Box, FileDown, FolderOpen, RotateCcw, Undo2 } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language'
import CavityLStudy from './CavityLStudy'
import { lReferenceSketch, matchesLReference } from './closedLReference'
import { BOX_MIN_MM, BOX_MAX_MM, BOX_STEP_MM } from './cavityWorkbenchModel'
import type { BoxDimensions } from './cavityWorkbenchModel'
import {
  SKETCH_FILE_MAX_BYTES, SKETCH_MAX_MM, SKETCH_STEP_MM,
  canAppendPoint, decodeSketch, encodeSketch, matchingBox, sketchArea, validSketchHeight,
} from './cavitySketchModel'
import type { SketchModel, SketchPoint } from './cavitySketchModel'
import './CavityFreeSketch.css'

type Footprint = { points: SketchPoint[], closed: boolean }
type UndoEntry = Footprint & { height?: string }
const EMPTY: Footprint = { points: [], closed: false }
const ORIGIN_X = 48
const ORIGIN_Z = 266
const SCALE = 1.12
const GRID_MM = SKETCH_STEP_MM
const SIZE_MM = SKETCH_MAX_MM
const SIZE_PX = SIZE_MM * SCALE
const GRID_PX = SCALE * GRID_MM

const tr = {
  'Free sketch': 'Serbest çizim',
  'Closed volume': 'Kapalı hacim',
  'Place the corners of the footprint, close the outline and set the height.':
    'Tabanın köşelerini işaretle, çizgiyi kapat ve yüksekliği ayarla.',
  'Height Y (mm)': 'Yükseklik Y (mm)',
  'Use 64–192 mm in 16 mm steps.': '64–192 mm aralığında, 16 mm adımlarla değer girin.',
  'Close footprint': 'Tabanı kapat',
  'Undo point': 'Geri al',
  'Clear drawing': 'Çizimi temizle',
  'Save drawing': 'Çizimi kaydet',
  'Open drawing': 'Çizimi aç',
  'Open as box model': 'Kutu modeli olarak aç',
  'This outline matches the supported rectangular cavity.': 'Bu taban, çözülebilen dikdörtgen rezonatör modeliyle eşleşiyor.',
  'This outline matches the L-shaped reference cavity.': 'Bu çizim L biçimli referans rezonatörle eşleşiyor.',
  'Load L-shaped example': 'L biçimli örneği yükle',
  'L-shaped example loaded': 'L biçimli örnek yüklendi',
  'This outline is available for drawing, volume preview and local save.':
    'Bu tabanı çizebilir, hacmini önizleyebilir ve yerelde kaydedebilirsin.',
  'Footprint closed': 'Taban kapatıldı',
  'Drawing opened': 'Çizim açıldı',
  'The drawing could not be opened.': 'Çizim dosyası açılamadı.',
  'That point repeats a corner or crosses the outline.': 'Bu nokta bir köşeyi tekrarlıyor veya taban çizgisini kesiyor.',
  'Add at least three corners and close the outline without crossing an edge.':
    'En az üç köşe ekle ve kenarları kesiştirmeden tabanı kapat.',
  'Undo a point or clear the sketch to continue editing.': 'Çizimi düzenlemek için geri al veya temizle.',
  'Custom footprint': 'Serbest taban',
  'Draw a custom footprint': 'Serbest tabanı çiz',
  'Click to add corners. Use arrow keys to move the cursor and Enter to add a point.':
    'Köşe eklemek için tıkla. Çizim imlecini ok tuşlarıyla taşı, Enter ile nokta ekle.',
  '3D volume preview': '3B hacim önizlemesi',
  'Rotatable preview of the closed volume': 'Kapalı hacmin döndürülebilir önizlemesi',
  'Close the footprint to preview the volume.': 'Hacmi önizlemek için tabanı kapat.',
  'Drag or use the left and right arrow keys to rotate.': 'Döndürmek için sürükle veya sol ve sağ ok tuşlarını kullan.',
  'Reset view': 'Görünümü sıfırla',
  'Footprint area': 'Taban alanı',
  Volume: 'Hacim',
}

function onGrid(value: number) {
  return Math.max(0, Math.min(SIZE_MM, Math.round(value / GRID_MM) * GRID_MM))
}

function atPixel([x, z]: SketchPoint): [number, number] {
  return [ORIGIN_X + x * SCALE, ORIGIN_Z - z * SCALE]
}

function drawingPath(points: SketchPoint[]) {
  return points.map((point) => atPixel(point).join(',')).join(' ')
}

export default function CavityFreeSketch({ shapes, openBox }: {
  shapes: ReactNode, openBox: (dimensions: BoxDimensions) => void,
}) {
  const t = useTranslator(tr)
  const { locale } = useLanguage()
  const id = useId()
  const [footprint, setFootprint] = useState<Footprint>(EMPTY)
  const [undo, setUndo] = useState<UndoEntry[]>([])
  const [cursor, setCursor] = useState<SketchPoint>([48, 48])
  const [height, setHeight] = useState('112')
  const [status, setStatus] = useState<string | null>(null)
  const [issue, setIssue] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const activeFile = useRef(false)
  const area = useMemo(() => footprint.closed ? sketchArea(footprint.points) : null, [footprint])
  const heightMm = Number(height)
  const heightValid = validSketchHeight(heightMm)
  const model: SketchModel | null = area !== null && heightValid ? { points: footprint.points, height: heightMm } : null
  const exactBox = model ? matchingBox(model) : null
  const exactL = model !== null && matchesLReference(model)
  const print = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })

  function commit(next: Footprint, previousHeight?: string) {
    setUndo((history) => [...history, { ...footprint, height: previousHeight }].slice(-96))
    setFootprint(next)
    setStatus(null)
    setIssue(null)
  }

  function close() {
    if (activeFile.current || footprint.closed) return
    if (sketchArea(footprint.points) === null) {
      setIssue('Add at least three corners and close the outline without crossing an edge.')
      return
    }
    commit({ ...footprint, closed: true })
    setStatus('Footprint closed')
  }

  function add(point: SketchPoint) {
    if (activeFile.current) return
    if (footprint.closed) {
      setIssue('Undo a point or clear the sketch to continue editing.')
      return
    }
    const first = footprint.points[0]
    if (footprint.points.length >= 3 && first[0] === point[0] && first[1] === point[1]) {
      close()
      return
    }
    if (!canAppendPoint(footprint.points, point)) {
      setIssue('That point repeats a corner or crosses the outline.')
      return
    }
    commit({ points: [...footprint.points, point], closed: false })
  }

  function pointAt(event: PointerEvent<SVGSVGElement>): SketchPoint | null {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return null
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const x = (local.x - ORIGIN_X) / SCALE
    const z = (ORIGIN_Z - local.y) / SCALE
    return x < -4 || x > SIZE_MM + 4 || z < -4 || z > SIZE_MM + 4 ? null : [onGrid(x), onGrid(z)]
  }

  function draw(event: PointerEvent<SVGSVGElement>) {
    const point = pointAt(event)
    if (event.button !== 0 || !point) return
    event.currentTarget.focus()
    setCursor(point)
    add(point)
  }

  function keys(event: KeyboardEvent<SVGSVGElement>) {
    if (reading) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      add(cursor)
      return
    }
    const movement: Record<string, SketchPoint> = {
      ArrowLeft: [-GRID_MM, 0], ArrowRight: [GRID_MM, 0], ArrowDown: [0, -GRID_MM], ArrowUp: [0, GRID_MM],
    }
    if (!Object.hasOwn(movement, event.key)) return
    event.preventDefault()
    const [x, z] = movement[event.key]
    setCursor(([a, b]) => [onGrid(a + x), onGrid(b + z)])
  }

  function undoPoint() {
    if (!undo.length) return
    const previous = undo[undo.length - 1]
    setFootprint({ points: previous.points, closed: previous.closed })
    if (previous.height !== undefined) setHeight(previous.height)
    setUndo(undo.slice(0, -1))
    setIssue(null)
    setStatus(null)
  }

  function save() {
    if (!model) return
    const blob = new Blob([encodeSketch(model)], { type: 'application/json' })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = 'antennalab-footprint.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  function loadExample() {
    const example = lReferenceSketch()
    commit({ points: example.points, closed: true }, height)
    setHeight(String(example.height))
    setStatus('L-shaped example loaded')
  }

  async function open(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || activeFile.current) return
    if (file.size > SKETCH_FILE_MAX_BYTES) {
      setIssue('The drawing could not be opened.')
      return
    }
    activeFile.current = true
    setReading(true)
    try {
      const restored = decodeSketch(await file.text())
      setFootprint({ points: restored.points, closed: true })
      setHeight(String(restored.height))
      setUndo([])
      setIssue(null)
      setStatus('Drawing opened')
    } catch {
      setIssue('The drawing could not be opened.')
    } finally {
      activeFile.current = false
      setReading(false)
    }
  }

  const [cx, cz] = atPixel(cursor)
  return (
    <div className="simulation-layout coax-layout cavity-workbench">
      <section className="al-panel simulation-model" aria-labelledby={id + '-model'}>
        <h2 id={id + '-model'}>{t('Free sketch')}</h2>
        {shapes}
        <p className="ds-body">{t('Place the corners of the footprint, close the outline and set the height.')}</p>
        <div className="al-actions cavity-l-example-action">
          <button type="button" className="al-btn ghost sm" disabled={reading} onClick={loadExample}>
            {t('Load L-shaped example')}
          </button>
        </div>
        <div className="cavity-workbench-form">
          <label className="al-field">
            <span>{t('Height Y (mm)')}</span>
            <span className="al-input">
              <input type="number" inputMode="numeric" min={BOX_MIN_MM} max={BOX_MAX_MM} step={BOX_STEP_MM}
                value={height} disabled={reading} aria-describedby={id + '-height-help'}
                onChange={(event) => setHeight(event.currentTarget.value)} />
            </span>
          </label>
          <p className="coax-convergence-scope" id={id + '-height-help'}>{t('Use 64–192 mm in 16 mm steps.')}</p>
          <div className="al-actions simulation-actions">
            <button type="button" className="al-btn primary" disabled={reading || footprint.closed || footprint.points.length < 3}
              onClick={close}>{t('Close footprint')}</button>
            <button type="button" className="al-btn ghost sm" disabled={reading || undo.length === 0} onClick={undoPoint}>
              <Undo2 size={15} aria-hidden="true" /> {t('Undo point')}
            </button>
            <button type="button" className="al-btn ghost sm" disabled={reading || footprint.points.length === 0}
              onClick={() => commit(EMPTY)}>{t('Clear drawing')}</button>
          </div>
        </div>
        <div className="coax-project-actions">
          <input type="file" hidden ref={picker} accept=".json,application/json" onChange={open} />
          <button type="button" className="al-btn ghost sm" disabled={reading} onClick={() => picker.current?.click()}>
            <FolderOpen size={15} aria-hidden="true" /> {t('Open drawing')}
          </button>
          <button type="button" className="al-btn ghost sm" disabled={reading || !model} onClick={save}>
            <FileDown size={15} aria-hidden="true" /> {t('Save drawing')}
          </button>
        </div>
        {status && <p className="coax-status" role="status">{t(status)}</p>}
        {issue && <p className="al-error" role="alert">{t(issue)}</p>}
        <p className="cavity-free-note">{t(exactBox ? 'This outline matches the supported rectangular cavity.'
          : exactL ? 'This outline matches the L-shaped reference cavity.'
            : 'This outline is available for drawing, volume preview and local save.')}</p>
        {exactBox && <button type="button" className="al-btn ghost sm" disabled={reading}
          onClick={() => openBox(exactBox)}>{t('Open as box model')}</button>}
      </section>
      <div className="cavity-study-stack">
        <section className="al-viz-card simulation-result" aria-labelledby={id + '-geometry'}>
          <h2 id={id + '-geometry'} className="al-panel-head"><Box size={17} aria-hidden="true" /> {t('Custom footprint')}</h2>
          <div className="cavity-workbench-views">
            <figure>
              <figcaption>{t('Draw a custom footprint')}</figcaption>
              <svg viewBox="0 0 344 312" className="cavity-blueprint cavity-free-plan"
                role="group" tabIndex={0} aria-label={t('Draw a custom footprint')} aria-describedby={id + '-help'}
                aria-disabled={reading} onPointerDown={draw} onKeyDown={keys}
                onPointerMove={(event) => {
                  const point = pointAt(event)
                  if (point && !footprint.closed) setCursor(point)
                }}>
                <defs><pattern id={id + '-grid'} width={GRID_PX} height={GRID_PX}
                  x={ORIGIN_X} y={ORIGIN_Z} patternUnits="userSpaceOnUse">
                  <path className="cavity-blueprint-grid" d={'M ' + GRID_PX + ' 0 H 0 V ' + GRID_PX} />
                </pattern></defs>
                <rect x={ORIGIN_X} y={ORIGIN_Z - SIZE_PX} width={SIZE_PX} height={SIZE_PX}
                  className="cavity-blueprint-bounds" fill={'url(#' + id + '-grid)'} />
                {footprint.closed
                  ? <polygon points={drawingPath(footprint.points)} className="cavity-blueprint-footprint" />
                  : <polyline points={drawingPath(footprint.points)} className="cavity-free-outline" />}
                {footprint.points.map((point, i) => {
                  const [x, z] = atPixel(point)
                  return <circle key={i} cx={x} cy={z} r={i === 0 && !footprint.closed ? 5.5 : 3.6}
                    className="cavity-blueprint-handle" />
                })}
                {!footprint.closed && <circle cx={cx} cy={cz} r="6.5" className="cavity-free-cursor" />}
                <text x={ORIGIN_X + SIZE_PX / 2} y="293" textAnchor="middle">X (mm)</text>
                <text x="21" y="161" textAnchor="middle" transform="rotate(-90 21 161)">Z (mm)</text>
              </svg>
              <p id={id + '-help'}>{t('Click to add corners. Use arrow keys to move the cursor and Enter to add a point.')}</p>
            </figure>
            <figure>
              <figcaption>{t('3D volume preview')}</figcaption>
              {model ? <SketchPreview model={model} /> : <p className="cavity-free-empty">{t('Close the footprint to preview the volume.')}</p>}
            </figure>
          </div>
          {model && area !== null && <dl className="simulation-metrics">
            <div><dt>{t('Footprint area')}</dt><dd>{print.format(area)} mm²</dd></div>
            <div><dt>{t('Volume')}</dt><dd>{print.format(area * heightMm / 1000)} cm³</dd></div>
          </dl>}
        </section>
        {exactL && <CavityLStudy />}
      </div>
    </div>
  )
}

function SketchPreview({ model }: { model: SketchModel }) {
  const t = useTranslator(tr)
  const id = useId()
  const [view, setView] = useState(-0.55)
  const pointer = useRef<{ id: number, x: number } | null>(null)
  const extent = (axis: 0 | 1) => model.points.map((point) => point[axis])
  const xs = extent(0)
  const zs = extent(1)
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2
  const midZ = (Math.min(...zs) + Math.max(...zs)) / 2
  const cos = Math.cos(view)
  const sin = Math.sin(view)
  const project = ([x, z]: SketchPoint, top: boolean) => {
    const u = x - midX
    const v = z - midZ
    return [172 + (cos * u + sin * v) * 0.94,
      151 + (-sin * u + cos * v) * 0.41 + (top ? -1 : 1) * model.height * 0.37]
  }
  const vertices = (points: SketchPoint[], top: boolean) => points.map((point) => project(point, top).join(',')).join(' ')

  function stop(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current?.id === event.pointerId) pointer.current = null
  }

  return (
    <>
      <svg viewBox="0 0 344 312" className="cavity-free-volume" role="img" tabIndex={0}
        aria-label={t('Rotatable preview of the closed volume')} aria-describedby={id + '-rotate'}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointer.current) return
          pointer.current = { id: event.pointerId, x: event.clientX }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const current = pointer.current
          if (!current || event.pointerId !== current.id) return
          const delta = (event.clientX - current.x) * 0.012
          current.x = event.clientX
          setView((previous) => (previous + delta) % (2 * Math.PI))
        }}
        onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          setView((previous) => previous + (event.key === 'ArrowLeft' ? -0.15 : 0.15))
        }}>
        <polygon points={vertices(model.points, false)} className="cavity-free-floor" />
        {model.points.map((point, index) => {
          const [x1, y1] = project(point, false)
          const [x2, y2] = project(point, true)
          return <line key={index} x1={x1} x2={x2} y1={y1} y2={y2} className="cavity-free-edge" />
        })}
        <polygon points={vertices(model.points, true)} className="cavity-free-top" />
        <text x="172" y="293" textAnchor="middle">Y · {model.height} mm</text>
      </svg>
      <div className="cavity-free-rotate">
        <p id={id + '-rotate'}>{t('Drag or use the left and right arrow keys to rotate.')}</p>
        <button className="al-btn ghost sm" type="button" onClick={() => setView(-0.55)}>
          <RotateCcw size={14} aria-hidden="true" /> {t('Reset view')}
        </button>
      </div>
    </>
  )
}
