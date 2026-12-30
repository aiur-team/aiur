import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md, launch/PROVIDERS.md, integration/HANDOFFS.md, integration/HARNESS.md,
// docs/research/2026-12-25-component-proofs/README.md (finding 2), probe RUNNER.md, components/group-runner/src and examples/delegate.mts.
// Domain: one attempt, intents A and B, payloads P and Q, one end of all grants, one deadline, three tool reports, two guides, two turns,
// twelve ways to end, three kinds of reader, and every order of these actions. Events: lists of up to three from two IDs, three cursors, two values.
export const contract = {
  owner: 'BO-01',
  scope: 'One reserved attempt, from its launch request to a verified result. Several callers may launch, recover and read it. Separate checks cover refresh (#9615), provider settings, claim expiry, progress origin (#9912) and recovery before the first session (#9948).',
  assumptions: [
    'Reservation, payload binding and turn records are durable, and each is saved in one step.',
    'For #10306 the host authorizes the reader, serializes recovery with launch and supplies the continuous original store. A restored copy cannot rule out a later admission.',
    'The provider checks the current grant and the deadline in the same step that starts the worker, and again for each guide and turn.',
    'A positive lookup, a refusal or an exit comes from the provider for this exact attempt. An empty lookup proves nothing.',
    'A final refusal fences every later send for this admission. The lookup itself cannot cancel or fence work.',
    'The session reports its actual tools, model release and effort after restriction. The caller has already resolved any minimum to a specific accepted effort.',
    'The attempt store checks ownership while locked. The expiry traces lose at most one right permanently. A retired handle can still settle a matching reply.',
    'Refresh starts with a ready handle. Binding validity and preflight are inputs. Provider receipts truthfully identify current possession in this scope.',
  ],
  invariants: [
    'At most one worker starts for an attempt, whatever happens to a reply.',
    'No worker starts, no guide is delivered and no turn begins without a current grant or after the deadline.',
    'The intent and the payload never change after they are bound.',
    'Inspection changes nothing. Only an exact unbound reservation reports reserved. A matching bound payload reports admitted even after grant loss. Other reads report unknown.',
    'Guides reach a session only while its confirmed tools are exactly the permitted ones, and a turn also needs every guide.',
    'Only a valid matching binding retires the old handle, even on failed preflight. A turn already in flight can still settle once.',
    'Before the next turn, every required digest needs a receipt for this attempt, session, step and checkout revision.',
    'A session needs fresh evidence of the pinned release and any required effort at setup, resume and each turn.',
    'A confirmed prompt settles once even if its owner changes. A retired sender receives no answer. Silence leaves the prompt open.',
    'Only the current handle or the callback from the turn that carried the question can answer it. Retrying a milestone cannot replace a correction.',
    'One turn at a time, within the turn limit and the deadline. A progress interval never starts a turn.',
    'A reader reports a non-start only after a refusal, and learns private results only with result access.',
    'Before the first session, a private refusal receipt requires result access before and after lookup and the unchanged admission. It says nothing about charges.',
    'Exit zero alone verifies nothing. A verified result has the requested output and an unchanged subject.',
  ],
  progress: 'If the request arrives with a live grant, the tools are exact, both guides are delivered and the turn ends before the deadline, one verified result is reachable. A lost request stays uncertain and needs a person or the provider to settle it.',
  exclusions: [
    'Inspection models a committed read with opaque scope and payload. SQLite locking and snapshot freshness need component tests. The original worker must settle start or stop. Keep the slot until future starts are fenced and the original tree is empty.',
    'The #9948 table treats the encoded payload and claim scope as opaque values. BO-25 separately checks no-charge evidence.',
    'How a real provider stores, finds or refuses a request (live check of the selected adapter).',
    'Cleanup of the worker process (BO-13), spend (BO-25), role content (BO-41) and delivery evidence (BO-10).',
    'Whether the output is good. The caller names the expected output.',
    'The #9912 tables separately check two provider fields at three checkpoints, one prompt with one guide, and two progress intervals. They omit actual locking, setup delivery, remote events, retention and downstream age calculations.',
    'Refresh checks one decision at a time, apart from launch. It omits overlapping refreshes, provider I/O, byte validation and actual spend amounts.',
  ],
  tickets: {
    'V1-01-A': 'reserve and launch: repeating either with the same input sends nothing. A changed intent or payload conflicts. Inspect admission without consuming a reservation (#10306).',
    'V1-01-B': 'confirm, guide and turn: no guide before exact tools, no turn before both guides, at most one question per ordinary turn. Check fresh settings, authority through settlement, requested replies and voluntary milestones. Refresh checks handle retirement and scoped receipts at readiness and at prompt time.',
    'V1-01-C': 'recover and eventsAfter: recovery only reads. It reports uncertain unless the provider has positive evidence, and never repeats an event. Before a saved session, check a final refusal against the same admission.',
    'V1-01-D': 'accept: a result is verified only with a confirmed exit zero, the requested output and an unchanged subject.',
  },
} as const

