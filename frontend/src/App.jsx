import { Fragment, useEffect, useRef, useState } from 'react'
import {
  Activity, ArrowLeft, BookOpen, Check, CircuitBoard, Code, Crosshair,
  Download, ExternalLink, FileBox, FileCode2, Info, Layers, Link2, Loader2,
  OctagonAlert, Radio, RefreshCw, RotateCcw, ShieldAlert, SlidersHorizontal, TriangleAlert, X,
} from 'lucide-react'
import ThemeSwitch from './ThemeSwitch'
import { WORKSPACES, WorkspaceLinks } from './workspaces'
import BrandMark from './shared/BrandMark'
import DeveloperCredit from './shared/DeveloperCredit'
import LanguageSwitch from './shared/LanguageSwitch'
import { API } from './shared/api'
import { useLanguage, useTranslator } from './shared/language.jsx'
import { GeometryPlot, PolarPattern, S11Chart, SensitivityChart } from './features/calculator/Charts'
import ChartCard from './features/calculator/ChartCard'
import DesignReadouts from './features/calculator/DesignReadouts'
import { calculatorTr } from './features/calculator/tr.js'
import './Calculator.css'

const UNITS = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1 }
const REPO_URL = 'https://github.com/Sthonem/AntennaLab'
const FORMULAS_URL = 'https://github.com/Sthonem/AntennaLab/blob/main/FORMULAS.md'

const ROUTE_BASE = WORKSPACES.calculator.path

function parseHashParams() {
  const hash = window.location.hash.replace(/^#/, '')
  const qi = hash.indexOf('?')
  if (qi === -1) return {}
  try {
    return Object.fromEntries(new URLSearchParams(hash.slice(qi + 1)))
  } catch {
    return {}
  }
}

// Retry a request a few times with backoff — survives Render free-tier cold starts.
async function fetchRetry(url, opts, tries = 4) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    opts?.signal?.throwIfAborted()
    try {
      const r = await fetch(url, opts)
      if (!r.ok && !(opts?.method === 'POST' && r.status === 422)) throw new Error(`HTTP ${r.status}`)
      return r
    } catch (e) {
      lastErr = e
      if (opts?.signal?.aborted) throw e
      if (i < tries - 1) await new Promise((res) => setTimeout(res, 1800 * (i + 1)))
    }
  }
  throw lastErr
}

const FLAGSHIP = 'microstrip_patch'

const SEV = {
  CRITICAL: { c: 'var(--crit)', bg: 'var(--crit-soft)', bd: 'var(--crit-line)', Icon: OctagonAlert },
  WARNING: { c: 'var(--warn)', bg: 'var(--warn-soft)', bd: 'var(--warn-line)', Icon: TriangleAlert },
  INFO: { c: 'var(--info)', bg: 'var(--info-soft)', bd: 'var(--info-line)', Icon: Info },
}

function freqDisplay(hz) {
  if (hz >= 1e9) return [hz / 1e9, 'GHz']
  if (hz >= 1e6) return [hz / 1e6, 'MHz']
  return [hz / 1e3, 'kHz']
}

function WakingState({ compact = false }) {
  const t = useTranslator(calculatorTr)
  return (
    <div className={'al-waking' + (compact ? ' compact' : '')} role="status" aria-live="polite">
      <Loader2 size={compact ? 18 : 22} className="al-spin" aria-hidden="true" />
      <div>
        <div className="al-waking-t">{t('Connecting to the calculation engine…')}</div>
        <div className="al-waking-s">{t('The first request may take longer.')}</div>
      </div>
    </div>
  )
}

function CopyLink() {
  const t = useTranslator(calculatorTr)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
    } catch {
      // Fallback for browsers/contexts without clipboard API.
      const ta = document.createElement('textarea')
      ta.value = window.location.href
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch { /* ignore */ }
      document.body.removeChild(ta)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  return (
    <button
      className={'al-btn ghost' + (copied ? ' ok' : '')}
      onClick={copy}
      aria-label={t('Copy a shareable link to this design')}
    >
      {copied ? <Check size={16} /> : <Link2 size={16} />} {t(copied ? 'Link copied' : 'Copy link')}
    </button>
  )
}

