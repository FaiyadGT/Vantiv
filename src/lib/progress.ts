// Learning progress and preferences, saved to the signed-in account.
//
// Every change updates the screen immediately and is sent to the API. A copy is cached per account
// in this browser so pages render instantly, and changes made while the API is unreachable are
// queued and sent when it's back. The first time an account loads on a browser that still has
// progress from before accounts stored it, that progress is merged into the account (never lost).
import { useCallback, useEffect, useRef, useState } from 'react'

export type QuizKind = 'lesson' | 'section'
export type QuizRecord = { kind: QuizKind; best: number; last: number; total: number; attempts: number; updated_at?: string }
export type UserPrefs = Partial<Record<'theme' | 'range' | 'learn_level' | 'market_source' | 'guide' | 'guide_chart' | 'guide_watch' | 'learn_path' | 'tour', string>>
export type ChartLayout = { range: '1D' | '1W' | '1M' | '3M' | '1Y' | '5Y'; sma20: boolean; sma50: boolean; rsi: boolean; size: 'compact' | 'standard' | 'tall' }
export type NamedLayout = ChartLayout & { name: string }
export type ChartLayouts = { default: ChartLayout | null; saved: NamedLayout[] }
export type ProgressState = { completed: string[]; results: Record<string, QuizRecord>; settings: UserPrefs; chartLayouts?: ChartLayouts | null }
export type SyncStatus = 'loading' | 'saved' | 'saving' | 'offline'

type Op = { method: 'PUT' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown }
type ApiProgress = { completed: { lesson_id: string }[]; results: Record<string, QuizRecord>; settings: UserPrefs; chart_layouts?: ChartLayouts | null }

const EMPTY: ProgressState = { completed: [], results: {}, settings: {} }
const cacheKey = (id: number) => `vantiv-progress-${id}`
const outboxKey = (id: number) => `vantiv-progress-outbox-${id}`
const importedKey = (id: number) => `vantiv-progress-imported-${id}`
/** Section tests are stored under the same id the Learn routes use. */
export const sectionQuizId = (topicId: string) => `test-${topicId}`

function read<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback } catch { return fallback }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}
const fromApi = (data: ApiProgress): ProgressState => ({ completed: data.completed.map((c) => c.lesson_id), results: data.results ?? {}, settings: data.settings ?? {}, chartLayouts: data.chart_layouts ?? null })

/** Progress kept in this browser before it was saved to accounts. */
function legacyProgress() {
  const completed = read<string[]>('vantiv-learning-completed', [])
  const tests = read<Record<string, number>>('vantiv-section-tests', {})
  const section_best = Object.fromEntries(Object.entries(tests).map(([topic, best]) => [sectionQuizId(topic), best]))
  return completed.length || Object.keys(section_best).length ? { completed, section_best } : null
}

async function send(op: Op) {
  const response = await fetch(`/api/progress${op.path}`, {
    method: op.method, credentials: 'same-origin',
    headers: op.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: op.body === undefined ? undefined : JSON.stringify(op.body),
  })
  // 4xx (other than 401/408/429) means the request itself is bad; retrying won't help.
  if (!response.ok && (response.status >= 500 || [401, 408, 429].includes(response.status))) throw new Error(String(response.status))
  return response
}

