import { useEffect, useRef, useState } from 'react'
import {
  Activity, Antenna, ArrowLeft, BookOpen, Check, CircuitBoard, Code, Crosshair,
  Download, ExternalLink, FileBox, FileCode2, GitFork, Grip, Info, Layers, Link2,
  Loader2, Megaphone, OctagonAlert, Radio, RadioTower, RefreshCw, RotateCcw, Ruler,
  ShieldAlert, SlidersHorizontal, Tornado, TriangleAlert, X, Zap,
} from 'lucide-react'
import ThemeSwitch from './ThemeSwitch'
import './Calculator.css'

const API = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')
const UNITS = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1 }
const REPO_URL = 'https://github.com/Sthonem/AntennaLab'
const FORMULAS_URL = 'https://github.com/Sthonem/AntennaLab/blob/main/FORMULAS.md'

const ROUTE_BASE = '/app'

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
    try {
      const r = await fetch(url, opts)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r
    } catch (e) {
      lastErr = e
      if (i < tries - 1) await new Promise((res) => setTimeout(res, 1800 * (i + 1)))
    }
  }
  throw lastErr
}

const ANT_ICONS = {
  wavelength: Ruler,
  dipole: Antenna,
  monopole: Antenna,
  microstrip_patch: RadioTower,
  yagi_uda: GitFork,
  helical: Tornado,
  pyramidal_horn: Megaphone,
  linear_array: Grip,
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

function fmt(v, unit) {
  if (typeof v !== 'number' || Number.isNaN(v)) return String(v)
  if (unit === '' && Number.isInteger(v)) return String(v)
  if (Number.isInteger(v) && Math.abs(v) >= 100) return v.toLocaleString()
  const n = Math.abs(v) >= 100 ? 2 : 3
  return Number(v.toFixed(n)).toString()
}

function BrandMark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <circle cx="24" cy="33" r="3.4" fill="var(--signal)" />
      <rect x="22.7" y="20" width="2.6" height="14" rx="1.3" fill="var(--signal)" />
      <path d="M14.8 23.2a13 13 0 0 1 18.4 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M10.2 18.6a19.5 19.5 0 0 1 27.6 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
      <path d="M5.6 14a26 26 0 0 1 36.8 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.25" />
    </svg>
  )
}

function GeometryPlot({ g }) {
  if (!g || !('W' in g)) return null
  const { W, L, gw, gl } = g
  const y0 = g.y0 || 0, feedW = g.feed_w || 0
  const pad = 34, box = 300
  const scale = box / Math.max(gw, gl)
  const sgw = gw * scale, sgl = gl * scale, sw = W * scale, sl = L * scale
  const cx = pad + sgw / 2, cy = pad + sgl / 2
  const px = cx - sw / 2, py = cy - sl / 2
  const sfw = Math.max(feedW * scale, 3), sy0 = y0 * scale
  const fx = cx - sfw / 2, ftop = py + sl - sy0, fbot = pad + sgl
  const vbW = sgw + 2 * pad + 60, vbH = sgl + 2 * pad + 20
  return (
    <svg viewBox={`0 0 ${vbW} ${vbH}`} preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', width: '100%', maxWidth: 560, height: 'auto', margin: '0 auto' }}>
      <defs>
        <pattern id="gpgrid" width="14" height="14" patternUnits="userSpaceOnUse">
          <path d="M14 0H0V14" fill="none" stroke="var(--grid)" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x={pad} y={pad} width={sgw} height={sgl} rx="4" fill="var(--bg-scope)" stroke="var(--line-1)" strokeWidth="1.5" />
      <rect x={pad} y={pad} width={sgw} height={sgl} rx="4" fill="url(#gpgrid)" />
      <rect x={px} y={py} width={sw} height={sl} rx="2" fill="var(--signal-soft)" stroke="var(--signal)" strokeWidth="2" />
      {sy0 > 1 && (
        <>
          <rect x={fx - sfw} y={ftop} width={sfw} height={sy0} fill="var(--bg-scope)" />
          <rect x={fx + sfw} y={ftop} width={sfw} height={sy0} fill="var(--bg-scope)" />
          <rect x={fx} y={ftop} width={sfw} height={fbot - ftop} fill="var(--signal)" opacity="0.85" />
          <text x={fx + sfw + 7} y={ftop + sy0 / 2} fontSize="10" fill="var(--fg-2)" fontFamily="var(--font-mono)">y₀ {y0.toFixed(1)}</text>
        </>
      )}
      <text x={cx} y={py - 8} fontSize="11" textAnchor="middle" fill="var(--fg-0)" fontFamily="var(--font-mono)">W {W.toFixed(1)} mm</text>
      <text x={px - 10} y={cy} fontSize="11" textAnchor="middle" fill="var(--fg-0)" fontFamily="var(--font-mono)" transform={`rotate(-90 ${px - 10} ${cy})`}>L {L.toFixed(1)} mm</text>
      <text x={pad} y={pad + sgl + 15} fontSize="10" fill="var(--fg-2)" fontFamily="var(--font-mono)">ground {gw.toFixed(1)} × {gl.toFixed(1)} mm</text>
    </svg>
  )
}

