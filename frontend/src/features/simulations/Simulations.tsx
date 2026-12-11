import { useEffect, useRef, useState } from 'react'
import { Activity, Download, FlaskConical, LoaderCircle, Play, RefreshCw, Square } from 'lucide-react'
import ThemeSwitch from '../../ThemeSwitch'
import BrandMark from '../../shared/BrandMark'
import LanguageSwitch from '../../shared/LanguageSwitch'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import { WorkspaceLinks } from '../../workspaces'
import AttenuatorWorkspace from './AttenuatorWorkspace'
import AttenuatorComparison from './AttenuatorComparison'
import CoaxWorkspace from './CoaxWorkspace'
import CoaxLoadWorkspace from './CoaxLoadWorkspace'
import CavityWorkspace from './CavityWorkspace'
import CavityWorkbench from './CavityWorkbench'
import WiredRFWorkspace from './WiredRFWorkspace'
import SimulationTraceChart, { valueFormatter } from './SimulationTraceChart'
import '../../Calculator.css'
import './Simulations.css'

type SimulationAction = 'run' | 'cancel'
type JobState = 'running' | 'cancelling' | 'completed' | 'failed' | 'cancelled'
type JobError = 'solver_failed' | 'invalid_output' | 'timed_out'

type SimulationResult = {
  time_ns: number[]
  electric_field: number[]
  reference_field: number[]
  max_error_v_per_m: number
  solver_version: string
  elapsed_seconds: number
}

type SimulationJob = {
  state: JobState
  error: JobError | null
  result: SimulationResult | null
}

type SimulationStatus = {
  available: boolean
  job: SimulationJob | null
}

const SIMULATION_MODEL_ID = 'parallel-plate-tem-v1'
const CSV_COLUMNS = [
  'model_id',
  'solver_version',
  'time_ns',
  'e_y_v_per_m',
  'reference_e_y_v_per_m',
  'absolute_error_v_per_m',
]

const simulationsTr = {
  'AntennaLab home': 'AntennaLab ana sayfa',
  Simulations: 'Simülasyonlar',
  'Parallel Plate Waveguide': 'Paralel Plakalı Dalga Kılavuzu',
  'Resistive T-pad': 'Dirençli T zayıflatıcı',
  '50 Ω Coaxial Through-Line': '50 Ω Koaksiyel Hat',
  '75 Ω Coaxial Load': '75 Ω Koaksiyel Yük',
  'Closed cavity': 'Kapalı rezonatör',
  '3D Workbench': '3B Tasarım',
  'Wired RF chain': 'Kablolu RF zinciri',
  'Simulation model': 'Simülasyon modeli',
  'Built-in AntennaLab FDTD': 'Yerleşik AntennaLab FDTD',
  'Track a Gaussian pulse in a fixed, one-dimensional TEM model of a vacuum waveguide. The electric field is sampled at one point.':
    'Vakumlu dalga kılavuzunun sabit, bir boyutlu TEM modelinde bir Gauss darbesini izleyin. Elektrik alan tek noktada örneklenir.',
  'Run simulation': 'Simülasyonu çalıştır',
  'Starting…': 'Başlatılıyor…',
  'Cancel': 'İptal et',
  'Check again': 'Tekrar kontrol et',
  'Checking built-in solver…': 'Yerleşik çözücü kontrol ediliyor…',
  'Could not check the built-in solver': 'Yerleşik çözücünün durumu alınamadı',
  'Built-in solver unavailable': 'Yerleşik çözücü kullanılamıyor',
  'Ready to run locally': 'Yerelde çalıştırmaya hazır',
  'Simulation running…': 'Simülasyon çalışıyor…',
  'Cancelling simulation…': 'Simülasyon iptal ediliyor…',
  'Simulation completed': 'Simülasyon tamamlandı',
  'Simulation failed': 'Simülasyon başarısız oldu',
  'Simulation cancelled': 'Simülasyon iptal edildi',
  'Could not refresh the solver status.': 'Çözücünün durumu güncellenemedi.',
  'The start request failed.': 'Başlatma isteği başarısız oldu.',
  'The cancel request failed.': 'İptal isteği başarısız oldu.',
  'The built-in solver could not complete the simulation.': 'Yerleşik çözücü simülasyonu tamamlayamadı.',
  'The solver did not return a valid trace.': 'Çözücü geçerli bir elektrik alan eğrisi üretmedi.',
  'The simulation exceeded its time limit.': 'Simülasyon süre sınırını aştı.',
  'Electric field over time': 'Zamana göre elektrik alan',
  'Time (ns)': 'Zaman (ns)',
  'Analytical reference': 'Analitik referans',
  'Max. absolute error': 'En büyük mutlak hata',
  'Solver version': 'Çözücü sürümü',
  'Run time': 'Çalışma süresi',
  Samples: 'Örnek sayısı',
  'Download CSV': 'CSV indir',
  'Run the model to see an electric field trace here.': 'Elektrik alan eğrisini görmek için modeli çalıştırın.',
  'The trace will appear when the simulation completes.': 'Simülasyon tamamlandığında eğri burada görünecek.',
}

