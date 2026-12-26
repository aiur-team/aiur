import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md, integration/FRESHNESS.md, integration/HANDOFFS.md, probe CACHE.md,
// components/github-access/src and test/cache-race.mts.
// Domain of the cache: one resource, texts A and B, one edit, two accounts of which one can lose access, two requests in flight, every order.
// Domain of the allowance: five calls (two actors, one sweep, two pools), 0 to 3 core requests known or unknown, one GraphQL point, every order in one window.
export const contract = {
  owner: 'BO-02',
  scope: 'Reads of one GitHub resource by two accounts around one edit, and the shared request allowance they spend.',
  assumptions: [
    'The broker saves its fence before it sends an edit, and knows every saved copy that the edit can change.',
    'All spenders of one allowance use the same store. It decides one call at a time.',
    'An edit made outside the broker is limited only by the age of a copy.',
    'GitHub counts a call at most once, and its header shows the allowance at the moment it handled that call.',
  ],
  invariants: [
    'A saved copy is never older than an edit sent through the broker, also after a restart, a late body or a late 304.',
    'A reply is called live only if no edit through the broker changed or could change its text since. Otherwise it is stale or unsettled, and a decision needs a new request.',
    'A lost edit reply blocks reuse until the edit is seen on GitHub or refused. Seeing the old text does not settle it.',
    'Displaying costs no request. A decision always makes its own request.',
    'Copies and shared requests stay inside one account, and end with its access.',
    'With a known allowance no admitted call finds it empty. An unknown allowance permits one call at a time.',
    'A header never returns allowance to calls already admitted. Core requests and GraphQL points are never mixed.',
  ],
  progress: 'After a settled edit, one refresh with access and allowance makes the new text reusable. An edit that vanished without a reply keeps the copy blocked until an owner settles it, while live reads still work.',
  exclusions: [
    'Real argument parsing by gh, GitHub validators and header timing (fixture tests and a live check).',
    'Which other resources an edit changes, such as a list that contains the issue.',
    'When to refresh (BO-17), what an issue means (BO-07) and whether to land (BO-11).',
  ],
  tickets: {
    'V1-02-A': 'classify: only a plain GET with access can be read. Purpose decides between a saved copy, a shared request and an own request.',
    'V1-02-B': 'step and reusable: fences, late replies, restart, accounts, ended access and the age limit.',
    'V1-02-C': 'spend and waitUntil: one last request goes to one caller. Unknown use stays charged and a failed store grants nothing.',
    'V1-02-D': 'step: two displays cost nothing, two equal refreshes cost one request, two decisions cost two more.',
  },
} as const

export type Form = 'plain GET' | 'GET with a field' | 'field that implies POST' | 'write'
export type Purpose = 'display' | 'refresh' | 'decision' | 'write'
export function classify(form: Form, purpose: Purpose, access: boolean) {
  if (form !== 'plain GET' || purpose === 'write' || !access) return 'deny'
  return ({ display: 'saved copy', refresh: 'shared request', decision: 'own request' } as const)[purpose]
}

// The class cap applies always. A caller can only ask for something fresher.
export function reusable(ageMs: number, capMs: number, askedMs?: number) {
  return ageMs >= 0 && ageMs < Math.min(capMs, askedMs ?? capMs)
}

type Text = 'A' | 'B'
type Account = 'team' | 'other'
type Read = { by: Account, own: boolean, version: number, validator: Text | null, saw: Text | null }
export type State = {
  // What is true on GitHub, and what happened to the one edit. The broker cannot see these.
  github: Text, edit: 'none' | 'travelling' | 'landed' | 'vanished' | 'settled'
  // The broker's durable record.
  version: number, fenced: boolean, saved: Record<Account, Text | null>
  reads: readonly Read[], access: boolean
}
export type Action =
  | { do: 'display' | 'refresh' | 'decide', by: Account }
  | { do: 'handle', read: number } | { do: 'reply', read: number, as: 'body' | '304' | 'lost' }
  | { do: 'edit' | 'editLands' | 'editVanishes' | 'editConfirmed' | 'editRefused' | 'reconcile' | 'restart' | 'revoke' }
export type Answer = { is: string, text?: Text }
export type Weaker = 'accept any reply after settlement' | 'a late 304 revives' | 'restart forgets the fence' | 'any read settles the edit' |
  'accounts share copies' | 'serve after access ended' | 'a decision joins' | 'a late reply is live'
