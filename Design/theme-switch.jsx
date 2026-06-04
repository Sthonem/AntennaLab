/* AntennaLab — shared theme/accent switch (React). Load after React + lucide:
     <script type="text/babel" src="../../theme-switch.jsx"></script>
   Renders window.ThemeSwitch. Relies on window.ALTheme (theme-toggle.js). */
(function () {
  const { useState, useEffect } = React;

  function ThemeSwitch() {
    const [st, setSt] = useState(window.ALTheme ? window.ALTheme.get() : { theme: 'dark', accent: 'mint' });
    useEffect(() => {
      const h = () => setSt(window.ALTheme.get());
      window.addEventListener('al-theme', h);
      return () => window.removeEventListener('al-theme', h);
    });
    useEffect(() => { if (window.lucide) window.lucide.createIcons(); });
    const I = (n, s = 14) => <i data-lucide={n} style={{ width: s, height: s }}></i>;
    return (
      <div className="al-theme-switch" role="group" aria-label="Theme and accent">
        <div className="al-seg">
          <button className={st.theme === 'dark' ? 'on' : ''} title="Dark" onClick={() => window.ALTheme.setTheme('dark')}>{I('moon')}</button>
          <button className={st.theme === 'light' ? 'on' : ''} title="Light" onClick={() => window.ALTheme.setTheme('light')}>{I('sun')}</button>
        </div>
        <div className="al-seg">
          <button className={st.accent === 'mint' ? 'on' : ''} title="Mint accent" onClick={() => window.ALTheme.setAccent('mint')}>
            <span className="al-acc-dot" style={{ background: '#34e6a0' }}></span>
          </button>
          <button className={st.accent === 'amber' ? 'on' : ''} title="Amber accent" onClick={() => window.ALTheme.setAccent('amber')}>
            <span className="al-acc-dot" style={{ background: '#f5b301' }}></span>
          </button>
        </div>
      </div>
    );
  }

  // Styles injected once (token-driven so they follow the active theme)
  if (!document.getElementById('al-theme-switch-css')) {
    const s = document.createElement('style');
    s.id = 'al-theme-switch-css';
    s.textContent = `
      .al-theme-switch { display: inline-flex; gap: 6px; }
      .al-seg { display: inline-flex; background: var(--bg-2); border: 1px solid var(--line-1); border-radius: var(--r-pill); padding: 3px; gap: 2px; }
      .al-seg button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 24px; border: 0; cursor: pointer; background: transparent; color: var(--fg-2); border-radius: var(--r-pill); transition: all var(--dur-fast) var(--ease); }
      .al-seg button:hover { color: var(--fg-0); }
      .al-seg button.on { background: var(--signal-soft); color: var(--signal); box-shadow: var(--shadow-sm); }
      .al-acc-dot { width: 13px; height: 13px; border-radius: 50%; display: block; box-shadow: 0 0 0 1px rgba(0,0,0,0.25) inset; }
      .al-seg button.on .al-acc-dot { box-shadow: 0 0 0 2px var(--bg-0), 0 0 0 3px currentColor; }
    `;
    document.head.appendChild(s);
  }

  window.ThemeSwitch = ThemeSwitch;
})();
