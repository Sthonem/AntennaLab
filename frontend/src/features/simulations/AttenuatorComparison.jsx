import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language'
import { formatTraceNumber, TouchstonePlot } from '../measurements/TouchstoneResults'
import { MeasurementFileError, TOUCHSTONE_MAX_BYTES } from '../measurements/touchstone'
import { measurementsTr, translateMeasurementError } from '../measurements/tr'
import '../measurements/Measurements.css'

const exampleNotes = 'https://github.com/jankae/LibreVNA/blob/c813f1c193f40e271c90a1124acc6b20f6c529ef/Documentation/Measurements/Measurements.md#mini-circuits_vat-6'
const exampleFile = 'https://github.com/jankae/LibreVNA/blob/c813f1c193f40e271c90a1124acc6b20f6c529ef/Documentation/Measurements/Mini-circuits_VAT-6%2B.s2p'

const turkish = {
  ...measurementsTr,
  'Open measurement (.s2p)': 'Ölçüm dosyasını aç (.s2p)',
  'The comparison requires a two-port Touchstone file with a shared 50 Ω reference.':
    'Karşılaştırma için ortak 50 Ω referanslı, iki portlu bir Touchstone dosyası gerekli.',
  'Use a 50 Ω wired attenuator measurement with known calibration and reference planes. The ideal model has no parasitics or fixture losses.':
    'Kalibrasyonu ve referans düzlemleri bilinen 50 Ω bağlantılı bir zayıflatıcı ölçümü kullanın. İdeal modelde parazitik etkiler ve test düzeneği kayıpları hesaba katılmaz.',
  'Public example': 'Açık ölçüm örneği',
  'Measurement notes': 'Ölçüm notları',
  'Reading measurement…': 'Ölçüm okunuyor…',
  'Ideal model': 'İdeal model',
  'Measured − model': 'Ölçüm − model',
  '{count} measured frequencies · Mean {mean} dB · Largest absolute difference {maximum} dB':
    '{count} ölçüm frekansı · Ortalama {mean} dB · En büyük mutlak fark {maximum} dB',
  'No usable S21 magnitude difference was found.': 'Kullanılabilir S21 büyüklük farkı bulunamadı.',
}

export default function AttenuatorComparison({ result }) {
  const { locale } = useLanguage()
  const t = useTranslator(turkish)
  const input = useRef(null)
  const activeReader = useRef(null)
  const [measurement, setMeasurement] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => () => {
    activeReader.current?.terminate()
    activeReader.current = null
  }, [])

  function openMeasurement(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file || activeReader.current) return
    setMeasurement(null)
    setError(null)
    if (!/\.s2p$/i.test(file.name)) {
      setError(new MeasurementFileError('The comparison requires a two-port Touchstone file with a shared 50 Ω reference.'))
      return
    }
    if (file.size > TOUCHSTONE_MAX_BYTES) {
      setError(new MeasurementFileError('The file is larger than {size}.', { values: { size: '2 MiB' } }))
      return
    }

    const readFailure = 'The selected file could not be read.'
    let worker
    try {
      worker = new Worker(new URL('../measurements/measurementReader.js', import.meta.url), { type: 'module' })
    } catch {
      setError(new MeasurementFileError(readFailure))
      return
    }
    activeReader.current = worker
    setLoading(true)

    function finish() {
      if (activeReader.current !== worker) return false
      worker.terminate()
      activeReader.current = null
      setLoading(false)
      return true
    }

    function fail(event) {
      event?.preventDefault()
      if (finish()) setError(new MeasurementFileError(readFailure))
    }

    worker.onerror = fail
    worker.onmessageerror = fail
    worker.onmessage = ({ data: { result: document, error: detail } }) => {
      if (!finish()) return
      if (detail) setError(new MeasurementFileError(detail.source, detail))
      else if (document.data.ports !== 2 || document.data.resistanceOhms !== 50) {
        setError(new MeasurementFileError('The comparison requires a two-port Touchstone file with a shared 50 Ω reference.'))
      } else setMeasurement(document.data)
    }
    try {
      worker.postMessage({ file, isProject: false })
    } catch {
      fail()
    }
  }

  const modelDb = 20 * Math.log10(Math.hypot(...result.s21))
  const differences = measurement?.traces.S21.db
    .filter((value) => value != null)
    .map((value) => value - modelDb) ?? []
  const count = differences.length
  const mean = differences.reduce((sum, value) => sum + value / count, 0)
  const maximum = differences.reduce((max, value) => Math.max(max, Math.abs(value)), 0)

  return (
    <div className="attenuator-comparison">
      <p className="al-hint">
        {t('Use a 50 Ω wired attenuator measurement with known calibration and reference planes. The ideal model has no parasitics or fixture losses.')}
      </p>
      <div className="al-actions touchstone-toolbar">
        <button type="button" className="al-btn ghost sm" disabled={loading} onClick={() => input.current?.click()}>
          <FileUp size={15} aria-hidden="true" /> {t('Open measurement (.s2p)')}
        </button>
        <input ref={input} aria-label={t('Open measurement (.s2p)')} type="file" accept=".s2p" hidden onChange={openMeasurement} />
        <a className="al-btn ghost sm" href={exampleFile} target="_blank" rel="noreferrer">{t('Public example')} · VAT-6+</a>
        <a className="al-btn ghost sm" href={exampleNotes} target="_blank" rel="noreferrer">{t('Measurement notes')}</a>
      </div>
      {loading && <p role="status">{t('Reading measurement…')}</p>}
      {error && <p className="al-error" role="alert">{translateMeasurementError(error, t, locale)}</p>}
      {measurement && <>
        <TouchstonePlot parameter="S21" mode="db" series={[
          { label: measurement.filename, frequencyHz: measurement.frequencyHz, trace: measurement.traces.S21 },
          { label: t('Ideal model'), frequencyHz: measurement.frequencyHz,
            trace: { db: measurement.frequencyHz.map(() => modelDb) } },
        ]} />
        <p className="al-hint" role="status">
          {count > 0 && Number.isFinite(mean) && Number.isFinite(maximum) ? <>
            {t('Measured − model')} · {t('{count} measured frequencies · Mean {mean} dB · Largest absolute difference {maximum} dB', {
              count: count.toLocaleString(locale), mean: formatTraceNumber(mean, locale, 4),
              maximum: formatTraceNumber(maximum, locale, 4),
            })}
          </> : t('No usable S21 magnitude difference was found.')}
        </p>
      </>}
    </div>
  )
}
