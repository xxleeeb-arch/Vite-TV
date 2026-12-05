import {
  EXTENSION_API_VERSION,
  ExtensionError,
  QUALITY_ORDER,
  type ExtensionErrorCode,
  type ExtensionHandle,
  type ExtensionManifest,
  type HostHttpInit,
  type HostHttpResponse,
  type MediaItem,
  type PlatformAdapter,
  type StreamSource,
  type StreamType,
  type VideoQuality
} from './types'

type HttpFn = PlatformAdapter['http']

export interface LoaderOptions {
  onLog?: (extensionId: string, args: unknown[]) => void
}

const LOAD_TIMEOUT_MS = 5_000
const CALL_TIMEOUT_MS = 20_000
const HTTP_TIMEOUT_MS = 15_000
const MAX_HTTP_BYTES = 5 * 1024 * 1024
const MAX_SOURCE_LENGTH = 2 * 1024 * 1024
const MAX_QUERY_LENGTH = 500
const MAX_ITEMS = 200
const MAX_STREAMS = 50
const MAX_CONCURRENT_HTTP = 8
const MAX_HOSTS = 20

const ID_PATTERN = /^[a-z0-9_-]{3,40}$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/

const ERROR_CODES = new Set<ExtensionErrorCode>([
  'invalid-source',
  'invalid-manifest',
  'unsupported-api',
  'invalid-response',
  'host-denied',
  'timeout',
  'runtime',
  'duplicate',
  'not-found'
])

const STREAM_TYPES = new Set<StreamType>(['hls', 'mp4'])

const WORKER_HEAD = `(function () {
  var post = self.postMessage.bind(self);
  var listen = self.addEventListener.bind(self);
  var registered = null;
  var registeredManifest = null;
  var seq = 0;
  var pending = new Map();

  function errorMessage(e) {
    return e && typeof e.message === 'string' ? e.message : String(e);
  }

  function errorCode(e) {
    return e && typeof e.code === 'string' ? e.code : undefined;
  }

  function safe(value) {
    if (value instanceof Error) return value.message;
    var t = typeof value;
    if (value === null || value === undefined || t === 'string' || t === 'number' || t === 'boolean') return value;
    try {
      return JSON.stringify(value);
    } catch (e) {
      return String(value);
    }
  }

  var blocked = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'postMessage'];
  for (var i = 0; i < blocked.length; i++) {
    try {
      Object.defineProperty(self, blocked[i], { value: undefined, writable: false, configurable: false });
    } catch (e) {}
  }

  var host = Object.freeze({
    http: function (url, init) {
      return new Promise(function (resolve, reject) {
        var id = ++seq;
        pending.set(id, { resolve: resolve, reject: reject });
        try {
          post({ type: 'http', id: id, url: String(url), init: init === undefined ? null : init });
        } catch (e) {
          pending.delete(id);
          reject(new Error('Request options are not serializable'));
        }
      });
    },
    log: function () {
      var args = [];
      for (var k = 0; k < arguments.length; k++) args.push(safe(arguments[k]));
      post({ type: 'log', args: args });
    }
  });

  function registerExtension(mod) {
    if (registered !== null) throw new Error('registerExtension was called more than once');
    if (!mod || typeof mod !== 'object' || typeof mod.search !== 'function' || typeof mod.getStreams !== 'function') {
      throw new Error('Extension must provide search() and getStreams()');
    }
    var manifest;
    try {
      manifest = JSON.parse(JSON.stringify(mod.manifest));
    } catch (e) {
      throw new Error('Extension manifest is not serializable');
    }
    registered = mod;
    registeredManifest = manifest;
  }

  listen('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'call') {
      var id = data.id;
      var method = data.method;
      if (method !== 'search' && method !== 'getStreams') return;
      if (registered === null) {
        post({ type: 'call-error', id: id, message: 'Extension is not registered' });
        return;
      }
      Promise.resolve()
        .then(function () { return registered[method](data.arg); })
        .then(
          function (value) {
            try {
              post({ type: 'result', id: id, value: value });
            } catch (e) {
              post({ type: 'call-error', id: id, message: 'Result is not serializable' });
            }
          },
          function (error) {
            post({ type: 'call-error', id: id, message: errorMessage(error), code: errorCode(error) });
          }
        );
      return;
    }

    if (data.type === 'http-result') {
      var entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok) {
        entry.resolve(data.response);
      } else {
        var err = new Error(String(data.message));
        err.code = data.code;
        entry.reject(err);
      }
    }
  });

  try {
    (function (registerExtension, host) {
`

