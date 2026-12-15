// When each lesson was last updated, and for lessons about rules, taxes and fees that change, what to re-check.
// Lessons on time-sensitive topics are due for review every 6 months; the rest every 2 years.
// Update `updated` whenever a lesson is checked against its sources.
export type Review = { updated: string; changes?: string }

const DEFAULT: Review = { updated: '2026-12-15' }

const reviews: Record<string, Review> = {
  'capital-gains': { updated: '2026-12-15', changes: 'U.S. tax rates and brackets (adjusted every year), the $3,000 loss deduction limit, the wash-sale rule and state taxes' },
  'trading-costs': { updated: '2026-12-15', changes: 'Broker commissions, the SEC and FINRA fees on sales, and payment for order flow rules' },
  fees: { updated: '2026-12-15', changes: 'Typical expense ratios and how brokers charge for funds' },
  'market-mechanics': { updated: '2026-12-15', changes: 'Trading hours, the T+1 settlement cycle and FINRA’s pattern day trader requirements, which have been under review' },
  orders: { updated: '2026-12-15', changes: 'How brokers handle market and limit orders outside regular hours' },
  'stop-orders': { updated: '2026-12-15', changes: 'Which stop order types each broker offers and how they treat them in extended hours' },
  'margin-short-selling': { updated: '2026-12-15', changes: 'Margin requirements (Regulation T and broker “house” rules), short-sale rules and borrow fees' },
  'position-sizing': { updated: '2026-12-15', changes: 'Margin requirements used in the margin example' },
  'options-basics': { updated: '2026-12-15', changes: 'Options approval levels and contract terms set by exchanges and brokers' },
  'bond-basics': { updated: '2026-12-15', changes: 'Example interest rates; the ideas don’t change but current yields do' },
  'duration-yield-curve': { updated: '2026-12-15', changes: 'The current shape of the yield curve' },
}

export function reviewFor(lessonId: string): Review & { due: Date; overdue: boolean; timeSensitive: boolean } {
  const r = reviews[lessonId] ?? DEFAULT
  const timeSensitive = Boolean(r.changes)
  const due = new Date(`${r.updated}T00:00:00`)
  due.setMonth(due.getMonth() + (timeSensitive ? 6 : 24))
  return { ...r, due, overdue: due.getTime() < Date.now(), timeSensitive }
}

export const monthYear = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