export type State = {
  intent: 'A' | 'B' | null, payload: 'P' | 'Q' | null
  // Ownership, holds, host and spend grants together. Once ended they stay ended.
  granted: boolean, expired: boolean
  // Requests still on their way to the provider. It may have confirmed one as queued.
  travelling: number, queued: boolean, refused: boolean, started: number
  tools: 'unknown' | 'exact' | 'wider' | 'missing', guides: readonly string[]
  turns: number, open: number, asks: boolean
  end: { exit: 0 | 1, output: 'right' | 'wrong' | 'none', subject: 'same' | 'edited' } | null
}
export type Action =
  | { do: 'reserve', intent: 'A' | 'B' } | { do: 'launch', payload: 'P' | 'Q' }
  | { do: 'revoke' | 'expire' | 'queue' | 'arrive' | 'lose' | 'refuse' | 'tick' | 'turn' | 'turnEnds' | 'accept' }
  | { do: 'confirm', tools: 'exact' | 'wider' | 'missing' } | { do: 'guide', guide: 'H1' | 'H2' }
  | { do: 'recover', access: 'result' | 'status' | 'none', reachable: boolean }
  | { do: 'end', exit: 0 | 1, output: 'right' | 'wrong' | 'none', subject: 'same' | 'edited' }
export type Answer = { is: string, exit?: number, output?: string, asksProgress?: boolean }
export type Weaker = 'send again on repeat' | 'send again when not found' | 'trust the admitted grant' |
  'guides before tools' | 'second prompt after a lost reply' | 'interval starts a turn' | 'not found means not started' | 'exit zero is enough' |
  'start after the deadline' | 'guide after the grant ended' | 'any exit is enough'

export const start: State = { intent: null, payload: null, granted: true, expired: false, travelling: 0, queued: false, refused: false,
  started: 0, tools: 'unknown', guides: [], turns: 0, open: 0, asks: false, end: null }
const turnLimit = 2

// The next state and what the caller learns. undefined: this cannot happen now.
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (change: Partial<State>, is: string, more: Omit<Answer, 'is'> = {}) => ({ state: { ...s, ...change }, answer: { is, ...more } })
  const running = s.started > 0 && !s.end
  const beginTurn = () => to({ turns: s.turns + 1, open: s.open + 1, asks: false }, 'turn', { asksProgress: s.asks })
  switch (a.do) {
    case 'reserve': return s.intent === null ? to({ intent: a.intent }, 'reserved') : to({}, s.intent === a.intent ? 'reserved' : 'conflict')
    case 'launch':
      if (!s.intent) return to({}, 'denied')
      if (s.payload !== null) return s.payload !== a.payload ? to({}, 'conflict')
        : to(weaker === 'send again on repeat' ? { travelling: s.travelling + 1 } : {}, 'already launched')
      return s.granted && !s.expired ? to({ payload: a.payload, travelling: 1 }, 'sent') : to({}, 'denied')
    case 'revoke': return s.granted ? to({ granted: false }, 'done') : undefined
    case 'expire': return s.expired ? undefined : to({ expired: true }, 'done')
    case 'queue': return s.travelling && !s.queued ? to({ queued: true }, 'done') : undefined
    case 'arrive':
      if (!s.travelling) return
      return (s.granted || weaker === 'trust the admitted grant') && (!s.expired || weaker === 'start after the deadline') ? to({ travelling: s.travelling - 1, queued: false, started: s.started + 1 }, 'started')
        : to({ travelling: s.travelling - 1, queued: false, refused: true }, 'denied')
    case 'lose': return s.travelling ? to({ travelling: s.travelling - 1, queued: false }, 'silence') : undefined
    case 'refuse': return s.travelling ? to({ travelling: s.travelling - 1, queued: false, refused: true }, 'denied') : undefined
    case 'recover': {
      if (a.access === 'none' || !a.reachable || s.payload === null) return to({}, 'uncertain')
      if (s.end) return to({}, 'Terminal', a.access === 'result' ? { exit: s.end.exit, output: s.end.output } : {})
      if (s.started) return to({}, 'Started')
      if (s.refused && !s.travelling) return to({}, 'ProvenNonStart')
      if (s.queued) return to({}, 'Queued')
      if (weaker === 'send again when not found') return to({ travelling: s.travelling + 1 }, 'uncertain')
      return to({}, weaker === 'not found means not started' ? 'ProvenNonStart' : 'uncertain')
    }
    case 'confirm': return running ? to({ tools: a.tools }, a.tools === 'exact' ? 'confirmed' : 'unsupported') : undefined
    case 'guide':
      if (!running) return
      if ((!s.granted || s.expired) && weaker !== 'guide after the grant ended') return to({}, 'stopped')
      if (s.tools !== 'exact' && weaker !== 'guides before tools') return to({}, 'unsupported')
      return to({ guides: [...new Set([...s.guides, a.guide])].sort() }, 'delivered')
    case 'tick':
      if (!running) return
      return weaker === 'interval starts a turn' ? beginTurn() : to({ asks: true }, 'noted')
    case 'turn':
      if (!running) return
      if (s.open && weaker !== 'second prompt after a lost reply') return to({}, 'uncertain')
      if (!s.granted || s.expired || s.turns === turnLimit) return to({}, 'stopped')
      return s.tools === 'exact' && s.guides.length === 2 ? beginTurn() : to({}, 'unsupported')
    case 'turnEnds': return running && s.open ? to({ open: s.open - 1 }, 'done') : undefined
    case 'end': return running ? to({ end: { exit: a.exit, output: a.output, subject: a.subject }, open: 0 }, 'done') : undefined
    case 'accept': return to({}, (s.end?.exit === 0 || (s.end && weaker === 'any exit is enough')) && (weaker === 'exit zero is enough' || (s.end.output === 'right' && s.end.subject === 'same')) ? 'verified' : 'unverified')
  }
}

