import { useEffect, useState } from 'react'

const API = 'http://localhost:8000'
const UNITS = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1 }

const SEV = {
  CRITICAL: 'border-red-500/50 bg-red-500/10 text-red-300',
  WARNING: 'border-amber-500/50 bg-amber-500/10 text-amber-300',
  INFO: 'border-sky-500/50 bg-sky-500/10 text-sky-300',
}

function freqDisplay(hz) {
  if (hz >= 1e9) return [hz / 1e9, 'GHz']
  if (hz >= 1e6) return [hz / 1e6, 'MHz']
  return [hz / 1e3, 'kHz']
}

function Geometry({ g }) {
  if (!g || !('W' in g)) return null
  const { W, L, gw, gl } = g
  const y0 = g.y0 || 0, feedW = g.feed_w || 0
  const pad = 28, box = 300
  const scale = box / Math.max(gw, gl)
  const sgw = gw * scale, sgl = gl * scale, sw = W * scale, sl = L * scale
  const cx = pad + sgw / 2, cy = pad + sgl / 2
  const px = cx - sw / 2, py = cy - sl / 2
  const sfw = feedW * scale, sy0 = y0 * scale
  const fx = cx - sfw / 2, ftop = py + sl - sy0, fbot = pad + sgl
  return (
    <svg width={sgw + 2 * pad + 70} height={sgl + 2 * pad + 24} className="max-w-full">
      <rect x={pad} y={pad} width={sgw} height={sgl} rx="3" fill="#16324f" stroke="#0d1b2a" strokeWidth="1.5" />
      <rect x={px} y={py} width={sw} height={sl} rx="2" fill="#f5b301" stroke="#a67c00" strokeWidth="1.5" />
      {sfw > 0 && (
        <>
          <rect x={fx - sfw * 0.9} y={ftop} width={sfw * 0.9} height={sy0} fill="#16324f" />
          <rect x={fx + sfw} y={ftop} width={sfw * 0.9} height={sy0} fill="#16324f" />
          <rect x={fx} y={ftop} width={sfw} height={fbot - ftop} fill="#f5b301" stroke="#a67c00" />
          <text x={fx + sfw + 6} y={ftop + sy0 / 2} fontSize="10" fill="#9aa">y₀ {y0.toFixed(1)} mm</text>
        </>
      )}
      <text x={cx} y={py - 6} fontSize="12" textAnchor="middle" fill="#e8e8e8">W = {W.toFixed(2)} mm</text>
      <text x={px - 8} y={cy} fontSize="12" textAnchor="middle" fill="#e8e8e8" transform={`rotate(-90 ${px - 8} ${cy})`}>L = {L.toFixed(2)} mm</text>
      <text x={pad} y={pad + sgl + 16} fontSize="11" fill="#9aa">ground: {gw.toFixed(1)} × {gl.toFixed(1)} mm</text>
    </svg>
  )
}

