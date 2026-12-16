import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookA, Brain, Check, CircleCheck, Clock, ExternalLink, ListChecks, RotateCcw, Route, Search, X } from 'lucide-react'
import { lessons, levels, quizBank, topics, type Lesson, type Level } from '../content'
import type { QuizQuestion } from '../quizQuestions'
import { navigate } from '../lib/hooks'
import { LessonChart } from '../components/LessonChart'
import { Recommended } from '../components/PostMortem'
import { monthYear, reviewFor } from '../contentReview'
import { pathLessons, pathPosition, paths } from '../paths'
import { useCoach } from '../lib/coach'
import { useLessonNotes } from '../lib/notes'
import { linkTerms } from '../components/GlossaryText'
import { recordMissed } from '../lib/review'
import { ReviewCard, ReviewSession } from '../components/ReviewSession'
import { BookmarkButton, PassageSaver, SavedNotes } from '../components/LessonNotes'
import { sectionQuizId, type QuizKind, type QuizRecord } from '../lib/progress'

const QUIZ_MIX = { easy: 2, medium: 2, hard: 1 } as const
const PASS_MARK = 4
const QUIZ_SIZE = QUIZ_MIX.easy + QUIZ_MIX.medium + QUIZ_MIX.hard

function shuffle<T>(items: T[]) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]] }
  return copy
}

/** Section tests: 30 questions across every lesson in a section. */
const TEST_MIX = { easy: 10, medium: 12, hard: 8 } as const
const TEST_PASS = 24
const testId =(topicId: string) => `test-${topicId}`

type Tier = keyof typeof QUIZ_MIX
const tierOf = (q: QuizQuestion): Tier => q.difficulty ?? 'easy'

function shuffleOptions(questions: QuizQuestion[]) {
  return questions.map((question) => {
    const order = shuffle(question.options.map((_, i) => i))
    return { ...question, options: order.map((i) => question.options[i]), answer: order.indexOf(question.answer) }
  })
}

function drawQuestions(lessonId: string): QuizQuestion[] {
  const bank = quizBank[lessonId] ?? []
  return shuffleOptions((Object.keys(QUIZ_MIX) as Tier[]).flatMap((tier) => shuffle(bank.filter((q) => tierOf(q) === tier)).slice(0, QUIZ_MIX[tier])))
}

/** Draws each tier round-robin across the section's lessons so every lesson is covered evenly. */
function drawSectionTest(topicId: string): QuizQuestion[] {
  const ids = lessons.filter((l) => l.path === topicId).map((l) => l.id)
  return shuffleOptions((Object.keys(TEST_MIX) as Tier[]).flatMap((tier) => {
    const queues = ids.map((id) => shuffle((quizBank[id] ?? []).filter((q) => tierOf(q) === tier)))
    const picked: QuizQuestion[] = []
    while (picked.length < TEST_MIX[tier] && queues.some((queue) => queue.length)) {
      for (const queue of shuffle(queues)) if (queue.length && picked.length < TEST_MIX[tier]) picked.push(queue.pop()!)
    }
    return shuffle(picked)
  }))
}

type Props = {
  lessonId?: string; completed: string[]; onComplete: (id: string) => void
  results: Record<string, QuizRecord>; onResult: (quizId: string, kind: QuizKind, score: number, total: number) => void
  level: Level | 'All'; onLevel: (level: Level | 'All') => void
  watched: string[]; onWatch: (symbol: string) => void
  notify: (message: string) => void
  path?: string; onPath: (path: string) => void
}

