import { useMemo, useSyncExternalStore } from 'react'
import type { Plan, Quality } from '../components/Player'

export type RootScreen = 'home' | 'search' | 'favorites' | 'extensions' | 'settings'

export type Sources = Partial<Record<Quality, string>>

export interface MediaItem {
  id: string
  title: string
  genres: string[]
  year?: number
  durationMin?: number
  rating?: number
  description?: string
  studio?: string
  poster?: string
  backdrop?: string
  src?: string
  sources?: Sources
  extensionId?: string
  extensionName?: string
  mediaId?: string
}

export type Route =
  | { screen: RootScreen }
  | { screen: 'details'; item: MediaItem }
  | { screen: 'player'; item: MediaItem; src?: string; sources?: Sources }

export interface ExtensionInfo {
  id: string
  name: string
  version?: string
  description?: string
  enabled: boolean
}

export interface SearchFailure {
  extensionName: string
  error: unknown
}

export interface SearchOutcome {
  results: MediaItem[]
  failures: SearchFailure[]
}

export interface ResolvedStreams {
  src?: string
  sources?: Sources
}

export interface ExtensionManagerLike {
  list(): ExtensionInfo[] | Promise<ExtensionInfo[]>
  setEnabled(id: string, enabled: boolean): unknown
  remove(id: string): unknown
  installFromFile(): unknown
  installFromUrl(url: string): unknown
  subscribe?(listener: () => void): () => void
  searchAll?(query: string): Promise<SearchOutcome>
  getStreams?(extensionId: string, mediaId: string): Promise<ResolvedStreams>
}

export interface ExtensionsMessage {
  kind: 'ok' | 'error'
  text: string
}

interface State {
  history: Route[]
  plan: Plan
  favorites: MediaItem[]
  query: string
  catalog: MediaItem[]
  searchResults: MediaItem[]
  searchBusy: boolean
  searchFailures: string[]
  streamsBusy: boolean
  streamsError: string | null
  extensions: ExtensionInfo[]
  extensionsBusy: boolean
  extensionsMessage: ExtensionsMessage | null
}

const PLAN_KEY = 'app.plan'
const FAVORITES_KEY = 'app.favorites.v2'
const LEGACY_FAVORITES_KEY = 'app.favorites'
const SEARCH_DELAY = 400
const SEARCH_MIN_LENGTH = 2

export const DEMO_CATALOG: MediaItem[] = [
  {
    id: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    year: 2008,
    durationMin: 10,
    genres: ['Анимация', 'Комедия'],
    studio: 'Blender Foundation',
    description:
      'Короткометражный мультфильм о большом добродушном кролике, который отвечает на выходки трёх грызунов.',
    src: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
  {
    id: 'sintel',
    title: 'Sintel',
    year: 2010,
    durationMin: 15,
    genres: ['Анимация', 'Фэнтези'],
    studio: 'Blender Foundation',
    description:
      'Девушка по имени Синтел отправляется в опасное путешествие, чтобы найти дракона, которого когда-то выходила.',
    src: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
  },
  {
    id: 'tears-of-steel',
    title: 'Tears of Steel',
    year: 2012,
    durationMin: 12,
    genres: ['Фантастика'],
    studio: 'Blender Foundation',
    description: 'В Амстердаме группа бойцов и учёных пытается спасти мир от разрушительных роботов.',
    src: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
  },
  {
    id: 'elephants-dream',
    title: 'Elephants Dream',
    year: 2006,
    durationMin: 11,
    genres: ['Анимация', 'Фантастика'],
    studio: 'Blender Foundation',
    description: 'Двое героев, Проэмо и Эмо, исследуют странную механическую вселенную.',
    src: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  },
]

const ERROR_MESSAGES: Record<string, string> = {
  duplicate: 'Расширение уже установлено',
  'invalid-source': 'Некорректный источник расширения',
  'invalid-manifest': 'Некорректный манифест расширения',
  'unsupported-api': 'Расширение несовместимо с этой версией приложения',
  'invalid-response': 'Расширение вернуло некорректный ответ',
  'host-denied': 'Расширению запрещён доступ к этому адресу',
  timeout: 'Расширение не ответило вовремя',
  'not-found': 'Расширение не найдено',
}

function errorText(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code]
  }
  if (error instanceof Error && error.message) return error.message
  return typeof error === 'string' && error ? error : 'Неизвестная ошибка'
}

