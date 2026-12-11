import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Activity, Box, Download, FileDown, FileUp, FolderOpen, Layers, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import { TouchstonePlot, TouchstoneTable, formatTraceNumber } from '../measurements/TouchstoneResults'
import { MeasurementFileError, TOUCHSTONE_MAX_BYTES } from '../measurements/touchstone'
import { measurementsTr, translateMeasurementError } from '../measurements/tr'
import { compareCoaxReference, parseCoaxReference } from './coaxComparison'
import { buildCoaxConvergence, encodeCoaxConvergenceCsv } from './coaxConvergence'
import { COAX_PARAMETERS, encodeCoaxTouchstone, validCoaxMesh, validCoaxResult } from './coaxProject'
import type { CoaxMesh, CoaxParameter, CoaxResult, ComplexPair } from './coaxProject'
import { compareCoaxFields, validCoaxField } from './coaxField'
import type { CoaxField } from './coaxField'
import {
  COAX_STUDY_MAX_BYTES, EXTERNAL_SOLVERS, decodeCoaxReferenceSource, decodeCoaxStudy, encodeCoaxStudy,
} from './coaxStudyProject'
import type { CoaxReferenceSource, CoaxStudy, ExternalSolver } from './coaxStudyProject'
import CoaxGeometry from './CoaxGeometry'
import CoaxDelay from './CoaxDelay'
import openemsCoax2mm from './references/openems-coax-2mm.s2p?raw'
import openemsCoax4mm from './references/openems-coax-4mm.s2p?raw'
import '../measurements/Measurements.css'

const OPENEMS_REFERENCES = { '2mm': openemsCoax2mm, '4mm': openemsCoax4mm }
const BUNDLED_OPENEMS_VERSION = '0.37.0.post1.dev1+g305df56aa'
type ReferenceSweep = ReturnType<typeof parseCoaxReference>
type CoaxConvergence = ReturnType<typeof buildCoaxConvergence>
type SolverComparison = { source: CoaxReferenceSource; sweep: ReferenceSweep }
type ConvergenceRun = { runs: NonNullable<CoaxStudy['convergence']>; report: CoaxConvergence }

function loadComparison(source: CoaxReferenceSource): SolverComparison {
  return { source, sweep: parseCoaxReference(source.kind === 'external' ? source.filename : 'openems.s2p', source.text) }
}

