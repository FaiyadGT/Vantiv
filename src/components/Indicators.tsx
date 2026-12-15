import { useMemo, useState } from 'react'
import type { Point, Range } from '../lib/market'
import { barUnit, movingAverages, rsi, rsiNote, type Overlay } from '../lib/indicators'

/** Moving-average overlays and the latest 14-period RSI for a chart, behind one on/off switch. */
export function useIndicators(points: Point[] | undefined, range: Range, initial = false) {
  const [on, setOn] = useState(initial)
  const result = useMemo(() => {
    if (!points?.length) return { overlays: [] as Overlay[], rsi: null as number | null }
    return { overlays: movingAverages(points, range), rsi: rsi(points.map((p) => p.v)) }
  }, [points, range])
  return { on, setOn, range, overlays: on ? result.overlays : [], rsi: result.rsi, available: result.overlays.length > 0 }
}

export function IndicatorToggle({ on, setOn, range, rsi: value, available }: ReturnType<typeof useIndicators>) {
  return <div className="indicator-bar">
    <label><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Indicators</label>
    {on && !available && <span className="muted">Not enough bars on this range for moving averages; try 3M or 1Y.</span>}
    {on && value !== null && <span title="14-period relative strength index">RSI(14, {barUnit[range]}) <b>{value.toFixed(0)}</b> · {rsiNote(value)}</span>}
  </div>
}
