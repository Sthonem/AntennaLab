import { lazy } from 'react'
import { Activity, RadioTower } from 'lucide-react'
import { useTranslator } from './shared/language'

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
}

export function resolveWorkspace(route) {
  const [path] = route.split('?', 1)
  const normalized = path.endsWith('/') ? path.slice(0, -1) : path
  return Object.values(WORKSPACES).find((entry) => entry.path === normalized)
}

export function WorkspaceLinks({ current, className }) {
  const t = useTranslator()
  return Object.entries(WORKSPACES)
    .filter(([id]) => id !== current)
    .map(([id, { path, label, Icon }]) => (
      <a key={id} className={className} href={`#${path}`}>
        <Icon size={15} aria-hidden="true" /> {t(label)}
      </a>
    ))
}
