import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, ComponentType, FormEvent } from 'react'
import { Activity, Calculator, FileDown, FolderOpen, GitCompare } from 'lucide-react'
import { API } from '../../shared/api'
import { useLanguage, useTranslator } from '../../shared/language'
import {
  ATTENUATOR_MODEL_ID, ATTENUATOR_PROJECT_MAX_BYTES, RESISTANCE_KEYS, RESISTANCE_MAX, RESISTANCE_MIN,
  decodeAttenuatorProject, encodeAttenuatorProject, parseResistance, validAttenuatorInputs,
} from './attenuatorProject'
import type { AttenuatorInputs } from './attenuatorProject'
import TPadTolerance from './TPadTolerance'
import './AttenuatorWorkspace.css'

export type { AttenuatorInputs } from './attenuatorProject'

const S_PARAMETERS = ['s11', 's21', 's12', 's22'] as const

export type AttenuatorResult = Record<typeof S_PARAMETERS[number], [number, number]> & {
  model_id: string
  solver_version: string
}

type Calculation = { inputs: AttenuatorInputs, result: AttenuatorResult }
type ResistanceKey = typeof RESISTANCE_KEYS[number]
type ResistanceFields = Record<ResistanceKey, string>
type AttenuatorProps = { Comparison?: ComponentType<Calculation> }

const defaultFields: ResistanceFields = { left_ohm: '16.61', shunt_ohm: '66.93', right_ohm: '16.61' }
const labels: Record<ResistanceKey, string> = {
  left_ohm: 'R1 · Left series',
  shunt_ohm: 'R3 · Midpoint shunt',
  right_ohm: 'R2 · Right series',
}

const attenuatorTr = {
  'Resistive T-pad attenuator': 'Dirençli T tipi zayıflatıcı',
  'Ideal frequency-independent resistors with a 50 Ω reference at both ports.':
    'Her iki portta da 50 Ω referans empedansı kullanılır. İdeal dirençler frekanstan bağımsızdır.',
  'Port 1': 'Port 1',
  'Port 2': 'Port 2',
  'R1 and R2 are in series between the ports. R3 connects their midpoint to the common return.':
    'R1 ve R2 portlar arasında seri bağlıdır. R3 seri bağlantının orta noktasını ortak dönüş hattına bağlar.',
  'R1 · Left series': 'R1 · Sol seri direnç',
  'R3 · Midpoint shunt': 'R3 · Orta nokta paralel direnci',
  'R2 · Right series': 'R2 · Sağ seri direnç',
  'Enter {min} to {max} Ω.': '{min} ile {max} Ω arasında bir değer girin.',
  Calculate: 'Hesapla',
  'Calculating…': 'Hesaplanıyor…',
  'Open project': 'Projeyi aç',
  'Save project': 'Projeyi kaydet',
  'Opening project…': 'Proje açılıyor…',
  'Project opened. Calculate to update the results.': 'Proje açıldı. Sonuçları görmek için hesaplayın.',
  'The project could not be opened.': 'Proje açılamadı.',
  'The project file is too large.': 'Proje dosyası çok büyük.',
  'The project file contains invalid JSON.': 'Proje dosyasındaki JSON geçersiz.',
  'Unsupported attenuator project format or version.': 'Zayıflatıcı proje biçimi veya sürümü desteklenmiyor.',
  'The project contains invalid resistance values.': 'Projede geçersiz direnç değerleri var.',
  'The attenuator could not be calculated.': 'Zayıflatıcı hesaplanamadı.',
  'Calculate to view the S-parameters.': 'S parametrelerini görmek için hesaplayın.',
  'S-parameters': 'S parametreleri',
  Parameter: 'Parametre',
  Magnitude: 'Genlik',
  'Magnitude (dB)': 'Genlik (dB)',
  'Negative infinity decibels': 'Eksi sonsuz desibel',
  'Solver version': 'Çözücü sürümü',
  'Compare with a measurement': 'Ölçümle karşılaştır',
  'Hide comparison': 'Karşılaştırmayı gizle',
}

function isAttenuatorResult(value: unknown): value is AttenuatorResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return result.model_id === ATTENUATOR_MODEL_ID && typeof result.solver_version === 'string'
    && S_PARAMETERS.every((key) => {
      const parameter = result[key]
      return Array.isArray(parameter) && parameter.length === 2 && parameter.every(Number.isFinite)
    })
}