const coaxTr = {
  ...measurementsTr,
  '50 Ω Coaxial Through-Line': '50 Ω Koaksiyel Hat',
  'Ideal, lossless air-filled line with 240 mm between the two reference planes. The simulation runs locally.':
    'İki referans düzlemi arasında 240 mm olan ideal, kayıpsız hava dolgulu hat. Simülasyon yerel olarak çalışır.',
  'Mesh resolution': 'Ağ çözünürlüğü',
  'Run simulation': 'Simülasyonu çalıştır',
  'Simulation running…': 'Simülasyon çalışıyor…',
  'Simulation completed': 'Simülasyon tamamlandı',
  'Run mesh convergence': 'Ağ yakınsamasını çalıştır',
  'Mesh convergence running…': 'Ağ yakınsaması çalışıyor…',
  'Mesh convergence completed': 'Ağ yakınsaması tamamlandı',
  'The mesh convergence study could not be completed.': 'Ağ yakınsama çalışması tamamlanamadı.',
  'Mesh convergence': 'Ağ yakınsaması',
  'Download convergence CSV': 'Yakınsama CSV dosyasını indir',
  'This TEM study compares the complex S-parameters of the 4 mm and 2 mm meshes. |ΔS| has no unit.':
    'Bu TEM çalışması, 4 mm ve 2 mm ağların karmaşık S parametrelerini karşılaştırır. |ΔS| boyutsuzdur.',
  'Within the 4 mm → 2 mm limit': '4 mm → 2 mm sınırı içinde',
  'Above the 4 mm → 2 mm limit': '4 mm → 2 mm sınırının üstünde',
  'Maximum |ΔS|': 'En büyük |ΔS|',
  '{parameter} at {frequency} MHz': '{frequency} MHz’de {parameter}',
  'Fixed-example limit': 'Bu örneğin sınırı',
  'Frequency points': 'Frekans noktaları',
  'Per-parameter worst cases': 'Parametre başına en büyük farklar',
  'Frequency (MHz)': 'Frekans (MHz)',
  'The coaxial line simulation could not be completed.': 'Koaksiyel hat simülasyonu tamamlanamadı.',
  'Run Rust field solver': 'Rust alan çözücüsünü çalıştır',
  'Rust field solution running…': 'Rust alan çözümü çalışıyor…',
  'Rust field solution completed': 'Rust alan çözümü tamamlandı',
  'The Rust field solution could not be completed.': 'Rust alan çözümü tamamlanamadı.',
  'Rust r–z simulation': 'Rust r–z simülasyonu',
  'Field source': 'Alan kaynağı',
  'Field agreement': 'Alan karşılaştırması',
  'Max. |E| difference': 'En büyük |E| farkı',
  'Normalized RMS error': 'Normalize RMS hatası',
  'Matched field samples': 'Eşleşen alan örnekleri',
  'Open project': 'Projeyi aç',
  'Save project': 'Projeyi kaydet',
  'Save Touchstone': 'Touchstone dosyasını kaydet',
  'Opening project…': 'Proje açılıyor…',
  'Project opened. Run the simulation to view the results.': 'Proje açıldı. Sonuçları görmek için simülasyonu çalıştırın.',
  'Saved results restored.': 'Kaydedilen sonuçlar geri yüklendi.',
  'The project could not be opened.': 'Proje açılamadı.',
  'The project file is too large.': 'Proje dosyası çok büyük.',
  'The project file contains invalid JSON.': 'Proje dosyasındaki JSON geçersiz.',
  'Unsupported coaxial line project.': 'Koaksiyel hat proje biçimi veya sürümü desteklenmiyor.',
  'S-parameters': 'S parametreleri',
  'AntennaLab simulation': 'AntennaLab simülasyonu',
  'Analytical reference': 'Analitik referans',
  'Run the simulation to view magnitude and phase from 300 MHz to 1.2 GHz.':
    '300 MHz–1,2 GHz aralığında genlik ve fazı görmek için simülasyonu çalıştırın.',
  'The ideal reflection is zero. Its phase is undefined.': 'İdeal yansıma sıfırdır ve fazı tanımsızdır.',
  'Reference delay': 'Referans gecikmesi',
  'Max. transmission phase error': 'En büyük iletim fazı hatası',
  'Solver version': 'Çözücü sürümü',
  'Solver comparison': 'Çözücü karşılaştırması',
  'Show bundled openEMS reference': 'Paketle gelen openEMS referansını göster',
  'Hide bundled openEMS reference': 'Paketle gelen openEMS referansını gizle',
  'The bundled openEMS reference could not be read.': 'Paketle gelen openEMS referansı okunamadı.',
  'openEMS {mesh} benchmark': 'openEMS {mesh} doğrulama sonucu',
  'openEMS {mesh} local run': 'openEMS {mesh} yerel çözümü',
  'Run openEMS locally': 'openEMS’i yerelde çalıştır',
  'openEMS is running…': 'openEMS çalışıyor…',
  'The local openEMS run failed.': 'Yerel openEMS çalıştırması başarısız oldu.',
  'Start Docker Desktop and prepare the local openEMS 0.37.0 image.': 'Docker Desktop’ı başlatıp yerel openEMS 0.37.0 imajını hazırlayın.',
  'openEMS version {version}': 'openEMS sürümü {version}',
  'Show 3D geometry': '3B geometriyi göster',
  'Hide 3D geometry': '3B geometriyi gizle',
  'External solver': 'Harici çözücü',
  'Choose a solver': 'Çözücü seçin',
  Other: 'Diğer',
  'Same 50 Ω air coax, 240 mm reference planes, and the same port order':
    'Aynı 50 Ω hava dolgulu koaksiyel hat, 240 mm referans düzlemi aralığı ve aynı port sırası',
  'Open solver file': 'Çözücü dosyasını aç',
  'Clear comparison': 'Karşılaştırmayı temizle',
  'Reading solver file…': 'Çözücü dosyası okunuyor…',
  '{solver} · imported file': '{solver} · içe aktarılan dosya',
  'Declared source {solver} · {filename}': 'Beyan edilen kaynak {solver} · {filename}',
  'Matching frequencies': 'Eşleşen frekanslar',
  'Max. magnitude difference': 'En büyük genlik farkı',
  'Max. phase difference': 'En büyük faz farkı',
  'Reference minus AntennaLab': 'Referans eksi AntennaLab',
  'Difference versus frequency': 'Frekansa göre fark',
  'The file has no matching frequencies in this simulation sweep.':
    'Dosyada bu simülasyon taramasıyla eşleşen frekans yok.',
  'The comparison requires a two-port Touchstone file with a shared 50 Ω reference.':
    'Karşılaştırma için ortak 50 Ω referanslı, iki portlu bir Touchstone dosyası gerekli.',
}

