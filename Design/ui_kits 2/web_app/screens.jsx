/* AntennaLab web-app kit — extra screens: Tabs, Library, Compare, Settings.
   Faithful extensions of the RF tool, built from the same component vocabulary.
   Exported to window. */
const { useState: useStateS } = React;

// Sample saved designs — real numbers via the live engine.
const M = window.AL.MATERIALS;
const mat = (id) => M.find((m) => m.id === id);
function design(id, aName, label, freqHz, matId, extra = {}) {
  const m = matId ? mat(matId) : null;
  const inputs = { frequency: freqHz, ...(m ? { _material: m.id, er: m.er, tan_d: m.tan_d, max: m.max } : {}), ...extra };
  if (aName === 'microstrip_patch') { inputs.h = inputs.h ?? 1.6; inputs.z0 = inputs.z0 ?? 50; }
  return { id, aName, label, freqHz, substrate: m ? m.name : '—', inputs,
           band: (freqHz / 1e9).toFixed(freqHz >= 1e9 ? 2 : 3) + ' GHz' };
}
const SAVED = [
  design('d1', 'microstrip_patch', 'Wi-Fi 2.4 patch', 2.45e9, 'fr4'),
  design('d2', 'microstrip_patch', '5G n78 patch', 3.5e9, 'ro4350b'),
  design('d3', 'microstrip_patch', 'Wi-Fi 5.8 patch', 5.8e9, 'rt5880'),
  design('d4', 'microstrip_patch', 'Wi-Fi 6E patch', 6.5e9, 'ro3003'),
  design('d5', 'yagi_uda', '868 MHz Yagi (3 dir.)', 868e6, null, { nd: 3, rs: 0.15, ds: 0.25 }),
  design('d6', 'dipole', 'GPS L1 dipole', 1575.42e6, null, { k: 0.95 }),
];
const ICONS = { microstrip_patch: 'radio-tower', yagi_uda: 'git-fork', dipole: 'antenna', monopole: 'antenna', helical: 'tornado', horn: 'megaphone', array: 'grip', wavelength: 'ruler' };
function run(d) { const a = window.AL.ANTENNAS.find((x) => x.name === d.aName); try { return a.calc(d.inputs); } catch (e) { return { outputs: [] }; } }
const fnum = (v, u) => { if (u === '' && Number.isInteger(v)) return String(v); const n = Math.abs(v) >= 100 ? 2 : 3; return Number(v.toFixed(n)).toString(); };