export const start: State = { github: 'A', edit: 'none', version: 0, fenced: false, saved: { team: null, other: null }, reads: [], access: true }
const inFlight = 2

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (change: Partial<State>, is: string, text?: Text) => ({ state: { ...s, ...change }, answer: { is, ...(text && { text }) } })
  const allowed = (by: Account) => by === 'other' || s.access || weaker === 'serve after access ended'
  // Any reply to an earlier version is now too old to save.
  const settle = () => to({ edit: 'settled', fenced: false, version: s.version + 1, saved: { team: null, other: null } }, 'settled')
  switch (a.do) {
    case 'display': {
      if (!allowed(a.by)) return to({}, 'deny')
      const copy = s.saved[a.by] ?? (weaker === 'accounts share copies' ? s.saved[a.by === 'team' ? 'other' : 'team'] : null)
      return copy && !s.fenced ? to({}, 'saved', copy) : to({}, 'unavailable')
    }
    case 'refresh':
    case 'decide': {
      if (!allowed(a.by)) return to({}, 'deny')
      const own = a.do === 'decide'
      if ((!own || weaker === 'a decision joins') && !s.fenced && s.reads.some(read => read.by === a.by && !read.own && read.version === s.version)) return to({}, 'joined')
      if (s.reads.length === inFlight) return
      return to({ reads: [...s.reads, { by: a.by, own, version: s.version, validator: s.saved[a.by], saw: null }] }, 'sent')
    }
    case 'handle': return s.reads[a.read]?.saw === null ? to({ reads: s.reads.map((read, i) => i === a.read ? { ...read, saw: s.github } : read) }, 'done') : undefined
    case 'reply': {
      const read = s.reads[a.read], reads = s.reads.filter((_, i) => i !== a.read)
      if (!read) return
      if (a.as === 'lost') return to({ reads }, 'unavailable')
      if (!read.saw || (a.as === '304' && read.validator !== read.saw)) return
      if (!allowed(read.by)) return to({ reads }, 'deny')
      const current = read.version === s.version || weaker === 'accept any reply after settlement' || (weaker === 'a late 304 revives' && a.as === '304')
      // An older version is only history. During an edit the text is what GitHub showed, not what will hold.
      if (!current && weaker !== 'a late reply is live') return to({ reads }, 'stale')
      if (s.fenced && weaker !== 'a late reply is live') return to({ reads }, 'unsettled', read.saw)
      return to({ reads, ...(!read.own && !s.fenced && current && { saved: { ...s.saved, [read.by]: read.saw } }) }, 'live', read.saw)
    }
    case 'edit': return s.edit === 'none' ? to({ edit: 'travelling', fenced: true, version: s.version + 1, saved: { team: null, other: null } }, 'sent') : undefined
    case 'editLands': return s.edit === 'travelling' ? to({ edit: 'landed', github: 'B' }, 'done') : undefined
    case 'editVanishes': return s.edit === 'travelling' ? to({ edit: 'vanished' }, 'done') : undefined
    case 'editConfirmed': return s.edit === 'landed' ? settle() : undefined
    case 'editRefused': return s.edit === 'travelling' ? settle() : undefined
    case 'reconcile':
      if (!s.fenced) return
      // The old text can also mean that the edit is still on its way.
      return s.github === 'B' ? settle() : weaker === 'any read settles the edit' ? to({ fenced: false, version: s.version + 1 }, 'settled') : to({}, 'uncertain')
    case 'restart': return to(weaker === 'restart forgets the fence' ? { fenced: false } : {}, 'done')
    case 'revoke': return s.access ? to({ access: false }, 'done') : undefined
  }
}

const accounts = ['team', 'other'] as const
const actions: Action[] = [
  ...accounts.flatMap(by => (['display', 'refresh', 'decide'] as const).map(name => ({ do: name, by }))),
  ...[0, 1].flatMap(read => [{ do: 'handle' as const, read }, ...(['body', '304', 'lost'] as const).map(as => ({ do: 'reply' as const, read, as }))]),
  ...(['edit', 'editLands', 'editVanishes', 'editConfirmed', 'editRefused', 'reconcile', 'restart', 'revoke'] as const).map(name => ({ do: name })),
]
const canRead = (s: State, by: Account) => by === 'other' || s.access

