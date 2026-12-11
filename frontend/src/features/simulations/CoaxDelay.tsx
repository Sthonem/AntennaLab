import { useId } from 'react'
import { useLanguage, useTranslator } from '../../shared/language'
import { TouchstonePlot } from '../measurements/TouchstoneResults'
import { coaxGroupDelayPs, summarizeCoaxDelay } from './coaxGroupDelay'
import type { CoaxResult } from './coaxProject'

const delayTr = {
  'Group delay': 'Grup gecikmesi',
  'Analytical delay is {delay} ps.': 'Analitik gecikme {delay} ps.',
  Parameter: 'Parametre',
  'Delay range (ps)': 'Gecikme aralığı (ps)',
  'Max. deviation (ps)': 'En büyük sapma (ps)',
  'Group delay versus frequency': 'Frekansa göre grup gecikmesi',
  'Analytical reference': 'Analitik referans',
}

const DIRECTIONS = ['s21', 's12'] as const

export default function CoaxDelay({ result }: { result: CoaxResult }) {
  const heading = useId()
  const { locale } = useLanguage()
  const t = useTranslator(delayTr)
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const frequencyHz = result.frequency_hz
  const delays = DIRECTIONS.map((parameter) => ({ parameter, values: coaxGroupDelayPs(frequencyHz, result[parameter]) }))
  const series = [
    ...delays.map(({ parameter, values }) => ({ label: parameter.toUpperCase(), frequencyHz, trace: { delay: values } })),
    { label: t('Analytical reference'), frequencyHz, trace: { delay: frequencyHz.map(() => result.reference_delay_ps) } },
  ]

  return (
    <details className="measurement-table">
      <summary id={heading}>{t('Group delay')}</summary>
      <p className="al-hint">{t('Analytical delay is {delay} ps.', { delay: format.format(result.reference_delay_ps) })}</p>
      <TouchstonePlot series={series} mode="delay" axisLabel="ps" plotLabel={t('Group delay versus frequency')} />
      <table aria-labelledby={heading}>
        <thead>
          <tr><th scope="col">{t('Parameter')}</th><th scope="col">{t('Delay range (ps)')}</th><th scope="col">{t('Max. deviation (ps)')}</th></tr>
        </thead>
        <tbody>
          {delays.map(({ parameter, values }) => {
            const stats = summarizeCoaxDelay(values, result.reference_delay_ps)
            return (
              <tr key={parameter}>
                <th scope="row">{parameter.toUpperCase()}</th>
                <td>{stats ? `${format.format(stats.min)}–${format.format(stats.max)}` : '—'}</td>
                <td>{stats ? format.format(stats.maxError) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </details>
  )
}
