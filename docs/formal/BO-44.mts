import assert from 'node:assert/strict'
import test from 'node:test'

// Aiur SDK. A model of its decisions, not a check of shipped code.
// Sources: components/BO-44.md, reviews V1-44-A to V1-44-D and the V1-44-C row
// of methods.json.
// Domains: 384 single calls with every fault before and after sending; every
// reachable state of one keyed write by two clients, two projects and two
// choices, where a request can be lost, arrive late, or lose its reply; 72
// decoded quota readings.
export const contract = {
  owner: 'BO-44',
  scope: 'What one typed call may send, what its caller may conclude from each answer or silence, and how a keyed write is settled.',
  assumptions: [
    'The owner keeps one receipt per key and compares the content on every repeat.',
    'The transport knows for certain when nothing was sent. Anything else counts as possibly sent.',
    'The key, its project and its content are saved before the first request, where every client of this caller can read them.',
    'Looking up a receipt needs current permission for the project where the key was sent, also after the caller moved to another one. Without it the lookup fails and the key stays uncertain.',
  ],
  invariants: [
    'Wrong input, an undeclared version, a missing platform or an early cancellation sends nothing.',
    'One call sends at most one request. No other transport, project or owner is tried instead.',
    'After a possible send, a keyed write ends with a receipt, a refusal, or its key. It is never called undone.',
    'A key stays with its first project and content. Changed content under that key is refused.',
    'One key has at most one effect, and every client that reports a receipt reports the one the owner has.',
    'An unknown value in a valid reply stays unknown, with its time.',
  ],
  progress: 'Once a lost request has arrived or the same request is sent again, one successful read or reply settles the key.',
  exclusions: [
    'Whether the owner should accept the write (BO-15, BO-09), and what a declaration contains (BO-04).',
    'A key whose request never arrived and is not sent again. It stays uncertain.',
    'Real packages, processes, package managers and HTTP. Those need the packed client.',
  ],
  tickets: {
    'V1-44-A': 'call and decode: declared version only, one scoped request, and unknown values kept.',
    'V1-44-B': 'call: a missing platform or incompatible tool gets no input and causes no install or switch.',
    'V1-44-C': 'call and step: a lost reply keeps key, project and content, and is settled where it was sent.',
    'V1-44-D': 'step: two clients share one receipt, and changed content under one key has no second effect.',
  },
} as const

export type Call = {
  valid: boolean, declared: boolean, platform: boolean, keyed: boolean
  cancel: 'never' | 'before sending' | 'after sending'
  sent: boolean // false only if the transport is certain
  reply: 'result' | 'refusal' | 'lost' | 'malformed'
}
export type Answer = { sent: 0 | 1, outcome: 'result' | 'refusal' | 'invalid input' | 'unsupported version' | 'platform missing' | 'cancelled before sending' | 'not sent' | 'invalid reply' | 'uncertain' | 'unavailable', key: boolean }
export function call({ valid, declared, platform, keyed, cancel, sent, reply }: Call): Answer {
  const nothing = (outcome: Answer['outcome']): Answer => ({ sent: 0, outcome, key: false })
  if (!valid) return nothing('invalid input')
  if (!declared) return nothing('unsupported version')
  if (!platform) return nothing('platform missing')
  if (cancel === 'before sending') return nothing('cancelled before sending')
  if (!sent) return nothing('not sent')
  // From here on the owner may have acted. A keyed caller always keeps the key.
  if (cancel === 'after sending' || reply === 'lost') return { sent: 1, outcome: keyed ? 'uncertain' : 'unavailable', key: keyed }
  if (reply === 'malformed') return { sent: 1, outcome: 'invalid reply', key: keyed }
  return { sent: 1, outcome: reply, key: false }
}

export type Window = { remaining: number | null, atMs: number }
export function decode(value: { remaining?: unknown, atMs?: unknown }): Window | 'invalid reply' {
  const { remaining, atMs } = value
  if (!Number.isSafeInteger(atMs) || !(remaining === null || typeof remaining === 'number' && remaining >= 0 && remaining <= 100)) return 'invalid reply'
  return { remaining, atMs: atMs as number }
}

