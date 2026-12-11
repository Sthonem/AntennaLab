import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { useTranslator } from '../../shared/language'
import {
  ROUND_STEP_MM, ROUND_GAP_MIN_MM, ROUND_INNER_MIN_MM, ROUND_INNER_MAX_MM,
  ROUND_OUTER_MIN_MM, ROUND_OUTER_MAX_MM, snapRadius,
} from './cavityWorkbenchModel'
import type { RoundDesign } from './cavityWorkbenchModel'

const CX = 172
const CZ = 151
const SCALE = 1.12
type Radius = 'outer' | 'inner'
const TR = {
  'Draw the round footprint': 'Dairesel tabanı çiz',
  'Radius to draw': 'Çizilecek yarıçap',
  'Outer radius': 'Dış yarıçap',
  'Inner radius': 'İç yarıçap',
  'Drag the selected rim or click on the grid. The arrow keys adjust the selected radius.':
    'Seçili çemberi sürükleyin veya ızgaraya tıklayın. Ok tuşları seçili yarıçapı ayarlar.',
  'Volume preview': 'Hacim önizlemesi',
  'Ø {diameter} mm × {height} mm': 'Ø {diameter} mm × {height} mm',
}

function circlePath(cx: number, cy: number, radius: number, vertical = radius) {
  return 'M ' + (cx + radius) + ' ' + cy + ' a ' + radius + ' ' + vertical
    + ' 0 1 0 ' + (-2 * radius) + ' 0 a ' + radius + ' ' + vertical + ' 0 1 0 ' + (2 * radius) + ' 0 Z'
}

export default function CavityRoundBlueprint({ design, disabled, onRadius }: {
  design: RoundDesign, disabled: boolean, onRadius: (key: Radius, value: number) => void,
}) {
  const { outer, inner, height, shape } = design
  const t = useTranslator(TR)
  const id = useId()
  const pointer = useRef<number | null>(null)
  const [selected, setSelected] = useState<Radius>('outer')
  const radius = shape === 'annular' ? selected : 'outer'
  const outerPixels = outer * SCALE
  const innerPixels = inner * SCALE

  function resize(mm: number) {
    const snapped = radius === 'inner'
      ? snapRadius(mm, ROUND_INNER_MIN_MM, Math.min(ROUND_INNER_MAX_MM, outer - ROUND_GAP_MIN_MM))
      : snapRadius(mm, Math.max(ROUND_OUTER_MIN_MM, inner ? inner + ROUND_GAP_MIN_MM : ROUND_OUTER_MIN_MM), ROUND_OUTER_MAX_MM)
    onRadius(radius, snapped)
  }

  function localRadius(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return null
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return Math.hypot(local.x - CX, local.y - CZ) / SCALE
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (disabled || event.button !== 0 || pointer.current !== null) return
    const mm = localRadius(event)
    if (mm === null || mm > ROUND_OUTER_MAX_MM + ROUND_STEP_MM) return
    event.currentTarget.focus()
    pointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    resize(mm)
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (disabled || pointer.current !== event.pointerId) return
    const mm = localRadius(event)
    if (mm !== null) resize(mm)
  }

  function stop(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current === event.pointerId) pointer.current = null
  }

  function keys(event: KeyboardEvent<SVGSVGElement>) {
    if (disabled) return
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }
    if (!Object.hasOwn(steps, event.key)) return
    event.preventDefault()
    resize((radius === 'outer' ? outer : inner) + steps[event.key] * ROUND_STEP_MM)
  }

  const ringPath = circlePath(CX, CZ, outerPixels) + (inner > 0 ? circlePath(CX, CZ, innerPixels) : '')
  const activePixels = radius === 'inner' ? innerPixels : outerPixels
  return (
    <div className="cavity-workbench-views">
      <figure>
        <figcaption className="cavity-round-title">
          <span>{t('Draw the round footprint')}</span>
          {shape === 'annular' && <div className="al-chips" role="group" aria-label={t('Radius to draw')}>
            {(['outer', 'inner'] as const).map((item) => <button type="button" key={item} disabled={disabled}
              className={'al-chip' + (item === radius ? ' on' : '')}
              aria-pressed={item === radius} onClick={() => setSelected(item)}>
              {t(item === 'outer' ? 'Outer radius' : 'Inner radius')}
            </button>)}
          </div>}
        </figcaption>
        <svg className="cavity-blueprint cavity-round-blueprint" role="group" aria-label={t('Draw the round footprint')}
          aria-describedby={id + '-help'} aria-disabled={disabled} tabIndex={0} viewBox="0 0 344 312"
          onPointerDown={start} onPointerMove={move} onPointerUp={stop}
          onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={keys}>
          {Array.from({ length: ROUND_OUTER_MAX_MM / ROUND_STEP_MM }, (_, i) => (i + 1) * ROUND_STEP_MM * SCALE)
            .map((rr) => <circle key={rr} cx={CX} cy={CZ} r={rr} className="cavity-blueprint-grid" />)}
          <path d="M60 151H284 M172 39V263" className="cavity-blueprint-grid" />
          <path d={ringPath} fillRule="evenodd" className="cavity-blueprint-footprint" />
          <path d={'M ' + CX + ' ' + CZ + ' h ' + activePixels} className="cavity-round-radius" />
          <circle cx={CX + activePixels} cy={CZ} r="7" className="cavity-blueprint-handle" />
          <text x={CX} y="290" textAnchor="middle">R · {outer} mm{inner > 0 ? '   r · ' + inner + ' mm' : ''}</text>
        </svg>
        <p id={id + '-help'}>{t('Drag the selected rim or click on the grid. The arrow keys adjust the selected radius.')}</p>
      </figure>
      <figure>
        <figcaption>{t('Volume preview')}</figcaption>
        <RoundPreview radius={outer} height={height} inner={inner} title={t('Volume preview')}
          dimensions={t('Ø {diameter} mm × {height} mm', { diameter: 2 * outer, height })} />
      </figure>
    </div>
  )
}

function RoundPreview({ radius, height, inner, title, dimensions }: {
  radius: number, height: number, inner: number, title: string, dimensions: string,
}) {
  const bottom = 219
  const top = bottom - height * 0.68
  const rx = radius * 1.12
  const ry = rx * 0.32
  const ri = inner * 1.12
  const body = 'M ' + (CX - rx) + ' ' + top + ' v ' + (bottom - top)
    + ' A ' + rx + ' ' + ry + ' 0 0 0 ' + (CX + rx) + ' ' + bottom + ' V ' + top + ' Z'
  const surface = circlePath(CX, top, rx, ry) + (ri ? circlePath(CX, top, ri, ri * 0.32) : '')
  return (
    <svg viewBox="0 0 344 312" className="cavity-draft" role="img" aria-label={title}>
      <path d={body} className="cavity-draft-face" />
      <path d={circlePath(CX, bottom, rx, ry)} className="cavity-draft-hidden" />
      {ri > 0 && <path d={circlePath(CX, bottom, ri, ri * 0.32)} className="cavity-draft-hidden" />}
      <path d={surface} fillRule="evenodd" className="cavity-draft-top" />
      <text x={CX} y="289" textAnchor="middle">{dimensions}</text>
    </svg>
  )
}
