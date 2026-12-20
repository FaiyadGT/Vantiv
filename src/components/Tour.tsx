import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CandlestickChart, Compass, LayoutGrid, List, NotebookPen, X } from 'lucide-react'
import { Logo } from './Logo'
import { navigate, useFocusTrap, useMedia, type Page } from '../lib/hooks'

type Step = {
  id: string
  title: string
  body: string
  /** Element to spotlight. Without one, the step fills the screen. */
  target?: string
  /** Page to show behind the overlay while this step is open. */
  page?: Page
  /** On a phone the sidebar is a drawer; open it for steps that point into it. */
  drawer?: boolean
}

const steps: Step[] = [
  { id: 'welcome', title: 'Welcome to VANTIV', body: 'Learn how investing works, then practice with virtual money at real market prices. This tour shows you where everything is. It takes about a minute.' },
  { id: 'nav', title: 'Everything starts from the menu', target: '.sidebar .nav[aria-label="Main"]', drawer: true, page: 'overview',
    body: 'These five pages are the heart of the app. The next few steps open each one so you can see what it’s for.' },
  { id: 'overview', title: 'Overview', target: '.sidebar a[href="#/overview"]', drawer: true, page: 'overview',
    body: 'Your home page: the major indexes, a chart for any ticker, your watchlist and the day’s biggest movers.' },
  { id: 'watchlist', title: 'Watchlist', target: '.sidebar a[href="#/watchlist"]', drawer: true, page: 'watchlist',
    body: 'The stocks and funds you follow, with today’s change and a one-month trend. Set price alerts here too.' },
  { id: 'trade', title: 'Paper trading', target: '.sidebar a[href="#/trade"]', drawer: true, page: 'trade',
    body: 'Practice buying and selling with $100,000 of virtual money. Nothing here is a real trade, so mistakes cost nothing.' },
  { id: 'journal', title: 'Journal', target: '.sidebar a[href="#/journal"]', drawer: true, page: 'journal',
    body: 'Every paper trade lands here. Write down why you traded and how it went, and the coach points out habits worth fixing.' },
  { id: 'learn', title: 'Learn', target: '.sidebar a[href="#/learn"]', drawer: true, page: 'learn',
    body: 'Short lessons with quizzes, from the basics to options and valuation. Pick a learning path for a goal, or browse by topic.' },
  { id: 'tools', title: 'More ways to practice', target: '.sidebar .nav-tools', drawer: true, page: 'learn',
    body: 'Research a company, replay past markets day by day, try options, plan a long-term goal, or join a class with a code from your teacher.' },
  { id: 'search', title: 'Search anything', target: '.search-trigger', page: 'overview',
    body: 'Find a lesson, jump to a page or look up a ticker. Press Ctrl K (⌘ K on a Mac) from anywhere to open it.' },
  { id: 'bell', title: 'Price alerts', target: '.topbar .bell', page: 'overview',
    body: 'When an alert you set is triggered, the bell shows a count. Select it to see your alerts.' },
  { id: 'account', title: 'Theme and your account', target: '.topbar-right', page: 'overview',
    body: 'See whether the US market is open, switch between light and dark, and open Settings from your initials to change your name, password or download your data.' },
  { id: 'help', title: 'Help is always here', target: '.sidebar a[href="#/help"]', drawer: true, page: 'overview',
    body: 'Answers to common questions, keyboard shortcuts, and a button to take this tour again.' },
  { id: 'done', title: 'You’re all set', page: 'overview',
    body: 'The Getting started checklist on the Overview walks you through your first ticker, chart and paper trade. Take it one step at a time.' },
]

const PAD = 6
const CARD_W = 340

type Rect = { top: number; left: number; width: number; height: number }

