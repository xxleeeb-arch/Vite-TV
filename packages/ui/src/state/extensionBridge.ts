import type { Quality } from '../components/Player'
import type { ExtensionInfo, ExtensionManagerLike, MediaItem, ResolvedStreams, Sources } from './useAppStore'

interface ManifestSource {
  id: string
  name: string
  version: string
  description?: string
}

interface InstalledSource {
  manifest: ManifestSource
  enabled: boolean
}

interface RawMediaItem {
  id: string
  title: string
  year?: number
  rating?: number
  description?: string
  poster?: string
  backdrop?: string
  duration?: number
  genres?: string[]
}

interface RawStream {
  url: string
  quality: string
  type: string
}

export interface ExtensionManagerSource {
  list(): InstalledSource[]
  setEnabled(id: string, enabled: boolean): Promise<void>
  remove(id: string): Promise<void>
  installFromFile(): Promise<InstalledSource | null>
  installFromUrl(url: string): Promise<InstalledSource>
  subscribe(listener: () => void): () => void
  searchAll(query: string): Promise<{
    results: { extensionId: string; extensionName: string; item: RawMediaItem }[]
    failures: { extensionName: string; error: unknown }[]
  }>
  getStreams(extensionId: string, mediaId: string): Promise<RawStream[]>
}

const QUALITY_BY_LABEL: Record<string, Quality> = {
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
}

function toInfo(entry: InstalledSource): ExtensionInfo {
  const info: ExtensionInfo = {
    id: entry.manifest.id,
    name: entry.manifest.name,
    version: entry.manifest.version,
    enabled: entry.enabled,
  }
  if (entry.manifest.description) info.description = entry.manifest.description
  return info
}

function toMediaItem(extensionId: string, extensionName: string, raw: RawMediaItem): MediaItem {
  const item: MediaItem = {
    id: `${extensionId}:${raw.id}`,
    mediaId: raw.id,
    extensionId,
    extensionName,
    title: raw.title,
    genres: raw.genres ? [...raw.genres] : [],
  }
  if (raw.year !== undefined) item.year = raw.year
  if (raw.rating !== undefined) item.rating = raw.rating
  if (raw.description) item.description = raw.description
  if (raw.poster) item.poster = raw.poster
  if (raw.backdrop) item.backdrop = raw.backdrop
  if (raw.duration !== undefined) item.durationMin = Math.round(raw.duration)
  return item
}

function toResolved(streams: RawStream[]): ResolvedStreams {
  const sources: Sources = {}
  const types: Partial<Record<Quality, string>> = {}

  for (const stream of streams) {
    const quality = QUALITY_BY_LABEL[stream.quality]
    if (!quality || !stream.url) continue
    if (!sources[quality] || (stream.type === 'hls' && types[quality] !== 'hls')) {
      sources[quality] = stream.url
      types[quality] = stream.type
    }
  }

  const urls = Object.values(sources).filter((url): url is string => typeof url === 'string')
  const first = urls[0]
  if (first === undefined) return {}
  if (new Set(urls).size === 1) return { src: first }
  return { sources }
}

export function createExtensionBridge(manager: ExtensionManagerSource): ExtensionManagerLike {
  return {
    list: () => manager.list().map(toInfo),
    setEnabled: (id, enabled) => manager.setEnabled(id, enabled),
    remove: (id) => manager.remove(id),
    installFromFile: async () => {
      const entry = await manager.installFromFile()
      return entry ? toInfo(entry) : null
    },
    installFromUrl: async (url) => toInfo(await manager.installFromUrl(url)),
    subscribe: (listener) => manager.subscribe(listener),
    searchAll: async (query) => {
      const { results, failures } = await manager.searchAll(query)
      return {
        results: results.map((entry) => toMediaItem(entry.extensionId, entry.extensionName, entry.item)),
        failures,
      }
    },
    getStreams: async (extensionId, mediaId) => toResolved(await manager.getStreams(extensionId, mediaId)),
  }
}
