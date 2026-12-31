import React, { useEffect, useState } from 'react'
import { Download } from 'lucide-react'

let promptEvent
let installed = false
const changed = () => window.dispatchEvent(new Event('you-install-state'))
if (typeof window !== 'undefined' && import.meta.env.PROD) {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    promptEvent = event
    changed()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    promptEvent = null
    changed()
  })
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .catch(() => console.warn('Offline interface unavailable.'))
  }
}

function state() {
  if (installed || navigator.standalone || window.matchMedia('(display-mode: standalone)').matches)
    return 'installed'
  return promptEvent ? 'ready' : 'manual'
}

export default function Install() {
  const [status, setStatus] = useState(state)
  useEffect(() => {
    const update = () => setStatus(state())
    window.addEventListener('you-install-state', update)
    update()
    return () => window.removeEventListener('you-install-state', update)
  }, [])
  async function install() {
    const event = promptEvent
    if (!event) return
    promptEvent = null
    try {
      await event.prompt()
      if ((await event.userChoice).outcome === 'accepted') installed = true
    } catch {
      /* Browsers can withdraw an install invitation. */
    }
    changed()
  }
  if (status === 'installed') return null
  return (
    <section className="card panel install">
      <div className="row">
        <img src="/icon-192.png" width="48" height="48" alt="" />
        <div className="grow">
          <h2>Install YOU</h2>
          <small>Open your tracker from your home screen or desktop.</small>
        </div>
      </div>
      {status === 'ready' && (
        <button type="button" className="primary" onClick={install}>
          <Download size={17} />
          Install YOU
        </button>
      )}
      <details>
        <summary>How to install on this device</summary>
        <p>
          <strong>iPhone or iPad</strong> · In Safari, tap Share, then Add to Home Screen. Enable Open as
          Web App if shown.
        </p>
        <p>
          <strong>Android</strong> · In Chrome, open the menu and select Add to Home screen, then
          Install.
        </p>
        <p>
          <strong>Desktop</strong> · Use the install icon in Chrome or Edge, or choose Add to Dock in
          Safari on Mac.
        </p>
      </details>
      <small>A connection to your tracker server is required to load and save entries.</small>
    </section>
  )
}
