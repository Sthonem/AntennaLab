import { useEffect, useState } from 'react'
import { Activity, ArrowUpRight, RefreshCw } from 'lucide-react'
import ThemeSwitch from '../../ThemeSwitch'
import BrandMark from '../../shared/BrandMark'
import LanguageSwitch from '../../shared/LanguageSwitch'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import { WorkspaceLinks } from '../../workspaces'
import TouchstoneWorkspace from './TouchstoneWorkspace'
import { measurementsTr } from './tr'
import '../../Calculator.css'
import './Measurements.css'

const TRACES = [
  { key: 's21_db', label: 'S21 · transmission', className: 'transmission' },
  { key: 's11_db', label: 'S11 · reflection', className: 'reflection' },
]

function publishedSourceUrl(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.origin === 'https://www.minicircuits.com' && !url.username && !url.password) {
      return url.href
    }
  } catch {
    // Measured values are still available when a reference link is malformed.
  }
  return null
}

function TraceChart({ example, passbandOnly }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const { start, end } = example.band_mhz
  const frequencies = example.frequency_mhz
  const indices = frequencies.map((_, index) => index).filter((index) => (
    !passbandOnly || (frequencies[index] >= start && frequencies[index] <= end)
  ))
  const left = 48, top = 16, right = 454, bottom = 182
  const low = passbandOnly ? start : frequencies[0]
  const high = passbandOnly ? end : frequencies.at(-1)
  const minimum = Math.min(...TRACES.flatMap(({ key }) => indices.map((index) => example[key][index])))
  const yMin = Math.min(-10, Math.floor(minimum / 10) * 10)
  const x = (value) => left + ((value - low) / (high - low)) * (right - left)
  const y = (value) => bottom - ((value - yMin) / -yMin) * (bottom - top)
  const xStep = passbandOnly ? 50 : 100
  const firstTick = Math.ceil(low / xStep) * xStep
  const xTicks = Array.from({ length: Math.floor((high - firstTick) / xStep) + 1 }, (_, i) => firstTick + i * xStep)
  const yTicks = Array.from({ length: 1 - yMin / 10 }, (_, i) => -i * 10)

  return (
    <figure className="measurement-figure">
      <svg viewBox="0 0 476 224" role="img" aria-label={t(passbandOnly
        ? 'Transmission and reflection across the published passband'
        : 'Transmission and reflection across the example frequency sweep')}>
        <rect className="measurement-plot-bg" x={left} y={top} width={right - left} height={bottom - top} />
        <rect className="measurement-plot-band" x={x(start)} y={top} width={x(end) - x(start)} height={bottom - top} />
        {yTicks.map((tick) => (
          <g key={tick}>
            <line className="measurement-grid-line" x1={left} x2={right} y1={y(tick)} y2={y(tick)} />
            <text className="measurement-axis-label" x={left - 7} y={y(tick) + 4} textAnchor="end">{tick.toLocaleString(locale)}</text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={tick}>
            <line className="measurement-grid-line" x1={x(tick)} x2={x(tick)} y1={top} y2={bottom} />
            <text className="measurement-axis-label" x={x(tick)} y={bottom + 16} textAnchor="middle">{tick.toLocaleString(locale)}</text>
          </g>
        ))}
        <text className="measurement-axis-label" x={top} y={12}>dB</text>
        <text className="measurement-axis-label" x={(left + right) / 2} y={218} textAnchor="middle">{t('Frequency ({unit})', { unit: 'MHz' })}</text>
        {TRACES.map(({ key, className }) => {
          const points = indices.map((index) => [x(frequencies[index]), y(example[key][index])])
          return (
            <g className={`measurement-series ${className}`} key={key}>
              <polyline points={points.map((point) => point.join(',')).join(' ')} />
              {points.map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r={2.6} />)}
            </g>
          )
        })}
      </svg>
      <figcaption className="measurement-legend">
        {TRACES.map(({ key, label, className }) => (
          <span key={key}><span className={`measurement-swatch ${className}`} aria-hidden="true" />{t(label)}</span>
        ))}
        <span><span className="measurement-swatch band" aria-hidden="true" />{t('Published passband')}</span>
      </figcaption>
    </figure>
  )
}

