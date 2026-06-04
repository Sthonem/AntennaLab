/* AntennaLab landing — sections. Exported to window. */
const { useState, useEffect } = React;

const LIcon = ({ name, size = 18, color, style }) => (
  <i data-lucide={name} style={{ width: size, height: size, color, ...style }}></i>
);

const ANT_TYPES = [
  { icon: 'ruler',        name: 'Wavelength',        out: 'λ, λ/2, λ/4' },
  { icon: 'antenna',      name: 'Half-wave dipole',  out: 'total + arm length' },
  { icon: 'antenna',      name: 'Quarter-wave monopole', out: 'length, ground radius' },
  { icon: 'radio-tower',  name: 'Microstrip patch',  out: 'W, L, εeff, inset, S11', flag: true },
  { icon: 'git-fork',     name: 'Yagi-Uda array',    out: 'elements, boom, gain' },
  { icon: 'tornado',      name: 'Helical (axial)',   out: 'circumference, pitch, gain' },
  { icon: 'megaphone',    name: 'Pyramidal horn',    out: 'aperture a × b, gain' },
  { icon: 'grip',         name: 'Linear array',      out: 'spacing, span, HPBW' },
];

const SUBSTRATES = [
  { name: 'FR-4 (Standard)',       mfr: 'Generic',   er: '4.4',    tan: '0.02',   max: '3' },
  { name: 'Rogers RT/duroid 5880', mfr: 'Rogers',    er: '2.2',    tan: '0.0009', max: '40' },
  { name: 'Rogers RO4350B',        mfr: 'Rogers',    er: '3.48',   tan: '0.0037', max: '20' },
  { name: 'Rogers RO3003',         mfr: 'Rogers',    er: '3.0',    tan: '0.001',  max: '30' },
  { name: 'Taconic RF-35',         mfr: 'Taconic',   er: '3.5',    tan: '0.0019', max: '20' },
  { name: 'Taconic TLY-5',         mfr: 'Taconic',   er: '2.2',    tan: '0.0009', max: '30' },
  { name: 'Arlon IsoClad 917',     mfr: 'Arlon',     er: '2.33',   tan: '0.0013', max: '20' },
  { name: 'Alumina (Al₂O₃)',       mfr: 'Ceramic',   er: '9.8',    tan: '0.0001', max: '30' },
  { name: 'Air',                   mfr: 'Reference', er: '1.0006', tan: '0.0',    max: '100' },
];

function Mark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <circle cx="24" cy="33" r="3.4" fill="var(--signal)" /><rect x="22.7" y="20" width="2.6" height="14" rx="1.3" fill="var(--signal)" />
      <path d="M14.8 23.2a13 13 0 0 1 18.4 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M10.2 18.6a19.5 19.5 0 0 1 27.6 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
      <path d="M5.6 14a26 26 0 0 1 36.8 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.25" />
    </svg>
  );
}

function Nav() {
  return (
    <nav className="lp-nav">
      <div className="lp-nav-inner">
        <a className="lp-brand" href="#top"><Mark /><span className="lp-word">Antenna<b>Lab</b></span></a>
        <div className="lp-nav-links">
          <a href="#types">Antennas</a>
          <a href="#substrates">Substrates</a>
          <a href="#trust">How it works</a>
        </div>
        <div className="lp-nav-right">
          {window.ThemeSwitch ? React.createElement(window.ThemeSwitch) : null}
          <a className="lp-btn primary sm" href="../web_app/index.html"><LIcon name="radio-tower" size={15} /> Open the calculator</a>
        </div>
      </div>
    </nav>
  );
}

