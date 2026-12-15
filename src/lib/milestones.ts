import { lessons, topics } from '../content'
import { pathLessons, paths } from '../paths'
import type { Order } from './paper'
import { sectionQuizId, type QuizRecord } from './progress'

export type Group = 'learning' | 'journaling' | 'discipline'
export type Milestone = { id: string; group: Group; title: string; detail: string; earned: boolean; have: number; need: number; link: string }
export type MilestoneInput = { completed: string[]; results: Record<string, QuizRecord>; trades: Order[] | null; challengeDone: boolean | null }

/** The section-test score that counts as passing (24 of 30), as on the Learn page. */
export const TEST_PASS = 24

const parse = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
/** Monday-start week number, so reviews written in the same week count once. */
const weekOf = (iso: string) => Math.floor((parse(iso).getTime() / 86400000 + 3) / 7)

/**
 * Milestones reward learning and steady journaling. None of them count trades placed,
 * money made or size of positions, so there's no reason to trade more or take more risk to earn one.
 */
export function milestones({ completed, results, trades, challengeDone }: MilestoneInput): Milestone[] {
  const done = new Set(completed)
  const n = lessons.filter((l) => done.has(l.id)).length
  const passedTests = topics.filter((t) => (results[sectionQuizId(t.id)]?.best ?? 0) >= TEST_PASS).length
  const bestPath = paths.map((p) => { const list = pathLessons(p); return { p, have: list.filter((l) => done.has(l.id)).length, need: list.length } })
    .sort((a, b) => b.have / b.need - a.have / a.need)[0]
  const out: Milestone[] = []
  const add = (m: Omit<Milestone, 'earned'>) => out.push({ ...m, have: Math.min(m.have, m.need), earned: m.have >= m.need })

  add({ id: 'lesson-1', group: 'learning', title: 'First lesson', detail: 'Passed the quiz at the end of a lesson.', have: n, need: 1, link: '#/learn' })
  add({ id: 'lesson-5', group: 'learning', title: 'Five lessons', detail: 'Completed five lessons.', have: n, need: 5, link: '#/learn' })
  add({ id: 'lesson-15', group: 'learning', title: 'Fifteen lessons', detail: 'Completed fifteen lessons.', have: n, need: 15, link: '#/learn' })
  add({ id: 'lesson-all', group: 'learning', title: 'Whole library', detail: `Completed all ${lessons.length} lessons.`, have: n, need: lessons.length, link: '#/learn' })
  add({ id: 'test-1', group: 'learning', title: 'Section test passed', detail: `Scored ${TEST_PASS} or more of 30 on a section test.`, have: passedTests, need: 1, link: '#/learn' })
  if (bestPath) add({ id: 'path', group: 'learning', title: 'Learning path finished', detail: bestPath.have >= bestPath.need ? `Finished the ${bestPath.p.name} path.` : `Finish every lesson in a learning path (closest: ${bestPath.p.name}).`, have: bestPath.have, need: bestPath.need, link: '#/learn' })

  if (trades) {
    const filled = trades.filter((t) => t.status === 'filled')
    const buys = filled.filter((t) => t.side === 'buy').sort((a, b) => +parse(b.filled_at ?? b.created_at) - +parse(a.filled_at ?? a.created_at))
    const sells = filled.filter((t) => t.side === 'sell')
    const reviewed = filled.filter((t) => t.reviewed_at)
    const weeks = new Set(reviewed.map((t) => weekOf(t.reviewed_at!))).size
    const planned = buys.filter((t) => t.thesis.trim())
    add({ id: 'plan-1', group: 'journaling', title: 'Wrote a plan', detail: 'Wrote down why before a buy.', have: planned.length, need: 1, link: '#/trade' })
    add({ id: 'review-1', group: 'journaling', title: 'First review', detail: 'Reviewed a trade in the journal.', have: reviewed.length, need: 1, link: '#/journal' })
    add({ id: 'review-10', group: 'journaling', title: 'Ten reviews', detail: 'Reviewed ten trades.', have: reviewed.length, need: 10, link: '#/journal' })
    add({ id: 'review-25', group: 'journaling', title: 'Twenty-five reviews', detail: 'Reviewed twenty-five trades.', have: reviewed.length, need: 25, link: '#/journal' })
    add({ id: 'review-weeks', group: 'journaling', title: 'Steady journaler', detail: 'Wrote reviews in four different weeks.', have: weeks, need: 4, link: '#/journal' })
    const closedReviewed = sells.filter((t) => t.reviewed_at).length
    add({ id: 'review-all', group: 'journaling', title: 'Nothing left unreviewed', detail: 'At least five closed trades, every one reviewed.', have: sells.length >= 5 ? closedReviewed : Math.min(closedReviewed, sells.length), need: Math.max(5, sells.length), link: '#/journal' })
    const recent = buys.slice(0, 5)
    const habit = (ok: (t: Order) => boolean) => (recent.length < 5 ? recent.filter(ok).length : recent.every(ok) ? 5 : recent.filter(ok).length)
    add({ id: 'stops-5', group: 'discipline', title: 'Stops every time', detail: 'Your last five buys each had a stop-loss price.', have: habit((t) => Boolean(t.stop_price)), need: 5, link: '#/trade' })
    add({ id: 'plans-5', group: 'discipline', title: 'Plan before every buy', detail: 'Your last five buys each had a setup and a written reason.', have: habit((t) => Boolean(t.setup && t.thesis.trim())), need: 5, link: '#/trade' })
  }
  if (challengeDone !== null) add({ id: 'challenge', group: 'discipline', title: 'Challenge complete', detail: 'Met every check in a practice challenge.', have: challengeDone ? 1 : 0, need: 1, link: '#/trade' })
  return out
}