const WORKER_TAIL = `
    })(registerExtension, host);
  } catch (error) {
    post({ type: 'load-error', message: errorMessage(error) });
    return;
  }

  if (registered === null) {
    post({ type: 'load-error', message: 'Extension did not call registerExtension' });
    return;
  }
  post({ type: 'registered', manifest: registeredManifest });
})();
`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const disposedHandles = new WeakSet<object>()

export function isHandleDisposed(handle: ExtensionHandle): boolean {
  return disposedHandles.has(handle)
}

export function toExtensionError(error: unknown): ExtensionError {
  if (error instanceof ExtensionError) {
    return error
  }
  if (error instanceof Error) {
    return new ExtensionError('runtime', error.message || 'Extension error')
  }
  if (typeof error === 'string' && error !== '') {
    return new ExtensionError('runtime', error)
  }
  return new ExtensionError('runtime', 'Unknown extension error')
}

function invalidManifest(message: string): ExtensionError {
  return new ExtensionError('invalid-manifest', message)
}

function invalidResponse(message: string): ExtensionError {
  return new ExtensionError('invalid-response', message)
}

function errorCodeFrom(value: unknown): ExtensionErrorCode {
  return typeof value === 'string' && ERROR_CODES.has(value as ExtensionErrorCode)
    ? (value as ExtensionErrorCode)
    : 'runtime'
}

export function validateManifest(value: unknown): ExtensionManifest {
  if (!isRecord(value)) {
    throw invalidManifest('Manifest must be an object')
  }

  const apiVersion = value['apiVersion']
  if (typeof apiVersion !== 'number' || !Number.isInteger(apiVersion)) {
    throw invalidManifest('Manifest apiVersion must be an integer')
  }
  if (apiVersion !== EXTENSION_API_VERSION) {
    throw new ExtensionError(
      'unsupported-api',
      'Unsupported extension API version ' + apiVersion + ', expected ' + EXTENSION_API_VERSION
    )
  }

  const id = value['id']
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw invalidManifest('Manifest id must match a-z, 0-9, "-", "_" and be 3-40 characters long')
  }

  const name = value['name']
  if (typeof name !== 'string' || name.trim() === '' || name.length > 100) {
    throw invalidManifest('Manifest name must be a non-empty string up to 100 characters')
  }

  const version = value['version']
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
    throw invalidManifest('Manifest version must be a semver string')
  }

  const rawHosts = value['hosts']
  if (!Array.isArray(rawHosts) || rawHosts.length > MAX_HOSTS) {
    throw invalidManifest('Manifest hosts must be an array of up to ' + MAX_HOSTS + ' domains')
  }
  const hosts: string[] = []
  for (const entry of rawHosts as unknown[]) {
    if (typeof entry !== 'string') {
      throw invalidManifest('Manifest hosts must contain strings only')
    }
    const host = entry.trim().toLowerCase()
    if (host.length > 253 || !HOST_PATTERN.test(host)) {
      throw invalidManifest('Invalid host in manifest: ' + entry)
    }
    if (!hosts.includes(host)) {
      hosts.push(host)
    }
  }

  const manifest: ExtensionManifest = { id, name: name.trim(), version, apiVersion, hosts }

  const description = value['description']
  if (description !== undefined) {
    if (typeof description !== 'string' || description.length > 1000) {
      throw invalidManifest('Manifest description must be a string up to 1000 characters')
    }
    manifest.description = description
  }

  const author = value['author']
  if (author !== undefined) {
    if (typeof author !== 'string' || author.length > 200) {
      throw invalidManifest('Manifest author must be a string up to 200 characters')
    }
    manifest.author = author
  }

  return manifest
}

