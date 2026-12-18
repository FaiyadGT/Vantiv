import { useCallback, useEffect, useRef, useState } from 'react'
import { defaultWatchlist, findInstrument } from './market'

export function useLocalStorage<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw !== null) return JSON.parse(raw) as T
    } catch { /* fall through to the initial value */ }
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
  }, [key, value])
  return [value, setValue] as const
}

/* ---------- Routing ---------- */

export const pages = ['overview', 'watchlist', 'trade', 'journal', 'learn', 'replay', 'research', 'options', 'planner', 'classes', 'glossary', 'settings', 'help', 'signin', 'signup', 'admin', 'reset', 'report'] as const
export type Page = (typeof pages)[number]
export type Route = { page: Page; param?: string }

function parseHash(): Route {
  const [page, param] = window.location.hash.replace(/^#\/?/, '').split('/')
  return {
    page: (pages as readonly string[]).includes(page) ? (page as Page) : 'overview',
    param: param ? decodeURIComponent(param) : undefined,
  }
}

export function useHashRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const update = () => setRoute(parseHash())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}

export function navigate(page: Page, param?: string, options: { replace?: boolean } = {}) {
  const hash = `#/${page}${param ? `/${encodeURIComponent(param)}` : ''}`
  if (window.location.hash === hash) return
  if (options.replace) window.location.replace(hash)
  else window.location.hash = hash
}

/* ---------- Theme ---------- */

export type ThemePref = 'system' | 'light' | 'dark'

function initialThemePref(): ThemePref {
  const legacy = localStorage.getItem('vantiv-theme')
  return legacy === 'light' || legacy === 'dark' ? legacy : 'system'
}

export function useTheme() {
  const [pref, setPref] = useLocalStorage<ThemePref>('vantiv-theme-pref', initialThemePref)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const resolved: 'light' | 'dark' = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
  useEffect(() => {
    document.documentElement.dataset.theme = resolved
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#121212' : '#f6f6f4')
  }, [resolved])
  return { pref, setPref, resolved }
}

/* ---------- API health ---------- */

export type HealthState = 'checking' | 'online' | 'degraded' | 'offline'
export type Health = { state: HealthState; services: Record<string, string>; checkedAt?: Date }

export function useApiHealth() {
  const [health, setHealth] = useState<Health>({ state: 'checking', services: {} })
  const check = useCallback(async () => {
    setHealth((current) => ({ ...current, state: 'checking' }))
    try {
      const response = await fetch('/api/health')
      if (!response.ok) throw new Error(String(response.status))
      const data = await response.json()
      setHealth({ state: data.status === 'ok' ? 'online' : 'degraded', services: data.services ?? {}, checkedAt: new Date() })
    } catch {
      setHealth({ state: 'offline', services: {}, checkedAt: new Date() })
    }
  }, [])
  useEffect(() => { void check() }, [check])
  return { health, check }
}

/* ---------- Watchlist ---------- */

export type WatchItem = { symbol: string; name: string; addedAt: string }
export type StorageMode = 'loading' | 'api' | 'local'
export type Result = { ok: boolean; message: string }

const LOCAL_KEY = 'vantiv-watchlist'
export const SYMBOL_PATTERN = /^[A-Z0-9.-]{1,12}$/

function defaultItems(): WatchItem[] {
  const now = new Date().toISOString()
  return defaultWatchlist.map((symbol) => ({ symbol, name: findInstrument(symbol)?.name ?? symbol, addedAt: now }))
}

function readLocal(): WatchItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    if (raw === null) return defaultItems()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : defaultItems()
  } catch {
    return defaultItems()
  }
}

type ApiRow = { symbol: string; company_name: string; created_at: string }
const fromApi = (row: ApiRow): WatchItem => ({ symbol: row.symbol, name: row.company_name || findInstrument(row.symbol)?.name || '', addedAt: row.created_at })

function errorText(detail: unknown, fallback: string) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return 'Enter a valid symbol: letters, numbers, dots or dashes.'
  return fallback
}

async function fetchAccountList(): Promise<WatchItem[]> {
  const response = await fetch('/api/watchlist')
  if (!response.ok) throw new Error(String(response.status))
  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) throw new Error('Unexpected response')
  return rows.map(fromApi)
}

/**
 * Signed-in users keep their watchlist in their account; guests keep it in this browser.
 * The first time an account is used in a browser, symbols saved there as a guest are copied in.
 */
