import type { PlatformAdapter } from '@media-hub/core'

function cleanError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  return new Error(message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ''))
}

async function call<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    throw cleanError(error)
  }
}

export function createDesktopAdapter(): PlatformAdapter {
  const api = window.mediaHub
  return {
    pickTextFile: (accept) => call(() => api.pickTextFile(accept)),
    fetchText: (url) => call(() => api.fetchText(url)),
    http: (url, init) => call(() => api.http(url, init)),
    storage: {
      getItem: (key) => call(() => api.storage.getItem(key)),
      setItem: (key, value) => call(() => api.storage.setItem(key, value)),
      removeItem: (key) => call(() => api.storage.removeItem(key)),
    },
  }
}
