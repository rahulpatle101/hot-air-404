import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { bootAnalytics, trackExit } from './analytics/session'

function hasWebGL() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

const root = document.getElementById('root')!
const webgl = hasWebGL()
bootAnalytics(webgl)
if (webgl) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
} else {
  root.innerHTML =
    '<main class="fallback"><p class="mono">ERROR 404</p><h1>This page doesn’t exist.</h1><a href="/">Take me home →</a></main>'
  root.querySelector('a')!.addEventListener('click', () => trackExit('fallback_home'))
}

// dev-only hooks for automated playtesting
if (import.meta.env.DEV) {
  import('./store').then((m) => Object.assign(window, { __hot: m }))
}