function PolarPattern({ data }) {
  if (!data) return null
  const floor = -40, R = 116, cx = 140, cy = 140
  const pt = (a, lvl) => {
    const r = ((Math.max(lvl, floor) - floor) / -floor) * R
    const rad = (a * Math.PI) / 180
    return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)]
  }
  const path = data.angles_deg
    .map((a, i) => { const [x, y] = pt(a, data.level_db[i]); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}` })
    .join(' ') + ' Z'
  const rings = [-10, -20, -30].map((lvl) => ({ r: ((lvl - floor) / -floor) * R, lvl }))
  return (
    <svg viewBox={`0 0 ${cx * 2} ${cy * 2}`} preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', width: '100%', maxWidth: cx * 2, height: 'auto', margin: '0 auto' }}>
      <circle cx={cx} cy={cy} r={R} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {rings.map((rr, i) => (
        <g key={i}>
          <circle cx={cx} cy={cy} r={rr.r} fill="none" stroke="var(--grid)" />
          <text x={cx + 3} y={cy - rr.r + 10} fontSize="8" fill="var(--fg-3)" fontFamily="var(--font-mono)">{rr.lvl}</text>
        </g>
      ))}
      <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="var(--grid)" />
      <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="var(--grid)" />
      <path d={path} fill="var(--signal-soft)" stroke="var(--signal)" strokeWidth="2"
        style={{ filter: 'drop-shadow(0 0 6px var(--signal-glow))' }} />
      <text x={cx} y={cy - R - 6} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">0°</text>
    </svg>
  )
}

function S11Chart({ data }) {
  if (!data) return null
  const W = 360, H = 200, padL = 42, padB = 28, padT = 14, padR = 14
  const xs = data.freqs_ghz, ys = data.s11_db
  const xmin = Math.min(...xs), xmax = Math.max(...xs)
  const ymin = Math.min(-35, Math.min(...ys)), ymax = 2
  const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * (W - padL - padR)
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB)
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ')
  const area = `${line} L${X(xmax).toFixed(1)} ${Y(ymin).toFixed(1)} L${X(xmin).toFixed(1)} ${Y(ymin).toFixed(1)} Z`
  const yticks = [0, -10, -20, -30]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', width: '100%', height: 'auto' }}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {yticks.map((t) => (
        <g key={t}>
          <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={Y(t) + 3} fontSize="9" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{t}</text>
        </g>
      ))}
      <line x1={padL} y1={Y(-10)} x2={W - padR} y2={Y(-10)} stroke="var(--crit)" strokeDasharray="4 3" opacity="0.7" />
      <line x1={X(data.f0_ghz)} y1={padT} x2={X(data.f0_ghz)} y2={H - padB} stroke="var(--fg-2)" strokeDasharray="2 3" />
      <path d={area} fill="var(--trace-soft)" />
      <path d={line} fill="none" stroke="var(--trace)" strokeWidth="2.2"
        style={{ filter: 'drop-shadow(0 0 5px var(--trace-line))' }} />
      <text x={W - padR} y={Y(-10) - 4} fontSize="8" fill="var(--crit)" textAnchor="end" fontFamily="var(--font-mono)">−10 dB</text>
      <text x={X(data.f0_ghz)} y={H - padB + 12} fontSize="8" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">f₀</text>
      <text x={(W + padL) / 2} y={H - 4} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">Frequency (GHz)</text>
    </svg>
  )
}

function SensitivityChart({ data }) {
  if (!data) return null
  const W = 360, H = 214, padL = 50, padB = 36, padT = 14, padR = 14
  const erDev = data.er_sweep.map((x) => (x / data.er_nominal - 1) * 100)
  const hDev = data.h_sweep_mm.map((x) => (x / data.h_nominal_mm - 1) * 100)
  const allY = [...data.er_fres_ghz, ...data.h_fres_ghz]
  let lo = Math.min(...allY), hi = Math.max(...allY)
  const pad = (hi - lo) * 0.15 || 0.02
  lo -= pad; hi += pad
  const X = (v) => padL + ((v + 10) / 20) * (W - padL - padR)
  const Y = (v) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB)
  const mkLine = (xs, ys) => xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ')
  const erPath = mkLine(erDev, data.er_fres_ghz)
  const hPath = mkLine(hDev, data.h_fres_ghz)
  const xticks = [-10, -5, 0, 5, 10]
  const yticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label="Resonant frequency sensitivity to substrate tolerance"
      style={{ display: 'block', width: '100%', height: 'auto' }}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {yticks.map((t, i) => (
        <g key={i}>
          <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={Y(t) + 3} fontSize="8.5" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{t.toFixed(3)}</text>
        </g>
      ))}
      {xticks.map((t) => (
        <g key={t}>
          <line x1={X(t)} y1={padT} x2={X(t)} y2={H - padB} stroke={t === 0 ? 'var(--fg-2)' : 'var(--grid)'} strokeDasharray={t === 0 ? '2 3' : undefined} />
          <text x={X(t)} y={H - padB + 12} fontSize="8.5" fill="var(--fg-3)" textAnchor="middle" fontFamily="var(--font-mono)">{t > 0 ? `+${t}` : t}%</text>
        </g>
      ))}
      <line x1={padL} y1={Y(data.f0_ghz)} x2={W - padR} y2={Y(data.f0_ghz)} stroke="var(--fg-2)" strokeDasharray="2 3" opacity="0.6" />
      <path d={hPath} fill="none" stroke="var(--trace)" strokeWidth="2"
        style={{ filter: 'drop-shadow(0 0 4px var(--trace-line))' }} />
      <path d={erPath} fill="none" stroke="var(--signal)" strokeWidth="2.2"
        style={{ filter: 'drop-shadow(0 0 5px var(--signal-glow))' }} />
      <circle cx={X(0)} cy={Y(data.f0_ghz)} r="3" fill="var(--fg-0)" />
      <text x={(W + padL) / 2} y={H - 4} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">Tolerance deviation</text>
      <text x={padL - 38} y={padT + (H - padT - padB) / 2} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)"
        transform={`rotate(-90 ${padL - 38} ${padT + (H - padT - padB) / 2})`}>f₀ (GHz)</text>
    </svg>
  )
}

function ReadoutGrid({ outputs }) {
  return (
    <div className="al-readouts">
      {outputs.map((o, i) => {
        const lower = o.label.toLowerCase()
        const accent = i === 0
          ? 'var(--signal)'
          : (lower.includes('eff') || lower.includes('gain') || lower.includes('directiv'))
            ? 'var(--trace)' : 'var(--fg-0)'
        return (
          <div className="al-readout" key={o.key}>
            <div className="al-readout-lbl">{o.label}</div>
            <div className="al-readout-val" style={{ color: accent }}>
              {fmt(o.value, o.unit)}{o.unit && <span className="al-readout-u">{o.unit}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function WakingState({ compact = false }) {
  return (
    <div className={'al-waking' + (compact ? ' compact' : '')} role="status" aria-live="polite">
      <Loader2 size={compact ? 18 : 22} className="al-spin" aria-hidden="true" />
      <div>
        <div className="al-waking-t">Waking up the engine…</div>
        <div className="al-waking-s">Free tier — the first request can take up to ~50&nbsp;s. Hang tight.</div>
      </div>
    </div>
  )
}

function CopyLink() {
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
      aria-label="Copy a shareable link to this design"
    >
      {copied ? <Check size={16} /> : <Link2 size={16} />} {copied ? 'Link copied' : 'Copy link'}
    </button>
  )
}

function DownloadButton({ icon: Icon, label, onRun, primary = false }) {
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
      disabled={state === 'loading'}
      aria-label={state === 'error' ? `${label} — unavailable` : label}
    >
      <Cmp size={16} className={state === 'loading' ? 'al-spin' : undefined} aria-hidden="true" />
      {state === 'error' ? 'Unavailable' : label}
    </button>
  )
}

function AboutPanel({ onClose }) {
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
          <div className="al-modal-title" id="al-about-title"><BrandMark size={26} /> About AntennaLab</div>
          <button className="al-icon-btn" onClick={onClose} aria-label="Close about panel" ref={closeRef}>
            <X size={18} />
          </button>
        </div>
        <div className="al-modal-body">
          <p>
            <b>AntennaLab</b> is an analytical RF antenna design assistant. Enter a target
            frequency, pick a substrate and an antenna type, and it returns first-pass
            theoretical dimensions — geometry, radiation pattern and an S11 return-loss
            sweep — computed live from accepted closed-form formulas.
          </p>

          <div className="al-disclaimer" style={{ margin: '4px 0' }}>
            <ShieldAlert size={15} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
            <span>
              These are <b>initial analytical dimensions</b>, not final designs. Always verify
              performance with full-wave EM simulation (HFSS / CST / openEMS) or measurement
              before fabrication.
            </span>
          </div>

          <div className="al-about-note">
            <Check size={15} color="var(--signal)" style={{ flex: 'none', marginTop: 1 }} />
            <span>
              <b>Validation:</b> the microstrip-patch engine reproduces the worked example from
              Balanis, <i>Antenna Theory</i> (Ch. 14) — transmission-line model with fringing
              ΔL and inset-feed matching.
            </span>
          </div>

          <div className="al-about-links">
            <a className="al-btn ghost" href={REPO_URL} target="_blank" rel="noreferrer">
              <Code size={16} /> GitHub repo <ExternalLink size={13} />
            </a>
            <a className="al-btn ghost" href={FORMULAS_URL} target="_blank" rel="noreferrer">
              <BookOpen size={16} /> FORMULAS.md <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function App({ onHome }) {
  const [antennas, setAntennas] = useState([])
  const [materials, setMaterials] = useState([])
  const [bands, setBands] = useState([])
  const [sel, setSel] = useState(null)
  const [inputs, setInputs] = useState({})
  const [freqVal, setFreqVal] = useState(2.4)
  const [freqUnit, setFreqUnit] = useState('GHz')
  const [activeBand, setActiveBand] = useState(null)
  const [focus, setFocus] = useState(null)
  const [result, setResult] = useState(null)
  const [pattern, setPattern] = useState(null)
  const [response, setResponse] = useState(null)
  const [sensitivity, setSensitivity] = useState(null)
  const [err, setErr] = useState(null)

  const [loadingMeta, setLoadingMeta] = useState(true)
  const [calcPending, setCalcPending] = useState(false)
  const [slowPending, setSlowPending] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [aboutOpen, setAboutOpen] = useState(false)
  const restoredRef = useRef(false)

  // ---- Initial metadata load (cold-start tolerant) -----------------------
  function loadMeta() {
    setLoadingMeta(true)
    setErr(null)
    Promise.all([
      fetchRetry(`${API}/antennas`).then((r) => r.json()),
      fetchRetry(`${API}/materials`).then((r) => r.json()),
      fetchRetry(`${API}/bands`).then((r) => r.json()),
    ])
      .then(([a, m, b]) => {
        setAntennas(a); setMaterials(m); setBands(b)
        const params = restoredRef.current ? {} : parseHashParams()
        restoredRef.current = true
        const chosen = (params.ant && a.find((x) => x.name === params.ant))
          || a.find((x) => x.name === FLAGSHIP) || a[0]
        if (chosen) initAntenna(chosen, m, params)
      })
      .catch(() => setErr('meta'))
      .finally(() => setLoadingMeta(false))
  }

  useEffect(() => { loadMeta() }, [])

  function initAntenna(a, mats = materials, overrides = null) {
    const o = overrides || {}
    const ni = {}
    let fv = 2.4, fu = 'GHz'
    for (const f of a.schema) {
      if (f.type === 'frequency') {
        const ov = parseFloat(o.f)
        fv = Number.isFinite(ov) ? ov : f.default
        fu = (o.u && UNITS[o.u]) ? o.u : (f.unit || 'GHz')
        ni[f.key] = fv * UNITS[fu]
      } else if (f.type === 'material') {
        const m = (o.mat && mats.find((x) => x.name === o.mat)) || mats[0]
        ni._material_name = m?.name; ni.er = m?.er; ni.tan_d = m?.tan_d; ni.max_freq_ghz = m?.max_freq_ghz
      } else {
        const ov = parseFloat(o[f.key])
        ni[f.key] = Number.isFinite(ov) ? ov : f.default
      }
    }
    setSel(a); setFreqVal(fv); setFreqUnit(fu); setInputs(ni); setActiveBand(null)
  }

  // ---- Live recompute (cold-start tolerant, keeps last good result) -------
  useEffect(() => {
    if (!sel) return
    let cancelled = false
    const opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inputs) }
    setCalcPending(true)
    setErr(null)
    fetchRetry(`${API}/calculate/${sel.name}`, opt)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) { setResult(d); setErr(null) } })
      .catch(() => { if (!cancelled) setErr('calc') })
      .finally(() => { if (!cancelled) setCalcPending(false) })
    fetch(`${API}/pattern/${sel.name}`, opt).then((r) => (r.ok ? r.json() : null)).then((d) => !cancelled && setPattern(d)).catch(() => !cancelled && setPattern(null))
    fetch(`${API}/response/${sel.name}`, opt).then((r) => (r.ok ? r.json() : null)).then((d) => !cancelled && setResponse(d)).catch(() => !cancelled && setResponse(null))
    fetch(`${API}/sensitivity/${sel.name}`, opt).then((r) => (r.ok ? r.json() : null)).then((d) => !cancelled && setSensitivity(d)).catch(() => !cancelled && setSensitivity(null))
    return () => { cancelled = true }
  }, [sel, inputs, reloadKey])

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
  const setFreq = (v, u) => { setFreqVal(v); setFreqUnit(u); setField('frequency', v * UNITS[u]); setActiveBand(null) }
  const pickBand = (b) => { const [v, u] = freqDisplay(b.frequency_hz); setFreqVal(v); setFreqUnit(u); setField('frequency', b.frequency_hz); setActiveBand(b.id) }
  const pickMaterial = (name) => {
    const m = materials.find((x) => x.name === name)
    setInputs((p) => ({ ...p, _material_name: name, er: m.er, tan_d: m.tan_d, max_freq_ghz: m.max_freq_ghz }))
  }

  async function downloadBlob(path, filename) {
    const res = await fetch(`${API}/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inputs),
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
          <div className="al-brand-link" onClick={onHome} role="button" title="Back to home">
            <BrandMark />
            <div>
              <div className="al-word">Antenna<b>Lab</b></div>
              <div className="al-tagline">RF antenna design assistant</div>
            </div>
          </div>
        </div>
        <div className="al-header-meta">
          <span className="al-pill-static"><Zap size={13} /> engine · analytical</span>
          <span className="al-pill-static"><Check size={13} color="var(--signal)" /> {antennas.length} types · {materials.length} substrates</span>
          <ThemeSwitch />
          <button className="al-icon-btn" onClick={() => setAboutOpen(true)} aria-label="About AntennaLab" title="About AntennaLab">
            <Info size={16} />
          </button>
          {onHome && (
            <button className="al-back" onClick={onHome}><ArrowLeft size={14} /> Home</button>
          )}
        </div>
      </header>

      {aboutOpen && <AboutPanel onClose={() => setAboutOpen(false)} />}

      {err === 'meta' && !loadingMeta && (
        <div className="al-error" role="alert">
          <ShieldAlert size={16} color="var(--crit)" style={{ flex: 'none', marginTop: 1 }} />
          <span>Couldn't reach the engine — it may be waking up from sleep (free tier).</span>
          <button className="al-btn ghost sm" onClick={retry}><RefreshCw size={15} /> Retry</button>
        </div>
      )}

      {loadingMeta ? (
        <div className="al-boot">
          <WakingState />
        </div>
      ) : (
      <div className="al-work">
        <aside className="al-rail">
          <div className="al-rail-group">
            <div className="al-rail-head" id="al-ant-head">Antenna type</div>
            <div className="al-list" role="list" aria-labelledby="al-ant-head">
              {antennas.map((a) => {
                const IconCmp = ANT_ICONS[a.name] || Radio
                const on = sel?.name === a.name
                return (
                  <button key={a.name} onClick={() => initAntenna(a)} aria-pressed={on}
                    className={'al-item' + (on ? ' sel' : '')}>
                    <IconCmp size={17} aria-hidden="true" />
                    <span>{a.label}</span>
                    {a.name === FLAGSHIP && <span className="al-flag">core</span>}
                  </button>
                )
              })}
            </div>
          </div>
          {bands.length > 0 && (
            <div className="al-rail-group">
              <div className="al-rail-head" id="al-band-head"><Zap size={12} aria-hidden="true" /> Frequency preset</div>
              <div className="al-chips" role="group" aria-labelledby="al-band-head">
                {bands.map((b) => (
                  <button key={b.id} onClick={() => pickBand(b)} aria-pressed={activeBand === b.id}
                    className={'al-chip' + (activeBand === b.id ? ' on' : '')}>{b.name}</button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <section className="al-panel">
          <div className="al-panel-head"><SlidersHorizontal size={16} /> Parameters</div>
          <div className="al-fields">
            {sel?.schema.map((f) => {
              if (f.type === 'frequency')
                return (
                  <div className="al-field" key={f.key}>
                    <label htmlFor={`fld-${f.key}`}>{f.label}</label>
                    <div className={'al-input' + (focus === f.key ? ' focused' : '')}>
                      <input id={`fld-${f.key}`} type="number" step="any" value={freqVal}
                        onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                        onChange={(e) => setFreq(parseFloat(e.target.value) || 0, freqUnit)} />
                      <select value={freqUnit} aria-label="Frequency unit" onChange={(e) => setFreq(freqVal, e.target.value)}>
                        {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                )
              if (f.type === 'material')
                return (
                  <div className="al-field" key={f.key}>
                    <label htmlFor={`fld-${f.key}`}>{f.label}</label>
                    <div className={'al-input select' + (focus === f.key ? ' focused' : '')}>
                      <select id={`fld-${f.key}`} value={inputs._material_name || ''} onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                        onChange={(e) => pickMaterial(e.target.value)}>
                        {materials.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                      </select>
                      <Layers size={15} color="var(--fg-2)" aria-hidden="true" />
                    </div>
                    {material && <p className="al-hint">{material.manufacturer} · εr {material.er} · tanδ {material.tan_d} · ≤{material.max_freq_ghz} GHz</p>}
                  </div>
                )
              return (
                <div className="al-field" key={f.key}>
                  <label htmlFor={`fld-${f.key}`}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
                  <div className={'al-input' + (focus === f.key ? ' focused' : '')}>
                    <input id={`fld-${f.key}`} type="number" step="any" value={inputs[f.key] ?? f.default}
                      onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                      onChange={(e) => setField(f.key, parseFloat(e.target.value) || 0)} />
                    {f.unit && <span className="al-unit-tag">{f.unit}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <div className="al-results" aria-live="polite" aria-busy={calcPending}>
          {slowPending && <WakingState compact />}
          {!result && calcPending && !slowPending && (
            <div className="al-waking compact" role="status">
              <Loader2 size={18} className="al-spin" aria-hidden="true" />
              <div><div className="al-waking-t">Computing design…</div></div>
            </div>
          )}
          {result && (
            <>
              <div className="al-viz-card" style={{ padding: '16px 18px 18px' }}>
                <div className="al-viz-head"><Ruler size={13} /> Design dimensions</div>
                <ReadoutGrid outputs={result.results} />
              </div>

              {result.warnings?.length > 0 && (
                <div className="al-warns">
                  {result.warnings.map((w, i) => {
                    const s = SEV[w.severity] || SEV.INFO
                    const SIcon = s.Icon
                    return (
                      <div className="al-warn" key={i} style={{ background: s.bg, borderColor: s.bd }}>
                        <SIcon size={17} color={s.c} style={{ flex: 'none', marginTop: 1 }} />
                        <div>
                          <span className="al-warn-tag" style={{ color: s.c }}>{w.severity}</span>
                          <span className="al-warn-msg">{w.message}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="al-viz">
                {result.geometry?.W && (
                  <div className="al-viz-card wide">
                    <div className="al-viz-head"><CircuitBoard size={13} /> Geometry</div>
                    <GeometryPlot g={result.geometry} />
                  </div>
                )}
                {pattern && (
                  <div className="al-viz-card">
                    <div className="al-viz-head"><Radio size={13} /> Radiation pattern</div>
                    <div className="al-viz-sub">{pattern.plane}</div>
                    <PolarPattern data={pattern} />
                  </div>
                )}
                {response && (
                  <div className="al-viz-card wide">
                    <div className="al-viz-head"><Activity size={13} /> Return loss · S11</div>
                    <div className="al-s11-stats">
                      <span className="al-s11-stat">Matched y₀<b>{response.matched_inset_mm} mm</b></span>
                      <span className="al-s11-stat">Bandwidth<b>{response.bandwidth_mhz} MHz</b></span>
                      <span className="al-s11-stat">Fractional<b>{response.fractional_bw_pct}%</b></span>
                    </div>
                    <S11Chart data={response} />
                  </div>
                )}
                {sensitivity && (
                  <div className="al-viz-card wide">
                    <div className="al-viz-head"><Crosshair size={13} /> Tolerance · f₀ sensitivity</div>
                    <div className="al-s11-stats">
                      <span className="al-s11-stat">
                        <span className="al-legend-dot" style={{ background: 'var(--signal)' }} />εr<b>{sensitivity.mhz_per_0p1_er} MHz / +0.1</b>
                      </span>
                      <span className="al-s11-stat">
                        <span className="al-legend-dot" style={{ background: 'var(--trace)' }} />h<b>{sensitivity.mhz_per_0p1mm_h} MHz / +0.1 mm</b>
                      </span>
                    </div>
                    <SensitivityChart data={sensitivity} />
                  </div>
                )}
              </div>

              <div className="al-disclaimer">
                <ShieldAlert size={15} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
                <span>{result.disclaimer}</span>
              </div>

              <div className="al-actions">
                <DownloadButton icon={Download} label="Download PDF report" onRun={downloadPdf} primary />
                {canExport && (
                  <>
                    <DownloadButton icon={FileBox} label="Download DXF" onRun={downloadDxf} />
                    <DownloadButton icon={FileCode2} label="Download openEMS" onRun={downloadOpenems} />
                  </>
                )}
                <CopyLink />
                <button className="al-btn ghost" onClick={() => initAntenna(sel)}><RotateCcw size={16} /> Reset</button>
              </div>
            </>
          )}
        </div>
      </div>
      )}
    </div>
  )
}
