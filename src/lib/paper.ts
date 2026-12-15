// Paper trading and the trade journal: types, labels and API calls.
import { useCallback, useEffect, useState } from 'react'

export type Side = 'buy' | 'sell'
export type OrderType = 'market' | 'limit' | 'stop'
export type OrderStatus = 'pending' | 'filled' | 'cancelled' | 'rejected'

export type Order = {
  id: number; symbol: string; side: Side; qty: number; order_type: OrderType; limit_price: number | null
  status: OrderStatus; status_note: string; fill_price: number | null; price_source: string
  realized_pnl: number | null; avg_cost: number | null; created_at: string; filled_at: string | null
  setup: string; thesis: string; stop_price: number | null; target_price: number | null; confidence: number | null
  review: string; mistakes: string[]; grade: number | null; reviewed_at: string | null
  current_account?: boolean
}
export type Position = {
  symbol: string; qty: number; avg_cost: number; last: number; market_value: number; unrealized_pnl: number
  unrealized_pct: number; day_change_pct: number | null; source: string | null; stale: boolean; note?: string | null
}
export type Account = {
  cash: number; starting_cash: number; positions_value: number; equity: number; total_pnl: number; total_pnl_pct: number
  day_pnl: number; resets: number; created_at: string; reset_at: string | null
}
export type PaperState = { account: Account; positions: Position[]; orders: Order[]; setups: string[]; mistakes: string[]; cash_choices: number[] }
export type OrderInput = {
  symbol: string; side: Side; qty: number; order_type: OrderType; limit_price?: number | null
  setup?: string; thesis?: string; stop_price?: number | null; target_price?: number | null; confidence?: number | null
}
export type JournalInput = Pick<Order, 'setup' | 'thesis' | 'stop_price' | 'target_price' | 'confidence' | 'review' | 'mistakes' | 'grade'>

export const setupLabel: Record<string, string> = {
  breakout: 'Breakout', pullback: 'Pullback', trend: 'Trend following', reversal: 'Reversal', earnings: 'Earnings',
  news: 'News', value: 'Value', dividend: 'Dividend', 'long-term': 'Long-term hold', other: 'Other',
}
export const mistakeLabel: Record<string, string> = {
  'no-plan': 'No plan', 'chased-entry': 'Chased the entry', 'no-stop': 'No stop', 'ignored-stop': 'Ignored my stop',
  oversized: 'Position too big', 'exited-early': 'Exited too early', 'held-loser': 'Held a loser too long',
  fomo: 'FOMO', 'revenge-trade': 'Revenge trade', overtraded: 'Overtraded',
}

export const usd = (value: number, digits = 2) => `${value < 0 ? '−' : ''}$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
export const signedUsd = (raw: number) => { const value = Math.round(raw * 100) / 100; return `${value > 0 ? '+' : value < 0 ? '−' : ''}$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
export const signedPct = (value: number) => { const v = Math.round(value * 100) / 100; return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%` }

export async function api<T>(path: string, init?: RequestInit, base = '/api/paper'): Promise<T> {
  const response = await fetch(`${base}${path}`, { credentials: 'same-origin', ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    const message = typeof detail === 'string' ? detail
      : Array.isArray(detail) ? detail.map((d: { msg?: string }) => (d.msg ?? '').replace(/^Value error, /, '')).join(' ')
      : response.status >= 500 ? 'The server had a problem. Try again in a moment.' : 'Something went wrong. Try again.'
    throw new Error(message)
  }
  return (response.status === 204 ? null : data) as T
}

/** The signed-in user's paper account. Reloads on demand and every minute while open. */
export function usePaper() {
  const [state, setState] = useState<PaperState | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setState(await api<PaperState>('')); setError('') } catch (err) { setError((err as Error).message) } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    void refresh()
    const id = setInterval(() => void refresh(), 60_000)
    return () => clearInterval(id)
  }, [refresh])

  const placeOrder = useCallback(async (order: OrderInput) => {
    const result = await api<PaperState & { order: Order }>('/orders', { method: 'POST', body: JSON.stringify(order) })
    setState(result)
    return result.order
  }, [])
  const cancelOrder = useCallback(async (id: number) => { setState(await api<PaperState>(`/orders/${id}/cancel`, { method: 'POST' })) }, [])
  const reset = useCallback(async (startingCash: number) => {
    setState(await api<PaperState>('/reset', { method: 'POST', body: JSON.stringify({ starting_cash: startingCash }) }))
  }, [])
  const saveJournal = useCallback(async (id: number, entry: JournalInput) => {
    const order = await api<Order>(`/orders/${id}/journal`, { method: 'PATCH', body: JSON.stringify(entry) })
    setState((s) => (s ? { ...s, orders: s.orders.map((o) => (o.id === id ? order : o)) } : s))
    return order
  }, [])

  return { state, error, loading, refresh, placeOrder, cancelOrder, reset, saveJournal }
}

export async function loadJournal() {
  return api<{ trades: Order[]; setups: string[]; mistakes: string[] }>('/journal')
}
export async function saveJournalEntry(id: number, entry: JournalInput) {
  return api<Order>(`/orders/${id}/journal`, { method: 'PATCH', body: JSON.stringify(entry) })
}

/** Risk and reward per share for a planned trade, in R multiples. */
export function riskReward(side: Side, entry: number | null, stop: number | null, target: number | null) {
  if (!entry || !stop) return null
  const risk = side === 'buy' ? entry - stop : stop - entry
  if (risk <= 0) return { invalid: true as const }
  const reward = target ? (side === 'buy' ? target - entry : entry - target) : null
  return { invalid: false as const, risk, reward, ratio: reward !== null && reward > 0 ? reward / risk : null }
}
