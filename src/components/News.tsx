import { useEffect, useState } from 'react'
import { ExternalLink, Newspaper } from 'lucide-react'

type Item = { title: string; publisher: string; url: string; published_at: number | null; tickers: string[] }
const cache = new Map<string, { at: number; items: Item[]; error?: string }>()

function ago(seconds: number | null) {
  if (!seconds) return ''
  const minutes = Math.round((Date.now() / 1000 - seconds) / 60)
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days < 7 ? `${days} d ago` : new Date(seconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Recent headlines for a symbol. Links open the publisher's site in a new tab. */
export function News({ symbol, count = 5, title = 'News' }: { symbol: string; count?: number; title?: string }) {
  const [state, setState] = useState<{ items: Item[]; error?: string } | null>(() => cache.get(symbol) ?? null)
  useEffect(() => {
    let live = true
    const hit = cache.get(symbol)
    if (hit && Date.now() - hit.at < 5 * 60_000) { setState(hit); return }
    setState(null)
    fetch(`/api/market/news?symbol=${encodeURIComponent(symbol)}&count=${count}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { items: Item[]; error?: string }) => { const entry = { at: Date.now(), items: body.items, error: body.error }; cache.set(symbol, entry); if (live) setState(entry) })
      .catch(() => { if (live) setState({ items: [], error: 'News is unavailable right now.' }) })
    return () => { live = false }
  }, [symbol, count])

  return <div className="news">
    <div className="news-head"><h3><Newspaper size={14} /> {title} <span>{symbol}</span></h3><span className="muted small">Yahoo Finance</span></div>
    {state === null ? <p className="muted small">Loading headlines…</p>
      : state.items.length === 0 ? <p className="muted small">{state.error ?? `No recent headlines for ${symbol}.`}</p>
      : <ul>{state.items.slice(0, count).map((item) => <li key={item.url}>
        <a href={item.url} target="_blank" rel="noreferrer noopener">{item.title}<ExternalLink size={11} /></a>
        <span className="muted small">{item.publisher}{item.published_at ? ` · ${ago(item.published_at)}` : ''}</span>
      </li>)}</ul>}
    <p className="news-note muted small">Headlines are context, not advice. Ask what’s already priced in.</p>
  </div>
}