export function useProgress(userId: number | null, demo = false) {
  const [state, setState] = useState<ProgressState>(() => (userId ? read(cacheKey(userId), EMPTY) : EMPTY))
  const [status, setStatus] = useState<SyncStatus>('loading')
  const user = useRef(userId)
  user.current = userId
  const flushing = useRef(false)
  // True until the account's copy has arrived. Saves made meanwhile mustn't mark progress as loaded,
  // or the app would treat the (empty) cached settings as the account's and overwrite them.
  const initialLoad = useRef(true)
  const editsWhileLoading = useRef<UserPrefs>({})

  // Keep the per-account cache current.
  useEffect(() => { if (userId && status !== 'loading') write(cacheKey(userId), state) }, [userId, state, status])

  const flush = useCallback(async () => {
    const id = user.current
    if (!id || flushing.current) return
    flushing.current = true
    try {
      let queue = read<Op[]>(outboxKey(id), [])
      if (queue.length && !initialLoad.current) setStatus('saving')
      while (queue.length) {
        await send(queue[0])
        queue = read<Op[]>(outboxKey(id), []).slice(1)
        write(outboxKey(id), queue)
      }
      if (user.current === id && !initialLoad.current) setStatus('saved')
    } catch {
      if (user.current === id && !initialLoad.current) setStatus('offline')
    } finally {
      flushing.current = false
    }
  }, [])

  const enqueue = useCallback((op: Op) => {
    const id = user.current
    if (!id) return
    const queue = read<Op[]>(outboxKey(id), [])
    // Only the latest settings change matters; merge consecutive ones. Never into queue[0] while
    // flushing: that request is already on its way, and merging would lose this change when it's removed.
    const last = queue[queue.length - 1]
    const inFlight = flushing.current && queue.length === 1
    if (op.method === 'PATCH' && last?.method === 'PATCH' && !inFlight) last.body = { ...(last.body as object), ...(op.body as object) }
    else queue.push(op)
    write(outboxKey(id), queue)
    void flush()
  }, [flush])

  // Load from the account whenever the signed-in user changes.
  useEffect(() => {
    if (!userId) { setState(EMPTY); setStatus('loading'); return }
    let live = true
    initialLoad.current = true
    editsWhileLoading.current = {}
    setState(read(cacheKey(userId), EMPTY))
    setStatus('loading')
    ;(async () => {
      try {
        await flush() // send anything queued while offline first, so the server copy includes it
        const legacy = !demo && !localStorage.getItem(importedKey(userId)) ? legacyProgress() : null
        const response = legacy
          ? await fetch('/api/progress/import', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(legacy) })
          : await fetch('/api/progress', { credentials: 'same-origin' })
        if (!response.ok) throw new Error(String(response.status))
        const data = fromApi(await response.json())
        if (legacy) localStorage.setItem(importedKey(userId), '1')
        else if (!demo && !localStorage.getItem(importedKey(userId))) localStorage.setItem(importedKey(userId), '1')
        if (live) {
          // Settings changed while loading may not be in the server's copy yet; they win over it.
          const queued = read<Op[]>(outboxKey(userId), [])
          initialLoad.current = false
          setState({ ...data, settings: { ...data.settings, ...editsWhileLoading.current } })
          setStatus(queued.length ? 'saving' : 'saved')
          if (queued.length) void flush()
        }
      } catch {
        if (live) { initialLoad.current = false; setStatus('offline') } // keep showing the cached copy
      }
    })()
    const retry = () => void flush()
    window.addEventListener('online', retry)
    const timer = setInterval(retry, 30_000)
    return () => { live = false; window.removeEventListener('online', retry); clearInterval(timer) }
  }, [userId, demo, flush])

  const markComplete = useCallback((lessonId: string) => {
    setState((s) => (s.completed.includes(lessonId) ? s : { ...s, completed: [...s.completed, lessonId] }))
    enqueue({ method: 'PUT', path: `/lessons/${encodeURIComponent(lessonId)}` })
  }, [enqueue])

  const recordResult = useCallback((quizId: string, kind: QuizKind, score: number, total: number) => {
    setState((s) => {
      const prev = s.results[quizId]
      const next: QuizRecord = prev
        ? { ...prev, kind, total, best: Math.max(prev.best, score), last: score, attempts: prev.attempts + 1, updated_at: new Date().toISOString() }
        : { kind, total, best: score, last: score, attempts: 1, updated_at: new Date().toISOString() }
      return { ...s, results: { ...s.results, [quizId]: next } }
    })
    enqueue({ method: 'POST', path: '/results', body: { quiz_id: quizId, kind, score, total } })
  }, [enqueue])

  const saveSetting = useCallback((key: keyof UserPrefs, value: string) => {
    if (initialLoad.current) editsWhileLoading.current = { ...editsWhileLoading.current, [key]: value }
    setState((s) => (s.settings[key] === value ? s : { ...s, settings: { ...s.settings, [key]: value } }))
    enqueue({ method: 'PATCH', path: '/settings', body: { [key]: value } })
  }, [enqueue])

  const reset = useCallback(() => {
    setState((s) => ({ ...s, completed: [], results: {} }))
    enqueue({ method: 'DELETE', path: '' })
  }, [enqueue])

  /** Chart layouts are saved straight away (not queued), since they're one small document. */
  const saveChartLayouts = useCallback(async (layouts: ChartLayouts) => {
    const response = await fetch('/api/progress/chart-layouts', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(layouts) })
    const body = await response.json().catch(() => null)
    if (!response.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : 'Couldn’t save the chart layout.')
    setState((s) => ({ ...s, chartLayouts: body as ChartLayouts }))
  }, [])

  return { ...state, status, markComplete, recordResult, saveSetting, reset, saveChartLayouts }
}

export type Progress = ReturnType<typeof useProgress>
