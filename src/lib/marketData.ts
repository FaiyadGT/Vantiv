// Real market data, fetched through the VANTIV API (which talks to Yahoo Finance, Twelve Data or
// Tiingo and caches the results). Components ask for symbols with useQuotes(); requests made in the
// same tick are batched into one call per range. If live data can't be loaded, symbols that have a
// built-in sample fall back to it, and the source is always reported so the UI can label it.
import { useEffect, useSyncExternalStore } from 'react'
import { findInstrument, marketStatus, series as sampleSeries, type Instrument, type Point, type Range, type Series } from './market'

export type Source = 'yahoo' | 'twelvedata' | 'tiingo' | 'sample'
export type SourcePref = 'auto' | Source
/** `asOf` is the time of the latest price (unix seconds); `fetchedAt` is when the server got it from the provider. */
export type Quote = Series & { source: Source; proxy?: string | null; name?: string | null; note?: string; asOf?: number; fetchedAt?: number }
export type Entry = { status: 'loading' | 'ok' | 'error'; data?: Quote; error?: string; at: number }

export const sourceName: Record<Source, string> = { yahoo: 'Yahoo Finance', twelvedata: 'Twelve Data', tiingo: 'Tiingo', sample: 'Sample data' }
const PREF_KEY = 'vantiv-market-source'
const TTL: Record<Range, number> = { '1D': 60_000, '1W': 300_000, '1M': 1_800_000, '3M': 3_600_000, '1Y': 3_600_000, '5Y': 6 * 3_600_000 }
const ERROR_RETRY = 30_000

const store = new Map<string, Entry>()
const listeners = new Set<() => void>()
let version = 0
const emit = () => { version++; listeners.forEach((listener) => listener()) }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const keyOf = (symbol: string, range: Range) => `${symbol}|${range}`

function readPref(): SourcePref {
  try {
    const raw = localStorage.getItem(PREF_KEY)
    const value = raw ? JSON.parse(raw) : 'auto'
    return ['auto', 'yahoo', 'twelvedata', 'tiingo', 'sample'].includes(value) ? value : 'auto'
  } catch { return 'auto' }
}
let pref: SourcePref = readPref()
export const getSourcePref = () => pref

/** Switch data source and reload everything currently on screen from it. */
export function setSourcePref(next: SourcePref) {
  pref = next
  try { localStorage.setItem(PREF_KEY, JSON.stringify(next)) } catch { /* storage blocked */ }
  const keys = [...store.keys()]
  store.clear()
  keys.forEach((key) => { const [symbol, range] = key.split('|'); queue(symbol, range as Range) })
  emit()
}

/* ---------- labels ---------- */

const etParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })
type Parts = { weekday: string; month: string; day: string; year: string; hour: string; minute: string; dayPeriod: string; dateKey: string; dow: number }
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function parts(t: number): Parts {
  const map: Record<string, string> = {}
  for (const part of etParts.formatToParts(new Date(t * 1000))) map[part.type] = part.value
  return { weekday: map.weekday, month: map.month, day: map.day, year: map.year, hour: map.hour, minute: map.minute, dayPeriod: map.dayPeriod, dateKey: `${map.year}-${map.month}-${map.day}`, dow: DOW.indexOf(map.weekday) }
}

function toPoints(range: Range, raw: [number, number][]): Point[] {
  const all = raw.map(([t]) => parts(t))
  return raw.map(([, v], i) => {
    const p = all[i], prev = i > 0 ? all[i - 1] : undefined
    const time = `${p.hour}:${p.minute} ${p.dayPeriod}`
    const date = `${p.weekday}, ${p.month} ${p.day}`
    let label: string, tick: string | undefined
    if (range === '1D') { label = time; tick = p.minute === '00' && prev ? `${p.hour} ${p.dayPeriod}` : undefined }
    else if (range === '1W') { label = `${date}, ${time}`; tick = !prev || prev.dateKey !== p.dateKey ? p.weekday : undefined }
    else if (range === '5Y') { label = `Week of ${p.month} ${p.day}, ${p.year}`; tick = prev && prev.year !== p.year ? p.year : undefined }
    else {
      label = `${date}, ${p.year}`
      if (range === '1M') tick = prev && p.dow <= prev.dow ? `${p.month} ${p.day}` : undefined
      else tick = prev && prev.month !== p.month ? p.month : undefined
    }
    return { v, label, tick, t: raw[i][0] }
  })
}

