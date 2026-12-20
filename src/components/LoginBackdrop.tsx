import type { Motion } from './LoginShowcase'

/*
 * Faint price lines and candlesticks drifting behind the sign-in screen. Every shape repeats after PERIOD and is
 * drawn twice, so sliding it left by one period loops without a seam. Only CSS transforms move, which keeps it cheap.
 */
const PERIOD = 1200, H = 600

/** A jagged line made of waves that each fit the period a whole number of times, so its two ends meet. */
function wander(seed: number, middle: number, size: number) {
  const waves = Array.from({ length: 22 }, (_, i) => ({ k: i + 1, at: Math.sin(seed * 91.7 + i * 47.3) * Math.PI * 4, a: size / (i + 1) ** 0.85 }))
  return (x: number) => middle + waves.reduce((sum, w) => sum + w.a * Math.sin((x / PERIOD) * Math.PI * 2 * w.k + w.at), 0)
}

function path(f: (x: number) => number) {
  let d = ''
  for (let x = 0; x <= PERIOD * 2; x += 8) d += `${x ? 'L' : 'M'}${x},${f(x % PERIOD).toFixed(1)}`
  return d
}

const back = path(wander(1, 190, 46)), front = path(wander(2, 430, 60))
const price = wander(3, 310, 62)
const STEP = 30
const candles = Array.from({ length: (PERIOD * 2) / STEP }, (_, i) => {
  const x = (i * STEP) % PERIOD, open = price(x), close = price((x + STEP) % PERIOD)
  const reach = 9 + 8 * Math.abs(Math.sin(x * 1.3))
  return { x: i * STEP + STEP / 2, up: close <= open, top: Math.min(open, close), tall: Math.max(3, Math.abs(close - open)), from: Math.min(open, close) - reach, to: Math.max(open, close) + reach }
})

export function LoginBackdrop({ motion }: { motion: Motion }) {
  const view = { viewBox: `0 0 ${PERIOD * 2} ${H}`, preserveAspectRatio: 'none' }
  return <div className={`login-bg ${motion.live ? 'live' : ''}`} aria-hidden="true">
    <svg className="slow" {...view}><path className="line" d={back} vectorEffect="non-scaling-stroke" /></svg>
    <svg className="mid" {...view}>{candles.map((c) => <g key={c.x} className={c.up ? 'up' : 'down'}>
      <line x1={c.x} x2={c.x} y1={c.from} y2={c.to} vectorEffect="non-scaling-stroke" /><rect x={c.x - 7} y={c.top} width={14} height={c.tall} rx={1.5} />
    </g>)}</svg>
    <svg className="fast" {...view}><path className="area" d={`${front}L${PERIOD * 2},${H}L0,${H}Z`} /><path className="line" d={front} vectorEffect="non-scaling-stroke" /></svg>
  </div>
}
