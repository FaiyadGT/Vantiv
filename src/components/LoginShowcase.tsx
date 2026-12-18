import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Pause, Play, X } from 'lucide-react'
import { Sparkline } from './Chart'
import { quizBank } from '../content'
import { fmtPct, fmtPrice, indices, quote, series, stocks, type Instrument, type Range } from '../lib/market'

const scenes = [
  { id: 'follow', line: 'Follow the market.' },
  { id: 'learn', line: 'Learn how it works.' },
  { id: 'practise', line: 'Practise without risk.' },
] as const

/**
 * The left side of the sign-in screen: three small working pieces of VANTIV that visitors can try.
 * The headline is the switch between them. They take turns until someone touches one, presses pause,
 * or has asked their device for less motion.
 */
export function LoginShowcase() {
  const [scene, setScene] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const stop = () => setPlaying(false)
  const views = [<Follow key="follow" />, <Learn key="learn" />, <Practise key="practise" />]

  return <section className={`show ${playing && !hidden ? 'playing' : ''}`} aria-label="What you can do in VANTIV">
    <h1 className="show-lines">
      {scenes.map(({ id, line }, i) => <button key={id} type="button" className={i === scene ? 'on' : ''} aria-pressed={i === scene} aria-controls={`show-${id}`} onClick={() => { setScene(i); stop() }}>
        {line}
        {/* The bar is the timer: when it finishes filling, the next scene shows. */}
        {i === scene && playing && <i aria-hidden="true" onAnimationEnd={() => setScene((s) => (s + 1) % scenes.length)} />}
      </button>)}
    </h1>
    <div className="show-stage" onPointerDown={stop} onKeyDown={stop}>
      {scenes.map(({ id }, i) => <div key={id} id={`show-${id}`} className={`show-scene ${i === scene ? 'on' : ''}`}>{views[i]}</div>)}
    </div>
    <div className="show-foot">
      <span>Sample prices. Try it: everything here works.</span>
      <button type="button" className="show-pause" onClick={() => setPlaying((p) => !p)}>{playing ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Play</>}</button>
    </div>
  </section>
}

/* ---------- Follow: a chart that answers to its range, its symbols and the pointer ---------- */

const W = 480, H = 150
const picks: Instrument[] = [stocks[0], stocks[1], stocks[2], indices[0]]
const showRanges: Range[] = ['1W', '1M', '3M', '1Y']

function plot(values: number[], extra: number[] = []) {
  const all = [...values, ...extra]
  const min = Math.min(...all), span = Math.max(...all) - min || 1
  const x = (i: number) => (i / (values.length - 1)) * W
  const y = (v: number) => 10 + (1 - (v - min) / span) * (H - 20)
  return { x, y, line: values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('') }
}

function Follow() {
  const [inst, setInst] = useState(picks[0])
  const [range, setRange] = useState<Range>('3M')
  const [at, setAt] = useState<number | null>(null)
  const s = series(inst, range)
  const { x, y, line } = useMemo(() => plot(s.points.map((p) => p.v)), [s])
  const point = at === null ? null : s.points[Math.min(at, s.points.length - 1)]
  const shown = point?.v ?? s.last
  const pct = (shown / s.first - 1) * 100
  const move = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(s.points.length - 1, Math.round(((e.clientX - box.left) / box.width) * (s.points.length - 1)))))
  }
  return <div className="show-card">
    <div className="show-head">
      <div><span className="show-label">{inst.name}</span><b>{fmtPrice(inst, shown)}</b>
        <span className={`show-pct ${pct >= 0 ? 'up' : 'down'}`}>{fmtPct(pct)} <em>{point ? point.label : 'over this range'}</em></span></div>
      <div className="segmented" role="group" aria-label="Chart range">{showRanges.map((r) => <button key={r} type="button" className={r === range ? 'on' : ''} aria-pressed={r === range} onClick={() => { setRange(r); setAt(null) }}>{r}</button>)}</div>
    </div>
    <div className={`show-plot ${s.up ? 'up' : 'down'}`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
      <svg key={`${inst.symbol}-${range}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="area" d={`${line}L${W},${H}L0,${H}Z`} />
        <path className="stroke" d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      {at !== null && point && <><i className="show-cross" style={{ left: `${(x(at) / W) * 100}%` }} /><i className="show-dot" style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(point.v) / H) * 100}%` }} /></>}
    </div>
    <div className="show-picks" role="group" aria-label="Symbol">{picks.map((p) => {
      const q = quote(p)
      return <button key={p.symbol} type="button" className={p === inst ? 'on' : ''} aria-pressed={p === inst} onClick={() => { setInst(p); setAt(null) }}>
        <b>{p.symbol}</b><Sparkline points={q.points} width={44} height={16} /><span className={q.up ? 'up' : 'down'}>{fmtPct(q.pct)}</span>
      </button>
    })}</div>
  </div>
}

