import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, Download, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import { TouchstonePlot } from '../measurements/TouchstoneResults'
import { parseResistance, RESISTANCE_KEYS, validAttenuatorInputs } from './attenuatorProject'
import { tPadToleranceCorners } from './resistorToleranceStudy'
import '../measurements/Measurements.css'
import './WiredRFWorkspace.css'

type Pair = [number, number]
type Mode = 'transmission' | 'reflection' | 'phase'
type WiredResult = {
  model_id: 'wired-rf-chain-v1'
  solver_version: string
  reference_ohm: 50
  coax_mesh: '2mm'
  resistors_ohm: [number, number, number]
  tolerance_pct: number
  frequency_hz: number[]
  pad_s: [number, number, number, number]
  s11: Pair[]
  s21: Pair[]
  s12: Pair[]
  s22: Pair[]
  s21_min_db: number[]
  s21_max_db: number[]
}
const INITIAL = { left_ohm: '16.61', shunt_ohm: '66.93', right_ohm: '16.61' }
const LABELS = { left_ohm: 'R1 · Series (Ω)', shunt_ohm: 'R3 · Shunt (Ω)', right_ohm: 'R2 · Series (Ω)' }
const MODES = [['transmission', 'S21 magnitude'], ['phase', 'S21 phase'], ['reflection', 'S11 magnitude']] as const

const wiredTr = {
  'Wired RF chain': 'Kablolu RF zinciri',
  'A fixed 50 Ω coax segment feeds a resistive T attenuator. Edit the three resistors and their shared tolerance.':
    'Sabit 50 Ω koaksiyel hat, dirençli T zayıflatıcıya bağlanıyor. Üç direnci ve ortak toleransı düzenleyebilirsin.',
  'R1 · Series (Ω)': 'R1 · Seri (Ω)',
  'R3 · Shunt (Ω)': 'R3 · Paralel (Ω)',
  'R2 · Series (Ω)': 'R2 · Seri (Ω)',
  'Tolerance (%)': 'Tolerans (%)',
  'Enter a tolerance of 0–5%. Keep every resistor, including its tolerance limits, between 0.01 Ω and 100 kΩ.':
    'Toleransı %0–5 aralığında girin. Tolerans sınırları dahil her direnç 0,01 Ω ile 100 kΩ arasında olmalı.',
  'Run RF chain': 'RF zincirini çalıştır',
  'Running RF chain…': 'RF zinciri çalışıyor…',
  'The RF chain calculation could not be completed.': 'RF zinciri hesaplanamadı.',
  'Circuit schematic': 'Devre şeması',
  'Port 1, fixed 50 Ω coax, series R1 and R2, shunt R3 at their junction, and Port 2.':
    'Port 1, sabit 50 Ω koaksiyel hat, seri R1 ve R2, bağlantı noktasında paralel R3 ve Port 2.',
  'Two-port response': 'İki portlu devre yanıtı',
  'Coax + T-pad': 'Koaksiyel + T zayıflatıcı',
  'T-pad alone': 'Tek başına T zayıflatıcı',
  'Tolerance lower bound': 'Tolerans alt sınırı',
  'Tolerance upper bound': 'Tolerans üst sınırı',
  'Trace selection': 'Eğri seçimi',
  'S21 magnitude': 'S21 genliği',
  'S21 phase': 'S21 fazı',
  'S11 magnitude': 'S11 genliği',
  'S21 magnitude over frequency': 'Frekansa göre S21 genliği',
  'S21 phase over frequency': 'Frekansa göre S21 fazı',
  'S11 magnitude over frequency': 'Frekansa göre S11 genliği',
  'Download CSV': 'CSV indir',
  'Run the chain to compare the combined network and the circuit alone.':
    'Birleşik zinciri ve tek başına devreyi karşılaştırmak için çalıştırın.',
  'Rust joins the coaxial field solver’s two-port result with the ideal resistor network at the shared 50 Ω reference.':
    'Rust, koaksiyel alan çözücüsünün iki portlu sonucunu ideal direnç devresiyle ortak 50 Ω referansında birleştirir.',
  'Tolerance cases': 'Tolerans kombinasyonları',
  'Nominal S21 at 750 MHz': '750 MHz’de nominal S21',
  'S21 range at 750 MHz': '750 MHz’de S21 aralığı',
}

const toDb = (real: number, imaginary: number) => {
  const magnitude = Math.hypot(real, imaginary)
  return magnitude > 0 ? 20 * Math.log10(magnitude) : null
}

