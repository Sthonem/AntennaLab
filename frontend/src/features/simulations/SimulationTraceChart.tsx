import { useLanguage } from '../../shared/language'

export function valueFormatter(locale: string) {
  const regular = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 })
  const scientific = new Intl.NumberFormat(locale, { notation: 'scientific', maximumSignificantDigits: 3 })
  return (value: number) => {
    const magnitude = Math.abs(value)
    return (magnitude !== 0 && (magnitude < 0.01 || magnitude >= 10000) ? scientific : regular).format(value)
  }
}

type TraceChartProps = {
  time: number[]
  field: number[]
  reference: number[]
  title: string
  timeLabel: string
  valueLabel: string
  fieldLabel: string
  referenceLabel: string
  timeTicks?: number[]
  valueAxis?: { min: number, max: number, ticks: number[] }
  comparison?: { field: number[], reference: number[], fieldLabel: string, referenceLabel: string }
}

export default function SimulationTraceChart({
  time, field, reference, title, timeLabel, valueLabel, fieldLabel, referenceLabel, timeTicks, valueAxis, comparison,
}: TraceChartProps) {
  const { locale } = useLanguage()
  const left = 86
  const right = 638
  const top = 27
  const bottom = 233
  const width = right - left
  const height = bottom - top
  const timeStart = time[0]
  const timeEnd = time[time.length - 1]
  let fieldMin = 0
  let fieldMax = 0
  for (const [index, value] of field.entries()) {
    fieldMin = Math.min(fieldMin, value, reference[index])
    fieldMax = Math.max(fieldMax, value, reference[index])
  }
  if (fieldMin === fieldMax) {
    fieldMin = -1
    fieldMax = 1
  }
  if (valueAxis) {
    fieldMin = valueAxis.min
    fieldMax = valueAxis.max
  }
  const timeRange = timeEnd - timeStart
  const fieldRange = fieldMax - fieldMin
  const x = (value: number) => left + (value - timeStart) / timeRange * width
  const y = (value: number) => bottom - (value - fieldMin) / fieldRange * height
  const fractions = [0, 0.25, 0.5, 0.75, 1]
  const xValues = timeTicks ?? fractions.map((fraction) => timeStart + fraction * timeRange)
  const yValues = valueAxis?.ticks ?? fractions.map((fraction) => fieldMin + fraction * fieldRange)
  const formatTick = valueFormatter(locale)
  const points = (series: number[]) => time.map((value, index) => (
    `${x(value).toFixed(2)},${y(series[index]).toFixed(2)}`
  )).join(' ')

  return (
    <figure className="simulation-figure">
      <svg viewBox="0 0 680 285" role="img" aria-label={title}>
        <rect className="simulation-plot-background" x={left} y={top} width={width} height={height} />
        {xValues.map((value) => {
          const tickX = x(value)
          return (
            <g key={value}>
              <line className="simulation-plot-grid" x1={tickX} x2={tickX} y1={top} y2={bottom} />
              <text className="simulation-plot-label" x={tickX} y={bottom + 20} textAnchor="middle">
                {formatTick(value)}
              </text>
            </g>
          )
        })}
        {yValues.map((value) => {
          const tickY = y(value)
          return (
            <g key={value}>
              <line className="simulation-plot-grid" x1={left} x2={right} y1={tickY} y2={tickY} />
              <text className="simulation-plot-label" x={left - 10} y={tickY} textAnchor="end" dominantBaseline="middle">
                {formatTick(value)}
              </text>
            </g>
          )
        })}
        <line className="simulation-plot-zero" x1={left} x2={right} y1={y(0)} y2={y(0)} />
        <text className="simulation-plot-label" x={left} y={17}>{valueLabel}</text>
        <text className="simulation-plot-label" x={(left + right) / 2} y={277} textAnchor="middle">{timeLabel}</text>
        <polyline className="simulation-plot-trace" points={points(field)} />
        <polyline className="simulation-plot-trace simulation-plot-reference" points={points(reference)} />
        {comparison && <>
          <polyline className="simulation-plot-trace simulation-plot-peer" points={points(comparison.field)} />
          <polyline className="simulation-plot-trace simulation-plot-peer-reflection" points={points(comparison.reference)} />
        </>}
      </svg>
      <figcaption className="simulation-legend">
        <span><span className="simulation-swatch" aria-hidden="true" /> {fieldLabel}</span>
        <span><span className="simulation-swatch simulation-swatch-reference" aria-hidden="true" /> {referenceLabel}</span>
        {comparison && <>
          <span><span className="simulation-swatch simulation-swatch-peer" aria-hidden="true" /> {comparison.fieldLabel}</span>
          <span><span className="simulation-swatch simulation-swatch-peer-reflection" aria-hidden="true" /> {comparison.referenceLabel}</span>
        </>}
      </figcaption>
    </figure>
  )
}