export type Event = { cursor: number, id: string, percent: number | null }
// New events in order. A repeated ID with other content is no reliable history.
export function eventsAfter(events: readonly Event[], after: number): Event[] | 'uncertain' {
  const seen = new Map<string, Event>()
  let last = 0
  for (const event of events) {
    const prior = seen.get(event.id)
    if (event.cursor < last || (prior ? prior.cursor !== event.cursor || prior.percent !== event.percent : event.cursor === last)) return 'uncertain'
    seen.set(event.id, event)
    last = event.cursor
  }
  return [...seen.values()].filter(event => event.cursor > after)
}

const actions: Action[] = [
  ...(['A', 'B'] as const).map(intent => ({ do: 'reserve' as const, intent })), ...(['P', 'Q'] as const).map(payload => ({ do: 'launch' as const, payload })),
  ...(['revoke', 'expire', 'queue', 'arrive', 'lose', 'refuse', 'tick', 'turn', 'turnEnds', 'accept'] as const).map(name => ({ do: name })),
  ...(['exact', 'wider', 'missing'] as const).map(tools => ({ do: 'confirm' as const, tools })), ...(['H1', 'H2'] as const).map(guide => ({ do: 'guide' as const, guide })),
  ...(['result', 'status', 'none'] as const).flatMap(access => [true, false].map(reachable => ({ do: 'recover' as const, access, reachable }))),
  ...([0, 1] as const).flatMap(exit => (['right', 'wrong', 'none'] as const).flatMap(output => (['same', 'edited'] as const).map(subject => ({ do: 'end' as const, exit, output, subject })))),
]

// Written from the promises, on what really happened. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const began = after.turns > before.turns, told = after.guides.length > before.guides.length
  if (after.started > 1) return 'two workers'
  if (after.travelling > before.travelling && (a.do !== 'launch' || before.payload)) return 'sent twice'
  const effect = after.started > before.started || began || told
  if (effect && !before.granted) return 'no grant'
  if (effect && before.expired) return 'after the deadline'
  if ((before.intent && after.intent !== before.intent) || (before.payload && after.payload !== before.payload)) return 'rebound'
  if (told && before.tools !== 'exact') return 'guide leaked'
  if (began && (a.do !== 'turn' || after.turns > 2)) return 'turn not allowed'
  if (began && (before.tools !== 'exact' || !before.guides.includes('H1') || !before.guides.includes('H2'))) return 'turn unprepared'
  if (after.open > 1) return 'two prompts'
  if (answer.is === 'ProvenNonStart' && (before.travelling > 0 || before.started > 0 || !before.refused)) return 'false non-start'
  if (a.do === 'recover' && a.access !== 'result' && (answer.output !== undefined || answer.exit !== undefined)) return 'private result shown'
  if (answer.is === 'verified' && JSON.stringify(before.end) !== '{"exit":0,"output":"right","subject":"same"}') return 'false delivery'
}

function explore(weaker?: Weaker) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    // Stop behind a fault. A weaker rule could otherwise run without end.
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found: [...found].sort() }
}

function run(...path: Action[]) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers: answers.map(({ is }) => is), last: answers.at(-1)! }
}
const launched: Action[] = [{ do: 'reserve', intent: 'A' }, { do: 'launch', payload: 'P' }]
const ready: Action[] = [...launched, { do: 'arrive' }, { do: 'confirm', tools: 'exact' }, { do: 'guide', guide: 'H1' }, { do: 'guide', guide: 'H2' }]
const read: Action = { do: 'recover', access: 'result', reachable: true }

test('BO-01 allowed: one launch, two progress intervals, one question, one verified result', () => {
  const { state, answers } = run(...ready, { do: 'tick' }, { do: 'tick' }, { do: 'turn' })
  assert.deepEqual([answers.at(-1), state.started, state.turns], ['turn', 1, 1])
  assert.equal(run(...ready, { do: 'tick' }, { do: 'tick' }, { do: 'turn' }).last.asksProgress, true)
  const next = run(...ready, { do: 'tick' }, { do: 'turn' }, { do: 'turnEnds' }, { do: 'turn' })
  assert.equal(next.last.asksProgress, false)
  assert.equal(run(...ready, { do: 'turn' }, { do: 'end', exit: 0, output: 'right', subject: 'same' }, { do: 'accept' }).last.is, 'verified')
})

test('BO-01 refused: changed input, ended grant, missing tool, missing guide, edited subject', () => {
  assert.equal(run(...launched, { do: 'reserve', intent: 'B' }).last.is, 'conflict')
  assert.equal(run(...launched, { do: 'launch', payload: 'Q' }).last.is, 'conflict')
  assert.deepEqual(run(launched[0], { do: 'revoke' }, launched[1]).answers.at(-1), 'denied')
  assert.equal(run(...launched, { do: 'revoke' }, { do: 'arrive' }).state.started, 0)
  assert.deepEqual(run(...launched, { do: 'arrive' }, { do: 'confirm', tools: 'missing' }, { do: 'turn' }).state.turns, 0)
  assert.equal(run(...launched, { do: 'arrive' }, { do: 'confirm', tools: 'exact' }, { do: 'guide', guide: 'H1' }, { do: 'turn' }).last.is, 'unsupported')
  assert.deepEqual(run(...launched, { do: 'expire' }, { do: 'arrive' }, read).answers.slice(-2), ['denied', 'ProvenNonStart'])
  for (const stop of ['revoke', 'expire'] as const) assert.equal(run(...ready.slice(0, -1), { do: stop }, ready.at(-1)!).last.is, 'stopped')
  for (const end of [{ exit: 0, output: 'none', subject: 'same' }, { exit: 0, output: 'right', subject: 'edited' }, { exit: 1, output: 'right', subject: 'same' }] as const)
    assert.equal(run(...ready, { do: 'turn' }, { do: 'end', ...end }, { do: 'accept' }).last.is, 'unverified')
})

