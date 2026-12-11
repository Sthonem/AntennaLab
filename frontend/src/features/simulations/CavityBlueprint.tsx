import { useId, useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { useTranslator } from '../../shared/language'
import { BOX_MAX_MM, BOX_STEP_MM, snapBoxDimension } from './cavityWorkbenchModel'
import type { BoxDimensions } from './cavityWorkbenchModel'

const ORIGIN_X = 48
const ORIGIN_Z = 266
const MILLIMETERS_TO_GRID = 1.12
const GRID_EXTENT = BOX_MAX_MM * MILLIMETERS_TO_GRID
const GRID_STEP = BOX_STEP_MM * MILLIMETERS_TO_GRID
const TR = {
  'Draw the XZ footprint': 'XZ tabanını çiz',
  'Click or drag from the corner to size the footprint. Arrow keys adjust X and Z.':
    'Tabanı boyutlandırmak için köşeyi sürükleyin veya ızgaraya tıklayın. Ok tuşları X ve Z’yi ayarlar.',
  'Volume preview': 'Hacim önizlemesi',
}

type Props = {
  dimensions: BoxDimensions
  disabled: boolean
  onFootprint: (x: number, z: number) => void
}

export default function CavityBlueprint({ dimensions, disabled, onFootprint }: Props) {
  const t = useTranslator(TR)
  const id = useId()
  const pointer = useRef<number | null>(null)
  const [x, y, z] = dimensions
  const draftX = x * MILLIMETERS_TO_GRID
  const draftZ = z * MILLIMETERS_TO_GRID

  function draw(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    onFootprint(snapBoxDimension((local.x - ORIGIN_X) / MILLIMETERS_TO_GRID),
      snapBoxDimension((ORIGIN_Z - local.y) / MILLIMETERS_TO_GRID))
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (disabled || event.button !== 0 || pointer.current !== null) return
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    if (local.x < ORIGIN_X - 12 || local.x > ORIGIN_X + GRID_EXTENT + 12
      || local.y < ORIGIN_Z - GRID_EXTENT - 12 || local.y > ORIGIN_Z + 12) return
    event.currentTarget.focus()
    pointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    draw(event)
  }

  function stop(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current === event.pointerId) pointer.current = null
  }

  function fromKeys(event: KeyboardEvent<SVGSVGElement>) {
    if (disabled) return
    const movement: Record<string, [number, number]> = {
      ArrowLeft: [-BOX_STEP_MM, 0], ArrowRight: [BOX_STEP_MM, 0],
      ArrowUp: [0, BOX_STEP_MM], ArrowDown: [0, -BOX_STEP_MM],
    }
    if (!Object.hasOwn(movement, event.key)) return
    event.preventDefault()
    const [dx, dz] = movement[event.key]
    onFootprint(snapBoxDimension(x + dx), snapBoxDimension(z + dz))
  }

  return (
    <div className="cavity-workbench-views">
      <figure>
        <figcaption>{t('Draw the XZ footprint')}</figcaption>
        <svg className="cavity-blueprint" role="group" aria-label={t('Draw the XZ footprint')} aria-describedby={id + '-keys'}
          aria-disabled={disabled} tabIndex={0} viewBox="0 0 344 312"
          onKeyDown={fromKeys} onPointerDown={start}
          onPointerMove={(event) => { if (!disabled && pointer.current === event.pointerId) draw(event) }}
          onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
          <defs>
            <pattern id={id} width={GRID_STEP} height={GRID_STEP} x={ORIGIN_X} y={ORIGIN_Z}
              patternUnits="userSpaceOnUse">
              <path className="cavity-blueprint-grid" d={'M ' + GRID_STEP + ' 0 H 0 V ' + GRID_STEP} />
            </pattern>
          </defs>
          <rect x={ORIGIN_X} y={ORIGIN_Z - GRID_EXTENT} width={GRID_EXTENT} height={GRID_EXTENT}
            fill={'url(#' + id + ')'} className="cavity-blueprint-bounds" />
          <rect x={ORIGIN_X} y={ORIGIN_Z - draftZ} width={draftX} height={draftZ} className="cavity-blueprint-footprint" />
          <path className="cavity-blueprint-axis" d={'M ' + ORIGIN_X + ' ' + (ORIGIN_Z - GRID_EXTENT - 12) + ' V ' + ORIGIN_Z
            + ' H ' + (ORIGIN_X + GRID_EXTENT + 12)} />
          <circle cx={ORIGIN_X + draftX} cy={ORIGIN_Z - draftZ} r="7" className="cavity-blueprint-handle" />
          <text x={ORIGIN_X + draftX / 2} y={295} textAnchor="middle">X · {x} mm</text>
          <text x={22} y={ORIGIN_Z - draftZ / 2} textAnchor="middle"
            transform={'rotate(-90 22 ' + (ORIGIN_Z - draftZ / 2) + ')'}>Z · {z} mm</text>
        </svg>
        <p id={id + '-keys'}>{t('Click or drag from the corner to size the footprint. Arrow keys adjust X and Z.')}</p>
      </figure>
      <figure>
        <figcaption>{t('Volume preview')}</figcaption>
        <DraftBox dimensions={[x, y, z]} title={t('Volume preview')} />
      </figure>
    </div>
  )
}

function DraftBox({ dimensions: [x, y, z], title }: { dimensions: BoxDimensions, title: string }) {
  function points(points: [number, number, number][]) {
    return points.map(([a, b, c]) => [172 + (a - c) * 0.64, 145 - b * 0.62 + (a + c) * 0.30].join(',')).join(' ')
  }
  return (
    <svg viewBox="0 0 344 312" className="cavity-draft" role="img" aria-label={title}>
      <polygon points={points([[0, 0, 0], [x, 0, 0], [x, 0, z], [0, 0, z]])} className="cavity-draft-hidden" />
      <polygon points={points([[0, 0, z], [x, 0, z], [x, y, z], [0, y, z]])} className="cavity-draft-face" />
      <polygon points={points([[x, 0, 0], [x, 0, z], [x, y, z], [x, y, 0]])} className="cavity-draft-side" />
      <polygon points={points([[0, y, 0], [x, y, 0], [x, y, z], [0, y, z]])} className="cavity-draft-top" />
      <polyline points={points([[0, 0, 0], [0, y, 0]])} className="cavity-draft-hidden" />
      <text x="172" y="289" textAnchor="middle">{x} × {y} × {z} mm</text>
    </svg>
  )
}
