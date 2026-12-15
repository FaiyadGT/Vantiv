// Sample market data. Everything here is generated deterministically from a seed
// so the numbers are stable within a day but still look like real price action.
// None of it is live: the UI labels it as sample data everywhere it is shown.

export type Range = '1D' | '1W' | '1M' | '3M' | '1Y' | '5Y'
export const ranges: Range[] = ['1D', '1W', '1M', '3M', '1Y', '5Y']
export const rangeLabel: Record<Range, string> = {
  '1D': 'today', '1W': 'past week', '1M': 'past month', '3M': 'past 3 months', '1Y': 'past year', '5Y': 'past 5 years',
}

export type Instrument = { symbol: string; name: string; last: number; vol: number; drift: number; kind: 'index' | 'stock' }
/** One price. `t` (unix seconds) is set for live data so trades can be placed on the chart. */
export type Point = { v: number; label: string; tick?: string; t?: number }
export type Series = { points: Point[]; first: number; last: number; change: number; pct: number; up: boolean }

const stock = (symbol: string, name: string, last: number, vol: number, drift: number): Instrument => ({ symbol, name, last, vol, drift, kind: 'stock' })

export const indices: Instrument[] = [
  { symbol: 'SPX', name: 'S&P 500', last: 5842.47, vol: 0.009, drift: 0.0004, kind: 'index' },
  { symbol: 'COMP', name: 'Nasdaq Composite', last: 18847.28, vol: 0.012, drift: 0.0005, kind: 'index' },
  { symbol: 'DJI', name: 'Dow Jones', last: 42544.22, vol: 0.008, drift: 0.0003, kind: 'index' },
  { symbol: 'VIX', name: 'Volatility Index', last: 18.42, vol: 0.05, drift: 0, kind: 'index' },
]

export const stocks: Instrument[] = [
  stock('NVDA', 'NVIDIA Corporation', 142.87, 0.028, 0.0015),
  stock('AAPL', 'Apple Inc.', 247.04, 0.015, 0.0006),
  stock('MSFT', 'Microsoft Corporation', 425.22, 0.014, 0.0006),
  stock('AMZN', 'Amazon.com, Inc.', 222.11, 0.019, 0.0007),
  stock('TSLA', 'Tesla, Inc.', 338.23, 0.035, 0.0008),
  stock('GOOGL', 'Alphabet Inc.', 176.42, 0.018, 0.0006),
  stock('META', 'Meta Platforms, Inc.', 585.25, 0.022, 0.0009),
  stock('AMD', 'Advanced Micro Devices', 138.51, 0.03, 0.0005),
  stock('JPM', 'JPMorgan Chase & Co.', 238.92, 0.013, 0.0005),
  stock('V', 'Visa Inc.', 312.64, 0.011, 0.0004),
  stock('NFLX', 'Netflix, Inc.', 881.4, 0.022, 0.0008),
  stock('COST', 'Costco Wholesale', 912.18, 0.011, 0.0006),
  stock('SPY', 'SPDR S&P 500 ETF Trust', 584.1, 0.009, 0.0004),
  stock('QQQ', 'Invesco QQQ Trust', 512.33, 0.012, 0.0005),
]

const bySymbol = new Map([...indices, ...stocks].map((item) => [item.symbol, item]))
export const findInstrument = (symbol: string) => bySymbol.get(symbol.toUpperCase())
export const defaultWatchlist = ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'TSLA']

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gaussian(next: () => number) {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
}

/** The most recent weekday, at local midnight. */
function lastSession() {
  const day = new Date()
  day.setHours(0, 0, 0, 0)
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() - 1)
  return day
}

function sessionsBack(count: number) {
  const days: Date[] = []
  const day = lastSession()
  while (days.length < count) {
    if (day.getDay() !== 0 && day.getDay() !== 6) days.unshift(new Date(day))
    day.setDate(day.getDate() - 1)
  }
  return days
}

