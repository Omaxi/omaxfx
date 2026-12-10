import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { registerSW } from 'virtual:pwa-register'

// Keep the application available offline and launch the trading workspace
// immediately. The marketing site and account gate are no longer part of startup.
registerSW({
  immediate: true,
  onNeedRefresh() {
    console.log('[PWA] New version available. Refresh to update.')
  },
  onOfflineReady() {
    console.log('[PWA] App ready to work offline!')
  },
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