type ApiSeries = { source: Exclude<Source, 'sample'>; proxy?: string | null; name?: string | null; prev_close?: number | null; points: [number, number][]; fetched_at?: number }

function build(range: Range, raw: ApiSeries): Quote {
  const points = toPoints(range, raw.points)
  const first = range === '1D' && raw.prev_close ? raw.prev_close : points[0].v
  const last = points[points.length - 1].v
  return { points, first, last, change: last - first, pct: ((last - first) / first) * 100, up: last >= first, source: raw.source, proxy: raw.proxy, name: raw.name, asOf: raw.points[raw.points.length - 1][0], fetchedAt: raw.fetched_at }
}

function sample(symbol: string, range: Range, note?: string): Entry | undefined {
  const inst = findInstrument(symbol)
  if (!inst) return undefined
  return { status: 'ok', data: { ...sampleSeries(inst, range), source: 'sample', note }, at: Date.now() }
}

/* ---------- fetching ---------- */

const pending = new Map<Range, Set<string>>()
let scheduled = false

function queue(symbol: string, range: Range) {
  if (!pending.has(range)) pending.set(range, new Set())
  pending.get(range)!.add(symbol)
  if (!scheduled) { scheduled = true; queueMicrotask(flush) }
}

function settle(symbol: string, range: Range, entry: Entry) { store.set(keyOf(symbol, range), entry) }

function fail(symbol: string, range: Range, message: string) {
  settle(symbol, range, sample(symbol, range, message) ?? { status: 'error', error: message, at: Date.now() })
}

async function flush() {
  scheduled = false
  const batches = [...pending.entries()]
  pending.clear()
  const source = pref
  for (const [range, set] of batches) {
    const symbols = [...set]
    if (source === 'sample') { symbols.forEach((s) => fail(s, range, 'Sample data selected in Settings')); continue }
    for (let i = 0; i < symbols.length; i += 30) {
      const chunk = symbols.slice(i, i + 30)
      void fetch(`/api/market/series?symbols=${encodeURIComponent(chunk.join(','))}&range=${range}&provider=${source}`, { credentials: 'same-origin' })
        .then(async (response) => {
          if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to load live prices' : `Market data request failed (${response.status})`)
          return response.json() as Promise<{ series: Record<string, ApiSeries>; errors: Record<string, string> }>
        })
        .then((body) => {
          if (source !== pref) return // the source changed while this was in flight
          for (const symbol of chunk) {
            const raw = body.series[symbol]
            if (raw && raw.points.length > 1) settle(symbol, range, { status: 'ok', data: build(range, raw), at: Date.now() })
            else fail(symbol, range, body.errors[symbol] ?? 'No data')
          }
        })
        .catch((error: Error) => { if (source === pref) chunk.forEach((s) => fail(s, range, error.message || 'Market data unavailable')) })
        .finally(emit)
    }
  }
  emit()
}

/** Ask for fresh data where it's missing or stale. Old data stays on screen while it reloads. */
function request(symbols: string[], range: Range) {
  const now = Date.now()
  for (const symbol of symbols) {
    const entry = store.get(keyOf(symbol, range))
    if (entry?.status === 'loading') continue
    const stale = !entry || now - entry.at > (entry.status === 'error' || entry.data?.source === 'sample' ? ERROR_RETRY : TTL[range])
    if (!stale) continue
    store.set(keyOf(symbol, range), { ...(entry ?? {}), status: 'loading', at: entry?.at ?? now })
    queue(symbol, range)
  }
}

/** Quotes for the given symbols and range, refreshed while the component is mounted. */
export function useQuotes(symbols: string[], range: Range): Record<string, Entry | undefined> {
  useSyncExternalStore(subscribe, () => version)
  const key = symbols.join(',')
  useEffect(() => {
    if (!key) return
    const list = key.split(',')
    request(list, range)
    const id = setInterval(() => request(list, range), Math.min(TTL[range], 60_000))
    return () => clearInterval(id)
  }, [key, range])
  const out: Record<string, Entry | undefined> = {}
  for (const symbol of symbols) out[symbol] = store.get(keyOf(symbol, range))
  return out
}

export function useSourcePref(): [SourcePref, (next: SourcePref) => void] {
  useSyncExternalStore(subscribe, () => pref)
  return [pref, setSourcePref]
}

/* ---------- display helpers ---------- */

