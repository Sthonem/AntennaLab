import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { Box, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language'
import type { CoaxField } from './coaxField'
import './CoaxGeometry.css'

type Point = [x: number, y: number, z: number]
type View = { yaw: number, pitch: number }
type Material = 'shield' | 'core' | 'port1' | 'port2'
type Surface = { vertices: Point[], material: Material, angle?: number }
type FieldView = { data: CoaxField, texture: HTMLCanvasElement }

const geometryTr = {
  '3D geometry': '3B geometri',
  'Reset view': 'Görünümü sıfırla',
  'Interactive cutaway of the fixed 50 Ω coaxial line': 'Sabit 50 Ω koaksiyel hattın etkileşimli kesiti',
  'Drag or use the arrow keys to rotate the model.': 'Modeli döndürmek için sürükleyin veya ok tuşlarını kullanın.',
  '240 mm between reference planes': 'Referans düzlemleri arası 240 mm',
  'The full simulation domain is 1.6 m long. This cutaway shows the section between the ports.':
    'Simülasyon bölgesinin toplam uzunluğu 1,6 m. Bu kesit iki port arasını gösterir.',
  'Inner conductor': 'İç iletken',
  'Outer conductor boundary': 'Dış iletken sınırı',
  'Air gap': 'Hava aralığı',
  'Port 1 · 680 mm': 'Port 1 · 680 mm',
  'Port 2 · 920 mm': 'Port 2 · 920 mm',
  'Electric field |E|': 'Elektrik alan |E|',
  '{source} · longitudinal plane φ = {angle}° · Port 1 drive': '{source} · boyuna kesit φ = {angle}° · Port 1 uyarımı',
  'Electric field magnitude in the longitudinal cut plane': 'Boyuna kesitte elektrik alan büyüklüğü',
  'Radius r (mm)': 'Yarıçap r (mm)',
  'Axial position z (mm)': 'Boyuna konum z (mm)',
  'Radial axis enlarged. Color scale is fixed across time.': 'Radyal eksen büyütülmüştür. Renk ölçeği zaman boyunca sabittir.',
  Time: 'Zaman',
  'Previous frame': 'Önceki kare',
  'Next frame': 'Sonraki kare',
  'Play animation': 'Animasyonu oynat',
  'Pause animation': 'Animasyonu duraklat',
}

// The verified coax fixture uses z = 680–920 mm as the comparison section.
// Center that section on the view origin. Radii remain at physical scale.
const HALF_LENGTH = 120
const CENTER_PLANE_M = 0.8
const INNER_RADIUS = 10
const OUTER_RADIUS = 23.0230371653842
const TURN = 2 * Math.PI
const SEGMENTS = 32
const DEFAULT_VIEW = { yaw: -0.43, pitch: -0.23 }
const FIELD_COLORS = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]]
const FIELD_GRADIENT = `linear-gradient(to right, ${FIELD_COLORS.map(color => `rgb(${color.join(',')})`).join(',')})`

function point(x: number, radius: number, angle: number): Point {
  return [x, radius * Math.cos(angle), radius * Math.sin(angle)]
}

function angularPanels(start: number, end: number, create: (a: number, b: number) => Surface): Surface[] {
  const step = (end - start) / SEGMENTS
  return Array.from({ length: SEGMENTS }, (_, i) => create(start + i * step, start + (i + 1) * step))
}

function wall(material: 'shield' | 'core', radius: number, start: number, end: number): Surface[] {
  return angularPanels(start, end, (a, b) => ({
    material,
    angle: (a + b) / 2,
    vertices: [point(-HALF_LENGTH, radius, a), point(HALF_LENGTH, radius, a),
      point(HALF_LENGTH, radius, b), point(-HALF_LENGTH, radius, b)],
  }))
}

function portPlane(x: number, material: 'port1' | 'port2'): Surface[] {
  return angularPanels(0, TURN, (a, b) => ({
    material,
    vertices: [point(x, INNER_RADIUS, a), point(x, OUTER_RADIUS, a),
      point(x, OUTER_RADIUS, b), point(x, INNER_RADIUS, b)],
  }))
}

