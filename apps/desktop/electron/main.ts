import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from 'electron'
import type { IpcMainInvokeEvent, OpenDialogOptions } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/bridge'
import type { BridgeHttpResponse, BridgePickedFile } from '../shared/bridge'

const HTTP_TIMEOUT_MS = 30_000
const MAX_TEXT_LENGTH = 8 * 1024 * 1024
const DEV_URL = process.env['VITE_DEV_SERVER_URL']
const TRUSTED_PREFIX = DEV_URL ?? pathToFileURL(path.join(__dirname, '../dist')).href

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertTrusted(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? ''
  if (!url.startsWith(TRUSTED_PREFIX)) {
    throw new Error('Untrusted sender')
  }
}

function parseHttpUrl(value: unknown): URL {
  if (typeof value !== 'string') {
    throw new Error('Invalid URL')
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Invalid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Unsupported protocol')
  }
  return url
}

interface SafeInit {
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body: string | undefined
}

function sanitizeInit(init: unknown): SafeInit {
  if (!isRecord(init)) {
    return { method: 'GET', headers: {}, body: undefined }
  }
  const headers: Record<string, string> = {}
  const rawHeaders = init['headers']
  if (isRecord(rawHeaders)) {
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (typeof value === 'string') {
        headers[key] = value
      }
    }
  }
  const rawBody = init['body']
  return {
    method: init['method'] === 'POST' ? 'POST' : 'GET',
    headers,
    body: typeof rawBody === 'string' ? rawBody : undefined,
  }
}

async function request(url: URL, init: SafeInit): Promise<BridgeHttpResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS)
  try {
    const response = await net.fetch(url.toString(), {
      method: init.method,
      headers: init.headers,
      signal: controller.signal,
      ...(init.method === 'POST' && init.body !== undefined ? { body: init.body } : {}),
    })
    const text = await response.text()
    if (text.length > MAX_TEXT_LENGTH) {
      throw new Error('Response is too large')
    }
    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      headers[key] = value
    })
    return { status: response.status, ok: response.ok, headers, text }
  } finally {
    clearTimeout(timer)
  }
}

let storageCache: Map<string, string> | null = null
let writeChain: Promise<void> = Promise.resolve()

function storageFile(): string {
  return path.join(app.getPath('userData'), 'storage.json')
}

async function loadStorage(): Promise<Map<string, string>> {
  if (storageCache) {
    return storageCache
  }
  const map = new Map<string, string>()
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(storageFile(), 'utf8'))
    if (isRecord(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string') {
          map.set(key, value)
        }
      }
    }
  } catch {
    map.clear()
  }
  storageCache = map
  return map
}

function persistStorage(map: Map<string, string>): Promise<void> {
  const snapshot = JSON.stringify(Object.fromEntries(map))
  const file = storageFile()
  const temp = file + '.tmp'
  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(temp, snapshot, 'utf8')
      await fs.rename(temp, file)
    })
  return writeChain
}

function requireKey(value: unknown): string {
  if (typeof value !== 'string' || value === '') {
    throw new Error('Invalid storage key')
  }
  return value
}

function registerIpc(): void {
  ipcMain.handle(IPC.http, async (event, url: unknown, init: unknown) => {
    assertTrusted(event)
    return request(parseHttpUrl(url), sanitizeInit(init))
  })

  ipcMain.handle(IPC.fetchText, async (event, url: unknown) => {
    assertTrusted(event)
    const response = await request(parseHttpUrl(url), sanitizeInit(undefined))
    if (!response.ok) {
      throw new Error('Request failed with status ' + response.status)
    }
    return response.text
  })

  ipcMain.handle(IPC.pickTextFile, async (event, accept: unknown): Promise<BridgePickedFile | null> => {
    assertTrusted(event)
    const extensions = Array.isArray(accept)
      ? accept
          .filter((entry): entry is string => typeof entry === 'string')
          .map((entry) => entry.replace(/^\./, ''))
          .filter((entry) => entry !== '')
      : []
    const options: OpenDialogOptions = {
      properties: ['openFile'],
      filters:
        extensions.length > 0
          ? [
              { name: 'Расширения', extensions },
              { name: 'Все файлы', extensions: ['*'] },
            ]
          : [],
    }
    const owner = BrowserWindow.fromWebContents(event.sender)
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) {
      return null
    }
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_TEXT_LENGTH) {
      throw new Error('File is too large')
    }
    return { name: path.basename(filePath), text: await fs.readFile(filePath, 'utf8') }
  })

  ipcMain.handle(IPC.storageGet, async (event, key: unknown) => {
    assertTrusted(event)
    const map = await loadStorage()
    return map.get(requireKey(key)) ?? null
  })

  ipcMain.handle(IPC.storageSet, async (event, key: unknown, value: unknown) => {
    assertTrusted(event)
    if (typeof value !== 'string') {
      throw new Error('Invalid storage value')
    }
    const map = await loadStorage()
    map.set(requireKey(key), value)
    await persistStorage(map)
  })

  ipcMain.handle(IPC.storageRemove, async (event, key: unknown) => {
    assertTrusted(event)
    const map = await loadStorage()
    if (map.delete(requireKey(key))) {
      await persistStorage(map)
    }
  })
}

function relaxCors(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!/^https?:/i.test(details.url)) {
      callback({})
      return
    }
    const headers: Record<string, string | string[]> = { ...details.responseHeaders }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase().startsWith('access-control-allow-')) {
        delete headers[key]
      }
    }
    headers['Access-Control-Allow-Origin'] = ['*']
    headers['Access-Control-Allow-Headers'] = ['*']
    headers['Access-Control-Allow-Methods'] = ['GET, HEAD, OPTIONS']
    callback({ responseHeaders: headers })
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0E0E0F',
    title: 'Media Hub',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })

  win.once('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(TRUSTED_PREFIX)) {
      event.preventDefault()
    }
  })

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen())
      event.preventDefault()
    }
  })

  if (DEV_URL) {
    void win.loadURL(DEV_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) {
        win.restore()
      }
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    registerIpc()
    relaxCors()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}
