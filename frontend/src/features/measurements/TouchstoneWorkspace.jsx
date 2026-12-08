import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Download, FileUp, X } from 'lucide-react'
import { useLanguage, useTranslator } from '../../shared/language'
import { compareTraces } from './compareTraces.js'
import { encodeMeasurementProject, PROJECT_MAX_BYTES, PROJECT_NOTES_LIMIT } from './measurementProject.js'
import { formatTraceNumber, TouchstonePlot, TouchstoneTable } from './TouchstoneResults'
import { MeasurementFileError, TOUCHSTONE_MAX_BYTES, TOUCHSTONE_MAX_POINTS } from './touchstone.js'
import { measurementsTr, translateMeasurementError } from './tr'

const FILE_LIMIT_MIB = TOUCHSTONE_MAX_BYTES / 1024 ** 2
const COMPARISON_ERRORS = {
  'port-count': 'The files have different port counts.',
  'reference-impedance': 'The files have different reference impedances.',
  trace: 'This S-parameter is missing in one of the files.',
  'no-overlap': 'The frequency sweeps do not overlap.',
  'no-overlap-samples': 'One file has no recorded points inside the common frequency range.',
}

function TraceDetails({ title, document }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const { data } = document
  return (
    <dl className="measurement-readouts touchstone-readouts">
      <div className="touchstone-readout-file"><dt>{title}</dt><dd>{document.filename}</dd></div>
      <div><dt>{t('Source format')}</dt><dd>{t('{count}-port', { count: data.ports.toLocaleString(locale) })} · {data.unit} · {data.format}</dd></div>
      <div><dt>{t('Reference impedance')}</dt><dd>{formatTraceNumber(data.resistanceOhms, locale, 12)} Ω</dd></div>
      <div><dt>{t('Frequency points')}</dt><dd>{data.frequencyHz.length.toLocaleString(locale)}</dd></div>
    </dl>
  )
}

function ComparisonSummary({ delta }) {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  if (!delta) return <p className="al-hint" role="status">{t('No exact frequency matches with defined magnitudes. Showing the recorded points in the common range.')}</p>
  if (delta.meanDb == null) return <p className="al-hint" role="status">{t('Magnitude differences exceed the supported numeric range.')}</p>
  const db = (value) => value.toLocaleString(locale, {
    minimumFractionDigits: 3, maximumFractionDigits: 3, notation: Math.abs(value) >= 1e21 ? 'scientific' : 'standard',
  })
  return (
    <p className="al-hint" role="status">
      {t('B − A at {count} exact frequency matches · Mean {mean} dB · Largest absolute difference {maximum} dB', {
        count: delta.sampleCount.toLocaleString(locale), mean: db(delta.meanDb), maximum: db(delta.maxAbsDb),
      })}
    </p>
  )
}