// Written from the promises, on what is true at GitHub. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const reusableNow = accounts.filter(by => after.saved[by] && !after.fenced)
  if (reusableNow.some(by => after.saved[by] !== after.github || after.edit === 'travelling')) return 'old copy'
  if (answer.is === 'live' && (answer.text !== before.github || ['travelling', 'landed', 'vanished'].includes(before.edit))) return 'old reply called live'
  if (after.reads.length > before.reads.length && !['refresh', 'decide'].includes(a.do)) return 'hidden request'
  if (a.do === 'decide' && canRead(before, a.by) && after.reads.length === before.reads.length) return 'decision without its own request'
  if (a.do === 'display' && answer.is === 'saved' && before.saved[a.by] === null) return 'copy of another account'
  const by = a.do === 'reply' ? before.reads[a.read].by : 'by' in a ? a.by : undefined
  if (by && !canRead(before, by) && !['deny', 'unavailable'].includes(answer.is)) return 'served without access'
  if (by && !canRead(before, by) && after.saved[by] !== before.saved[by]) return 'saved without access'
}

function explore(weaker?: Weaker) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is + (next.answer.text ?? ''))
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found: [...found].sort() }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start, requests = 0
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    if (next.state.reads.length > state.reads.length) requests++
    state = next.state
    return next.answer.is + (next.answer.text ?? '')
  })
  return { state, answers, requests }
}
const team = { by: 'team' } as const
const fill: Action[] = [{ do: 'refresh', ...team }, { do: 'handle', read: 0 }, { do: 'reply', read: 0, as: 'body' }]

test('BO-02 allowed: displays are free, equal refreshes share, each decision asks again', () => {
  const { answers, requests } = run([{ do: 'display', ...team }, { do: 'display', ...team }, { do: 'refresh', ...team }, { do: 'refresh', ...team },
    { do: 'handle', read: 0 }, { do: 'reply', read: 0, as: 'body' }, { do: 'decide', ...team }, { do: 'decide', ...team }, { do: 'display', ...team }])
  assert.deepEqual(answers, ['unavailable', 'unavailable', 'sent', 'joined', 'done', 'liveA', 'sent', 'sent', 'savedA'])
  assert.equal(requests, 3)
})

test('BO-02 refused: another account, ended access and every form that is not a plain GET', () => {
  assert.equal(run([...fill, { do: 'display', by: 'other' }]).answers.at(-1), 'unavailable')
  assert.deepEqual(run([...fill, { do: 'refresh', ...team }, { do: 'handle', read: 0 }, { do: 'revoke' }, { do: 'reply', read: 0, as: '304' }, { do: 'display', ...team }]).answers.slice(-2), ['deny', 'deny'])
  let permitted = 0
  for (const form of ['plain GET', 'GET with a field', 'field that implies POST', 'write'] as const)
    for (const purpose of ['display', 'refresh', 'decision', 'write'] as const) for (const access of [true, false])
      if (classify(form, purpose, access) !== 'deny') { permitted++; assert.deepEqual([form, access, purpose === 'write'], ['plain GET', true, false]) }
  assert.equal(permitted, 3)
})

test('BO-02 recovery: a lost edit reply stays blocked through a restart until the edit is seen', () => {
  const lost: Action[] = [...fill, { do: 'refresh', ...team }, { do: 'handle', read: 0 }, { do: 'edit' }, { do: 'restart' }, { do: 'display', ...team }, { do: 'reconcile' }]
  assert.deepEqual(run(lost).answers.slice(-2), ['unavailable', 'uncertain'])
  const { answers, state } = run([...lost, { do: 'editLands' }, { do: 'reconcile' }, { do: 'reply', read: 0, as: '304' }, { do: 'display', ...team }, ...fill, { do: 'display', ...team }])
  assert.deepEqual(answers.slice(-7), ['settled', 'stale', 'unavailable', 'sent', 'done', 'liveB', 'savedB'])
  assert.equal(state.fenced, false)
  // A decision that crossed the edit gives no text to decide on.
  const crossed: Action[] = [{ do: 'decide', ...team }, { do: 'handle', read: 0 }, { do: 'edit' }, { do: 'reply', read: 0, as: 'body' }]
  assert.equal(run(crossed).answers.at(-1), 'stale')
  assert.equal(run([{ do: 'edit' }, { do: 'decide', ...team }, { do: 'handle', read: 0 }, { do: 'reply', read: 0, as: 'body' }]).answers.at(-1), 'unsettledA')
})

