import type { Point } from './market'
import type { Range } from './market'

/** Simple moving average; null until there are enough points. */
export function sma(values: number[], period: number): (number | null)[] {
  let sum = 0
  return values.map((v, i) => {
    sum += v
    if (i >= period) sum -= values[i - period]
    return i >= period - 1 ? sum / period : null
  })
}

/** Wilder's relative strength index for the latest point, or null if there isn't enough history. */
export function rsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null
  let gain = 0, loss = 0
  for (let i = 1; i <= period; i++) { const d = values[i] - values[i - 1]; if (d > 0) gain += d; else loss -= d }
  gain /= period; loss /= period
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1]
    gain = (gain * (period - 1) + Math.max(d, 0)) / period
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period
  }
  if (loss === 0) return gain === 0 ? 50 : 100
  return 100 - 100 / (1 + gain / loss)
}

/** What one bar is on each range, so averages are labelled "20-day" rather than "20-bar". */
export const barUnit: Record<Range, string> = { '1D': '5-min', '1W': '30-min', '1M': 'day', '3M': 'day', '1Y': 'day', '5Y': 'week' }

export type Overlay = { name: string; values: (number | null)[] }

/** 20- and 50-period moving averages where the range has enough bars to show them. */
export function movingAverages(points: Point[], range: Range): Overlay[] {
  const values = points.map((p) => p.v)
  const unit = barUnit[range]
  return [20, 50].filter((n) => values.length >= n + 5).map((n) => ({ name: `${n}-${unit} avg`, values: sma(values, n) }))
}

export function rsiNote(value: number) {
  return value >= 70 ? 'above 70: often read as overbought' : value <= 30 ? 'below 30: often read as oversold' : 'between 30 and 70: neutral'
}
