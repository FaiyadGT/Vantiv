import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Point } from '../lib/market'
import type { Overlay } from '../lib/indicators'

function niceStep(span: number, count: number) {
  const raw = span / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const n = raw / magnitude
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * magnitude
}

const PAD_RIGHT = 64, PAD_TOP = 10, PAD_BOTTOM = 26

export function PriceChart({ points, format, height = 260, label, overlays = [] }: { points: Point[]; format: (v: number) => string; height?: number; label: string; overlays?: Overlay[] }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [hover, setHover] = useState<number | null>(null)

  useLayoutEffect(() => {
    const element = wrap.current
    if (!element) return
    setWidth(Math.max(240, Math.floor(element.getBoundingClientRect().width)))
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => setHover(null), [points])

  const up = points[points.length - 1].v >= points[0].v
  const geo = useMemo(() => {
    const values = [...points.map((p) => p.v), ...overlays.flatMap((o) => o.values.filter((v): v is number => v !== null))]
    const min = Math.min(...values), max = Math.max(...values)
    const step = niceStep(max - min || max * 0.01 || 1, 4)
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step
    const ticks: number[] = []
    for (let t = lo; t <= hi + step / 2; t += step) ticks.push(t)
    const plotW = width - PAD_RIGHT, plotH = height - PAD_TOP - PAD_BOTTOM
    const x = (i: number) => (i / (points.length - 1)) * plotW
    const y = (v: number) => PAD_TOP + (1 - (v - lo) / (hi - lo || 1)) * plotH
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
    const area = `${line}L${plotW},${PAD_TOP + plotH}L0,${PAD_TOP + plotH}Z`
    let xTicks = points.map((p, i) => ({ i, text: p.tick })).filter((t): t is { i: number; text: string } => Boolean(t.text))
    const maxTicks = Math.max(2, Math.min(6, Math.floor(plotW / 80)))
    if (xTicks.length > maxTicks) { const k = Math.ceil(xTicks.length / maxTicks); xTicks = xTicks.filter((_, j) => j % k === 0) }
    const digits = step < 1 ? 2 : 0
    const extra = overlays.map((o) => o.values.map((v, i) => (v === null ? '' : `${o.values[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(''))
    return { ticks, x, y, line, area, plotW, plotH, xTicks, digits, extra }
  }, [points, width, height, overlays])

  function pointAt(clientX: number) {
    const rect = wrap.current?.getBoundingClientRect()
    if (!rect) return null
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / geo.plotW))
    return Math.round(ratio * (points.length - 1))
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1
    setHover((current) => {
      const start = current ?? points.length - 1
      return Math.min(points.length - 1, Math.max(0, start + (event.key === 'ArrowRight' ? step : -step)))
    })
  }

  const active = hover === null ? null : points[hover]
  const tipLeft = hover === null ? 0 : Math.min(Math.max(geo.x(hover) - 80, 0), geo.plotW - 160)

  return <div className="chart" ref={wrap} style={{ height }}>
    <svg width={width} height={height} tabIndex={0} role="img" aria-label={`${label} price chart. Use left and right arrow keys to inspect values.`}
      onPointerMove={(event) => setHover(pointAt(event.clientX))} onPointerLeave={() => setHover(null)} onKeyDown={onKeyDown} onBlur={() => setHover(null)}>
      {geo.ticks.map((t) => <g key={t}>
        <line className="chart-grid" x1={0} x2={geo.plotW} y1={geo.y(t)} y2={geo.y(t)} />
        <text className="chart-axis" x={geo.plotW + 10} y={geo.y(t)} dy="0.32em">{t.toLocaleString('en-US', { minimumFractionDigits: geo.digits, maximumFractionDigits: geo.digits })}</text>
      </g>)}
      <line className="chart-baseline" x1={0} x2={geo.plotW} y1={geo.y(points[0].v)} y2={geo.y(points[0].v)} />
      <path className={`chart-area ${up ? 'up' : 'down'}`} d={geo.area} />
      <path className={`chart-line ${up ? 'up' : 'down'}`} d={geo.line} />
      {geo.extra.map((d, i) => <path key={overlays[i].name} className={`chart-overlay o${i}`} d={d} />)}
      {geo.xTicks.map((t) => {
        const x = geo.x(t.i)
        return <text key={t.i} className="chart-axis" x={x} y={height - 6} textAnchor={x < 24 ? 'start' : x > geo.plotW - 24 ? 'end' : 'middle'}>{t.text}</text>
      })}
      {active && hover !== null && <g>
        <line className="chart-crosshair" x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD_TOP} y2={PAD_TOP + geo.plotH} />
        <circle className={`chart-dot ${up ? 'up' : 'down'}`} cx={geo.x(hover)} cy={geo.y(active.v)} r={4} />
      </g>}
    </svg>
    {active && hover !== null && <div className="chart-tip" style={{ left: tipLeft }}><b>{format(active.v)}</b><span>{active.label}</span>
      {overlays.map((o, i) => o.values[hover] != null && <span key={o.name} className="chart-tip-overlay"><i className={`o${i}`} />{o.name} {format(o.values[hover]!)}</span>)}</div>}
    {overlays.length > 0 && <div className="chart-legend" aria-hidden="true">{overlays.map((o, i) => <span key={o.name}><i className={`o${i}`} />{o.name}</span>)}</div>}
  </div>
}

export function Sparkline({ points, width = 72, height = 24 }: { points: Point[]; width?: number; height?: number }) {
  const values = points.map((p) => p.v)
  const min = Math.min(...values), max = Math.max(...values)
  const coords = values.map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(2 + (1 - (v - min) / (max - min || 1)) * (height - 4)).toFixed(1)}`).join(' ')
  const up = values[values.length - 1] >= values[0]
  return <svg className={`spark ${up ? 'up' : 'down'}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><polyline points={coords} /></svg>
}
