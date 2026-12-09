import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { installSoundUnlock } from './lib/sound'
import './index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

// Sound effects start after the first click, tap or key press.
installSoundUnlock()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
