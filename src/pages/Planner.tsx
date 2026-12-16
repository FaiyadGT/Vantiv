import { useDeferredValue, useId, useMemo } from 'react'
import { Info } from 'lucide-react'
import { Term } from '../components/Term'
import { XYChart } from '../components/XYChart'
import { useLocalStorage } from '../lib/hooks'
import { usd } from '../lib/paper'

type Inputs = { initial: number; monthly: number; years: number; stocks: number; fee: number; inflation: number; reinvest: boolean; real: boolean; goal: number }
const defaults: Inputs = { initial: 1000, monthly: 200, years: 30, stocks: 80, fee: 0.2, inflation: 2.5, reinvest: true, real: true, goal: 250000 }

// Long-run assumptions, stated on the page. They are rough, round numbers, not forecasts.
const STOCK = { growth: 0.09, vol: 0.16, income: 0.018 }
const BOND = { growth: 0.045, vol: 0.06, income: 0.04 }
const CORR = 0.1
const PATHS = 1000
const PCTS = [10, 25, 50, 75, 90] as const

function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Monthly Monte Carlo. Every run uses the same random draws, so changing one input changes only what it should. */
function simulate(p: Inputs, fee: number) {
  const months = p.years * 12, w = p.stocks / 100
  const rand = rng(20260101)
  const normal = () => { const u = Math.max(rand(), 1e-12), v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
  const sm = Math.log(1 + STOCK.growth) / 12, ss = STOCK.vol / Math.sqrt(12)
  const bm = Math.log(1 + BOND.growth) / 12, bs = BOND.vol / Math.sqrt(12)
  const income = (w * STOCK.income + (1 - w) * BOND.income) / 12
  const byYear: number[][] = Array.from({ length: p.years + 1 }, () => new Array(PATHS))
  const paidOut: number[] = new Array(PATHS).fill(0)
  for (let k = 0; k < PATHS; k++) {
    let value = p.initial
    byYear[0][k] = value
    for (let m = 1; m <= months; m++) {
      value += p.monthly
      const z1 = normal(), z2 = CORR * z1 + Math.sqrt(1 - CORR * CORR) * normal()
      let r = w * (Math.exp(sm + ss * z1) - 1) + (1 - w) * (Math.exp(bm + bs * z2) - 1)
      if (!p.reinvest) { paidOut[k] += value * income; r -= income }
      value = Math.max(0, value * (1 + r) * (1 - fee / 100 / 12))
      if (m % 12 === 0) byYear[m / 12][k] = value
    }
  }
  const pct = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor((q / 100) * sorted.length))]
  const rows = byYear.map((vals) => { const s = [...vals].sort((a, b) => a - b); return Object.fromEntries(PCTS.map((q) => [q, pct(s, q)])) as Record<(typeof PCTS)[number], number> })
  const final = byYear[p.years]
  return { rows, final, paidOut: [...paidOut].sort((a, b) => a - b)[Math.floor(PATHS / 2)] }
}

const money = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : usd(v, 0)

