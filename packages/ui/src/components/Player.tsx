import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Hls from 'hls.js'
import type { Level } from 'hls.js'
import {
  ArrowLeft,
  Check,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react'
import { useSpatialNav } from '../hooks/useSpatialNav'
import type { NavAction } from '../hooks/useSpatialNav'

export type Quality = 480 | 720 | 1080
export type Plan = 'free' | 'premium'

export interface PlayerProps {
  src?: string | undefined
  sources?: Partial<Record<Quality, string>> | undefined
  title?: string | undefined
  poster?: string | undefined
  plan?: Plan
  autoPlay?: boolean
  initialQuality?: Quality
  onActivatePremium: () => void
  onBack?: () => void
}

const QUALITIES: Quality[] = [480, 720, 1080]
const LOCKED_QUALITY: Quality = 1080
const SEEK_STEP = 10
const HIDE_DELAY = 4000

const ACCENT = 'bg-[#E8B04B] text-[#17120A] hover:bg-[#EDBC62]'
const RING = 'outline-none focus:ring-2 focus:ring-[#EDEDEE]'
const RING_OFFSET = 'focus:ring-offset-2 focus:ring-offset-black'

const noop = () => undefined

function isHls(url: string): boolean {
  return /\.m3u8(\?|#|$)/i.test(url)
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

function pickLevel(levels: Level[], quality: Quality): number {
  if (levels.length === 0) return -1
  const withHeight = levels
    .map((level, index) => ({ index, height: level.height || 0 }))
    .filter((item) => item.height > 0)

  if (withHeight.length === 0) {
    return Math.min(levels.length - 1, QUALITIES.indexOf(quality))
  }

  const fitting = withHeight.filter((item) => item.height <= quality + 8)
  if (fitting.length > 0) {
    return fitting.reduce((a, b) => (b.height > a.height ? b : a)).index
  }
  return withHeight.reduce((a, b) => (b.height < a.height ? b : a)).index
}

interface IconButtonProps {
  label: string
  onClick: () => void
  children: React.ReactNode
  className?: string
  buttonRef?: React.Ref<HTMLButtonElement>
  initial?: boolean
}

function ControlButton({ label, onClick, children, className = '', buttonRef, initial }: IconButtonProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      data-nav=""
      data-nav-initial={initial ? '' : undefined}
      onClick={onClick}
      className={`flex h-12 items-center justify-center gap-2 rounded-lg px-3 text-[#EDEDEE] transition-colors duration-150 hover:bg-white/10 ${RING} ${RING_OFFSET} ${className}`}
    >
      {children}
    </button>
  )
}

export function Player({
  src,
  sources,
  title,
  poster,
  plan = 'free',
  autoPlay = true,
  initialQuality = 720,
  onActivatePremium,
  onBack,
}: PlayerProps) {
  const rootEl = useRef<HTMLDivElement>(null)
  const menuEl = useRef<HTMLDivElement>(null)
  const dialogEl = useRef<HTMLDivElement>(null)
  const scopeRef = useRef<HTMLElement | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const playRef = useRef<HTMLButtonElement>(null)
  const qualityBtnRef = useRef<HTMLButtonElement>(null)
  const resumeRef = useRef<{ time: number; play: boolean } | null>(null)
  const activityRef = useRef(Date.now())

  const [quality, setQuality] = useState<Quality>(initialQuality)
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [visible, setVisible] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [levelsReady, setLevelsReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const effective: Quality = plan === 'free' && quality === LOCKED_QUALITY ? 720 : quality

  const activeUrl = useMemo(() => {
    if (sources) {
      return sources[effective] ?? QUALITIES.map((q) => sources[q]).find(Boolean)
    }
    return src
  }, [sources, src, effective])

  const hasQuality = Boolean(sources) || (src ? isHls(src) : false)

  const menuQualities = useMemo(() => {
    const list = sources ? QUALITIES.filter((q) => sources[q]) : QUALITIES
    return [...list].reverse()
  }, [sources])

  const poke = useCallback(() => {
    activityRef.current = Date.now()
    setVisible(true)
  }, [])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video.play().catch(noop)
    } else {
      video.pause()
    }
  }, [])

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current
    if (!video) return
    const max = Number.isFinite(video.duration) ? video.duration : Infinity
    video.currentTime = Math.min(max, Math.max(0, video.currentTime + delta))
  }, [])

  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const closeDialog = useCallback(() => setDialogOpen(false), [])

  const chooseQuality = useCallback(
    (q: Quality) => {
      if (q === LOCKED_QUALITY && plan === 'free') {
        setMenuOpen(false)
        setDialogOpen(true)
        return
      }
      if (sources && q !== effective) {
        const video = videoRef.current
        resumeRef.current = video ? { time: video.currentTime, play: !video.paused } : null
      }
      setQuality(q)
      setMenuOpen(false)
    },
    [plan, sources, effective],
  )

  const activatePremium = useCallback(() => {
    onActivatePremium()
    setQuality(LOCKED_QUALITY)
    setDialogOpen(false)
  }, [onActivatePremium])

  const handleBack = useCallback(() => {
    if (dialogOpen) {
      closeDialog()
      return
    }
    if (menuOpen) {
      closeMenu()
      return
    }
    onBack?.()
  }, [dialogOpen, menuOpen, closeDialog, closeMenu, onBack])

  const handleKey = (e: KeyboardEvent, action: NavAction | null): boolean => {
    if (e.key === 'MediaPlayPause') {
      togglePlay()
      poke()
      return true
    }
    if (e.key === 'MediaPlay') {
      videoRef.current?.play().catch(noop)
      poke()
      return true
    }
    if (e.key === 'MediaPause') {
      videoRef.current?.pause()
      poke()
      return true
    }
    if (menuOpen || dialogOpen) return false
    if (e.key === 'MediaFastForward') {
      seekBy(SEEK_STEP)
      poke()
      return true
    }
    if (e.key === 'MediaRewind') {
      seekBy(-SEEK_STEP)
      poke()
      return true
    }
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
      togglePlay()
      poke()
      return true
    }
    if (!visible) {
      if (action === 'left') {
        seekBy(-SEEK_STEP)
        poke()
        return true
      }
      if (action === 'right') {
        seekBy(SEEK_STEP)
        poke()
        return true
      }
      if (action === 'up' || action === 'down') {
        poke()
        playRef.current?.focus({ preventScroll: true })
        return true
      }
      if (action === 'select') {
        togglePlay()
        poke()
        return true
      }
      return false
    }
    poke()
    return false
  }

  useSpatialNav({ rootRef: scopeRef, autoFocus: true, onBack: handleBack, onKey: handleKey })

  useLayoutEffect(() => {
    scopeRef.current = dialogOpen ? dialogEl.current : menuOpen ? menuEl.current : rootEl.current
  }, [dialogOpen, menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    const menu = menuEl.current
    const target =
      menu?.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu?.querySelector<HTMLElement>('[data-nav]')
    target?.focus({ preventScroll: true })
    return () => {
      qualityBtnRef.current?.focus({ preventScroll: true })
    }
  }, [menuOpen])

  useEffect(() => {
    if (!dialogOpen) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogEl.current?.querySelector<HTMLElement>('[data-nav-initial]')?.focus({ preventScroll: true })
    return () => {
      const target = previous && previous.isConnected ? previous : qualityBtnRef.current
      target?.focus({ preventScroll: true })
    }
  }, [dialogOpen])

  useEffect(() => {
    if (!visible || !playing || menuOpen || dialogOpen) return
    const id = window.setInterval(() => {
      if (Date.now() - activityRef.current < HIDE_DELAY) return
      setVisible(false)
      const active = document.activeElement
      if (active instanceof HTMLElement && rootEl.current?.contains(active)) active.blur()
    }, 500)
    return () => window.clearInterval(id)
  }, [visible, playing, menuOpen, dialogOpen])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !activeUrl) return

    setError(null)
    setBuffering(true)
    setLevelsReady(false)

    let hls: Hls | null = null

    if (isHls(activeUrl)) {
      if (Hls.isSupported()) {
        hls = new Hls({ startLevel: -1, capLevelToPlayerSize: false })
        hlsRef.current = hls
        hls.on(Hls.Events.MANIFEST_PARSED, () => setLevelsReady(true))
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal || !hls) return
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad()
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError()
          } else {
            setError('Не удалось загрузить видео')
          }
        })
        hls.loadSource(activeUrl)
        hls.attachMedia(video)
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeUrl
      } else {
        setError('Формат не поддерживается')
      }
    } else {
      video.src = activeUrl
    }

    return () => {
      if (hls) hls.destroy()
      hlsRef.current = null
      video.removeAttribute('src')
      video.load()
    }
  }, [activeUrl, attempt])

  useEffect(() => {
    const hls = hlsRef.current
    if (!hls || sources || !levelsReady) return
    hls.currentLevel = pickLevel(hls.levels, effective)
  }, [effective, levelsReady, sources])

  const handleLoadedMetadata = () => {
    const video = videoRef.current
    if (!video) return
    const resume = resumeRef.current
    if (resume) {
      if (resume.time > 0) video.currentTime = resume.time
      if (resume.play) video.play().catch(noop)
      resumeRef.current = null
    } else if (autoPlay) {
      video.play().catch(noop)
    }
  }

  const percent = Number.isFinite(duration) && duration > 0 ? Math.min(100, (current / duration) * 100) : 0

  const overlayClass = visible || !playing ? 'opacity-100' : 'pointer-events-none opacity-0'

  return (
    <div
      ref={rootEl}
      onMouseMove={poke}
      className="relative h-full w-full select-none overflow-hidden bg-black text-[#EDEDEE]"
    >
      <video
        ref={videoRef}
        poster={poster}
        playsInline
        tabIndex={-1}
        className="absolute inset-0 h-full w-full object-contain"
        onClick={() => {
          togglePlay()
          poke()
        }}
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onPlaying={() => setBuffering(false)}
        onError={() => {
          if (!hlsRef.current) setError('Не удалось загрузить видео')
        }}
      />

      {buffering && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 size={32} strokeWidth={1.5} className="animate-spin text-[#A1A1A6]" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black">
          <p className="text-lg text-[#EDEDEE]">{error}</p>
          <button
            type="button"
            data-nav=""
            data-nav-initial=""
            onClick={() => setAttempt((n) => n + 1)}
            className={`h-12 rounded-lg bg-[#1E1E20] px-6 text-base text-[#EDEDEE] transition-colors duration-150 hover:bg-[#28282B] ${RING} ${RING_OFFSET}`}
          >
            Повторить
          </button>
        </div>
      )}

      <div
        className={`absolute inset-x-0 top-0 flex items-center gap-4 bg-gradient-to-b from-black/70 to-transparent px-8 pb-12 pt-8 transition-opacity duration-200 ${overlayClass}`}
      >
        {onBack && (
          <ControlButton label="Назад" onClick={onBack} className="w-12 px-0">
            <ArrowLeft size={24} strokeWidth={1.5} />
          </ControlButton>
        )}
        {title && <h1 className="truncate text-xl font-medium text-[#EDEDEE]">{title}</h1>}
      </div>

      <div
        className={`absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-gradient-to-t from-black/80 to-transparent px-8 pb-8 pt-16 transition-opacity duration-200 ${overlayClass}`}
      >
        <div className="flex items-center gap-4">
          <span className="w-16 text-right text-sm tabular-nums text-[#A1A1A6]">{formatTime(current)}</span>
          <div
            role="slider"
            tabIndex={0}
            data-nav=""
            data-nav-keys="left right"
            aria-label="Перемотка"
            aria-valuemin={0}
            aria-valuemax={Number.isFinite(duration) ? Math.floor(duration) : 0}
            aria-valuenow={Math.floor(current)}
            aria-valuetext={formatTime(current)}
            onClick={(e) => {
              if (e.detail === 0) {
                togglePlay()
                return
              }
              const video = videoRef.current
              if (!video || !Number.isFinite(video.duration)) return
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
              video.currentTime = ratio * video.duration
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault()
                seekBy(-SEEK_STEP)
              } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                seekBy(SEEK_STEP)
              }
            }}
            className={`relative flex h-8 flex-1 cursor-pointer items-center rounded-lg px-1 ${RING} ${RING_OFFSET}`}
          >
            <div className="relative h-1 w-full rounded-full bg-white/20">
              <div className="absolute inset-y-0 left-0 rounded-full bg-[#E8B04B]" style={{ width: `${percent}%` }} />
              <div
                className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#EDEDEE]"
                style={{ left: `${percent}%` }}
              />
            </div>
          </div>
          <span className="w-16 text-sm tabular-nums text-[#A1A1A6]">{formatTime(duration)}</span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ControlButton
              label={playing ? 'Пауза' : 'Смотреть'}
              onClick={() => {
                togglePlay()
                poke()
              }}
              buttonRef={playRef}
              initial
              className="w-12 bg-[#EDEDEE] px-0 text-[#0E0E0F] hover:bg-white"
            >
              {playing ? <Pause size={24} strokeWidth={1.5} /> : <Play size={24} strokeWidth={1.5} />}
            </ControlButton>
            <ControlButton label="Назад на 10 секунд" onClick={() => seekBy(-SEEK_STEP)}>
              <RotateCcw size={24} strokeWidth={1.5} />
              <span className="text-sm tabular-nums">{SEEK_STEP}</span>
            </ControlButton>
            <ControlButton label="Вперёд на 10 секунд" onClick={() => seekBy(SEEK_STEP)}>
              <RotateCw size={24} strokeWidth={1.5} />
              <span className="text-sm tabular-nums">{SEEK_STEP}</span>
            </ControlButton>
          </div>

          {hasQuality && (
            <div className="relative">
              <ControlButton
                label="Качество"
                onClick={() => {
                  poke()
                  setMenuOpen((open) => !open)
                }}
                buttonRef={qualityBtnRef}
                className="px-4"
              >
                <SlidersHorizontal size={24} strokeWidth={1.5} />
                <span className="text-base tabular-nums">{effective}p</span>
              </ControlButton>

              {menuOpen && (
                <div
                  ref={menuEl}
                  role="menu"
                  aria-label="Качество"
                  className="absolute bottom-full right-0 mb-2 flex w-64 flex-col gap-1 rounded-xl border border-white/10 bg-[#1E1E20] p-1"
                >
                  {menuQualities.map((q) => {
                    const locked = q === LOCKED_QUALITY && plan === 'free'
                    const selected = q === effective
                    return (
                      <button
                        key={q}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        aria-label={locked ? `${q}p, доступно в Premium` : `${q}p`}
                        data-nav=""
                        onClick={() => chooseQuality(q)}
                        className={`flex h-12 w-full items-center justify-between rounded-lg px-4 text-left text-base transition-colors duration-150 hover:bg-white/10 ${RING} focus:ring-inset ${
                          locked ? 'text-[#A1A1A6]' : 'text-[#EDEDEE]'
                        }`}
                      >
                        <span className="tabular-nums">{q}p</span>
                        {locked && <Lock size={16} strokeWidth={1.5} className="text-[#A1A1A6]" />}
                        {selected && !locked && <Check size={16} strokeWidth={1.5} className="text-[#E8B04B]" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {dialogOpen && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-8">
          <div
            ref={dialogEl}
            role="dialog"
            aria-modal="true"
            aria-labelledby="player-premium-title"
            className="flex w-[480px] max-w-full flex-col gap-6 rounded-2xl border border-white/10 bg-[#161617] p-8"
          >
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[#A1A1A6]">
                <Lock size={16} strokeWidth={1.5} />
                <span className="text-sm">Тариф Free</span>
              </div>
              <h2 id="player-premium-title" className="text-xl font-medium text-[#EDEDEE]">
                1080p доступно в Premium
              </h2>
              <p className="text-base text-[#A1A1A6]">
                На тарифе Free доступны 480p и 720p. Демо-режим Premium включает 1080p на этом устройстве.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-nav=""
                data-nav-initial=""
                onClick={activatePremium}
                className={`h-12 w-full rounded-lg px-4 text-base font-medium transition-colors duration-150 ${ACCENT} ${RING} focus:ring-offset-2 focus:ring-offset-[#161617]`}
              >
                Активировать демо-режим Premium
              </button>
              <button
                type="button"
                data-nav=""
                onClick={closeDialog}
                className={`h-12 w-full rounded-lg px-4 text-base text-[#A1A1A6] transition-colors duration-150 hover:bg-white/10 hover:text-[#EDEDEE] ${RING} focus:ring-offset-2 focus:ring-offset-[#161617]`}
              >
                Не сейчас
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default Player