function isHostAllowed(hosts: string[], hostname: string): boolean {
  const current = hostname.toLowerCase()
  return hosts.some((host) => current === host || current.endsWith('.' + host))
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ExtensionError('timeout', message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function sanitizeHttpInit(raw: unknown): HostHttpInit {
  const init: HostHttpInit = {}
  if (!isRecord(raw)) {
    return init
  }
  if (raw['method'] === 'POST') {
    init.method = 'POST'
  }
  const rawHeaders = raw['headers']
  if (isRecord(rawHeaders)) {
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawHeaders).slice(0, 50)) {
      if (typeof value === 'string') {
        headers[key] = value
      }
    }
    init.headers = headers
  }
  const body = raw['body']
  if (typeof body === 'string' && init.method === 'POST') {
    init.body = body
  }
  return init
}

async function performHttp(
  manifest: ExtensionManifest,
  http: HttpFn,
  rawUrl: unknown,
  rawInit: unknown
): Promise<HostHttpResponse> {
  if (typeof rawUrl !== 'string') {
    throw new ExtensionError('host-denied', 'Invalid URL')
  }
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new ExtensionError('host-denied', 'Invalid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ExtensionError('host-denied', 'Only http and https URLs are allowed')
  }
  if (!isHostAllowed(manifest.hosts, url.hostname)) {
    throw new ExtensionError('host-denied', 'Host is not allowed by the manifest: ' + url.hostname)
  }

  const response = await withTimeout(http(url.toString(), sanitizeHttpInit(rawInit)), HTTP_TIMEOUT_MS, 'Request timed out')

  if (!isRecord(response) || typeof response['status'] !== 'number' || typeof response['text'] !== 'string') {
    throw invalidResponse('Platform returned an invalid HTTP response')
  }
  const text = response['text']
  if (text.length > MAX_HTTP_BYTES) {
    throw invalidResponse('Response is larger than 5 MB')
  }

  const headers: Record<string, string> = {}
  const rawHeaders = response['headers']
  if (isRecord(rawHeaders)) {
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (typeof value === 'string') {
        headers[key.toLowerCase()] = value
      }
    }
  }

  return { status: response['status'], ok: response['ok'] === true, headers, text }
}

function readString(record: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = record[key]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string' || value.length > max) {
    throw invalidResponse('Field "' + key + '" must be a string up to ' + max + ' characters')
  }
  return value
}

function readNumber(record: Record<string, unknown>, key: string, min: number, max: number, integer: boolean): number | undefined {
  const value = record[key]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw invalidResponse('Field "' + key + '" must be a number between ' + min + ' and ' + max)
  }
  return value
}

function readImageUrl(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw invalidResponse('Field "' + key + '" must be a string')
  }
  if (/^data:image\//i.test(value)) {
    if (value.length > 500_000) {
      throw invalidResponse('Field "' + key + '" is too large')
    }
    return value
  }
  if (value.length > 2048 || !/^https?:\/\//i.test(value)) {
    throw invalidResponse('Field "' + key + '" must be an absolute http(s) URL or a data: URI')
  }
  try {
    new URL(value)
  } catch {
    throw invalidResponse('Field "' + key + '" is not a valid URL')
  }
  return value
}

function parseMediaItem(entry: unknown): MediaItem {
  if (!isRecord(entry)) {
    throw invalidResponse('Media item must be an object')
  }
  const id = entry['id']
  if (typeof id !== 'string' || id === '' || id.length > 200) {
    throw invalidResponse('Media item id must be a non-empty string up to 200 characters')
  }
  const title = entry['title']
  if (typeof title !== 'string' || title.trim() === '' || title.length > 500) {
    throw invalidResponse('Media item title must be a non-empty string up to 500 characters')
  }

  const item: MediaItem = { id, title }

  const year = readNumber(entry, 'year', 0, 3000, true)
  if (year !== undefined) item.year = year
  const rating = readNumber(entry, 'rating', 0, 10, false)
  if (rating !== undefined) item.rating = rating
  const duration = readNumber(entry, 'duration', 0, 100_000, false)
  if (duration !== undefined) item.duration = duration
  const description = readString(entry, 'description', 5000)
  if (description !== undefined) item.description = description
  const poster = readImageUrl(entry, 'poster')
  if (poster !== undefined) item.poster = poster
  const backdrop = readImageUrl(entry, 'backdrop')
  if (backdrop !== undefined) item.backdrop = backdrop

  const genres = entry['genres']
  if (genres !== undefined) {
    if (!Array.isArray(genres) || genres.length > 20) {
      throw invalidResponse('Field "genres" must be an array of up to 20 strings')
    }
    const list: string[] = []
    for (const genre of genres as unknown[]) {
      if (typeof genre !== 'string' || genre.length > 100) {
        throw invalidResponse('Field "genres" must contain strings up to 100 characters')
      }
      list.push(genre)
    }
    item.genres = list
  }

  return item
}

