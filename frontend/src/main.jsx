import React, { Suspense, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import Landing from './Landing.jsx'
import { LanguageProvider, useTranslator } from './shared/language'
import { resolveWorkspace, WORKSPACES } from './workspaces'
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

  useEffect(() => {
    const onHash = () => setRoute(getRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = (path) => { window.location.hash = path }

  const workspace = resolveWorkspace(route)
  if (!workspace) return <Landing onLaunch={() => go(WORKSPACES.calculator.path)} />

  const { Screen, label } = workspace
  return (
    <Suspense fallback={<div className="workspace-loading" role="status">{t('Opening {workspace}…', { workspace: t(label) })}</div>}>
      <Screen onHome={() => go('/')} />
    </Suspense>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LanguageProvider>
      <Root />
    </LanguageProvider>
  </React.StrictMode>,
)
