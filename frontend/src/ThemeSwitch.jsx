import { Moon, Sun } from 'lucide-react'
import { useTheme } from './theme'

export default function ThemeSwitch() {
  const { theme, accent, setTheme, setAccent } = useTheme()
  return (
    <div className="al-theme-switch" role="group" aria-label="Theme and accent">
      <div className="al-seg">
        <button className={theme === 'dark' ? 'on' : ''} title="Dark" onClick={() => setTheme('dark')}>
          <Moon size={14} />
        </button>
        <button className={theme === 'light' ? 'on' : ''} title="Light" onClick={() => setTheme('light')}>
          <Sun size={14} />
        </button>
      </div>
      <div className="al-seg">
        <button className={accent === 'mint' ? 'on' : ''} title="Mint accent" onClick={() => setAccent('mint')}>
          <span className="al-acc-dot" style={{ background: '#34e6a0' }}></span>
        </button>
        <button className={accent === 'amber' ? 'on' : ''} title="Amber accent" onClick={() => setAccent('amber')}>
          <span className="al-acc-dot" style={{ background: '#f5b301' }}></span>
        </button>
      </div>
    </div>
  )
}