function parseMediaItems(raw: unknown): MediaItem[] {
  if (!Array.isArray(raw)) {
    throw invalidResponse('search() must return an array')
  }
  const items: MediaItem[] = []
  const seen = new Set<string>()
  for (const entry of (raw as unknown[]).slice(0, MAX_ITEMS)) {
    const item = parseMediaItem(entry)
    if (!seen.has(item.id)) {
      seen.add(item.id)
      items.push(item)
    }
  }
  return items
}

function parseStreams(raw: unknown): StreamSource[] {
  if (!Array.isArray(raw)) {
    throw invalidResponse('getStreams() must return an array')
  }
  if (raw.length > MAX_STREAMS) {
    throw invalidResponse('getStreams() returned too many sources')
  }
  const streams: StreamSource[] = []
  const seen = new Set<string>()
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) {
      throw invalidResponse('Stream source must be an object')
    }
    const url = entry['url']
    if (typeof url !== 'string' || url.length > 4096 || !/^https?:\/\//i.test(url)) {
      throw invalidResponse('Stream url must be an absolute http(s) URL')
    }
    try {
      new URL(url)
    } catch {
      throw invalidResponse('Stream url is not a valid URL')
    }
    const quality = entry['quality']
    if (typeof quality !== 'string' || !QUALITY_ORDER.includes(quality as VideoQuality)) {
      throw invalidResponse('Stream quality must be one of ' + QUALITY_ORDER.join(', '))
    }
    const type = entry['type']
    if (typeof type !== 'string' || !STREAM_TYPES.has(type as StreamType)) {
      throw invalidResponse('Stream type must be "hls" or "mp4"')
    }
    const key = quality + '|' + type
    if (seen.has(key)) {
      throw invalidResponse('Duplicate stream for quality and type: ' + key)
    }
    seen.add(key)

    const stream: StreamSource = { url, quality: quality as VideoQuality, type: type as StreamType }
    const label = readString(entry, 'label', 100)
    if (label !== undefined) stream.label = label
    streams.push(stream)
  }
  return streams
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
  timer: ReturnType<typeof setTimeout>
}

