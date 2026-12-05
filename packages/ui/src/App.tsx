import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowLeft,
  Heart,
  Home,
  Link2,
  Lock,
  Play as PlayIcon,
  Puzzle,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Player } from './components/Player'
import type { Plan, Quality } from './components/Player'
import { useSpatialNav } from './hooks/useSpatialNav'
import { useAppStore } from './state/useAppStore'
import type { ExtensionInfo, ExtensionManagerLike, ExtensionsMessage, MediaItem, RootScreen } from './state/useAppStore'

export interface AppProps {
  extensionManager?: ExtensionManagerLike
  appName?: string
}

const RING = 'outline-none focus:ring-2 focus:ring-[#EDEDEE]'
const RING_OFFSET = 'focus:ring-offset-2 focus:ring-offset-[#0E0E0F]'
const BTN_BASE = `inline-flex h-12 items-center justify-center gap-2 rounded-lg px-5 text-base transition-colors duration-150 ${RING} ${RING_OFFSET}`
const BTN_PRIMARY = `${BTN_BASE} bg-[#EDEDEE] font-medium text-[#0E0E0F] hover:bg-white`
const BTN_SECONDARY = `${BTN_BASE} border border-white/10 bg-[#161617] text-[#EDEDEE] hover:bg-[#1E1E20]`
const BTN_ACCENT = `${BTN_BASE} bg-[#E8B04B] font-medium text-[#17120A] hover:bg-[#EDBC62]`
const SECTION = 'flex flex-col gap-4 rounded-xl border border-white/10 bg-[#161617] p-6'

const ALL_QUALITIES: Quality[] = [480, 720, 1080]

const NAV: { id: RootScreen; label: string; Icon: LucideIcon }[] = [
  { id: 'home', label: 'Главная', Icon: Home },
  { id: 'search', label: 'Поиск', Icon: Search },
  { id: 'favorites', label: 'Избранное', Icon: Heart },
  { id: 'extensions', label: 'Расширения', Icon: Puzzle },
  { id: 'settings', label: 'Настройки', Icon: Settings },
]

function plural(n: number, forms: [string, string, string]): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return forms[0]
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1]
  return forms[2]
}

function filmsLabel(n: number): string {
  return `${n} ${plural(n, ['фильм', 'фильма', 'фильмов'])}`
}

function metaLine(item: MediaItem): string {
  const parts: string[] = []
  if (item.year !== undefined) parts.push(String(item.year))
  if (item.durationMin !== undefined) parts.push(`${item.durationMin} мин`)
  return parts.join(', ')
}

