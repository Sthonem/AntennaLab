import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useLanguage, useTranslator } from '../../shared/language'
import { MAX_T_PAD_TOLERANCE, tPadToleranceCorners } from './resistorToleranceStudy'
import type { AttenuatorInputs } from './attenuatorProject'
import type { AttenuatorResult } from './AttenuatorWorkspace'

const toleranceTr = {
  'Resistor tolerance study': 'Direnç toleransı analizi',
  'Each case uses the lower or upper tolerance limit of each resistor. The table summarizes the simulated corners.':
    'Her durumda her direncin alt veya üst tolerans sınırı kullanılır. Tablo, simüle edilen köşe durumlarını özetler.',
  'Tolerance (%)': 'Tolerans (%)',
  'Run tolerance study': 'Tolerans analizini çalıştır',
  'Running tolerance study…': 'Tolerans analizi çalışıyor…',
  'Enter a number from 0 to {max}.': '0 ile {max} arasında bir sayı girin.',
  'The tolerance extends beyond the supported resistance range.': 'Tolerans, desteklenen direnç aralığının dışına taşıyor.',
  'The tolerance study could not be completed.': 'Tolerans analizi tamamlanamadı.',
  '{count} cases evaluated': '{count} durum hesaplandı',
  'Insertion loss range (dB)': 'Ekleme kaybı aralığı (dB)',
  'Lowest return loss (dB)': 'En düşük geri dönüş kaybı (dB)',
}

type TPadToleranceProps = {
  inputs: AttenuatorInputs
  nominal: AttenuatorResult
  evaluate: (inputs: AttenuatorInputs, signal: AbortSignal) => Promise<AttenuatorResult>
}

const lossDb = (pair: [number, number]) => -20 * Math.log10(Math.hypot(...pair))

export default function TPadTolerance({ inputs, nominal, evaluate }: TPadToleranceProps) {
  const id = useId()
  const t = useTranslator(toleranceTr)
  const { locale } = useLanguage()
  const [field, setField] = useState('1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [results, setResults] = useState<AttenuatorResult[] | null>(null)
  const active = useRef<AbortController | null>(null)
  const text = field.trim()
  const percent = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text) ? Number(text.replace(',', '.')) : NaN
  const corners = tPadToleranceCorners(inputs, percent)
  const invalidTolerance = !Number.isFinite(percent) || percent < 0 || percent > MAX_T_PAD_TOLERANCE
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })

  useEffect(() => () => active.current?.abort(), [])

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!corners || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(false)
    setResults(null)
    try {
      const next = []
      if (percent === 0) next.push(nominal)
      else {
        for (const corner of corners) {
          const result = await evaluate(corner, controller.signal)
          if (controller.signal.aborted) return
          next.push(result)
        }
      }
      setResults(next)
    } catch {
      if (!controller.signal.aborted) setError(true)
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <section className="al-viz-card simulation-result" aria-labelledby={`${id}-heading`}>
      <h2 className="al-panel-head" id={`${id}-heading`}>{t('Resistor tolerance study')}</h2>
      <p className="al-hint">{t('Each case uses the lower or upper tolerance limit of each resistor. The table summarizes the simulated corners.')}</p>
      <form onSubmit={run}>
        <div className="al-field coax-mesh">
          <label htmlFor={`${id}-tolerance`}>{t('Tolerance (%)')}</label>
          <div className={`al-input${invalidTolerance ? ' invalid' : ''}`}>
            <input id={`${id}-tolerance`} type="text" inputMode="decimal" value={field}
              disabled={busy} aria-invalid={invalidTolerance}
              aria-describedby={!corners ? `${id}-tolerance-error` : undefined}
              onChange={(event) => { setField(event.currentTarget.value); setResults(null); setError(false) }} />
          </div>
          {!corners && <p className="al-field-error" id={`${id}-tolerance-error`}>
            {invalidTolerance ? t('Enter a number from 0 to {max}.', { max: MAX_T_PAD_TOLERANCE })
              : t('The tolerance extends beyond the supported resistance range.')}
          </p>}
        </div>
        <div className="al-actions simulation-actions">
          <button className="al-btn ghost sm" type="submit" disabled={!corners || busy}>
            {t(busy ? 'Running tolerance study…' : 'Run tolerance study')}
          </button>
        </div>
      </form>
      {error && <p className="al-error" role="alert">{t('The tolerance study could not be completed.')}</p>}
      {results && (
        <>
          <p className="al-hint" role="status">{t('{count} cases evaluated', { count: results.length.toLocaleString(locale) })}</p>
          <table className="attenuator-table" aria-labelledby={`${id}-heading`}>
            <tbody>
              <tr>
                <th scope="row">{t('Insertion loss range (dB)')}</th>
                <td>{format.format(Math.min(...results.map(({ s21 }) => lossDb(s21))))}–{format.format(Math.max(...results.map(({ s21 }) => lossDb(s21))))}</td>
              </tr>
              <tr>
                <th scope="row">{t('Lowest return loss (dB)')}</th>
                <td>{format.format(Math.min(...results.flatMap(({ s11, s22 }) => [lossDb(s11), lossDb(s22)])))}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