/** A known instrument, or a generic stock for any other ticker. */
export function instrumentFor(symbol: string, name?: string): Instrument {
  return findInstrument(symbol) ?? { symbol: symbol.toUpperCase(), name: name || symbol.toUpperCase(), last: 0, vol: 0, drift: 0, kind: 'stock' }
}

/** Indexes shown through an ETF are priced in dollars, so format them as stocks. */
export const displayInstrument = (inst: Instrument, q?: Quote) => (q?.proxy ? { ...inst, kind: 'stock' as const } : inst)

/** One line describing where the prices on screen came from. */
export function sourceSummary(entries: (Entry | undefined)[]): { live: boolean; text: string; detail?: string } | null {
  const loaded = entries.filter((e): e is Entry & { data: Quote } => Boolean(e?.data))
  if (!loaded.length) return entries.some((e) => e?.status === 'loading') ? { live: false, text: 'Loading prices…' } : null
  const sources = [...new Set(loaded.map((e) => e.data.source))]
  const live = sources.filter((s) => s !== 'sample')
  if (!live.length) {
    const reason = loaded.find((e) => e.data.note)?.data.note
    return { live: false, text: 'Sample data. Prices are illustrative, not live.', detail: reason }
  }
  const names = live.map((s) => sourceName[s]).join(' and ')
  return { live: true, text: `Prices from ${names}. May be delayed.`, detail: sources.includes('sample') ? 'Some symbols are showing sample data because live data was unavailable.' : undefined }
}

/* ---------- freshness ---------- */

export type FreshState = 'live' | 'delayed' | 'closed' | 'sample' | 'error' | 'loading'
export type Freshness = { state: FreshState; label: string; detail: string }

const etTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
const etDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' })
const etKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

/** "3:55 PM ET", with the day added when it isn't today in New York. */
export function etStamp(seconds: number, now = Date.now()) {
  const d = new Date(seconds * 1000)
  const sameDay = etKey.format(d) === etKey.format(new Date(now))
  return `${sameDay ? '' : `${etDay.format(d)}, `}${etTime.format(d)} ET`
}

export function ago(seconds: number, now = Date.now()) {
  const mins = Math.max(0, Math.round((now / 1000 - seconds) / 60))
  return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 60 * 36 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`
}

/** Prices older than this during market hours are called delayed. Free feeds are usually 15 minutes behind. */
const DELAYED_AFTER = 20 * 60

/** How current a quote is: live, delayed, from the last close, sample data, or missing. Use 1D quotes for this. */
export function freshness(entry: Entry | undefined, now = Date.now()): Freshness {
  const q = entry?.data
  if (!q) return entry?.status === 'error' ? { state: 'error', label: 'No data', detail: entry.error ?? 'Market data unavailable' }
    : { state: 'loading', label: 'Loading…', detail: '' }
  if (q.source === 'sample') return { state: 'sample', label: 'Sample data', detail: q.note ? `Not live: ${q.note}` : 'Illustrative prices, not live.' }
  const source = sourceName[q.source]
  if (!q.asOf) return { state: 'live', label: source, detail: `From ${source}.` }
  const stamp = etStamp(q.asOf, now)
  const fetched = q.fetchedAt ? ` Fetched by VANTIV ${ago(q.fetchedAt, now)}.` : ''
  if (!marketStatus(new Date(now)).open) return { state: 'closed', label: `At close · ${stamp}`, detail: `Last price ${stamp} from ${source}. The market is closed.${fetched}` }
  const age = now / 1000 - q.asOf
  if (age > DELAYED_AFTER) return { state: 'delayed', label: `Delayed · ${stamp}`, detail: `Last price ${stamp} (${ago(q.asOf, now)}) from ${source}. The provider may be delayed or rate-limited.${fetched}` }
  return { state: 'live', label: `As of ${stamp}`, detail: `Last price ${stamp} from ${source}. Free feeds can lag by up to 15 minutes.${fetched}` }
}

/** Counts of what's on screen right now, by source and state, for the data status panel. */
export function storeSummary(now = Date.now()) {
  const counts: Record<FreshState, number> = { live: 0, delayed: 0, closed: 0, sample: 0, error: 0, loading: 0 }
  const bySource: Partial<Record<Source, number>> = {}
  for (const [key, entry] of store) {
    if (!key.endsWith('|1D')) continue
    counts[freshness(entry, now).state]++
    if (entry.data) bySource[entry.data.source] = (bySource[entry.data.source] ?? 0) + 1
  }
  return { counts, bySource }
}

export function useStoreVersion() { return useSyncExternalStore(subscribe, () => version) }