/** Goal-based sequences of lessons. Picking one makes lessons show where they sit in it. */
function PathPicker({ chosen, done, onPath }: { chosen?: string; done: Set<string>; onPath: (path: string) => void }) {
  return <section className="card paths" aria-labelledby="paths-title">
    <div className="card-head"><h2 id="paths-title"><Route size={15} /> Learning paths</h2><span className="muted small">Short sequences for a goal, using the lessons below</span></div>
    <div className="path-grid">{paths.map((p) => {
      const list = pathLessons(p), finished = list.filter((l) => done.has(l.id)).length
      const next = list.find((l) => !done.has(l.id)), on = chosen === p.id
      return <div key={p.id} className={`path-card ${on ? 'on' : ''}`}>
        <div className="path-top"><b>{p.name}</b>{on && <span className="tag">Your path</span>}</div>
        <p>{p.goal}</p>
        <span className="muted small">{list.length} lessons · about {list.reduce((m, l) => m + l.minutes, 0)} min</span>
        <span className="topic-progress"><span className="progress" role="progressbar" aria-label={`${p.name} progress`} aria-valuemin={0} aria-valuemax={list.length} aria-valuenow={finished}><i style={{ width: `${(finished / list.length) * 100}%` }} /></span><span className="small muted">{finished}/{list.length}</span></span>
        <div className="row-gap">
          {next ? <a className={`btn btn-sm ${on ? 'btn-primary' : ''}`} href={`#/learn/${next.id}`} onClick={() => { if (!on) onPath(p.id) }}>{finished ? 'Continue' : 'Start'}: {next.title.split(':')[0]} <ArrowRight size={13} /></a>
            : <span className="done-tag"><CircleCheck size={13} /> Path complete</span>}
          {on && <button className="link-btn" onClick={() => onPath('none')}>Leave path</button>}
        </div>
      </div>
    })}</div>
  </section>
}

function LessonReview({ id }: { id: string }) {
  const r = reviewFor(id)
  return <p className={`lesson-review ${r.timeSensitive ? 'time-sensitive' : ''}`}>
    Last updated {monthYear(new Date(`${r.updated}T00:00:00`))}.
    {r.timeSensitive && <> Some details here change over time: <b>{r.changes}</b>. Check the sources above for current figures before relying on them.</>}
    {r.overdue && <> This lesson is due for a review.</>}
  </p>
}

