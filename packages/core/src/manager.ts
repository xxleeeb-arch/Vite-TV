import { isHandleDisposed, loadExtension, toExtensionError, validateManifest } from './loader'
import {
  ExtensionError,
  type ExtensionHandle,
  type InstalledExtension,
  type MediaItem,
  type PlatformAdapter,
  type StreamSource
} from './types'

const STORAGE_KEY = 'media-hub.extensions.v1'
const STORAGE_VERSION = 1

export interface ManagerOptions {
  onLog?: (extensionId: string, args: unknown[]) => void
}

export interface ExtensionSearchResult {
  extensionId: string
  extensionName: string
  item: MediaItem
}

export interface ExtensionSearchFailure {
  extensionId: string
  extensionName: string
  error: ExtensionError
}

export interface AggregatedSearch {
  results: ExtensionSearchResult[]
  failures: ExtensionSearchFailure[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseStored(raw: string | null): InstalledExtension[] {
  if (raw === null) {
    return []
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!isRecord(parsed)) {
    return []
  }
  const entries = parsed['extensions']
  if (!Array.isArray(entries)) {
    return []
  }
  const result: InstalledExtension[] = []
  const seen = new Set<string>()
  for (const entry of entries as unknown[]) {
    if (!isRecord(entry) || typeof entry['source'] !== 'string') {
      continue
    }
    try {
      const manifest = validateManifest(entry['manifest'])
      if (seen.has(manifest.id)) {
        continue
      }
      seen.add(manifest.id)
      const installedAt = entry['installedAt']
      result.push({
        manifest,
        source: entry['source'],
        installedAt: typeof installedAt === 'number' ? installedAt : Date.now(),
        enabled: entry['enabled'] !== false
      })
    } catch {
      continue
    }
  }
  return result
}

export class ExtensionManager {
  private readonly adapter: PlatformAdapter
  private readonly options: ManagerOptions
  private installed: InstalledExtension[] = []
  private readonly handles = new Map<string, Promise<ExtensionHandle>>()
  private readonly listeners = new Set<() => void>()

  constructor(adapter: PlatformAdapter, options: ManagerOptions = {}) {
    this.adapter = adapter
    this.options = options
  }

  async init(): Promise<void> {
    const raw = await this.adapter.storage.getItem(STORAGE_KEY)
    this.installed = parseStored(raw)
    this.emit()
  }

  list(): InstalledExtension[] {
    return [...this.installed]
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async installFromFile(): Promise<InstalledExtension | null> {
    const file = await this.adapter.pickTextFile(['.js'])
    if (!file) {
      return null
    }
    return this.installFromSource(file.text)
  }

  async installFromUrl(url: string): Promise<InstalledExtension> {
    let parsed: URL
    try {
      parsed = new URL(String(url).trim())
    } catch {
      throw new ExtensionError('invalid-source', 'Invalid URL')
    }
    if (parsed.protocol !== 'https:') {
      throw new ExtensionError('invalid-source', 'Only https URLs are supported')
    }
    const source = await this.adapter.fetchText(parsed.toString())
    return this.installFromSource(source)
  }

  async installFromSource(source: string): Promise<InstalledExtension> {
    const handle = await loadExtension(source, this.adapter.http, this.loaderOptions())
    const manifest = handle.manifest

    if (this.installed.some((entry) => entry.manifest.id === manifest.id)) {
      handle.dispose()
      throw new ExtensionError('duplicate', 'Extension is already installed: ' + manifest.id)
    }

    const entry: InstalledExtension = {
      manifest,
      source,
      installedAt: Date.now(),
      enabled: true
    }
    const previous = this.installed
    this.installed = [...previous, entry]
    this.handles.set(manifest.id, Promise.resolve(handle))

    try {
      await this.persist()
    } catch (error) {
      this.installed = previous
      this.handles.delete(manifest.id)
      handle.dispose()
      throw toExtensionError(error)
    }

    this.emit()
    return entry
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const entry = this.find(id)
    if (!entry) {
      throw new ExtensionError('not-found', 'Extension is not installed: ' + id)
    }
    if (entry.enabled === enabled) {
      return
    }
    this.installed = this.installed.map((candidate) =>
      candidate.manifest.id === id ? { ...candidate, enabled } : candidate
    )
    if (!enabled) {
      this.release(id)
    }
    await this.persist()
    this.emit()
  }

  async remove(id: string): Promise<void> {
    if (!this.find(id)) {
      throw new ExtensionError('not-found', 'Extension is not installed: ' + id)
    }
    this.release(id)
    this.installed = this.installed.filter((candidate) => candidate.manifest.id !== id)
    await this.persist()
    this.emit()
  }

  search(extensionId: string, query: string): Promise<MediaItem[]> {
    return this.run(extensionId, (handle) => handle.search(query))
  }

  getStreams(extensionId: string, mediaId: string): Promise<StreamSource[]> {
    return this.run(extensionId, (handle) => handle.getStreams(mediaId))
  }

  async searchAll(query: string): Promise<AggregatedSearch> {
    const active = this.installed.filter((entry) => entry.enabled)
    const settled = await Promise.allSettled(
      active.map((entry) => this.run(entry.manifest.id, (handle) => handle.search(query)))
    )
    const results: ExtensionSearchResult[] = []
    const failures: ExtensionSearchFailure[] = []
    settled.forEach((outcome, index) => {
      const entry = active[index]
      if (!entry) {
        return
      }
      if (outcome.status === 'fulfilled') {
        for (const item of outcome.value) {
          results.push({
            extensionId: entry.manifest.id,
            extensionName: entry.manifest.name,
            item
          })
        }
        return
      }
      failures.push({
        extensionId: entry.manifest.id,
        extensionName: entry.manifest.name,
        error: toExtensionError(outcome.reason)
      })
    })
    return { results, failures }
  }

  dispose(): void {
    for (const id of [...this.handles.keys()]) {
      this.release(id)
    }
    this.listeners.clear()
  }

  private loaderOptions(): { onLog?: (extensionId: string, args: unknown[]) => void } {
    return this.options.onLog ? { onLog: this.options.onLog } : {}
  }

  private find(id: string): InstalledExtension | undefined {
    return this.installed.find((entry) => entry.manifest.id === id)
  }

  private acquire(id: string): Promise<ExtensionHandle> {
    const entry = this.find(id)
    if (!entry) {
      return Promise.reject(new ExtensionError('not-found', 'Extension is not installed: ' + id))
    }
    if (!entry.enabled) {
      return Promise.reject(new ExtensionError('not-found', 'Extension is disabled: ' + id))
    }
    let pending = this.handles.get(id)
    if (!pending) {
      const created: Promise<ExtensionHandle> = loadExtension(
        entry.source,
        this.adapter.http,
        this.loaderOptions()
      ).then((handle) => {
        if (handle.manifest.id !== id) {
          handle.dispose()
          throw new ExtensionError('invalid-manifest', 'Stored extension id does not match its manifest')
        }
        return handle
      })
      pending = created
      this.handles.set(id, created)
      created.catch(() => {
        if (this.handles.get(id) === created) {
          this.handles.delete(id)
        }
      })
    }
    return pending
  }

  private release(id: string): void {
    const pending = this.handles.get(id)
    this.handles.delete(id)
    if (pending) {
      pending.then(
        (handle) => {
          handle.dispose()
        },
        () => undefined
      )
    }
  }

  private async run<T>(id: string, task: (handle: ExtensionHandle) => Promise<T>): Promise<T> {
    const handle = await this.acquire(id)
    try {
      return await task(handle)
    } catch (error) {
      if (isHandleDisposed(handle) && this.handles.get(id) !== undefined) {
        this.release(id)
      }
      throw toExtensionError(error)
    }
  }

  private async persist(): Promise<void> {
    const payload = JSON.stringify({ version: STORAGE_VERSION, extensions: this.installed })
    await this.adapter.storage.setItem(STORAGE_KEY, payload)
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      listener()
    }
  }
}
