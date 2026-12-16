import { api } from './paper'

export type Kind = 'call' | 'put'
export type OptQuote = { mid: number; bid: number; ask: number; delta: number; gamma: number; theta: number; vega: number }
export type ChainRow = { strike: number; call: OptQuote; put: OptQuote }
export type Chain = { symbol: string; underlying: number; source: string; volatility: number; rate: number; expiries: string[]; expiry: string; days_left: number; rows: ChainRow[]; note: string; contract: number }
export type OptPosition = {
  symbol: string; kind: Kind; strike: number; expiry: string; qty: number; avg_price: number; underlying: number | null; quote: OptQuote | null
  value: number; cost: number; unrealized: number; days_left: number; breakeven: number; stale: boolean; note?: string | null
}
export type OptOrder = { id: number; symbol: string; kind: Kind; strike: number; expiry: string; side: 'buy' | 'sell' | 'expire'; qty: number; price: number; underlying: number | null; iv: number | null; realized_pnl: number | null; thesis: string; created_at: string }
export type Settled = { symbol: string; kind: Kind; strike: number; expiry: string; qty: number; value: number; pnl: number; close: number }
export type OptState = {
  account: { cash: number; starting_cash: number; positions_value: number; equity: number; total_pnl: number; realized: number; resets: number }
  positions: OptPosition[]; orders: OptOrder[]; settled: Settled[]; cash_choices: number[]; note: string; rate: number
}
export type OptOrderInput = { symbol: string; kind: Kind; strike: number; expiry: string; side: 'buy' | 'sell'; qty: number; thesis?: string }

const base = '/api/options'
export const loadOptions = () => api<OptState>('', undefined, base)
export const loadChain = (symbol: string, expiry?: string) => api<Chain>(`/chain?symbol=${encodeURIComponent(symbol)}${expiry ? `&expiry=${expiry}` : ''}`, undefined, base)
export const placeOption = (o: OptOrderInput) => api<OptState & { order: OptOrder }>('/orders', { method: 'POST', body: JSON.stringify(o) }, base)
export const resetOptions = (starting_cash: number) => api<OptState>('/reset', { method: 'POST', body: JSON.stringify({ starting_cash }) }, base)

export const CONTRACT = 100

// Standard normal CDF (Abramowitz and Stegun 7.1.26), accurate to about 1e-7: plenty for a drawing.
function cdf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2)
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

/** Estimated option price per share, matching the server's model. */
export function bsPrice(kind: Kind, S: number, K: number, years: number, sigma: number, r: number) {
  const intrinsic = kind === 'call' ? Math.max(0, S - K) : Math.max(0, K - S)
  if (years <= 0 || sigma <= 0 || S <= 0) return intrinsic
  const st = sigma * Math.sqrt(years)
  const d1 = (Math.log(S / K) + (r + sigma * sigma / 2) * years) / st
  const d2 = d1 - st
  const disc = Math.exp(-r * years)
  const price = kind === 'call' ? S * cdf(d1) - K * disc * cdf(d2) : K * disc * cdf(-d2) - S * cdf(-d1)
  return Math.max(price, intrinsic)
}

export const contractLabel = (o: { symbol: string; kind: Kind; strike: number; expiry: string }) =>
  `${o.symbol} ${new Date(`${o.expiry}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} $${o.strike % 1 ? o.strike.toFixed(2) : o.strike} ${o.kind}`