function MeasurementData({ example }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const [passbandOnly, setPassbandOnly] = useState(false)
  const { start, end } = example.band_mhz
  const frequencies = example.frequency_mhz
  const inBand = example.s21_db.filter((_, index) => frequencies[index] >= start && frequencies[index] <= end)
  const db = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const inBandRange = t('{low} to {high} dB', { low: db.format(Math.min(...inBand)), high: db.format(Math.max(...inBand)) })
  const sourceUrl = publishedSourceUrl(example.source?.url)

  return (
    <>
      <div className="measurement-heading">
        <div>
          <h1>{example.title}</h1>
          <p>{t(example.description)}</p>
        </div>
        {sourceUrl && (
          <a className="al-back" href={sourceUrl} target="_blank" rel="noreferrer">
            {t(example.source.label)} <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        )}
      </div>
      <dl className="measurement-readouts">
        <div><dt>{t('Frequency sweep')}</dt><dd>{frequencies[0].toLocaleString(locale)}–{frequencies.at(-1).toLocaleString(locale)} MHz</dd></div>
        <div><dt>{t('Published passband')}</dt><dd>{start.toLocaleString(locale)}–{end.toLocaleString(locale)} MHz</dd></div>
        <div><dt>{t('S21 inside passband')}</dt><dd>{inBandRange}</dd></div>
      </dl>
      <section className="al-viz-card" aria-labelledby="trace-heading">
        <div className="measurement-card-head">
          <h2 id="trace-heading">{t('Frequency response')}</h2>
          <div className="al-chips" role="group" aria-label={t('Frequency range')}>
            <button type="button" className={`al-chip${passbandOnly ? '' : ' on'}`}
              aria-pressed={!passbandOnly} onClick={() => setPassbandOnly(false)}>{t('Full sweep')}</button>
            <button type="button" className={`al-chip${passbandOnly ? ' on' : ''}`}
              aria-pressed={passbandOnly} onClick={() => setPassbandOnly(true)}>{t('Passband')}</button>
          </div>
        </div>
        <TraceChart example={example} passbandOnly={passbandOnly} />
        <details className="measurement-table">
          <summary>{t('View data points ({count})', { count: frequencies.length.toLocaleString(locale) })}</summary>
          <table>
            <caption className="sr-only">{t('Published example frequency response')}</caption>
            <thead><tr><th scope="col">{t('Frequency ({unit})', { unit: 'MHz' })}</th><th scope="col">S21 (dB)</th><th scope="col">S11 (dB)</th></tr></thead>
            <tbody>
              {frequencies.map((frequency, index) => (
                <tr key={frequency}>
                  <th scope="row">{frequency.toLocaleString(locale)}</th>
                  <td>{db.format(example.s21_db[index])}</td>
                  <td>{db.format(example.s11_db[index])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
    </>
  )
}

export default function Measurements() {
  const t = useTranslator(measurementsTr)
  const [view, setView] = useState('example')
  const [example, setExample] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    setFailed(false)
    fetch(`${API}/api/measurements/example`, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((payload) => { if (!request.signal.aborted) setExample(payload) })
      .catch(() => { if (!request.signal.aborted) setFailed(true) })
    return () => request.abort()
  }, [attempt])

  return (
    <div className="al-app">
      <header className="al-header">
        <a className="al-brand-link" href="#/" aria-label={t('AntennaLab home')}>
          <BrandMark />
          <div>
            <div className="al-word">Antenna<b>Lab</b></div>
            <div className="al-tagline">{t('RF measurements')}</div>
          </div>
        </a>
        <div className="al-header-meta">
          <WorkspaceLinks current="measurements" className="al-back" />
          <ThemeSwitch />
          <LanguageSwitch />
        </div>
      </header>
      <main className="measurements-workspace">
        <div className="al-chips measurement-view-switch" role="group" aria-label={t('Measurement view')}>
          <button type="button" className={`al-chip${view === 'example' ? ' on' : ''}`}
            aria-pressed={view === 'example'} aria-controls="measurement-example"
            onClick={() => setView('example')}>{t('Published example')}</button>
          <button type="button" className={`al-chip${view === 'touchstone' ? ' on' : ''}`}
            aria-pressed={view === 'touchstone'} aria-controls="measurement-touchstone"
            onClick={() => setView('touchstone')}>{t('Touchstone file')}</button>
        </div>
        <div id="measurement-example" hidden={view !== 'example'}>
          {failed ? (
            <div className="al-error" role="alert">
              <span>{t("Couldn't load the reference measurement.")}</span>
              <button type="button" className="al-btn ghost sm" onClick={() => setAttempt((value) => value + 1)}>
                <RefreshCw size={15} aria-hidden="true" /> {t('Retry')}
              </button>
            </div>
          ) : example ? <MeasurementData example={example} /> : (
            <p className="measurement-loading" role="status"><Activity size={17} aria-hidden="true" /> {t('Loading the reference measurement…')}</p>
          )}
        </div>
        <div id="measurement-touchstone" hidden={view !== 'touchstone'}>
          <TouchstoneWorkspace />
        </div>
      </main>
    </div>
  )
}
