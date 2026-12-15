import { api } from './paper'

export type ReportSummary = { id: number; kind: 'journal' | 'challenge'; title: string; created_at: string; expires_at: string; views: number; expired: boolean }
export type ReportInput = { kind: 'journal' | 'challenge'; start?: string; end?: string; run_id?: number; title?: string; include_notes: boolean; include_name: boolean; days_valid: number }

export type ReportTrade = {
  date: string | null; symbol: string; side: 'buy' | 'sell'; qty: number; price: number | null; order_type: string
  realized_pnl: number | null; setup: string; stop: number | null; target: number | null; confidence: number | null
  mistakes: string[]; grade: number | null; reviewed: boolean; thesis: string | null; review: string | null
}
export type ChallengeTrade = { id: number; symbol: string; side: 'buy' | 'sell'; qty: number; price: number | null; value: number; setup: string; thesis: string | null; stop: number | null; target: number | null; risk: number | null; risk_pct: number | null; rr: number | null; filled_at: string | null }
export type SharedReport = {
  kind: 'journal' | 'challenge'; title: string; author: string | null; notes_included: boolean; created_at: string; expires_at: string
  period?: { start: string; end: string }
  stats?: { fills: number; entries: number; closed: number; wins: number; losses: number; win_rate: number | null; realized: number; planned_pct: number | null; stop_pct: number | null; reviewed_pct: number | null }
  trades?: ReportTrade[]
  coach?: { symbol: string; closed_at: string | null; pnl: number; flags: { label: string; detail: string; severity: string }[]; corrected: { label: string; reason: string }[]; positives: string[] }[]
  challenge?: { title: string; level: string; brief: string; started_at: string | null; ended_at: string | null }
  review?: { checks: { label: string; done: boolean; detail: string }[]; done: number; total: number; complete: boolean; trades: ChallengeTrade[]; equity: number; cash_pct: number; weights: Record<string, number> }
}

export const listReports = () => api<{ reports: ReportSummary[]; limit: number }>('', undefined, '/api/reports')
export const createReport = (input: ReportInput) => api<ReportSummary & { token: string }>('', { method: 'POST', body: JSON.stringify(input) }, '/api/reports')
export const deleteReport = (id: number) => api<null>(`/${id}`, { method: 'DELETE' }, '/api/reports')
export const loadShared = (token: string) => api<SharedReport>(`/shared/${encodeURIComponent(token)}`, undefined, '/api/reports')
export const reportUrl = (token: string) => `${window.location.origin}${window.location.pathname}#/report/${token}`
