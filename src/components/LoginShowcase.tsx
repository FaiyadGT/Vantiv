import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Pause, Play, X } from 'lucide-react'
import { Sparkline } from './Chart'
import { quizBank } from '../content'
import { fmtPct, fmtPrice, indices, quote, series, stocks, type Instrument, type Range } from '../lib/market'

const scenes = [
  { id: 'follow', line: 'Follow the market.' },
  { id: 'learn', line: 'Learn how it works.' },
  { id: 'practice', line: 'Practice without risk.' },
] as const

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Glides from the last value to the new one, so prices roll instead of jumping. */
function useGlide(value: number, ms = 600) {
  const [shown, setShown] = useState(value)
  const at = useRef(value)
  useEffect(() => {
    const from = at.current, began = performance.now()
    if (from === value) return
    if (calm()) { at.current = value; setShown(value); return }
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / ms))
      at.current = t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3)
      setShown(at.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, ms])
  return shown
}

/** True while the page is in the foreground and nothing has asked for less motion. */
export function useMotion() {
  const [moving, setMoving] = useState(() => !calm())
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return { moving, live: moving && !hidden, setMoving }
}
export type Motion = ReturnType<typeof useMotion>

/** Sample quotes sliding across the top of the sign-in screen. Decorative: the chart below says the same things accessibly. */
export function LoginTape({ motion }: { motion: Motion }) {
  const items = useMemo(() => [...indices, ...stocks].map((i) => ({ i, q: quote(i) })), [])
  return <div className={`tape ${motion.live ? 'live' : ''}`} aria-hidden="true">
    <span className="tape-label">Sample<span> prices</span></span>
    <div className="tape-window"><div className="tape-track">{[0, 1].map((copy) => <div key={copy}>{items.map(({ i, q }) => <span key={i.symbol}>
      <b>{i.symbol}</b>{fmtPrice(i, i.last)}<em className={q.up ? 'up' : 'down'}>{q.up ? '▲' : '▼'} {fmtPct(q.pct)}</em>
    </span>)}</div>)}</div></div>
  </div>
}

/**
 * The left side of the sign-in screen: three small working pieces of VANTIV that visitors can try.
 * The headline is the switch between them. They take turns until someone touches one. Pause stops all
 * movement, and nothing moves by itself for people who have asked their device for less motion.
 */
export function LoginShowcase({ motion }: { motion: Motion }) {
  const { moving, live, setMoving } = motion
  const [scene, setScene] = useState(0)
  const [rotating, setRotating] = useState(true)
  const [held, setHeld] = useState(false)
  const stop = () => setRotating(false)
  const turn = live && rotating && !held
  const views = [
    <Follow key="follow" live={live && scene === 0} auto={turn && scene === 0} />,
    <Learn key="learn" />,
    <Practice key="practice" auto={turn && scene === 2} />,
  ]

  return <section className="show" aria-label="What you can do in VANTIV" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
    <h1 className="show-lines">
      {scenes.map(({ id, line }, i) => <button key={id} type="button" className={i === scene ? 'on' : ''} aria-pressed={i === scene} aria-controls={`show-${id}`} onClick={() => { setScene(i); stop() }}>
        {line}
        {/* The bar is the timer: when it finishes filling, the next scene shows. */}
        {i === scene && moving && rotating && <i className={turn ? 'run' : ''} aria-hidden="true" onAnimationEnd={() => setScene((s) => (s + 1) % scenes.length)} />}
      </button>)}
    </h1>
    <div className="show-stage" onPointerDown={stop} onKeyDown={stop}>
      {scenes.map(({ id }, i) => <div key={id} id={`show-${id}`} className={`show-scene ${i === scene ? 'on' : ''}`}>{views[i]}</div>)}
    </div>
    <div className="show-foot">
      <span>Made-up prices. Try it: everything here works.</span>
      <button type="button" className="show-pause" onClick={() => { setMoving(!moving); setRotating(!moving) }}>{moving ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Play</>}</button>
    </div>
  </section>
}

/* ---------- Follow: a chart that ticks, and answers to its range, its symbols and the pointer ---------- */

const W = 480, H = 150, EDGE = 14
const picks: Instrument[] = [stocks[0], stocks[1], stocks[2], indices[0]]
const showRanges: Range[] = ['1W', '1M', '3M', '1Y']

function plot(values: number[], extra: number[] = [], from = 0, to = W) {
  const all = [...values, ...extra]
  const min = Math.min(...all), span = Math.max(...all) - min || 1
  const x = (i: number) => from + (i / Math.max(1, values.length - 1)) * (to - from)
  const y = (v: number) => 10 + (1 - (v - min) / span) * (H - 20)
  return { x, y, line: values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('') }
}

