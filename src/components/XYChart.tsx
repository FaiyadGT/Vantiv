import { useEffect, useMemo, useRef, useState } from 'react'

export type XYSeries = { name: string; values: number[]; tone: 'accent' | 'muted' | 'up' | 'down'; dashed?: boolean; label?: boolean }
export type XYBand = { name: string; lo: number[]; hi: number[]; strength: 1 | 2 }
export type XYMarker = { x: number; label: string; anchor?: 'start' | 'end' }

const PAD_TOP = 14
const PAD_BOTTOM = 26
const PAD_RIGHT = 64

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) { min -= 1; max += 1 }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => raw <= s) ?? 10 * mag
  const out: number[] = []
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) out.push(Math.round(t / step) * step)
  return out
}

/**
 * A line chart over a numeric x axis with optional shaded bands, vertical markers and a zero line.
 * Hover, touch or the arrow keys move a crosshair; every value is also available as a table.
 */
export function XYChart({ xs, series, bands = [], markers = [], zero = false, height = 260, label, formatX, formatY, tableX, tableRows }: {
  xs: number[]; series: XYSeries[]; bands?: XYBand[]; markers?: XYMarker[]; zero?: boolean; height?: number; label: string
  formatX: (x: number) => string; formatY: (y: number) => string; tableX?: string; tableRows?: number[]
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const geo = useMemo(() => {
    const all = [...series.flatMap((s) => s.values), ...bands.flatMap((b) => [...b.lo, ...b.hi]), ...(zero ? [0] : [])].filter(Number.isFinite)
    let lo = Math.min(...all), hi = Math.max(...all)
    const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1
    lo -= pad; hi += pad
    const ticks = niceTicks(lo, hi)
    lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1])
    const plotW = width - PAD_RIGHT, plotH = height - PAD_TOP - PAD_BOTTOM
    const x0 = xs[0], x1 = xs[xs.length - 1]
    const x = (v: number) => ((v - x0) / (x1 - x0 || 1)) * plotW
    const y = (v: number) => PAD_TOP + (1 - (v - lo) / (hi - lo || 1)) * plotH
    return { ticks, plotW, plotH, x, y }
  }, [series, bands, zero, xs, width, height])
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${geo.x(xs[i]).toFixed(1)},${geo.y(v).toFixed(1)}`).join('')
  const area = (b: XYBand) => `${path(b.hi)}${b.lo.map((_, i) => i).reverse().map((i) => `L${geo.x(xs[i]).toFixed(1)},${geo.y(b.lo[i]).toFixed(1)}`).join('')}Z`
  const xTicks = niceTicks(xs[0], xs[xs.length - 1], Math.max(2, Math.min(6, Math.floor(width / 110)))).filter((t) => t >= xs[0] && t <= xs[xs.length - 1])

  function indexAt(clientX: number) {
    const r = wrap.current?.getBoundingClientRect()
    if (!r) return null
    const px = clientX - r.left
    let best = 0
    xs.forEach((v, i) => { if (Math.abs(geo.x(v) - px) < Math.abs(geo.x(xs[best]) - px)) best = i })
    return best
  }
  const tipLeft = hover === null ? 0 : Math.min(Math.max(geo.x(xs[hover]) - 90, 0), Math.max(0, geo.plotW - 180))
  const rows = tableRows ?? xs.map((_, i) => i).filter((i) => xs.length <= 25 || i % Math.ceil(xs.length / 25) === 0 || i === xs.length - 1)
  const labeled = series.filter((s) => s.label)

  return <div className="xy-wrap">
    <div className="chart" ref={wrap} style={{ height }}>
      <svg width={width} height={height} role="img" aria-label={label} tabIndex={0}
        onMouseMove={(e) => setHover(indexAt(e.clientX))} onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => setHover(indexAt(e.touches[0].clientX))} onTouchMove={(e) => setHover(indexAt(e.touches[0].clientX))}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); setHover((h) => Math.max(0, Math.min(xs.length - 1, (h ?? (e.key === 'ArrowRight' ? -1 : xs.length)) + (e.key === 'ArrowRight' ? 1 : -1)))) }
          else if (e.key === 'Home') { e.preventDefault(); setHover(0) } else if (e.key === 'End') { e.preventDefault(); setHover(xs.length - 1) } else if (e.key === 'Escape') setHover(null)
        }}>
        {geo.ticks.map((t) => <g key={t}>
          <line className="chart-grid" x1={0} x2={geo.plotW} y1={geo.y(t)} y2={geo.y(t)} />
          <text className="chart-axis" x={geo.plotW + 8} y={geo.y(t)} dy="0.32em">{formatY(t)}</text>
        </g>)}
        {xTicks.map((t) => <text key={t} className="chart-axis" x={geo.x(t)} y={height - 6} textAnchor="middle">{formatX(t)}</text>)}
        {bands.map((b) => <path key={b.name} className={`xy-band s${b.strength}`} d={area(b)} />)}
        {zero && <line className="xy-zero" x1={0} x2={geo.plotW} y1={geo.y(0)} y2={geo.y(0)} />}
        {markers.map((m) => <g key={m.label} className="xy-marker">
          <line x1={geo.x(m.x)} x2={geo.x(m.x)} y1={PAD_TOP} y2={PAD_TOP + geo.plotH} />
          <text x={geo.x(m.x) + (m.anchor === 'start' ? 4 : m.anchor === 'end' ? -4 : 0)} y={PAD_TOP - 4} textAnchor={m.anchor ?? (geo.x(m.x) < 40 ? 'start' : geo.x(m.x) > geo.plotW - 40 ? 'end' : 'middle')}>{m.label}</text>
        </g>)}
        {series.map((s) => <path key={s.name} className={`xy-line ${s.tone} ${s.dashed ? 'dashed' : ''}`} d={path(s.values)} />)}
        {labeled.map((s) => { const v = s.values[s.values.length - 1]; return <text key={s.name} className="xy-end-label" x={geo.plotW - 4} y={geo.y(v)} dy={-8} textAnchor="end">{s.name}</text> })}
        {hover !== null && <>
          <line className="chart-crosshair" x1={geo.x(xs[hover])} x2={geo.x(xs[hover])} y1={PAD_TOP} y2={PAD_TOP + geo.plotH} />
          {series.map((s) => <circle key={s.name} className={`xy-dot ${s.tone}`} cx={geo.x(xs[hover])} cy={geo.y(s.values[hover])} r={4} />)}
        </>}
      </svg>
      {hover !== null && <div className="chart-tip xy-tip" style={{ left: tipLeft }} aria-live="polite">
        <b>{formatX(xs[hover])}</b>
        {series.map((s) => <span key={s.name}><i className={`xy-key ${s.tone} ${s.dashed ? 'dashed' : ''}`} />{s.name}: {formatY(s.values[hover])}</span>)}
        {bands.map((b) => <span key={b.name}><i className={`xy-key band s${b.strength}`} />{b.name}: {formatY(b.lo[hover])} – {formatY(b.hi[hover])}</span>)}
      </div>}
    </div>
    {(series.length + bands.length) > 1 && <div className="xy-legend" aria-hidden="true">
      {series.map((s) => <span key={s.name}><i className={`xy-key ${s.tone} ${s.dashed ? 'dashed' : ''}`} />{s.name}</span>)}
      {bands.map((b) => <span key={b.name}><i className={`xy-key band s${b.strength}`} />{b.name}</span>)}
    </div>}
    <div className="chart-data">
      <button type="button" className="link-btn" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)}>{showTable ? 'Hide data table' : 'Show data as a table'}</button>
      {showTable && <div className="table-scroll chart-table"><table className="table compact">
        <caption className="sr-only">{label}</caption>
        <thead><tr><th scope="col">{tableX ?? 'x'}</th>{series.map((s) => <th key={s.name} scope="col" className="num">{s.name}</th>)}{bands.map((b) => <th key={b.name} scope="col" className="num">{b.name}</th>)}</tr></thead>
        <tbody>{rows.map((i) => <tr key={i}><td>{formatX(xs[i])}</td>{series.map((s) => <td key={s.name} className="num">{formatY(s.values[i])}</td>)}{bands.map((b) => <td key={b.name} className="num">{formatY(b.lo[i])} – {formatY(b.hi[i])}</td>)}</tr>)}</tbody>
      </table></div>}
    </div>
  </div>
}
