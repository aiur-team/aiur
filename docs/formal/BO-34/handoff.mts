import assert from 'node:assert/strict'

type Pr = 'p1' | 'p2'
type Bug = 'base' | 'own'
type Run = { head: 1 | 2, attempt: 1 | 2, bug: Bug | null }
type Note = { pr: Pr, head: number, attempt: number, bug: Bug }
export type Desk = { runs: Record<Pr, Run>, drafts: Record<Pr, Note | null>, travelling: Note | null, tried: readonly string[]
  access: boolean, threads: readonly { bug: Bug, notes: readonly Note[] }[] }
export type Move = { do: 'draft', pr: Pr } | { do: 'rerun' | 'push', pr: Pr, bug: Bug | null } | { do: 'send', pr: Pr, latest: 'read' | 'unavailable' } | { do: 'arrive' } | { do: 'lose' } |
  { do: 'revoke' }
export type WeakerMove = 'skip the freshness check' | 'a thread for each PR' | 'send again after silence' | 'unknown freshness is fresh' | 'save without a second check' |
  'send after access ended' | 'draft after access ended' | 'save after access ended' | 'compare only the head' | 'compare only the attempt'
export const desk: Desk = { runs: { p1: { head: 1, attempt: 1, bug: 'base' }, p2: { head: 1, attempt: 1, bug: 'base' } }, drafts: { p1: null, p2: null },
  travelling: null, tried: [], access: true, threads: [] }
const name = (note: Note) => [note.pr, note.head, note.attempt, note.bug].join('/')

/** One step of the handoff of a failure to the thread of its fault. Undefined means that this cannot happen now. */
export function handoff(s: Desk, a: Move, weaker?: WeakerMove): { state: Desk, answer: string } | undefined {
  const to = (answer: string, change: Partial<Desk> = {}) => ({ answer, state: { ...s, ...change } })
  const moved = (note: Note, run: Run) => (note.head !== run.head && weaker !== 'compare only the attempt') || (note.attempt !== run.attempt && weaker !== 'compare only the head')
  if (a.do === 'arrive') {
    const note = s.travelling
    if (!note) return
    if (!s.access && weaker !== 'save after access ended') return to('denied', { travelling: null })
    if (moved(note, s.runs[note.pr]) && weaker !== 'save without a second check') return to('history only', { travelling: null })
    const open = s.threads.findIndex(thread => thread.bug === note.bug && (weaker !== 'a thread for each PR' || thread.notes[0].pr === note.pr))
    const threads = open < 0 ? [...s.threads, { bug: note.bug, notes: [note] }] : s.threads.map((thread, i) => i === open ? { ...thread, notes: [...thread.notes, note] } : thread)
    return to(open < 0 ? 'new thread' : 'linked', { travelling: null, threads })
  }
  if (a.do === 'lose') return s.travelling ? to('silence', { travelling: null }) : undefined
  if (a.do === 'revoke') return s.access ? to('done', { access: false }) : undefined
  const run = s.runs[a.pr]
  switch (a.do) {
    case 'draft':
      if (!s.access && weaker !== 'draft after access ended') return to('denied')
      return run.bug ? to('drafted', { drafts: { ...s.drafts, [a.pr]: { pr: a.pr, ...run } as Note } }) : to('no failure')
    case 'rerun': return run.attempt === 1 ? to('done', { runs: { ...s.runs, [a.pr]: { ...run, attempt: 2, bug: a.bug } } }) : undefined
    case 'push': return run.head === 1 ? to('done', { runs: { ...s.runs, [a.pr]: { head: 2, attempt: 1, bug: a.bug } } }) : undefined
    case 'send': {
      const draft = s.drafts[a.pr]
      if (!draft) return
      if (!s.access && weaker !== 'send after access ended') return to('denied')
      if (a.latest === 'unavailable' && weaker !== 'unknown freshness is fresh') return to('freshness unknown')
      if (a.latest === 'read' && weaker !== 'skip the freshness check' && moved(draft, run)) return to('history only')
      if (s.threads.some(thread => thread.notes.some(note => name(note) === name(draft)))) return to('already there')
      // Not in the thread is no proof. The first message can still arrive.
      if (s.tried.includes(name(draft)) && weaker !== 'send again after silence') return to('uncertain')
      return s.travelling ? undefined : to('sent', { travelling: draft, tried: [...new Set([...s.tried, name(draft)])].sort() })
    }
  }
}

// Written from the promises, on the runs and the threads that really exist. It never calls handoff.
function brokenDesk(before: Desk, after: Desk) {
  const notes = (state: Desk) => state.threads.flatMap(thread => thread.notes), saved = notes(after).length > notes(before).length ? [before.travelling!] : []
  const sent = after.travelling && !before.travelling ? [after.travelling] : []
  if (!before.access && JSON.stringify(after.drafts) !== JSON.stringify(before.drafts)) return 'read without access'
  for (const note of [...sent, ...saved]) {
    const run = before.runs[note.pr]
    if (!before.access) return 'handed over without access'
    if (run.head !== note.head || run.attempt !== note.attempt || run.bug !== note.bug) return 'old failure handed over'
  }
  if (new Set(after.threads.map(thread => thread.bug)).size < after.threads.length) return 'two threads for one fault'
  if (sent.some(note => before.tried.includes(name(note))) || new Set(notes(after).map(name)).size < notes(after).length) return 'same message twice'
}

const moves: Move[] = [{ do: 'arrive' }, { do: 'lose' }, { do: 'revoke' }, ...(['p1', 'p2'] as const).flatMap((pr): Move[] =>
  [{ do: 'draft', pr }, { do: 'send', pr, latest: 'read' }, { do: 'send', pr, latest: 'unavailable' }]),
{ do: 'rerun', pr: 'p1', bug: null }, { do: 'rerun', pr: 'p1', bug: 'base' }, { do: 'push', pr: 'p1', bug: null }, { do: 'push', pr: 'p1', bug: 'own' }]

/** Every order of the moves, or the first broken promise. */
export function explore(weaker?: WeakerMove, stopAt?: string) {
  const seen = new Set([JSON.stringify(desk)]), queue = [desk], answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const move of moves) {
    const next = handoff(before, move, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = brokenDesk(before, next.state), key = JSON.stringify(next.state)
    if (fault && (!stopAt || fault === stopAt)) return { states: seen.size, steps, answers, fault }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, fault: undefined }
}

/** Plays one named order of moves. */
export const play = (path: Move[], weaker?: WeakerMove) => path.reduce<{ state: Desk, answers: string[] }>(({ state, answers }, move) => {
  const next = handoff(state, move, weaker)
  assert.ok(next, move.do)
  return { state: next.state, answers: [...answers, next.answer] }
}, { state: desk, answers: [] })