const jobLabels: Record<JobState, string> = {
  running: 'Simulation running…',
  cancelling: 'Cancelling simulation…',
  completed: 'Simulation completed',
  failed: 'Simulation failed',
  cancelled: 'Simulation cancelled',
}

const jobErrors: Record<JobError, string> = {
  solver_failed: 'The built-in solver could not complete the simulation.',
  invalid_output: 'The solver did not return a valid trace.',
  timed_out: 'The simulation exceeded its time limit.',
}

function isActive(job?: SimulationJob | null) {
  return job?.state === 'running' || job?.state === 'cancelling'
}

function simulationRequest(action: 'status', signal: AbortSignal): Promise<SimulationStatus>
function simulationRequest(action: SimulationAction, signal: AbortSignal): Promise<SimulationJob>
async function simulationRequest(action: 'status' | SimulationAction, signal: AbortSignal): Promise<SimulationStatus | SimulationJob> {
  const options: RequestInit = { signal, cache: 'no-store' }
  if (action !== 'status') {
    options.method = 'POST'
    options.headers = { 'Content-Type': 'application/json' }
    options.body = '{}'
  }
  const response = await fetch(`${API}/api/simulations/${action}`, options)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

function useSimulationJob() {
  const [status, setStatus] = useState<SimulationStatus | null>(null)
  const [pending, setPending] = useState<SimulationAction | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [actionFailed, setActionFailed] = useState<SimulationAction | null>(null)
  const [refresh, setRefresh] = useState(0)
  const actionRequest = useRef<AbortController | null>(null)
  const statusRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    if (pending) return
    const request = new AbortController()
    statusRequest.current = request
    let timer: number | undefined

    async function readStatus() {
      try {
        const next = await simulationRequest('status', request.signal)
        if (request.signal.aborted || actionRequest.current) return
        setStatus(next)
        setStatusFailed(false)
        if (isActive(next.job)) timer = window.setTimeout(readStatus, 1000)
      } catch {
        if (request.signal.aborted || actionRequest.current) return
        setStatusFailed(true)
        timer = window.setTimeout(readStatus, 2000)
      }
    }

    readStatus()
    return () => {
      request.abort()
      window.clearTimeout(timer)
    }
  }, [pending, refresh])

  useEffect(() => () => actionRequest.current?.abort(), [])

  async function changeJob(action: SimulationAction) {
    if (actionRequest.current) return
    const request = new AbortController()
    actionRequest.current = request
    statusRequest.current?.abort()
    setPending(action)
    setActionFailed(null)
    try {
      const job = await simulationRequest(action, request.signal)
      if (!request.signal.aborted) {
        setStatus((previous) => previous ? { ...previous, job } : previous)
      }
    } catch {
      if (!request.signal.aborted) setActionFailed(action)
    } finally {
      actionRequest.current = null
      if (!request.signal.aborted) {
        setPending(null)
        setRefresh((value) => value + 1)
      }
    }
  }

  return { status, pending, statusFailed, actionFailed, changeJob, refreshStatus: () => setRefresh((value) => value + 1) }
}

