import { createRoot } from 'react-dom/client'
import { App as CapacitorApp } from '@capacitor/app'
import { ExtensionManager } from '@media-hub/core'
import { App, createExtensionBridge } from '@media-hub/ui'
import { createTvAdapter } from './platform'
import './index.css'

async function bootstrap(): Promise<void> {
  void CapacitorApp.addListener('backButton', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })

  const manager = new ExtensionManager(createTvAdapter(), {
    onLog: (extensionId, args) => console.log('[' + extensionId + ']', ...args),
  })

  try {
    await manager.init()
  } catch (error) {
    console.error('Extension manager init failed', error)
  }

  const extensionManager = createExtensionBridge(manager)
  const rootElement = document.getElementById('root')
  if (!rootElement) {
    throw new Error('Root element not found')
  }
  createRoot(rootElement).render(<App extensionManager={extensionManager} />)
}

void bootstrap()
