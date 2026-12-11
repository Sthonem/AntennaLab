import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Activity, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import CavityVolume from './CavityVolume'
import type { CavityField } from './CavityVolume'
import SimulationTraceChart from './SimulationTraceChart'

const MESHES = ['8mm', '4mm'] as const
export type CavityMesh = typeof MESHES[number]
type CavityRun = { frequency_hz: number, time_ns: number[], probe_ey_v_m: number[], volume: CavityField }
export type CavityStudy = {
  model_id: 'closed-cavity-te101-v1' | 'closed-lab-box-te101-v1' | 'closed-lab-cylinder-tm010-v1' | 'closed-lab-annular-tm010-v1'
  expected_frequency_hz: number
  dimensions_mm: [number, number, number]
  outer_radius_mm?: number
  inner_radius_mm?: number
  probe_radius_mm?: number
  meshes: Record<CavityMesh, CavityRun>
}
type CavityReference = {
  engine_version: string
  meshes: Record<CavityMesh, { frequency_hz: number }>
}

const cavityTr = {
  'Closed cavity': 'Kapalı rezonatör',
  'A fixed 120 × 80 × 160 mm vacuum cavity with perfectly conducting walls and an initial TE₁₀₁ mode.':
    'Mükemmel iletken duvarlı, 120 × 80 × 160 mm boyutlarında sabit bir vakum rezonatörü. Başlangıç modu TE₁₀₁.',
  'Run cavity study': 'Rezonatör testini çalıştır',
  'Solving both 3D grids…': 'İki 3B ağ çözülüyor…',
  'Both 3D grids solved': 'İki 3B ağ da çözüldü',
  'Could not solve the closed cavity.': 'Kapalı rezonatör çözülemedi.',
  'Select Run cavity study to see the field and check the resonant frequency.':
    'Alanı görmek ve rezonans frekansını kontrol etmek için rezonatör testini çalıştırın.',
  'Cavity grid': 'Rezonatör ağı',
  'Resonance check': 'Rezonans doğrulaması',
  'Analytical frequency': 'Analitik frekans',
  'Resonance on both meshes': 'İki ağda rezonans',
  Mesh: 'Ağ',
  'Error {value} MHz': 'Hata {value} MHz',
  'openEMS {version} · independently calculated reference': 'openEMS {version} · bağımsız hesaplanan referans',
  'Center probe over time': 'Merkez ölçüm noktasının zaman izi',
  'Probe at radius {radius} mm over time': '{radius} mm yarıçaptaki ölçüm noktasının zaman izi',
  'Time (ns)': 'Zaman (ns)',
}

const MESH_LABELS = { '8mm': '8 mm', '4mm': '4 mm' }
const PROBE_AXIS = { min: -1.05, max: 1.05, ticks: [-1, -0.5, 0, 0.5, 1] }

export default function CavityWorkspace() {
  const t = useTranslator(cavityTr)
  const heading = useId()
  const request = useRef<AbortController | null>(null)
  const [study, setStudy] = useState<CavityStudy | null>(null)
  const [reference, setReference] = useState<CavityReference | null>(null)
  const [mesh, setMesh] = useState<CavityMesh>('4mm')
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => () => request.current?.abort(), [])

  async function run() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setRunning(true)
    setFailed(false)
    try {
      const response = await fetch(API + '/api/simulations/closed-cavity-study', {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok) throw new Error('Could not read cavity result.')
      const next: CavityStudy = await response.json()
      if (next.model_id !== 'closed-cavity-te101-v1' || !MESHES.every((key) => next.meshes[key]?.volume)) {
        throw new Error('Unexpected cavity result.')
      }
      if (controller.signal.aborted) return
      setStudy(next)
      if (!reference) {
        const { default: bundled } = await import('./references/openems-closed-cavity.json')
        if (!controller.signal.aborted) setReference(bundled)
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setRunning(false)
    }
  }


  return (
    <div className="simulation-layout coax-layout">
      <section className="al-panel simulation-model" aria-labelledby={heading + '-model'}>
        <h2 id={heading + '-model'}>{t('Closed cavity')}</h2>
        <p className="ds-body">{t('A fixed 120 × 80 × 160 mm vacuum cavity with perfectly conducting walls and an initial TE₁₀₁ mode.')}</p>
        <div className="al-actions simulation-actions">
          <button className="al-btn primary" type="button" onClick={run} disabled={running}>
            <Play size={16} aria-hidden="true" /> {t('Run cavity study')}
          </button>
        </div>
        {(running || (study && !failed)) && <p className="coax-status" role="status">
          {t(running ? 'Solving both 3D grids…' : 'Both 3D grids solved')}
        </p>}
        {failed && <p className="al-error" role="alert">{t('Could not solve the closed cavity.')}</p>}
        {study && <div className="al-chips" role="group" aria-label={t('Cavity grid')}>
          {MESHES.map((key) => <button type="button" key={key} aria-pressed={key === mesh}
            className={'al-chip' + (key === mesh ? ' on' : '')} onClick={() => setMesh(key)}>{MESH_LABELS[key]}</button>)}
        </div>}
      </section>
      {study ? <CavityStudyResults study={study} mesh={mesh} reference={reference} /> : <section className="al-viz-card simulation-result">
        <p className="simulation-empty">{t('Select Run cavity study to see the field and check the resonant frequency.')}</p>
      </section>}
    </div>
  )
}