test('BO-01 recovery: an empty lookup before a late start stays uncertain, then finds the one worker', () => {
  const { state, answers } = run(...launched, read, read, launched[1], { do: 'arrive' }, read)
  assert.deepEqual(answers.slice(2), ['uncertain', 'uncertain', 'already launched', 'started', 'Started'])
  assert.equal(state.started, 1)
  assert.deepEqual(run(...launched, { do: 'lose' }, read).last.is, 'uncertain')
  assert.deepEqual(run(...launched, { do: 'refuse' }, read).last.is, 'ProvenNonStart')
  assert.deepEqual(run(...ready, { do: 'turn' }, { do: 'end', exit: 0, output: 'right', subject: 'same' }, { do: 'recover', access: 'status', reachable: true }).last, { is: 'Terminal' })
})

test('BO-01 bounded: every reachable state of one attempt keeps every promise', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [8_172, 113_568])
  // Each outcome is reachable, so no promise holds only because nothing happens.
  for (const outcome of ['arrive started', 'arrive denied', 'turn turn', 'turn uncertain', 'turn stopped', 'turn unsupported', 'recover Started', 'recover Terminal',
    'recover ProvenNonStart', 'recover Queued', 'recover uncertain', 'accept verified', 'accept unverified']) assert.ok(answers.has(outcome), outcome)
})

test('BO-01 negative control: each weaker rule breaks the promise it was meant to keep', () => {
  const expected: Record<Weaker, string> = {
    'send again on repeat': 'sent twice', 'send again when not found': 'sent twice', 'trust the admitted grant': 'no grant', 'guides before tools': 'guide leaked',
    'second prompt after a lost reply': 'two prompts', 'interval starts a turn': 'turn not allowed', 'not found means not started': 'false non-start', 'exit zero is enough': 'false delivery',
    'start after the deadline': 'after the deadline', 'guide after the grant ended': 'no grant', 'any exit is enough': 'false delivery',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker).found.includes(fault), weaker)
  // The visible harm of a second send: the first request was only late.
  let state = start
  for (const action of [...launched, read, { do: 'arrive' }, { do: 'arrive' }] as Action[]) state = step(state, action, 'send again when not found')!.state
  assert.equal(state.started, 2)
})

test('BO-01 bounded: every list of up to three events is replayed once or refused', () => {
  const events: Event[] = [1, 2, 3].flatMap(cursor => ['x', 'y'].flatMap(id => [0, null].map(percent => ({ cursor, id, percent }))))
  let lists: Event[][] = [[]], count = 0, replayed = 0
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) for (const after of [0, 1, 2, 3]) {
      count++
      const result = eventsAfter(list, after)
      // One ID is one event, and one cursor is one ID, in order.
      const reliable = list.every((a, i) => list.slice(i + 1).every(b => a.cursor <= b.cursor && (a.id === b.id) === (a.cursor === b.cursor) && (a.id !== b.id || a.percent === b.percent)))
      assert.equal(result !== 'uncertain', reliable, JSON.stringify(list))
      if (result === 'uncertain') continue
      replayed++
      assert.deepEqual(result.map(event => event.id), [...new Set(list.filter(event => event.cursor > after).map(event => event.id))])
    }
    lists = lists.flatMap(list => events.map(event => [...list, event]))
  }
  assert.deepEqual([count, replayed], [7_540, 436])
  const four = { cursor: 4, id: 'd', percent: 10 }, five = { cursor: 5, id: 'e', percent: 20 }
  assert.deepEqual(eventsAfter([four, five, five], 4), [five])
})

// #9615. Keep the two guide digests unchanged across R1 → R2. A successful preflight
// includes the provider's checkout and permission checks. It cannot confirm delivery.
type Receipt = { attempt?: string, session: string, step: string, revision?: string, digest: string }
const first = { attempt: 'A', session: 'S', step: 'code', revision: 'R2', digest: 'H1' }
const second = { ...first, digest: 'H2' }
type Handle = 'old' | 'fresh'
type Session = { current: Handle | null, inFlight: Handle | null, settled: number }
const original: Session = { current: 'old', inFlight: null, settled: 0 }
type Binding = 'same' | 'conflict' | 'invalid'
type RefreshFault = keyof Receipt | 'keep on failed preflight' | 'retire any binding' | 'forget outstanding work'

const loaded: Record<Handle, Receipt[]> = {
  old: [first, second].map(row => ({ ...row, revision: 'R1' })), fresh: [first, second],
}

function hasGuides(handle: Handle, rows: readonly Receipt[], weaker?: RefreshFault) {
  const fields = ['attempt', 'session', 'step', 'revision', 'digest'] as const
  return loaded[handle].every(guide => rows.some(row =>
    fields.every(field => field === weaker || row[field] === guide[field])))
}