export function Learn({ lessonId, completed, onComplete, results, onResult, level, onLevel: setLevel, watched, onWatch, path, onPath, notify }: Props) {
  const [query, setQuery] = useState('')
  const notes = useLessonNotes()
  const { coach } = useCoach()
  const bestScores: Record<string, number> = {}
  for (const t of topics) { const r = results[sectionQuizId(t.id)]; if (r) bestScores[t.id] = r.best }
  const lesson = lessons.find((l) => l.id === lessonId)
  const testTopic = topics.find((t) => testId(t.id) === lessonId)
  const done = new Set(completed)
  const recordScore = (topicId: string, score: number) => onResult(sectionQuizId(topicId), 'section', score, 30)

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    return topics.map((topic) => {
      const all = lessons.filter((l) => l.path === topic.id)
      return {
        topic,
        doneCount: all.filter((l) => completed.includes(l.id)).length,
        total: all.length,
        items: all.filter((l) => (level === 'All' || l.level === level) && (!q || `${l.title} ${l.description} ${topic.name}`.toLowerCase().includes(q))),
      }
    }).filter((group) => group.items.length)
  }, [query, level, completed])

  return <div className="page">
    <header className="page-head">
      <div><h1>Learn</h1><p className="page-sub">From first principles to valuation, bonds and options, in short lessons. General education, not investment advice.</p></div>
      <div className="progress-summary"><span><b>{completed.length}</b> of {lessons.length} complete</span><div className="progress"><i style={{ width: `${(completed.length / lessons.length) * 100}%` }} /></div></div>
    </header>

    <div className={`learn-layout ${lesson || testTopic || lessonId === 'review' ? 'reading' : ''}`}>
      <aside className="card lesson-nav">
        <label className="input-icon"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search lessons" aria-label="Search lessons" />
          {query && <button className="input-clear" aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}</label>
        <div className="level-filter" role="group" aria-label="Filter by level">
          {(['All', ...levels] as const).map((l) => <button key={l} aria-pressed={level === l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l === 'Intermediate' ? 'Intermed.' : l}</button>)}
        </div>
        <div className="learn-tools">
          <a href="#/learn/review" className={`lesson-link ${lessonId === 'review' ? 'current' : ''}`} aria-current={lessonId === 'review' ? 'page' : undefined}><Brain size={14} /> Review mistakes</a>
          <a href="#/glossary" className="lesson-link"><BookA size={14} /> Glossary</a>
        </div>
        {groups.length === 0 && <p className="muted small pad">No {level === 'All' ? '' : level.toLowerCase() + ' '}lessons{query ? ` match “${query}”` : ''}.</p>}
        {groups.map(({ topic, items, doneCount, total }) => <div key={topic.id} className="lesson-group">
          <h3>{topic.name}<span>{doneCount}/{total}</span></h3>
          <ul>{items.map((l) => <li key={l.id}>
            <a href={`#/learn/${l.id}`} className={`lesson-link ${l.id === lesson?.id ? 'current' : ''}`} aria-current={l.id === lesson?.id ? 'page' : undefined}>
              <span className={`lesson-state ${done.has(l.id) ? 'done' : ''}`}>{done.has(l.id) && <Check size={11} strokeWidth={3} />}</span>
              <span className="lesson-link-title">{l.title}{l.level !== 'Beginner' && <span className={`level-tag ${l.level.toLowerCase()}`}>{l.level}</span>}</span>
              <span className="muted small">{l.minutes}m</span>
            </a>
          </li>)}
            {!query && <li><a href={`#/learn/${testId(topic.id)}`} className={`lesson-link test-link ${testTopic?.id === topic.id ? 'current' : ''}`} aria-current={testTopic?.id === topic.id ? 'page' : undefined}>
              <span className={`lesson-state ${(bestScores[topic.id] ?? 0) >= TEST_PASS ? 'done' : ''}`}>{(bestScores[topic.id] ?? 0) >= TEST_PASS ? <Check size={11} strokeWidth={3} /> : <ListChecks size={11} />}</span>
              <span className="lesson-link-title">Section test</span>
              <span className="muted small">{bestScores[topic.id] !== undefined ? `${bestScores[topic.id]}/30` : '30 q'}</span>
            </a></li>}
          </ul>
        </div>)}
      </aside>

      {lessonId === 'review' ? <ReviewSession />
        : lesson ? <LessonView key={lesson.id} lesson={lesson} isDone={done.has(lesson.id)} completedIds={completed} onComplete={() => onComplete(lesson.id)} record={results[lesson.id]} onScore={(score, total) => onResult(lesson.id, 'lesson', score, total)} watched={watched} onWatch={onWatch} path={path} notes={notes} notify={notify} />
        : testTopic ? <SectionTest key={testTopic.id} topicId={testTopic.id} best={bestScores[testTopic.id]} completedIds={completed} onFinish={(score) => recordScore(testTopic.id, score)} />
        : <div className="learn-home">{coach && <Recommended items={coach.recommendations} completed={completed} title="Lessons picked from your trading" limit={4} />}
          <ReviewCard />
          <PathPicker chosen={path} done={done} onPath={onPath} />
          <SavedNotes notes={notes} />
          <section className="card lesson-intro">
          <h2>Pick a lesson to begin</h2>
          <p>Lessons run from beginner foundations to advanced topics like valuation models, bond duration and options. Each one ends with a five-question check. Get {PASS_MARK} right on your first try to mark it complete. Each section also has a 30-question test that draws from all of its lessons. Progress is saved to your account, and lessons that address mistakes in your paper trades are recommended above.</p>
          {(() => { const next = lessons.find((l) => !done.has(l.id)) ?? lessons[0]; return <a className="btn btn-primary" href={`#/learn/${next.id}`}>{completed.length ? 'Continue with' : 'Start with'} “{next.title}” <ArrowRight size={15} /></a> })()}
          <h3 className="intro-subhead">Browse by section</h3>
          <div className="topic-grid">
            {topics.map((topic) => {
              const items = lessons.filter((l) => l.path === topic.id)
              const finished = items.filter((l) => done.has(l.id)).length
              const levelsHere = [...new Set(items.map((l) => l.level))]
              const target = items.find((l) => !done.has(l.id)) ?? items[0]
              const best = bestScores[topic.id]
              return <div key={topic.id} className="topic-card">
                <a className="topic-main" href={`#/learn/${target.id}`}>
                  <span className="topic-levels">{levelsHere.join(' · ')}</span>
                  <b>{topic.name}</b>
                  <span className="muted small">{topic.note}</span>
                  <span className="topic-progress"><span className="progress"><i style={{ width: `${(finished / items.length) * 100}%` }} /></span><span className="small muted">{finished}/{items.length}</span></span>
                </a>
                <a className="topic-test" href={`#/learn/${testId(topic.id)}`}><ListChecks size={13} /> Section test · 30 questions{best !== undefined && <span className={best >= TEST_PASS ? 'pass' : ''}>Best {best}/30</span>}</a>
              </div>
            })}
          </div>
        </section></div>}
    </div>
  </div>
}

