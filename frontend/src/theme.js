import { useEffect, useState } from 'react'

const KT = 'al-theme'
const KA = 'al-accent'

function read() {
  return {
    theme: localStorage.getItem(KT) || 'light',
    accent: localStorage.getItem(KA) || 'mint',
  }
}

function apply({ theme, accent }) {
  const html = document.documentElement
  if (theme === 'light') html.setAttribute('data-theme', 'light')
  else html.removeAttribute('data-theme')
  if (accent === 'amber') html.setAttribute('data-accent', 'amber')
  else html.removeAttribute('data-accent')
}

export function useTheme() {
  const [state, setState] = useState(read)

  useEffect(() => {
    apply(state)
    localStorage.setItem(KT, state.theme)
    localStorage.setItem(KA, state.accent)
  }, [state])

  return {
    ...state,
    setTheme: (theme) => setState((s) => ({ ...s, theme })),
    setAccent: (accent) => setState((s) => ({ ...s, accent })),
  }
}
