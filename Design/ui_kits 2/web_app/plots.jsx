/* AntennaLab web-app kit — data-viz plots (SVG, token-driven so they follow the
   active theme/accent). Exported to window. */

// --- Patch geometry drawing ------------------------------------------------
function GeometryPlot({ g }) {
  if (!g || !('W' in g)) return null;
  const { W, L, gw, gl } = g;
  const y0 = g.y0 || 0, feedW = g.feed_w || 0;
  const pad = 34, box = 300;
  const scale = box / Math.max(gw, gl);
  const sgw = gw * scale, sgl = gl * scale, sw = W * scale, sl = L * scale;
  const cx = pad + sgw / 2, cy = pad + sgl / 2;
  const px = cx - sw / 2, py = cy - sl / 2;
  const sfw = Math.max(feedW * scale, 3), sy0 = y0 * scale;
  const fx = cx - sfw / 2, ftop = py + sl - sy0, fbot = pad + sgl;
  return (
    <svg width={sgw + 2 * pad + 60} height={sgl + 2 * pad + 20} style={{ maxWidth: '100%' }}>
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
  );
}

// --- Polar radiation pattern ----------------------------------------------
function PolarPattern({ data }) {
  if (!data) return null;
  const floor = -40, R = 116, cx = 140, cy = 140;
  const pt = (a, lvl) => {
    const r = ((Math.max(lvl, floor) - floor) / -floor) * R;
    const rad = (a * Math.PI) / 180;
    return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)];
  };
  const path = data.angles_deg
    .map((a, i) => { const [x, y] = pt(a, data.level_db[i]); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; })
    .join(' ') + ' Z';
  const rings = [-10, -20, -30].map((lvl) => ({ r: ((lvl - floor) / -floor) * R, lvl }));
  return (
    <svg width={cx * 2} height={cy * 2} style={{ maxWidth: '100%' }}>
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
  );
}

// --- Return loss S11 sweep -------------------------------------------------
function S11Chart({ data }) {
  if (!data) return null;
  const W = 360, H = 200, padL = 42, padB = 28, padT = 14, padR = 14;
  const xs = data.freqs_ghz, ys = data.s11_db;
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  const ymin = Math.min(-35, Math.min(...ys)), ymax = 2;
  const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * (W - padL - padR);
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB);
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ');
  const area = `${line} L${X(xmax).toFixed(1)} ${Y(ymin).toFixed(1)} L${X(xmin).toFixed(1)} ${Y(ymin).toFixed(1)} Z`;
  const yticks = [0, -10, -20, -30];
  return (
    <svg width={W} height={H} style={{ maxWidth: '100%' }}>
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
  );
}

Object.assign(window, { GeometryPlot, PolarPattern, S11Chart });
