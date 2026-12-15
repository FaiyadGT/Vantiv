// Learning paths: short, ordered sequences of existing lessons for a particular goal.
import { lessons, type Lesson } from './content'

export type PathId = 'long-term' | 'swing' | 'options' | 'research'
export type LearningPath = { id: PathId; name: string; goal: string; lessons: string[] }

export const paths: LearningPath[] = [
  { id: 'long-term', name: 'Long-term investing', goal: 'Build and hold a diversified portfolio of funds and stocks, keep costs and taxes low, and stay the course.',
    lessons: ['stock-basics', 'etf-basics', 'fees', 'diversification', 'correlation-rebalancing', 'risk-metrics', 'capital-gains', 'behavioral-biases'] },
  { id: 'swing', name: 'Swing trading', goal: 'Hold trades for days to weeks with a written plan, a stop on every position and sizes you can afford to lose.',
    lessons: ['market-mechanics', 'orders', 'stop-orders', 'chart-reading', 'indicators', 'position-sizing', 'trading-plan', 'trading-costs', 'news-context'] },
  { id: 'options', name: 'Understanding options', goal: 'Know what calls and puts are, what moves their price and how leverage can work against you, before you ever trade one.',
    lessons: ['orders', 'liquidity', 'position-sizing', 'options-basics', 'options-pricing', 'margin-short-selling'] },
  { id: 'research', name: 'Researching a company', goal: 'Read the filings and statements, judge the quality of earnings and put a rough value on a business.',
    lessons: ['filings', 'statements', 'earnings-quality', 'valuation-multiples', 'dcf', 'news-context'] },
]

export const pathLessons = (p: LearningPath): Lesson[] => p.lessons.map((id) => lessons.find((l) => l.id === id)).filter((l): l is Lesson => Boolean(l))

/** Where a lesson sits in the user's chosen path, or null if they haven't chosen one that includes it. */
export function pathPosition(lessonId: string, chosen?: string) {
  const path = chosen ? paths.find((p) => p.id === chosen && p.lessons.includes(lessonId)) : undefined
  if (!path) return null
  const list = pathLessons(path)
  const i = list.findIndex((l) => l.id === lessonId)
  return { path, index: i, total: list.length, prev: list[i - 1], next: list[i + 1] }
}
