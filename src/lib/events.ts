import { useEffect, useState } from 'react'
import { api } from './paper'

export type MarketEvents = {
  symbol: string
  earnings: { date: string; end: string | null; estimated: boolean } | null
  last_earnings: string | null
  ex_dividend: string | null; ex_dividend_upcoming: boolean; dividend_date: string | null
  dividend_rate: number | null; dividend_yield: number | null
  last_dividend: { date: string; amount: number } | null
  source: string; fetched_at: number
}

// Shared across pages for the session; the server caches for six hours too.
const cache = new Map<string, { at: number; value: MarketEvents | null; error?: string }>()
const TTL = 30 * 60 * 1000

/** Upcoming earnings and dividend dates for some symbols. */
export function useEvents(symbols: string[]) {
  const key = [...new Set(symbols)].sort().join(',')
  const [, bump] = useState(0)
  useEffect(() => {
    const need = key.split(',').filter((s) => s && !(cache.get(s) && Date.now() - cache.get(s)!.at < TTL))
    if (!need.length) return
    let live = true
    for (let i = 0; i < need.length; i += 20) {
      const chunk = need.slice(i, i + 20)
      api<{ events: Record<string, MarketEvents>; errors: Record<string, string> }>(`/events?symbols=${chunk.join(',')}`, undefined, '/api/market')
        .then((r) => { for (const s of chunk) cache.set(s, { at: Date.now(), value: r.events[s] ?? null, error: r.errors[s] }) })
        .catch((e) => { for (const s of chunk) cache.set(s, { at: Date.now(), value: null, error: (e as Error).message }) })
        .finally(() => { if (live) bump((n) => n + 1) })
    }
    return () => { live = false }
  }, [key])
  const out: Record<string, { value: MarketEvents | null; error?: string; loading: boolean }> = {}
  for (const s of key.split(',').filter(Boolean)) { const hit = cache.get(s); out[s] = { value: hit?.value ?? null, error: hit?.error, loading: !hit } }
  return out
}

/** Whole days from today (New York) to an ISO date. */
export function daysUntil(iso: string) {
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }))
  today.setHours(0, 0, 0, 0)
  return Math.round((new Date(`${iso}T00:00:00`).getTime() - today.getTime()) / 86_400_000)
}

export const shortDate = (iso: string, year = false) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
export const fetchedLabel = (seconds: number) => new Date(seconds * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

/** "in 5 days", "tomorrow", "today". */
export function relDays(n: number) {
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`
}

/** A short warning when earnings fall within the next `days`, for order tickets and positions. */
export function earningsSoon(ev: MarketEvents | null | undefined, days = 14) {
  if (!ev?.earnings) return null
  const n = daysUntil(ev.earnings.date)
  return n >= 0 && n <= days ? { days: n, date: ev.earnings.date, estimated: ev.earnings.estimated } : null
}