function LessonView({ lesson, isDone, completedIds, onComplete, record, onScore, watched, onWatch, path, notes, notify }: { notes: ReturnType<typeof useLessonNotes>; notify: (m: string) => void; lesson: Lesson; isDone: boolean; completedIds: string[]; onComplete: () => void; record?: QuizRecord; onScore: (score: number, total: number) => void; watched: string[]; onWatch: (symbol: string) => void; path?: string }) {
  const inPath = pathPosition(lesson.id, path && path !== 'none' ? path : undefined)
  const prereqs = (lesson.prereqs ?? []).map((id) => lessons.find((l) => l.id === id)).filter((l): l is Lesson => Boolean(l))
  const index = lessons.findIndex((l) => l.id === lesson.id)
  const prev = lessons[index - 1], next = lessons[index + 1]
  const topic = topics.find((t) => t.id === lesson.path)?.name
  const body = useRef<HTMLDivElement>(null)
  // Glossary terms are underlined the first time they appear in the lesson.
  const linked = useMemo(() => { const used = new Set<string>(); return lesson.sections.map((s) => linkTerms(s.body, used)) }, [lesson])

  return <article className="card lesson">
    <div className="lesson-top"><button className="back-link" onClick={() => navigate('learn')}><ArrowLeft size={14} /> All lessons</button><BookmarkButton lessonId={lesson.id} notes={notes} /></div>
    <p className="eyebrow">{topic} · <span className={`level-tag ${lesson.level.toLowerCase()}`}>{lesson.level}</span> · <Clock size={12} /> {lesson.minutes} min read{isDone && <span className="done-tag"><CircleCheck size={13} /> Completed</span>}{record && <span className="muted"> · Best quiz score {record.best}/{record.total}{record.attempts > 1 ? ` (${record.attempts} attempts)` : ''}</span>}</p>
    {inPath && <nav className="path-bar" aria-label={`${inPath.path.name} learning path`}>
      <span><Route size={13} /> <b>{inPath.path.name}</b> path · lesson {inPath.index + 1} of {inPath.total}</span>
      <span className="path-dots" aria-hidden="true">{pathLessons(inPath.path).map((l, i) => <i key={l.id} className={`${completedIds.includes(l.id) ? 'done' : ''} ${i === inPath.index ? 'here' : ''}`} />)}</span>
      {inPath.next ? <a href={`#/learn/${inPath.next.id}`}>Next in path: {inPath.next.title} <ArrowRight size={13} /></a> : <a href="#/learn">Last lesson in this path · choose another</a>}
    </nav>}
    <h2 className="lesson-title">{lesson.title}</h2>
    <p className="lesson-lead">{lesson.description}</p>
    {prereqs.length > 0 && <div className="prereqs"><span>Builds on</span>{prereqs.map((p) => <a key={p.id} href={`#/learn/${p.id}`} className={completedIds.includes(p.id) ? 'done' : ''}>{completedIds.includes(p.id) && <Check size={12} strokeWidth={3} />}{p.title}</a>)}</div>}

    <p className="muted small passage-hint">Tip: select any sentence below to save it to your notes. Saved passages also appear beside the order ticket.</p>
    <div ref={body}>{lesson.sections.map((section, si) => <section key={section.heading} className="lesson-section"><h3>{section.heading}</h3><p>{linked[si]}</p>
      {section.example && <div className="worked-example"><span>Worked example</span><ul>{section.example.map((line) => <li key={line}>{line}</li>)}</ul></div>}
    </section>)}
    <LessonChart lessonId={lesson.id} watched={watched} onWatch={onWatch} />
    <aside className="takeaways"><h3>Key points</h3><ul>{lesson.takeaways.map((t) => <li key={t}>{t}</li>)}</ul></aside></div>
    <PassageSaver lessonId={lesson.id} container={body} notes={notes} notify={notify} />
    <SavedNotes notes={notes} lessonId={lesson.id} title="Your notes on this lesson" compact />

    <Quiz draw={() => drawQuestions(lesson.id)} passMark={PASS_MARK} title="Check your understanding"
      intro={(n) => `${n} questions from easy to hard. Your first answer counts. Get ${PASS_MARK} right to ${isDone ? 'pass again' : 'complete this lesson'}.`}
      passNote="Passed. This lesson is marked complete."
      onFinish={(score) => { onScore(score, QUIZ_SIZE); if (score >= PASS_MARK && !isDone) onComplete() }} />

    <section className="sources"><h3>Sources and further reading</h3><ul>{lesson.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label} <ExternalLink size={12} /></a></li>)}</ul>
      <LessonReview id={lesson.id} />
    </section>

    <nav className="lesson-pager">
      {prev ? <a href={`#/learn/${prev.id}`}><small>Previous</small><span><ArrowLeft size={14} /> {prev.title}</span></a> : <span />}
      {next && <a href={`#/learn/${next.id}`} className="next"><small>Next</small><span>{next.title} <ArrowRight size={14} /></span></a>}
    </nav>
  </article>
}