test('BO-02 bounded: every reachable state of one edit, two accounts and two requests in flight', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [12_246, 119_715])
  for (const outcome of ['display savedA', 'display savedB', 'display unavailable', 'display deny', 'refresh joined', 'reply liveB', 'reply stale', 'reply unsettledA', 'reply unsettledB', 'reply deny', 'reconcile settled', 'reconcile uncertain', 'editRefused settled'])
    assert.ok(answers.has(outcome), outcome)
})

test('BO-02 negative control: each weaker cache rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'accept any reply after settlement': 'old copy', 'a late 304 revives': 'old copy', 'restart forgets the fence': 'old copy', 'any read settles the edit': 'old copy',
    'accounts share copies': 'copy of another account', 'serve after access ended': 'served without access', 'a decision joins': 'decision without its own request',
    'a late reply is live': 'old reply called live',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker).found.includes(fault), weaker)
  // GitHub still shows A because the edit is slow. Settling on that read keeps A after B is live.
  const { answers, state } = run([{ do: 'edit' }, { do: 'reconcile' }, ...fill, { do: 'editLands' }, { do: 'display', ...team }], 'any read settles the edit')
  assert.deepEqual([answers.at(-1), state.github], ['savedA', 'B'])
})

test('BO-02 bounded: a copy is reused only below both age limits', () => {
  let reused = 0
  for (let age = -1; age <= 31; age++) for (const asked of [undefined, 0, 5, 30, 60]) {
    const result = reusable(age * 1000, 30_000, asked === undefined ? undefined : asked * 1000)
    assert.equal(result, age >= 0 && age < 30 && (asked === undefined || age < asked), age + ' ' + asked)
    if (result) reused++
  }
  assert.equal(reused, 95)
  assert.deepEqual([reusable(29_000, 30_000), reusable(30_000, 30_000), reusable(29_000, 30_000, 5_000)], [true, false, false])
})

export type Pool = 'core' | 'points'
type Call = { at: 'travelling' | 'handled' | 'settled', cost: number, header: number }
export type Allowance = { github: Record<Pool, number>, left: Record<Pool, number | null>, calls: Partial<Record<Op, Call>> }
// Actor a has two calls and may make one. Actor b also has a background sweep and a GraphQL call.
const ops = { a1: ['a', 'core', false], a2: ['a', 'core', false], b1: ['b', 'core', false], sweep: ['b', 'core', true], b2: ['b', 'points', false] } as const
export type Op = keyof typeof ops
export type Spend = { do: 'admit', op: Op, store: boolean } | { do: 'handle', op: Op, cost: 0 | 1 } | { do: 'settle', op: Op, header: boolean } | { do: 'restart' }
export type WeakerSpend = 'a header refunds' | 'a failed store grants' | 'restart restores the allowance' | 'unknown means free' | 'one pool' | 'the sweep takes the last request'
const actorLimit = { a: 1, b: 2 }, keepForPeople = 1

export function spend(s: Allowance, a: Spend, weaker?: WeakerSpend): { state: Allowance, answer: string } | undefined {
  const names = Object.keys(ops) as Op[]
  if (a.do === 'restart') return { state: weaker === 'restart restores the allowance' ? { ...s, left: { ...s.left, core: 2 } } : s, answer: 'done' }
  const [actor, pool, background] = ops[a.op], call = s.calls[a.op], left = s.left[pool]
  const to = (answer: string, next?: Call, remaining = left) =>
    ({ answer, state: next ? { ...s, calls: { ...s.calls, [a.op]: next }, left: { ...s.left, [pool]: remaining } } : s })
  const open = names.filter(name => ops[name][1] === pool && s.calls[name] && s.calls[name].at !== 'settled')
  switch (a.do) {
    case 'admit': {
      if (!a.store && weaker !== 'a failed store grants') return to('unavailable')
      if (call) return to('duplicate')
      const sent: Call = { at: 'travelling', cost: 1, header: 0 }
      if (!a.store) return to('admitted', sent)
      if (names.filter(name => s.calls[name] && ops[name][0] === actor && ops[name][1] === pool).length >= actorLimit[actor]) return to('actor limit')
      if (left === null) return open.length && weaker !== 'unknown means free' ? to('unknown') : to('admitted', sent)
      if (left < 1) return to('empty')
      if (background && left - 1 < keepForPeople && weaker !== 'the sweep takes the last request') return to('kept for people')
      const next = to('admitted', sent, left - 1)
      if (weaker === 'one pool') next.state.left = { core: left - 1, points: left - 1 }
      return next
    }
    case 'handle': {
      if (call?.at !== 'travelling') return
      const limited = s.github[pool] === 0, cost = limited ? 0 : a.cost, header = s.github[pool] - cost
      const next = to(limited ? 'limited' : 'done', { at: 'handled', cost, header })
      return { ...next, state: { ...next.state, github: { ...s.github, [pool]: header } } }
    }
    case 'settle': {
      if (call?.at !== 'handled') return
      // Only this call's own unused part comes back. Others may still be on their way.
      const own = left === null ? null : left + 1 - call.cost, seen = Math.max(0, call.header - (open.length - 1))
      const known = !a.header ? own : weaker === 'a header refunds' ? call.header : own === null ? seen : Math.min(own, seen)
      return to('settled', { ...call, at: 'settled' }, known)
    }
  }
}