/** A full-screen walkthrough of the app's layout for new accounts. Can be skipped at any point. */
export function Tour({ name, onClose, onMenu }: {
  name: string
  /** Called with 'done' when finished and 'skipped' when closed early. */
  onClose: (how: 'done' | 'skipped') => void
  /** Opens or closes the phone menu drawer. */
  onMenu: (open: boolean) => void
}) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  const phone = useMedia('(max-width: 860px)')
  const trap = useFocusTrap<HTMLDivElement>()
  const startedOn = useRef(window.location.hash)
  const step = steps[index]
  const fullScreen = !step.target
  const last = index === steps.length - 1

  // Show the step's page behind the overlay, and open the menu drawer on a phone when the step points into it.
  useEffect(() => {
    if (step.page && !window.location.hash.startsWith(`#/${step.page}`)) navigate(step.page)
    onMenu(Boolean(phone && step.drawer))
  }, [step, phone, onMenu])

  // Measure the spotlighted element, again once page changes and the drawer animation have settled.
  const measure = useCallback(() => {
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null
    if (!el) { setRect(null); return }
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) { setRect(null); return }
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
  }, [step])
  useLayoutEffect(() => {
    measure()
    const timers = [120, 280, 500].map((ms) => window.setTimeout(measure, ms))
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => { timers.forEach(clearTimeout); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true) }
  }, [measure])

  // Each step's heading takes focus so screen readers read it.
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [index])

  const close = useCallback((how: 'done' | 'skipped') => {
    onMenu(false)
    if (how === 'done') navigate('overview')
    else if (startedOn.current && window.location.hash !== startedOn.current) window.location.hash = startedOn.current
    onClose(how)
  }, [onClose, onMenu])

  const next = useCallback(() => (last ? close('done') : setIndex((i) => i + 1)), [last, close])
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close('skipped') }
      else if (e.key === 'ArrowRight' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); next() }
      else if (e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); back() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, next, back, index])

  const cardStyle = placeCard(rect, phone)
  const progress = `Step ${index + 1} of ${steps.length}`

  return <div className={`tour ${fullScreen ? 'tour-full' : ''}`} ref={trap} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
    {/* Blocks the page underneath; the spotlight is a hole drawn with a large shadow. */}
    <div className="tour-blocker" aria-hidden="true" />
    {!fullScreen && rect && <div className="tour-spotlight" aria-hidden="true" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />}
    {!fullScreen && !rect && <div className="tour-dim" aria-hidden="true" />}

    {fullScreen
      ? <div className="tour-hero">
        <div className="tour-hero-card">
          <span className="tour-logo" aria-hidden="true">{index === 0 ? <Logo size={40} /> : <Compass size={30} />}</span>
          <h1 id="tour-title" ref={heading} tabIndex={-1}>{index === 0 && name ? `Welcome to VANTIV, ${name}` : step.title}</h1>
          <p id="tour-body">{step.body}</p>
          {index === 0 && <ul className="tour-preview" aria-label="What’s inside">
            <li><LayoutGrid size={16} aria-hidden="true" /> Markets at a glance</li>
            <li><List size={16} aria-hidden="true" /> A watchlist with alerts</li>
            <li><CandlestickChart size={16} aria-hidden="true" /> Paper trading</li>
            <li><NotebookPen size={16} aria-hidden="true" /> A trade journal and coach</li>
            <li><BookOpen size={16} aria-hidden="true" /> Lessons and quizzes</li>
          </ul>}
          <div className="tour-hero-actions">
            {index === 0
              ? <><button className="btn btn-primary btn-lg" onClick={next}>Show me around <ArrowRight size={16} /></button>
                <button className="btn btn-lg" onClick={() => close('skipped')}>Skip tour</button></>
              : <><button className="btn btn-primary btn-lg" onClick={next}>Start exploring <ArrowRight size={16} /></button>
                <button className="btn btn-lg" onClick={back}><ArrowLeft size={16} /> Back</button></>}
          </div>
          {index === 0 && <p className="tour-note">You can take the tour again any time from Help.</p>}
        </div>
      </div>
      : <div className={`tour-card ${phone ? 'docked' : ''}`} style={cardStyle}>
        <div className="tour-card-head">
          <span className="tour-count">{progress}</span>
          <button className="icon-btn" onClick={() => close('skipped')} aria-label="Skip tour" title="Skip tour"><X size={16} /></button>
        </div>
        <h2 id="tour-title" ref={heading} tabIndex={-1}>{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tour-dots" aria-hidden="true">{steps.map((s, i) => <i key={s.id} className={i === index ? 'on' : i < index ? 'past' : ''} />)}</div>
        <div className="tour-actions">
          <button className="link-btn" onClick={() => close('skipped')}>Skip tour</button>
          <span className="tour-nav">
            <button className="btn btn-sm" onClick={back}><ArrowLeft size={14} /> Back</button>
            <button className="btn btn-sm btn-primary" onClick={next}>Next <ArrowRight size={14} /></button>
          </span>
        </div>
      </div>}
    <p className="sr-only" aria-live="polite">{progress}: {step.title}</p>
  </div>
}

/** Put the step card beside the spotlight where it fits: right, then below, then above. Docked at the bottom on phones. */
function placeCard(rect: Rect | null, phone: boolean): React.CSSProperties {
  if (phone || !rect) return {}
  const vw = window.innerWidth, vh = window.innerHeight, gap = 14, h = 250
  const clampTop = (t: number) => Math.max(12, Math.min(t, vh - h - 12))
  const clampLeft = (l: number) => Math.max(12, Math.min(l, vw - CARD_W - 12))
  if (rect.left + rect.width + gap + CARD_W < vw - 12) return { top: clampTop(rect.top), left: rect.left + rect.width + gap }
  if (rect.top + rect.height + gap + h < vh) return { top: rect.top + rect.height + gap, left: clampLeft(rect.left + rect.width - CARD_W) }
  return { top: clampTop(rect.top - gap - h), left: clampLeft(rect.left) }
}