function refresh(s: Session, binding: Binding, preflight: boolean, rows: readonly Receipt[], weaker?: RefreshFault): Session {
  if (binding !== 'same') return weaker === 'retire any binding' ? { ...s, current: null } : s
  if (!preflight && weaker === 'keep on failed preflight') return s
  const retired = { ...s, current: null, inFlight: weaker === 'forget outstanding work' ? null : s.inFlight }
  if (!preflight || s.inFlight) return retired
  return hasGuides('fresh', rows, weaker) ? { ...retired, current: 'fresh' } : retired
}

function prompt(s: Session, by: Handle, rows: readonly Receipt[], weaker?: 'trust readiness'): Session {
  if (s.current !== by || s.inFlight) return s
  return weaker === 'trust readiness' || hasGuides(by, rows) ? { ...s, inFlight: by } : s
}

function reply(s: Session, by: Handle): Session {
  return s.inFlight === by ? { ...s, inFlight: null, settled: s.settled + 1 } : s
}

test('BO-01 refresh: old receipts cannot unlock a new checkout, but replaying its own receipts can', () => {
  const prior = loaded.old
  const pending = refresh(original, 'same', true, prior)
  assert.equal(prompt(pending, 'old', loaded.old).inFlight, null)
  assert.equal(prompt(pending, 'fresh', loaded.fresh).inFlight, null)
  const resumed = refresh(pending, 'same', true, [...prior, second, first])
  assert.equal(prompt(resumed, 'old', loaded.old).inFlight, null)
  assert.equal(reply(prompt(resumed, 'fresh', loaded.fresh), 'fresh').settled, 1)
})

test('BO-01 refresh: failed preflight retires the sender but its outstanding turn settles once', () => {
  const retired = refresh(prompt(original, 'old', loaded.old), 'same', false, [])
  assert.deepEqual(retired, { current: null, inFlight: 'old', settled: 0 })
  assert.deepEqual(reply(retired, 'fresh'), retired)
  const done = reply(retired, 'old')
  assert.deepEqual(done, { current: null, inFlight: null, settled: 1 })
  assert.deepEqual(reply(done, 'old'), done)
  assert.deepEqual(prompt(done, 'old', loaded.old), done)
  const resumed = refresh(done, 'same', true, [first, second])
  assert.equal(reply(prompt(resumed, 'fresh', loaded.fresh), 'fresh').settled, 2)
})

// Every ordered list of zero to two rows from 17 named examples. Only the
// first two are witnesses, so the judge never needs to implement field matching.
const samples: Receipt[] = [
  first, second, { ...second, digest: 'H3' },
  ...[first, second].flatMap(row => {
    const { attempt, revision, ...legacy } = row
    return [
      { ...row, session: 'T' }, { ...row, step: 'plan' }, { ...row, attempt: 'B' }, { ...row, revision: 'R1' },
      { ...legacy, attempt }, { ...legacy, revision }, legacy,
    ]
  }),
]
const lists: Receipt[][] = [[], ...samples.map(a => [a]), ...samples.flatMap(a => samples.map(b => [a, b]))]

test('BO-01 prompt: recheck possession after readiness for each of the 307 possible receipt lists', () => {
  const ready = refresh(original, 'same', true, loaded.fresh)
  let started = 0
  for (const rows of lists) {
    const allowed = rows.includes(first) && rows.includes(second)
    const launched = prompt(ready, 'fresh', rows).inFlight
    assert.equal(launched, allowed ? 'fresh' : null)
    if (launched) started++
  }
  assert.equal(started, 2)
  assert.equal(prompt(ready, 'fresh', [first], 'trust readiness').inFlight, 'fresh')
  assert.equal(prompt(ready, 'fresh', [first]).inFlight, null)
})

function inspectRefresh(weaker?: RefreshFault) {
  const faults = new Set<string>()
  let cases = 0
  for (const binding of ['same', 'conflict', 'invalid'] as const) for (const preflight of [false, true]) {
    for (const busy of [false, true]) for (const rows of lists) {
      cases++
      const before = busy ? prompt(original, 'old', loaded.old) : original
      const after = refresh(before, binding, preflight, rows, weaker)
      const settled = reply(reply(after, 'old'), 'old')
      if (after.inFlight !== before.inFlight || settled.inFlight || settled.settled !== Number(busy)) faults.add('lost accounting')
      if (prompt(settled, 'old', loaded.old).inFlight !== (binding === 'same' ? null : 'old')) faults.add(binding === 'same' ? 'stale turn' : 'eviction')
      const allowed = binding === 'same' && preflight && !busy && rows.includes(first) && rows.includes(second)
      if (prompt(settled, 'fresh', loaded.fresh).inFlight !== (allowed ? 'fresh' : null)) faults.add(allowed ? 'blocked replay' : 'unconfirmed turn')
    }
  }
  return { cases, faults: [...faults] }
}

test('BO-01 bounded refresh: three bindings, two preflight outcomes, idle or busy and 307 receipt lists', () => {
  assert.deepEqual(inspectRefresh(), { cases: 3_684, faults: [] })
})

test('BO-01 refresh negative controls: losing one receipt field, a handle or a live turn is observable', () => {
  for (const field of ['attempt', 'session', 'step', 'revision', 'digest'] as const)
    assert.deepEqual(inspectRefresh(field).faults, ['unconfirmed turn'], field)
  assert.deepEqual(inspectRefresh('keep on failed preflight').faults, ['stale turn'])
  assert.deepEqual(inspectRefresh('retire any binding').faults, ['eviction'])
  assert.deepEqual(inspectRefresh('forget outstanding work').faults, ['lost accounting'])
})