const fmtDate = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', opts)
const clock = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = minutes % 60
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** Labels for each point, plus the step size in trading days. */
function timeline(range: Range): { labels: Point[]; stepDays: number } {
  const open = 9 * 60 + 30
  if (range === '1D') {
    const labels = Array.from({ length: 79 }, (_, i) => {
      const minutes = open + i * 5
      return { v: 0, label: clock(minutes), tick: minutes % 60 === 0 ? clock(minutes).replace(':00', '') : undefined }
    })
    return { labels, stepDays: 1 / 78 }
  }
  if (range === '1W') {
    const labels = sessionsBack(5).flatMap((day) => Array.from({ length: 13 }, (_, i) => ({
      v: 0,
      label: `${fmtDate(day, { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(open + i * 30)}`,
      tick: i === 0 ? fmtDate(day, { weekday: 'short' }) : undefined,
    })))
    return { labels, stepDays: 1 / 13 }
  }
  if (range === '5Y') {
    const end = lastSession()
    const labels = Array.from({ length: 261 }, (_, i) => {
      const d = new Date(end); d.setDate(d.getDate() - (260 - i) * 7)
      const prev = new Date(d); prev.setDate(prev.getDate() - 7)
      return { v: 0, label: `Week of ${fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' })}`, tick: prev.getFullYear() !== d.getFullYear() ? String(d.getFullYear()) : undefined }
    })
    return { labels, stepDays: 5 }
  }
  const count = range === '1M' ? 22 : range === '3M' ? 63 : 252
  const days = sessionsBack(count)
  const labels = days.map((day, i) => {
    const prev = days[i - 1]
    let tick: string | undefined
    if (range === '1M') tick = day.getDay() === 1 ? fmtDate(day, { month: 'short', day: 'numeric' }) : undefined
    else if (!prev || prev.getMonth() !== day.getMonth()) tick = fmtDate(day, { month: 'short' })
    if (range === '1Y' && i === 0) tick = undefined
    return { v: 0, label: fmtDate(day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), tick }
  })
  return { labels, stepDays: 1 }
}

const cache = new Map<string, Series>()

export function series(instrument: Instrument, range: Range): Series {
  const key = `${instrument.symbol}:${range}:${lastSession().toDateString()}`
  const hit = cache.get(key)
  if (hit) return hit
  const next = random(hash(key))
  const { labels, stepDays } = timeline(range)
  const sigma = instrument.vol * Math.sqrt(stepDays)
  const mu = instrument.drift * stepDays
  const values = new Array<number>(labels.length)
  values[values.length - 1] = instrument.last
  // Walk backwards from the latest price so every range ends on the same value.
  for (let i = values.length - 1; i > 0; i--) values[i - 1] = values[i] / (1 + mu + sigma * gaussian(next))
  const points = labels.map((point, i) => ({ ...point, v: values[i] }))
  const first = values[0], last = values[values.length - 1]
  const result = { points, first, last, change: last - first, pct: ((last - first) / first) * 100, up: last >= first }
  cache.set(key, result)
  return result
}

export const quote = (instrument: Instrument) => series(instrument, '1D')

const number = (value: number, digits = 2) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const fmtPrice = (instrument: Instrument, value: number) => (instrument.kind === 'stock' ? '$' : '') + number(value)
export const fmtPct = (pct: number) => `${pct >= 0 ? '+' : '−'}${number(Math.abs(pct))}%`
export const fmtChange = (instrument: Instrument, change: number) => `${change >= 0 ? '+' : '−'}${instrument.kind === 'stock' ? '$' : ''}${number(Math.abs(change))}`

/** Regular US equity session status. Exchange holidays are not accounted for. */
export function marketStatus(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const weekday = get('weekday')
  const minutes = Number(get('hour')) * 60 + Number(get('minute'))
  const weekend = weekday === 'Sat' || weekday === 'Sun'
  if (!weekend && minutes >= 570 && minutes < 960) return { open: true, label: 'Market open', detail: 'Closes 4:00 PM ET' }
  if (!weekend && minutes < 570) return { open: false, label: 'Pre-market', detail: 'Opens 9:30 AM ET' }
  return { open: false, label: 'Market closed', detail: weekend || weekday === 'Fri' ? 'Opens Monday 9:30 AM ET' : 'Opens 9:30 AM ET' }
}