function SectionTest({ topicId, best, completedIds, onFinish }: { topicId: string; best?: number; completedIds: string[]; onFinish: (score: number) => void }) {
  const topic = topics.find((t) => t.id === topicId)!
  const items = lessons.filter((l) => l.path === topicId)
  const index = topics.findIndex((t) => t.id === topicId)
  const prev = topics[index - 1], next = topics[index + 1]

  return <article className="card lesson">
    <button className="back-link" onClick={() => navigate('learn')}><ArrowLeft size={14} /> All lessons</button>
    <p className="eyebrow">Section test · {items.length} lessons · 30 questions{best !== undefined && <span className={best >= TEST_PASS ? 'done-tag' : 'best-tag'}>{best >= TEST_PASS && <CircleCheck size={13} />} Best {best}/30</span>}</p>
    <h2 className="lesson-title">{topic.name}</h2>
    <p className="lesson-lead">{topic.note}. This test mixes questions from every lesson in the section, so it is a good way to check what has stuck.</p>
    <div className="prereqs"><span>Covers</span>{items.map((l) => <a key={l.id} href={`#/learn/${l.id}`} className={completedIds.includes(l.id) ? 'done' : ''}>{completedIds.includes(l.id) && <Check size={12} strokeWidth={3} />}{l.title}</a>)}</div>

    <Quiz draw={() => drawSectionTest(topicId)} passMark={TEST_PASS} title="Section test"
      intro={(n) => `${n} questions: ${TEST_MIX.easy} easy, ${TEST_MIX.medium} medium and ${TEST_MIX.hard} hard. Your first answer counts. Get ${TEST_PASS} right (80%) to pass. Each attempt draws a fresh set.`}
      passNote="Passed. Nice work."
      onFinish={onFinish} />

    <nav className="lesson-pager">
      {prev ? <a href={`#/learn/${testId(prev.id)}`}><small>Previous test</small><span><ArrowLeft size={14} /> {prev.name}</span></a> : <span />}
      {next && <a href={`#/learn/${testId(next.id)}`} className="next"><small>Next test</small><span>{next.name} <ArrowRight size={14} /></span></a>}
    </nav>
  </article>
}

type QuizProps = { draw: () => QuizQuestion[]; passMark: number; title: string; intro: (count: number) => string; passNote: string; onFinish: (score: number) => void }