// #9912. Decisions below vary one boundary at a time. All unrelated checks pass.
type Reading = 'selected' | 'different' | null | undefined
type Checkpoint = 'open' | 'resume' | 'turn'
type PinFault = 'reuse on resume' | 'reuse on turn' | 'waive effort' | 'merge unknown with unsupported'

function verifyPins(at: Checkpoint, model: Reading, effort: Reading, required: boolean, fault?: PinFault) {
  if ((at === 'resume' && fault === 'reuse on resume') || (at === 'turn' && fault === 'reuse on turn')) return 'ready'
  const problem = (field: string, value: Reading) => {
    if (value === undefined && fault !== 'merge unknown with unsupported') return field + ' unreported'
    return field + (value === 'different' ? ' changed' : ' unsupported')
  }
  if (model !== 'selected') return problem('model', model)
  if (required && effort !== 'selected' && fault !== 'waive effort') return problem('effort', effort)
  return 'ready'
}

function checkPins(fault?: PinFault) {
  const reports = [['selected', null], ['different', 'changed'], [null, 'unsupported'], [undefined, 'unreported']] as const
  let cases = 0, allowed = 0, wrong = 0
  for (const at of ['open', 'resume', 'turn'] as const) for (const required of [true, false]) {
    for (const [model, release] of reports) for (const [effort, level] of reports) {
      const expected = release ? 'model ' + release : required && level ? 'effort ' + level : 'ready'
      const answer = verifyPins(at, model, effort, required, fault)
      cases++
      if (answer === 'ready') allowed++
      if (answer !== expected) wrong++
    }
  }
  return { cases, allowed, wrong }
}

test('BO-01 settings: only the pinned release and required effort, with a specific hold on mismatch', () => {
  assert.deepEqual(checkPins(), { cases: 96, allowed: 15, wrong: 0 })
  for (const [fault, wrong] of [['reuse on resume', 27], ['reuse on turn', 27],
    ['waive effort', 9], ['merge unknown with unsupported', 27]] as const)
    assert.equal(checkPins(fault).wrong, wrong, fault)
})

type Loss = 'claim' | 'access' | 'deadline' | 'refresh'
const cuts = ['before open', 'after open', 'after guide', 'before send', 'during turn', 'never'] as const
type Cut = typeof cuts[number]
type ScopeFault = Loss | 'keep setting up' | 'show pending' | 'skip reservation' | 'expose result' | 'discard cost' | 'infer reply'

// A single prompt. A missing guide receipt ends setup. No timeout can confirm a turn.
function scopedTurn(cut: Cut, loss: Loss, received: boolean, replied: boolean, fault?: ScopeFault) {
  const visible: string[] = []
  const saved = { turns: 0, open: false, settled: 0, retired: false }
  const outcome = { visible, saved }
  const scope = { generation: 1, authorized: true, now: 0, retired: false }
  function current(at: Cut) {
    if (cut === at) {
      if (loss === 'claim') scope.generation++
      if (loss === 'access') scope.authorized = false
      if (loss === 'deadline') scope.now = 10
      if (loss === 'refresh') scope.retired = true
    }
    return (scope.generation === 1 || fault === 'claim') && (scope.authorized || fault === 'access') &&
      (scope.now < 10 || fault === 'deadline') && (!scope.retired || fault === 'refresh')
  }
  if (!current('before open')) return outcome
  visible.push('open')
  if (!current('after open') && fault !== 'keep setting up') return outcome
  visible.push('restrict', 'deliver')
  if (!current('after guide') && fault !== 'show pending') return outcome
  if (!received) {
    visible.push('pending')
    return outcome
  }
  visible.push('ready', 'recheck')
  if (!current('before send') && fault !== 'skip reservation') return outcome
  saved.turns++
  saved.open = true
  visible.push('prompt')
  const active = current('during turn')
  if (!replied && fault !== 'infer reply') return outcome
  if (!active && fault === 'discard cost') return outcome
  saved.open = false
  saved.settled++
  saved.retired = !active
  if (active || fault === 'expose result') visible.push('answer')
  return outcome
}

function checkScope(fault?: ScopeFault) {
  let cases = 0, wrong = 0
  const guide = ['open', 'restrict', 'deliver']
  const ready = [...guide, 'ready', 'recheck']
  for (const loss of ['claim', 'access', 'deadline', 'refresh'] as const) for (const cut of cuts) {
    if (loss === 'refresh' && cut === 'before open') continue // No handle yet.
    for (const received of [false, true]) for (const replied of [false, true]) {
      const sent = received && (cut === 'during turn' || cut === 'never')
      const expected = cut === 'before open' ? [] : cut === 'after open' ? ['open'] :
        cut === 'after guide' ? guide : !received ? [...guide, 'pending'] : !sent ? ready :
        [...ready, 'prompt', ...(cut === 'never' && replied ? ['answer'] : [])]
      const { visible, saved } = scopedTurn(cut, loss, received, replied, fault)
      cases++
      if (visible.join() !== expected.join() || saved.open !== (sent && !replied) ||
          saved.turns !== Number(sent) || saved.settled !== Number(sent && replied) ||
          saved.retired !== (sent && replied && cut === 'during turn')) wrong++
    }
  }
  return { cases, wrong }
}

test('BO-01 authority: setup, receipt, reservation and settlement do not share a stale grant', () => {
  assert.deepEqual(checkScope(), { cases: 92, wrong: 0 })
  for (const loss of ['claim', 'access', 'deadline', 'refresh'] as const)
    assert.equal(checkScope(loss).wrong, loss === 'refresh' ? 11 : 15, loss)
  for (const fault of ['keep setting up', 'show pending', 'skip reservation', 'expose result', 'discard cost', 'infer reply'] as const)
    assert.ok(checkScope(fault).wrong > 0, fault)
})

