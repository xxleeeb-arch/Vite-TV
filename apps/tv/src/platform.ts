import { CapacitorHttp } from '@capacitor/core'
import type { HttpOptions } from '@capacitor/core'
import type { HostHttpInit, HostHttpResponse, PlatformAdapter } from '@media-hub/core'

function lowercaseHeaders(source: Record<string, unknown> | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  if (!source) {
    return headers
  }
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      headers[key.toLowerCase()] = value
    }
  }
  return headers
}

function toText(data: unknown): string {
  if (typeof data === 'string') {
    return data
  }
  if (data === null || data === undefined) {
    return ''
  }
  return JSON.stringify(data)
}

async function http(url: string, init?: HostHttpInit): Promise<HostHttpResponse> {
  const options: HttpOptions = {
    url,
    method: init?.method ?? 'GET',
    responseType: 'text',
    connectTimeout: 15000,
    readTimeout: 30000,
  }
  if (init?.headers) {
    options.headers = init.headers
  }
  if (init?.body !== undefined) {
    options.data = init.body
  }
  const response = await CapacitorHttp.request(options)
  return {
    status: response.status,
    ok: response.status >= 200 && response.status < 300,
    headers: lowercaseHeaders(response.headers),
    text: toText(response.data),
  }
}

function pickTextFile(accept: string[]): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept.join(',')
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      file.text().then((text) => resolve({ name: file.name, text }), reject)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export function createTvAdapter(): PlatformAdapter {
  return {
    pickTextFile,
    fetchText: async (url) => {
      const response = await http(url)
      if (!response.ok) {
        throw new Error('Request failed with status ' + response.status)
      }
      return response.text
    },
    http,
    storage: {
      getItem: async (key) => localStorage.getItem(key),
      setItem: async (key, value) => {
        localStorage.setItem(key, value)
      },
      removeItem: async (key) => {
        localStorage.removeItem(key)
      },
    },
  }
}
