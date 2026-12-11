import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Box, RotateCcw } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language'
import { L_SECTION_MM } from './closedLReference'
import './CavityVolume.css'

export type CavityField = {
  x_mm: number[]
  y_mm: number[]
  z_mm: number[]
  time_ns: number
  // z varies fastest, then y, then x.
  electric_v_m: number[]
}

type Axis = 0 | 1 | 2
type Vector = [number, number, number]
type View = { yaw: number, pitch: number }
type Rims = { outer: number, inner: number }
const DEFAULT_VIEW = { yaw: -0.52, pitch: -0.38 }
const AXES: { normal: Axis, along: Axis, up: Axis, plane: string, letter: string }[] = [
  { normal: 1, along: 0, up: 2, plane: 'XZ', letter: 'y' },
  { normal: 2, along: 0, up: 1, plane: 'XY', letter: 'z' },
  { normal: 0, along: 2, up: 1, plane: 'YZ', letter: 'x' },
]
const COLORS = [[45, 35, 90], [54, 85, 139], [34, 143, 136], [106, 194, 98], [251, 220, 78]]
const volumeTr = {
  '3D electric field': '3B elektrik alanı',
  'Interactive field slice inside the closed cavity': 'Kapalı rezonatör içinde etkileşimli alan kesiti',
  'Slice plane': 'Kesit düzlemi',
  'Slice position': 'Kesit konumu',
  'Reset view': 'Görünümü sıfırla',
  'Drag or use the arrow keys to rotate the model. Move the slider to inspect the interior.':
    'Modeli sürükleyerek veya ok tuşlarıyla döndürün. İçini incelemek için sürgüyü hareket ettirin.',
  'Sample time {time} ns': 'Örnek zamanı {time} ns',
  'Normalized mode amplitude': 'Normalize mod genliği',
}

function fieldColor(ratio: number) {
  const value = Math.max(0, Math.min(1, ratio)) * (COLORS.length - 1)
  const start = Math.min(Math.floor(value), COLORS.length - 2)
  const fraction = value - start
  const rgb = COLORS[start].map((channel, i) => Math.round(channel + fraction * (COLORS[start + 1][i] - channel)))
  return 'rgb(' + rgb.join(',') + ')'
}