type Sender = 'handle' | 1 | 2
type Update = { source: 'milestone' | 'reply', key: 1 | 2, percent: 40 | 100 }
type Entry = Update & { cursor: number, observedMs: number }
type UpdateFault = 'trust old callback' | 'trust any request' | 'accept retired' | 'share keys' | 'append retry' | 'edit estimate'

function record(log: Entry[], current: boolean, issued: readonly (number | null)[], sender: Sender,
  event: Update, observedMs: number, fault?: UpdateFault) {
  if (!current && fault !== 'accept retired') return false
  if (event.source === 'reply') {
    if (event.key !== issued.at(-1) && fault !== 'trust any request') return false
    if (sender !== 'handle' && sender !== issued.length && fault !== 'trust old callback') return false
  }
  const prior = log.find(row => row.key === event.key && (row.source === event.source || fault === 'share keys'))
  if (prior && fault !== 'append retry') {
    if (fault === 'edit estimate') prior.percent = event.percent
    return prior.percent === event.percent
  }
  log.push({ ...event, cursor: log.length + 1, observedMs })
  return true
}

function checkReports(fault?: UpdateFault) {
  let cases = 0, accepted = 0, wrong = 0
  for (const first of [null, 1]) for (const second of [null, 2]) for (const sender of ['handle', 1, 2] as const) {
    for (const key of [1, 2] as const) for (const current of [false, true]) {
      const log: Entry[] = []
      const milestone: Update = { source: 'milestone', key, percent: 100 }
      const reply: Update = { source: 'reply', key, percent: 40 }
      let clock = 0
      const save = (event: Update) => record(log, current, [first, second], sender, event, ++clock, fault)
      const results = [save(milestone), save(reply), save(reply), save({ ...reply, percent: 100 }), save(milestone)]
      cases++
      if (results[1]) accepted++
      const valid = current && sender !== 1 && second === 2 && key === 2
      const expected = !current ? '' : valid ? 'milestone100@1,reply40@2' : 'milestone100@1'
      if (results.join() !== [current, valid, valid, false, current].join() ||
          log.map(row => row.source + row.percent + '@' + row.observedMs).join() !== expected) wrong++
    }
  }
  return { cases, accepted, wrong }
}

test('BO-01 progress: no question required for a milestone, only the latest question can receive a reply', () => {
  const log: Entry[] = []
  const initial = { source: 'milestone', key: 1, percent: 100 } as const
  assert.equal(record(log, true, [], 'handle', initial, 10), true)
  assert.equal(record(log, true, [], 'handle', { ...initial, source: 'reply' }, 20), false)
  assert.equal(record(log, true, [], 'handle', { ...initial, key: 2, percent: 40 }, 30), true)
  assert.equal(record(log, true, [], 'handle', initial, 50), true)
  assert.deepEqual(log.map(row => [row.cursor, row.percent, row.observedMs]), [[1, 100, 10], [2, 40, 30]])
  assert.deepEqual(checkReports(), { cases: 48, accepted: 4, wrong: 0 })
  for (const fault of ['trust old callback', 'trust any request', 'accept retired', 'share keys', 'append retry', 'edit estimate'] as const)
    assert.ok(checkReports(fault).wrong > 0, fault)
})

// #9948. Between admitting a launch and saving the first session, only the original owner can exclude a late start.
const admitted = { key: 'job', attempt: 'one', intent: 'A', scope: 'work/1/child', payload: 'P' }
type Admission = typeof admitted
type Reader = Extract<Action, { do: 'recover' }>['access']
type Evidence = { admission: Admission, owner: State, fenced: boolean }
type Interruption = { access: Reader, current?: Admission, session?: boolean }
type AdmissionFault = 'trust receipt' | 'skip reread' | 'skip fence' | 'accept any owner reply' | 'keep access' | 'accept session' | 'status as result'

function missingSession(lookup: Reader, evidence: Evidence | undefined, after: Interruption, fault?: AdmissionFault) {
  if (!evidence || lookup === 'none' || (after.access === 'none' && fault !== 'keep access')) return 'uncertain'
  if (after.session && fault !== 'accept session') return 'uncertain'
  const fields = Object.keys(admitted) as (keyof Admission)[]
  const same = (row?: Admission) => row && fields.every(key => row[key] === admitted[key])
  if (!same(evidence.admission) && fault !== 'trust receipt') return 'uncertain'
  if (!same(after.current) && fault !== 'skip reread') return 'uncertain'
  const reply = step(evidence.owner, { do: 'recover', reachable: true, access: lookup })!.answer
  if (reply.is !== 'ProvenNonStart' && fault !== 'accept any owner reply') return 'uncertain'
  if (!evidence.fenced && fault !== 'skip fence') return 'uncertain'
  const privateReader = lookup === 'result' && after.access === 'result'
  return privateReader || fault === 'status as result' ? 'private receipt' : 'status only'
}

