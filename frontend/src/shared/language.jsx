import { createContext, useContext, useEffect, useState } from 'react'

const STORAGE_KEY = 'al-language'
const LanguageContext = createContext(null)
const LOCALES = { en: 'en-US', tr: 'tr-TR' }
const TITLES = { en: 'AntennaLab — RF antenna design assistant', tr: 'AntennaLab — RF anten tasarım asistanı' }

const sharedTurkish = {
  Calculator: 'Hesaplayıcı',
  Measurements: 'Ölçümler',
  Simulations: 'Simülasyonlar',
  'Opening {workspace}…': '{workspace} açılıyor…',
  Language: 'Dil',
  'Theme and accent': 'Tema ve vurgu rengi',
  Dark: 'Koyu tema',
  Light: 'Açık tema',
  'Mint accent': 'Nane yeşili vurgu',
  'Amber accent': 'Kehribar vurgu',
  'Developed by': 'Geliştiren',
}

function readLanguage() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'tr' ? 'tr' : 'en'
  } catch {
    return 'en'
  }
}

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(readLanguage)

  useEffect(() => {
    document.documentElement.lang = language
    document.title = TITLES[language]
    try {
      localStorage.setItem(STORAGE_KEY, language)
    } catch {
      // The current session keeps working if local storage is unavailable.
    }
  }, [language])

  return (
    <LanguageContext.Provider value={{ language, locale: LOCALES[language], setLanguage }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  return useContext(LanguageContext)
}

export function useTranslator(dictionary = {}) {
  const { language } = useLanguage()
  return (english, values) => {
    const source = language === 'tr' ? (dictionary[english] ?? sharedTurkish[english] ?? english) : english
    if (!values) return source
    return source.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token)
  }
}
