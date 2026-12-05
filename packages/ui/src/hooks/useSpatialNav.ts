import { useCallback, useEffect, useRef } from 'react'
import type { RefObject } from 'react'

export type NavDirection = 'up' | 'down' | 'left' | 'right'
export type NavAction = NavDirection | 'select' | 'back'

export interface SpatialNavOptions {
  rootRef: RefObject<HTMLElement | null>
  enabled?: boolean
  selector?: string
  autoFocus?: boolean
  onBack?: () => void
  onKey?: (event: KeyboardEvent, action: NavAction | null) => boolean | void
}

const DEFAULT_SELECTOR = '[data-nav]'
const NATIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY'])
const OPPOSITE: Record<NavDirection, NavDirection> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
}

const stack: object[] = []
const memory = new WeakMap<HTMLElement, Partial<Record<NavDirection, HTMLElement>>>()

function toAction(e: KeyboardEvent): NavAction | null {
  switch (e.key) {
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'Enter':
      return 'select'
    case 'Escape':
    case 'GoBack':
    case 'BrowserBack':
      return 'back'
  }
  if (e.keyCode === 23) return 'select'
  if (e.keyCode === 4 || e.keyCode === 10009) return 'back'
  return null
}

function isEditable(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  )
}

function ownsKey(el: HTMLElement, action: NavAction): boolean {
  const keys = el.getAttribute('data-nav-keys')
  return keys ? keys.split(/\s+/).includes(action) : false
}

function getCandidates(root: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false
    if (el.closest('[inert], [data-nav-ignore]')) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  })
}

function focusElement(el: HTMLElement): void {
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function focusInitial(root: HTMLElement, selector: string): boolean {
  const candidates = getCandidates(root, selector)
  if (candidates.length === 0) return false
  const preferred = candidates.find((el) => el.hasAttribute('data-nav-initial'))
  if (preferred) {
    focusElement(preferred)
    return true
  }
  const sorted = [...candidates].sort((a, b) => {
    const ra = a.getBoundingClientRect()
    const rb = b.getBoundingClientRect()
    return ra.top - rb.top || ra.left - rb.left
  })
  focusElement(sorted[0])
  return true
}

function score(from: DOMRect, to: DOMRect, dir: NavDirection): number | null {
  const fcx = from.left + from.width / 2
  const fcy = from.top + from.height / 2
  const tcx = to.left + to.width / 2
  const tcy = to.top + to.height / 2

  if (dir === 'left' || dir === 'right') {
    const ahead = dir === 'right' ? tcx - fcx : fcx - tcx
    if (ahead <= 1) return null
    const primary = dir === 'right' ? to.left - from.right : from.left - to.right
    const cross = Math.max(0, Math.max(from.top, to.top) - Math.min(from.bottom, to.bottom))
    return Math.max(0, primary) + cross * 4 + Math.abs(tcy - fcy) * 0.5
  }

  const ahead = dir === 'down' ? tcy - fcy : fcy - tcy
  if (ahead <= 1) return null
  const primary = dir === 'down' ? to.top - from.bottom : from.top - to.bottom
  const cross = Math.max(0, Math.max(from.left, to.left) - Math.min(from.right, to.right))
  return Math.max(0, primary) + cross * 4 + Math.abs(tcx - fcx) * 0.5
}

function moveFocus(root: HTMLElement, selector: string, dir: NavDirection): boolean {
  const candidates = getCandidates(root, selector)
  if (candidates.length === 0) return false

  const active = document.activeElement
  const current =
    active instanceof HTMLElement && root.contains(active)
      ? candidates.includes(active)
        ? active
        : active.closest<HTMLElement>(selector)
      : null

  if (!current || !candidates.includes(current)) {
    return focusInitial(root, selector)
  }

  const fromRect = current.getBoundingClientRect()

  const remembered = memory.get(current)?.[dir]
  if (remembered && candidates.includes(remembered)) {
    if (score(fromRect, remembered.getBoundingClientRect(), dir) !== null) {
      focusElement(remembered)
      return true
    }
  }

  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const el of candidates) {
    if (el === current) continue
    const s = score(fromRect, el.getBoundingClientRect(), dir)
    if (s !== null && s < bestScore) {
      best = el
      bestScore = s
    }
  }

  if (!best) return false

  const entry = memory.get(best) ?? {}
  entry[OPPOSITE[dir]] = current
  memory.set(best, entry)
  focusElement(best)
  return true
}

export function useSpatialNav(options: SpatialNavOptions) {
  const optsRef = useRef(options)
  optsRef.current = options
  const token = useRef<object>({}).current
  const enabled = options.enabled ?? true

  useEffect(() => {
    if (!enabled) return
    stack.push(token)
    return () => {
      const index = stack.indexOf(token)
      if (index >= 0) stack.splice(index, 1)
    }
  }, [enabled, token])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const o = optsRef.current
      if (o.enabled === false) return
      if (stack[stack.length - 1] !== token) return
      if (e.ctrlKey || e.altKey || e.metaKey) return

      const action = toAction(e)

      if (o.onKey?.(e, action) === true) {
        e.preventDefault()
        e.stopPropagation()
        return
      }

      if (!action) return

      const selector = o.selector ?? DEFAULT_SELECTOR
      const root = o.rootRef.current
      const active = document.activeElement

      if (action === 'back') {
        if (o.onBack) {
          e.preventDefault()
          e.stopPropagation()
          o.onBack()
        }
        return
      }

      if (!root) return

      if (action === 'select') {
        if (isEditable(active)) return
        if (!(active instanceof HTMLElement) || !root.contains(active) || !active.matches(selector)) return
        if (e.key === 'Enter' && NATIVE_TAGS.has(active.tagName)) return
        e.preventDefault()
        e.stopPropagation()
        active.click()
        return
      }

      if (isEditable(active) && (action === 'left' || action === 'right')) return
      if (active instanceof HTMLElement && root.contains(active) && ownsKey(active, action)) return

      e.preventDefault()
      e.stopPropagation()
      moveFocus(root, selector, action)
    }

    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [token])

  useEffect(() => {
    if (!enabled || !options.autoFocus) return
    const id = requestAnimationFrame(() => {
      const o = optsRef.current
      const root = o.rootRef.current
      if (root && !root.contains(document.activeElement)) {
        focusInitial(root, o.selector ?? DEFAULT_SELECTOR)
      }
    })
    return () => cancelAnimationFrame(id)
  }, [enabled, options.autoFocus])

  const focusFirst = useCallback((): boolean => {
    const o = optsRef.current
    const root = o.rootRef.current
    return root ? focusInitial(root, o.selector ?? DEFAULT_SELECTOR) : false
  }, [])

  const move = useCallback((dir: NavDirection): boolean => {
    const o = optsRef.current
    const root = o.rootRef.current
    return root ? moveFocus(root, o.selector ?? DEFAULT_SELECTOR, dir) : false
  }, [])

  return { focusFirst, move }
}
