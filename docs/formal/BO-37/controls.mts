import assert from 'node:assert/strict'
import { registry, target } from './target.mts'

export type Id = 'X' | 'Y'
type Attempt = { n: number, generation: number, at: 'reserved' | 'running', alive: boolean, silent: boolean }
type Instance = {
  generation: number, boot: 1 | 2, paused: boolean, applied: string, pending: string | null
  receipts: Readonly<Record<string, { facts: string, generation: number }>>, attempt: Attempt | null, attempts: number
}
export type State = { X: Instance, Y: Instance, grant: boolean, hold: boolean, claim: boolean }
export type Control = { instance?: Id, action: 'pause' | 'resume' | 'reload', expected: number, key: string, by?: 'first' | 'second', settings?: string }
export type Action = ({ do: 'control' } & Control) | { do: 'reserve' | 'dies' | 'goes silent', on: Id } | { do: 'start', on: Id, n: number } | { do: 'exited', on: Id, n: number } |
  { do: 'reservation ends', on: Id } | { do: 'old report', on: Id, boot: 1 | 2, paused: boolean } | { do: 'restart' } | { do: 'end grant' } | { do: 'hold' } | { do: 'clear hold' } |
    { do: 'lose claim' }
export type Answer = { is: string, generation?: number, worker?: 'none' | 'runs' | 'unknown' }
export type Weaker = 'apply to every instance' | 'ignore the grant' | 'ignore the generation' | 'a repeat is a new request' | 'a receipt for any request' | 'a receipt of any instance' |
  'apply unchecked settings' | 'resume ends every hold' | 'check only when reserving' | 'start without a claim' | 'start with an old reservation' | 'start without the grant' |
  'restart forgets the pause' | 'restart frees the slot' |
  'an old report resumes' | 'silence frees the slot' | 'an exit by ticket number' | 'an exit of any attempt' | 'a slot for each instance' | 'paused means stopped' |
  'keep the unused slot' | 'reserve without the grant' | 'reserve without a claim' | 'check only when starting' |
  'an inherited name is a receipt' | 'a pause keeps the reservation' | 'a pause frees every slot' | 'a reservation never ends' | 'its end frees every slot' |
  'a start of any reservation'
export const fresh: Instance = { generation: 3, boot: 1, paused: false, applied: 'r7', pending: null, receipts: {}, attempt: null, attempts: 0 }
export const start: State = { X: fresh, Y: fresh, grant: true, hold: false, claim: true }
const works = (settings: string) => settings !== 'r9 broken'

// A reservation without a saved start intent proves that no worker started. Every other attempt keeps its slot.
function release(one: Instance, weaker?: Weaker) {
  return (one.attempt?.at === 'reserved' && weaker !== 'a pause keeps the reservation') || weaker === 'a pause frees every slot' ? null : one.attempt
}

// A named request changes one instance once. A repeat returns the saved receipt.
function control(s: State, a: Control, weaker?: Weaker) {
  const to = (is: string, change: Partial<State> = {}, more: Omit<Answer, 'is'> = {}) => ({ state: { ...s, ...change }, answer: { is, ...more } })
  const seen = (one: Instance) => !one.attempt || one.attempt.at === 'reserved' ? 'none' as const : one.attempt.silent ? 'unknown' as const : 'runs' as const
  if (!s.grant && weaker !== 'ignore the grant') return to('denied')
  const meant = target(registry, { host: 'h', change: true, project: 'P', instance: a.instance }, ['P'])
  if (typeof meant === 'string') return to(meant)
  const id = meant.instance as Id, one = s[id], facts = JSON.stringify([a.by ?? 'first', a.action, a.expected, a.settings ?? null])
  // Settings belong to a reload and to nothing else.
  if (!a.key || (a.action === 'reload') !== (a.settings !== undefined)) return to('invalid')
  const own = Object.hasOwn(one.receipts, a.key) || weaker === 'an inherited name is a receipt' ? one.receipts[a.key] : undefined
  const known = own ?? (weaker === 'a receipt of any instance' ? s[id === 'X' ? 'Y' : 'X'].receipts[a.key] : undefined)
  if (known && weaker !== 'a repeat is a new request')
    return known.facts === facts || weaker === 'a receipt for any request' ? to('receipt', {}, { generation: known.generation, worker: seen(one) }) : to('conflict')
  if (a.expected !== one.generation && weaker !== 'ignore the generation') return to('stale')
  if (a.action === 'reload' && !works(a.settings!) && weaker !== 'apply unchecked settings') return to('invalid-settings', { [id]: { ...one, pending: a.settings! } })
  const generation = one.generation + 1, change = a.action === 'reload' ? { applied: a.settings!, pending: null } : { paused: a.action === 'pause' }
  const next = { ...one, ...change, generation, attempt: release(one, weaker), receipts: { ...one.receipts, [a.key]: { facts, generation } } }
  const both = weaker === 'apply to every instance' ? { X: { ...s.X, ...change }, Y: { ...s.Y, ...change } } : {}
  return to('applied', { ...both, [id]: next, ...(a.action === 'resume' && weaker === 'resume ends every hold' && { hold: false }) },
    { generation, worker: weaker === 'paused means stopped' ? 'none' : seen(one) })
}

