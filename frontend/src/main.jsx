import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import Landing from './Landing.jsx'
import './design-tokens.css'
import './index.css'

function getRoute() {
  return window.location.hash.replace(/^#/, '') || '/'
}

function Root() {
  const [route, setRoute] = useState(getRoute)

  useEffect(() => {
    const onHash = () => setRoute(getRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = (path) => { window.location.hash = path }

  if (route.startsWith('/app')) return <App onHome={() => go('/')} />
  return <Landing onLaunch={() => go('/app')} />
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)