export function Planner() {
  const [saved, setSaved] = useLocalStorage<Inputs>('vantiv-planner', defaults)
  const inputs = { ...defaults, ...saved }
  const set = <K extends keyof Inputs>(k: K, v: Inputs[K]) => setSaved({ ...inputs, [k]: v })
  const p = useDeferredValue(inputs)
  const result = useMemo(() => {
    const base = simulate(p, p.fee)
    const noFee = p.fee > 0 ? simulate(p, 0) : base
    const deflate = (v: number, year: number) => p.real ? v / (1 + p.inflation / 100) ** year : v
    const years = Array.from({ length: p.years + 1 }, (_, i) => i)
    const band = (q: (typeof PCTS)[number]) => years.map((y) => deflate(base.rows[y][q], y))
    const contributed = years.map((y) => deflate(p.initial + p.monthly * 12 * y, y))
    const goalReal = p.goal
    const hits = base.final.filter((v) => deflate(v, p.years) >= goalReal).length / PATHS
    return {
      years, contributed, p10: band(10), p25: band(25), p50: band(50), p75: band(75), p90: band(90), hits,
      feeCost: deflate(noFee.rows[p.years][50] - base.rows[p.years][50], p.years),
      paidOut: deflate(base.paidOut, p.years),
      putIn: p.initial + p.monthly * 12 * p.years,
    }
  }, [p])
  const last = result.years.length - 1
  const unit = inputs.real ? 'in today’s dollars' : 'in future dollars'

  return <div className="page tool-page">
    <header className="page-head"><div><h1>Goal planner</h1><p className="page-sub">See the range of ways long-term investing could turn out, and how fees, inflation and your mix change it.</p></div></header>
    <div className="planner-grid">
      <section className="card planner-inputs" aria-labelledby="plan-in">
        <h2 id="plan-in">Your plan</h2>
        <NumberField label="Starting amount" value={inputs.initial} min={0} max={10_000_000} step={100} prefix="$" onChange={(v) => set('initial', v)} />
        <NumberField label="Added each month" value={inputs.monthly} min={0} max={100_000} step={25} prefix="$" onChange={(v) => set('monthly', v)} />
        <RangeField label="Years" value={inputs.years} min={1} max={50} step={1} display={`${inputs.years} years`} onChange={(v) => set('years', v)} />
        <RangeField label={<>Mix: stocks / <Term id="bond">bonds</Term></>} value={inputs.stocks} min={0} max={100} step={10} display={`${inputs.stocks}% / ${100 - inputs.stocks}%`} onChange={(v) => set('stocks', v)} />
        <RangeField label={<>Yearly fee (<Term id="expense-ratio">expense ratio</Term>)</>} value={inputs.fee} min={0} max={2} step={0.05} display={`${inputs.fee.toFixed(2)}%`} onChange={(v) => set('fee', v)} />
        <RangeField label={<><Term id="inflation">Inflation</Term></>} value={inputs.inflation} min={0} max={8} step={0.5} display={`${inputs.inflation.toFixed(1)}% a year`} onChange={(v) => set('inflation', v)} />
        <NumberField label="Goal" value={inputs.goal} min={0} max={100_000_000} step={1000} prefix="$" onChange={(v) => set('goal', v)} />
        <label className="check-row"><input type="checkbox" checked={inputs.reinvest} onChange={(e) => set('reinvest', e.target.checked)} /> Reinvest <Term id="dividend">dividends</Term> and interest</label>
        <label className="check-row"><input type="checkbox" checked={inputs.real} onChange={(e) => set('real', e.target.checked)} /> Show in today’s dollars (after inflation)</label>
        <button type="button" className="link-btn" onClick={() => setSaved(defaults)}>Reset to the example</button>
      </section>
      <div className="planner-out">
        <section className="card" aria-labelledby="plan-out">
          <h2 id="plan-out">After {inputs.years} years</h2>
          <div className="tile-row">
            <div className="tile"><span className="muted small">Middle outcome</span><b>{money(result.p50[last])}</b><span className="muted small">half did better, half worse</span></div>
            <div className="tile"><span className="muted small">Weaker years (1 in 10 worse)</span><b>{money(result.p10[last])}</b></div>
            <div className="tile"><span className="muted small">Strong years (1 in 10 better)</span><b>{money(result.p90[last])}</b></div>
            <div className="tile"><span className="muted small">Reached your {money(inputs.goal)} goal</span><b>{Math.round(result.hits * 100)}%</b><span className="muted small">of {PATHS.toLocaleString()} simulations</span></div>
          </div>
          <XYChart label={`Simulated portfolio value over ${inputs.years} years, ${unit}: middle outcome ${money(result.p50[last])}, range ${money(result.p10[last])} to ${money(result.p90[last])}`}
            xs={result.years} height={280} tableX="Year"
            bands={[{ name: '1 in 10 to 9 in 10', lo: result.p10, hi: result.p90, strength: 1 }, { name: 'Middle half', lo: result.p25, hi: result.p75, strength: 2 }]}
            series={[{ name: 'Middle outcome', values: result.p50, tone: 'accent', label: true }, { name: 'Money you put in', values: result.contributed, tone: 'muted', dashed: true }]}
            formatX={(y) => `Year ${Math.round(y)}`} formatY={money} />
          <p className="muted small">Values {unit}. The shading shows where most simulated outcomes landed; reality can fall outside it.</p>
        </section>
        <section className="card" aria-labelledby="plan-lessons">
          <h2 id="plan-lessons">What changes the result</h2>
          <ul className="plan-insights">
            <li><b>You put in {usd(result.putIn, 0)}</b>{inputs.real ? ' (before inflation)' : ''}. In the middle outcome, growth adds {money(Math.max(0, result.p50[last] - result.contributed[last]))} on top{inputs.real ? ' in today’s dollars' : ''}. <Term id="compounding">Compounding</Term> does most of that work.</li>
            {inputs.fee > 0 && <li><b>Fees cost about {money(result.feeCost)}</b> over {inputs.years} years in the middle outcome. A {inputs.fee.toFixed(2)}% fee sounds small, but it’s taken every year from a growing balance.</li>}
            {!inputs.reinvest && <li><b>Without reinvesting</b>, about {money(result.paidOut)} of income would be paid out to you instead of compounding.</li>}
            {inputs.real && inputs.inflation > 0 && <li><b>Inflation</b> at {inputs.inflation}% halves what a dollar buys about every {Math.round(70 / inputs.inflation)} years, so future amounts are shown in today’s money.</li>}
            <li><b>More stocks</b> usually means a higher middle outcome but a wider range and deeper drops along the way. Try moving the mix slider and watch the shading.</li>
          </ul>
        </section>
      </div>
    </div>
    <p className="notice"><Info size={15} /> <span>This is a simulation for learning, not a forecast or advice. It assumes stocks grow about {STOCK.growth * 100}% a year in a typical year and swing about {STOCK.vol * 100}%; bonds {BOND.growth * 100}% and {BOND.vol * 100}%. It rebalances monthly and ignores taxes. Real returns can be much better or worse.</span></p>
  </div>
}

function NumberField({ label, value, min, max, step, prefix, onChange }: { label: string; value: number; min: number; max: number; step: number; prefix?: string; onChange: (v: number) => void }) {
  return <label className="field">{label}
    <span className="input-affix">{prefix && <span aria-hidden="true">{prefix}</span>}<input type="number" className="input" inputMode="decimal" min={min} max={max} step={step} value={value}
      onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))) }} /></span>
  </label>
}

function RangeField({ label, value, min, max, step, display, onChange }: { label: React.ReactNode; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void }) {
  const id = useId()
  return <div className="field range-field">
    <div className="range-head"><label htmlFor={id}>{label}</label><output htmlFor={id}>{display}</output></div>
    <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={display}
      onChange={(e) => onChange(Number(e.target.value))} />
  </div>
}