function ring(x: number, radius: number, material: Material): Surface {
  return {
    material,
    vertices: Array.from({ length: SEGMENTS }, (_, i) => point(x, radius, i * TURN / SEGMENTS)),
  }
}

const CUT_START = 2.35
const CUT_END = TURN + 0.48
const SHIELD_EDGES: Surface[] = [CUT_START, CUT_END].map(angle => ({
  material: 'shield',
  vertices: [point(-HALF_LENGTH, OUTER_RADIUS, angle), point(HALF_LENGTH, OUTER_RADIUS, angle)],
}))
const SURFACES = [
  ...wall('shield', OUTER_RADIUS, CUT_START, CUT_END),
  ...wall('core', INNER_RADIUS, 0, TURN),
  ...portPlane(-HALF_LENGTH, 'port1'),
  ...portPlane(HALF_LENGTH, 'port2'),
  ring(-HALF_LENGTH, INNER_RADIUS, 'core'),
  ring(HALF_LENGTH, INNER_RADIUS, 'core'),
]
const EDGES = [
  ...SHIELD_EDGES,
  ring(-HALF_LENGTH, OUTER_RADIUS, 'port1'), ring(-HALF_LENGTH, INNER_RADIUS, 'port1'),
  ring(HALF_LENGTH, OUTER_RADIUS, 'port2'), ring(HALF_LENGTH, INNER_RADIUS, 'port2'),
]