// Mini "scope" preview used in the hero
function ScopePanel() {
  const W = 380, H = 200, padL = 36, padB = 24, padT = 14, padR = 12;
  const xs = [], ys = [];
  for (let i = 0; i < 121; i++) {
    const f = -3 + 6 * (i / 120);
    xs.push(f);
    ys.push(Math.max(-34 * Math.exp(-Math.pow(f * 3.4, 2)), -34) + 0.6 * Math.abs(f));
  }
  const xmin = -3, xmax = 3, ymin = -36, ymax = 2;
  const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * (W - padL - padR);
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB);
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join(' ');
  return (
    <div className="lp-scope">
      <div className="lp-scope-head"><span><LIcon name="activity" size={13} /> RETURN LOSS · S11</span><span className="lp-scope-tag">2.40 GHz · FR-4</span></div>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
        <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
        {[0, -10, -20, -30].map((t) => (
          <g key={t}>
            <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" />
            <text x={padL - 6} y={Y(t) + 3} fontSize="9" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{t}</text>
          </g>
        ))}
        <line x1={padL} y1={Y(-10)} x2={W - padR} y2={Y(-10)} stroke="var(--crit)" strokeDasharray="4 3" opacity="0.6" />
        <path d={line} fill="none" stroke="var(--trace)" strokeWidth="2.2" style={{ filter: 'drop-shadow(0 0 5px var(--trace-line))' }} />
        <text x={W - padR} y={Y(-10) - 4} fontSize="8" fill="var(--crit)" textAnchor="end" fontFamily="var(--font-mono)">−10 dB</text>
      </svg>
      <div className="lp-scope-readouts">
        <div><span>PATCH W</span><b>38.01<i>mm</i></b></div>
        <div><span>PATCH L</span><b>29.42<i>mm</i></b></div>
        <div><span>εeff</span><b style={{ color: 'var(--signal)' }}>4.086</b></div>
        <div><span>BANDWIDTH</span><b style={{ color: 'var(--trace)' }}>26.3<i>MHz</i></b></div>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <header className="lp-hero" id="top">
      <div className="lp-hero-grid">
        <div className="lp-hero-copy">
          <div className="lp-eyebrow">RF antenna design assistant</div>
          <h1 className="lp-display">First-pass antenna dimensions, <span className="mint">in milliseconds.</span></h1>
          <p className="lp-lede">Enter a target frequency, pick a substrate and an antenna type. AntennaLab returns the initial theoretical design values from accepted analytical formulas — before you ever open an EM solver.</p>
          <div className="lp-hero-cta">
            <a className="lp-btn primary" href="../web_app/index.html"><LIcon name="radio-tower" size={17} /> Open the calculator</a>
            <a className="lp-btn ghost" href="#types">Browse antenna types <LIcon name="arrow-right" size={16} /></a>
          </div>
          <div className="lp-hero-stats">
            <div><b>8</b><span>antenna types</span></div>
            <div className="div"></div>
            <div><b>9</b><span>substrate laminates</span></div>
            <div className="div"></div>
            <div><b>12</b><span>frequency bands</span></div>
          </div>
        </div>
        <ScopePanel />
      </div>
    </header>
  );
}

