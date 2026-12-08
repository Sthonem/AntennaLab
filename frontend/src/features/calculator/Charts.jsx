import { useLanguage, useTranslator } from '../../shared/language.jsx'
import { calculatorTr } from './tr.js'

export function GeometryPlot({ g }) {
  const { locale } = useLanguage()
  const t = useTranslator(calculatorTr)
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
  const dimension = (value) => value.toLocaleString(locale, {
    minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false,
  })
  return (
    <svg viewBox={`0 0 ${vbW} ${vbH}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={t('Patch geometry')}
      style={{ display: 'block', width: '100%', maxWidth: 'var(--al-chart-limit, 560px)', height: 'auto', margin: '0 auto' }}>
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
          <text x={fx + sfw + 7} y={ftop + sy0 / 2} fontSize="10" fill="var(--fg-2)" fontFamily="var(--font-mono)">y₀ {dimension(y0)}</text>
        </>
      )}
      <text x={cx} y={py - 8} fontSize="11" textAnchor="middle" fill="var(--fg-0)" fontFamily="var(--font-mono)">W {dimension(W)} mm</text>
      <text x={px - 10} y={cy} fontSize="11" textAnchor="middle" fill="var(--fg-0)" fontFamily="var(--font-mono)" transform={`rotate(-90 ${px - 10} ${cy})`}>L {dimension(L)} mm</text>
      <text x={pad} y={pad + sgl + 15} fontSize="10" fill="var(--fg-2)" fontFamily="var(--font-mono)">{t('Ground {width} × {length} mm', { width: dimension(gw), length: dimension(gl) })}</text>
    </svg>
  )
}

export function PolarPattern({ data }) {
  const t = useTranslator(calculatorTr)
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
    <svg viewBox={`0 0 ${cx * 2} ${cy * 2}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={t('Radiation pattern')}
      style={{ display: 'block', width: '100%', maxWidth: `var(--al-chart-limit, ${cx * 2}px)`, height: 'auto', margin: '0 auto' }}>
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

export function S11Chart({ data }) {
  const t = useTranslator(calculatorTr)
  if (!data) return null
  const W = 360, H = 200, padL = 42, padB = 28, padT = 14, padR = 14
  const xs = data.freqs_ghz, ys = data.s11_db
  const threshold = data.s11_threshold_db ?? -10
  const band = data.s11_threshold_band
  const xmin = Math.min(...xs), xmax = Math.max(...xs)
  const ymin = Math.min(-35, Math.min(...ys)), ymax = 2
  const X = (v) => padL + (xmax === xmin ? 0.5 : (v - xmin) / (xmax - xmin)) * (W - padL - padR)
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB)
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ')
  const area = `${line} L${X(xmax).toFixed(1)} ${Y(ymin).toFixed(1)} L${X(xmin).toFixed(1)} ${Y(ymin).toFixed(1)} Z`
  const yticks = [0, -10, -20, -30]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label={t('Modeled S11 versus frequency')}
      style={{ display: 'block', width: '100%', height: 'auto' }}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {yticks.map((t) => (
        <g key={t}>
          <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={Y(t) + 3} fontSize="9" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{t}</text>
        </g>
      ))}
      <line x1={padL} y1={Y(threshold)} x2={W - padR} y2={Y(threshold)} stroke="var(--crit)" strokeDasharray="4 3" opacity="0.7" />
      <line x1={X(data.f0_ghz)} y1={padT} x2={X(data.f0_ghz)} y2={H - padB} stroke="var(--fg-2)" strokeDasharray="2 3" />
      <path d={area} fill="var(--trace-soft)" />
      <path d={line} fill="none" stroke="var(--trace)" strokeWidth="2.2"
        style={{ filter: 'drop-shadow(0 0 5px var(--trace-line))' }} />
      {band && [band.low_ghz, band.high_ghz].map((frequency) => (
        <circle key={frequency} cx={X(frequency)} cy={Y(threshold)} r="2.5" fill="var(--crit)" />
      ))}
      <text x={W - padR} y={Y(threshold) - 4} fontSize="8" fill="var(--crit)" textAnchor="end" fontFamily="var(--font-mono)">{String(threshold).replace('-', '−')} dB</text>
      <text x={X(data.f0_ghz)} y={H - padB + 12} fontSize="8" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">f₀</text>
      <text x={(W + padL) / 2} y={H - 4} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">{t('Frequency (GHz)')}</text>
    </svg>
  )
}

export function SensitivityChart({ data }) {
  const { locale } = useLanguage()
  const t = useTranslator(calculatorTr)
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
  const deviation = new Intl.NumberFormat(locale, { style: 'percent', signDisplay: 'exceptZero' })
  const frequency = new Intl.NumberFormat(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label={t('Resonant frequency sensitivity to substrate tolerance')}
      style={{ display: 'block', width: '100%', height: 'auto' }}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {yticks.map((t, i) => (
        <g key={i}>
          <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={Y(t) + 3} fontSize="8.5" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{frequency.format(t)}</text>
        </g>
      ))}
      {xticks.map((t) => (
        <g key={t}>
          <line x1={X(t)} y1={padT} x2={X(t)} y2={H - padB} stroke={t === 0 ? 'var(--fg-2)' : 'var(--grid)'} strokeDasharray={t === 0 ? '2 3' : undefined} />
          <text x={X(t)} y={H - padB + 12} fontSize="8.5" fill="var(--fg-3)" textAnchor="middle" fontFamily="var(--font-mono)">{deviation.format(t / 100)}</text>
        </g>
      ))}
      <line x1={padL} y1={Y(data.f0_ghz)} x2={W - padR} y2={Y(data.f0_ghz)} stroke="var(--fg-2)" strokeDasharray="2 3" opacity="0.6" />
      <path d={hPath} fill="none" stroke="var(--trace)" strokeWidth="2"
        style={{ filter: 'drop-shadow(0 0 4px var(--trace-line))' }} />
      <path d={erPath} fill="none" stroke="var(--signal)" strokeWidth="2.2"
        style={{ filter: 'drop-shadow(0 0 5px var(--signal-glow))' }} />
      <circle cx={X(0)} cy={Y(data.f0_ghz)} r="3" fill="var(--fg-0)" />
      <text x={(W + padL) / 2} y={H - 4} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)">{t('Tolerance deviation')}</text>
      <text x={padL - 38} y={padT + (H - padT - padB) / 2} fontSize="9" fill="var(--fg-2)" textAnchor="middle" fontFamily="var(--font-mono)"
        transform={`rotate(-90 ${padL - 38} ${padT + (H - padT - padB) / 2})`}>f₀ (GHz)</text>
    </svg>
  )
}