/* ---------- Learn: a real question from the lessons ---------- */

const questions = [quizBank['stock-basics'][1], quizBank['fees'][0], quizBank['etf-basics'][1]]

function Learn() {
  const [n, setN] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const next = useRef<HTMLButtonElement>(null)
  const q = questions[n]
  useEffect(() => { if (picked !== null) next.current?.focus({ preventScroll: true }) }, [picked])
  return <div className="show-card show-quiz">
    <span className="show-label">From the lessons · question {n + 1} of {questions.length}</span>
    <p className="show-prompt">{q.prompt}</p>
    <ul>{q.options.map((option, i) => {
      const state = picked === null ? '' : i === q.answer ? 'right' : i === picked ? 'wrong' : 'rest'
      return <li key={option}><button type="button" className={state} aria-disabled={picked !== null} onClick={() => { if (picked === null) setPicked(i) }}>
        <span>{option}</span>{state === 'right' && <><Check size={15} aria-hidden="true" /><span className="sr-only">Correct answer</span></>}{state === 'wrong' && <><X size={15} aria-hidden="true" /><span className="sr-only">Your answer</span></>}
      </button></li>
    })}</ul>
    <div className="show-answer" aria-live="polite">{picked !== null && <>
      <p><b>{picked === q.answer ? 'Right.' : 'Not quite.'}</b> {q.explanation}</p>
      <button ref={next} type="button" className="btn btn-sm" onClick={() => { setPicked(null); setN((n + 1) % questions.length) }}>Next question</button>
    </>}</div>
  </div>
}

/* ---------- Practise: size a trade so a stop can only cost 1% ---------- */

const ACCOUNT = 10_000, RISK = 100
const money = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v < 1000 ? 2 : 0 })

function Practise() {
  const [gap, setGap] = useState(8)
  const inst = stocks[0]
  const values = useMemo(() => series(inst, '1M').points.map((p) => p.v), [inst])
  const entry = inst.last
  const stop = entry * (1 - gap / 100), target = entry * (1 + (2 * gap) / 100)
  // The scale covers the widest stop on offer, so the lines move and the price history stays still.
  const { y, line } = useMemo(() => plot(values, [entry * 0.85, entry * 1.3]), [values, entry])
  const shares = Math.min(Math.floor(RISK / (entry - stop)), Math.floor(ACCOUNT / entry))
  const top = (v: number) => `${(y(v) / H) * 100}%`
  return <div className="show-card">
    <div className="show-head">
      <div><span className="show-label">Plan a trade in {inst.symbol} with a {money(ACCOUNT)} practice account</span><b>Buy {shares} {shares === 1 ? 'share' : 'shares'}</b>
        <span className="show-pct">If it goes wrong, you lose about {money(shares * (entry - stop))}</span></div>
    </div>
    <div className="show-plot plan">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path className="stroke" d={line} vectorEffect="non-scaling-stroke" /></svg>
      <span className="show-level target" style={{ top: top(target) }}><em>Target {money(target)}</em></span>
      <span className="show-level" style={{ top: top(entry) }}><em>Buy {money(entry)}</em></span>
      <span className="show-level stop" style={{ top: top(stop) }}><em>Stop {money(stop)}</em></span>
    </div>
    <label className="show-slider"><span>Stop <b>{gap}%</b> below your entry</span>
      <input type="range" min={3} max={15} value={gap} onChange={(e) => setGap(Number(e.target.value))} aria-valuetext={`${gap} percent below entry, buy ${shares} shares`} /></label>
    <p className="show-note">A wider stop means fewer shares, so the risk stays near 1% of the account.</p>
  </div>
}
