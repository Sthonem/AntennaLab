import React, { Suspense, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import Landing from './Landing.jsx'
import { LanguageProvider, useTranslator } from './shared/language'
import { DesktopContext, resolveWorkspace, WORKSPACES } from './workspaces'
import { API } from './shared/api'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/ibm-plex-sans'
import '@fontsource-variable/jetbrains-mono'
import './design-tokens.css'
import './index.css'

function getRoute() {
  return window.location.hash.replace(/^#/, '') || '/'
}

function Root() {
  const t = useTranslator()
  const [route, setRoute] = useState(getRoute)
  const [desktop, setDesktop] = useState(null)

  useEffect(() => {
    const onHash = () => setRoute(getRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (window.location.hostname !== '127.0.0.1') {
      setDesktop(false)
      return
    }
    const request = new AbortController()
    fetch(`${API}/api/simulations/status`, { signal: request.signal, cache: 'no-store' })
      .then(response => setDesktop(response.ok))
      .catch(() => { if (!request.signal.aborted) setDesktop(false) })
    return () => request.abort()
  }, [])

  const go = (path) => { window.location.hash = path }

  const workspace = resolveWorkspace(route)
  const { Screen, label } = workspace ?? {}
  const loading = label && <div className="workspace-loading" role="status">{t('Opening {workspace}…', { workspace: t(label) })}</div>
  if (workspace?.desktopOnly && desktop === null) return loading

  return (
    <DesktopContext.Provider value={desktop === true}>
      {Screen && (!workspace.desktopOnly || desktop) ? (
        <Suspense fallback={loading}><Screen onHome={() => go('/')} /></Suspense>
      ) : <Landing onLaunch={() => go(WORKSPACES.calculator.path)} />}
    </DesktopContext.Provider>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LanguageProvider>
      <Root />
    </LanguageProvider>
  </React.StrictMode>,
)