function DownloadButton({ icon: Icon, label, onRun, primary = false, disabled = false }) {
  const t = useTranslator(calculatorTr)
  const [state, setState] = useState('idle') // idle | loading | error
  const run = async () => {
    if (state === 'loading') return
    setState('loading')
    try {
      await onRun()
      setState('idle')
    } catch {
      setState('error')
      setTimeout(() => setState('idle'), 2600)
    }
  }
  const Cmp = state === 'loading' ? Loader2 : state === 'error' ? TriangleAlert : Icon
  return (
    <button
      className={'al-btn ' + (primary ? 'primary' : 'ghost') + (state === 'error' ? ' err' : '')}
      onClick={run}
      disabled={disabled || state === 'loading'}
      aria-label={state === 'error' ? t('{label} unavailable', { label }) : label}
    >
      <Cmp size={16} className={state === 'loading' ? 'al-spin' : undefined} aria-hidden="true" />
      {state === 'error' ? t('Unavailable') : label}
    </button>
  )
}

function AboutPanel({ onClose, antennaCount, substrateCount }) {
  const t = useTranslator(calculatorTr)
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="al-modal-overlay" onClick={onClose}>
      <div
        className="al-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="al-about-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="al-modal-head">
          <div className="al-modal-title" id="al-about-title"><BrandMark size={26} /> {t('About AntennaLab')}</div>
          <button className="al-icon-btn" onClick={onClose} aria-label={t('Close about panel')} ref={closeRef}>
            <X size={18} />
          </button>
        </div>
        <div className="al-modal-body">
          <p>
            {t('AntennaLab is an analytical RF antenna design assistant. Enter a target frequency and select an antenna type and substrate. AntennaLab uses analytical formulas to estimate geometry, radiation patterns and S11 response where available.')}
          </p>
          {antennaCount > 0 && substrateCount > 0 && (
            <p className="al-about-catalogue">{t('{types} antenna types · {substrates} substrates', { types: antennaCount, substrates: substrateCount })}</p>
          )}

          <div className="al-disclaimer" style={{ margin: '4px 0' }}>
            <ShieldAlert size={15} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
            <span>
              {t('Initial analytical dimensions are a starting point. Verify performance with full-wave EM simulation (HFSS / CST / openEMS) or measurement before fabrication.')}
            </span>
          </div>

          <div className="al-about-note">
            <Check size={15} color="var(--signal)" style={{ flex: 'none', marginTop: 1 }} />
            <span>
              {t('The microstrip patch calculator reproduces the worked example in Chapter 14 of Balanis’s Antenna Theory, using a transmission-line model with fringing extension ΔL and inset-feed matching.')}
            </span>
          </div>

          <div className="al-about-links">
            <a className="al-btn ghost" href={REPO_URL} target="_blank" rel="noreferrer">
              <Code size={16} /> {t('GitHub repository')} <ExternalLink size={13} />
            </a>
            <a className="al-btn ghost" href={FORMULAS_URL} target="_blank" rel="noreferrer">
              <BookOpen size={16} /> FORMULAS.md <ExternalLink size={13} />
            </a>
          </div>
          <DeveloperCredit />
        </div>
      </div>
    </div>
  )
}

