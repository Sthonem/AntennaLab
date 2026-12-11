import { useEffect, useId, useRef, useState } from 'react'
import { Activity, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import SimulationTraceChart from './SimulationTraceChart'

const MESHES = ['4mm', '2mm'] as const
const MESH_LABELS = { '4mm': '4 mm', '2mm': '2 mm' }
const TIME_TICKS_NS = [0, 1.5, 3, 4.5, 6, 7.5]
const VOLTAGE_AXIS = { min: -0.05, max: 1.05, ticks: [0, 0.25, 0.5, 0.75, 1] }
type Mesh = typeof MESHES[number]

type LoadTrace = {
  time_ns: number[]
  incident_v: number[]
  reflected_v: number[]
  measured_gamma: number
  measured_delay_ns: number
}

type LoadStudy = {
  model_id: 'coax-load-study-v1'
  characteristic_ohm: 50
  load_ohm: 75
  expected_gamma: number
  expected_delay_ns: number
  meshes: Record<Mesh, LoadTrace>
}

type OpenEMSStudy = LoadStudy & { engine_version: string }
type Reference = { study: OpenEMSStudy, source: 'bundled' | 'local' }
type Engine = 'rust' | 'openems'

function normalizedTrace(trace: LoadTrace) {
  const scale = Math.max(...trace.incident_v)
  return { field: trace.incident_v.map((value) => value / scale),
    reference: trace.reflected_v.map((value) => value / scale) }
}

const loadTr = {
  '75 Ω Coaxial Load': '75 Ω Koaksiyel Yük',
  'An ideal 50 Ω air-filled line ends in a 75 Ω resistive load. The probe is 680 mm from the load.':
    'İdeal 50 Ω hava dolgulu hat, 75 Ω dirençli yükle sonlanır. Ölçüm noktası yükten 680 mm uzaktadır.',
  'Each solver subtracts its matched 50 Ω run from its 75 Ω run to isolate the reflection. For the overlay, voltage is scaled by each solver’s incident peak.':
    'Her çözücü yansımayı ayırmak için 75 Ω yük sonucundan kendi uyumlu 50 Ω yük sonucunu çıkarır. Grafikte gerilim, her çözücünün giden darbe tepesine göre ölçeklenir.',
  'Run reflection study': 'Yansıma testini çalıştır',
  'Solving both meshes…': 'İki ağ çözülüyor…',
  'Both meshes solved': 'İki ağ da çözüldü',
  'Run openEMS locally': 'openEMS’i yerelde çalıştır',
  'Running local openEMS…': 'Yerel openEMS çalışıyor…',
  'Local openEMS run completed': 'Yerel openEMS çalışması tamamlandı',
  'The local openEMS run could not be completed. Check that Docker and the reference image are available.':
    'Yerel openEMS çalışması tamamlanamadı. Docker’ın ve referans imajının hazır olduğunu kontrol edin.',
  'The bundled openEMS result could not be loaded.': 'Paketle gelen openEMS sonucu yüklenemedi.',
  'Bundled openEMS {version} reference': 'Paketle gelen openEMS {version} sonucu',
  'Local openEMS {version} run': 'Yerel openEMS {version} sonucu',
  'Show openEMS traces': 'openEMS eğrilerini göster',
  'The local reflection study could not be completed.': 'Yerel yansıma testi tamamlanamadı.',
  'Incident and reflected pulses': 'Giden ve yansıyan darbeler',
  'Trace mesh': 'Grafik ağı',
  'Time (ns)': 'Zaman (ns)',
  'Voltage (V)': 'Gerilim (V)',
  'Normalized voltage': 'Normalize gerilim',
  '{solver} · incident': '{solver} · giden',
  '{solver} · reflected': '{solver} · yansıyan',
  'openEMS · 50 Ω control': 'openEMS · 50 Ω kontrol',
  'Analytical voltage reflection Γ': 'Analitik gerilim yansıma katsayısı Γ',
  'Analytical round-trip delay': 'Analitik gidiş-dönüş süresi',
  'Mesh comparison': 'İki ağın karşılaştırması',
  Mesh: 'Ağ',
  Solver: 'Çözücü',
  'Simulated Γ': 'Simülasyon Γ',
  'Round-trip delay': 'Gidiş-dönüş süresi',
  'Error {value}': 'Hata {value}',
  'Run the study to compute both voltage traces and compare the grids.':
    'İki gerilim eğrisini hesaplamak ve ağları karşılaştırmak için testi çalıştırın.',
}

export default function CoaxLoadWorkspace() {
  const { locale } = useLanguage()
  const t = useTranslator(loadTr)
  const heading = useId()
  const request = useRef<AbortController | null>(null)
  const [study, setStudy] = useState<LoadStudy | null>(null)
  const [reference, setReference] = useState<Reference | null>(null)
  const [showReference, setShowReference] = useState(true)
  const [mesh, setMesh] = useState<Mesh>('2mm')
  const [running, setRunning] = useState<Engine | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function run(engine: Engine) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setRunning(engine)
    setErrorMessage(null)
    try {
      const endpoint = engine === 'rust' ? 'coax-load-study' : 'coax-load-openems'
      const response = await fetch(API + '/api/simulations/' + endpoint, {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok) throw new Error('The load study request failed.')
      const next: LoadStudy & { engine_version?: string } = await response.json()
      if (next.model_id !== 'coax-load-study-v1' || !next.meshes['4mm'] || !next.meshes['2mm']) {
        throw new Error('The load study result is invalid.')
      }
      if (controller.signal.aborted) return
      if (engine === 'openems') {
        if (!next.engine_version) throw new Error('The openEMS version is missing.')
        setReference({ study: { ...next, engine_version: next.engine_version }, source: 'local' })
        setShowReference(true)
      } else {
        setStudy(next)
        if (!reference) {
          try {
            const { default: bundled } = await import('./references/openems-coax-load.json')
            if (!controller.signal.aborted) setReference({ study: bundled as OpenEMSStudy, source: 'bundled' })
          } catch {
            if (!controller.signal.aborted) setErrorMessage('The bundled openEMS result could not be loaded.')
          }
        }
      }
    } catch {
      if (!controller.signal.aborted) setErrorMessage(engine === 'openems'
        ? 'The local openEMS run could not be completed. Check that Docker and the reference image are available.'
        : 'The local reflection study could not be completed.')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setRunning(null)
    }
  }

  const value = new Intl.NumberFormat(locale, { maximumFractionDigits: 7 })
  const error = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 })
  const smallError = new Intl.NumberFormat(locale, { notation: 'scientific', maximumSignificantDigits: 3 })
  const gammaError = (difference: number) =>
    difference > 0 && difference < 0.001 ? smallError.format(difference) : error.format(difference)
  const trace = study?.meshes[mesh]
  const referenceTrace = reference?.study.meshes[mesh]
  const graph = trace && (reference ? normalizedTrace(trace) : { field: trace.incident_v, reference: trace.reflected_v })
  const overlay = referenceTrace && showReference ? {
    ...normalizedTrace(referenceTrace), fieldLabel: t('openEMS · 50 Ω control'),
    referenceLabel: t('{solver} · reflected', { solver: 'openEMS' }),
  } : undefined
  const engines = study ? [{ label: 'Rust', study }, ...(reference ? [{ label: 'openEMS', study: reference.study }] : [])] : []

  return (
    <div className="simulation-layout coax-layout coax-load-layout">
      <section className="al-panel simulation-model" aria-labelledby={heading + '-model'}>
        <h2 id={heading + '-model'}>{t('75 Ω Coaxial Load')}</h2>
        <p className="ds-body">{t('An ideal 50 Ω air-filled line ends in a 75 Ω resistive load. The probe is 680 mm from the load.')}</p>
        <div className="al-actions simulation-actions">
          <button className="al-btn primary" type="button" onClick={() => run('rust')} disabled={running !== null}>
            <Play size={16} aria-hidden="true" /> {t('Run reflection study')}
          </button>
          {study && <button className="al-btn ghost" type="button" onClick={() => run('openems')} disabled={running !== null}>
            {t('Run openEMS locally')}
          </button>}
        </div>
        {(running || (study && !errorMessage)) && <p className="coax-status" role="status">
          {t(running === 'openems' ? 'Running local openEMS…' : running === 'rust' ? 'Solving both meshes…'
            : reference?.source === 'local' ? 'Local openEMS run completed' : 'Both meshes solved')}
        </p>}
        {errorMessage && <p className="al-error" role="alert">{t(errorMessage)}</p>}
      </section>

      <section className="al-viz-card simulation-result" aria-labelledby={heading + '-result'}>
        <div className="simulation-result-header">
          <h2 className="al-panel-head" id={heading + '-result'}>
            <Activity size={17} aria-hidden="true" /> {t('Incident and reflected pulses')}
          </h2>
          {trace && <div className="coax-load-controls">
            <div className="al-chips" role="group" aria-label={t('Trace mesh')}>
              {[...MESHES].reverse().map((key) => <button key={key} type="button"
                className={'al-chip' + (mesh === key ? ' on' : '')}
                aria-pressed={key === mesh} onClick={() => setMesh(key)}>
                {MESH_LABELS[key]}
              </button>)}
            </div>
            {reference && <button type="button" className={'al-chip' + (showReference ? ' on' : '')}
              aria-label={t('Show openEMS traces')} aria-pressed={showReference}
              onClick={() => setShowReference((show) => !show)}>openEMS</button>}
          </div>}
        </div>
        {study && trace && graph ? <>
          <SimulationTraceChart time={trace.time_ns} {...graph} comparison={overlay}
            title={t('Incident and reflected pulses')} timeLabel={t('Time (ns)')}
            valueLabel={t(reference ? 'Normalized voltage' : 'Voltage (V)')}
            fieldLabel={t('{solver} · incident', { solver: 'Rust' })}
            referenceLabel={t('{solver} · reflected', { solver: 'Rust' })}
            timeTicks={TIME_TICKS_NS} valueAxis={VOLTAGE_AXIS} />
          {reference && <p className="coax-load-method">
            {t('Each solver subtracts its matched 50 Ω run from its 75 Ω run to isolate the reflection. For the overlay, voltage is scaled by each solver’s incident peak.')}
          </p>}
          <dl className="simulation-metrics">
            <div><dt>{t('Analytical voltage reflection Γ')}</dt><dd>{value.format(study.expected_gamma)}</dd></div>
            <div><dt>{t('Analytical round-trip delay')}</dt><dd>{value.format(study.expected_delay_ns)} ns</dd></div>
          </dl>
          <table className="coax-load-comparison">
            <caption>{t('Mesh comparison')}</caption>
            <thead><tr>
              <th scope="col">{t('Mesh')}</th>
              <th scope="col">{t('Solver')}</th>
              <th scope="col">{t('Simulated Γ')}</th>
              <th scope="col">{t('Round-trip delay')}</th>
            </tr></thead>
            <tbody>{MESHES.flatMap((key) => engines.map(({ label, study: result }) => {
              const run = result.meshes[key]
              return <tr key={key + label}>
                <th scope="row">{MESH_LABELS[key]}</th>
                <td>{label}</td>
                <td>{value.format(run.measured_gamma)}<small>{t('Error {value}', {
                  value: gammaError(Math.abs(run.measured_gamma - study.expected_gamma)),
                })}</small></td>
                <td>{value.format(run.measured_delay_ns)} ns<small>{t('Error {value}', {
                  value: error.format(Math.abs(run.measured_delay_ns - study.expected_delay_ns) * 1000) + ' ps',
                })}</small></td>
              </tr>
            }))}</tbody>
          </table>
          {reference && <p className="coax-load-source">
            {t(reference.source === 'local' ? 'Local openEMS {version} run' : 'Bundled openEMS {version} reference', {
              version: reference.study.engine_version,
            })}
          </p>}
        </> : <p className="simulation-empty">{t('Run the study to compute both voltage traces and compare the grids.')}</p>}
      </section>
    </div>
  )
}
