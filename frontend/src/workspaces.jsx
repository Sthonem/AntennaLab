import { createContext, lazy, useContext } from 'react'
import { Activity, RadioTower, Waves } from 'lucide-react'
import { useTranslator } from './shared/language'

export const DesktopContext = createContext(false)

export const WORKSPACES = {
  calculator: {
    path: '/app',
    label: 'Calculator',
    Icon: RadioTower,
    Screen: lazy(() => import('./App')),
  },
  measurements: {
    path: '/measurements',
    label: 'Measurements',
    Icon: Activity,
    Screen: lazy(() => import('./features/measurements/Measurements')),
  },
  simulations: {
    path: '/simulations',
    label: 'Simulations',
    Icon: Waves,
    Screen: lazy(() => import('./features/simulations/Simulations')),
    desktopOnly: true,
  },
}

export function resolveWorkspace(route) {
  const [path] = route.split('?', 1)
  const normalized = path.endsWith('/') ? path.slice(0, -1) : path
  return Object.values(WORKSPACES).find((entry) => entry.path === normalized)
}

export function WorkspaceLinks({ current, className }) {
  const t = useTranslator()
  const desktop = useContext(DesktopContext)
  return Object.entries(WORKSPACES)
    .filter(([id, workspace]) => id !== current && (!workspace.desktopOnly || desktop))
    .map(([id, { path, label, Icon }]) => (
      <a key={id} className={className} href={`#${path}`}>
        <Icon size={15} aria-hidden="true" /> {t(label)}
      </a>
    ))
}