type Project = 'A' | 'B'
type Choice = 'x' | 'y'
type Client = 0 | 1
export type World = {
  active: Project
  // Saved before the first request. Both clients read it.
  bound: { project: Project, choice: Choice } | null
  // Requests that left and have not arrived yet, and what each owner recorded.
  late: readonly { project: Project, choice: Choice }[]
  receipts: { readonly A: readonly Choice[], readonly B: readonly Choice[] }
  told: readonly [Told, Told]
}
export type Told = 'nothing' | 'uncertain' | Choice
export type Event = { type: 'switch' } | { type: 'arrive' } | { type: 'read', by: Client, answer: boolean }
  | { type: 'submit', by: Client, choice: Choice, net: 'ok' | 'reply lost' | 'late' | 'not sent' }

// The two decisions of a client: where a submission goes, and what it learned.
export const rules = {
  send: (world: World, choice: Choice): { project: Project, choice: Choice } | 'conflict' =>
    !world.bound ? { project: world.active, choice } : world.bound.choice === choice ? world.bound : 'conflict',
  learn: (receipt: Choice | null): Told => receipt ?? 'uncertain',
}
export type Rules = typeof rules

const tell = (world: World, by: Client, told: Told): World => ({ ...world, told: by === 0 ? [told, world.told[1]] : [world.told[0], told] })
// The owner records a key once. The same content again returns that receipt.
function receive(world: World, { project, choice }: { project: Project, choice: Choice }): World {
  const kept = world.receipts[project]
  return kept.length ? world : { ...world, receipts: { ...world.receipts, [project]: [choice] } }
}

export function step(world: World, event: Event, { send, learn }: Rules = rules): World {
  if (event.type === 'switch') return { ...world, active: world.active === 'A' ? 'B' : 'A' }
  if (event.type === 'arrive') return world.late.length ? receive({ ...world, late: world.late.slice(1) }, world.late[0]) : world
  if (event.type === 'read') {
    if (!world.bound || !event.answer) return world
    return tell(world, event.by, learn(world.receipts[world.bound.project][0] ?? null))
  }
  const request = send(world, event.choice)
  // Nothing was sent, so nothing has to be remembered.
  if (request === 'conflict' || event.net === 'not sent') return world
  const bound = { ...world, bound: request }
  if (event.net === 'late') return tell({ ...bound, late: bound.late.length < 2 ? [...bound.late, request] : bound.late }, event.by, learn(null))
  const after = receive(bound, request)
  return tell(after, event.by, learn(event.net === 'ok' && after.receipts[request.project][0] === request.choice ? request.choice : null))
}

const start: World = { active: 'A', bound: null, late: [], receipts: { A: [], B: [] }, told: ['nothing', 'nothing'] }
const clients = [0, 1] as const
const events: Event[] = [{ type: 'switch' }, { type: 'arrive' }, ...clients.flatMap((by): Event[] => [
  { type: 'read', by, answer: true }, { type: 'read', by, answer: false },
  ...(['x', 'y'] as const).flatMap(choice => (['ok', 'reply lost', 'late', 'not sent'] as const).map(net => ({ type: 'submit' as const, by, choice, net })))])]
const submit = (by: Client, choice: Choice, net: 'ok' | 'reply lost' | 'late' | 'not sent' = 'ok'): Event => ({ type: 'submit', by, choice, net })
const run = (list: Event[]) => list.reduce((world, event) => step(world, event), start)
const fine: Call = { valid: true, declared: true, platform: true, keyed: true, cancel: 'never', sent: true, reply: 'result' }

test('allowed: one call sends one request, and an unknown quota stays unknown', () => {
  assert.deepEqual(call(fine), { sent: 1, outcome: 'result', key: false })
  assert.deepEqual(decode({ remaining: null, atMs: 5 }), { remaining: null, atMs: 5 })
  assert.deepEqual(run([submit(0, 'x')]).told, ['x', 'nothing'])
})

