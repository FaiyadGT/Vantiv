import { api } from './paper'

export type ReplayBar = { i: number; t: number | null; v: number; after: boolean }
export type ReplayTrade = { bar: number; day: number; side: 'buy' | 'sell'; qty: number; price: number; date: string | null; note: string; pnl: number | null }
export type ReplayResult = {
  final_equity: number; pnl: number; pnl_pct: number; hold_pct: number; max_drawdown_pct: number; days: number; trades: number
  wins: number; losses: number; open_qty: number; symbol: string; start_date: string; end_date: string; exposure_pct: number
}
export type Replay = {
  id: number; status: 'active' | 'finished' | 'abandoned'; blind: boolean; symbol: string | null; bars: ReplayBar[]
  start: number; cursor: number; day: number; max_days: number; date: string | null; price: number
  cash: number; starting_cash: number; qty: number; avg_cost: number | null; equity: number; trades: ReplayTrade[]; result: ReplayResult | null
}
export type ReplaySummary = { id: number; symbol: string; blind: boolean; pnl_pct: number | null; hold_pct: number | null; days: number | null; trades: number | null; start_date: string | null; end_date: string | null }
export type ReplayOverview = { active: Replay | null; history: ReplaySummary[]; cash_choices: number[]; max_days: number }

const base = '/api/replay'
export const loadReplays = () => api<ReplayOverview>('', undefined, base)
export const startReplay = (body: { symbol?: string; blind: boolean; cash: number }) => api<Replay>('', { method: 'POST', body: JSON.stringify(body) }, base)
export const stepReplay = (id: number, count: number) => api<Replay>(`/${id}/step`, { method: 'POST', body: JSON.stringify({ count }) }, base)
export const tradeReplay = (id: number, side: 'buy' | 'sell', qty: number, note: string) => api<Replay>(`/${id}/trade`, { method: 'POST', body: JSON.stringify({ side, qty, note }) }, base)
export const finishReplay = (id: number) => api<Replay>(`/${id}/finish`, { method: 'POST' }, base)
