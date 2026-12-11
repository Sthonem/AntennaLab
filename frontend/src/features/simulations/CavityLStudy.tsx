import { useEffect, useId, useRef, useState } from 'react'
import { Activity, Play } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import CavityVolume from './CavityVolume'
import type { CavityField } from './CavityVolume'
import { L_REFERENCE_ID } from './closedLReference'
import reference from './references/closed-l-reference.json'

const MESHES = ['8mm', '4mm'] as const
type Mesh = typeof MESHES[number]
type LStudy = {
  model_id: 'closed-l-reference-tm1-v1'
  dimensions_mm: [128, 112, 128]
  meshes: Record<Mesh, { frequency_hz: number, volume: CavityField }>
}
const labels = { '8mm': '8 mm', '4mm': '4 mm' }
const tr = {
  'L-shaped reference cavity': 'L biçimli referans rezonatör',
  'Solve L-shaped model': 'L biçimli modeli çöz',
  'Solving the L-shaped model…': 'L biçimli model çözülüyor…',
  'L-shaped mode solved': 'L biçimli model çözüldü',
  'The L-shaped model could not be solved.': 'L biçimli model çözülemedi.',
  'L-mode resonance check': 'L modu rezonans doğrulaması',
  'Fine-grid reference ({step} mm)': 'İnce ağ referansı ({step} mm)',
  'Mesh': 'Ağ',
  'Resonance': 'Rezonans',
  'Difference': 'Fark',
  'Field grid': 'Alan ağı',
  'Rust solves the transverse section numerically and applies the standing wave along the height. The display shows normalized electric-field magnitude for the selected mode.':
    'Rust taban kesitini sayısal çözer ve yükseklik boyunca duran dalgayı uygular. Görünüm seçili modun normalize elektrik alanı büyüklüğünü gösterir.',
}

export default function CavityLStudy() {
  const t = useTranslator(tr)
  const { locale } = useLanguage()
  const id = useId()
  const request = useRef<AbortController | null>(null)
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState(false)
  const [mesh, setMesh] = useState<Mesh>('4mm')
  const [study, setStudy] = useState<LStudy | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function run() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setRunning(true)
    setFailed(false)
    try {
      const response = await fetch(API + '/api/simulations/closed-l-cavity-study', {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok) throw new Error('Invalid L study response.')
      const value: LStudy = await response.json()
      if (value.model_id !== L_REFERENCE_ID || !MESHES.every((key) => value.meshes?.[key]?.volume)) {
        throw new Error('Unexpected L study response.')
      }
      if (controller.signal.aborted) return
      setStudy(value)
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setRunning(false)
    }
  }

  const frequency = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 })
  const error = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  return (
    <>
      <section className="al-viz-card simulation-result" aria-labelledby={id + '-solve'}>
        <div className="simulation-result-header">
          <h2 id={id + '-solve'} className="al-panel-head"><Activity size={17} aria-hidden="true" /> {t('L-shaped reference cavity')}</h2>
          <button type="button" className="al-btn primary" disabled={running} onClick={run}>
            <Play size={16} aria-hidden="true" /> {t('Solve L-shaped model')}
          </button>
        </div>
        <p className="coax-convergence-scope">{t('Rust solves the transverse section numerically and applies the standing wave along the height. The display shows normalized electric-field magnitude for the selected mode.')}</p>
        {(running || (study && !failed)) && <p role="status" className="coax-status">
          {t(running ? 'Solving the L-shaped model…' : 'L-shaped mode solved')}
        </p>}
        {failed && <p role="alert" className="al-error">{t('The L-shaped model could not be solved.')}</p>}
        {study && <div className="al-chips" role="group" aria-label={t('Field grid')}>
          {MESHES.map((key) => <button key={key} className={'al-chip' + (mesh === key ? ' on' : '')}
            type="button" aria-pressed={mesh === key} onClick={() => setMesh(key)}>{labels[key]}</button>)}
        </div>}
      </section>
      {study && <>
        <CavityVolume field={study.meshes[mesh].volume} maximum={1} lReference />
        <section className="al-viz-card simulation-result" aria-labelledby={id + '-resonance'}>
          <div className="simulation-result-header">
            <h2 id={id + '-resonance'} className="al-panel-head">
              <Activity size={17} aria-hidden="true" /> {t('L-mode resonance check')}
            </h2>
            <span className="coax-convergence-scope">
              {t('Fine-grid reference ({step} mm)', { step: frequency.format(reference.step_mm) })} · {frequency.format(reference.frequency_hz / 1e9)} GHz
            </span>
          </div>
          <table className="coax-load-comparison" aria-labelledby={id + '-resonance'}>
            <thead><tr><th scope="col">{t('Mesh')}</th><th scope="col">{t('Resonance')}</th>
              <th scope="col">{t('Difference')}</th></tr></thead>
            <tbody>{MESHES.map((key) => {
              const hz = study.meshes[key].frequency_hz
              return <tr key={key}><th scope="row">{labels[key]}</th><td>{frequency.format(hz / 1e9)} GHz</td>
                <td>{error.format(Math.abs(hz - reference.frequency_hz) / 1e6)} MHz</td></tr>
            })}</tbody>
          </table>
        </section>
      </>}
    </>
  )
}