function Steps() {
  const steps = [
    { icon: 'zap', n: '01', t: 'Pick a frequency', d: 'Type any value or choose from 12 presets — Wi-Fi, LoRa, GPS, 5G n78, BLE.' },
    { icon: 'layers', n: '02', t: 'Choose a substrate', d: '9 real laminates with datasheet εr, tanδ and recommended frequency limits.' },
    { icon: 'radio-tower', n: '03', t: 'Read the geometry', d: 'Dimensions, radiation pattern and an S11 return-loss sweep, recomputed live.' },
  ];
  return (
    <section className="lp-section lp-steps">
      <div className="lp-steps-grid">
        {steps.map((s) => (
          <div className="lp-step" key={s.n}>
            <div className="lp-step-top"><span className="lp-step-ico"><LIcon name={s.icon} size={20} color="var(--signal)" /></span><span className="lp-step-n">{s.n}</span></div>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function AntennaGrid() {
  return (
    <section className="lp-section" id="types">
      <div className="lp-section-head">
        <div className="lp-eyebrow">Eight strategies</div>
        <h2 className="lp-h2">One engine, every common antenna.</h2>
        <p className="lp-sub">Each type declares its own inputs and formulas. Add an antenna and the form generates itself.</p>
      </div>
      <div className="lp-types">
        {ANT_TYPES.map((a) => (
          <div className={'lp-type' + (a.flag ? ' flag' : '')} key={a.name}>
            <LIcon name={a.icon} size={22} color={a.flag ? 'var(--signal)' : 'var(--fg-1)'} />
            <div className="lp-type-name">{a.name}{a.flag && <span className="lp-type-flag">core</span>}</div>
            <div className="lp-type-out">{a.out}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SubstrateLibrary() {
  return (
    <section className="lp-section" id="substrates">
      <div className="lp-section-head">
        <div className="lp-eyebrow">Material library</div>
        <h2 className="lp-h2">Real laminates, real datasheets.</h2>
        <p className="lp-sub">Selecting a substrate auto-fills its dielectric constant and loss tangent, and warns when you push it past its recommended frequency.</p>
      </div>
      <div className="lp-table">
        <div className="lp-tr lp-th">
          <span>Substrate</span><span>Manufacturer</span><span className="num">εr</span><span className="num">tanδ</span><span className="num">≤ GHz</span>
        </div>
        {SUBSTRATES.map((s) => (
          <div className="lp-tr" key={s.name}>
            <span className="lp-td-name">{s.name}</span><span className="lp-td-mfr">{s.mfr}</span>
            <span className="num">{s.er}</span><span className="num">{s.tan}</span><span className="num mint">{s.max}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Credibility() {
  return (
    <section className="lp-section lp-trust" id="trust">
      <div className="lp-trust-grid">
        <div>
          <div className="lp-eyebrow">Honest by design</div>
          <h2 className="lp-h2">A starting point — never the last word.</h2>
          <p className="lp-sub">AntennaLab gives you analytical first-pass dimensions in milliseconds. It does not replace a full-wave EM solver, and it never pretends to.</p>
          <div className="lp-disclaimer">
            <LIcon name="shield-alert" size={17} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
            <span>Initial design dimensions from analytical formulas. Verify final performance with EM simulation (HFSS / CST / openEMS) or measurement before fabrication.</span>
          </div>
        </div>
        <div className="lp-cites">
          <div className="lp-cite-head"><LIcon name="book-open" size={15} color="var(--fg-2)" /> Formula ground truth</div>
          <ul>
            <li><b>Balanis</b> — <i>Antenna Theory</i>, Ch. 14. Transmission-line patch model, fringing ΔL, inset-feed match. The patch reproduces a worked example.</li>
            <li><b>Pozar</b> — <i>Microwave Engineering</i>. Microstrip W/h ↔ Z₀ synthesis; TE1 surface-wave cutoff used by the warning engine.</li>
            <li><b>McLean</b> — IEEE TAP 1996. Chu–McLean electrically-small radiation-Q limit.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function CTA() {
  return (
    <section className="lp-section">
      <div className="lp-cta">
        <Mark size={40} />
        <h2 className="lp-h2">Open the calculator.</h2>
        <p className="lp-sub">No sign-up. Pick a frequency and start reading dimensions.</p>
        <a className="lp-btn primary" href="../web_app/index.html"><LIcon name="radio-tower" size={17} /> Launch AntennaLab</a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-footer-inner">
        <div className="lp-brand"><Mark size={24} /><span className="lp-word" style={{ fontSize: 16 }}>Antenna<b>Lab</b></span></div>
        <span className="lp-foot-note">Analytical RF design assistant · results are initial dimensions — verify with EM simulation.</span>
      </div>
    </footer>
  );
}

Object.assign(window, { Nav, Hero, Steps, AntennaGrid, SubstrateLibrary, Credibility, CTA, Footer, LIcon });
