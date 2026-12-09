import { Ruler } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language.jsx'
import './DesignReadouts.css'

const summaryKeys = {
  wavelength: ['wavelength', 'half', 'quarter'],
  dipole: ['total_length', 'arm_length', 'wavelength'],
  monopole: ['length', 'ground_radius', 'wavelength'],
  microstrip_patch: ['width', 'length', 'efficiency'],
  yagi_uda: ['boom_len', 'n_elements', 'gain'],
  helical: ['diameter', 'axial_length', 'gain'],
  pyramidal_horn: ['aperture_width', 'aperture_height', 'horn_length', 'gain'],
  linear_array: ['element_spacing', 'array_length', 'directivity_cheby', 'hpbw'],
}

const readoutsTr = {
  'Design results': 'Tasarım sonuçları',
  'Additional design results': 'Diğer tasarım sonuçları',
  Result: 'Sonuç',
  Value: 'Değer',
  'Modeled −10 dB bandwidth': 'Modellenen −10 dB bant genişliği',
}

function formatValue({ value, unit }, locale) {
  const maximumFractionDigits = Math.abs(value) >= 100 ? 2 : 3
  if (unit === '%') {
    return (value / 100).toLocaleString(locale, { style: 'percent', maximumFractionDigits })
  }
  const number = value.toLocaleString(locale, {
    maximumFractionDigits,
    useGrouping: Boolean(unit) && Number.isInteger(value),
  })
  return unit ? `${number} ${unit}` : number
}

export default function DesignReadouts({ antennaName, outputs, response }) {
  const { locale } = useLanguage()
  const t = useTranslator(readoutsTr)
  const keys = summaryKeys[antennaName] ?? outputs.slice(0, 3).map(({ key }) => key)
  const byKey = new Map(outputs.map((output) => [output.key, output]))
  const summary = keys.map((key) => byKey.get(key)).filter(Boolean)
  const details = outputs.filter(({ key }) => !keys.includes(key))

  const modeledBandwidth = response?.s11_threshold_band?.bandwidth_mhz
  if (antennaName === 'microstrip_patch' && Number.isFinite(modeledBandwidth)) {
    summary.push({
      key: 'modeled_bandwidth',
      label: t('Modeled −10 dB bandwidth'),
      value: modeledBandwidth,
      unit: 'MHz',
    })
  }

  return (
    <section className="al-viz-card design-readouts" aria-labelledby="design-results-heading">
      <h2 id="design-results-heading"><Ruler size={17} aria-hidden="true" /> {t('Design results')}</h2>
      {summary.length > 0 && (
        <dl className="design-readouts-summary">
          {summary.map((output) => (
            <div key={output.key} className="design-readouts-tile" data-output-key={output.key}>
              <dt>{output.label}</dt>
              <dd>{formatValue(output, locale)}</dd>
            </div>
          ))}
        </dl>
      )}
      {details.length > 0 && (
        <details className="design-readouts-details" key={antennaName}>
          <summary>{t('Additional design results')}</summary>
          <table className="design-readouts-table">
            <caption className="sr-only">{t('Additional design results')}</caption>
            <thead>
              <tr><th scope="col">{t('Result')}</th><th scope="col">{t('Value')}</th></tr>
            </thead>
            <tbody>
              {details.map((output) => (
                <tr key={output.key} data-output-key={output.key}>
                  <th scope="row">{output.label}</th><td>{formatValue(output, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  )
}