function isInfo(value: unknown): value is ExtensionInfo {
  return typeof value === 'object' && value !== null && typeof (value as ExtensionInfo).name === 'string'
}

function isStoredItem(value: unknown): value is MediaItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as MediaItem).id === 'string' &&
    typeof (value as MediaItem).title === 'string'
  )
}

function readPlan(): Plan {
  try {
    return localStorage.getItem(PLAN_KEY) === 'premium' ? 'premium' : 'free'
  } catch {
    return 'free'
  }
}

function readFavorites(): MediaItem[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (raw) {
      const value: unknown = JSON.parse(raw)
      if (Array.isArray(value)) {
        return value.filter(isStoredItem).map((item) => {
          const demo = DEMO_CATALOG.find((candidate) => candidate.id === item.id)
          return demo ?? { ...item, genres: Array.isArray(item.genres) ? item.genres : [] }
        })
      }
    }
    const legacy = localStorage.getItem(LEGACY_FAVORITES_KEY)
    if (legacy) {
      const ids: unknown = JSON.parse(legacy)
      if (Array.isArray(ids)) return DEMO_CATALOG.filter((item) => ids.includes(item.id))
    }
  } catch {
    return []
  }
  return []
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    return
  }
}

let state: State = {
  history: [{ screen: 'home' }],
  plan: readPlan(),
  favorites: readFavorites(),
  query: '',
  catalog: DEMO_CATALOG,
  searchResults: [],
  searchBusy: false,
  searchFailures: [],
  streamsBusy: false,
  streamsError: null,
  extensions: [],
  extensionsBusy: false,
  extensionsMessage: null,
}

const listeners = new Set<() => void>()
let manager: ExtensionManagerLike | null = null
let unsubscribeManager: (() => void) | null = null
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchToken = 0

