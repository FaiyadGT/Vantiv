import { Term } from './Term'
import { glossaryPattern, idForPhrase } from '../glossary'

/**
 * Splits text into plain runs and glossary terms. Each term is linked once per `used` set, so a lesson
 * underlines a word the first time it appears, not every time. Call it inside useMemo with a fresh set.
 */
export function linkTerms(text: string, used: Set<string>, limit = 4): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let last = 0, added = 0
  for (const m of text.matchAll(new RegExp(glossaryPattern))) {
    const id = idForPhrase(m[0])
    if (!id || used.has(id) || added >= limit) continue
    used.add(id); added++
    if (m.index! > last) out.push(text.slice(last, m.index))
    out.push(<Term key={`${id}-${m.index}`} id={id}>{m[0]}</Term>)
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