export default function App({ onHome }) {
  const { language, locale } = useLanguage()
  const t = useTranslator(calculatorTr)
  const [antennas, setAntennas] = useState([])
  const [materials, setMaterials] = useState([])
  const [bands, setBands] = useState([])
  const [selectedName, setSelectedName] = useState(null)
  const [inputs, setInputs] = useState({})
  const [freqVal, setFreqVal] = useState(2.4)
  const [freqUnit, setFreqUnit] = useState('GHz')
  const [activeBand, setActiveBand] = useState(null)
  const [result, setResult] = useState(null)
  const [pattern, setPattern] = useState(null)
  const [response, setResponse] = useState(null)
  const [sensitivity, setSensitivity] = useState(null)
  const [err, setErr] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [modelError, setModelError] = useState(null)

  const [loadingMeta, setLoadingMeta] = useState(true)
  const [calcPending, setCalcPending] = useState(false)
  const [slowPending, setSlowPending] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [aboutOpen, setAboutOpen] = useState(false)
  const restoredRef = useRef(false)
  const metaRequest = useRef(null)
  const sel = antennas.find((antenna) => antenna.name === selectedName)
  const number = (value, options) => value.toLocaleString(locale, { useGrouping: false, ...options })

  // ---- Initial metadata load (cold-start tolerant) -----------------------
  function loadMeta() {
    metaRequest.current?.abort()
    const request = new AbortController()
    metaRequest.current = request
    const options = { signal: request.signal, headers: { 'Accept-Language': language } }
    setLoadingMeta(true)
    setErr(null)
    Promise.all([
      fetchRetry(`${API}/antennas`, options).then((r) => r.json()),
      fetchRetry(`${API}/materials`, options).then((r) => r.json()),
      fetchRetry(`${API}/bands`, options).then((r) => r.json()),
    ])
      .then(([a, m, b]) => {
        if (request.signal.aborted) return
        setAntennas(a); setMaterials(m); setBands(b)
        if (restoredRef.current) return
        const params = parseHashParams()
        restoredRef.current = true
        const chosen = (params.ant && a.find((x) => x.name === params.ant))
          || a.find((x) => x.name === FLAGSHIP) || a[0]
        if (chosen) initAntenna(chosen, m, params)
      })
      .catch(() => { if (!request.signal.aborted) setErr('meta') })
      .finally(() => { if (!request.signal.aborted) setLoadingMeta(false) })
  }

  useEffect(() => {
    loadMeta()
    return () => metaRequest.current?.abort()
  }, [language])

  function initAntenna(a, mats = materials, overrides = null) {
    const o = overrides || {}
    const ni = {}
    let fv = 2.4, fu = 'GHz'
    for (const f of a.schema) {
      if (f.type === 'frequency') {
        const ov = parseFloat(o.f)
        fv = Number.isFinite(ov) ? ov : f.default
        fu = Object.hasOwn(UNITS, o.u) ? o.u : (f.unit || 'GHz')
        ni[f.key] = fv * UNITS[fu]
      } else if (f.type === 'material') {
        const m = (o.mat && mats.find((x) => x.name === o.mat)) || mats[0]
        ni._material_name = m?.name; ni.er = m?.er; ni.tan_d = m?.tan_d; ni.max_freq_ghz = m?.max_freq_ghz
      } else {
        const ov = parseFloat(o[f.key])
        ni[f.key] = Number.isFinite(ov) ? ov : f.default
      }
    }
    if (a.name !== selectedName) {
      setResult(null)
      setPattern(null)
      setResponse(null)
      setSensitivity(null)
    }
    setSelectedName(a.name); setFreqVal(fv); setFreqUnit(fu); setInputs(ni); setActiveBand(null)
  }

  // ---- Live recompute (cold-start tolerant, keeps last good result) -------
  useEffect(() => {
    if (!selectedName) return
    const request = new AbortController()
    const opt = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': language },
      body: JSON.stringify(inputs),
      signal: request.signal,
    }
    setCalcPending(true)
    setErr(null)
    setFieldErrors({})
    setModelError(null)
    // Skip transient values while the user is still typing.
    const timer = setTimeout(() => {
      fetchRetry(`${API}/calculate/${selectedName}`, opt)
        .then(async (r) => {
          const data = await r.json()
          if (request.signal.aborted) return
          if (r.status === 422) {
            const errors = Array.isArray(data.detail) ? data.detail : []
            setFieldErrors(Object.fromEntries(errors.filter(({ loc }) => loc?.length === 2)
              .map(({ loc, msg }) => [loc[1], msg])))
            setModelError(errors.find(({ type }) => type === 'model_range')?.msg ?? null)
            setErr('invalid')
            return
          }
          setResult(data)
        })
        .catch(() => { if (!request.signal.aborted) setErr('calc') })
        .finally(() => { if (!request.signal.aborted) setCalcPending(false) })
      for (const [route, update] of [['pattern', setPattern], ['response', setResponse], ['sensitivity', setSensitivity]]) {
        fetch(`${API}/${route}/${selectedName}`, opt)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => !request.signal.aborted && update(data))
          .catch(() => !request.signal.aborted && update(null))
      }
    }, 140)
    return () => {
      clearTimeout(timer)
      request.abort()
    }
  }, [selectedName, inputs, reloadKey, language])

  // ---- Shareable URL: encode state into #/app?... (debounced) ------------
  useEffect(() => {
    if (!sel) return
    const t = setTimeout(() => {
      const usp = new URLSearchParams()
      usp.set('ant', sel.name)
      usp.set('f', String(freqVal))
      usp.set('u', freqUnit)
      for (const f of sel.schema) {
        if (f.type === 'frequency') continue
        if (f.type === 'material') { if (inputs._material_name) usp.set('mat', inputs._material_name); continue }
        if (inputs[f.key] != null) usp.set(f.key, String(inputs[f.key]))
      }
      history.replaceState(null, '', `#${ROUTE_BASE}?${usp.toString()}`)
    }, 300)
    return () => clearTimeout(t)
  }, [sel, inputs, freqVal, freqUnit])

  // ---- Delay the "waking up" banner so fast responses don't flash --------
  useEffect(() => {
    if (!calcPending) { setSlowPending(false); return }
    const t = setTimeout(() => setSlowPending(true), 1200)
    return () => clearTimeout(t)
  }, [calcPending])

  const retry = () => { if (err === 'meta') loadMeta(); else setReloadKey((k) => k + 1) }

  const setField = (k, v) => setInputs((p) => ({ ...p, [k]: v }))
  const setFreq = (v, u) => { setFreqVal(v); setFreqUnit(u); setField('frequency', v === '' ? null : v * UNITS[u]); setActiveBand(null) }
  const pickBand = (b) => { const [v, u] = freqDisplay(b.frequency_hz); setFreqVal(v); setFreqUnit(u); setField('frequency', b.frequency_hz); setActiveBand(b.id) }
  const pickMaterial = (name) => {
    const m = materials.find((x) => x.name === name)
    setInputs((p) => ({ ...p, _material_name: name, er: m.er, tan_d: m.tan_d, max_freq_ghz: m.max_freq_ghz }))
  }

  async function downloadBlob(path, filename) {
    const res = await fetch(`${API}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': language },
      body: JSON.stringify(inputs),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url; a.download = filename; a.click()
    URL.revokeObjectURL(url)
  }

  const freqSlug = `${freqVal}${freqUnit}`
  const downloadPdf = () => downloadBlob(`report/${sel.name}`, `${sel.name}_report.pdf`)
  const downloadDxf = () => downloadBlob(`export/${sel.name}/dxf`, `${sel.name}_${freqSlug}.dxf`)
  const downloadOpenems = () => downloadBlob(`export/${sel.name}/openems`, `${sel.name}_${freqSlug}_openems.py`)
  const canExport = !!result?.geometry?.W

  const material = materials.find((x) => x.name === inputs._material_name)
  const hasMaterial = sel?.schema.some((f) => f.type === 'material')

  return (
    <div className="al-app">
      <header className="al-header">
        <div className="al-brand">
          <a href="#/" className="al-brand-link" title={t('Back to home')}>
            <BrandMark />
            <div>
              <div className="al-word" translate="no">Antenna<b>Lab</b></div>
              <div className="al-tagline">{t('RF antenna design assistant')}</div>
            </div>
          </a>
        </div>
        <div className="al-header-meta">
          <WorkspaceLinks current="calculator" className="al-back" />
          <ThemeSwitch />
          <LanguageSwitch />
          <button className="al-icon-btn" onClick={() => setAboutOpen(true)} aria-label={t('About AntennaLab')} title={t('About AntennaLab')}>
            <Info size={16} />
          </button>
          {onHome && (
            <button className="al-back" onClick={onHome}><ArrowLeft size={14} /> {t('Home')}</button>
          )}
        </div>
      </header>

      {aboutOpen && <AboutPanel onClose={() => setAboutOpen(false)} antennaCount={antennas.length} substrateCount={materials.length} />}

      {err === 'meta' && !loadingMeta && (
        <div className="al-error" role="alert">
          <ShieldAlert size={16} color="var(--crit)" style={{ flex: 'none', marginTop: 1 }} />
          <span>{t('Couldn’t load the calculator data.')}</span>
          <button className="al-btn ghost sm" onClick={retry}><RefreshCw size={15} /> {t('Retry')}</button>
        </div>
      )}

      {loadingMeta && antennas.length === 0 ? (
        <div className="al-boot">
          <WakingState />
        </div>
      ) : (
      <div className="al-work">
        <section className="al-panel" aria-labelledby="al-parameters-heading">
          <h2 className="al-panel-head" id="al-parameters-heading"><SlidersHorizontal size={16} aria-hidden="true" /> {t('Parameters')}</h2>
          <div className="al-fields">
            <div className="al-field">
              <label htmlFor="al-antenna-type">{t('Antenna type')}</label>
              <div className="al-input select">
                <select id="al-antenna-type" value={selectedName ?? ''} disabled={!antennas.length} onChange={(event) => {
                  const antenna = antennas.find(({ name }) => name === event.target.value)
                  if (antenna) initAntenna(antenna)
                }}>
                  {antennas.map(({ name, label }) => <option key={name} value={name}>{label}</option>)}
                </select>
              </div>
            </div>
            {sel?.schema.map((f) => {
              const error = f.type === 'material' ? (fieldErrors.er || fieldErrors.tan_d || fieldErrors.max_freq_ghz) : fieldErrors[f.key]
              const errorId = error ? `field-error-${f.key}` : undefined
              if (f.type === 'frequency')
                return (
                  <Fragment key={f.key}>
                    <div className="al-field">
                      <label htmlFor={`fld-${f.key}`}>{f.label}</label>
                      <div className={'al-input' + (error ? ' invalid' : '')}>
                        <input id={`fld-${f.key}`} type="number" step="any" value={freqVal}
                          aria-invalid={!!error} aria-describedby={errorId}
                          onChange={(e) => setFreq(e.target.value, freqUnit)} />
                        <select value={freqUnit} aria-label={t('Frequency unit')} onChange={(e) => setFreq(freqVal, e.target.value)}>
                          {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
                        </select>
                      </div>
                      {error && <p className="al-field-error" id={errorId}>{error}</p>}
                    </div>
                    {bands.length > 0 && (
                      <details className="al-presets">
                        <summary>{t('Frequency presets')}</summary>
                        <div className="al-chips" role="group" aria-label={t('Frequency presets')}>
                          {bands.map((band) => (
                            <button key={band.id} type="button" onClick={() => pickBand(band)} aria-pressed={activeBand === band.id}
                              className={`al-chip${activeBand === band.id ? ' on' : ''}`}>{band.name}</button>
                          ))}
                        </div>
                      </details>
                    )}
                  </Fragment>
                )
              if (f.type === 'material')
                return (
                  <div className="al-field" key={f.key}>
                    <label htmlFor={`fld-${f.key}`}>{f.label}</label>
                    <div className={'al-input select' + (error ? ' invalid' : '')}>
                      <select id={`fld-${f.key}`} value={inputs._material_name || ''}
                        aria-invalid={!!error} aria-describedby={errorId}
                        onChange={(e) => pickMaterial(e.target.value)}>
                        {materials.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                      </select>
                      <Layers size={15} color="var(--fg-2)" aria-hidden="true" />
                    </div>
                    {error && <p className="al-field-error" id={errorId}>{error}</p>}
                    {material && <p className="al-hint">{material.manufacturer} · εr {number(material.er)} · tanδ {number(material.tan_d, { maximumFractionDigits: 8 })} · ≤{number(material.max_freq_ghz)} GHz</p>}
                  </div>
                )
              return (
                <div className="al-field" key={f.key}>
                  <label htmlFor={`fld-${f.key}`}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
                  <div className={'al-input' + (error ? ' invalid' : '')}>
                    <input id={`fld-${f.key}`} type="number" step="any" value={inputs[f.key] ?? ''}
                      aria-invalid={!!error} aria-describedby={errorId}
                      onChange={(e) => setField(f.key, e.target.value === '' ? null : e.target.valueAsNumber)} />
                    {f.unit && <span className="al-unit-tag">{f.unit}</span>}
                  </div>
                  {error && <p className="al-field-error" id={errorId}>{error}</p>}
                </div>
              )
            })}
          </div>
        </section>

        <div className="al-results" aria-live="polite" aria-busy={calcPending}>
          {err === 'invalid' && (
            <div className="al-error" role="alert">
              <span>{modelError ?? t('Check the highlighted parameters to calculate again.')}</span>
              <button className="al-btn ghost sm" onClick={() => initAntenna(sel)}><RotateCcw size={15} /> {t('Reset')}</button>
            </div>
          )}
          {err === 'calc' && (
            <div className="al-error" role="alert">
              <span>{t('The calculation could not be completed.')}</span>
              <button className="al-btn ghost sm" onClick={retry}><RefreshCw size={15} /> {t('Retry')}</button>
            </div>
          )}
          {slowPending && <WakingState compact />}
          {!result && calcPending && !slowPending && (
            <div className="al-waking compact" role="status">
              <Loader2 size={18} className="al-spin" aria-hidden="true" />
              <div><div className="al-waking-t">{t('Computing design…')}</div></div>
            </div>
          )}
          {result && err !== 'invalid' && (
            <>
              <DesignReadouts antennaName={selectedName} outputs={result.results} response={response} />

              {result.warnings?.length > 0 && (
                <div className="al-warns">
                  {result.warnings.map((w, i) => {
                    const s = SEV[w.severity] || SEV.INFO
                    const SIcon = s.Icon
                    return (
                      <div className="al-warn" key={i} style={{ background: s.bg, borderColor: s.bd }}>
                        <SIcon size={17} color={s.c} style={{ flex: 'none', marginTop: 1 }} />
                        <div>
                          <span className="al-warn-tag" style={{ color: s.c }}>{t(w.severity)}</span>
                          <span className="al-warn-msg">{w.message}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {(result.geometry?.W || response || pattern || sensitivity) && (
                <div className="al-viz">
                  {result.geometry?.W && (
                    <ChartCard title={t('Geometry')} icon={CircuitBoard} className="al-geometry">
                      <GeometryPlot g={result.geometry} />
                    </ChartCard>
                  )}
                  {response && (
                    <ChartCard title={t('Modeled S11 (dB)')} icon={Activity} className="al-response">
                      <div className="al-s11-stats">
                        <span className="al-s11-stat">{t('Matched y₀')}<b>{number(response.matched_inset_mm)} mm</b></span>
                        <span className="al-s11-stat">
                          {t('Analytical BW')}<b>{number(response.bandwidth_mhz)} MHz ({number(response.fractional_bw_pct / 100, { style: 'percent', maximumFractionDigits: 3 })})</b>
                        </span>
                        <span className="al-s11-stat">
                          {t('Modeled −10 dB BW')}
                          <b>{response.s11_threshold_band ? `${number(response.s11_threshold_band.bandwidth_mhz)} MHz` : t('Unavailable in sweep')}</b>
                        </span>
                        {response.s11_threshold_band && (
                          <span className="al-s11-stat">
                            {t('Band edges')}
                            <b>{number(response.s11_threshold_band.low_ghz, { minimumFractionDigits: 6 })}–{number(response.s11_threshold_band.high_ghz, { minimumFractionDigits: 6 })} GHz</b>
                          </span>
                        )}
                      </div>
                      <S11Chart data={response} />
                    </ChartCard>
                  )}
                  {pattern && (
                    <ChartCard title={t('Radiation pattern')} icon={Radio}>
                      <div className="al-viz-sub">{pattern.plane_label ?? pattern.plane}</div>
                      <PolarPattern data={pattern} />
                    </ChartCard>
                  )}
                  {sensitivity && (
                    <ChartCard title={t('Tolerance · f₀ sensitivity')} icon={Crosshair}>
                      <div className="al-s11-stats">
                        <span className="al-s11-stat">
                          <span className="al-legend-dot" style={{ background: 'var(--signal)' }} />εr<b>{number(sensitivity.mhz_per_0p1_er)} MHz / +{number(0.1)}</b>
                        </span>
                        <span className="al-s11-stat">
                          <span className="al-legend-dot" style={{ background: 'var(--trace)' }} />h<b>{number(sensitivity.mhz_per_0p1mm_h)} MHz / +{number(0.1)} mm</b>
                        </span>
                      </div>
                      <SensitivityChart data={sensitivity} />
                    </ChartCard>
                  )}
                </div>
              )}

              <div className="al-disclaimer">
                <ShieldAlert size={15} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
                <span>{result.disclaimer}</span>
              </div>

              <div className="al-actions">
                <DownloadButton icon={Download} label={t('Download PDF report')} onRun={downloadPdf} primary disabled={calcPending || !!err} />
                {canExport && (
                  <>
                    <DownloadButton icon={FileBox} label={t('Download DXF')} onRun={downloadDxf} disabled={calcPending || !!err} />
                    <DownloadButton icon={FileCode2} label={t('Download openEMS')} onRun={downloadOpenems} disabled={calcPending || !!err} />
                  </>
                )}
                <CopyLink />
                <button className="al-btn ghost" onClick={() => initAntenna(sel)}><RotateCcw size={16} /> {t('Reset')}</button>
              </div>
            </>
          )}
        </div>
      </div>
      )}
    </div>
  )
}
