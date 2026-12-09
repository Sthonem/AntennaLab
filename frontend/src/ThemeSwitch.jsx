import { Moon, Sun } from 'lucide-react'
import { useTheme } from './theme'
import { useTranslator } from './shared/language'

export default function ThemeSwitch() {
  const { theme, accent, setTheme, setAccent } = useTheme()
  const t = useTranslator()
  return (
    <div className="al-theme-switch" role="group" aria-label={t('Theme and accent')}>
      <div className="al-seg">
        <button type="button" className={theme === 'dark' ? 'on' : ''} title={t('Dark')} aria-label={t('Dark')}
          aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
          <Moon size={14} aria-hidden="true" />
        </button>
        <button type="button" className={theme === 'light' ? 'on' : ''} title={t('Light')} aria-label={t('Light')}
          aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
          <Sun size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="al-seg">
        <button type="button" className={accent === 'mint' ? 'on' : ''} title={t('Mint accent')} aria-label={t('Mint accent')}
          aria-pressed={accent === 'mint'} onClick={() => setAccent('mint')}>
          <span className="al-acc-dot" aria-hidden="true" style={{ background: '#34e6a0' }}></span>
        </button>
        <button type="button" className={accent === 'amber' ? 'on' : ''} title={t('Amber accent')} aria-label={t('Amber accent')}
          aria-pressed={accent === 'amber'} onClick={() => setAccent('amber')}>
          <span className="al-acc-dot" aria-hidden="true" style={{ background: '#f5b301' }}></span>
        </button>
      </div>
    </div>
  )
}