function brokenSpend(before: Allowance, a: Spend, after: Allowance, answer: string) {
  if (a.do === 'restart') return JSON.stringify(after) === JSON.stringify(before) ? undefined : 'forgotten'
  const [, pool, background] = ops[a.op], other = pool === 'core' ? 'points' : 'core'
  if (after.left[other] !== before.left[other]) return 'mixed units'
  if (answer === 'limited' && before.left[pool] !== null) return 'sent without allowance'
  if (a.do !== 'admit' || answer !== 'admitted') return
  if (!a.store) return 'granted without the store'
  const waiting = (Object.keys(ops) as Op[]).filter(name => ops[name][1] === pool && before.calls[name] && before.calls[name].at !== 'settled').length
  if (before.left[pool] === null && waiting) return 'two calls on an unknown allowance'
  if (background && before.left[pool] === 1) return 'last request to a sweep'
}

function exploreSpend(weaker?: WeakerSpend) {
  const queue: Allowance[] = [0, 1, 2, 3].flatMap(core => [core, null].map(left => ({ github: { core, points: 1 }, left: { core: left, points: 1 }, calls: {} })))
  const spends: Spend[] = [{ do: 'restart' }, ...(Object.keys(ops) as Op[]).flatMap((op): Spend[] => [{ do: 'admit', op, store: true }, { do: 'admit', op, store: false },
    { do: 'handle', op, cost: 0 }, { do: 'handle', op, cost: 1 }, { do: 'settle', op, header: true }, { do: 'settle', op, header: false }])]
  const key = ({ github, left, calls }: Allowance) => JSON.stringify([github, left, Object.keys(ops).map(op => calls[op as Op] ?? 0)])
  const seen = new Set(queue.map(key)), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of spends) {
    const next = spend(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = brokenSpend(before, action, next.state, next.answer), name = key(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

test('BO-02 bounded: five calls from two actors never spend an allowance that is not there', () => {
  const { states, steps, answers, found } = exploreSpend()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [16_620, 234_600])
  for (const outcome of ['admitted', 'duplicate', 'actor limit', 'empty', 'unknown', 'kept for people', 'unavailable', 'limited', 'settled']) assert.ok(answers.has(outcome), outcome)
})

test('BO-02 negative control: each weaker allowance rule breaks its promise', () => {
  const expected: Record<WeakerSpend, string> = {
    'a header refunds': 'sent without allowance', 'a failed store grants': 'granted without the store', 'restart restores the allowance': 'forgotten',
    'unknown means free': 'two calls on an unknown allowance', 'one pool': 'mixed units', 'the sweep takes the last request': 'last request to a sweep',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(exploreSpend(weaker as WeakerSpend).found.has(fault), weaker)
})

// Wait for the latest hint. A reset says nothing about a refusal while allowance is left.
export function waitUntil(now: number, hint: { retryAfter?: number, resetAt?: number, left?: number }) {
  const reset = hint.left ? undefined : hint.resetAt
  return Math.max(reset ?? 0, now + (hint.retryAfter ?? (reset === undefined ? 60 : 0)))
}

test('BO-02 allowed: at second 10 a reset at 20 and a delay of 15 mean second 25', () => {
  assert.equal(waitUntil(10, { retryAfter: 15, resetAt: 20 }), 25)
  assert.equal(waitUntil(10, { retryAfter: 5, resetAt: 20 }), 20)
  assert.deepEqual([waitUntil(10, {}), waitUntil(10, { resetAt: 3_000, left: 40 })], [70, 70])
})