test('refused: an old tool gets no input, and changed content under one key has no effect', () => {
  assert.deepEqual(call({ ...fine, declared: false }), { sent: 0, outcome: 'unsupported version', key: false })
  assert.equal(decode({ remaining: 101, atMs: 5 }), 'invalid reply')
  assert.equal(decode({ remaining: 3 }), 'invalid reply')
  const once = run([submit(0, 'x')])
  assert.equal(step(once, submit(1, 'y')), once)
  // The reply was lost, then the person moved to project B. Nothing goes to B.
  const moved = run([submit(0, 'x', 'reply lost'), { type: 'switch' }, submit(0, 'x')])
  assert.deepEqual(moved.receipts, { A: ['x'], B: [] })
})

test('recovery: a second client reads the receipt of the first without writing again', () => {
  const lost = run([submit(0, 'x', 'reply lost')])
  assert.deepEqual(lost.told, ['uncertain', 'nothing'])
  assert.deepEqual(step(lost, { type: 'read', by: 1, answer: true }), { ...lost, told: ['uncertain', 'x'] })
  // Moving to B changes nothing. If the permission for A is gone, the read has no answer.
  const away = run([submit(0, 'x', 'reply lost'), { type: 'switch' }])
  assert.deepEqual(step(away, { type: 'read', by: 0, answer: false }), away)
  assert.equal(step(away, { type: 'read', by: 0, answer: true }).told[0], 'x')
  // Nothing found is not the same as nothing done. The request is still on its way.
  const late = run([submit(0, 'x', 'late'), { type: 'read', by: 0, answer: true }])
  assert.equal(late.told[0], 'uncertain')
  assert.equal([{ type: 'arrive' } as const, { type: 'read', by: 0, answer: true } as const].reduce((world: World, event: Event) => step(world, event), late).told[0], 'x')
})

function checkCalls(rule: typeof call) {
  let calls = 0
  const flags = [false, true]
  for (const valid of flags) for (const declared of flags) for (const platform of flags) for (const keyed of flags) for (const sent of flags)
    for (const cancel of ['never', 'before sending', 'after sending'] as const) for (const reply of ['result', 'refusal', 'lost', 'malformed'] as const) {
      const answer = rule({ valid, declared, platform, keyed, cancel, sent, reply })
      const left = valid && declared && platform && sent && cancel !== 'before sending', clear = left && cancel === 'never' && (reply === 'result' || reply === 'refusal')
      assert.equal(answer.sent, Number(left), 'sent when it must not be, or not sent')
      // Only a clear reply settles a request that may have arrived.
      assert.equal(answer.outcome === 'result' || answer.outcome === 'refusal', clear, 'settled without a reply')
      if (clear) assert.equal(answer.outcome, reply)
      assert.equal(answer.key, left && !clear && keyed, 'key lost')
      if (left && !clear) assert.ok(['uncertain', 'unavailable', 'invalid reply'].includes(answer.outcome), 'called undone')
      calls++
    }
  return calls
}