export function useWatchlist(account: { ready: boolean; userId: number | null; demo?: boolean }) {
  const [mode, setMode] = useState<StorageMode>('loading')
  const [items, setItems] = useState<WatchItem[]>([])
  const [synced, setSynced] = useState(0)
  // Callbacks read the latest list through refs so stale closures (e.g. an Undo
  // button created before the removal) still see the current state.
  const itemsRef = useRef(items)
  const modeRef = useRef(mode)
  itemsRef.current = items
  modeRef.current = mode

  useEffect(() => {
    if (!account.ready) { setMode('loading'); return }
    if (account.userId === null) { setItems(readLocal()); setMode('local'); return }
    let cancelled = false
    const userId = account.userId
    setMode('loading')
    void (async () => {
      try {
        let list = await fetchAccountList()
        const flag = `vantiv-watchlist-synced-${userId}`
        if (!account.demo && !localStorage.getItem(flag)) { // a demo comes with its own list
          const missing = readLocal().filter((local) => !list.some((item) => item.symbol === local.symbol))
          for (const item of [...missing].reverse()) {
            await fetch('/api/watchlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol: item.symbol, company_name: item.name }) })
          }
          localStorage.setItem(flag, '1')
          if (missing.length) { list = await fetchAccountList(); if (!cancelled) setSynced(missing.length) }
        }
        if (!cancelled) { setItems(list); setMode('api') }
      } catch {
        if (!cancelled) { setItems(readLocal()); setMode('local') }
      }
    })()
    return () => { cancelled = true }
  }, [account.ready, account.userId, account.demo])

  useEffect(() => {
    if (mode === 'local') localStorage.setItem(LOCAL_KEY, JSON.stringify(items))
  }, [mode, items])

  const add = useCallback(async (rawSymbol: string, rawName = ''): Promise<Result> => {
    const symbol = rawSymbol.trim().toUpperCase()
    if (!SYMBOL_PATTERN.test(symbol)) return { ok: false, message: 'Use 1–12 letters, numbers, dots or dashes.' }
    if (itemsRef.current.some((item) => item.symbol === symbol)) return { ok: false, message: `${symbol} is already on your watchlist.` }
    const name = rawName.trim() || findInstrument(symbol)?.name || ''
    if (modeRef.current === 'api') {
      try {
        const response = await fetch('/api/watchlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, company_name: name }) })
        const body = await response.json().catch(() => ({}))
        if (response.status >= 500) throw new Error('Server error')
        if (!response.ok) return { ok: false, message: errorText(body.detail, 'Could not add that symbol.') }
        setItems((current) => [fromApi(body), ...current.filter((item) => item.symbol !== symbol)])
        return { ok: true, message: `Added ${symbol}.` }
      } catch {
        setMode('local'); modeRef.current = 'local'
        setItems((current) => [{ symbol, name, addedAt: new Date().toISOString() }, ...current])
        return { ok: true, message: `Couldn't reach the API. ${symbol} was saved in this browser instead.` }
      }
    }
    setItems((current) => [{ symbol, name, addedAt: new Date().toISOString() }, ...current])
    return { ok: true, message: `Added ${symbol}.` }
  }, [])

  const remove = useCallback(async (symbol: string): Promise<Result> => {
    const removed = itemsRef.current.find((item) => item.symbol === symbol)
    const position = itemsRef.current.findIndex((item) => item.symbol === symbol)
    setItems((current) => current.filter((item) => item.symbol !== symbol))
    if (modeRef.current === 'api') {
      try {
        const response = await fetch(`/api/watchlist/${encodeURIComponent(symbol)}`, { method: 'DELETE' })
        if (!response.ok && response.status !== 404) throw new Error(String(response.status))
      } catch {
        if (removed) setItems((current) => { const copy = current.filter((item) => item.symbol !== symbol); copy.splice(position, 0, removed); return copy })
        return { ok: false, message: `Couldn't remove ${symbol}. Check the API connection and try again.` }
      }
    }
    return { ok: true, message: `Removed ${symbol}.` }
  }, [])

  /** Number of guest symbols copied into the account on this sign-in (0 when none). */
  return { items, mode, add, remove, synced, clearSynced: useCallback(() => setSynced(0), []) }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab inside a dialog while `active`, and puts focus back where it was when the dialog closes. */
export function useFocusTrap<T extends HTMLElement>(active = true) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!active) return
    const previous = document.activeElement as HTMLElement | null
    const onKey = (event: KeyboardEvent) => {
      const box = ref.current
      if (event.key !== 'Tab' || !box) return
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1], inside = box.contains(document.activeElement)
      if (event.shiftKey && (document.activeElement === first || !inside)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !inside)) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      // If the control that opened the dialog is gone (e.g. a finished guide step), start from the page instead.
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true })
      else document.getElementById('main')?.focus({ preventScroll: true })
    }
  }, [active])
  return ref
}

/** True while the viewport matches a media query, e.g. a phone-width layout. */
export function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatch(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return match
}