function phaseDegrees(points: Pair[]) {
  let previous = 0
  return points.map(([re, im]) => {
    if (!re && !im) return null
    const degrees = Math.atan2(im, re) * 180 / Math.PI
    const unwrapped = degrees + 360 * Math.round((previous - degrees) / 360)
    previous = unwrapped
    return unwrapped
  })
}

function exportCsv(result: WiredResult) {
  const columns = ['solver_version', 'model_id', 'coax_mesh', 'reference_ohm', 'left_ohm', 'shunt_ohm', 'right_ohm',
    'tolerance_pct', 'frequency_hz', 's11_re', 's11_im', 's21_re', 's21_im', 's12_re', 's12_im', 's22_re', 's22_im', 's21_min_db', 's21_max_db']
  const rows = result.frequency_hz.map((hz, i) => [result.solver_version, result.model_id, result.coax_mesh, result.reference_ohm,
    ...result.resistors_ohm, result.tolerance_pct, hz, ...result.s11[i], ...result.s21[i], ...result.s12[i], ...result.s22[i],
    result.s21_min_db[i], result.s21_max_db[i]].join(','))
  const url = URL.createObjectURL(new Blob([[columns.join(','), ...rows].join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'antennalab-wired-rf.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function CircuitSchematic() {
  const t = useTranslator(wiredTr)
  return <figure className="wired-schematic">
    <svg viewBox="0 0 560 135" role="img" aria-label={t('Port 1, fixed 50 Ω coax, series R1 and R2, shunt R3 at their junction, and Port 2.')}>
      <path d="M42 43H88 M220 43H255 M305 43H357 M407 43H518 M331 43V67 M331 96V112 M316 112H346 M321 118H341 M326 124H336"/>
      <rect x="88" y="28" width="132" height="30" rx="5" className="wired-coax-symbol"/>
      <rect x="255" y="34" width="50" height="18" rx="3"/>
      <rect x="357" y="34" width="50" height="18" rx="3"/>
      <rect x="321" y="67" width="20" height="29" rx="3"/>
      <circle cx="42" cy="43" r="5"/><circle cx="518" cy="43" r="5"/>
      <circle cx="331" cy="43" r="4" className="wired-node"/>
      <text x="42" y="28" textAnchor="middle">P1</text>
      <text x="154" y="47" textAnchor="middle">50 Ω · 240 mm</text>
      <text x="280" y="28" textAnchor="middle">R1</text>
      <text x="382" y="28" textAnchor="middle">R2</text>
      <text x="353" y="85">R3</text>
      <text x="518" y="28" textAnchor="middle">P2</text>
    </svg>
  </figure>
}

export default function WiredRFWorkspace() {
  const t = useTranslator(wiredTr)
  const { locale } = useLanguage()
  const id = useId()
  const active = useRef<AbortController | null>(null)
  const [values, setValues] = useState(INITIAL)
  const [tolerance, setTolerance] = useState('1')
  const [mode, setMode] = useState<Mode>('transmission')
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState(false)
  const [result, setResult] = useState<WiredResult | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  const resistors = {
    left_ohm: parseResistance(values.left_ohm), shunt_ohm: parseResistance(values.shunt_ohm),
    right_ohm: parseResistance(values.right_ohm),
  }
  const percent = tolerance.trim() ? Number(tolerance.replace(',', '.')) : NaN
  const inputs = validAttenuatorInputs(resistors) && tPadToleranceCorners(resistors, percent)
    ? { ...resistors, tolerance_pct: percent } : null

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inputs || active.current) return
    const request = new AbortController()
    active.current = request
    setRunning(true)
    setFailed(false)
    try {
      const response = await fetch(API + '/api/simulations/wired-rf-study', {
        method: 'POST', cache: 'no-store', signal: request.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inputs),
      })
      if (!response.ok) throw new Error('Invalid RF chain response.')
      const next: WiredResult = await response.json()
      if (next.model_id !== 'wired-rf-chain-v1' || next.frequency_hz.length !== 91) throw new Error('Unexpected RF chain.')
      if (!request.signal.aborted) setResult(next)
    } catch {
      if (!request.signal.aborted) setFailed(true)
    } finally {
      active.current = null
      if (!request.signal.aborted) setRunning(false)
    }
  }

  function resetResult() {
    setResult(null)
    setFailed(false)
  }

  const phase = mode === 'phase'
  const reflection = mode === 'reflection'
  const axis = phase ? 'phaseDeg' : 'db'
  const print = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const formatDb = (value: number | null) => value === null ? '—' : print.format(value) + ' dB'
  function seriesFor(study: WiredResult) {
    const frequencyHz = study.frequency_hz
    const values = reflection ? study.s11 : study.s21
    const pad = reflection ? study.pad_s[0] : study.pad_s[1]
    const trace = (data: (number | null)[]) => ({ [axis]: data })
    const primary = [
      { label: t('Coax + T-pad'), frequencyHz, trace: trace(phase ? phaseDegrees(values) : values.map(([re, im]) => toDb(re, im))) },
      { label: t('T-pad alone'), frequencyHz, trace: trace(frequencyHz.map(() => phase ? 0 : toDb(pad, 0))) },
    ]
    if (mode !== 'transmission' || !study.tolerance_pct) return primary
    return [...primary, { label: t('Tolerance lower bound'), frequencyHz, trace: trace(study.s21_min_db) },
      { label: t('Tolerance upper bound'), frequencyHz, trace: trace(study.s21_max_db) }]
  }

  return <div className="simulation-layout coax-layout">
    <section className="al-panel simulation-model" aria-labelledby={id + '-model'}>
      <h2 id={id + '-model'}>{t('Wired RF chain')}</h2>
      <p className="ds-body">{t('A fixed 50 Ω coax segment feeds a resistive T attenuator. Edit the three resistors and their shared tolerance.')}</p>
      <form className="wired-fields" onSubmit={run}>
        {RESISTANCE_KEYS.map((key) => <label className="al-field" key={key}>
          <span>{t(LABELS[key])}</span>
          <span className="al-input"><input value={values[key]} inputMode="decimal" disabled={running}
            onChange={(event) => { setValues({ ...values, [key]: event.currentTarget.value }); resetResult() }} /></span>
        </label>)}
        <label className="al-field">
          <span>{t('Tolerance (%)')}</span>
          <span className="al-input"><input value={tolerance} inputMode="decimal" disabled={running}
            onChange={(event) => { setTolerance(event.currentTarget.value); resetResult() }} /></span>
        </label>
        {!inputs && <p className="al-error" role="alert">
          {t('Enter a tolerance of 0–5%. Keep every resistor, including its tolerance limits, between 0.01 Ω and 100 kΩ.')}
        </p>}
        <div className="al-actions simulation-actions">
          <button className="al-btn primary" disabled={!inputs || running} type="submit">
            <Play size={16} aria-hidden="true" /> {t('Run RF chain')}
          </button>
        </div>
      </form>
      {running && <p className="coax-status" role="status">{t('Running RF chain…')}</p>}
      {failed && <p className="al-error" role="alert">{t('The RF chain calculation could not be completed.')}</p>}
    </section>
    <div className="wired-stack">
      <section className="al-viz-card simulation-result" aria-labelledby={id + '-circuit'}>
        <h2 id={id + '-circuit'} className="al-panel-head">{t('Circuit schematic')}</h2>
        <CircuitSchematic />
        <p className="coax-convergence-scope">{t('Rust joins the coaxial field solver’s two-port result with the ideal resistor network at the shared 50 Ω reference.')}</p>
      </section>
      <section className="al-viz-card simulation-result wired-response" aria-labelledby={id + '-results'}>
        <div className="simulation-result-header">
          <h2 id={id + '-results'} className="al-panel-head"><Activity size={17} aria-hidden="true" /> {t('Two-port response')}</h2>
          {result && <button className="al-btn ghost sm" type="button" onClick={() => exportCsv(result)}>
            <Download size={15} aria-hidden="true" /> {t('Download CSV')}
          </button>}
        </div>
        {result ? <>
          <div className="al-chips coax-controls" role="group" aria-label={t('Trace selection')}>
            {MODES.map(([key, label]) => <button key={key} type="button"
              className={'al-chip' + (mode === key ? ' on' : '')} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {t(label)}
            </button>)}
          </div>
          <TouchstonePlot series={seriesFor(result)} mode={axis} parameter={reflection ? 'S11' : 'S21'}
            plotLabel={t(phase ? 'S21 phase over frequency' : reflection ? 'S11 magnitude over frequency' : 'S21 magnitude over frequency')} />
          <dl className="simulation-metrics">
            <div><dt>{t('Nominal S21 at 750 MHz')}</dt><dd>{formatDb(toDb(...result.s21[45]))}</dd></div>
            <div><dt>{t('S21 range at 750 MHz')}</dt>
              <dd>{formatDb(result.s21_min_db[45])} … {formatDb(result.s21_max_db[45])}</dd></div>
            <div><dt>{t('Tolerance cases')}</dt><dd>{result.tolerance_pct > 0 ? 8 : 1}</dd></div>
          </dl>
        </> : <p className="simulation-empty">{t('Run the chain to compare the combined network and the circuit alone.')}</p>}
      </section>
    </div>
  </div>
}