// Blob downloads use the desktop webview's save dialog and the browser's normal download flow.
function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function requestCoax(mesh: CoaxMesh, signal: AbortSignal, route: 'coax-through' | 'coax-rust-field'): Promise<unknown> {
  const response = await fetch(`${API}/api/simulations/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mesh }),
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

async function fetchCoaxResult(mesh: CoaxMesh, signal: AbortSignal): Promise<CoaxResult> {
  const result = await requestCoax(mesh, signal, 'coax-through')
  if (!validCoaxResult(result, mesh)) throw new Error('Invalid coaxial line response.')
  return result
}

async function fetchRustField(mesh: CoaxMesh, signal: AbortSignal) {
  const raw = await requestCoax(mesh, signal, 'coax-rust-field')
  if (!validCoaxResult(raw, mesh) || !('field' in raw) || !validCoaxField(raw.field, mesh)) {
    throw new Error('Invalid Rust field response.')
  }
  const { field, ...result } = raw
  return { field, result }
}

function wrappedPhaseError(pair: ComplexPair, phase: number): number {
  const [real, imaginary] = pair
  return Math.atan2(imaginary * Math.cos(phase) - real * Math.sin(phase),
    real * Math.cos(phase) + imaginary * Math.sin(phase))
}

type CoaxResultProps = {
  result: CoaxResult
  comparison: SolverComparison | null
  onComparison: (comparison: SolverComparison | null) => void
  rustFieldResult?: boolean
}

function CoaxResults({ result, comparison, onComparison, rustFieldResult }: CoaxResultProps) {
  const [parameter, setParameter] = useState<CoaxParameter>('s21')
  const [mode, setMode] = useState<'db' | 'phaseDeg'>('db')
  const t = useTranslator(coaxTr)
  const { locale } = useLanguage()
  const frequencyHz = result.frequency_hz
  const degrees = 180 / Math.PI
  const referencePhase = frequencyHz.map((frequency) => -2 * Math.PI * frequency * result.reference_delay_ps * 1e-12)
  const isTransmission = parameter === 's21' || parameter === 's12'
  const meshLabel = `${result.mesh[0]} mm`
  const differences = comparison ? compareCoaxReference(result, comparison.sweep, parameter) : null
  const trace = {
    db: result[parameter].map((pair) => {
      const magnitude = Math.hypot(...pair)
      return magnitude > 0 ? 20 * Math.log10(magnitude) : null
    }),
    phaseDeg: result[parameter].map(([real, imaginary], index) => {
      if (real === 0 && imaginary === 0) return null
      const phase = referencePhase[index]
      return degrees * (isTransmission ? phase + wrappedPhaseError([real, imaginary], phase) : Math.atan2(imaginary, real))
    }),
  }
  const series = [{ label: t(rustFieldResult ? 'Rust r–z simulation' : 'AntennaLab simulation'), frequencyHz, trace }]
  if (isTransmission) {
    series.push({
      label: t('Analytical reference'),
      frequencyHz,
      trace: { db: frequencyHz.map(() => 0), phaseDeg: referencePhase.map((phase) => phase * degrees) },
    })
  }
  if (comparison && differences?.matchedCount) {
    const { source } = comparison
    const label = source.kind === 'external' ? t('{solver} · imported file', { solver: t(source.solver) })
      : t(source.kind === 'local' ? 'openEMS {mesh} local run' : 'openEMS {mesh} benchmark', { mesh: meshLabel })
    series.push({ label, frequencyHz: differences.frequencyHz, trace: differences.trace })
  }
  const phaseError = Math.max(...referencePhase.map((phase, index) => degrees * Math.max(
    Math.abs(wrappedPhaseError(result.s21[index], phase)), Math.abs(wrappedPhaseError(result.s12[index], phase)),
  )))

  return (
    <>
      <div className="coax-controls touchstone-result-controls">
        <div className="al-chips" role="group" aria-label={t('S-parameter')}>
          {COAX_PARAMETERS.map((key) => (
            <button key={key} type="button" className={`al-chip${parameter === key ? ' on' : ''}`}
              aria-pressed={parameter === key} onClick={() => setParameter(key)}>{key.toUpperCase()}</button>
          ))}
        </div>
        <div className="al-chips" role="group" aria-label={t('Plot mode')}>
          <button type="button" className={`al-chip${mode === 'db' ? ' on' : ''}`}
            aria-pressed={mode === 'db'} onClick={() => setMode('db')}>{t('Magnitude')}</button>
          <button type="button" className={`al-chip${mode === 'phaseDeg' ? ' on' : ''}`}
            aria-pressed={mode === 'phaseDeg'} onClick={() => setMode('phaseDeg')}>{t('Phase')}</button>
        </div>
      </div>
      <TouchstonePlot series={series} mode={mode} parameter={parameter.toUpperCase()} />
      {!isTransmission && <p className="al-hint">{t('The ideal reflection is zero. Its phase is undefined.')}</p>}
      <dl className="simulation-metrics">
        <div><dt>{t('Reference delay')}</dt><dd>{formatTraceNumber(result.reference_delay_ps, locale)} ps</dd></div>
        <div><dt>{t('Max. transmission phase error')}</dt><dd>{formatTraceNumber(phaseError, locale, 3)}°</dd></div>
        <div><dt>{t('Solver version')}</dt><dd>{result.solver_version}</dd></div>
      </dl>
      <CoaxSolverPanel result={result} comparison={comparison} onComparison={onComparison} />
      {differences && (differences.matchedCount > 0 ? (
        <dl className="simulation-metrics coax-comparison-metrics" aria-live="polite">
          <div><dt>{t('Matching frequencies')}</dt><dd>{differences.matchedCount.toLocaleString(locale)}</dd></div>
          <div><dt>{t('Max. magnitude difference')}</dt><dd>{differences.maxMagnitudeDeltaDb == null
            ? '—' : `${formatTraceNumber(differences.maxMagnitudeDeltaDb, locale, 4)} dB`}</dd></div>
          {isTransmission && <div><dt>{t('Max. phase difference')}</dt><dd>{differences.maxPhaseDeltaDeg == null
            ? '—' : `${formatTraceNumber(differences.maxPhaseDeltaDeg, locale, 4)}°`}</dd></div>}
        </dl>
      ) : <p className="al-hint" role="status">{t('The file has no matching frequencies in this simulation sweep.')}</p>)}
      {differences?.residual[mode].some((value) => value !== null) && (
        <details className="measurement-table">
          <summary>{t('Reference minus AntennaLab')}</summary>
          <TouchstonePlot series={[{ label: t('Reference minus AntennaLab'), frequencyHz: differences.frequencyHz,
            trace: differences.residual }]} mode={mode} plotLabel={t('Difference versus frequency')} />
        </details>
      )}
      <TouchstoneTable series={series} mode={mode} parameter={parameter.toUpperCase()} />
      <CoaxDelay result={result} />
    </>
  )
}

function CoaxSolverPanel({ result, comparison, onComparison }: CoaxResultProps) {
  const id = useId()
  const t = useTranslator(coaxTr)
  const { locale } = useLanguage()
  const picker = useRef<HTMLInputElement>(null)
  const activeFile = useRef<File | null>(null)
  const openemsRequest = useRef<AbortController | null>(null)
  const initialSource = comparison?.source
  const [solver, setSolver] = useState<ExternalSolver | ''>(initialSource?.kind === 'external' ? initialSource.solver : '')
  const [sameFixture, setSameFixture] = useState(initialSource?.kind === 'external')
  const [reading, setReading] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<MeasurementFileError | null>(null)
  const shownSource = comparison?.source
  const showOpenems = shownSource?.kind === 'bundled'
  const busy = reading || running

  useEffect(() => () => {
    activeFile.current = null
    openemsRequest.current?.abort()
  }, [])

  function clearExternalComparison() {
    if (shownSource?.kind === 'external') onComparison(null)
    setError(null)
  }

  function toggleOpenems() {
    if (activeFile.current || openemsRequest.current) return
    setError(null)
    if (showOpenems) {
      onComparison(null)
      return
    }
    try {
      onComparison(loadComparison({
        kind: 'bundled', mesh: result.mesh, version: BUNDLED_OPENEMS_VERSION, text: OPENEMS_REFERENCES[result.mesh],
      }))
    } catch {
      setError(new MeasurementFileError('The bundled openEMS reference could not be read.'))
    }
  }

  async function openSolverFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !solver || !sameFixture || activeFile.current || openemsRequest.current) return
    setError(null)
    if (file.size > TOUCHSTONE_MAX_BYTES) {
      setError(new MeasurementFileError('The file is larger than {size}.', { values: { size: '2 MiB' } }))
      return
    }
    activeFile.current = file
    setReading(true)
    try {
      const text = await file.text()
      if (activeFile.current !== file) return
      const source = decodeCoaxReferenceSource({ kind: 'external', solver, filename: file.name, text }, result.mesh)
      onComparison(loadComparison(source))
    } catch (issue) {
      if (activeFile.current === file) setError(issue instanceof MeasurementFileError
        ? issue : new MeasurementFileError('The selected file could not be read.'))
    } finally {
      if (activeFile.current === file) {
        activeFile.current = null
        setReading(false)
      }
    }
  }

  async function runOpenems() {
    if (activeFile.current || openemsRequest.current) return
    const request = new AbortController()
    openemsRequest.current = request
    setError(null)
    setRunning(true)
    try {
      const response = await fetch(`${API}/api/simulations/coax-openems`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mesh: result.mesh }), signal: request.signal,
      })
      if (response.status === 503) {
        throw new MeasurementFileError('Start Docker Desktop and prepare the local openEMS 0.37.0 image.')
      }
      if (!response.ok) throw new Error('openEMS run failed.')
      const value = await response.json()
      if (request.signal.aborted) return
      const source = decodeCoaxReferenceSource({
        kind: 'local', mesh: value?.mesh, version: value?.engine_version, text: value?.touchstone,
        ...(value?.field == null ? {} : { field: value.field }),
      }, result.mesh)
      onComparison(loadComparison(source))
    } catch (issue) {
      if (!request.signal.aborted) setError(issue instanceof MeasurementFileError
        ? issue : new MeasurementFileError('The local openEMS run failed.'))
    } finally {
      openemsRequest.current = null
      if (!request.signal.aborted) setRunning(false)
    }
  }

  return (
    <section className="coax-solver-panel" aria-labelledby={id}>
      <div className="coax-solver-heading">
        <h3 id={id}>{t('Solver comparison')}</h3>
        <div className="coax-solver-actions">
          <button type="button" className="al-btn ghost sm" disabled={busy} onClick={toggleOpenems}>
            {t(showOpenems ? 'Hide bundled openEMS reference' : 'Show bundled openEMS reference')}
          </button>
          <button type="button" className="al-btn ghost sm" disabled={busy} onClick={runOpenems}>
            {t('Run openEMS locally')}
          </button>
        </div>
      </div>
      <div className="coax-solver-import">
        <div className="al-field">
          <label htmlFor={`${id}-source`}>{t('External solver')}</label>
          <div className="al-input select">
            <select id={`${id}-source`} value={solver} disabled={busy} onChange={(event) => {
              setSolver(event.currentTarget.value as ExternalSolver | '')
              setSameFixture(false)
              clearExternalComparison()
            }}>
              <option value="">{t('Choose a solver')}</option>
              {EXTERNAL_SOLVERS.map((option) => <option key={option} value={option}>{t(option)}</option>)}
            </select>
          </div>
        </div>
        <label className="coax-fixture-confirmation">
          <input type="checkbox" disabled={!solver || busy} checked={sameFixture} onChange={(event) => {
            setSameFixture(event.currentTarget.checked)
            if (!event.currentTarget.checked) clearExternalComparison()
          }} />
          {t('Same 50 Ω air coax, 240 mm reference planes, and the same port order')}
        </label>
      </div>
      <div className="al-actions coax-solver-actions">
        <button type="button" className="al-btn ghost sm" disabled={!solver || !sameFixture || busy}
          onClick={() => picker.current?.click()}><FileUp size={15} aria-hidden="true" /> {t('Open solver file')}</button>
        <input ref={picker} type="file" accept=".s2p" hidden onChange={openSolverFile} />
        {shownSource && shownSource.kind !== 'bundled' && <button type="button" className="al-btn ghost sm" disabled={busy}
          onClick={() => { onComparison(null); setError(null) }}>{t('Clear comparison')}</button>}
      </div>
      {shownSource?.kind === 'external' && <p className="al-hint">{t('Declared source {solver} · {filename}', {
        solver: t(shownSource.solver), filename: shownSource.filename,
      })}</p>}
      {shownSource?.kind === 'local' && <p className="al-hint">{t('openEMS version {version}', { version: shownSource.version })}</p>}
      {running && <p className="al-hint" role="status">{t('openEMS is running…')}</p>}
      {reading && <p className="al-hint" role="status">{t('Reading solver file…')}</p>}
      {error && <p className="al-error" role="alert">{translateMeasurementError(error, t, locale)}</p>}
    </section>
  )
}

function CoaxConvergenceReport({ report }: { report: CoaxConvergence }) {
  const heading = useId()
  const t = useTranslator(coaxTr)
  const { locale } = useLanguage()
  return (
    <section className="al-viz-card simulation-result coax-convergence" aria-labelledby={heading}>
      <div className="simulation-result-header">
        <h2 className="al-panel-head" id={heading}><Layers size={17} aria-hidden="true" /> {t('Mesh convergence')}</h2>
        <button className="al-btn ghost sm" type="button" onClick={() =>
          downloadFile('antennalab-coax-convergence.csv', encodeCoaxConvergenceCsv(report), 'text/csv;charset=utf-8')}>
          <Download size={15} aria-hidden="true" /> {t('Download convergence CSV')}
        </button>
      </div>
      <p className="coax-convergence-scope">
        {t('This TEM study compares the complex S-parameters of the 4 mm and 2 mm meshes. |ΔS| has no unit.')}
      </p>
      <p className={`coax-convergence-state ${report.pass ? 'within-limit' : 'above-limit'}`}>
        {t(report.pass ? 'Within the 4 mm → 2 mm limit' : 'Above the 4 mm → 2 mm limit')}
      </p>
      <dl className="simulation-metrics">
        <div>
          <dt>{t('Maximum |ΔS|')}</dt>
          <dd>
            {formatTraceNumber(report.worst.value, locale, 7)}
            <span className="coax-convergence-worst">{t('{parameter} at {frequency} MHz', {
              parameter: report.worst.parameter.toUpperCase(),
              frequency: formatTraceNumber(report.worst.frequencyHz / 1e6, locale),
            })}</span>
          </dd>
        </div>
        <div><dt>{t('Fixed-example limit')}</dt><dd>{formatTraceNumber(report.limit, locale)}</dd></div>
        <div><dt>{t('Frequency points')}</dt><dd>{report.sampleCount.toLocaleString(locale)}</dd></div>
      </dl>
      <div className="measurement-table coax-convergence-table">
        <table aria-label={t('Per-parameter worst cases')}>
          <thead><tr><th scope="col">{t('S-parameter')}</th><th scope="col">|ΔS|</th><th scope="col">{t('Frequency (MHz)')}</th></tr></thead>
          <tbody>
            {COAX_PARAMETERS.map((parameter) => {
              const summary = report.byParameter[parameter]
              return (
                <tr key={parameter}>
                  <th scope="row">{parameter.toUpperCase()}</th>
                  <td>{formatTraceNumber(summary.value, locale, 7)}</td>
                  <td>{formatTraceNumber(summary.frequencyHz / 1e6, locale)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function CoaxWorkspace() {
  const t = useTranslator(coaxTr)
  const { locale } = useLanguage()
  const heading = useId()
  const picker = useRef<HTMLInputElement>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const activeFile = useRef<File | null>(null)
  const [mesh, setMesh] = useState<CoaxMesh>('2mm')
  const [result, setResult] = useState<CoaxResult | null>(null)
  const [convergence, setConvergence] = useState<ConvergenceRun | null>(null)
  const [comparison, setComparison] = useState<SolverComparison | null>(null)
  const [rustField, setRustField] = useState<CoaxField | null>(null)
  const [fieldSource, setFieldSource] = useState<'rust' | 'openems'>('rust')
  const [projectRevision, setProjectRevision] = useState(0)
  const [showGeometry, setShowGeometry] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = status === 'Simulation running…' || status === 'Mesh convergence running…'
    || status === 'Rust field solution running…' || status === 'Opening project…'
  const source = comparison?.source
  const openemsField = source?.kind === 'local' ? source.field : null
  const shownField = fieldSource === 'rust' ? rustField ?? openemsField : openemsField ?? rustField
  const fieldAgreement = useMemo(() => rustField && openemsField ? compareCoaxFields(rustField, openemsField) : null,
    [rustField, openemsField])

  useEffect(() => () => {
    activeRequest.current?.abort()
    activeFile.current = null
  }, [])

  function applyMesh(next: CoaxMesh) {
    setMesh(next)
    setResult(null)
    setComparison(null)
    setRustField(null)
    setError(null)
    setStatus(null)
  }

  function applyComparison(next: SolverComparison | null) {
    setComparison(next)
    if (next?.source.kind === 'local' && next.source.field) setShowGeometry(true)
  }

  async function run(kind: 'single' | 'convergence' | 'rust') {
    if (activeRequest.current || activeFile.current) return
    const request = new AbortController()
    activeRequest.current = request
    setError(null)
    setStatus(kind === 'rust' ? 'Rust field solution running…'
      : kind === 'single' ? 'Simulation running…' : 'Mesh convergence running…')
    try {
      if (kind === 'rust') {
        const solved = await fetchRustField(mesh, request.signal)
        if (request.signal.aborted) return
        setResult(solved.result)
        setRustField(solved.field)
        setFieldSource('rust')
        setShowGeometry(true)
        setStatus('Rust field solution completed')
      } else if (kind === 'single') {
        const next = await fetchCoaxResult(mesh, request.signal)
        if (request.signal.aborted) return
        setResult(next)
        setRustField(null)
        setStatus('Simulation completed')
      } else {
        const coarse = await fetchCoaxResult('4mm', request.signal)
        if (request.signal.aborted) return
        const fine = await fetchCoaxResult('2mm', request.signal)
        if (request.signal.aborted) return
        setConvergence({ runs: { coarse, fine }, report: buildCoaxConvergence(coarse, fine) })
        setStatus('Mesh convergence completed')
      }
    } catch {
      if (request.signal.aborted) return
      setStatus(null)
      setError(kind === 'rust' ? 'The Rust field solution could not be completed.'
        : kind === 'single' ? 'The coaxial line simulation could not be completed.'
          : 'The mesh convergence study could not be completed.')
    } finally {
      activeRequest.current = null
    }
  }

  function submitSimulation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run('single')
  }

  async function openProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || activeFile.current || activeRequest.current) return
    if (file.size > COAX_STUDY_MAX_BYTES) {
      setStatus(null)
      setError('The project file is too large.')
      return
    }

    activeFile.current = file
    setStatus('Opening project…')
    setError(null)
    try {
      const text = await file.text()
      if (activeFile.current !== file) return
      try {
        const project = decodeCoaxStudy(text)
        const comparison = project.reference ? loadComparison(project.reference) : null
        const convergence = project.convergence ? {
          runs: project.convergence, report: buildCoaxConvergence(project.convergence.coarse, project.convergence.fine),
        } : null
        setMesh(project.mesh)
        setResult(project.result)
        setConvergence(convergence)
        setRustField(project.rustField ?? null)
        if (project.rustField) {
          setFieldSource('rust')
          setShowGeometry(true)
        }
        applyComparison(comparison)
        setProjectRevision((revision) => revision + 1)
        setStatus(project.result || convergence ? 'Saved results restored.'
          : 'Project opened. Run the simulation to view the results.')
      } catch (issue) {
        setStatus(null)
        setError(issue instanceof Error ? issue.message : 'The project could not be opened.')
      }
    } catch {
      if (activeFile.current !== file) return
      setStatus(null)
      setError('The project could not be opened.')
    } finally {
      if (activeFile.current === file) activeFile.current = null
    }
  }

  return (
    <div className="simulation-layout coax-layout">
      <section className="al-panel simulation-model" aria-labelledby={`${heading}-model`}>
        <h2 id={`${heading}-model`}>{t('50 Ω Coaxial Through-Line')}</h2>
        <p className="ds-body">
          {t('Ideal, lossless air-filled line with 240 mm between the two reference planes. The simulation runs locally.')}
        </p>
        <form onSubmit={submitSimulation}>
          <div className="al-field coax-mesh">
            <label htmlFor={`${heading}-mesh`}>{t('Mesh resolution')}</label>
            <div className="al-input select">
              <select id={`${heading}-mesh`} disabled={busy} value={mesh} onChange={(event) => {
                const next = event.currentTarget.value
                if (validCoaxMesh(next)) applyMesh(next)
              }}>
                <option value="2mm">2 mm</option>
                <option value="4mm">4 mm</option>
              </select>
            </div>
          </div>
          <div className="al-actions simulation-actions">
            <button className="al-btn primary" type="submit" disabled={busy}>
              <Play size={16} aria-hidden="true" /> {t('Run simulation')}
            </button>
            <button className="al-btn ghost" type="button" disabled={busy} onClick={() => run('rust')}>
              <Activity size={16} aria-hidden="true" /> {t('Run Rust field solver')}
            </button>
            <button className="al-btn ghost" type="button" disabled={busy} onClick={() => run('convergence')}>
              <Layers size={16} aria-hidden="true" /> {t('Run mesh convergence')}
            </button>
          </div>
        </form>
        <div className="coax-project-actions">
          <input type="file" ref={picker} accept=".json,application/json" onChange={openProject} hidden />
          <button className="al-btn ghost sm" type="button" disabled={busy} onClick={() => picker.current?.click()}>
            <FolderOpen size={15} aria-hidden="true" /> {t('Open project')}
          </button>
          <button className="al-btn ghost sm" type="button" disabled={busy} onClick={() =>
            downloadFile('antennalab-coax-through.json', encodeCoaxStudy({
              mesh, result, convergence: convergence?.runs ?? null, reference: comparison?.source ?? null,
              rustField: rustField ?? undefined,
            }), 'application/json')}>
            <FileDown size={15} aria-hidden="true" /> {t('Save project')}
          </button>
          <button className="al-btn ghost sm" type="button" aria-pressed={showGeometry}
            onClick={() => setShowGeometry((shown) => !shown)}>
            <Box size={15} aria-hidden="true" /> {t(showGeometry ? 'Hide 3D geometry' : 'Show 3D geometry')}
          </button>
        </div>
        {status && <p className="coax-status" role="status">{t(status)}</p>}
        {error && <p className="al-error" role="alert">{t(error)}</p>}
      </section>
      <div className="coax-output">
        {showGeometry && <CoaxGeometry field={shownField} source={shownField === rustField ? 'Rust' : 'openEMS'}
          scaleMaximum={fieldAgreement?.maximum} sharedTimeline={fieldAgreement ? rustField?.times_s : undefined}>
          {rustField && openemsField && <div className="coax-field-comparison">
            <div className="al-chips" role="group" aria-label={t('Field source')}>
              <button type="button" className={`al-chip${fieldSource === 'rust' ? ' on' : ''}`}
                aria-pressed={fieldSource === 'rust'} onClick={() => setFieldSource('rust')}>Rust</button>
              <button type="button" className={`al-chip${fieldSource === 'openems' ? ' on' : ''}`}
                aria-pressed={fieldSource === 'openems'} onClick={() => setFieldSource('openems')}>openEMS</button>
            </div>
            {fieldAgreement && <dl className="simulation-metrics" aria-label={t('Field agreement')}>
              <div><dt>{t('Max. |E| difference')}</dt><dd>{formatTraceNumber(fieldAgreement.largest, locale)} V/m</dd></div>
              <div><dt>{t('Normalized RMS error')}</dt><dd>{formatTraceNumber(fieldAgreement.nrmse * 100, locale)}%</dd></div>
              <div><dt>{t('Matched field samples')}</dt><dd>{fieldAgreement.sampleCount.toLocaleString(locale)}</dd></div>
            </dl>}
          </div>}
        </CoaxGeometry>}
        {convergence && <CoaxConvergenceReport report={convergence.report} />}
        {(result || !convergence) && (
          <section className="al-viz-card simulation-result" aria-labelledby={`${heading}-result`}>
            <div className="simulation-result-header">
              <h2 className="al-panel-head" id={`${heading}-result`}><Activity size={17} aria-hidden="true" /> {t('S-parameters')}</h2>
              {result && <button className="al-btn ghost sm" type="button" onClick={() =>
                downloadFile(`antennalab-coax-through-${result.mesh}.s2p`, encodeCoaxTouchstone(result), 'text/plain')}>
                <Download size={15} aria-hidden="true" /> {t('Save Touchstone')}
              </button>}
            </div>
            {result ? <CoaxResults key={projectRevision} result={result} comparison={comparison}
              onComparison={applyComparison} rustFieldResult={rustField !== null} /> : (
              <p className="simulation-empty">{t('Run the simulation to view magnitude and phase from 300 MHz to 1.2 GHz.')}</p>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