function validTrace(result: SimulationResult | null): result is SimulationResult {
  if (!result) return false
  const { time_ns: time, electric_field: field, reference_field: reference } = result
  if (!Array.isArray(time) || !Array.isArray(field) || !Array.isArray(reference)) return false
  return time.length >= 2 && field.length === time.length
    && reference.length === time.length
    && time.every((value, index) => Number.isFinite(value) && (index === 0 || value > time[index - 1]))
    && field.every(Number.isFinite)
    && reference.every(Number.isFinite)
    && typeof result.solver_version === 'string'
    && Number.isFinite(result.elapsed_seconds) && result.elapsed_seconds >= 0
    && Number.isFinite(result.max_error_v_per_m) && result.max_error_v_per_m >= 0
}

function downloadSimulationCsv(result: SimulationResult) {
  const version = `"${result.solver_version.replaceAll('"', '""')}"`
  const rows = [CSV_COLUMNS.join(',')]
  for (const [index, time] of result.time_ns.entries()) {
    const field = result.electric_field[index]
    const reference = result.reference_field[index]
    rows.push([SIMULATION_MODEL_ID, version, time, field, reference, Math.abs(field - reference)].join(','))
  }
  const file = new Blob([rows.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `${SIMULATION_MODEL_ID}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ResultPanel({ result, running }: { result: SimulationResult | null, running: boolean }) {
  const { locale } = useLanguage()
  const t = useTranslator(simulationsTr)
  const seconds = result?.elapsed_seconds ?? 0
  const milliseconds = seconds < 1
  const runTime = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: milliseconds ? 'millisecond' : 'second',
    unitDisplay: 'short',
    maximumFractionDigits: 2,
  }).format(milliseconds ? seconds * 1000 : seconds)
  return (
    <section className="al-viz-card simulation-result" aria-labelledby="simulation-result-heading">
      <div className="simulation-result-header">
        <h2 className="al-panel-head" id="simulation-result-heading">
          <Activity size={17} aria-hidden="true" /> {t('Electric field over time')}
        </h2>
        {result && (
          <button className="al-btn ghost sm" type="button" onClick={() => downloadSimulationCsv(result)}>
            <Download size={15} aria-hidden="true" /> {t('Download CSV')}
          </button>
        )}
      </div>
      {result ? (
        <>
          <SimulationTraceChart time={result.time_ns} field={result.electric_field} reference={result.reference_field}
            title={t('Electric field over time')} timeLabel={t('Time (ns)')} valueLabel="Eᵧ (V/m)"
            fieldLabel={t('Built-in AntennaLab FDTD')} referenceLabel={t('Analytical reference')} />
          <dl className="simulation-metrics">
            <div>
              <dt>{t('Max. absolute error')}</dt>
              <dd>{valueFormatter(locale)(result.max_error_v_per_m)} V/m</dd>
            </div>
            <div><dt>{t('Solver version')}</dt><dd>{result.solver_version}</dd></div>
            <div>
              <dt>{t('Run time')}</dt>
              <dd>{runTime}</dd>
            </div>
            <div><dt>{t('Samples')}</dt><dd>{result.time_ns.length.toLocaleString(locale)}</dd></div>
          </dl>
        </>
      ) : (
        <p className="simulation-empty">
          {t(running
            ? 'The trace will appear when the simulation completes.'
            : 'Run the model to see an electric field trace here.')}
        </p>
      )}
    </section>
  )
}

function WaveguideWorkspace() {
  const t = useTranslator(simulationsTr)
  const { status, pending, statusFailed, actionFailed, changeJob, refreshStatus } = useSimulationJob()
  const job = status?.job
  const running = isActive(job) || Boolean(pending)
  const completed = job?.state === 'completed' && !running
  const result = completed && validTrace(job.result) ? job.result : null
  let error: string | null = null
  if (completed && !result) error = jobErrors.invalid_output
  else if (job?.state === 'failed' && !running) error = (job.error && jobErrors[job.error]) || jobErrors.solver_failed
  const showRefresh = statusFailed || status?.available === false

  let statusLabel = 'Checking built-in solver…'
  if (pending === 'run') statusLabel = 'Starting…'
  else if (pending === 'cancel') statusLabel = 'Cancelling simulation…'
  else if (status?.available === false) statusLabel = 'Built-in solver unavailable'
  else if (completed && !result) statusLabel = 'Simulation failed'
  else if (job) statusLabel = jobLabels[job.state]
  else if (status?.available) statusLabel = 'Ready to run locally'
  else if (statusFailed) statusLabel = 'Could not check the built-in solver'

  return (
    <div className="simulation-layout">
          <section className="al-panel simulation-model" aria-labelledby="simulation-model-heading">
            <p className="simulation-model-type"><FlaskConical size={16} aria-hidden="true" /> {t('Built-in AntennaLab FDTD')}</p>
            <h2 id="simulation-model-heading">{t('Parallel Plate Waveguide')}</h2>
            <p className="ds-body">
              {t('Track a Gaussian pulse in a fixed, one-dimensional TEM model of a vacuum waveguide. The electric field is sampled at one point.')}
            </p>
            <div className="al-actions simulation-actions">
              <button className="al-btn primary" type="button" disabled={!status?.available || running}
                onClick={() => changeJob('run')}>
                <Play size={16} aria-hidden="true" /> {t('Run simulation')}
              </button>
              {running && (
                <button className="al-btn ghost" type="button" disabled={job?.state !== 'running' || Boolean(pending)}
                  onClick={() => changeJob('cancel')}>
                  <Square size={15} aria-hidden="true" /> {t('Cancel')}
                </button>
              )}
            </div>
            <div className="simulation-status">
              <p role="status">
                {running && <LoaderCircle className="al-spin" size={16} aria-hidden="true" />}
                {t(statusLabel)}
              </p>
              {statusFailed && status && <p>{t('Could not refresh the solver status.')}</p>}
              {showRefresh && (
                <button className="al-btn ghost sm" type="button" onClick={refreshStatus}>
                  <RefreshCw size={14} aria-hidden="true" /> {t('Check again')}
                </button>
              )}
            </div>
            {actionFailed && (
              <p className="al-error" role="alert">{t(actionFailed === 'run' ? 'The start request failed.' : 'The cancel request failed.')}</p>
            )}
            {error && <p className="al-error" role="alert">{t(error)}</p>}
          </section>
      <ResultPanel result={result} running={running} />
    </div>
  )
}

export default function Simulations() {
  const t = useTranslator(simulationsTr)
  const [model, setModel] = useState('waveguide')

  return (
    <div className="al-app">
      <header className="al-header">
        <a className="al-brand-link" href="#/" aria-label={t('AntennaLab home')}>
          <BrandMark />
          <div>
            <div className="al-word">Antenna<b>Lab</b></div>
            <div className="al-tagline">{t('Simulations')}</div>
          </div>
        </a>
        <div className="al-header-meta">
          <WorkspaceLinks current="simulations" className="al-back" />
          <ThemeSwitch />
          <LanguageSwitch />
        </div>
      </header>
      <main className="simulation-workspace">
        <h1 className="ds-h1">{t('Simulations')}</h1>
        <div className="al-actions simulation-model-switch" role="group" aria-label={t('Simulation model')}>
          {[
            ['waveguide', 'Parallel Plate Waveguide'],
            ['attenuator', 'Resistive T-pad'],
            ['coax', '50 Ω Coaxial Through-Line'],
            ['coax-load', '75 Ω Coaxial Load'],
            ['cavity', 'Closed cavity'],
            ['cavity-workbench', '3D Workbench'],
            ['wired-rf', 'Wired RF chain'],
          ].map(([key, label]) => (
            <button key={key} type="button" className={`al-btn ${model === key ? 'primary' : 'ghost'}`}
              aria-pressed={model === key} onClick={() => setModel(key)}>{t(label)}</button>
          ))}
        </div>
        <div hidden={model !== 'waveguide'}><WaveguideWorkspace /></div>
        <div hidden={model !== 'attenuator'}><AttenuatorWorkspace Comparison={AttenuatorComparison} /></div>
        <div id="coax-simulation" hidden={model !== 'coax'}><CoaxWorkspace /></div>
        <div id="coax-load-simulation" hidden={model !== 'coax-load'}><CoaxLoadWorkspace /></div>
        <div id="closed-cavity-simulation" hidden={model !== 'cavity'}><CavityWorkspace /></div>
        <div id="cavity-workbench-simulation" hidden={model !== 'cavity-workbench'}><CavityWorkbench /></div>
        <div id="wired-rf-simulation" hidden={model !== 'wired-rf'}><WiredRFWorkspace /></div>
      </main>
    </div>
  )
}
