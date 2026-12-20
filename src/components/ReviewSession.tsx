import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Brain, CalendarClock, Check, X } from 'lucide-react'
import { lessons } from '../content'
import { answerReview, loadReview, questionFor, removeReview, type ReviewItem, type ReviewOverview } from '../lib/review'
import { navigate } from '../lib/hooks'

const lessonTitle = (id: string) => lessons.find((l) => l.id === id)?.title ?? id
const when = (iso: string) => {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86400000)
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}
const BOX_LABEL = ['Just missed', 'Seen once', 'Getting there', 'Nearly there', 'Almost mastered']

function shuffled<T>(items: T[]) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]] }
  return copy
}

/** On the Learn home: how many missed questions are due, with a way in. */
export function ReviewCard() {
  const [data, setData] = useState<ReviewOverview | null>(null)
  useEffect(() => { loadReview().then(setData).catch(() => setData(null)) }, [])
  if (!data || (data.counts.learning === 0 && data.counts.mastered === 0)) return null
  const { due, learning, mastered, next_due_at } = data.counts
  return <section className="card review-card" aria-labelledby="review-card-title">
    <div className="card-head"><h2 id="review-card-title"><Brain size={16} /> Review your mistakes</h2><span className="muted small">{mastered} mastered</span></div>
    <p>{due ? <><b>{due}</b> {due === 1 ? 'question you missed is' : 'questions you missed are'} due for review.</>
      : <>Nothing due right now. {learning} {learning === 1 ? 'question' : 'questions'} in progress{next_due_at ? `; the next is due ${when(next_due_at)}` : ''}.</>}</p>
    <a className={`btn ${due ? 'btn-primary' : ''}`} href="#/learn/review">{due ? 'Start review' : 'Open review'} <ArrowRight size={14} /></a>
  </section>
}

type Card = { item: ReviewItem; prompt: string; options: string[]; answer: number; explanation: string; lessonId: string }

