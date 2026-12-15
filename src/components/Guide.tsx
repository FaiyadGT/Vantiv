import { ArrowRight, Check, Compass, X } from 'lucide-react'
import { steps, type Guide, type StepId } from '../lib/guide'

/** The getting-started checklist on the Overview page. */
export function GuideCard({ guide, onAddTicker }: { guide: Guide; onAddTicker: () => void }) {
  if (!guide.visible) return null
  return <section className="card guide" aria-labelledby="guide-title">
    <div className="card-head">
      <h2 id="guide-title"><Compass size={15} /> {guide.complete ? 'You’re set up' : 'Getting started'}</h2>
      <div className="row-gap">
        <span className="muted small">{guide.count} of {guide.total} done</span>
        {!guide.complete && <button className="icon-btn" aria-label="Hide the getting started guide" title="Hide guide" onClick={guide.dismiss}><X size={15} /></button>}
      </div>
    </div>
    <div className="progress" role="progressbar" aria-label="Getting started progress" aria-valuemin={0} aria-valuemax={guide.total} aria-valuenow={guide.count}><i style={{ width: `${(guide.count / guide.total) * 100}%` }} /></div>
    {guide.complete
      ? <div className="guide-done"><p>You’ve added a ticker, read a chart, placed a practice trade and reviewed it. That loop (plan, trade, review) is the whole game. The coach will flag habits as you go, and lessons are picked from your mistakes.</p>
        <button className="btn btn-primary btn-sm" onClick={guide.finish}>Done</button></div>
      : <ol className="guide-steps">{steps.map((s, i) => {
        const done = guide.done[s.id], current = guide.current === s.id
        return <li key={s.id} className={`${done ? 'done' : ''} ${current ? 'current' : ''}`} aria-current={current ? 'step' : undefined}>
          <span className="guide-num" aria-hidden="true">{done ? <Check size={13} /> : i + 1}</span>
          <div>
            <b>{s.title}</b><span className="sr-only">{done ? ' (done)' : current ? ' (next step)' : ''}</span>
            {!done && <p>{s.body}</p>}
          </div>
          {!done && (s.id === 'watch'
            ? <button className={`btn btn-sm ${current ? 'btn-primary' : ''}`} onClick={onAddTicker}>{s.action}</button>
            : <a className={`btn btn-sm ${current ? 'btn-primary' : ''}`} href={s.href}>{s.action} <ArrowRight size={13} /></a>)}
        </li>
      })}</ol>}
  </section>
}

const tips: Record<Exclude<StepId, 'watch'>, { title: string; points: string[] }> = {
  chart: { title: 'How to read this chart', points: [
    'The line is the price over the range you pick with the buttons on the right: 1D is today in 5-minute steps, 5Y is five years of weekly prices.',
    'Green means the price is higher than at the start of the range; red means lower. The dotted line marks that starting price.',
    'The percentage next to the price is the change over the range, so the same stock can be up over 1Y and down for 1D.',
    'Hover, or focus the chart and use the arrow keys, to read the exact price at any point. “Show data as a table” lists the values.',
  ] },
  trade: { title: 'Your first practice trade', points: [
    'Pick a ticker above, then choose Buy and a number of shares. It’s virtual money at real prices.',
    'Fill in the trade plan: why you’re buying, a stop (where you’d admit you’re wrong) and a target. Keep the possible loss small, around 2% of the account at most.',
    'Press Buy. Sell later to close it; the coach then reviews the trade.',
  ] },
  review: { title: 'Review a trade', points: [
    'Open a trade below to see its replay and the coach’s notes.',
    'Write what happened and what you’d do differently, tag any mistakes, and rate how well you followed your plan.',
    'Press “Save entry”. Over time the journal shows which setups work for you and which mistakes cost the most.',
  ] },
}

/** A short how-to shown on the page where the next guide step happens. */
export function GuideTip({ guide, step, onDone }: { guide: Guide; step: Exclude<StepId, 'watch'>; onDone?: () => void }) {
  if (!guide.visible || guide.current !== step) return null
  const tip = tips[step]
  return <aside className="guide-tip" aria-label={`Getting started: ${tip.title}`}>
    <div className="guide-tip-head"><b><Compass size={14} /> {tip.title}</b><span className="muted small">Step {steps.findIndex((s) => s.id === step) + 1} of {guide.total}</span></div>
    <ul>{tip.points.map((p) => <li key={p}>{p}</li>)}</ul>
    <div className="row-gap">
      {onDone && <button className="btn btn-primary btn-sm" onClick={onDone}>Got it</button>}
      {step === 'chart' && <a className="btn btn-sm" href="#/learn/chart-reading">Take the chart lesson</a>}
      <button className="link-btn" onClick={guide.dismiss}>Hide the guide</button>
    </div>
  </aside>
}