function explore(change: Rules) {
  const queue = [start], known = new Set([JSON.stringify(start)])
  let moves = 0
  for (const world of queue) {
    const { bound, receipts, late, told } = world, done = [...receipts.A, ...receipts.B]
    assert.ok(done.length <= 1 && new Set(late.map(item => item.project + item.choice)).size <= 1, 'more than one effect is possible')
    for (const item of late) assert.ok(!done.length || receipts[item.project][0] === item.choice, 'a late request can still act elsewhere')
    for (const say of told) {
      if (say === 'x' || say === 'y') assert.deepEqual(done, [say], 'reported a receipt the owner does not have')
      // Someone who sent is never back at the start.
      if (say === 'nothing' && told.every(other => other === 'nothing')) assert.ok(!done.length && !late.length, 'forgot a request')
    }
    for (const event of events) {
      moves++
      const after = step(world, event, change), text = JSON.stringify(after)
      if (event.type === 'submit' ? event.net === 'not sent' : event.type === 'read' && !event.answer) assert.equal(after, world, 'learned from silence')
      // A repeat goes where the first one went, with the same content, or nowhere.
      if (event.type === 'submit' && bound) {
        const request = change.send(world, event.choice)
        assert.ok(request === 'conflict' || request.project === bound.project && request.choice === bound.choice && event.choice === bound.choice, 'a repeat was sent elsewhere or changed')
      }
      if (!known.has(text)) { known.add(text); queue.push(after) }
    }
    if (bound) {
      // Let everything arrive, or send the same again. Then one read settles it.
      const again = step(world, submit(0, bound.choice), change), arrived = [step, step].reduce(state => step(state, { type: 'arrive' }, change), world)
      assert.equal(step(again, { type: 'read', by: 0, answer: true }, change).told[0], bound.choice, 'stuck')
      if (late.length || done.length) assert.equal(step(arrived, { type: 'read', by: 1, answer: true }, change).told[1], bound.choice, 'stuck')
    }
  }
  return { states: queue.length, moves }
}

// Counted by the search. A changed rule changes it, so look at the reason first.
const STATES = 242

test('exhaustive: all 384 calls, and 72 decoded readings', () => {
  assert.equal(checkCalls(call), 2 ** 5 * 3 * 4)
  let readings = 0
  for (const remaining of [undefined, null, -1, 0, 1, 50, 100, 101, NaN, Infinity, '5', true]) for (const atMs of [undefined, null, 0, 7, 1.5, '7']) {
    const result = decode({ remaining, atMs }), good = [null, 0, 1, 50, 100].some(value => value === remaining) && (atMs === 0 || atMs === 7)
    assert.deepEqual(result, good ? { remaining, atMs } : 'invalid reply')
    readings++
  }
  assert.equal(readings, 72)
})

test('exhaustive: every reachable state of one keyed write, for histories of any length', () => {
  const { states, moves } = explore(rules)
  assert.deepEqual([states, moves], [STATES, STATES * events.length])
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  assert.equal(explore({ ...rules }).states, STATES)
  assert.equal(checkCalls(input => ({ ...call(input) })), 384)
  const weaker: [Partial<Rules>, RegExp][] = [
    // Sending the repeat to the project that is open now.
    [{ send: (world, choice) => { const request = rules.send(world, choice); return request === 'conflict' ? request : { ...request, project: world.active } } }, /a repeat was sent elsewhere or changed/],
    // Letting changed content reuse the key.
    [{ send: (world, choice) => ({ project: world.bound?.project ?? world.active, choice }) }, /a repeat was sent elsewhere or changed/],
    // Taking an empty read or a lost reply as "nothing happened".
    [{ learn: receipt => receipt ?? 'nothing' }, /forgot a request/],
    // Reporting what was asked for instead of what the owner recorded.
    [{ learn: () => 'x' }, /receipt the owner does not have/],
    // Never looking at the receipt.
    [{ learn: () => 'uncertain' }, /stuck/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => explore({ ...rules, ...change }), { name: 'AssertionError', message: reason })
  const calls: [(input: Call) => Answer, RegExp][] = [
    // Checking the version after sending, and calling a lost reply unsent.
    [input => input.valid && !input.declared ? call({ ...input, declared: true }) : call(input), /sent when it must not be/],
    [input => { const answer = call(input); return answer.outcome === 'uncertain' ? { ...answer, outcome: 'not sent' } : answer }, /called undone/],
    // Dropping the key when the reply cannot be read, and trusting that reply.
    [input => { const answer = call(input); return answer.outcome === 'invalid reply' ? { ...answer, key: false } : answer }, /key lost/],
    [input => call({ ...input, reply: input.reply === 'malformed' ? 'result' : input.reply }), /settled without a reply/],
  ]
  for (const [change, reason] of calls) assert.throws(() => checkCalls(change), { name: 'AssertionError', message: reason })
})