async function evaluateAttenuator(inputs: AttenuatorInputs, signal: AbortSignal): Promise<AttenuatorResult> {
  const response = await fetch(`${API}/api/simulations/resistive-attenuator`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(inputs),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const result: unknown = await response.json()
  if (!isAttenuatorResult(result)) throw new Error('Invalid attenuator result.')
  return result
}

function saveProject(inputs: AttenuatorInputs) {
  const file = new Blob([encodeAttenuatorProject(inputs)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'antennalab-attenuator.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function AttenuatorSchematic() {
  const t = useTranslator(attenuatorTr)
  return (
    <figure className="attenuator-schematic">
      <div aria-hidden="true">
        <div className="attenuator-rail">
          <span>{t('Port 1')}</span>
          <span className="attenuator-resistor">R1</span>
          <span className="attenuator-node" />
          <span className="attenuator-resistor">R2</span>
          <span>{t('Port 2')}</span>
        </div>
        <div className="attenuator-branch">
          <span className="attenuator-resistor">R3</span>
          <span className="attenuator-return" />
        </div>
      </div>
      <figcaption>{t('R1 and R2 are in series between the ports. R3 connects their midpoint to the common return.')}</figcaption>
    </figure>
  )
}

function AttenuatorTable({ result }: { result: AttenuatorResult }) {
  const t = useTranslator(attenuatorTr)
  const { locale } = useLanguage()
  const dbFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const magnitudeFormat = new Intl.NumberFormat(locale, { maximumSignificantDigits: 5 })
  const smallFormat = new Intl.NumberFormat(locale, { notation: 'scientific', maximumSignificantDigits: 5 })
  return (
    <table className="attenuator-table" aria-label={t('S-parameters')}>
      <thead>
        <tr>
          <th scope="col">{t('Parameter')}</th>
          <th scope="col">{t('Magnitude (dB)')}</th>
          <th scope="col">{t('Magnitude')}</th>
        </tr>
      </thead>
      <tbody>
        {S_PARAMETERS.map((parameter) => {
          const magnitude = Math.hypot(...result[parameter])
          const format = magnitude > 0 && magnitude < 0.0001 ? smallFormat : magnitudeFormat
          return (
            <tr key={parameter}>
              <th scope="row">{parameter.toUpperCase()}</th>
              <td>{magnitude === 0
                ? <span aria-label={t('Negative infinity decibels')}>−∞</span>
                : dbFormat.format(20 * Math.log10(magnitude))}</td>
              <td>{format.format(magnitude)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function AttenuatorWorkspace({ Comparison }: AttenuatorProps) {
  const t = useTranslator(attenuatorTr)
  const { locale } = useLanguage()
  const formId = useId()
  const projectPicker = useRef<HTMLInputElement>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const activeFile = useRef<File | null>(null)
  const [fields, setFields] = useState(defaultFields)
  const [calculation, setCalculation] = useState<Calculation | null>(null)
  const [calculating, setCalculating] = useState(false)
  const [openingProject, setOpeningProject] = useState(false)
  const [projectOpened, setProjectOpened] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showComparison, setShowComparison] = useState(false)

  const parsed = {
    left_ohm: parseResistance(fields.left_ohm),
    shunt_ohm: parseResistance(fields.shunt_ohm),
    right_ohm: parseResistance(fields.right_ohm),
  }
  const inputs = validAttenuatorInputs(parsed) ? parsed : null
  const busy = calculating || openingProject
  const formatResistance = new Intl.NumberFormat(locale, { useGrouping: false })
  const invalidResistance = t('Enter {min} to {max} Ω.', {
    min: formatResistance.format(RESISTANCE_MIN), max: formatResistance.format(RESISTANCE_MAX),
  })

  useEffect(() => () => {
    activeRequest.current?.abort()
    activeFile.current = null
  }, [])

  function updateField(key: ResistanceKey, value: string) {
    setFields((current) => ({ ...current, [key]: value }))
    setCalculation(null)
    setShowComparison(false)
    setProjectOpened(false)
    setError(null)
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inputs || activeRequest.current || activeFile.current) return
    const request = new AbortController()
    activeRequest.current = request
    setCalculating(true)
    setProjectOpened(false)
    setError(null)

    try {
      const result = await evaluateAttenuator(inputs, request.signal)
      if (!request.signal.aborted) setCalculation({ inputs, result })
    } catch {
      if (!request.signal.aborted) setError('The attenuator could not be calculated.')
    } finally {
      activeRequest.current = null
      if (!request.signal.aborted) setCalculating(false)
    }
  }

  async function openProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || activeFile.current || activeRequest.current) return
    setError(null)
    setProjectOpened(false)
    if (file.size > ATTENUATOR_PROJECT_MAX_BYTES) {
      setError('The project file is too large.')
      return
    }

    activeFile.current = file
    setOpeningProject(true)
    try {
      const text = await file.text()
      if (activeFile.current !== file) return
      try {
        const saved = decodeAttenuatorProject(text)
        setFields({
          left_ohm: String(saved.left_ohm),
          shunt_ohm: String(saved.shunt_ohm),
          right_ohm: String(saved.right_ohm),
        })
        setCalculation(null)
        setShowComparison(false)
        setProjectOpened(true)
      } catch (issue) {
        setError(issue instanceof Error ? issue.message : 'The project could not be opened.')
      }
    } catch {
      if (activeFile.current === file) setError('The project could not be opened.')
    } finally {
      if (activeFile.current === file) {
        activeFile.current = null
        setOpeningProject(false)
      }
    }
  }

  return (
    <div className="simulation-layout attenuator-layout">
      <section className="al-panel simulation-model" aria-labelledby={`${formId}-model`}>
        <h2 id={`${formId}-model`}>{t('Resistive T-pad attenuator')}</h2>
        <p className="ds-body">{t('Ideal frequency-independent resistors with a 50 Ω reference at both ports.')}</p>
        <AttenuatorSchematic />
        <form onSubmit={calculate}>
          <div className="al-fields">
            {RESISTANCE_KEYS.map((key) => {
              const id = `${formId}-${key}`
              const invalid = parsed[key] === null
              return (
                <div className="al-field" key={key}>
                  <label htmlFor={id}>{t(labels[key])} (Ω)</label>
                  <div className={`al-input${invalid ? ' invalid' : ''}`}>
                    <input id={id} type="text" inputMode="decimal" value={fields[key]}
                      autoComplete="off" disabled={busy} aria-invalid={invalid}
                      aria-describedby={invalid ? `${id}-error` : undefined}
                      onChange={(event) => updateField(key, event.currentTarget.value)} />
                    <span className="al-unit-tag" aria-hidden="true">Ω</span>
                  </div>
                  {invalid && <p id={`${id}-error`} className="al-field-error">{invalidResistance}</p>}
                </div>
              )
            })}
          </div>
          <div className="al-actions simulation-actions">
            <button className="al-btn primary" type="submit" disabled={!inputs || busy}>
              <Calculator size={16} aria-hidden="true" /> {t(calculating ? 'Calculating…' : 'Calculate')}
            </button>
          </div>
        </form>
        <div className="attenuator-project-actions">
          <input type="file" ref={projectPicker} accept=".json,application/json" onChange={openProject} hidden />
          <button className="al-btn ghost sm" type="button" disabled={busy} onClick={() => projectPicker.current?.click()}>
            <FolderOpen size={15} aria-hidden="true" /> {t('Open project')}
          </button>
          <button className="al-btn ghost sm" type="button" disabled={!inputs || busy}
            onClick={() => { if (inputs) saveProject(inputs) }}>
            <FileDown size={15} aria-hidden="true" /> {t('Save project')}
          </button>
        </div>
        {(openingProject || projectOpened) && <p className="attenuator-status" role="status">
          {t(openingProject ? 'Opening project…' : 'Project opened. Calculate to update the results.')}
        </p>}
        {error && <p className="al-error" role="alert">{t(error)}</p>}
      </section>
      <div className="attenuator-results">
        <section className="al-viz-card simulation-result" aria-labelledby={`${formId}-results`}>
          <h2 className="al-panel-head" id={`${formId}-results`}>
            <Activity size={17} aria-hidden="true" /> {t('S-parameters')}
          </h2>
          {calculation ? (
            <>
              <AttenuatorTable result={calculation.result} />
              <dl className="attenuator-result-meta">
                <div><dt>{t('Solver version')}</dt><dd>{calculation.result.solver_version}</dd></div>
              </dl>
              {Comparison && (
                <div className="attenuator-comparison-actions">
                  <button className="al-btn ghost sm" type="button"
                    aria-expanded={showComparison} aria-controls={`${formId}-comparison`}
                    onClick={() => setShowComparison((visible) => !visible)}>
                    <GitCompare size={15} aria-hidden="true" />
                    {t(showComparison ? 'Hide comparison' : 'Compare with a measurement')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="simulation-empty" role="status">
              {t(calculating ? 'Calculating…' : 'Calculate to view the S-parameters.')}
            </p>
          )}
        </section>
        {calculation && <TPadTolerance inputs={calculation.inputs} nominal={calculation.result} evaluate={evaluateAttenuator} />}
        {calculation && Comparison && (
          <div id={`${formId}-comparison`} hidden={!showComparison}>
            <Comparison {...calculation} />
          </div>
        )}
      </div>
    </div>
  )
}
