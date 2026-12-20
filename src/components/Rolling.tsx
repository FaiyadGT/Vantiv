import { useEffect, useRef, useState } from 'react'
import { useGlide } from '../lib/motion'

/**
 * A number that rolls to its value, and flashes green or red when a refresh really changes it.
 * Give it a `key` (such as the symbol) when it starts showing something else, so that isn't mistaken for a move.
 */
export function Rolling({ value, from, format }: { value: number; from?: number; format: (value: number) => string }) {
  const shown = useGlide(value, 900, from)
  const last = useRef(value)
  const [flash, setFlash] = useState<{ dir: 'up' | 'down'; n: number } | null>(null)
  useEffect(() => {
    if (value === last.current) return
    const dir = value > last.current ? 'up' : 'down'
    last.current = value
    setFlash((f) => ({ dir, n: (f?.n ?? 0) + 1 }))
  }, [value])
  return <span key={flash?.n ?? 0} className={`rolling ${flash ? `flash-${flash.dir}` : ''}`}>{format(shown)}</span>
}