export function CavityStudyResults({ study, mesh, reference }: {
  study: CavityStudy, mesh: CavityMesh, reference?: CavityReference | null,
}) {
  const t = useTranslator(cavityTr)
  const { locale } = useLanguage()
  const heading = useId()
  const maximum = useMemo(() => Math.max(...MESHES.flatMap((key) => study.meshes[key].volume.electric_v_m)), [study])
  const frequency = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 })
  const error = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 })
  function frequencyLabel(hz: number, target: number) {
    return <>{frequency.format(hz / 1e9)} GHz
      <small>{t('Error {value} MHz', { value: error.format(Math.abs(hz - target) / 1e6) })}</small></>
  }
  const selected = study.meshes[mesh]
  const otherMesh = mesh === '4mm' ? '8mm' : '4mm'
  const rims = study.outer_radius_mm ? { outer: study.outer_radius_mm, inner: study.inner_radius_mm ?? 0 } : undefined

  return (
    <div className="cavity-study-stack">
        <CavityVolume field={selected.volume} maximum={maximum} rims={rims} />
        <section className="al-viz-card simulation-result cavity-study-result" aria-labelledby={heading + '-result'}>
          <div className="simulation-result-header">
            <h2 id={heading + '-result'} className="al-panel-head">
              <Activity size={17} aria-hidden="true" /> {t('Resonance check')}
            </h2>
            <span className="coax-convergence-scope">
              {t('Analytical frequency')} · {frequency.format(study.expected_frequency_hz / 1e9)} GHz
            </span>
          </div>
          <table className="coax-load-comparison">
            <caption>{t('Resonance on both meshes')}</caption>
            <thead><tr><th scope="col">{t('Mesh')}</th><th scope="col">Rust</th>
              {reference && <th scope="col">openEMS</th>}</tr></thead>
            <tbody>{MESHES.map((key) => <tr key={key}><th scope="row">{MESH_LABELS[key]}</th>
              <td>{frequencyLabel(study.meshes[key].frequency_hz, study.expected_frequency_hz)}</td>
              {reference && <td>{frequencyLabel(reference.meshes[key].frequency_hz, study.expected_frequency_hz)}</td>}
            </tr>)}</tbody>
          </table>
          {reference && <p className="coax-load-source">
            {t('openEMS {version} · independently calculated reference', { version: reference.engine_version })}
          </p>}
          <SimulationTraceChart time={selected.time_ns} field={selected.probe_ey_v_m}
            reference={study.meshes[otherMesh].probe_ey_v_m}
            fieldLabel={'Rust · ' + MESH_LABELS[mesh]} referenceLabel={'Rust · ' + MESH_LABELS[otherMesh]}
            title={rims ? t('Probe at radius {radius} mm over time', { radius: frequency.format(study.probe_radius_mm ?? 0) })
              : t('Center probe over time')} valueLabel="Eᵧ (V/m)" timeLabel={t('Time (ns)')} valueAxis={PROBE_AXIS} />
        </section>
      </div>
  )
}