function Quiz({ draw, passMark, title, intro, passNote, onFinish }: QuizProps) {
  const [questions, setQuestions] = useState(draw)
  const [queued, setQueued] = useState<number | null>(null)
  const [answers, setAnswers] = useState<number[]>([])
  const [current, setCurrent] = useState(0)
  const [started, setStarted] = useState(false)

  const finished = answers.length === questions.length && current >= questions.length
  const score = answers.filter((a, i) => a === questions[i]?.answer).length
  const question = questions[current]
  const answered = answers[current] !== undefined

  function choose(option: number) {
    if (answered) return
    setAnswers((list) => { const copy = [...list]; copy[current] = option; return copy })
  }
  function advance() {
    const nextIndex = current + 1
    setCurrent(nextIndex)
    if (nextIndex >= questions.length) {
      onFinish(answers.filter((a, i) => a === questions[i].answer).length)
      // Wrong answers come back later in spaced review.
      const missed = questions.filter((q, i) => answers[i] !== q.answer)
      if (missed.length) void recordMissed(missed).then(setQueued)
    }
  }
  function restart() { setQuestions(draw()); setAnswers([]); setCurrent(0); setStarted(true); setQueued(null) }

  if (!questions.length) return null

  return <section className="quiz" aria-live="polite">
    <div className="quiz-head">
      <h3>{title}</h3>
      {started && !finished && <span className="muted small">Question {current + 1} of {questions.length} · {score} correct</span>}
    </div>

    {!started ? <div className="quiz-start">
      <p>{intro(questions.length)}</p>
      <button className="btn btn-primary" onClick={() => setStarted(true)}>Start {questions.length > 10 ? 'test' : 'quiz'}</button>
    </div>
    : finished ? <div className="quiz-result">
      <p className={`quiz-score ${score >= passMark ? 'pass' : 'fail'}`}><b>{score} / {questions.length}</b> {score >= passMark ? passNote : `You need ${passMark} to pass.`}</p>
      <ol className="quiz-review">{questions.map((q, i) => {
        const right = answers[i] === q.answer
        return <li key={i} className={right ? 'right' : 'wrong'}>
          <span className="review-mark">{right ? <Check size={13} strokeWidth={3} /> : <X size={13} strokeWidth={3} />}</span>
          <div><p>{q.prompt}</p>{!right && <p className="muted small">Answer: {q.options[q.answer]}</p>}</div>
        </li>
      })}</ol>
      {score < questions.length && <p className="muted small review-queued">{queued ? `${queued} ${queued === 1 ? 'question you missed was' : 'questions you missed were'} added to your review list. They’ll come back tomorrow, then at longer gaps until they stick.` : 'Questions you miss come back later in your review list.'} <a href="#/learn/review">Open review</a></p>}
      <button className="btn" onClick={restart}><RotateCcw size={14} /> Try a new set</button>
    </div>
    : <div className="quiz-body">
      <div className="quiz-steps" aria-hidden="true">{questions.map((q, i) => <i key={i} className={i < current ? (answers[i] === q.answer ? 'right' : 'wrong') : i === current ? 'now' : ''} />)}</div>
      <p className="quiz-prompt"><span className={`level ${question.difficulty ?? 'easy'}`}>{question.difficulty ?? 'easy'}</span>{question.prompt}</p>
      <div className="quiz-options" role="radiogroup" aria-label={question.prompt}>
        {question.options.map((option, i) => {
          const state = !answered ? '' : i === question.answer ? 'correct' : i === answers[current] ? 'incorrect' : 'dim'
          return <button key={option} role="radio" aria-checked={answers[current] === i} className={`quiz-option ${state}`} disabled={answered} onClick={() => choose(i)}>
            <span className="option-key">{String.fromCharCode(65 + i)}</span>{option}
          </button>
        })}
      </div>
      {answered && <div className={`quiz-feedback ${answers[current] === question.answer ? 'correct' : 'incorrect'}`}>
        <p><b>{answers[current] === question.answer ? 'Correct.' : 'Not quite.'}</b> {question.explanation}</p>
        <button className="btn btn-primary btn-sm" onClick={advance} autoFocus>{current + 1 < questions.length ? 'Next question' : 'See results'} <ArrowRight size={14} /></button>
      </div>}
    </div>}
  </section>
}
