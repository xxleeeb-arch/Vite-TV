export const EXTENSION_API_VERSION = 1

export type VideoQuality = '480p' | '720p' | '1080p'

export type StreamType = 'hls' | 'mp4'

export const QUALITY_ORDER: VideoQuality[] = ['480p', '720p', '1080p']

export const QUALITY_HEIGHT: Record<VideoQuality, number> = {
  '480p': 480,
  '720p': 720,
  '1080p': 1080
}

export interface ExtensionManifest {
  id: string
  name: string
  version: string
  apiVersion: number
  description?: string
  author?: string
  hosts: string[]
}

export interface MediaItem {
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

export interface StreamSource {
  url: string
  quality: VideoQuality
  type: StreamType
  label?: string
}

export interface ExtensionModule {
  manifest: ExtensionManifest
  search(query: string): Promise<MediaItem[]>
  getStreams(id: string): Promise<StreamSource[]>
}

export interface ExtensionHandle extends ExtensionModule {
  dispose(): void
}

export interface InstalledExtension {
  manifest: ExtensionManifest
  source: string
  installedAt: number
  enabled: boolean
}

export interface HostHttpInit {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}

export interface HostHttpResponse {
  status: number
  ok: boolean
  headers: Record<string, string>
  text: string
}

export interface PickedFile {
  name: string
  text: string
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface PlatformAdapter {
  pickTextFile(accept: string[]): Promise<PickedFile | null>
  fetchText(url: string): Promise<string>
  http(url: string, init?: HostHttpInit): Promise<HostHttpResponse>
  storage: KeyValueStorage
}

export type ExtensionErrorCode =
  | 'invalid-source'
  | 'invalid-manifest'
  | 'unsupported-api'
  | 'invalid-response'
  | 'host-denied'
  | 'timeout'
  | 'runtime'
  | 'duplicate'
  | 'not-found'

export class ExtensionError extends Error {
  readonly code: ExtensionErrorCode

  constructor(code: ExtensionErrorCode, message: string) {
    super(message)
    this.name = 'ExtensionError'
    this.code = code
  }
}