/** One step of the two instances that share one worker slot. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (is: string, change: Partial<State> = {}) => ({ state: { ...s, ...change }, answer: { is } })
  switch (a.do) {
    case 'control': return control(s, a, weaker)
    case 'reserve': {
      const one = s[a.on]
      if (!s.grant && weaker !== 'reserve without the grant') return to('denied')
      if (one.attempt) return to('reserved')
      if (one.attempts === (a.on === 'X' ? 2 : 1)) return
      if ((one.paused || s.hold) && weaker !== 'check only when starting') return to('held')
      if (a.on === 'X' && !s.claim && weaker !== 'reserve without a claim') return to('claim lost')
      if ((s.X.attempt || s.Y.attempt) && weaker !== 'a slot for each instance') return to('no slot')
      return to('reserved', { [a.on]: { ...one, attempts: one.attempts + 1, attempt: { n: one.attempts + 1, generation: one.generation, at: 'reserved', alive: false, silent: false } } })
    }
    case 'start': {
      const one = s[a.on], attempt = one.attempt
      if (a.n > one.attempts) return
      if (!attempt) return to('no reservation')
      // A request of an older reservation neither starts nor ends the new one.
      if (attempt.n !== a.n && weaker !== 'a start of any reservation') return to('stale')
      if (attempt.at === 'running') return to('started')
      const reason = !s.grant && weaker !== 'start without the grant' ? 'denied' : (one.paused || s.hold) && weaker !== 'check only when reserving' ? 'held'
        : a.on === 'X' && !s.claim && weaker !== 'start without a claim' ? 'claim lost' : attempt.generation !== one.generation && weaker !== 'start with an old reservation' &&
          weaker !== 'check only when reserving' ? 'stale' : null
      // The unused slot goes back, because this attempt never started.
      if (reason) return to(reason, { [a.on]: { ...one, attempt: weaker === 'keep the unused slot' ? attempt : null } })
      return to('started', { [a.on]: { ...one, attempt: { ...attempt, at: 'running', alive: true } } })
    }
    // Its preparation failed or its time is over.
    case 'reservation ends': {
      const one = s[a.on]
      if (!one.attempt || (one.attempt.at !== 'reserved' && weaker !== 'its end frees every slot')) return
      return to('slot free', { [a.on]: { ...one, attempt: weaker === 'a reservation never ends' ? one.attempt : null } })
    }
    case 'dies': return s[a.on].attempt?.alive ? to('done', { [a.on]: { ...s[a.on], attempt: { ...s[a.on].attempt!, alive: false } } }) : undefined
    case 'goes silent': {
      const one = s[a.on]
      if (one.attempt?.at !== 'running' || one.attempt.silent) return
      return to('unknown', { [a.on]: { ...one, attempt: weaker === 'silence frees the slot' ? null : { ...one.attempt, silent: true } } })
    }
    // A true report, possibly repeated or late. It names the instance and the attempt that ended.
    case 'exited': {
      const one = s[a.on], ended = a.n < one.attempts || (a.n === one.attempts && (!one.attempt || (one.attempt.at === 'running' && !one.attempt.alive)))
      if (!a.n || !ended) return
      const other = a.on === 'X' ? 'Y' : 'X', on = weaker === 'an exit by ticket number' && !one.attempt ? other : a.on
      const matches = s[on].attempt?.at === 'running' && (s[on].attempt!.n === a.n || weaker === 'an exit of any attempt' || on !== a.on)
      return matches ? to('slot free', { [on]: { ...s[on], attempt: null } }) : to('history')
    }
    case 'old report': return a.boot > s[a.on].boot ? undefined : weaker === 'an old report resumes' && !a.paused ? to('noted', { [a.on]: { ...s[a.on],
      paused: false } }) : to(a.boot === s[a.on].boot ? 'noted' : 'stale')
    // The new process gets a new generation, so everything prepared by the old one is stale and an unused slot goes back.
    case 'restart': return s.X.boot === 2 ? undefined : to('restarted', { X: { ...s.X, boot: 2, generation: s.X.generation + 1, paused: s.X.paused && weaker !== 'restart forgets the pause',
      attempt: weaker === 'restart frees the slot' ? null : release(s.X, weaker) } })
    case 'end grant': return s.grant ? to('done', { grant: false }) : undefined
    case 'hold': return s.hold ? undefined : to('done', { hold: true })
    case 'clear hold': return s.hold ? to('done', { hold: false }) : undefined
    case 'lose claim': return s.claim ? to('done', { claim: false }) : undefined
  }
}

// Written from the promises, on which workers are really alive. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const mine = 'on' in a ? a.on : a.do === 'restart' ? 'X' : a.do === 'control' ? a.instance : undefined
  for (const id of ['X', 'Y'] as const) {
    const old = before[id], now = after[id], differs = old !== now && JSON.stringify(old) !== JSON.stringify(now)
    if (id !== mine && differs) return 'sibling changed'
    if (now.applied === 'r9 broken') return 'broken settings applied'
    const changed = old.paused !== now.paused || old.applied !== now.applied || Object.keys(now.receipts).length > Object.keys(old.receipts).length
    const unused = old.attempt?.at === 'reserved'
    if (a.do === 'restart' && (changed || (id === 'X' && old.boot !== now.boot && !unused && JSON.stringify(old.attempt) !== JSON.stringify(now.attempt)))) return 'restart lost something'
    if (changed && a.do !== 'control') return 'changed by a report'
    if (changed && a.do === 'control') {
      if (!before.grant) return 'changed without a grant'
      if (a.expected !== old.generation) return 'old request applied'
    }
    // A reservation takes the shared slot, so it needs the same permission as a start.
    if (!old.attempt && now.attempt && (!before.grant || old.paused || before.hold || (id === 'X' && !before.claim))) return 'slot taken without permission'
    if (!old.attempt?.alive && now.attempt?.alive) {
      if (!before.grant) return 'started without a grant'
      if (old.paused || before.hold) return 'started while held'
      if (id === 'X' && !before.claim) return 'started without a claim'
      if (old.attempt?.generation !== old.generation) return 'started from an old reservation'
    }
    if (a.do === 'start' && a.on === id && a.n !== old.attempt?.n && differs) return 'an old request acted'
    if (old.attempt?.alive && !now.attempt) return 'slot freed under a live worker'
    // After a start, an end, a restart or an applied request, no unused reservation is left.
    const over = 'on' in a ? ['start', 'reservation ends'].includes(a.do) : a.do === 'restart' || (a.do === 'control' && answer.is === 'applied')
    if (over && !(a.do === 'start' && a.n !== old.attempt?.n) && id === mine && unused && now.attempt?.at === 'reserved') return 'unused slot kept'
    if (a.do === 'control' && a.instance === id && answer.worker === 'none' && old.attempt?.alive) return 'false stop'
    if (answer.is === 'receipt' && a.do === 'control' && a.instance === id && old.receipts[a.key]?.facts !== JSON.stringify([a.by ?? 'first', a.action, a.expected, a.settings ?? null]))
      return 'false receipt'
  }
  if (a.do === 'control' && a.instance && answer.is === 'conflict' && !Object.keys(before[a.instance].receipts).includes(a.key)) return 'false conflict'
  if (after.X.attempt && after.Y.attempt) return 'more workers than slots'
  if (a.do === 'control' && a.instance && before.grant && before[a.instance].receipts[a.key]?.facts === JSON.stringify([a.by ?? 'first', a.action, a.expected, a.settings ?? null]) &&
    answer.is !== 'receipt') return 'receipt not found'
  if (before.hold && !after.hold && a.do !== 'clear hold') return 'outside hold ended'
}

export const controls: Control[] = [{ instance: 'X', action: 'pause', expected: 3, key: 'k1' }, { instance: 'X', action: 'resume', expected: 3, key: 'k1' },
  { instance: 'X', action: 'resume', expected: 4, key: 'constructor' }, { instance: 'X', action: 'reload', expected: 3, key: 'k3', settings: 'r9 broken' },
  { instance: 'X', action: 'reload', expected: 4, key: 'k4', settings: 'r8' }, { instance: 'Y', action: 'pause', expected: 3, key: 'k1' },
  { action: 'pause', expected: 3, key: 'k5' }, { instance: 'X', action: 'pause', expected: 3, key: 'k1', by: 'second' }]
const actions: Action[] = [...controls.map(control => ({ do: 'control' as const, ...control })), ...(['X', 'Y'] as const).flatMap((on): Action[] => [{ do: 'reserve', on }, { do: 'start', on,
  n: 1 }, { do: 'reservation ends', on },
  { do: 'dies', on }, { do: 'goes silent', on }, { do: 'exited', on, n: 1 }]), { do: 'exited', on: 'X', n: 2 }, { do: 'start', on: 'X', n: 2 },
  { do: 'old report', on: 'X', boot: 1, paused: false }, { do: 'old report', on: 'X', boot: 2, paused: false },
  { do: 'restart' }, { do: 'end grant' }, { do: 'hold' }, { do: 'clear hold' }, { do: 'lose claim' }]

// The progress sentence, for one state: when unused reservations end, each permitted instance starts a worker with a new one.
function checkProgress(state: State) {
  const free = (['X', 'Y'] as const).reduce((now, on) => now[on].attempt?.at === 'reserved' ? step(now, { do: 'reservation ends', on })!.state : now, state)
  if (!free.grant || free.hold || free.X.attempt || free.Y.attempt) return
  for (const on of ['X', 'Y'] as const) {
    if (free[on].paused || (on === 'X' && !free.claim) || free[on].attempts === (on === 'X' ? 2 : 1)) continue
    const reserved = step(free, { do: 'reserve', on })!.state
    assert.equal(step(reserved, { do: 'start', on, n: reserved[on].attempts })!.state[on].attempt!.alive, true)
  }
}

/** Every order of the actions, or the first broken promise. */
export function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>()
  let steps = 0
  for (const before of queue) {
    if (!weaker) checkProgress(before)
    for (const action of actions) {
      const next = step(before, action, weaker)
      if (!next) continue
      steps++
      answers.add(action.do + ' ' + next.answer.is)
      const fault = broken(before, action, next.state, next.answer)
      if (fault && (!stopAt || fault === stopAt)) return { states: seen.size, steps, answers, fault }
      if (fault || Object.entries(next.state).every(([name, value]) => before[name as keyof State] === value)) continue
      const key = JSON.stringify(next.state)
      if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
    }
  }
  return { states: seen.size, steps, answers, fault: undefined }
}

/** Plays one named order of actions. */
export const play = (path: Action[], weaker?: Weaker) => path.reduce<{ state: State, answers: string[], last?: Answer }>((at, action) => {
  const next = step(at.state, action, weaker)
  assert.ok(next, action.do)
  return { state: next.state, answers: [...at.answers, next.answer.is], last: next.answer }
}, { state: start, answers: [] })
