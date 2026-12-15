// In-app price alerts. The server checks them against live prices each time the app asks (about once a minute).
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './paper'

export const parseUtc = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)

export type AlertKind = 'price_above' | 'price_below' | 'move_up' | 'move_down' | 'rsi_above' | 'rsi_below' | 'above_sma50' | 'below_sma50'
export type PriceAlert = {
  id: number; symbol: string; kind: AlertKind; value: number | null; active: boolean; triggered_at: string | null
  triggered_price: number | null; message: string; seen: boolean; created_at: string
}
export type AlertQuote = { price: number; pct: number; rsi: number | null; sma50: number | null; as_of: number }
type AlertsResponse = { alerts: PriceAlert[]; unseen: number; quotes: Record<string, AlertQuote> }

export const alertKinds: { kind: AlertKind; label: string; unit: 'price' | 'pct' | 'rsi' | null; group: string }[] = [
  { kind: 'price_above', label: 'Price rises to', unit: 'price', group: 'Price' },
  { kind: 'price_below', label: 'Price falls to', unit: 'price', group: 'Price' },
  { kind: 'move_up', label: 'Up today by at least', unit: 'pct', group: 'Daily move' },
  { kind: 'move_down', label: 'Down today by at least', unit: 'pct', group: 'Daily move' },
  { kind: 'rsi_above', label: 'RSI(14) rises to', unit: 'rsi', group: 'Indicator' },
  { kind: 'rsi_below', label: 'RSI(14) falls to', unit: 'rsi', group: 'Indicator' },
  { kind: 'above_sma50', label: 'Price is above its 50-day average', unit: null, group: 'Indicator' },
  { kind: 'below_sma50', label: 'Price is below its 50-day average', unit: null, group: 'Indicator' },
]

export function describeAlert(a: Pick<PriceAlert, 'symbol' | 'kind' | 'value'>) {
  const k = alertKinds.find((x) => x.kind === a.kind)
  if (!k) return a.symbol
  const v = a.value ?? 0
  const amount = k.unit === 'price' ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : k.unit === 'pct' ? `${v}%` : k.unit === 'rsi' ? String(v) : ''
  return `${a.symbol}: ${k.label.charAt(0).toLowerCase()}${k.label.slice(1)}${amount ? ` ${amount}` : ''}`
}

const alertsApi = <T,>(path: string, init?: RequestInit) => api<T>(path, init, '/api/alerts')

/** The user's alerts, checked on load and every minute. Calls `onFired` once for each alert that newly triggers. */
export function useAlerts(enabled: boolean, onFired?: (alert: PriceAlert) => void) {
  const [data, setData] = useState<AlertsResponse | null>(null)
  const [error, setError] = useState('')
  const announced = useRef<Set<number> | null>(null)
  const fired = useRef(onFired)
  fired.current = onFired

  const take = useCallback((next: AlertsResponse) => {
    // The first load only records what's already unseen; after that, each new trigger is announced once.
    const fresh = next.alerts.filter((a) => !a.seen)
    // On the first load, alerts that fired in the last two minutes (usually by this very check) are announced too.
    const recent = (a: PriceAlert) => a.triggered_at !== null && Date.now() - +parseUtc(a.triggered_at) < 120_000
    for (const a of fresh) if (announced.current ? !announced.current.has(a.id) : recent(a)) fired.current?.(a)
    announced.current = new Set(fresh.map((a) => a.id))
    setData(next)
  }, [])

  const refresh = useCallback(async () => {
    try { take(await alertsApi<AlertsResponse>('')); setError('') } catch (err) { setError((err as Error).message) }
  }, [take])

  useEffect(() => {
    if (!enabled) { setData(null); announced.current = null; return }
    void refresh()
    const id = setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 60_000)
    return () => clearInterval(id)
  }, [enabled, refresh])

  const create = useCallback(async (input: { symbol: string; kind: AlertKind; value: number | null }) => {
    await alertsApi<PriceAlert>('', { method: 'POST', body: JSON.stringify(input) })
    await refresh()
  }, [refresh])
  const remove = useCallback(async (id: number) => {
    await alertsApi<null>(`/${id}`, { method: 'DELETE' })
    setData((d) => (d ? { ...d, alerts: d.alerts.filter((a) => a.id !== id) } : d))
  }, [])
  const rearm = useCallback(async (id: number) => { await alertsApi<PriceAlert>(`/${id}/rearm`, { method: 'POST' }); await refresh() }, [refresh])
  const markSeen = useCallback(async () => {
    await alertsApi<null>('/seen', { method: 'POST' }).catch(() => null)
    setData((d) => (d ? { ...d, unseen: 0, alerts: d.alerts.map((a) => ({ ...a, seen: true })) } : d))
    if (announced.current) announced.current.clear()
  }, [])

  return { alerts: data?.alerts ?? null, unseen: data?.unseen ?? 0, quotes: data?.quotes ?? {}, error, refresh, create, remove, rearm, markSeen }
}
export type Alerts = ReturnType<typeof useAlerts>
