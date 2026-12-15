import { freshness, type Entry } from '../lib/marketData'

/** How current a quote is (live, delayed, at close, sample or missing), with the detail for screen readers and on hover. */
export function FreshBadge({ entry, compact = false }: { entry: Entry | undefined; compact?: boolean }) {
  const f = freshness(entry)
  if (f.state === 'loading') return null
  const text = compact ? (f.state === 'sample' ? 'Sample' : f.state === 'error' ? 'No data' : f.label.replace(/^(As of|At close|Delayed) · /, '')) : f.label
  return <span className={`fresh ${f.state}`} title={f.detail}>
    <span className="fresh-dot" aria-hidden="true" />{compact && f.state === 'delayed' ? 'Delayed ' : ''}{text}<span className="sr-only">. {f.detail}</span>
  </span>
}