function setState(patch: Partial<State>): void {
  state = { ...state, ...patch }
  if ('plan' in patch) writeStorage(PLAN_KEY, state.plan)
  if ('favorites' in patch) writeStorage(FAVORITES_KEY, JSON.stringify(state.favorites))
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getState(): State {
  return state
}

function scheduleSearch(query: string): void {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  searchToken += 1
  const token = searchToken
  const needle = query.trim()
  const current = manager

  if (needle.length < SEARCH_MIN_LENGTH || !current || !current.searchAll) {
    if (state.searchResults.length > 0 || state.searchFailures.length > 0 || state.searchBusy) {
      setState({ searchResults: [], searchFailures: [], searchBusy: false })
    }
    return
  }

  const searchAll = current.searchAll.bind(current)
  setState({ searchBusy: true })
  searchTimer = setTimeout(() => {
    void (async () => {
      try {
        const outcome = await searchAll(needle)
        if (token !== searchToken) return
        setState({
          searchResults: outcome.results,
          searchFailures: outcome.failures.map((failure) => `${failure.extensionName}: ${errorText(failure.error)}`),
          searchBusy: false,
        })
      } catch (error) {
        if (token !== searchToken) return
        setState({ searchResults: [], searchFailures: [errorText(error)], searchBusy: false })
      }
    })()
  }, SEARCH_DELAY)
}

async function loadExtensions(): Promise<void> {
  const current = manager
  if (!current) {
    setState({ extensions: [] })
    scheduleSearch(state.query)
    return
  }
  const list = await current.list()
  if (current !== manager) return
  setState({ extensions: list })
  scheduleSearch(state.query)
}

async function run(task: () => Promise<string | void>): Promise<boolean> {
  setState({ extensionsBusy: true, extensionsMessage: null })
  try {
    const text = await task()
    setState({ extensionsMessage: text ? { kind: 'ok', text } : null })
    return true
  } catch (error) {
    setState({ extensionsMessage: { kind: 'error', text: errorText(error) } })
    return false
  } finally {
    setState({ extensionsBusy: false })
  }
}

function requireManager(): ExtensionManagerLike {
  if (!manager) throw new Error('Менеджер расширений недоступен')
  return manager
}

function push(route: Route): void {
  setState({ history: [...state.history, route], streamsError: null })
}

function playerRoute(item: MediaItem, streams: ResolvedStreams): Route {
  const route: { screen: 'player'; item: MediaItem; src?: string; sources?: Sources } = { screen: 'player', item }
  if (streams.src) route.src = streams.src
  if (streams.sources) route.sources = streams.sources
  return route
}

const actions = {
  goRoot(screen: RootScreen): void {
    setState({ history: [{ screen }], streamsError: null })
  },

  openDetails(item: MediaItem): void {
    push({ screen: 'details', item })
  },

  async play(item: MediaItem): Promise<void> {
    if (state.streamsBusy) return

    if (!item.extensionId) {
      const streams: ResolvedStreams = {}
      if (item.src) streams.src = item.src
      if (item.sources) streams.sources = item.sources
      if (!streams.src && !streams.sources) {
        setState({ streamsError: 'Источники не найдены' })
        return
      }
      push(playerRoute(item, streams))
      return
    }

    const current = manager
    if (!current || !current.getStreams || !item.mediaId) {
      setState({ streamsError: 'Источники недоступны' })
      return
    }

    setState({ streamsBusy: true, streamsError: null })
    try {
      const streams = await current.getStreams(item.extensionId, item.mediaId)
      if (!streams.src && !streams.sources) throw new Error('Источники не найдены')
      push(playerRoute(item, streams))
    } catch (error) {
      setState({ streamsError: errorText(error) })
    } finally {
      setState({ streamsBusy: false })
    }
  },

  back(): boolean {
    if (state.history.length > 1) {
      setState({ history: state.history.slice(0, -1), streamsError: null })
      return true
    }
    if (state.history[0].screen !== 'home') {
      setState({ history: [{ screen: 'home' }], streamsError: null })
      return true
    }
    return false
  },

  setQuery(query: string): void {
    setState({ query })
    scheduleSearch(query)
  },

  toggleFavorite(item: MediaItem): void {
    const favorites = state.favorites.some((value) => value.id === item.id)
      ? state.favorites.filter((value) => value.id !== item.id)
      : [...state.favorites, item]
    setState({ favorites })
  },

  setPlan(plan: Plan): void {
    setState({ plan })
  },

  activateDemoPremium(): void {
    setState({ plan: 'premium' })
  },

  resetPlan(): void {
    setState({ plan: 'free' })
  },

  attachExtensionManager(next: ExtensionManagerLike | null): void {
    if (next === manager) return
    if (unsubscribeManager) unsubscribeManager()
    unsubscribeManager = null
    manager = next
    if (next?.subscribe) {
      unsubscribeManager = next.subscribe(() => {
        void loadExtensions().catch((error) =>
          setState({ extensionsMessage: { kind: 'error', text: errorText(error) } }),
        )
      })
    }
    void run(loadExtensions)
  },

  refreshExtensions(): Promise<boolean> {
    return run(loadExtensions)
  },

  toggleExtension(id: string): Promise<boolean> {
    return run(async () => {
      const target = state.extensions.find((extension) => extension.id === id)
      if (!target) return
      await requireManager().setEnabled(id, !target.enabled)
      await loadExtensions()
    })
  },

  removeExtension(id: string): Promise<boolean> {
    return run(async () => {
      const target = state.extensions.find((extension) => extension.id === id)
      await requireManager().remove(id)
      await loadExtensions()
      return target ? `Удалено: ${target.name}` : 'Расширение удалено'
    })
  },

  installFromFile(): Promise<boolean> {
    return run(async () => {
      const info = await requireManager().installFromFile()
      if (info == null) return
      await loadExtensions()
      return isInfo(info) ? `Установлено: ${info.name}` : 'Расширение установлено'
    })
  },

  installFromUrl(url: string): Promise<boolean> {
    return run(async () => {
      const info = await requireManager().installFromUrl(url)
      await loadExtensions()
      return isInfo(info) ? `Установлено: ${info.name}` : 'Расширение установлено'
    })
  },

  dismissExtensionsMessage(): void {
    setState({ extensionsMessage: null })
  },
}

export type AppActions = typeof actions

export function useAppStore() {
  const snapshot = useSyncExternalStore(subscribe, getState, getState)

  return useMemo(
    () => ({
      ...snapshot,
      route: snapshot.history[snapshot.history.length - 1],
      rootScreen: snapshot.history[0].screen as RootScreen,
      isFavorite: (id: string): boolean => snapshot.favorites.some((item) => item.id === id),
      ...actions,
    }),
    [snapshot],
  )
}