// --- Tabs ------------------------------------------------------------------
function Tabs({ view, setView }) {
  const tabs = [
    { id: 'calc', label: 'Calculator', icon: 'sliders-horizontal' },
    { id: 'compare', label: 'Compare', icon: 'columns-2' },
    { id: 'library', label: 'Library', icon: 'folder' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];
  return (
    <div className="al-tabs">
      <div className="al-tabs-inner">
        {tabs.map((t) => (
          <button key={t.id} className={'al-tab' + (view === t.id ? ' on' : '')} onClick={() => setView(t.id)}>
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// --- Library (saved designs) ----------------------------------------------
function Library({ onOpen }) {
  const [q, setQ] = useStateS('');
  const list = SAVED.filter((d) => d.label.toLowerCase().includes(q.toLowerCase()) || d.substrate.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="al-screen">
      <div className="al-screen-head">
        <div>
          <h2 className="al-screen-title">Saved designs</h2>
          <p className="al-screen-sub">{SAVED.length} designs · click any to open it in the calculator</p>
        </div>
        <div className="al-screen-actions">
          <div className="al-search"><Icon name="search" size={15} color="var(--fg-2)" /><input placeholder="Search designs…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <button className="al-btn primary"><Icon name="plus" size={16} /> New design</button>
        </div>
      </div>
      <div className="al-lib-grid">
        {list.map((d) => {
          const r = run(d); const o = r.outputs;
          return (
            <button key={d.id} className="al-lib-card" onClick={() => onOpen && onOpen(d)}>
              <div className="al-lib-top">
                <span className="al-lib-ico"><Icon name={ICONS[d.aName]} size={18} color="var(--signal)" /></span>
                <span className="al-lib-band">{d.band}</span>
              </div>
              <div className="al-lib-name">{d.label}</div>
              <div className="al-lib-sub">{d.substrate}</div>
              <div className="al-lib-metrics">
                {o.slice(0, 2).map((m2) => (
                  <div key={m2.key}><span>{m2.label.split(' ').slice(-1)[0].replace(/[()]/g, '') || m2.label}</span><b>{fnum(m2.value, m2.unit)}<i>{m2.unit}</i></b></div>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// --- Compare ---------------------------------------------------------------
function DualS11({ a, b }) {
  const ra = a.response, rb = b.response;
  if (!ra && !rb) return <div className="al-empty"><Icon name="activity" size={20} color="var(--fg-3)" /> S11 sweep available for patch designs only.</div>;
  const W = 560, H = 230, padL = 44, padB = 30, padT = 14, padR = 14;
  const all = [].concat(ra ? ra.freqs_ghz : [], rb ? rb.freqs_ghz : []);
  const xmin = Math.min(...all), xmax = Math.max(...all), ymin = -36, ymax = 2;
  const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * (W - padL - padR);
  const Y = (v) => padT + ((ymax - v) / (ymax - ymin)) * (H - padT - padB);
  const mk = (r) => r.freqs_ghz.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(r.s11_db[i]).toFixed(1)}`).join(' ');
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: '100%' }}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="var(--bg-scope)" stroke="var(--line-1)" />
      {[0, -10, -20, -30].map((t) => (<g key={t}><line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--grid)" /><text x={padL - 6} y={Y(t) + 3} fontSize="9" fill="var(--fg-3)" textAnchor="end" fontFamily="var(--font-mono)">{t}</text></g>))}
      <line x1={padL} y1={Y(-10)} x2={W - padR} y2={Y(-10)} stroke="var(--crit)" strokeDasharray="4 3" opacity="0.6" />
      {ra && <path d={mk(ra)} fill="none" stroke="var(--signal)" strokeWidth="2.2" style={{ filter: 'drop-shadow(0 0 4px var(--signal-glow))' }} />}
      {rb && <path d={mk(rb)} fill="none" stroke="var(--trace)" strokeWidth="2.2" strokeDasharray="5 3" />}
    </svg>
  );
}
function Compare() {
  const patchDesigns = SAVED;
  const [ai, setAi] = useStateS('d1');
  const [bi, setBi] = useStateS('d2');
  const A = SAVED.find((d) => d.id === ai), B = SAVED.find((d) => d.id === bi);
  const ra = run(A), rb = run(B);
  A.response = ra.response; B.response = rb.response;
  // union of output labels
  const labels = [];
  ra.outputs.forEach((o) => { if (!labels.find((l) => l.label === o.label)) labels.push(o); });
  rb.outputs.forEach((o) => { if (!labels.find((l) => l.label === o.label)) labels.push(o); });
  const valOf = (r, label) => { const o = r.outputs.find((x) => x.label === label); return o ? { v: fnum(o.value, o.unit), u: o.unit, raw: o.value } : null; };
  return (
    <div className="al-screen">
      <div className="al-screen-head">
        <div><h2 className="al-screen-title">Compare designs</h2><p className="al-screen-sub">Side-by-side dimensions and overlaid return loss.</p></div>
      </div>
      <div className="al-cmp-pickers">
        <div className="al-cmp-pick a"><span className="al-cmp-dot" style={{ background: 'var(--signal)' }}></span>
          <select value={ai} onChange={(e) => setAi(e.target.value)}>{SAVED.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></div>
        <span className="al-cmp-vs">vs</span>
        <div className="al-cmp-pick b"><span className="al-cmp-dot" style={{ background: 'var(--trace)' }}></span>
          <select value={bi} onChange={(e) => setBi(e.target.value)}>{SAVED.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></div>
      </div>
      <div className="al-cmp-table">
        <div className="al-cmp-row al-cmp-head"><span>Parameter</span><span className="num">{A.band} · {A.substrate}</span><span className="num">{B.band} · {B.substrate}</span></div>
        {labels.map((l) => {
          const va = valOf(ra, l.label), vb = valOf(rb, l.label);
          const diff = va && vb && Math.abs(va.raw - vb.raw) > 1e-6;
          return (
            <div className="al-cmp-row" key={l.label}>
              <span className="al-cmp-label">{l.label}</span>
              <span className="num">{va ? <>{va.v}<i>{va.u}</i></> : <em>—</em>}</span>
              <span className={'num' + (diff ? ' diff' : '')}>{vb ? <>{vb.v}<i>{vb.u}</i></> : <em>—</em>}</span>
            </div>
          );
        })}
      </div>
      <div className="al-viz-card" style={{ marginTop: 18 }}>
        <div className="al-viz-head"><Icon name="activity" size={13} /> Return loss · S11 overlay</div>
        <DualS11 a={A} b={B} />
      </div>
    </div>
  );
}

// --- Settings --------------------------------------------------------------
function SettingRow({ label, hint, children }) {
  return (<div className="al-set-row"><div><div className="al-set-label">{label}</div>{hint && <div className="al-set-hint">{hint}</div>}</div><div className="al-set-control">{children}</div></div>);
}
function Seg({ options, value, onChange }) {
  return (<div className="al-set-seg">{options.map((o) => <button key={o} className={value === o ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>)}</div>);
}
function Settings() {
  const [units, setUnits] = useStateS('mm');
  const [freqU, setFreqU] = useStateS('GHz');
  const [z0, setZ0] = useStateS('50');
  const [prec, setPrec] = useStateS('3');
  const [disc, setDisc] = useStateS(true);
  const th = window.ALTheme ? window.ALTheme.get() : { theme: 'dark', accent: 'mint' };
  return (
    <div className="al-screen al-screen-narrow">
      <div className="al-screen-head"><div><h2 className="al-screen-title">Settings</h2><p className="al-screen-sub">Defaults applied to new calculations.</p></div></div>
      <div className="al-set-group">
        <div className="al-set-group-head">Units & display</div>
        <SettingRow label="Length units" hint="Output dimensions"><Seg options={['mm', 'mil', 'cm']} value={units} onChange={setUnits} /></SettingRow>
        <SettingRow label="Default frequency unit"><Seg options={['MHz', 'GHz']} value={freqU} onChange={setFreqU} /></SettingRow>
        <SettingRow label="Decimal precision" hint="Significant digits in readouts"><Seg options={['2', '3', '4']} value={prec} onChange={setPrec} /></SettingRow>
      </div>
      <div className="al-set-group">
        <div className="al-set-group-head">Design defaults</div>
        <SettingRow label="Default substrate"><div className="al-input select" style={{ width: 220, height: 38 }}><select defaultValue="fr4">{M.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><Icon name="layers" size={14} color="var(--fg-2)" /></div></SettingRow>
        <SettingRow label="Target feed impedance" hint="Inset-feed match target"><div className="al-input" style={{ width: 120, height: 38 }}><input value={z0} onChange={(e) => setZ0(e.target.value)} /><span className="al-unit-tag">Ω</span></div></SettingRow>
      </div>
      <div className="al-set-group">
        <div className="al-set-group-head">Appearance</div>
        <SettingRow label="Theme"><Seg options={['dark', 'light']} value={th.theme} onChange={(v) => window.ALTheme.setTheme(v)} /></SettingRow>
        <SettingRow label="Accent"><Seg options={['mint', 'amber']} value={th.accent} onChange={(v) => window.ALTheme.setAccent(v)} /></SettingRow>
        <SettingRow label="Show disclaimer banner" hint="The EM-verification reminder under results"><button className={'al-toggle' + (disc ? ' on' : '')} onClick={() => setDisc(!disc)}><span></span></button></SettingRow>
      </div>
    </div>
  );
}

Object.assign(window, { Tabs, Library, Compare, Settings });