function itemQualities(item: MediaItem): Quality[] {
  if (item.sources) return ALL_QUALITIES.filter((q) => item.sources?.[q])
  if (item.src && /\.m3u8(\?|#|$)/i.test(item.src)) return ALL_QUALITIES
  return []
}

function Keycap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-white/10 bg-[#1E1E20] px-2 text-xs tabular-nums text-[#A1A1A6]">
      {children}
    </kbd>
  )
}

function PageHeader({ title, subtitle }: { title: string; subtitle?: string | undefined }) {
  return (
    <header className="mb-8 flex flex-col gap-1">
      <h1 className="text-3xl font-medium text-[#EDEDEE]">{title}</h1>
      {subtitle && <p className="text-base text-[#A1A1A6]">{subtitle}</p>}
    </header>
  )
}

function EmptyState({
  title,
  text,
  actionLabel,
  onAction,
}: {
  title: string
  text?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-xl border border-white/10 bg-[#161617] p-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-medium text-[#EDEDEE]">{title}</h2>
        {text && <p className="text-base text-[#A1A1A6]">{text}</p>}
      </div>
      {actionLabel && onAction && (
        <button type="button" data-nav="" data-nav-initial="" onClick={onAction} className={BTN_SECONDARY}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

function ItemCard({ item, favorite, onOpen }: { item: MediaItem; favorite: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-nav=""
      onClick={onOpen}
      className={`flex min-h-[176px] w-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#161617] text-left transition-colors duration-150 hover:bg-[#1E1E20] ${RING} ${RING_OFFSET}`}
    >
      {(item.backdrop ?? item.poster) && (
        <img
          src={item.backdrop ?? item.poster}
          alt={`Постер: ${item.title}`}
          loading="lazy"
          className="aspect-video w-full object-cover"
        />
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="text-lg font-medium text-[#EDEDEE]">{item.title}</span>
          {favorite && (
            <Heart size={16} strokeWidth={1.5} fill="currentColor" className="mt-1 shrink-0 text-[#E8B04B]" />
          )}
        </div>
        <span className="text-sm tabular-nums text-[#A1A1A6]">{metaLine(item)}</span>
        <span className="mt-auto text-sm text-[#8A8A8F]">
          {item.genres.length > 0 ? item.genres.join(', ') : item.extensionName}
        </span>
      </div>
    </button>
  )
}

function ItemGrid({
  items,
  isFavorite,
  onOpen,
}: {
  items: MediaItem[]
  isFavorite: (id: string) => boolean
  onOpen: (item: MediaItem) => void
}) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
      {items.map((item) => (
        <li key={item.id}>
          <ItemCard item={item} favorite={isFavorite(item.id)} onOpen={() => onOpen(item)} />
        </li>
      ))}
    </ul>
  )
}

function Sidebar({
  appName,
  active,
  plan,
  onSelect,
}: {
  appName: string
  active: RootScreen
  plan: Plan
  onSelect: (id: RootScreen) => void
}) {
  return (
    <nav
      aria-label="Основное меню"
      className="flex w-64 shrink-0 flex-col border-r border-white/10 bg-[#0E0E0F] px-4 py-6"
    >
      <div className="mb-8 px-3 text-xl font-medium text-[#EDEDEE]">{appName}</div>
      <ul className="flex flex-col gap-1">
        {NAV.map(({ id, label, Icon }, index) => {
          const isActive = id === active
          return (
            <li key={id}>
              <button
                type="button"
                data-nav=""
                data-nav-initial={index === 0 ? '' : undefined}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelect(id)}
                className={`flex h-12 w-full items-center gap-3 rounded-lg border px-3 text-base transition-colors duration-150 ${RING} focus:ring-inset ${
                  isActive
                    ? 'border-white/10 bg-white/10 text-[#EDEDEE]'
                    : 'border-transparent text-[#A1A1A6] hover:bg-white/5 hover:text-[#EDEDEE]'
                }`}
              >
                <span className="flex w-6 shrink-0 items-center justify-center">
                  <Icon size={20} strokeWidth={1.5} />
                </span>
                <span>{label}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-auto px-3 text-sm text-[#8A8A8F]">Тариф {plan === 'premium' ? 'Premium' : 'Free'}</div>
    </nav>
  )
}

function HomeScreen({
  items,
  isFavorite,
  onOpen,
}: {
  items: MediaItem[]
  isFavorite: (id: string) => boolean
  onOpen: (item: MediaItem) => void
}) {
  return (
    <>
      <PageHeader title="Главная" />
      <section aria-labelledby="catalog-title" className="flex flex-col gap-4">
        <div className="flex items-baseline gap-3">
          <h2 id="catalog-title" className="text-xl font-medium text-[#EDEDEE]">
            Каталог
          </h2>
          <span className="text-sm tabular-nums text-[#8A8A8F]">{filmsLabel(items.length)}</span>
        </div>
        {items.length > 0 ? (
          <ItemGrid items={items} isFavorite={isFavorite} onOpen={onOpen} />
        ) : (
          <EmptyState title="Каталог пуст" text="Установите расширение с источником фильмов" />
        )}
      </section>
    </>
  )
}

function SearchScreen({
  query,
  results,
  busy,
  failures,
  onQuery,
  isFavorite,
  onOpen,
}: {
  query: string
  results: MediaItem[]
  busy: boolean
  failures: string[]
  onQuery: (value: string) => void
  isFavorite: (id: string) => boolean
  onOpen: (item: MediaItem) => void
}) {
  const trimmed = query.trim()
  return (
    <>
      <PageHeader title="Поиск" />
      <div className="relative mb-8">
        <Search
          size={20}
          strokeWidth={1.5}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8A8A8F]"
        />
        <input
          type="text"
          data-nav=""
          data-nav-initial=""
          aria-label="Поиск"
          placeholder="Название или жанр"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          className={`h-12 w-full rounded-lg border border-white/10 bg-[#161617] pl-12 pr-4 text-base text-[#EDEDEE] placeholder:text-[#8A8A8F] ${RING} ${RING_OFFSET}`}
        />
      </div>
      {trimmed === '' ? (
        <p className="text-base text-[#A1A1A6]">Введите название или жанр</p>
      ) : results.length > 0 ? (
        <section className="flex flex-col gap-4" aria-live="polite">
          <span className="text-sm tabular-nums text-[#8A8A8F]">{filmsLabel(results.length)}</span>
          <ItemGrid items={results} isFavorite={isFavorite} onOpen={onOpen} />
        </section>
      ) : !busy ? (
        <p className="text-base text-[#A1A1A6]" aria-live="polite">
          Ничего не найдено по запросу «{trimmed}»
        </p>
      ) : null}
      {trimmed !== '' && busy && (
        <p className="mt-4 text-sm text-[#8A8A8F]" aria-live="polite">
          Поиск в расширениях
        </p>
      )}
      {failures.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1">
          {failures.map((text) => (
            <li key={text} className="text-sm text-[#E0807A]">
              {text}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function FavoritesScreen({
  items,
  isFavorite,
  onOpen,
  onGoHome,
}: {
  items: MediaItem[]
  isFavorite: (id: string) => boolean
  onOpen: (item: MediaItem) => void
  onGoHome: () => void
}) {
  return (
    <>
      <PageHeader title="Избранное" subtitle={items.length > 0 ? filmsLabel(items.length) : undefined} />
      {items.length > 0 ? (
        <ItemGrid items={items} isFavorite={isFavorite} onOpen={onOpen} />
      ) : (
        <EmptyState
          title="В избранном пусто"
          text="Добавляйте фильмы кнопкой на странице фильма"
          actionLabel="Открыть каталог"
          onAction={onGoHome}
        />
      )}
    </>
  )
}

function DetailsScreen({
  item,
  plan,
  favorite,
  busy,
  error,
  onBack,
  onPlay,
  onToggleFavorite,
}: {
  item: MediaItem | undefined
  plan: Plan
  favorite: boolean
  busy: boolean
  error: string | null
  onBack: () => void
  onPlay: () => void
  onToggleFavorite: () => void
}) {
  const backButton = (
    <button type="button" data-nav="" onClick={onBack} className={`${BTN_SECONDARY} mb-8 px-4`}>
      <ArrowLeft size={20} strokeWidth={1.5} />
      <span>Назад</span>
    </button>
  )

  if (!item) {
    return (
      <>
        {backButton}
        <EmptyState title="Фильм не найден" />
      </>
    )
  }

  const qualities = itemQualities(item)
  const available = plan === 'premium' ? qualities : qualities.filter((q) => q !== 1080)
  const hasLocked = plan === 'free' && qualities.includes(1080)

  return (
    <>
      {backButton}
      {(item.backdrop ?? item.poster) && (
        <img
          src={item.backdrop ?? item.poster}
          alt={`Постер: ${item.title}`}
          className="mb-8 aspect-video w-full max-w-3xl rounded-xl border border-white/10 object-cover"
        />
      )}
      <h1 className="text-3xl font-medium text-[#EDEDEE]">{item.title}</h1>
      {metaLine(item) && <p className="mt-2 text-base tabular-nums text-[#A1A1A6]">{metaLine(item)}</p>}
      {item.description && <p className="mt-6 max-w-2xl text-lg leading-7 text-[#A1A1A6]">{item.description}</p>}

      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" data-nav="" data-nav-initial="" onClick={onPlay} className={BTN_PRIMARY}>
          <PlayIcon size={20} strokeWidth={1.5} />
          <span>Смотреть</span>
        </button>
        <button type="button" data-nav="" aria-pressed={favorite} onClick={onToggleFavorite} className={BTN_SECONDARY}>
          <Heart
            size={20}
            strokeWidth={1.5}
            fill={favorite ? 'currentColor' : 'none'}
            className={favorite ? 'text-[#E8B04B]' : undefined}
          />
          <span>{favorite ? 'Убрать из избранного' : 'В избранное'}</span>
        </button>
      </div>

      <div className="mt-4 min-h-6" role="status" aria-live="polite">
        {busy ? (
          <p className="text-sm text-[#8A8A8F]">Загрузка источников</p>
        ) : error ? (
          <p className="text-sm text-[#E0807A]">{error}</p>
        ) : null}
      </div>

      <dl className="mt-10 grid max-w-2xl grid-cols-[160px_1fr] gap-x-6 gap-y-4 border-t border-white/10 pt-6">
        {item.studio && (
          <>
            <dt className="text-sm text-[#8A8A8F]">Студия</dt>
            <dd className="text-base text-[#EDEDEE]">{item.studio}</dd>
          </>
        )}
        {item.extensionName && (
          <>
            <dt className="text-sm text-[#8A8A8F]">Источник</dt>
            <dd className="text-base text-[#EDEDEE]">{item.extensionName}</dd>
          </>
        )}
        {item.rating !== undefined && (
          <>
            <dt className="text-sm text-[#8A8A8F]">Рейтинг</dt>
            <dd className="text-base tabular-nums text-[#EDEDEE]">{item.rating.toFixed(1)}</dd>
          </>
        )}
        {item.genres.length > 0 && (
          <>
            <dt className="text-sm text-[#8A8A8F]">Жанры</dt>
            <dd className="text-base text-[#EDEDEE]">{item.genres.join(', ')}</dd>
          </>
        )}
        {qualities.length > 0 && (
          <>
            <dt className="text-sm text-[#8A8A8F]">Качество</dt>
            <dd className="flex flex-col gap-1 text-base text-[#EDEDEE]">
              <span className="tabular-nums">{available.map((q) => `${q}p`).join(', ')}</span>
              {hasLocked && (
                <span className="flex items-center gap-2 text-sm text-[#8A8A8F]">
                  <Lock size={16} strokeWidth={1.5} />
                  <span>1080p в Premium</span>
                </span>
              )}
            </dd>
          </>
        )}
      </dl>
    </>
  )
}

function ExtensionsScreen({
  extensions,
  busy,
  message,
  onPickFile,
  onInstallUrl,
  onToggle,
  onRemove,
}: {
  extensions: ExtensionInfo[]
  busy: boolean
  message: ExtensionsMessage | null
  onPickFile: () => void
  onInstallUrl: (url: string) => Promise<boolean>
  onToggle: (id: string) => void
  onRemove: (id: string) => void
}) {
  const [urlOpen, setUrlOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const urlInputRef = useRef<HTMLInputElement>(null)
  const urlButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (urlOpen) urlInputRef.current?.focus({ preventScroll: true })
  }, [urlOpen])

  const closeUrl = () => {
    setUrlOpen(false)
    setLocalError(null)
    requestAnimationFrame(() => urlButtonRef.current?.focus({ preventScroll: true }))
  }

  const submitUrl = async () => {
    if (busy) return
    const value = url.trim()
    if (!/^https:\/\//i.test(value)) {
      setLocalError('Поддерживаются только ссылки https://')
      return
    }
    setLocalError(null)
    const ok = await onInstallUrl(value)
    if (ok) {
      setUrl('')
      closeUrl()
    }
  }

  const status: ExtensionsMessage | null = localError ? { kind: 'error', text: localError } : message

  return (
    <>
      <PageHeader title="Расширения" subtitle={extensions.length > 0 ? `Установлено: ${extensions.length}` : undefined} />

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          data-nav=""
          data-nav-initial=""
          onClick={() => {
            if (!busy) onPickFile()
          }}
          className={BTN_SECONDARY}
        >
          <Upload size={20} strokeWidth={1.5} />
          <span>Загрузить файл</span>
        </button>
        <button
          ref={urlButtonRef}
          type="button"
          data-nav=""
          aria-expanded={urlOpen}
          onClick={() => (urlOpen ? closeUrl() : setUrlOpen(true))}
          className={BTN_SECONDARY}
        >
          <Link2 size={20} strokeWidth={1.5} />
          <span>Установить по ссылке</span>
        </button>
      </div>

      {urlOpen && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={urlInputRef}
            type="url"
            data-nav=""
            aria-label="Ссылка на расширение"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitUrl()
              }
            }}
            className={`h-12 min-w-[320px] flex-1 rounded-lg border border-white/10 bg-[#161617] px-4 text-base text-[#EDEDEE] placeholder:text-[#8A8A8F] ${RING} ${RING_OFFSET}`}
          />
          <button type="button" data-nav="" onClick={() => void submitUrl()} className={BTN_ACCENT}>
            Установить
          </button>
          <button type="button" data-nav="" onClick={closeUrl} className={BTN_SECONDARY}>
            Отмена
          </button>
        </div>
      )}

      <div className="mt-4 min-h-6" role="status" aria-live="polite">
        {busy ? (
          <p className="text-sm text-[#8A8A8F]">Выполняется</p>
        ) : status ? (
          <p className={`text-sm ${status.kind === 'error' ? 'text-[#E0807A]' : 'text-[#A1A1A6]'}`}>{status.text}</p>
        ) : null}
      </div>

      <div className="mt-4">
        {extensions.length === 0 ? (
          <EmptyState title="Расширений нет" text="Загрузите файл или укажите ссылку на расширение" />
        ) : (
          <ul className="flex flex-col gap-2">
            {extensions.map((extension) => (
              <li
                key={extension.id}
                className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#161617] p-4"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline gap-3">
                    <span className="truncate text-base font-medium text-[#EDEDEE]">{extension.name}</span>
                    {extension.version && (
                      <span className="text-sm tabular-nums text-[#8A8A8F]">{extension.version}</span>
                    )}
                  </div>
                  {extension.description && (
                    <span className="truncate text-sm text-[#A1A1A6]">{extension.description}</span>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  data-nav=""
                  aria-checked={extension.enabled}
                  aria-label={`${extension.enabled ? 'Выключить' : 'Включить'} ${extension.name}`}
                  onClick={() => {
                    if (!busy) onToggle(extension.id)
                  }}
                  className={`flex h-12 w-16 shrink-0 items-center justify-center rounded-lg ${RING} ${RING_OFFSET}`}
                >
                  <span
                    className={`flex h-6 w-12 items-center rounded-full px-0.5 transition-colors duration-150 ${
                      extension.enabled ? 'bg-[#E8B04B]' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 rounded-full bg-[#EDEDEE] transition-transform duration-150 ${
                        extension.enabled ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
                <button
                  type="button"
                  data-nav=""
                  aria-label={`Удалить ${extension.name}`}
                  onClick={() => {
                    if (!busy) onRemove(extension.id)
                  }}
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-[#A1A1A6] transition-colors duration-150 hover:bg-white/10 hover:text-[#EDEDEE] ${RING} ${RING_OFFSET}`}
                >
                  <Trash2 size={20} strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

function SettingsScreen({
  plan,
  onActivate,
  onReset,
}: {
  plan: Plan
  onActivate: () => void
  onReset: () => void
}) {
  const controls: { keys: string[]; label: string }[] = [
    { keys: ['←', '↑', '→', '↓'], label: 'Навигация' },
    { keys: ['Enter'], label: 'Выбор' },
    { keys: ['Esc'], label: 'Назад' },
    { keys: ['Space'], label: 'Пауза в плеере' },
  ]

  return (
    <>
      <PageHeader title="Настройки" />
      <div className="flex max-w-2xl flex-col gap-4">
        <section className={SECTION} aria-labelledby="plan-title">
          <div className="flex flex-col gap-1">
            <h2 id="plan-title" className="text-xl font-medium text-[#EDEDEE]">
              Подписка
            </h2>
            <p className="text-base text-[#A1A1A6]">
              Тариф: <span className="text-[#EDEDEE]">{plan === 'premium' ? 'Premium, демо' : 'Free'}</span>
            </p>
          </div>
          <p className="text-base text-[#A1A1A6]">
            {plan === 'premium'
              ? 'Доступно качество 1080p. Демо-режим хранится только на этом устройстве.'
              : 'Доступны 480p и 720p. Для 1080p включите демо-режим Premium.'}
          </p>
          <div>
            {plan === 'premium' ? (
              <button type="button" data-nav="" data-nav-initial="" onClick={onReset} className={BTN_SECONDARY}>
                Вернуть тариф Free
              </button>
            ) : (
              <button type="button" data-nav="" data-nav-initial="" onClick={onActivate} className={BTN_ACCENT}>
                Активировать демо-режим Premium
              </button>
            )}
          </div>
        </section>

        <section className={SECTION} aria-labelledby="controls-title">
          <h2 id="controls-title" className="text-xl font-medium text-[#EDEDEE]">
            Управление
          </h2>
          <ul className="flex flex-col gap-3">
            {controls.map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-4">
                <span className="text-base text-[#A1A1A6]">{row.label}</span>
                <span className="flex items-center gap-1">
                  {row.keys.map((key) => (
                    <Keycap key={key}>{key}</Keycap>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}

export function App({ extensionManager, appName = 'Cinema' }: AppProps) {
  const {
    route,
    rootScreen,
    plan,
    favorites,
    query,
    catalog,
    extensions,
    extensionsBusy,
    extensionsMessage,
    searchResults,
    searchBusy,
    searchFailures,
    streamsBusy,
    streamsError,
    isFavorite,
    goRoot,
    openDetails,
    play,
    back,
    setQuery,
    toggleFavorite,
    activateDemoPremium,
    resetPlan,
    attachExtensionManager,
    toggleExtension,
    removeExtension,
    installFromFile,
    installFromUrl,
  } = useAppStore()

  const appRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const lastFocusRef = useRef<HTMLElement | null>(null)
  const prevScreenRef = useRef<string | null>(null)

  const isPlayer = route.screen === 'player'
  const routeItem = 'item' in route ? route.item : undefined
  const playerRoute = route.screen === 'player' ? route : null
  const routeKey = `${route.screen}:${routeItem ? routeItem.id : ''}`

  const handleBack = useCallback(() => {
    back()
  }, [back])

  useSpatialNav({ rootRef: appRef, enabled: !isPlayer, autoFocus: true, onBack: handleBack })

  useEffect(() => {
    attachExtensionManager(extensionManager ?? null)
    return () => attachExtensionManager(null)
  }, [extensionManager, attachExtensionManager])

  useEffect(() => {
    const previous = prevScreenRef.current
    prevScreenRef.current = route.screen
    if (route.screen === 'player' || previous === null || previous === 'player') return
    mainRef.current?.scrollTo({ top: 0 })
    const id = requestAnimationFrame(() => {
      const main = mainRef.current
      const target =
        main?.querySelector<HTMLElement>('[data-nav-initial]') ?? main?.querySelector<HTMLElement>('[data-nav]')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(id)
  }, [routeKey, route.screen])

  useEffect(() => {
    if (!isPlayer) return
    return () => {
      const element = lastFocusRef.current
      if (element && element.isConnected) {
        requestAnimationFrame(() => element.focus({ preventScroll: true }))
      }
    }
  }, [isPlayer])

  const openPlayer = useCallback(
    (item: MediaItem) => {
      lastFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      void play(item)
    },
    [play],
  )

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const local = catalog.filter((item) =>
      [item.title, item.description ?? '', item.genres.join(' ')].some((field) =>
        field.toLowerCase().includes(needle),
      ),
    )
    const known = new Set(local.map((item) => item.id))
    return [...local, ...searchResults.filter((item) => !known.has(item.id))]
  }, [catalog, query, searchResults])

  const renderScreen = () => {
    switch (route.screen) {
      case 'search':
        return (
          <SearchScreen
            query={query}
            results={results}
            busy={searchBusy}
            failures={searchFailures}
            onQuery={setQuery}
            isFavorite={isFavorite}
            onOpen={openDetails}
          />
        )
      case 'favorites':
        return (
          <FavoritesScreen
            items={favorites}
            isFavorite={isFavorite}
            onOpen={openDetails}
            onGoHome={() => goRoot('home')}
          />
        )
      case 'extensions':
        return (
          <ExtensionsScreen
            extensions={extensions}
            busy={extensionsBusy}
            message={extensionsMessage}
            onPickFile={() => void installFromFile()}
            onInstallUrl={installFromUrl}
            onToggle={(id) => void toggleExtension(id)}
            onRemove={(id) => void removeExtension(id)}
          />
        )
      case 'settings':
        return <SettingsScreen plan={plan} onActivate={activateDemoPremium} onReset={resetPlan} />
      case 'details':
      case 'player':
        return (
          <DetailsScreen
            item={routeItem}
            plan={plan}
            favorite={routeItem ? isFavorite(routeItem.id) : false}
            busy={streamsBusy}
            error={streamsError}
            onBack={back}
            onPlay={() => routeItem && openPlayer(routeItem)}
            onToggleFavorite={() => routeItem && toggleFavorite(routeItem)}
          />
        )
      default:
        return <HomeScreen items={catalog} isFavorite={isFavorite} onOpen={openDetails} />
    }
  }

  return (
    <>
      <div
        ref={appRef}
        className="flex h-screen w-screen overflow-hidden bg-[#0E0E0F] text-[#EDEDEE]"
        {...({ inert: isPlayer ? '' : undefined } as Record<string, unknown>)}
      >
        <Sidebar appName={appName} active={rootScreen} plan={plan} onSelect={goRoot} />
        <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1600px] px-12 py-10">{renderScreen()}</div>
        </main>
      </div>

      {playerRoute && (
        <div className="fixed inset-0 z-50 bg-black">
          <Player
            src={playerRoute.src}
            sources={playerRoute.sources}
            title={playerRoute.item.title}
            poster={playerRoute.item.backdrop ?? playerRoute.item.poster}
            plan={plan}
            onActivatePremium={activateDemoPremium}
            onBack={back}
          />
        </div>
      )}
    </>
  )
}

export default App
