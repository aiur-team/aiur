import assert from 'node:assert/strict'

export type Who = 'person' | 'executor'
export type Revision = 3 | 4
type Panel = { row: { revision: Revision, handler: Who | null } | null, gap: boolean } | null
type Seat = { handler: Who, key: string }

export type State = {
  // The owner's records.
  revision: Revision, open: boolean, access: boolean, up: boolean, answered: readonly Revision[]
  // This component's records: the seat for the current revision, and how often it was given.
  seat: Seat | null, incident: Seat | null, moved: boolean, told: readonly Who[]
  looked: Record<Who, boolean>, panels: Record<Who, Panel>
}

export type Action =
  | { do: 'look' | 'list' | 'repaint' | 'restart', by: Who } | { do: 'take', by: Who, revision: Revision, key: string, saved: boolean }
  | { do: 'answer', by: Who, revision: Revision } | { do: 'answer arrives', by: Who, revision: Revision }
  | { do: 'take incident', by: Who, key: string } | { do: 'reassign' } | { do: 'edit' } | { do: 'end access' } | { do: 'down' } | { do: 'up' }
export type Answer = { is: string, reads: number }
export type Weaker = 'trust an earlier look' | 'tell first' | 'take without access' | 'take an old revision' | 'take an answered case' | 'take while the owner is silent' |
  'a retry takes it back' | 'a receipt of any case' | 'taking answers' | 'look without access' | 'answer without the owner' | 'an answered list is complete' |
  'the handler may answer' | 'silence clears the list' | 'any answer clears the row' | 'keep the private row' | 'paint again reads' | 'hide the gap'
const nobody = { person: null, executor: null }
export const start: State = { revision: 3, open: true, access: true, up: true, answered: [], seat: null, incident: null, moved: false, told: [], looked: { person: false, executor: false },
  panels: nobody }

// The seat goes to the first one who may have it, for the revision that is open now.
function takeCase(s: State, a: Extract<Action, { do: 'take' }>, weaker?: Weaker) {
  const to = (is: string, change: Partial<State> = {}) => ({ state: { ...s, ...change }, answer: { is, reads: 0 } })
  if (a.by === 'person' && !s.access && weaker !== 'take without access') return to('denied')
  if (!s.up && weaker !== 'take while the owner is silent') return to('unavailable')
  if (a.revision !== s.revision && weaker !== 'take an old revision') return to('stale')
  if (!s.open && weaker !== 'take an answered case') return to('stale')
  if (s.seat && !(weaker === 'trust an earlier look' && s.looked[a.by]) && !(weaker === 'a retry takes it back' && s.moved)) {
    return to(s.seat.handler === a.by && s.seat.key === a.key ? 'receipt' : 'taken')
  }
  if (!a.saved) return to('uncertain', weaker === 'tell first' ? { told: [...s.told, a.by] } : {})
  return to('taken by you', { seat: { handler: a.by, key: a.key }, told: [...s.told, a.by], looked: { ...s.looked, [a.by]: false }, ...(weaker === 'taking answers' && { open: false,
    answered: [...s.answered, s.revision] }) })
}