export async function loadExtension(
  source: string,
  http: HttpFn,
  options: LoaderOptions = {}
): Promise<ExtensionHandle> {
  if (typeof source !== 'string' || source.trim() === '') {
    throw new ExtensionError('invalid-source', 'Extension source is empty')
  }
  if (source.length > MAX_SOURCE_LENGTH) {
    throw new ExtensionError('invalid-source', 'Extension source is larger than 2 MB')
  }
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new ExtensionError('runtime', 'Web Workers are not available in this environment')
  }

  const objectUrl = URL.createObjectURL(
    new Blob([WORKER_HEAD, '\n', source, '\n', WORKER_TAIL], { type: 'text/javascript' })
  )
  let worker: Worker
  try {
    worker = new Worker(objectUrl)
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw new ExtensionError('runtime', 'Failed to start extension worker: ' + toExtensionError(error).message)
  }

  return new Promise<ExtensionHandle>((resolve, reject) => {
    let manifest: ExtensionManifest | null = null
    let handle: ExtensionHandle | null = null
    let settled = false
    let disposed = false
    let urlRevoked = false
    let callSeq = 0
    let activeHttp = 0
    const calls = new Map<number, PendingCall>()

    const revokeUrl = (): void => {
      if (!urlRevoked) {
        urlRevoked = true
        URL.revokeObjectURL(objectUrl)
      }
    }

    const log = (args: unknown[]): void => {
      if (options.onLog) {
        options.onLog(manifest ? manifest.id : 'unknown', args)
      }
    }

    const dispose = (): void => {
      if (disposed) {
        return
      }
      disposed = true
      if (handle) {
        disposedHandles.add(handle)
      }
      worker.terminate()
      revokeUrl()
      for (const call of calls.values()) {
        clearTimeout(call.timer)
        call.reject(new ExtensionError('runtime', 'Extension was disposed'))
      }
      calls.clear()
    }

    const loadTimer = setTimeout(() => fail(new ExtensionError('timeout', 'Extension did not register in time')), LOAD_TIMEOUT_MS)

    function fail(error: ExtensionError): void {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(loadTimer)
      dispose()
      reject(error)
    }

    const call = (method: 'search' | 'getStreams', arg: string): Promise<unknown> => {
      if (disposed) {
        return Promise.reject(new ExtensionError('runtime', 'Extension was disposed'))
      }
      return new Promise<unknown>((resolveCall, rejectCall) => {
        const id = ++callSeq
        const timer = setTimeout(() => {
          calls.delete(id)
          rejectCall(new ExtensionError('timeout', 'Extension call timed out: ' + method))
          dispose()
        }, CALL_TIMEOUT_MS)
        calls.set(id, { resolve: resolveCall, reject: rejectCall, timer })
        worker.postMessage({ type: 'call', id, method, arg })
      })
    }

    const takeCall = (id: unknown): PendingCall | undefined => {
      if (typeof id !== 'number') {
        return undefined
      }
      const entry = calls.get(id)
      if (entry) {
        calls.delete(id)
        clearTimeout(entry.timer)
      }
      return entry
    }

    const serveHttp = async (id: number, url: unknown, init: unknown): Promise<void> => {
      activeHttp += 1
      try {
        const current = manifest
        if (!current) {
          throw new ExtensionError('host-denied', 'Extension is not registered yet')
        }
        if (activeHttp > MAX_CONCURRENT_HTTP) {
          throw new ExtensionError('runtime', 'Too many concurrent requests')
        }
        const response = await performHttp(current, http, url, init)
        if (!disposed) {
          worker.postMessage({ type: 'http-result', id, ok: true, response })
        }
      } catch (error) {
        const failure = toExtensionError(error)
        if (!disposed) {
          worker.postMessage({ type: 'http-result', id, ok: false, code: failure.code, message: failure.message })
        }
      } finally {
        activeHttp -= 1
      }
    }

    worker.addEventListener('message', (event: MessageEvent<unknown>) => {
      const data = event.data
      if (!isRecord(data)) {
        return
      }
      switch (data['type']) {
        case 'registered': {
          if (settled || disposed) {
            return
          }
          try {
            manifest = validateManifest(data['manifest'])
          } catch (error) {
            fail(toExtensionError(error))
            return
          }
          const current = manifest
          handle = {
            manifest: current,
            search: async (query: string) => {
              if (typeof query !== 'string') {
                throw new ExtensionError('runtime', 'Query must be a string')
              }
              return parseMediaItems(await call('search', query.slice(0, MAX_QUERY_LENGTH)))
            },
            getStreams: async (id: string) => {
              if (typeof id !== 'string' || id === '') {
                throw new ExtensionError('runtime', 'Media id must be a non-empty string')
              }
              return parseStreams(await call('getStreams', id))
            },
            dispose
          }
          settled = true
          clearTimeout(loadTimer)
          revokeUrl()
          resolve(handle)
          return
        }
        case 'load-error': {
          fail(new ExtensionError('invalid-source', String(data['message'])))
          return
        }
        case 'result': {
          const entry = takeCall(data['id'])
          if (entry) {
            entry.resolve(data['value'])
          }
          return
        }
        case 'call-error': {
          const entry = takeCall(data['id'])
          if (entry) {
            entry.reject(new ExtensionError(errorCodeFrom(data['code']), String(data['message'])))
          }
          return
        }
        case 'http': {
          const id = data['id']
          if (typeof id === 'number') {
            void serveHttp(id, data['url'], data['init'])
          }
          return
        }
        case 'log': {
          log(Array.isArray(data['args']) ? (data['args'] as unknown[]) : [])
          return
        }
        default:
          return
      }
    })

    worker.addEventListener('error', (event: ErrorEvent) => {
      event.preventDefault()
      if (!settled) {
        fail(new ExtensionError('invalid-source', 'Extension failed to start: ' + (event.message || 'unknown error')))
        return
      }
      log(['Uncaught error: ' + (event.message || 'unknown error')])
    })
  })
}