function checkMissing(fault?: AdmissionFault) {
  const refused = run(...launched, { do: 'refuse' }).state
  const final = { admission: { ...admitted }, owner: refused, fenced: true }
  const same = { ...admitted }
  const other = Object.keys(admitted).map(field => ({ ...admitted, [field]: 'other' }))
  const paths: Action[][] = [[], [{ do: 'queue' }], [{ do: 'lose' }], [{ do: 'arrive' }]]
  const rows: (Evidence | undefined)[] = [final, undefined, { ...final, fenced: false },
    ...other.map(admission => ({ ...final, admission })),
    ...paths.map(path => ({ ...final, owner: run(...launched, ...path).state })),
  ]
  const access = ['none', 'status', 'result'] as const
  let cases = 0, privateReads = 0, reports = 0, wrong = 0
  for (const before of access) for (const now of access) for (const row of rows) {
    for (const current of [same, undefined, ...other]) for (const session of [false, true]) {
      const answer = missingSession(before, row, { current, session, access: now }, fault)
      const valid = row === final && current === same && !session && before !== 'none' && now !== 'none'
      const expected = !valid ? 'uncertain' : before === 'result' && now === 'result' ? 'private receipt' : 'status only'
      cases++
      if (answer === 'private receipt') privateReads++
      if (answer === 'status only') reports++
      if (answer !== expected) wrong++
    }
  }
  return { cases, privateReads, reports, wrong }
}

test('BO-01 before the first session: recheck access and admission after an owner lookup', () => {
  assert.deepEqual(checkMissing(), { cases: 1_512, privateReads: 1, reports: 3, wrong: 0 })
  for (const fault of ['trust receipt', 'skip reread', 'skip fence', 'accept any owner reply', 'keep access', 'accept session', 'status as result'] as const)
    assert.ok(checkMissing(fault).wrong > 0, fault)
})

test('BO-01 before the first session: an empty lookup leaves the send live, a final refusal excludes it on replay', () => {
  const later: Action = { do: 'arrive' }
  const pending = run(...launched, read).state
  const reader = { access: 'result', current: admitted } as const
  assert.equal(missingSession('result', undefined, reader), 'uncertain')
  assert.equal(step(pending, later)?.state.started, 1)
  const owner = run(...launched, { do: 'expire' }, { do: 'refuse' }).state
  const sealed = { owner, admission: admitted, fenced: true }
  for (let caller = 0; caller < 2; caller++) {
    assert.equal(missingSession('result', sealed, reader), 'private receipt')
    assert.equal(step(owner, launched[1])?.answer.is, 'already launched')
    assert.equal(step(owner, later), undefined)
  }
})

test('BO-01 before the first session: one refused copy cannot settle a delayed duplicate', () => {
  const duplicate = step(run(...launched).state, launched[1], 'send again on repeat')!.state
  const stale = step(duplicate, { do: 'refuse' })!.state
  assert.equal(step(stale, { do: 'arrive' })?.state.started, 1)
  assert.equal(step(stale, read)?.answer.is, 'uncertain')
  const reply = { owner: stale, admission: admitted, fenced: true }
  assert.equal(missingSession('result', reply, { access: 'result', current: admitted }), 'uncertain')
})

// #10306. Ask about payload P on either side of a crash, independently of worker evidence.
type Inspection = Omit<Admission, 'scope'> & { scope: string | null }
type InspectionFault = 'consume on read' | 'reuse old reservation' | 'require live launch grant' | 'ignore scope'

function inspect(state: State, scope: string | null, query: Inspection, fault?: InspectionFault) {
  if (state.intent !== query.intent || query.key !== admitted.key || query.attempt !== admitted.attempt ||
      (scope !== query.scope && fault !== 'ignore scope') || (!state.granted && fault === 'require live launch grant'))
    return { state, is: 'unknown' }
  if (state.payload === null || fault === 'reuse old reservation') {
    if (fault === 'consume on read') state = step(state, launched[1])!.state
    return { state, is: 'reserved' }
  }
  return { state, is: state.payload === query.payload ? 'admitted' : 'unknown' }
}

function checkInspection(fault?: InspectionFault) {
  const histories: [Action[], string][] = [
    [[], 'unknown'], [[launched[0]], 'reserved'], [launched, 'admitted'],
    [[...launched, { do: 'lose' }], 'admitted'], [[...launched, { do: 'arrive' }], 'admitted'],
    [[launched[0], { do: 'launch', payload: 'Q' }], 'unknown'],
  ]
  let reads = 0, reserved = 0, bound = 0, wrong = 0
  for (const scope of [null, admitted.scope]) for (const [path, expected] of histories) {
    const exact = { ...admitted, scope }
    const other = ['key', 'attempt', 'intent', 'scope'].map(key => ({ ...exact, [key]: 'other' }))
    for (const query of [exact, ...other]) for (const revoked of [false, true]) {
      let state = revoked ? run(...path, { do: 'revoke' }).state : run(...path).state
      const before = JSON.stringify(state)
      for (let caller = 0; caller < 2; caller++) {
        const next = inspect(state, scope, query, fault)
        state = next.state
        reads++
        if (next.is === 'reserved') reserved++
        if (next.is === 'admitted') bound++
        if (JSON.stringify(state) !== before || next.is !== (query === exact ? expected : 'unknown')) wrong++
      }
    }
  }
  return { reads, reserved, bound, wrong }
}

test('BO-01 inspection: two readers distinguish crash windows without consuming the first admission', () => {
  assert.deepEqual(checkInspection(), { reads: 240, reserved: 8, bound: 24, wrong: 0 })
  for (const fault of ['consume on read', 'reuse old reservation', 'require live launch grant', 'ignore scope'] as const)
    assert.ok(checkInspection(fault).wrong > 0, fault)
})