function saveProjectFile(project) {
  const file = new Blob([encodeMeasurementProject(project)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'measurements.antennalab'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function TouchstoneWorkspace() {
  const { locale } = useLanguage()
  const t = useTranslator(measurementsTr)
  const fileInput = useRef(null)
  const comparisonInput = useRef(null)
  const projectInput = useRef(null)
  const activeReader = useRef(null)
  const [document, setDocument] = useState(null)
  const [comparisonDocument, setComparisonDocument] = useState(null)
  const [fixtureConfirmed, setFixtureConfirmed] = useState(false)
  const [loadingFile, setLoadingFile] = useState(null)
  const [error, setError] = useState(null)
  const [parameter, setParameter] = useState('S11')
  const [mode, setMode] = useState('db')
  const [notes, setNotes] = useState('')

  useEffect(() => () => {
    activeReader.current?.terminate()
    activeReader.current = null
  }, [])

  function openFile(event, target) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file || activeReader.current) return

    setError(null)
    const isProject = target === 'project'
    if (file.size > (isProject ? PROJECT_MAX_BYTES : TOUCHSTONE_MAX_BYTES)) {
      const detail = isProject
        ? new MeasurementFileError('The project exceeds the supported file size.')
        : new MeasurementFileError('The file is larger than {size}.', { values: { size: `${FILE_LIMIT_MIB} MiB` } })
      setError({ filename: file.name, detail })
      return
    }

    const readFailure = { source: 'The selected file could not be read.' }
    const showError = ({ source, ...options }) => setError({
      filename: file.name, detail: new MeasurementFileError(source, options),
    })
    let worker
    try {
      // Keep file decoding and parsing off the UI thread, including restored projects.
      worker = new Worker(new URL('./measurementReader.js', import.meta.url), { type: 'module' })
    } catch {
      showError(readFailure)
      return
    }
    activeReader.current = worker
    setLoadingFile(file.name)

    function finish() {
      if (activeReader.current !== worker) return false
      worker.terminate()
      activeReader.current = null
      setLoadingFile(null)
      return true
    }

    function fail(event) {
      event?.preventDefault()
      if (finish()) showError(readFailure)
    }

    worker.onerror = fail
    worker.onmessageerror = fail
    worker.onmessage = ({ data: { result, error: messageError } }) => {
      if (!finish()) return
      if (messageError) {
        showError(messageError)
      } else if (isProject) {
        setDocument(result.files[0])
        setComparisonDocument(result.files[1] ?? null)
        setFixtureConfirmed(result.fixtureConfirmed)
        setParameter(result.parameter)
        setMode(result.mode)
        setNotes(result.notes)
      } else {
        setFixtureConfirmed(false)
        if (target === 'comparison') {
          setComparisonDocument(result)
        } else {
          setDocument(result)
          setComparisonDocument(null)
          setParameter(result.data.ports === 2 ? 'S21' : 'S11')
          setNotes('')
        }
      }
    }
    try {
      worker.postMessage({ file, isProject })
    } catch {
      fail()
    }
  }

  function clearFile() {
    setDocument(null)
    setComparisonDocument(null)
    setFixtureConfirmed(false)
    setError(null)
    setNotes('')
  }

  const data = document?.data
  const comparison = useMemo(() => comparisonDocument && compareTraces(data, comparisonDocument.data, parameter),
    [data, comparisonDocument, parameter])
  const overlay = comparison?.ok && fixtureConfirmed
  const series = useMemo(() => overlay ? [
    { label: `A · ${document.filename}`, ...comparison.first },
    { label: `B · ${comparisonDocument.filename}`, ...comparison.second },
  ] : document ? [{
    label: document.filename,
    frequencyHz: data.frequencyHz,
    trace: data.traces[parameter],
  }] : [], [overlay, document, comparisonDocument, comparison, data, parameter])

  return (
    <section className="touchstone-workspace" aria-labelledby="touchstone-heading">
      <div className="measurement-heading">
        <div>
          <h1 id="touchstone-heading">{t('Touchstone viewer')}</h1>
          <p>{t('For fixed civilian RF components such as filters and attenuators. Files are opened locally.')}</p>
        </div>
      </div>
      <div className="touchstone-toolbar">
        <input ref={fileInput} id="touchstone-file" type="file" accept=".s1p,.s2p" hidden onChange={(event) => openFile(event, 'primary')} />
        <input ref={comparisonInput} id="comparison-file" type="file" accept=".s1p,.s2p" hidden onChange={(event) => openFile(event, 'comparison')} />
        <input ref={projectInput} id="measurement-project" type="file" accept=".antennalab" hidden onChange={(event) => openFile(event, 'project')} />
        <button type="button" className="al-btn primary" disabled={loadingFile !== null}
          onClick={() => fileInput.current.click()} aria-describedby="touchstone-file-limits">
          <FileUp size={16} aria-hidden="true" /> {t('Open Touchstone file')}
        </button>
        {document && (
          <button type="button" className="al-btn ghost" disabled={loadingFile !== null}
            onClick={() => comparisonInput.current.click()}>
            <FileUp size={16} aria-hidden="true" /> {t(comparisonDocument ? 'Replace comparison file' : 'Add comparison file')}
          </button>
        )}
        <button type="button" className="al-btn ghost" disabled={loadingFile !== null}
          onClick={() => projectInput.current.click()}>
          <FileUp size={16} aria-hidden="true" /> {t('Open project')}
        </button>
        {document && (
          <button type="button" className="al-btn ghost" disabled={loadingFile !== null} onClick={() => saveProjectFile({
            files: comparisonDocument ? [document, comparisonDocument] : [document], parameter, mode, fixtureConfirmed, notes,
          })}>
            <Download size={16} aria-hidden="true" /> {t('Save project')}
          </button>
        )}
        {(document || error) && (
          <button type="button" className="al-btn ghost" disabled={loadingFile !== null} onClick={clearFile}>
            <X size={16} aria-hidden="true" /> {t(document ? 'Clear files' : 'Clear error')}
          </button>
        )}
        <span className="al-hint" id="touchstone-file-limits">
          {t('.s1p and .s2p · Up to {size} and {count} points', {
            size: `${FILE_LIMIT_MIB.toLocaleString(locale)} MiB`, count: TOUCHSTONE_MAX_POINTS.toLocaleString(locale),
          })}
        </span>
      </div>
      {loadingFile && (
        <p className="measurement-loading" role="status"><Activity size={17} aria-hidden="true" /> {t('Reading {filename}…', { filename: loadingFile })}</p>
      )}
      {error && (
        <div className="al-error" role="alert">
          {t("Couldn't open {filename}. {message}", {
            filename: error.filename, message: translateMeasurementError(error.detail, t, locale),
          })}
        </div>
      )}
      {data && (
        <>
          <TraceDetails title={t('File A')} document={document} />
          {comparisonDocument && (
            <>
              <TraceDetails title={t('File B')} document={comparisonDocument} />
              <div className="touchstone-toolbar">
                {comparison.ok ? (
                  <label className="touchstone-fixture">
                    <input type="checkbox" checked={fixtureConfirmed} onChange={(event) => setFixtureConfirmed(event.target.checked)} />
                    {t('Both files use the same fixture and port mapping')}
                  </label>
                ) : <p className="al-hint" role="status">{t(COMPARISON_ERRORS[comparison.reason])}</p>}
                <button type="button" className="al-btn ghost sm" disabled={loadingFile !== null} onClick={() => {
                  setComparisonDocument(null)
                  setFixtureConfirmed(false)
                }}>{t('Remove comparison file')}</button>
              </div>
            </>
          )}
          <section className="al-viz-card" aria-labelledby="touchstone-response-heading">
            <div className="measurement-card-head">
              <h2 id="touchstone-response-heading">{t('Frequency response')}</h2>
              <div className="touchstone-result-controls">
                <div className="al-chips" role="group" aria-label={t('S-parameter')}>
                  {Object.keys(data.traces).map((key) => (
                    <button key={key} type="button" className={`al-chip${parameter === key ? ' on' : ''}`}
                      aria-pressed={parameter === key} onClick={() => setParameter(key)}>{key}</button>
                  ))}
                </div>
                <div className="al-chips" role="group" aria-label={t('Plot mode')}>
                  <button type="button" className={`al-chip${mode === 'db' ? ' on' : ''}`}
                    aria-pressed={mode === 'db'} onClick={() => setMode('db')}>{t('Magnitude')}</button>
                  <button type="button" className={`al-chip${mode === 'phaseDeg' ? ' on' : ''}`}
                    aria-pressed={mode === 'phaseDeg'} onClick={() => setMode('phaseDeg')}>{t('Phase')}</button>
                </div>
              </div>
            </div>
            {overlay && mode === 'db' && <ComparisonSummary delta={comparison.deltaDb} />}
            <TouchstonePlot series={series} mode={mode} parameter={parameter} rangeHz={overlay ? comparison.rangeHz : undefined} />
            <TouchstoneTable series={series} mode={mode} parameter={parameter} />
          </section>
          <label className="touchstone-notes">
            {t('Source and fixture notes')}
            <textarea maxLength={PROJECT_NOTES_LIMIT} rows={3} value={notes}
              onChange={(event) => setNotes(event.target.value)} />
          </label>
        </>
      )}
    </section>
  )
}
