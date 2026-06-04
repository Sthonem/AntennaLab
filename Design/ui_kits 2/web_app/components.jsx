/* AntennaLab web-app kit — UI components. Exported to window. */
const { useState, useEffect, useRef } = React;

const UNITS = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1 };
const fmt = (v, unit) => {
  if (unit === '' && Number.isInteger(v)) return String(v);
  if (Number.isInteger(v) && Math.abs(v) >= 100) return v.toLocaleString();
  const n = Math.abs(v) >= 100 ? 2 : 3;
  return Number(v.toFixed(n)).toString();
};
const Icon = ({ name, size = 18, color, style }) => (
  <i data-lucide={name} style={{ width: size, height: size, color, ...style }}></i>
);

// --- Top bar ---------------------------------------------------------------
function Header() {
  return (
    <header className="al-header">
      <div className="al-brand">
        <svg width="30" height="30" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="33" r="3.4" fill="var(--signal)" /><rect x="22.7" y="20" width="2.6" height="14" rx="1.3" fill="var(--signal)" />
          <path d="M14.8 23.2a13 13 0 0 1 18.4 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M10.2 18.6a19.5 19.5 0 0 1 27.6 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
          <path d="M5.6 14a26 26 0 0 1 36.8 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.25" />
        </svg>
        <div>
          <div className="al-word">Antenna<b>Lab</b></div>
          <div className="al-tagline">RF antenna design assistant</div>
        </div>
      </div>
      <div className="al-header-meta">
        <span className="al-pill-static"><Icon name="zap" size={13} /> engine · analytical</span>
        <span className="al-pill-static"><Icon name="check" size={13} color="var(--signal)" /> 8 types · 9 substrates</span>
        {window.ThemeSwitch ? React.createElement(window.ThemeSwitch) : null}
      </div>
    </header>
  );
}

// --- Antenna picker rail ---------------------------------------------------
function AntennaPicker({ antennas, selected, onSelect, bands, onBand, activeBand }) {
  return (
    <aside className="al-rail">
      <div className="al-rail-group">
        <div className="al-rail-head">Antenna type</div>
        <div className="al-list">
          {antennas.map((a) => (
            <button key={a.name} onClick={() => onSelect(a)}
              className={'al-item' + (selected.name === a.name ? ' sel' : '')}>
              <Icon name={a.icon} size={17} />
              <span>{a.label}</span>
              {a.flagship && <span className="al-flag">core</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="al-rail-group">
        <div className="al-rail-head"><Icon name="zap" size={12} /> Frequency preset</div>
        <div className="al-chips">
          {bands.map((b) => (
            <button key={b.id} onClick={() => onBand(b)}
              className={'al-chip' + (activeBand === b.id ? ' on' : '')}>{b.name}</button>
          ))}
        </div>
      </div>
    </aside>
  );
}

// --- Parameter form --------------------------------------------------------
function ParameterForm({ antenna, inputs, freq, setField, setFreq, materials, pickMaterial, material }) {
  const [focus, setFocus] = useState(null);
  return (
    <section className="al-panel">
      <div className="al-panel-head"><Icon name="sliders-horizontal" size={16} /> Parameters</div>
      <div className="al-fields">
        {antenna.schema.map((f) => {
          if (f.type === 'frequency')
            return (
              <div className="al-field" key={f.key}>
                <label>{f.label}</label>
                <div className={'al-input' + (focus === f.key ? ' focused' : '')}>
                  <input type="number" step="any" value={freq.val}
                    onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                    onChange={(e) => setFreq(parseFloat(e.target.value) || 0, freq.unit)} />
                  <select value={freq.unit} onChange={(e) => setFreq(freq.val, e.target.value)}>
                    {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
                  </select>
                </div>
              </div>
            );
          if (f.type === 'material')
            return (
              <div className="al-field" key={f.key}>
                <label>{f.label}</label>
                <div className={'al-input select' + (focus === f.key ? ' focused' : '')}>
                  <select value={inputs._material || ''} onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                    onChange={(e) => pickMaterial(e.target.value)}>
                    {materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <Icon name="layers" size={15} color="var(--fg-2)" />
                </div>
                {material && <p className="al-hint">{material.mfr} · εr {material.er} · tanδ {material.tan_d} · ≤{material.max} GHz</p>}
              </div>
            );
          return (
            <div className="al-field" key={f.key}>
              <label>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
              <div className={'al-input' + (focus === f.key ? ' focused' : '')}>
                <input type="number" step="any" value={inputs[f.key] ?? f.default}
                  onFocus={() => setFocus(f.key)} onBlur={() => setFocus(null)}
                  onChange={(e) => setField(f.key, parseFloat(e.target.value) || 0)} />
                {f.unit && <span className="al-unit-tag">{f.unit}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// --- Readout grid ----------------------------------------------------------
function ReadoutGrid({ outputs }) {
  return (
    <div className="al-readouts">
      {outputs.map((o, i) => {
        const accent = i === 0 ? 'var(--signal)' : (o.label.includes('εeff') || o.label.includes('gain') || o.label.includes('Gain') ? 'var(--trace)' : 'var(--fg-0)');
        return (
          <div className="al-readout" key={o.key}>
            <div className="al-readout-lbl">{o.label}</div>
            <div className="al-readout-val" style={{ color: accent }}>
              {fmt(o.value, o.unit)}{o.unit && <span className="al-readout-u">{o.unit}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// --- Warnings --------------------------------------------------------------
const SEV = {
  CRITICAL: { c: 'var(--crit)', bg: 'var(--crit-soft)', bd: 'var(--crit-line)', icon: 'octagon-alert' },
  WARNING:  { c: 'var(--warn)', bg: 'var(--warn-soft)', bd: 'var(--warn-line)', icon: 'triangle-alert' },
  INFO:     { c: 'var(--info)', bg: 'var(--info-soft)', bd: 'var(--info-line)', icon: 'info' },
};
function WarningList({ warnings }) {
  if (!warnings || !warnings.length) return null;
  return (
    <div className="al-warns">
      {warnings.map((w, i) => {
        const s = SEV[w.severity] || SEV.INFO;
        return (
          <div className="al-warn" key={i} style={{ background: s.bg, borderColor: s.bd }}>
            <Icon name={s.icon} size={17} color={s.c} style={{ flex: 'none', marginTop: 1 }} />
            <div>
              <span className="al-warn-tag" style={{ color: s.c }}>{w.severity}</span>
              <span className="al-warn-msg">{w.message}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Disclaimer() {
  return (
    <div className="al-disclaimer">
      <Icon name="shield-alert" size={15} color="var(--info)" style={{ flex: 'none', marginTop: 1 }} />
      <span>Initial design dimensions from analytical formulas. Verify final performance with EM simulation (HFSS / CST / openEMS) or measurement before fabrication.</span>
    </div>
  );
}

Object.assign(window, { Header, AntennaPicker, ParameterForm, ReadoutGrid, WarningList, Disclaimer, Icon, UNITS, fmt });