function PolarPattern({ data }) {
  const floor = -40, R = 120, cx = 150, cy = 150
  const pt = (a, lvl) => {
    const r = ((Math.max(lvl, floor) - floor) / -floor) * R
    const rad = (a * Math.PI) / 180
    return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)]
  }
  const path = data.angles_deg
    .map((a, i) => { const [x, y] = pt(a, data.level_db[i]); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}` })
    .join(' ')
  const rings = [-10, -20, -30].map((lvl) => ((lvl - floor) / -floor) * R)
  return (
    <svg width={cx * 2} height={cy * 2} className="max-w-full">
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="#334155" />
      {rings.map((rr, i) => <circle key={i} cx={cx} cy={cy} r={rr} fill="none" stroke="#1e293b" />)}
      <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="#1e293b" />
      <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="#1e293b" />
      <path d={path} fill="rgba(245,179,1,0.25)" stroke="#f5b301" strokeWidth="1.5" />
      <text x={cx} y={cy - R - 5} fontSize="9" fill="#64748b" textAnchor="middle">0°</text>
    </svg>
  )
}

function S11Chart({ data }) {
  const W = 340, H = 190, padL = 38, padB = 26, padT = 10, padR = 12
  const xs = data.freqs_ghz, ys = data.s11_db
  const xmin = Math.min(...xs), xmax = Math.max(...xs)
  const ymin = Math.min(-30, Math.min(...ys)), ymax = 2
  const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * (W - padL - padR)
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB)
  const path = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ')
  return (
    <svg width={W} height={H} className="max-w-full">
      <line x1={padL} y1={Y(-10)} x2={W - padR} y2={Y(-10)} stroke="#ef4444" strokeDasharray="4" />
      <line x1={X(data.f0_ghz)} y1={padT} x2={X(data.f0_ghz)} y2={H - padB} stroke="#64748b" strokeDasharray="2" />
      <path d={path} fill="none" stroke="#3b82f6" strokeWidth="2" />
      <text x={W - padR} y={Y(-10) - 3} fontSize="8" fill="#ef4444" textAnchor="end">-10 dB</text>
      <text x={W / 2} y={H - 2} fontSize="9" fill="#94a3b8" textAnchor="middle">Frequency (GHz)</text>
    </svg>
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
  const [result, setResult] = useState(null)
  const [pattern, setPattern] = useState(null)
  const [response, setResponse] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    Promise.all([
      fetch(`${API}/antennas`).then((r) => r.json()),
      fetch(`${API}/materials`).then((r) => r.json()),
      fetch(`${API}/bands`).then((r) => r.json()),
    ])
      .then(([a, m, b]) => {
        setAntennas(a); setMaterials(m); setBands(b)
        if (a.length) initAntenna(a[0], m)
      })
      .catch(() => setErr(`Cannot reach the API at ${API}. Start it with: uvicorn api.main:app`))
  }, [])

  function initAntenna(a, mats = materials) {
    const ni = {}
    let fv = 2.4, fu = 'GHz'
    for (const f of a.schema) {
      if (f.type === 'frequency') { fv = f.default; fu = f.unit || 'GHz'; ni[f.key] = fv * UNITS[fu] }
      else if (f.type === 'material') {
        const m = mats[0]
        ni._material_name = m?.name; ni.er = m?.er; ni.tan_d = m?.tan_d; ni.max_freq_ghz = m?.max_freq_ghz
      } else ni[f.key] = f.default
    }
    setSel(a); setFreqVal(fv); setFreqUnit(fu); setInputs(ni)
  }

  useEffect(() => {
    if (!sel) return
    const opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inputs) }
    fetch(`${API}/calculate/${sel.name}`, opt).then((r) => r.json()).then(setResult).catch(() => {})
    fetch(`${API}/pattern/${sel.name}`, opt).then((r) => (r.ok ? r.json() : null)).then(setPattern).catch(() => setPattern(null))
    fetch(`${API}/response/${sel.name}`, opt).then((r) => (r.ok ? r.json() : null)).then(setResponse).catch(() => setResponse(null))
  }, [sel, inputs])

  const setField = (k, v) => setInputs((p) => ({ ...p, [k]: v }))
  const setFreq = (v, u) => { setFreqVal(v); setFreqUnit(u); setField('frequency', v * UNITS[u]) }
  const pickBand = (b) => { const [v, u] = freqDisplay(b.frequency_hz); setFreq(v, u) }
  const pickMaterial = (name) => {
    const m = materials.find((x) => x.name === name)
    setInputs((p) => ({ ...p, _material_name: name, er: m.er, tan_d: m.tan_d, max_freq_ghz: m.max_freq_ghz }))
  }

  async function downloadPdf() {
    const res = await fetch(`${API}/report/${sel.name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inputs),
    })
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url; a.download = `${sel.name}_report.pdf`; a.click()
    URL.revokeObjectURL(url)
  }

  const material = materials.find((x) => x.name === inputs._material_name)

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60 px-6 py-4">
        {onHome && (
          <button onClick={onHome} className="mb-2 text-xs text-slate-400 transition hover:text-slate-200">← Back to home</button>
        )}
        <h1 className="text-2xl font-bold">📡 AntennaLab <span className="text-sm font-normal text-slate-400">· React</span></h1>
        <p className="text-sm text-slate-400">Frequency-based RF antenna design assistant — analytical first-pass dimensions.</p>
      </header>

      {err && <div className="m-6 rounded-lg border border-red-500/50 bg-red-500/10 p-4 text-red-300">{err}</div>}

      <div className="grid gap-6 p-6 lg:grid-cols-[220px_1fr_1.1fr]">
        <aside className="space-y-5">
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Antenna type</h2>
            <div className="space-y-1">
              {antennas.map((a) => (
                <button key={a.name} onClick={() => initAntenna(a)}
                  className={`block w-full rounded-md px-3 py-2 text-left text-sm transition ${sel?.name === a.name ? 'bg-amber-500 font-semibold text-slate-900' : 'bg-slate-800/60 hover:bg-slate-800'}`}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">⚡ Frequency preset</h2>
            <select onChange={(e) => { const b = bands.find((x) => x.name === e.target.value); if (b) pickBand(b) }}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm">
              <option>Manual</option>
              {bands.map((b) => <option key={b.id}>{b.name}</option>)}
            </select>
          </div>
        </aside>

        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <h2 className="mb-4 text-lg font-semibold">Parameters</h2>
          <div className="space-y-4">
            {sel?.schema.map((f) => {
              if (f.type === 'frequency')
                return (
                  <div key={f.key}>
                    <label className="mb-1 block text-sm text-slate-300">{f.label}</label>
                    <div className="flex gap-2">
                      <input type="number" step="any" value={freqVal}
                        onChange={(e) => setFreq(parseFloat(e.target.value) || 0, freqUnit)}
                        className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm" />
                      <select value={freqUnit} onChange={(e) => setFreq(freqVal, e.target.value)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2 text-sm">
                        {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                )
              if (f.type === 'material')
                return (
                  <div key={f.key}>
                    <label className="mb-1 block text-sm text-slate-300">{f.label}</label>
                    <select value={inputs._material_name || ''} onChange={(e) => pickMaterial(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm">
                      {materials.map((m) => <option key={m.id}>{m.name}</option>)}
                    </select>
                    {material && <p className="mt-1 text-xs text-slate-400">{material.manufacturer} · εr {material.er} · tanδ {material.tan_d} · ≤{material.max_freq_ghz} GHz</p>}
                  </div>
                )
              return (
                <div key={f.key}>
                  <label className="mb-1 block text-sm text-slate-300">{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
                  <input type="number" step="any" value={inputs[f.key] ?? f.default}
                    onChange={(e) => setField(f.key, parseFloat(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm" />
                </div>
              )
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <h2 className="mb-4 text-lg font-semibold">Results</h2>
          {result && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {result.results.map((o) => (
                  <div key={o.key} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                    <div className="text-xs text-slate-400">{o.label}</div>
                    <div className="text-lg font-semibold">{Number.isInteger(o.value) ? o.value : o.value.toFixed(3)} {o.unit}</div>
                  </div>
                ))}
              </div>

              {result.warnings?.length > 0 && (
                <div className="mt-4 space-y-2">
                  {result.warnings.map((n, i) => (
                    <div key={i} className={`rounded-md border px-3 py-2 text-sm ${SEV[n.severity] || ''}`}>
                      <span className="font-semibold">{n.severity}</span> — {n.message}
                    </div>
                  ))}
                </div>
              )}

              {result.geometry?.W && (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-300">Geometry</h3>
                  <Geometry g={result.geometry} />
                </div>
              )}

              {pattern && (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-300">Radiation pattern</h3>
                  <p className="mb-1 text-xs text-slate-400">{pattern.plane}</p>
                  <PolarPattern data={pattern} />
                </div>
              )}

              {response && (
                <div className="mt-4">
                  <h3 className="mb-1 text-sm font-semibold text-slate-300">Return loss (S11)</h3>
                  <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>Matched y₀ <b className="text-slate-200">{response.matched_inset_mm} mm</b></span>
                    <span>BW <b className="text-slate-200">{response.bandwidth_mhz} MHz</b></span>
                    <span>Frac. <b className="text-slate-200">{response.fractional_bw_pct}%</b></span>
                  </div>
                  <p className="mb-1 text-[10px] text-slate-500">Inset optimised with scipy for a 50 Ω match.</p>
                  <S11Chart data={response} />
                </div>
              )}

              <div className="mt-4 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-slate-300">
                {result.disclaimer}
              </div>

              <button onClick={downloadPdf}
                className="mt-4 rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-amber-400">
                ⬇️ Download PDF report
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
