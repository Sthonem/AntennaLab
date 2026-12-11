import { memo, useState } from 'react'
import { useLanguage, useTranslator } from '../../shared/language'
import { measurementsTr } from './tr'

const WINDOW_SIZE = 25
const PLOT = { left: 80, right: 726, top: 18, bottom: 248 }

function frequencyUnit(maximumHz) {
  if (maximumHz >= 1e9) return ['GHz', 1e9]
  if (maximumHz >= 1e6) return ['MHz', 1e6]
  if (maximumHz >= 1e3) return ['kHz', 1e3]
  return ['Hz', 1]
}

export function formatTraceNumber(value, locale, digits = 6) {
  if (value == null) return '—'
  const absolute = Math.abs(value)
  const scientific = absolute !== 0 && (absolute < 1e-6 || absolute >= 1e21)
  return value.toLocaleString(locale, {
    maximumSignificantDigits: digits,
    notation: scientific ? 'scientific' : 'standard',
  })
}

function ticks(low, high, count) {
  if (low === high) return [low]
  return Array.from({ length: count }, (_, index) => {
    const t = index / (count - 1)
    return low * (1 - t) + high * t
  })
}

function position(value, low, high) {
  if (low === high) return 0.5
  const span = high - low
  return Number.isFinite(span) ? (value - low) / span : (value / 2 - low / 2) / (high / 2 - low / 2)
}

function plotPath({ frequencyHz, trace }, mode, x, y) {
  const commands = []
  let gap = true
  for (let i = 0; i < frequencyHz.length; i += 1) {
    const value = trace[mode][i]
    if (value == null) {
      gap = true
      continue
    }
    const point = `${x(frequencyHz[i]).toFixed(2)},${y(value).toFixed(2)}`
    commands.push(`${gap ? 'M' : 'L'}${point}`)
    if (gap && trace[mode][i + 1] == null) commands.push('h.001')
    gap = false
  }
  return commands.join(' ')
}

export const TouchstonePlot = memo(function TouchstonePlot({ series, mode, parameter, rangeHz, axisLabel, plotLabel }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const [lowHz, highHz] = rangeHz ?? [
    Math.min(...series.map(({ frequencyHz }) => frequencyHz[0])),
    Math.max(...series.map(({ frequencyHz }) => frequencyHz.at(-1))),
  ]
  const [unit, unitScale] = frequencyUnit(highHz)
  const measured = series.flatMap(({ trace }) => trace[mode].filter((value) => value != null))
  if (!measured.length) return <p className="measurement-loading" role="status">{t('No defined values for this plot.')}</p>

  const [lowY, highY] = [Math.min(...measured), Math.max(...measured)]
  const { left, right, top, bottom } = PLOT
  const x = (value) => left + position(value, lowHz, highHz) * (right - left)
  const y = (value) => bottom - position(value, lowY, highY) * (bottom - top)
  const axis = axisLabel ?? (mode === 'db' ? 'dB' : '°')

  return (
    <figure className="measurement-figure touchstone-figure">
      <svg viewBox="0 0 760 300" role="img" aria-label={plotLabel ?? t(mode === 'db'
        ? '{parameter} magnitude versus frequency'
        : '{parameter} phase versus frequency', { parameter })}>
        <rect className="measurement-plot-bg" x={left} y={top} width={right - left} height={bottom - top} />
        {ticks(lowY, highY, 5).map((tick, index) => (
          <g key={index}>
            <line className="measurement-grid-line" x1={left} x2={right} y1={y(tick)} y2={y(tick)} />
            <text className="measurement-axis-label" x={left - 8} y={y(tick) + 4} textAnchor="end">{formatTraceNumber(tick, locale, 4)}</text>
          </g>
        ))}
        {ticks(lowHz, highHz, 5).map((tick, index) => (
          <g key={index}>
            <line className="measurement-grid-line" x1={x(tick)} x2={x(tick)} y1={top} y2={bottom} />
            <text className="measurement-axis-label" x={x(tick)} y={bottom + 17} textAnchor="middle">{formatTraceNumber(tick / unitScale, locale)}</text>
          </g>
        ))}
        <text className="measurement-axis-label" x={left} y={12}>{axis}</text>
        <text className="measurement-axis-label" x={(left + right) / 2} y={290} textAnchor="middle">{t('Frequency ({unit})', { unit })}</text>
        {series.map((item, index) => (
          <path className={`touchstone-line trace-${index}`} key={index} d={plotPath(item, mode, x, y)} />
        ))}
      </svg>
      {series.length > 1 && (
        <figcaption className="measurement-legend">
          {series.map(({ label }, index) => (
            <span key={index}><span className={`measurement-swatch trace-${index}`} aria-hidden="true" />{label}</span>
          ))}
        </figcaption>
      )}
    </figure>
  )
})

function DataTable({ values, frequencies, mode, parameter, label }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const [page, setPage] = useState(0)
  const pages = Math.ceil(frequencies.length / WINDOW_SIZE)
  const currentPage = Math.min(page, pages - 1)
  const start = currentPage * WINDOW_SIZE
  const [unit, scale] = frequencyUnit(frequencies.at(-1))

  return (
    <details className="measurement-table">
      <summary>{t('{label} ({count} points)', { label, count: frequencies.length.toLocaleString(locale) })}</summary>
      <table>
        <caption className="sr-only">{label} · {parameter}</caption>
        <thead>
          <tr><th scope="col">{t('Frequency ({unit})', { unit })}</th><th scope="col">{parameter} ({mode === 'db' ? 'dB' : '°'})</th></tr>
        </thead>
        <tbody>
          {frequencies.slice(start, start + WINDOW_SIZE).map((frequency, index) => (
            <tr key={frequency}>
              <th scope="row">{formatTraceNumber(frequency / scale, locale, 12)}</th>
              <td>{formatTraceNumber(values[start + index], locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="touchstone-toolbar touchstone-pagination" role="group" aria-label={t('Data page controls')}>
          <button type="button" className="al-btn ghost sm" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0}>{t('Previous')}</button>
          <span aria-live="polite">{t('Page {current} of {total}', {
            current: (currentPage + 1).toLocaleString(locale), total: pages.toLocaleString(locale),
          })}</span>
          <button type="button" className="al-btn ghost sm" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pages - 1}>{t('Next')}</button>
        </div>
      )}
    </details>
  )
}

export const TouchstoneTable = memo(function TouchstoneTable({ series, mode, parameter }) {
  const t = useTranslator(measurementsTr)
  return series.map(({ label, frequencyHz, trace }, index) => (
    <DataTable key={`${index}-${label}`} label={series.length === 1 ? t('View data points') : label}
      values={trace[mode]} frequencies={frequencyHz} mode={mode} parameter={parameter} />
  ))
})
