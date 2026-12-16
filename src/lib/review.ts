import { quizBank } from '../content'
import type { QuizQuestion } from '../quizQuestions'
import { api } from './paper'

/** A short, stable hash of a question's text, so a question keeps its id when options are shuffled. */
function hash(text: string) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(36).padStart(4, '0').slice(0, 12)
}

const index = new Map<string, { lessonId: string; question: QuizQuestion }>()
const byPrompt = new Map<string, string>()
for (const [lessonId, questions] of Object.entries(quizBank)) {
  for (const q of questions) {
    const id = `${lessonId}:${hash(q.prompt)}`
    if (!index.has(id)) index.set(id, { lessonId, question: q })
    if (!byPrompt.has(q.prompt)) byPrompt.set(q.prompt, id)
  }
}

/** The review id for a question, or undefined if it isn't in the bank. */
export const questionId = (q: QuizQuestion) => byPrompt.get(q.prompt)
export const questionFor = (id: string) => index.get(id)

export type ReviewItem = { question_id: string; lesson_id: string; box: number; misses: number; due_at: string; mastered: boolean }
export type ReviewOverview = { due: ReviewItem[]; upcoming: ReviewItem[]; counts: { due: number; learning: number; mastered: number; next_due_at: string | null } }

export const loadReview = () => api<ReviewOverview>('', undefined, '/api/review')
export const answerReview = (id: string, correct: boolean) => api<ReviewItem>(`/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ correct }) }, '/api/review')
export const removeReview = (id: string) => api<null>(`/${encodeURIComponent(id)}`, { method: 'DELETE' }, '/api/review')

/** Adds the questions answered wrong in a quiz to the review list. Failures are ignored: it's a bonus, not part of the quiz. */
export function recordMissed(questions: QuizQuestion[]) {
  const items = [...new Set(questions.map(questionId).filter((id): id is string => Boolean(id)))].map((question_id) => ({ question_id }))
  if (!items.length) return Promise.resolve(0)
  return api<{ added: number }>('/missed', { method: 'POST', body: JSON.stringify({ items }) }, '/api/review').then((r) => r.added).catch(() => 0)
}
