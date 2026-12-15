import { useCallback, useEffect, useState } from 'react'
import { api } from './paper'

export type WatchNote = { note: string; tags: string[]; updated_at: string | null }
export type LessonNote = { id: number; lesson_id: string; kind: 'bookmark' | 'snippet'; quote: string; note: string; created_at: string; updated_at: string }

/** Notes and tags for watchlist symbols. */
export function useWatchNotes(enabled = true) {
  const [notes, setNotes] = useState<Record<string, WatchNote>>({})
  const [tags, setTags] = useState<string[]>([])
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { const r = await api<{ notes: Record<string, WatchNote>; tags: string[] }>('', undefined, '/api/watchlist/notes'); setNotes(r.notes); setTags(r.tags); setError('') }
    catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { if (enabled) void load() }, [enabled, load])
  const save = useCallback(async (symbol: string, note: string, list: string[]) => {
    const r = await api<WatchNote & { symbol: string }>(`/${encodeURIComponent(symbol)}`, { method: 'PUT', body: JSON.stringify({ note, tags: list }) }, '/api/watchlist/notes')
    await load()
    return r
  }, [load])
  return { notes, tags, error, save, reload: load }
}

/** Lesson bookmarks and saved passages, shared by Learn and the Paper trading page. */
export function useLessonNotes(enabled = true) {
  const [notes, setNotes] = useState<LessonNote[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setNotes((await api<{ notes: LessonNote[] }>('', undefined, '/api/notes')).notes); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { if (enabled) void load() }, [enabled, load])
  const add = useCallback(async (lessonId: string, kind: LessonNote['kind'], quote = '', note = '') => {
    const row = await api<LessonNote>('', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId, kind, quote, note }) }, '/api/notes')
    setNotes((list) => [row, ...(list ?? []).filter((n) => n.id !== row.id)])
    return row
  }, [])
  const edit = useCallback(async (id: number, note: string) => {
    const row = await api<LessonNote>(`/${id}`, { method: 'PATCH', body: JSON.stringify({ note }) }, '/api/notes')
    setNotes((list) => list?.map((n) => (n.id === id ? row : n)) ?? list)
  }, [])
  const remove = useCallback(async (id: number) => {
    await api(`/${id}`, { method: 'DELETE' }, '/api/notes')
    setNotes((list) => list?.filter((n) => n.id !== id) ?? list)
  }, [])
  return { notes, error, add, edit, remove, reload: load }
}
