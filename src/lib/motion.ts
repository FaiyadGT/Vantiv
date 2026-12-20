import { useEffect, useRef, useState } from 'react'

/** Whether someone has asked their device for less motion. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Glides from the last value to the new one, so numbers roll instead of jumping. `from` is where the first glide starts. */
export function useGlide(value: number, ms = 600, from = value) {
  const [shown, setShown] = useState(() => (calm() ? value : from))
  const at = useRef(shown)
  useEffect(() => {
    const start = at.current, began = performance.now()
    if (start === value) return
    if (calm() || document.hidden) { at.current = value; setShown(value); return }
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / ms))
      at.current = t === 1 ? value : start + (value - start) * (1 - (1 - t) ** 3)
      setShown(at.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, ms])
  return shown
}