function renderGeometry(canvas: HTMLCanvasElement, view: View, fieldView: FieldView | null) {
  const { clientWidth: width, clientHeight: height } = canvas
  if (!width || !height) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const density = Math.min(window.devicePixelRatio || 1, 2)
  const backingWidth = Math.round(width * density)
  const backingHeight = Math.round(height * density)
  if (canvas.width !== backingWidth) canvas.width = backingWidth
  if (canvas.height !== backingHeight) canvas.height = backingHeight
  ctx.setTransform(density, 0, 0, density, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const rawStyle = getComputedStyle(canvas)
  const colors = {
    shield: rawStyle.getPropertyValue('--coax-shield').trim(),
    core: rawStyle.getPropertyValue('--coax-core').trim(),
    port1: rawStyle.getPropertyValue('--trace').trim(),
    port2: rawStyle.getPropertyValue('--plot-4').trim(),
  }
  const scale = Math.min(width / 303, height / 152)
  const cosYaw = Math.cos(view.yaw)
  const sinYaw = Math.sin(view.yaw)
  const cosPitch = Math.cos(view.pitch)
  const sinPitch = Math.sin(view.pitch)
  function project([x, y, z]: Point): Point {
    const depth = -x * sinYaw + z * cosYaw
    return [width / 2 + scale * (x * cosYaw + z * sinYaw),
      height / 2 - scale * (y * cosPitch - depth * sinPitch),
      y * sinPitch + depth * cosPitch]
  }
  const path = (vertices: Point[]) => {
    ctx.beginPath()
    ctx.moveTo(vertices[0][0], vertices[0][1])
    for (const [x, y] of vertices.slice(1)) ctx.lineTo(x, y)
    if (vertices.length > 2) ctx.closePath()
  }

  path([project([-140, 0, 0]), project([140, 0, 0])])
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = rawStyle.getPropertyValue('--fg-3').trim()
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.setLineDash([])

  const projected = SURFACES.map(surface => {
    const vertices = surface.vertices.map(project)
    const depth = vertices.reduce((sum, p) => sum + p[2], 0) / vertices.length
    return { ...surface, vertices, depth }
  }).sort((a, b) => a.depth - b.depth)
  for (const { material, vertices, angle } of projected) {
    path(vertices)
    ctx.fillStyle = colors[material]
    const light = angle === undefined ? 1 : 0.52 + 0.48 * ((1 + Math.cos(angle - view.pitch - 0.7)) / 2)
    ctx.globalAlpha = material === 'core' ? light : material === 'shield' ? 0.23 * light : 0.14
    ctx.fill()
    // A hairline in the same color closes sub-pixel gaps between adjacent faces.
    ctx.lineWidth = 0.3
    ctx.strokeStyle = colors[material]
    ctx.stroke()
  }

  if (fieldView) {
    const { data, texture } = fieldView
    const at = (z: number, r: number) => project(point((z - CENTER_PLANE_M) * 1000, r * 1000, data.phi_rad))
    const start = at(data.z_m[0], data.r_m[data.r_m.length - 1])
    const end = at(data.z_m[data.z_m.length - 1], data.r_m[data.r_m.length - 1])
    const lower = at(data.z_m[0], data.r_m[0])
    ctx.save()
    ctx.transform((end[0] - start[0]) / texture.width, (end[1] - start[1]) / texture.width,
      (lower[0] - start[0]) / texture.height, (lower[1] - start[1]) / texture.height, start[0], start[1])
    ctx.globalAlpha = 0.94
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(texture, 0, 0)
    ctx.restore()
  }

  for (const { material, vertices } of EDGES) {
    path(vertices.map(project))
    ctx.globalAlpha = material === 'shield' ? 0.75 : 0.88
    ctx.strokeStyle = colors[material]
    ctx.lineWidth = material === 'shield' ? 1.15 : 1.55
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function peakField(field: CoaxField) {
  let max = 0
  let frame = 0
  for (const [index, values] of field.magnitude_vm.entries()) {
    for (const value of values) {
      if (value > max) { max = value; frame = index }
    }
  }
  return { max, frame }
}

function fieldColor(value: number, max: number): string {
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const index = fraction * (FIELD_COLORS.length - 1)
  const low = Math.min(FIELD_COLORS.length - 2, Math.floor(index))
  const color = FIELD_COLORS[low].map((component, i) =>
    Math.round(component + (index - low) * (FIELD_COLORS[low + 1][i] - component)))
  return `rgb(${color.join(',')})`
}

// Nearest-node colors are drawn only within the actual sampled coordinates.
function sampleEdges(axis: number[], size: number): number[] {
  const start = axis[0]
  const span = axis[axis.length - 1] - start
  return [0, ...axis.slice(1).map((value, index) =>
    Math.round(((axis[index] + value) / 2 - start) / span * size)), size]
}

function drawFieldTexture(data: CoaxField, frame: number, max: number): HTMLCanvasElement {
  const texture = document.createElement('canvas')
  texture.width = 720
  texture.height = 144
  const ctx = texture.getContext('2d')
  if (!ctx) return texture
  const zEdges = sampleEdges(data.z_m, texture.width)
  const rEdges = sampleEdges(data.r_m, texture.height)
  const values = data.magnitude_vm[frame]
  for (let radial = 0; radial < data.r_m.length; radial += 1) {
    for (let axial = 0; axial < data.z_m.length; axial += 1) {
      ctx.fillStyle = fieldColor(values[radial * data.z_m.length + axial], max)
      ctx.fillRect(zEdges[axial], texture.height - rEdges[radial + 1],
        zEdges[axial + 1] - zEdges[axial], rEdges[radial + 1] - rEdges[radial])
    }
  }
  return texture
}

function rotate(view: View, yaw: number, pitch: number): View {
  return { yaw: (view.yaw + yaw) % TURN, pitch: Math.max(-1.3, Math.min(1.3, view.pitch + pitch)) }
}

type CoaxGeometryProps = {
  field?: CoaxField | null
  source?: 'Rust' | 'openEMS'
  scaleMaximum?: number
  sharedTimeline?: number[]
  children?: ReactNode
}

export default function CoaxGeometry({ field = null, source = 'openEMS', scaleMaximum = 0, sharedTimeline, children }: CoaxGeometryProps) {
  const t = useTranslator(geometryTr)
  const { locale } = useLanguage()
  const heading = useId()
  const canvas = useRef<HTMLCanvasElement>(null)
  const heatmap = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{ id: number, x: number, y: number } | null>(null)
  const renderedView = useRef(DEFAULT_VIEW)
  const renderedField = useRef<FieldView | null>(null)
  const [view, setView] = useState(DEFAULT_VIEW)
  const [selection, setSelection] = useState<{ timeline: number[], frame: number } | null>(null)
  const [playing, setPlaying] = useState<number[] | null>(null)
  const timeline = sharedTimeline ?? field?.times_s ?? null
  const hasSelection = selection !== null && selection.timeline === timeline
  const peak = useMemo(() => field ? peakField(field) : { max: 0, frame: 0 }, [field])
  const frame = hasSelection ? selection.frame : peak.frame
  const fieldMaximum = Math.max(peak.max, scaleMaximum)
  const fieldView = useMemo(() => field ? { data: field, texture: drawFieldTexture(field, frame, fieldMaximum) } : null,
    [field, frame, fieldMaximum])
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const time = field ? `${format.format(field.times_s[frame] * 1e9)} ns` : ''
  const isPlaying = timeline !== null && playing === timeline

  useEffect(() => {
    const surface = canvas.current
    if (!surface) return
    const draw = () => renderGeometry(surface, renderedView.current, renderedField.current)
    const size = new ResizeObserver(draw)
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-accent'] })
    size.observe(surface)
    draw()
    return () => {
      size.disconnect()
      theme.disconnect()
    }
  }, [])

  useEffect(() => {
    renderedView.current = view
    renderedField.current = fieldView
    if (canvas.current) renderGeometry(canvas.current, view, fieldView)
  }, [view, fieldView])

  useEffect(() => {
    const surface = heatmap.current
    if (!surface || !fieldView) return
    surface.width = fieldView.texture.width
    surface.height = fieldView.texture.height
    surface.getContext('2d')?.drawImage(fieldView.texture, 0, 0)
  }, [fieldView])

  useEffect(() => {
    if (!isPlaying || !timeline) return
    const timer = window.setTimeout(() => {
      if (frame < timeline.length - 1) setSelection({ timeline, frame: frame + 1 })
      else setPlaying(null)
    }, 100)
    return () => window.clearTimeout(timer)
  }, [timeline, frame, isPlaying])

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || pointer.current) return
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLCanvasElement>) {
    const active = pointer.current
    if (!active || active.id !== event.pointerId) return
    const yaw = (event.clientX - active.x) * 0.012
    const pitch = (event.clientY - active.y) * 0.012
    active.x = event.clientX
    active.y = event.clientY
    setView(prior => rotate(prior, yaw, pitch))
  }

  function stopDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (pointer.current?.id === event.pointerId) pointer.current = null
  }

  function rotateFromKeys(event: KeyboardEvent<HTMLCanvasElement>) {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-0.13, 0], ArrowRight: [0.13, 0], ArrowUp: [0, -0.13], ArrowDown: [0, 0.13],
    }
    if (!Object.hasOwn(delta, event.key)) return
    event.preventDefault()
    setView(prior => rotate(prior, ...delta[event.key]))
  }

  function selectFrame(next: number) {
    setPlaying(null)
    if (timeline) setSelection({ timeline, frame: Math.max(0, Math.min(timeline.length - 1, next)) })
  }

  function togglePlayback() {
    if (!timeline || isPlaying) { setPlaying(null); return }
    if (!hasSelection || frame === timeline.length - 1) {
      setSelection({ timeline, frame: 0 })
    }
    setPlaying(timeline)
  }

  return (
    <section className="al-viz-card simulation-result coax-geometry" aria-labelledby={`${heading}-title`}>
      <div className="simulation-result-header">
        <h2 className="al-panel-head" id={`${heading}-title`}><Box size={17} aria-hidden="true" /> {t('3D geometry')}</h2>
        <button className="al-btn ghost sm" type="button" onClick={() => { setView(DEFAULT_VIEW); setPlaying(null) }}>
          <RotateCcw size={15} aria-hidden="true" /> {t('Reset view')}
        </button>
      </div>
      <figure className="coax-geometry-figure">
        <div className="coax-geometry-stage">
          <span className="coax-geometry-span" aria-hidden="true">{t('240 mm between reference planes')}</span>
          <canvas ref={canvas} tabIndex={0} role="img"
            aria-label={t('Interactive cutaway of the fixed 50 Ω coaxial line')}
            aria-describedby={`${heading}-help ${heading}-domain`}
            onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag}
            onPointerCancel={stopDrag} onLostPointerCapture={stopDrag} onKeyDown={rotateFromKeys} />
          <p className="coax-geometry-help" id={`${heading}-help`}>{t('Drag or use the arrow keys to rotate the model.')}</p>
        </div>
        <figcaption>
          <ul className="coax-geometry-legend">
            <li className="coax-legend-port1">{t('Port 1 · 680 mm')}</li>
            <li className="coax-legend-port2">{t('Port 2 · 920 mm')}</li>
            <li className="coax-legend-core">{t('Inner conductor')}</li>
            <li className="coax-legend-shield">{t('Outer conductor boundary')}</li>
            <li className="coax-legend-air">{t('Air gap')}</li>
          </ul>
          <p className="coax-geometry-domain" id={`${heading}-domain`}>
            {t('The full simulation domain is 1.6 m long. This cutaway shows the section between the ports.')}
          </p>
        </figcaption>
      </figure>
      {field && (
        <section className="coax-field" aria-labelledby={`${heading}-field`}>
          <div className="coax-field-header">
            <div>
              <h3 id={`${heading}-field`}>{t('Electric field |E|')}</h3>
              <p>{t('{source} · longitudinal plane φ = {angle}° · Port 1 drive', {
                source, angle: format.format(field.phi_rad * 180 / Math.PI),
              })}</p>
            </div>
            <div className="coax-field-time">
              <label htmlFor={`${heading}-time`}>{t('Time')}</label>
              <output htmlFor={`${heading}-time`}>{time}</output>
            </div>
          </div>
          {children}
          <div className="coax-field-controls">
            <button className="al-btn ghost sm coax-field-step" type="button"
              aria-label={t(isPlaying ? 'Pause animation' : 'Play animation')} onClick={togglePlayback}>
              {isPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            </button>
            <button className="al-btn ghost sm coax-field-step" type="button" aria-label={t('Previous frame')}
              disabled={frame === 0} onClick={() => selectFrame(frame - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            <input type="range" id={`${heading}-time`} min={0} max={field.times_s.length - 1} step={1}
              value={frame} aria-valuetext={time} onChange={(event) => selectFrame(Number(event.currentTarget.value))} />
            <button className="al-btn ghost sm coax-field-step" type="button" aria-label={t('Next frame')}
              disabled={frame === field.times_s.length - 1} onClick={() => selectFrame(frame + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
          <div className="coax-field-plot">
            <span className="coax-field-radius">{t('Radius r (mm)')}</span>
            <div className="coax-field-y" aria-hidden="true">
              <span>{format.format(field.r_m[field.r_m.length - 1] * 1000)}</span>
              <span>{format.format(field.r_m[0] * 1000)}</span>
            </div>
            <canvas ref={heatmap} className="coax-field-heatmap" role="img"
              aria-label={t('Electric field magnitude in the longitudinal cut plane')} />
            <div className="coax-field-x" aria-hidden="true">
              <span>{format.format(field.z_m[0] * 1000)}</span>
              <span>{format.format(field.z_m[field.z_m.length - 1] * 1000)}</span>
            </div>
            <span className="coax-field-axis">{t('Axial position z (mm)')}</span>
          </div>
          <div className="coax-field-scale">
            <span>0</span><div aria-hidden="true" style={{ backgroundImage: FIELD_GRADIENT }} />
            <span>{format.format(fieldMaximum)} V/m</span>
          </div>
          <p className="coax-field-note">{t('Radial axis enlarged. Color scale is fixed across time.')}</p>
        </section>
      )}
    </section>
  )
}
