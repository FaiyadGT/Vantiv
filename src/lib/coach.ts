import { useCallback, useEffect, useState } from 'react'
import { api } from './paper'

export type Evidence = { label: string; value: string }
export type Correction = { reason: string; reason_label: string; note: string; created_at: string }
export type Flag = { code: string; label: string; detail: string; severity: 'high' | 'medium' | 'low'; rule?: string; evidence?: Evidence[]; correction?: Correction }
export type TradeReview = {
  order_id: number; symbol: string; qty: number; entry: number; exit: number; pnl: number; pnl_pct_account: number
  r_multiple: number | null; opened_at: string; closed_at: string; held_seconds: number | null; position_pct: number; equity: number
  plan: { setup: string; thesis: string; stop: number | null; target: number | null; confidence: number | null; exit_reason: string; exit_type: string }
  self_review: { review: string; mistakes: string[]; grade: number | null }
  flags: Flag[]; positives: string[]; corrected?: Flag[]
}
export type Pattern = { code: string; label: string; count: number; cost: number; share: number }
export type Recommendation = { lesson_id: string; reason: string; codes: string[]; priority: number }
export type Coach = {
  trades: TradeReview[]; patterns: Pattern[]; recommendations: Recommendation[]
  nudges: { shown: number; reconsidered: number }
  correction_reasons?: Record<string, string>
}
export type Nudge = { code: string; title: string; message: string; cooldown: number; lesson: string | null }
export type CheckInput = { symbol: string; side: 'buy' | 'sell'; qty: number; order_type: 'market' | 'limit' | 'stop'; limit_price: number | null; stop_price: number | null }

const coachApi = <T,>(path: string, init?: RequestInit) => api<T>(path, init, '/api/coach')

export const loadCoach = () => coachApi<Coach>('')
export const checkOrder = (input: CheckInput) => coachApi<{ nudges: Nudge[]; cooldown: number }>('/check', { method: 'POST', body: JSON.stringify(input) })
export const correctFlag = (orderId: number, code: string, reason: string, note: string) =>
  coachApi<unknown>('/corrections', { method: 'POST', body: JSON.stringify({ order_id: orderId, code, reason, note }) })
export const undoCorrection = (orderId: number, code: string) => coachApi<null>(`/corrections/${orderId}/${code}`, { method: 'DELETE' })
export const recordNudge = (codes: string[], symbol: string, action: 'proceeded' | 'cancelled') =>
  coachApi<null>('/events', { method: 'POST', body: JSON.stringify({ codes, symbol, action }) }).catch(() => null)

/** The coach's view of the account; `refresh` after trades or journal edits. */
export function useCoach(enabled = true) {
  const [coach, setCoach] = useState<Coach | null>(null)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try { setCoach(await loadCoach()); setError('') } catch (err) { setError((err as Error).message) }
  }, [])
  useEffect(() => { if (enabled) void refresh() }, [enabled, refresh])
  return { coach, error, refresh, setCoach }
}