/** One step of a case, its owner and the two panels. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (is: string, change: Partial<State> = {}, reads = 0) => ({ state: { ...s, ...change }, answer: { is, reads } })
  const may = (who: Who) => who === 'executor' || s.access
  const show = (who: Who, panel: Panel) => ({ panels: { ...s.panels, [who]: panel } })
  switch (a.do) {
    // A look gives no permission, so the real rule does not remember it.
    case 'look':
      if (!may(a.by) && weaker !== 'look without access') return to('denied')
      if (!s.up) return to('unavailable')
      return s.looked[a.by] || s.seat ? undefined : to('free', weaker === 'trust an earlier look' ? { looked: { ...s.looked, [a.by]: true } } : {}, 1)
    case 'take': return takeCase(s, a, weaker)
    // Another case of the same owner. Each case has its own seat and its own receipt.
    case 'take incident': {
      if (!may(a.by)) return to('denied')
      if (!s.up) return to('unavailable')
      const seat = s.incident ?? (weaker === 'a receipt of any case' ? s.seat : null)
      if (seat) return to(seat.handler === a.by && seat.key === a.key ? 'receipt' : 'taken')
      return to('taken by you', { incident: { handler: a.by, key: a.key }, told: [...s.told, a.by] })
    }
    // An operator gives the case to the other one. The old routing and its receipt end.
    case 'reassign': {
      if (!s.seat || s.moved || !s.open) return
      if (!s.up) return to('unavailable')
      const next = s.seat.handler === 'person' ? 'executor' : 'person'
      return may(next) ? to('moved', { moved: true, seat: { handler: next, key: 'operator' }, told: [...s.told, next] }) : to('denied')
    }
    case 'answer':
      if (a.by === 'executor' && !(weaker === 'the handler may answer' && s.seat?.handler === a.by)) return to('denied')
      if (!may(a.by)) return to('denied')
      if (!s.up && weaker !== 'answer without the owner') return to('unavailable')
      return s.open && a.revision === s.revision ? to('answered', { open: false, answered: [...s.answered, a.revision] }) : to('stale')
    // The owner confirms an answer to a panel. It can be late, so a newer revision can already be open. The list stays a gap until the next read.
    case 'answer arrives': {
      const panel = s.panels[a.by]
      if (!s.answered.includes(a.revision) || !panel?.row) return
      return panel.row.revision === a.revision || weaker === 'any answer clears the row' ?
        to('removed', show(a.by, { row: null, gap: weaker !== 'an answered list is complete' })) : to('other revision')
    }
    case 'edit': return s.revision === 3 ? to('done', { revision: 4, open: true, seat: null, moved: false }) : undefined
    case 'end access': return s.access ? to('done', { access: false, ...(weaker === 'keep the private row' ? {} : show('person', null)) }) : undefined
    case 'down': return s.up ? to('done', { up: false }) : undefined
    case 'up': return s.up ? undefined : to('done', { up: true })
    case 'restart': return to('done', show(a.by, null))
    case 'list': {
      if (!may(a.by)) return to('denied', show(a.by, weaker === 'keep the private row' ? s.panels[a.by] : null))
      const old = s.panels[a.by]
      if (!s.up) return to('gap', show(a.by, { row: weaker === 'silence clears the list' ? null : old?.row ?? null, gap: weaker !== 'hide the gap' }), 1)
      return to('listed', show(a.by, { row: s.open ? { revision: s.revision, handler: s.seat?.handler ?? null } : null, gap: false }), 1)
    }
    case 'repaint': return to(s.panels[a.by] ? 'painted' : 'nothing', {}, weaker === 'paint again reads' ? 1 : 0)
  }
}

// Written from the promises, on the owner's records and what each panel showed. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const changed = (one: Seat | null, two: Seat | null) => two && (two.handler !== one?.handler || two.key !== one.key) ? two : undefined
  const seated = changed(before.seat, after.seat), incident = changed(before.incident, after.incident), given = seated ?? incident
  if ((seated && before.seat && a.do !== 'reassign') || (incident && before.incident)) return 'handler replaced'
  if (given?.handler === 'person' && !before.access) return 'taken without access'
  if (given && !before.up) return 'taken without the owner'
  if (seated && ((a.do === 'take' && a.revision !== before.revision) || before.answered.includes(before.revision))) return 'old case taken'
  if (after.told.length > before.told.length && given?.handler !== after.told.at(-1)) return 'told without a saved seat'
  if (answer.is === 'receipt' && 'key' in a) {
    const seat = a.do === 'take' ? before.seat : before.incident
    if (seat?.handler !== a.by || seat.key !== a.key || (a.do === 'take' && a.revision !== before.revision)) return 'false receipt'
  }
  if (after.answered.length > before.answered.length && !(a.do === 'answer' && a.by === 'person' && before.access && a.revision === before.revision && before.up)) return 'answered without the right'
  if (a.do === 'look' && a.by === 'person' && !before.access && answer.is === 'free') return 'shown without access'
  if (after.panels.person?.row && !after.access) return 'private row shown'
  for (const who of ['person', 'executor'] as const) {
    const was = before.panels[who], is = after.panels[who]
    if (was?.row && is && !is.row && was.row.revision === before.revision && !before.answered.includes(before.revision)) return 'open case lost'
    if (a.do === 'list' && a.by === who && is && !is.gap && !before.up) return 'gap hidden'
    if (a.do === 'list' && a.by === who && is && before.up && (is.row?.handler !== (before.answered.includes(before.revision) ? undefined : before.seat?.handler ?? null) ||
      is.row && is.row.revision !== before.revision)) return 'wrong handler shown'
    if (is && is !== was && !is.row && !is.gap && !before.answered.includes(before.revision)) return 'false empty list'
  }
  if (a.do === 'repaint' && answer.reads) return 'painting read an owner'
}

const people = ['person', 'executor'] as const, revisions = [3, 4] as const

const actions: Action[] = [
  ...people.flatMap((by): Action[] => [{ do: 'look', by }, { do: 'list', by }, { do: 'repaint', by }, { do: 'restart', by },
    ...revisions.flatMap((revision): Action[] => [{ do: 'take', by, revision, key: by + 1, saved: true }, { do: 'take', by, revision, key: by + 1, saved: false }, { do: 'answer', by, revision },
      { do: 'answer arrives', by, revision }])]),
  { do: 'take', by: 'person', revision: 3, key: 'person2', saved: true },
  { do: 'take incident', by: 'person', key: 'person1' }, { do: 'reassign' }, { do: 'edit' }, { do: 'end access' }, { do: 'down' }, { do: 'up' },
]

/** Every order of the actions, or the first broken promise. */
export function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is)
    // Only the last person told is a fact of the next step. The list itself would never end.
    const fault = broken(before, action, next.state, next.answer), state = { ...next.state, told: [] as Who[] }
    if (fault && (!stopAt || fault === stopAt)) return { states: seen.size, steps, answers, fault }
    if (fault || Object.entries(state).every(([name, value]) => name === 'told' || before[name as keyof State] === value)) continue
    const key = JSON.stringify(state)
    if (!seen.has(key)) { seen.add(key); queue.push(state) }
  }
  return { states: seen.size, steps, answers, fault: undefined }
}

/** Plays one named order of actions. */
export const play = (path: Action[], weaker?: Weaker) => path.reduce<{ state: State, answers: string[] }>((at, action) => {
  const next = step(at.state, action, weaker)
  assert.ok(next, action.do)
  return { state: next.state, answers: [...at.answers, next.answer.is] }
}, { state: start, answers: [] })