function Follow({ live, auto }: { live: boolean; auto: boolean }) {
  const [inst, setInst] = useState(picks[0])
  const [range, setRange] = useState<Range>('3M')
  const [at, setAt] = useState<number | null>(null)
  const s = series(inst, range)
  // The newest price wanders a little around the sample's last one, the way a live quote does.
  const [last, setLast] = useState(s.last)
  useEffect(() => setLast(s.last), [s])
  useEffect(() => {
    if (!live) return
    const values = s.points.map((p) => p.v)
    const reach = (Math.max(...values) - Math.min(...values)) * 0.07
    const id = window.setInterval(() => setLast((v) => s.last + (v - s.last) * 0.7 + (Math.random() - 0.5) * 2 * reach), 1300)
    return () => window.clearInterval(id)
  }, [live, s])
  // While the samples are taking turns, so do the symbols.
  useEffect(() => {
    if (!auto) return
    const id = window.setInterval(() => setInst((i) => picks[(picks.indexOf(i) + 1) % picks.length]), 3200)
    return () => window.clearInterval(id)
  }, [auto])
  const now = useGlide(last)
  // Right after a change of symbol the price is still gliding over from the old one; keep it on this chart's scale.
  const tip = Math.abs(now / s.last - 1) < 0.1 ? now : s.last
  const { x, y, line } = useMemo(() => plot([...s.points.slice(0, -1).map((p) => p.v), tip], [], 0, W - EDGE), [s, tip])
  const point = at === null || at >= s.points.length - 1 ? null : s.points[at]
  const shown = point?.v ?? now
  const pct = ((point?.v ?? tip) / s.first - 1) * 100
  const move = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(s.points.length - 1, Math.round(((e.clientX - box.left) / box.width) * (W / (W - EDGE)) * (s.points.length - 1)))))
  }
  return <div className="show-card">
    <div className="show-head">
      <div><span className="show-label">{inst.name}</span><b>{fmtPrice(inst, shown)}</b>
        <span className={`show-pct ${pct >= 0 ? 'up' : 'down'}`}>{fmtPct(pct)} <em>{point ? point.label : 'over this range'}</em></span></div>
      <div className="segmented" role="group" aria-label="Chart range">{showRanges.map((r) => <button key={r} type="button" className={r === range ? 'on' : ''} aria-pressed={r === range} onClick={() => { setRange(r); setAt(null) }}>{r}</button>)}</div>
    </div>
    <div className={`show-plot ${s.up ? 'up' : 'down'}`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
      <svg key={`${inst.symbol}-${range}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="area" d={`${line}L${W - EDGE},${H}L0,${H}Z`} />
        <path className="stroke" d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <i key={`dot-${inst.symbol}-${range}`} className={`show-now tip ${live ? 'live' : ''}`} style={{ left: `${(x(s.points.length - 1) / W) * 100}%`, top: `${(y(tip) / H) * 100}%` }} />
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

const questions = [quizBank['stock-basics'][1], quizBank['fees'][0], quizBank['stop-orders'][0], quizBank['etf-basics'][1], quizBank['position-sizing'][3]]

function Learn() {
  const [n, setN] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState<boolean[]>([])
  const next = useRef<HTMLButtonElement>(null)
  const q = questions[n]
  const ended = n === questions.length - 1
  useEffect(() => { if (picked !== null) next.current?.focus({ preventScroll: true }) }, [picked])
  return <div className="show-card show-quiz">
    <div className="show-score"><span className="show-label">From the lessons · question {n + 1} of {questions.length}</span>
      <span className="show-dots" role="img" aria-label={`${score.filter(Boolean).length} right out of ${score.length} answered`}>{questions.map((_, i) => <i key={i} className={score[i] === undefined ? '' : score[i] ? 'right' : 'wrong'} />)}</span></div>
    <p key={`p${n}`} className="show-prompt show-rise">{q.prompt}</p>
    <ul key={n} className="show-rise">{q.options.map((option, i) => {
      const state = picked === null ? '' : i === q.answer ? 'right' : i === picked ? 'wrong' : 'rest'
      return <li key={option}><button type="button" className={state} aria-disabled={picked !== null} onClick={() => { if (picked === null) { setPicked(i); setScore((all) => [...all, i === q.answer]) } }}>
        <span>{option}</span>{state === 'right' && <><Check size={15} aria-hidden="true" /><span className="sr-only">Correct answer</span></>}{state === 'wrong' && <><X size={15} aria-hidden="true" /><span className="sr-only">Your answer</span></>}
      </button></li>
    })}</ul>
    <div className="show-answer" aria-live="polite">{picked !== null && <>
      <p><b>{picked === q.answer ? 'Right.' : 'Not quite.'}</b> {q.explanation}{ended && <> <b>You got {score.filter(Boolean).length} of {questions.length}.</b></>}</p>
      <button ref={next} type="button" className="btn btn-sm" onClick={() => { setPicked(null); setN((n + 1) % questions.length); if (ended) setScore([]) }}>{ended ? 'Start over' : 'Next question'}</button>
    </>}</div>
  </div>
}

/* ---------- Practice: size a trade so a stop can only cost 1%, then see how it turns out ---------- */

const ACCOUNT = 10_000, RISK = 100
const money = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v < 1000 ? 2 : 0 })
const signed = (v: number) => `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`

/** A made-up path with no lean either way, from the entry until it touches the stop or the target. */
function future(entry: number, stop: number, target: number) {
  const path = [entry], size = (entry - stop) * 0.36
  for (;;) {
    const v = path[path.length - 1] + (Math.random() - 0.5) * 2 * size
    if (v <= stop) return [...path, stop]
    if (v >= target) return [...path, target]
    path.push(v)
  }
}

function Practice({ auto }: { auto: boolean }) {
  const [gap, setGap] = useState(8)
  const [path, setPath] = useState<number[] | null>(null)
  const [at, setAt] = useState(0) // how far along the path, 0 to 1
  const [results, setResults] = useState<number[]>([])
  const inst = stocks[0]
  const values = useMemo(() => series(inst, '1M').points.map((p) => p.v), [inst])
  const entry = inst.last
  const stop = entry * (1 - gap / 100), target = entry * (1 + (2 * gap) / 100)
  const shares = Math.min(Math.floor(RISK / (entry - stop)), Math.floor(ACCOUNT / entry))
  // The scale covers the widest stop on offer, so the lines move and the price history stays still.
  const past = useMemo(() => plot(values, [entry * 0.85, entry * 1.3], 0, W * 0.45), [values, entry])
  const running = path !== null && at < 1

  const play = useCallback(() => { setAt(0); setPath(future(entry, stop, target)) }, [entry, stop, target])
  useEffect(() => {
    if (!path) return
    const settle = () => { setAt(1); setResults((all) => [...all, (path[path.length - 1] - entry) * shares]) }
    if (calm()) { settle(); return }
    const began = performance.now(), ms = Math.min(4200, 1600 + path.length * 25)
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.max(0, (now - began) / ms)
      if (t >= 1) { settle(); return }
      setAt(t); frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [path]) // eslint-disable-line react-hooks/exhaustive-deps -- moving the slider clears the path
  // Left alone, the sample plays one trade by itself.
  useEffect(() => {
    if (!auto) return
    const id = window.setTimeout(play, 1400)
    return () => window.clearTimeout(id)
  }, [auto, play])

  const drawn = path ? path.slice(0, Math.max(2, Math.ceil(at * path.length))) : null
  const price = drawn ? drawn[drawn.length - 1] : entry
  const spot = (i: number) => W * 0.45 + (i / Math.max(1, (path?.length ?? 2) - 1)) * W * 0.33
  const gain = (price - entry) * shares
  const total = results.reduce((sum, r) => sum + r, 0), won = results.filter((r) => r > 0).length
  const top = (v: number) => `${(past.y(v) / H) * 100}%`
  return <div className="show-card">
    <div className="show-head">
      <div><span className="show-label">Plan a trade in {inst.symbol} with a {money(ACCOUNT)} practice account</span><b>Buy {shares} {shares === 1 ? 'share' : 'shares'}</b>
        {path ? <span className={`show-pct ${gain >= 0 ? 'up' : 'down'}`}>{running ? 'Right now' : gain > 0 ? 'Target reached' : 'Stopped out'}: {signed(gain)}</span>
          : <span className="show-pct">If it goes wrong, you lose about {money(shares * (entry - stop))}</span>}</div>
      <button type="button" className="btn btn-sm show-play" onClick={play} disabled={running}><Play size={13} /> {results.length ? 'Play another' : 'Play it out'}</button>
    </div>
    <div className="show-plot plan">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="stroke" d={past.line} vectorEffect="non-scaling-stroke" />
        {drawn && <path className={`stroke ${gain >= 0 ? 'up' : 'down'}`} d={drawn.map((v, i) => `${i ? 'L' : 'M'}${spot(i).toFixed(1)},${past.y(v).toFixed(1)}`).join('')} vectorEffect="non-scaling-stroke" />}
      </svg>
      <span className="show-level target" style={{ top: top(target) }}><em>Target {money(target)}</em></span>
      <span className="show-level" style={{ top: top(entry) }}><em>Buy {money(entry)}</em></span>
      <span className="show-level stop" style={{ top: top(stop) }}><em>Stop {money(stop)}</em></span>
      {drawn && <i className={`show-now ${gain >= 0 ? 'up' : 'down'} ${running ? 'live' : ''}`} style={{ left: `${(spot(drawn.length - 1) / W) * 100}%`, top: top(price) }} />}
    </div>
    <label className="show-slider"><span>Stop <b>{gap}%</b> below your entry</span>
      <input type="range" min={3} max={15} value={gap} onChange={(e) => { setGap(Number(e.target.value)); setPath(null); setAt(0) }} aria-valuetext={`${gap} percent below entry, buy ${shares} shares`} /></label>
    <p className="show-note" role="status">{results.length && !running
      ? `${results.length} ${results.length === 1 ? 'trade' : 'trades'}: ${won} won, ${results.length - won} lost, ${signed(total)} overall. The next one could go either way.`
      : 'A wider stop means fewer shares, so the risk stays near 1% of the account.'}</p>
  </div>
}
