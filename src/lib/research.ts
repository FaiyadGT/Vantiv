import { api } from './paper'

export type Fundamentals = {
  symbol: string; name: string; type: string | null; exchange: string | null; currency: string | null
  sector: string | null; industry: string | null; employees: number | null; website: string | null; country: string | null; summary: string
  price: number | null; market_cap: number | null; pe: number | null; forward_pe: number | null; peg: number | null; price_to_sales: number | null; price_to_book: number | null
  eps: number | null; dividend_yield: number | null; payout_ratio: number | null; beta: number | null; week52_high: number | null; week52_low: number | null
  revenue: number | null; revenue_growth: number | null; earnings_growth: number | null; gross_margin: number | null; operating_margin: number | null; profit_margin: number | null
  roe: number | null; debt_to_equity: number | null; current_ratio: number | null; free_cash_flow: number | null; total_cash: number | null; total_debt: number | null
  expense_ratio: number | null; total_assets: number | null; source: string; fetched_at: number
}
export type ResearchNote = { symbol: string; answers: Record<string, string>; verdict: string; updated_at: string | null; answered: number; total: number }

export const loadFundamentals = (symbol: string) => api<Fundamentals>(`/fundamentals?symbol=${encodeURIComponent(symbol)}`, undefined, '/api/market')
export const listResearch = () => api<{ notes: ResearchNote[] }>('', undefined, '/api/research')
export const loadResearch = (symbol: string) => api<ResearchNote>(`/${encodeURIComponent(symbol)}`, undefined, '/api/research')
export const saveResearch = (symbol: string, answers: Record<string, string>, verdict: string) =>
  api<ResearchNote>(`/${encodeURIComponent(symbol)}`, { method: 'PUT', body: JSON.stringify({ answers, verdict }) }, '/api/research')

export const checklist: { id: string; q: string; hint: string }[] = [
  { id: 'business', q: 'What does the company sell, and how does it make money?', hint: 'If you can’t explain it in two sentences, start with the business description and the latest annual report (10-K).' },
  { id: 'customers', q: 'Who are its customers, and why do they keep buying?', hint: 'Consumers or businesses? One-off purchases or subscriptions? Is it reliant on a few big customers?' },
  { id: 'competition', q: 'Who are the main competitors?', hint: 'Name two or three. How does this company’s size, price and growth compare with theirs?' },
  { id: 'advantage', q: 'What protects it from competition?', hint: 'A brand, network effects, patents, low costs, high switching costs? Or nothing in particular?' },
  { id: 'growth', q: 'Is revenue growing, and is the business profitable?', hint: 'Look at revenue growth and margins in the key numbers. Rising sales with shrinking margins is worth questioning.' },
  { id: 'risks', q: 'What could go badly wrong?', hint: 'Debt, competition, regulation, one key product, customers or a key person. The 10-K lists “risk factors”.' },
  { id: 'valuation', q: 'Does the price look reasonable for what you get?', hint: 'Compare the P/E or price-to-sales with similar companies and with its own history, not with a single rule of thumb.' },
  { id: 'sell_if', q: 'What would make you change your mind or sell?', hint: 'Write it now, before you own it: e.g. “two quarters of falling revenue” or “the price falls below my stop”.' },
]
export const verdicts: { id: string; label: string }[] = [
  { id: 'research', label: 'Keep researching' }, { id: 'watch', label: 'Watch for a better price' }, { id: 'own', label: 'Would own (practice)' }, { id: 'pass', label: 'Pass for now' },
]