/** Missed questions, one at a time. Right answers push a question further out; wrong ones bring it back tomorrow. */
export function ReviewSession() {
  const [data, setData] = useState<ReviewOverview | null>(null)
  const [error, setError] = useState('')
  const [cards, setCards] = useState<Card[] | null>(null)
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const [early, setEarly] = useState(false)

  const build = useCallback((items: ReviewItem[]) => items.flatMap((item) => {
    const found = questionFor(item.question_id)
    if (!found) return []
    const order = shuffled(found.question.options.map((_, k) => k))
    return [{ item, prompt: found.question.prompt, options: order.map((k) => found.question.options[k]), answer: order.indexOf(found.question.answer), explanation: found.question.explanation, lessonId: found.lessonId }]
  }), [])
  const load = useCallback(() => loadReview().then((d) => { setData(d); setCards(build(d.due).slice(0, 20)); setI(0); setPicked(null); setResults([]); setEarly(false) })
    .catch((e) => setError((e as Error).message)), [build])
  useEffect(() => { void load() }, [load])

  // Questions removed from the lesson bank since they were missed can't be shown; quietly drop them.
  const orphans = useMemo(() => (data ? [...data.due, ...data.upcoming].filter((r) => !questionFor(r.question_id)) : []), [data])
  useEffect(() => { for (const o of orphans) void removeReview(o.question_id).catch(() => null) }, [orphans])

  const card = cards?.[i]
  async function choose(k: number) {
    if (!card || picked !== null) return
    setPicked(k)
    const right = k === card.answer
    setResults((r) => [...r, right])
    try { await answerReview(card.item.question_id, right) } catch (e) { setError((e as Error).message) }
  }
  const next = () => { setPicked(null); setI(i + 1) }
  const startEarly = () => { if (!data) return; setCards(build(data.upcoming).slice(0, 10)); setI(0); setPicked(null); setResults([]); setEarly(true) }

  const head = <>
    <button className="back-link" onClick={() => navigate('learn')}><ArrowLeft size={14} /> All lessons</button>
    <h2 className="lesson-title"><Brain size={20} /> Review your mistakes</h2>
    <p className="lesson-lead">Questions you got wrong come back the next day, then after 3, 7, 16 and 35 days as you get them right. Five right in a row and a question is mastered. A wrong answer starts it over.</p>
    {data && <p className="review-counts muted small">{data.counts.due} due · {data.counts.learning} in progress · {data.counts.mastered} mastered</p>}
  </>

  if (error && !cards) return <article className="card lesson">{head}<p className="form-error" role="alert">{error}</p></article>
  if (!cards || !data) return <article className="card lesson">{head}<p className="muted">Loading…</p></article>

  if (!card) {
    const right = results.filter(Boolean).length
    return <article className="card lesson">{head}
      {results.length > 0 ? <section className="review-done" aria-live="polite">
        <h3>{right} of {results.length} right{early ? ' (early practice)' : ''}</h3>
        <p className="muted">{right === results.length ? 'All correct. Those questions are now scheduled further out.' : 'The ones you missed come back tomorrow.'}</p>
      </section> : <section className="review-done">
        <h3>{data.counts.learning ? 'Nothing due right now' : 'Your review list is empty'}</h3>
        <p className="muted">{data.counts.learning ? `The next question is due ${data.counts.next_due_at ? when(data.counts.next_due_at) : 'soon'}.` : 'Questions you miss in lesson quizzes and section tests will show up here.'}</p>
      </section>}
      {data.upcoming.length > 0 && <>
        <h3 className="intro-subhead"><CalendarClock size={15} /> Coming up</h3>
        <ul className="review-upcoming">{data.upcoming.slice(0, 8).map((r) => <li key={r.question_id}><span>{questionFor(r.question_id)?.question.prompt ?? 'Question'}</span>
          <span className="muted small">{BOX_LABEL[r.box] ?? ''} · due {when(r.due_at)} · <a href={`#/learn/${r.lesson_id}`}>{lessonTitle(r.lesson_id)}</a></span></li>)}</ul>
        <div className="row-gap"><button className="btn" onClick={startEarly}>Practice the next ones early</button>{results.length > 0 && <button className="btn" onClick={() => void load()}>Check for more due</button>}</div>
      </>}
    </article>
  }

  const answered = picked !== null
  return <article className="card lesson">{head}
    <section className="quiz review-quiz" aria-live="polite">
      <div className="quiz-head"><h3>Question {i + 1} of {cards.length}{early ? ' · early practice' : ''}</h3><span className="muted small">{BOX_LABEL[card.item.box] ?? ''} · missed {card.item.misses}×</span></div>
      <p className="quiz-prompt">{card.prompt}</p>
      <div className="quiz-options" role="radiogroup" aria-label={card.prompt}>
        {card.options.map((option, k) => {
          const state = !answered ? '' : k === card.answer ? 'correct' : k === picked ? 'incorrect' : 'dim'
          return <button key={option} role="radio" aria-checked={picked === k} className={`quiz-option ${state}`} disabled={answered} onClick={() => void choose(k)}>
            <span className="option-key">{String.fromCharCode(65 + k)}</span>{option}
          </button>
        })}
      </div>
      {answered && <div className={`quiz-feedback ${picked === card.answer ? 'correct' : 'incorrect'}`}>
        <p><b>{picked === card.answer ? <><Check size={14} /> Correct.</> : <><X size={14} /> Not quite.</>}</b> {card.explanation}</p>
        <p className="small">From <a href={`#/learn/${card.lessonId}`}>{lessonTitle(card.lessonId)}</a>. {picked === card.answer ? (card.item.box + 1 >= 5 ? 'Mastered.' : 'Next review in a few days.') : 'Back tomorrow.'}</p>
        <button className="btn btn-primary btn-sm" onClick={next} autoFocus>{i + 1 < cards.length ? 'Next question' : 'Finish'} <ArrowRight size={14} /></button>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  </article>
}
