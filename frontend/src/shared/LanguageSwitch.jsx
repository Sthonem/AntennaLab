import { useLanguage, useTranslator } from './language'

const LANGUAGES = [
  { code: 'tr', label: 'Türkçe' },
  { code: 'en', label: 'English' },
]

export default function LanguageSwitch() {
  const { language, setLanguage } = useLanguage()
  const t = useTranslator()
  return (
    <div className="al-seg al-language" role="group" aria-label={t('Language')} translate="no">
      {LANGUAGES.map(({ code, label }) => (
        <button key={code} type="button" className={language === code ? 'on' : ''}
          lang={code} title={label} aria-label={label} aria-pressed={language === code}
          onClick={() => setLanguage(code)}>{code.toUpperCase()}</button>
      ))}
    </div>
  )
}