function drawVolume(surface: HTMLCanvasElement, field: CavityField, maximum: number, axis: typeof AXES[number],
  layer: number, view: View, rims?: Rims, lReference?: boolean) {
  const width = surface.clientWidth
  const height = surface.clientHeight
  if (!width || !height) return
  const context = surface.getContext('2d')
  if (!context) return
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  surface.width = Math.round(width * ratio)
  surface.height = Math.round(height * ratio)
  context.scale(ratio, ratio)
  const coordinates = [field.x_mm, field.y_mm, field.z_mm]
  const size = coordinates.map((values) => values[values.length - 1])
  const scale = Math.min(width, height) * 0.82 / Math.hypot(...size)
  const ca = Math.cos(view.yaw)
  const sa = Math.sin(view.yaw)
  const cb = Math.cos(view.pitch)
  const sb = Math.sin(view.pitch)
  const project = ([x, y, z]: Vector) => {
    const u = x - size[0] / 2
    const v = y - size[1] / 2
    const w = z - size[2] / 2
    return [width / 2 + (ca * u + sa * w) * scale,
      height / 2 - (cb * v - sb * (-sa * u + ca * w)) * scale]
  }
  const trace = (points: Vector[]) => {
    for (const [index, p] of points.entries()) {
      const [x, y] = project(p)
      if (index === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
  }
  const path = (points: Vector[]) => { context.beginPath(); trace(points) }
  const circle = (r: number, y: number): Vector[] => Array.from({ length: 72 }, (_, index) => {
    const angle = index * 2 * Math.PI / 72
    return [size[0] / 2 + r * Math.cos(angle), y, size[2] / 2 + r * Math.sin(angle)]
  })
  const lSection = (y: number): Vector[] => L_SECTION_MM.map(([x, z]) => [x, y, z])
  if (rims) {
    const depth = coordinates[axis.normal][layer]
    context.save()
    context.beginPath()
    for (const radius of [rims.outer, rims.inner]) {
      if (radius === 0) continue
      if (axis.normal === 1) {
        trace(circle(radius, depth))
      } else {
        const offset = depth - rims.outer
        if (Math.abs(offset) >= radius) continue
        const halfWidth = Math.sqrt(radius ** 2 - offset ** 2)
        const at = (u: number, y: number): Vector => axis.normal === 0 ? [depth, y, u] : [u, y, depth]
        const low = rims.outer - halfWidth
        const high = rims.outer + halfWidth
        trace([at(low, 0), at(high, 0), at(high, size[1]), at(low, size[1])])
      }
      context.closePath()
    }
    context.clip('evenodd')
  }
  if (lReference) {
    const depth = coordinates[axis.normal][layer]
    context.save()
    if (axis.normal === 1) {
      path(lSection(depth))
    } else {
      const hi = axis.normal === 0 ? (depth > 64 ? 72 : size[2]) : (depth > 72 ? 64 : size[0])
      const vertex = (u: number, y: number): Vector => axis.normal === 0 ? [depth, y, u] : [u, y, depth]
      path([vertex(0, 0), vertex(hi, 0), vertex(hi, size[1]), vertex(0, size[1])])
    }
    context.closePath()
    context.clip()
  }
  const valuesU = coordinates[axis.along]
  const valuesV = coordinates[axis.up]
  const slice = (u: number, v: number) => {
    const index: Vector = [0, 0, 0]
    index[axis.normal] = layer
    index[axis.along] = u
    index[axis.up] = v
    const [x, y, z] = index
    return {
      point: [field.x_mm[x], field.y_mm[y], field.z_mm[z]] as Vector,
      magnitude: field.electric_v_m[(x * field.y_mm.length + y) * field.z_mm.length + z],
    }
  }
  for (let u = 0; u < valuesU.length - 1; u++) {
    for (let v = 0; v < valuesV.length - 1; v++) {
      const corners = [slice(u, v), slice(u + 1, v), slice(u + 1, v + 1), slice(u, v + 1)]
      path(corners.map((corner) => corner.point))
      context.closePath()
      const average = corners.reduce((total, corner) => total + corner.magnitude, 0) / corners.length
      context.fillStyle = fieldColor(average / maximum)
      context.strokeStyle = context.fillStyle
      context.lineWidth = 0.8
      context.fill()
      context.stroke()
    }
  }
  if (rims || lReference) context.restore()
  const color = getComputedStyle(surface).getPropertyValue('--fg-1').trim() || '#617981'
  context.strokeStyle = color
  context.lineWidth = 1.2
  context.globalAlpha = 0.82
  if (lReference) {
    for (const y of [0, size[1]]) {
      path(lSection(y))
      context.closePath()
      context.stroke()
    }
    for (const [x, z] of L_SECTION_MM) {
      path([[x, 0, z], [x, size[1], z]])
      context.stroke()
    }
    return
  }
  if (rims) {
    for (const radius of [rims.outer, rims.inner]) {
      if (radius === 0) continue
      context.setLineDash(radius === rims.inner ? [4, 3] : [])
      for (const y of [0, size[1]]) {
        path(circle(radius, y))
        context.closePath()
        context.stroke()
      }
      const armX = radius * ca
      const armZ = radius * sa
      for (const sign of [-1, 1]) {
        const x = rims.outer + sign * armX
        const z = rims.outer + sign * armZ
        path([[x, 0, z], [x, size[1], z]])
        context.stroke()
      }
    }
    return
  }
  for (const x of [0, size[0]]) {
    for (const y of [0, size[1]]) {
      path([[x, y, 0], [x, y, size[2]]])
      context.stroke()
    }
  }
  for (const z of [0, size[2]]) {
    path([[0, 0, z], [size[0], 0, z], [size[0], size[1], z], [0, size[1], z], [0, 0, z]])
    context.stroke()
  }
  context.globalAlpha = 1
}

function rotate(view: View, yaw: number, pitch: number): View {
  return { yaw: (view.yaw + yaw) % (2 * Math.PI), pitch: Math.min(1.3, Math.max(-1.3, view.pitch + pitch)) }
}

export default function CavityVolume({ field, maximum, rims, lReference }: {
  field: CavityField, maximum: number, rims?: Rims, lReference?: boolean,
}) {
  const t = useTranslator(volumeTr)
  const { locale } = useLanguage()
  const id = useId()
  const ref = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{ id: number, x: number, y: number } | null>(null)
  const [plane, setPlane] = useState('XZ')
  const [index, setIndex] = useState<number | null>(null)
  const [view, setView] = useState(DEFAULT_VIEW)
  const axis = AXES.find((entry) => entry.plane === plane) ?? AXES[0]
  const values = [field.x_mm, field.y_mm, field.z_mm][axis.normal]
  const layer = index === null ? Math.floor(values.length / 2) : Math.min(index, values.length - 1)
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 })

  useEffect(() => {
    const surface = ref.current
    if (!surface) return
    const redraw = () => drawVolume(surface, field, maximum, axis, layer, view, rims, lReference)
    const size = new ResizeObserver(redraw)
    const theme = new MutationObserver(redraw)
    size.observe(surface)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-accent'] })
    redraw()
    return () => { size.disconnect(); theme.disconnect() }
  }, [field, maximum, axis, layer, view, rims, lReference])

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || pointer.current) return
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const current = pointer.current
    if (!current || current.id !== event.pointerId) return
    const yaw = (event.clientX - current.x) * 0.01
    const pitch = (event.clientY - current.y) * 0.01
    current.x = event.clientX
    current.y = event.clientY
    setView((previous) => rotate(previous, yaw, pitch))
  }

  function stopPointer(event: PointerEvent<HTMLCanvasElement>) {
    if (pointer.current?.id === event.pointerId) pointer.current = null
  }

  function keyboardRotate(event: KeyboardEvent<HTMLCanvasElement>) {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15],
    }
    const movement = directions[event.key]
    if (!movement) return
    event.preventDefault()
    setView((previous) => rotate(previous, ...movement))
  }

  const position = axis.letter + ' = ' + format.format(values[layer]) + ' mm'
  return (
    <section className="al-viz-card simulation-result cavity-volume" aria-labelledby={id + '-heading'}>
      <div className="simulation-result-header">
        <h2 className="al-panel-head" id={id + '-heading'}><Box size={17} aria-hidden="true" /> {t('3D electric field')}</h2>
        <button type="button" className="al-btn ghost sm" onClick={() => { setView(DEFAULT_VIEW); setIndex(null) }}>
          <RotateCcw size={15} aria-hidden="true" /> {t('Reset view')}
        </button>
      </div>
      <div className="cavity-volume-controls">
        <div className="al-chips" role="group" aria-label={t('Slice plane')}>
          {AXES.map((option) => <button className={'al-chip' + (plane === option.plane ? ' on' : '')}
            key={option.plane} type="button" aria-pressed={plane === option.plane}
            onClick={() => { setPlane(option.plane); setIndex(null) }}>{option.plane}</button>)}
        </div>
        <label className="cavity-slice-position">
          <span>{t('Slice position')}</span>
          <input type="range" min={0} max={values.length - 1} value={layer}
            aria-valuetext={position} onChange={(event) => setIndex(Number(event.currentTarget.value))} />
          <output>{position}</output>
        </label>
      </div>
      <div className="cavity-volume-stage">
        <canvas ref={ref} role="img" tabIndex={0} aria-label={t('Interactive field slice inside the closed cavity')}
          aria-describedby={id + '-help'} onPointerDown={pointerDown} onPointerMove={pointerMove}
          onPointerUp={stopPointer} onLostPointerCapture={stopPointer} onPointerCancel={stopPointer}
          onKeyDown={keyboardRotate} />
      </div>
      <div className="cavity-volume-caption">
        <span>{lReference ? t('Normalized mode amplitude') : t('Sample time {time} ns', { time: format.format(field.time_ns) })}</span>
        <span className="cavity-color-scale">0 <i aria-hidden="true" /> {format.format(maximum)} V/m</span>
      </div>
      <p className="cavity-volume-help" id={id + '-help'}>
        {t('Drag or use the arrow keys to rotate the model. Move the slider to inspect the interior.')}
      </p>
    </section>
  )
}
