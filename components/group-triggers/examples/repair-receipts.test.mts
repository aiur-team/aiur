// The writer reads the message about F1 after its deadline, and the endpoint shows this read only once. F2 waits behind F1 in the same repair.
// Real: the inbox and its SQLite file, reconcileFindings with Tickets and Triggers, deliver and readReceipt.
// Simulated: the ticket facts, the booking, the writer and whether it is active, its endpoint with everything that it reports, and the clock. A stop is an exception, then the file is opened again.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { deliver, readReceipt, type DeliveryState, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import type { ReviewSnapshot } from '../review.ts'
import { openInbox, reconcileFindings, unresolved } from './feedback-inbox.mts'
import { keep, saveReceipts, savedDelivery, settleFindings, type ReceiptHost, type Receipts } from './repair-receipts.mts'

const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const writer = { ...project, actor: 'writer', claimGeneration: '5', actions: ['repair'] as const, expiresAtMs: 90 }
const SENT = 10, DUE = 30, CLOSED = 60
type State = Receipts & { ticket: ReviewSnapshot['ticket'], booked: { key: string, attempt: string }[], sent: string[], actions: string[] }

function initial(): State {
  return {
    findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, messages: new Map(), booked: [], sent: [], actions: [],
    ticket: {
      ...project, revision: '1', atMs: SENT, attempt: 'W1', publishedHead: 'H1',
      wait: { id: 'park-1', attempt: 'W1', claimGeneration: '5' }, holds: {}, receipts: new Map(), notifications: new Map(),
      evidence: {
        complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting', owner: 'self', granted: true, ready: true,
        automatic: false, competingOffer: false, labels: [], children: [], proof: null,
        steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
        prs: [{ id: '8', head: 'H1', base: 'B', state: 'review', contribution: 'work' }],
      },
    },
  }
}

type Answer = readonly Observation[] | null
/** One process. `world` is outside it: the clock, and what the endpoint answers about F1 and about a later finding. Every message is due at 30, so one that is sent later is missed from the start. */
type World = { ms: number, answer: (key: Direction) => Answer, second?: (key: Direction) => Answer, broken?: string, save?: typeof keep, settings?: number, hold?: boolean, ping?: boolean, refuse: number,
  /** What the endpoint reports now about the writer, and what differs in its destination now. */ target: () => DeliveryState['target'], elsewhere?: Partial<Direction> }
function open(root: string, world: World) {
  const inbox = openInbox(join(root, 'host.sqlite'), initial())
  const host: ReceiptHost<State> = {
    facts({ ticket }, id) {
      const [pr] = ticket.evidence.prs, finding = { revision: id, head: 'H1', base: 'B', contribution: 'work', step: 'make', actionable: true, handled: false }
      return { enabled: true, complete: true, review: null, reviewer: null, writer, ticket: { ...ticket, evidence: { ...ticket.evidence, prs: [{ ...pr, finding }] } } }
    },
    admit: async ({ key }, recheck) => inbox.change(state => {
      if (world.refuse-- > 0 || !recheck(state)) return 'refused'
      const receipt = { key, attempt: 'repair-' + (state.booked.length + 1) }
      state.booked.push(receipt)
      return receipt
    }),
    lookup: async key => inbox.read().booked.find(row => row.key === key) ?? null,
    now({ messages }, id) {
      if (world.broken === id) throw Error('no facts')
      const origin = messages.get(id)?.key ?? address(id, world.elsewhere)
      return { origin, current: origin, nowMs: world.ms, readByMs: DUE, readUntilMs: CLOSED, sendUntilMs: CLOSED, hold: !!world.hold, target: world.target(), event: world.ping ? null : { attention: 'immediate', revision: 2 },
        settings: { channel: 'review', listener: 'writer', revision: 2, mode: world.ping ? 'async' : 'sync', locked: true }, adapter: { verified: true, ping: true, queue: true, wake: true, steer: false } }
    },
    enqueue(state, id, _receipt, allowed) {
      const now = host.now(state, id), key = now.origin
      const result = deliver({ ...key, operation: 'dispatch', settingsRevision: world.settings ?? 2 }, { transact(_, __, decide) {
        const saved = state.messages.get(id)
        const step = decide({ ...now, lookup: saved ? 'existing' : 'first', saved, observations: [], sendUntilMs: allowed ? now.sendUntilMs : undefined })
        ;(world.save ?? keep)(state, id, step.save)
        if (step.dispatch) {
          state.sent.push(id)
          state.actions.push(id + ' ' + step.dispatch)
        }
        return step.result
      } })
      return typeof result === 'string' ? result : result.receipt
    },
    observe: async key => (key.messageId === 'F1' ? world.answer : world.second ?? (() => []))(key),
  }
  return {
    inbox, host,
    settle: () => settleFindings(inbox, host),
    f1: () => inbox.read().messages.get('F1')!,
    sent: () => inbox.read().sent,
  }
}
const address = (id: string, elsewhere: Partial<Direction> = {}): Direction => ({ source: 'repo-7', channel: 'review', messageId: id, digest: 'text ' + id, recipient: 'writer',
  account: 'local', session: 's1', targetAttempt: 'W1', route: 'fixture', addressed: true, fromAgent: true, ...elsewhere })
const read = (key: Direction, atMs: number, turn = 'turn 1'): Observation => ({ key, kind: 'consumed', turn, atMs })
const look = (look: string, receipt: string, missed: boolean) => ({ id: 'F1', look, receipt: { receipt, missed } })

const receive = ({ inbox }: ReturnType<typeof open>, id: string) => assert.equal(inbox.receive(id, { repoId: '7', scope: 'game', visibility: 'private', kind: 'comment', objectId: id, version: '2026-06-24T12:01:00Z', normalizedHash: id, head: 'H1', source: 'sweep' }), true)

/** F1 is sent at 10 and due at 30. F2 is saved and waits for the read of F1. The writer was idle, and it stays idle until a test says more. */
async function start(t: TestContext, more: Partial<World> = {}, f1 = 'unknown', f2 = 'held') {
  const root = mkdtempSync(join(tmpdir(), 'receipts-')), world: World = { ms: SENT, answer: () => [], refuse: 0, target: () => 'idle', ...more }, first = open(root, world)
  const opened = [first.inbox]
  t.after(() => { for (const inbox of opened) inbox.close(); rmSync(root, { recursive: true, force: true }) })
  for (const id of ['F1', 'F2']) receive(first, id)
  assert.deepEqual((await first.settle()).tried, [{ id: 'F1', status: f1 }, { id: 'F2', status: f2 }])
  return { world, first, /** A new process over the same file. */ restart() { const next = open(root, world); opened.push(next.inbox); return next } }
}

/** The same start, and then the endpoint reports a running turn in the writer's session. That is a fact of its own. Neither the message nor its read proves it. */
async function working(...args: Parameters<typeof start>) {
  const run = await start(...args)
  run.world.target = () => 'active'
  return run
}

test('a late read stays consumed and missed after a restart, an empty answer and two replays, and F2 goes out once', async t => {
  const { world, first, restart } = await working(t)
  world.ms = 33
  world.answer = key => [read(key, 32)]
  const pass = await first.settle(), saved = first.f1()
  assert.deepEqual([pass.looks, pass.tried, pass.open], [[look('saved', 'consumed', true)], [{ id: 'F2', status: 'unknown' }], ['F2']])
  const next = restart()
  for (const answer of [() => [], world.answer, world.answer, () => []]) {
    world.ms++
    world.answer = answer
    const again = await next.settle()
    assert.deepEqual([again.looks[0], again.open], [look('nothing new', 'consumed', true), ['F2']])
    assert.deepEqual([next.f1(), next.sent()], [saved, ['F1', 'F2']])
  }
})

test('each read lets only the next finding go, once, also with two passes at the same time', async t => {
  const { world, first, restart } = await working(t), other = restart(), both = () => Promise.all([first.settle(), other.settle()])
  receive(first, 'F3')
  world.ms = 33
  world.answer = key => [read(key, 32)]
  // The endpoint offers the read of F1 for F2 too. It proves nothing there.
  world.second = () => [read(address('F1'), 33)]
  for (let i = 0; i < 2; i++) {
    await both()
    assert.deepEqual([first.sent(), (await first.settle()).open], [['F1', 'F2'], ['F2', 'F3']])
  }
  world.second = key => [read(key, 34, 'turn ' + key.messageId)]
  world.ms = 34
  await both()
  assert.deepEqual(first.sent(), ['F1', 'F2', 'F3'])
  await both()
  assert.deepEqual([first.sent(), (await first.settle()).open], [['F1', 'F2', 'F3'], []])
})

test('control: a view that is not saved opens F1 again after an empty answer and holds F2', async t => {
  const { world, first, restart } = await working(t)
  const shown = ({ inbox, host }: typeof first) => {
    const delivery = (state: State, id: string) => {
      const saved = state.messages.get(id), now = host.now(state, id)
      const found = saved && readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: now.nowMs, readUntilMs: now.readUntilMs, observations: id === 'F1' ? world.answer(saved.key)! : [] })
      return typeof found === 'object' ? found.receipt : found
    }
    return { open: () => unresolved(inbox.read(), { ...host, delivery }), pass: () => reconcileFindings(inbox, { ...host, delivery }) }
  }
  world.ms = 33
  world.answer = key => [read(key, 32)]
  assert.deepEqual(shown(first).open(), ['F2'])
  world.answer = () => []
  const next = restart()
  assert.deepEqual(shown(next).open(), ['F1', 'F2'])
  for (let i = 0; i < 2; i++) assert.deepEqual((await shown(next).pass()).at(-1), { id: 'F2', status: 'held' })
  assert.deepEqual(next.sent(), ['F1'])
})

test('a read in time that is reported late is not missed, because looks without an answer were not saved', async t => {
  const { world, first } = await working(t), before = first.f1()
  world.ms = 33
  assert.deepEqual((await first.settle()).looks, [look('nothing new', 'unknown', true)])
  world.answer = () => null
  assert.deepEqual((await first.settle()).looks, [look('unanswered', 'unknown', true)])
  assert.deepEqual([first.f1(), first.sent()], [before, ['F1']])
  world.ms = 35
  world.answer = key => [read(key, 20)]
  const { looks, open } = await first.settle()
  assert.deepEqual([looks, open, first.sent()], [[look('saved', 'consumed', false)], ['F2'], ['F1', 'F2']])
})

test('control: a host that saves every repeated send records a miss for a read in time', async t => {
  const { world, first } = await working(t)
  world.save = ({ messages }, id, save) => !!save && !!messages.set(id, save)
  world.ms = 33
  await first.settle()
  world.answer = key => [read(key, 20)]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'consumed', true)])
})

test('a miss that is already recorded stays, also after the proof of a read in time', async t => {
  const { world, first } = await working(t)
  world.ms = 33
  // Another host saves its empty look. Message Delivery keeps this miss on purpose.
  first.inbox.change(state => deliver({ ...address('F1'), settingsRevision: 2, operation: 'reconcile' }, { transact(_, __, decide) {
    const step = decide({ ...first.host.now(state, 'F1'), lookup: 'existing', saved: state.messages.get('F1'), observations: [] })
    state.messages.set('F1', step.save!)
    return step.result
  } }))
  world.answer = key => [read(key, 20)]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'consumed', true)])
})

test('a delivery without a read is saved and keeps F1 open and F2 held', async t => {
  const { world, first, restart } = await working(t)
  world.ms = 20
  world.answer = key => [{ key, kind: 'delivered', atMs: 15 }]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'delivered', false)])
  world.answer = () => []
  const next = restart(), { looks, tried, open } = await next.settle()
  assert.deepEqual([looks, tried, open], [[look('nothing new', 'delivered', false)], [{ id: 'F1', status: 'delivered' }, { id: 'F2', status: 'held' }], ['F1', 'F2']])
  assert.deepEqual(next.sent(), ['F1'])
  // First seen after the deadline, each of these facts also records the miss.
  for (const fact of [{ kind: 'delivered', atMs: 15 }, { kind: 'queued' }] as const) {
    const late = await working(t)
    late.world.ms = 33
    late.world.answer = key => [{ key, ...fact }]
    await late.first.settle()
    late.world.answer = key => [read(key, 20)]
    assert.deepEqual((await late.first.settle()).looks, [look('saved', 'consumed', true)], fact.kind)
  }
})

const wrong: [string, (key: Direction) => Observation][] = [
  ['no turn', key => read(key, 32, ' ')], ['a time before the message', key => read(key, 9)], ['a time to come', key => read(key, 34)],
  ['another attempt', key => read({ ...key, targetAttempt: 'W2' }, 32)], ['another session', key => read({ ...key, session: 's2' }, 32)],
  ['another recipient', key => read({ ...key, recipient: 'reviewer' }, 32)], ['another finding', key => read({ ...key, messageId: 'F2' }, 32)],
  ['another text', key => read({ ...key, digest: 'other' }, 32)], ['a preview', key => ({ key, kind: 'pulled', turn: 'turn 1', atMs: 32, received: key.digest.slice(0, 3) })],
]
test('evidence that does not prove this read changes nothing, before and after a real one', async t => {
  for (const [name, fact] of wrong) {
    const { world, first } = await working(t), before = first.f1()
    world.ms = 33
    world.answer = key => [fact(key)]
    const { looks, open } = await first.settle()
    assert.deepEqual([looks, open, first.f1(), first.sent()], [[look('nothing new', 'unknown', true)], ['F1', 'F2'], before, ['F1']], name)
    world.answer = key => [read(key, 32), fact(key)]
    assert.deepEqual((await first.settle()).looks, [look('saved', 'consumed', true)], name)
    const saved = first.f1()
    world.answer = key => [fact(key)]
    await first.settle()
    assert.deepEqual(first.f1(), saved, name)
  }
})

test('a lookup that fails proves no read, clears none, and does not stop the next message', async t => {
  for (const answer of [() => null, () => { throw Error('offline') }]) {
    const { world, first } = await working(t)
    world.ms = 33
    world.answer = answer
    const before = await first.settle()
    assert.deepEqual([before.looks, before.open], [[look('unanswered', 'unknown', true)], ['F1', 'F2']])
    world.answer = key => [read(key, 32)]
    await first.settle()
    const saved = first.f1()
    world.answer = answer
    const { looks, open } = await first.settle()
    assert.deepEqual(looks, [look('unanswered', 'consumed', true), { id: 'F2', look: 'nothing new', receipt: { receipt: 'unknown', missed: true } }])
    assert.deepEqual([open, first.f1()], [['F2'], saved])
  }
})

test('a fault with one message is shown, and the evidence of the next one is still saved', async t => {
  const { world, first } = await working(t)
  world.ms = 20
  world.answer = key => [read(key, 15)]
  await first.settle()
  assert.deepEqual(first.sent(), ['F1', 'F2'])
  world.ms = 25
  world.second = key => [read(key, 22)]
  world.broken = 'F1'
  const { looks, open } = await first.settle()
  assert.deepEqual([looks.map(({ id, look }) => [id, look]), open], [[['F1', 'failed'], ['F2', 'saved']], ['F1']])
  delete world.broken
  assert.deepEqual((await first.settle()).open, [])
})

test('a finding whose state cannot be read holds the next one', async t => {
  const { world, first } = await working(t)
  world.broken = 'F1'
  const { looks, tried, open } = await first.settle()
  assert.deepEqual([looks, tried, open, first.sent()], [[{ id: 'F1', look: 'failed', receipt: 'unavailable' }],
    [{ id: 'F1', status: 'Error: no facts' }, { id: 'F2', status: 'held' }], ['F1', 'F2'], ['F1']])
})

test('an unreadable fact beside a good one saves nothing and does not look like an empty answer', async t => {
  const { world, first } = await working(t), before = first.f1()
  world.ms = 20
  world.answer = key => [read(key, 15), null as never]
  assert.deepEqual([(await first.settle()).looks, first.f1()], [[look('failed', 'unknown', false)], before])
})

test('a host that fails at once, wrong settings or a damaged record is not taken for an empty answer', async t => {
  const { world, first: { inbox, host } } = await working(t)
  world.ms = 20
  world.answer = key => [read(key, 15)]
  assert.deepEqual(await saveReceipts(inbox, { ...host, observe() { throw Error('offline') } }), [look('unanswered', 'unknown', false)])
  const now: typeof host.now = (state, id) => { const facts = host.now(state, id); return { ...facts, settings: { ...facts.settings, revision: NaN } } }
  assert.deepEqual(await saveReceipts(inbox, { ...host, now }), [look('failed', 'unknown', false)])
  // The time of the send is lost, so no read can be compared with it.
  inbox.change(({ messages }) => { delete messages.get('F1')!.issued })
  assert.deepEqual(await saveReceipts(inbox, host), [{ id: 'F1', look: 'failed', receipt: 'unavailable' }])
})

test('a second turn for the same message is a conflict that stays and stops every later finding', async t => {
  const { world, first, restart } = await working(t)
  world.ms = 33
  world.answer = key => [read(key, 32)]
  // Only the save, so F2 is still waiting.
  await saveReceipts(first.inbox, first.host)
  world.answer = key => [read(key, 33, 'turn 2')]
  for (const run of [first, restart()]) {
    const { looks, tried, open } = await run.settle()
    assert.deepEqual([looks[0].receipt, tried, open], ['conflict', [{ id: 'F1', status: 'conflict' }, { id: 'F2', status: 'held' }], ['F1', 'F2']])
    assert.deepEqual(run.sent(), ['F1'])
    world.answer = () => []
  }
})

test('a task that the same turn accepts later is saved with the read', async t => {
  const { world, first } = await working(t)
  world.ms = 33
  world.answer = key => [read(key, 32)]
  await first.settle()
  world.answer = key => [{ key, kind: 'accepted', turn: 'turn 1', task: 'fix F1' }]
  assert.deepEqual((await first.settle()).looks[0], look('saved', 'consumed', true))
  const { status, consumedAtMs } = first.f1()
  assert.deepEqual([status.acceptedTask, status.turn, consumedAtMs], ['fix F1', 'turn 1', 32])
  // Two tasks at once prove none, and that stays too.
  const other = await working(t)
  other.world.ms = 33
  other.world.answer = key => [read(key, 32)]
  await other.first.settle()
  other.world.answer = key => ['a', 'b'].map(task => ({ key, kind: 'accepted', turn: 'turn 1', task }))
  await other.first.settle()
  assert.equal('taskConflict' in other.first.f1().status, true)
})

test('a look sends nothing for a message that was never issued, and a trace of an older send stops it', async t => {
  // Old settings refuse both messages. So nothing of F1 is out, and F2 does not wait for it.
  const { world, first } = await working(t, { settings: 1 }, 'stale', 'stale')
  delete world.settings
  assert.deepEqual(await saveReceipts(first.inbox, first.host), ['F1', 'F2'].map(id => ({ ...look('nothing new', 'unavailable', false), id, receipt: 'unavailable' })))
  assert.deepEqual([first.sent(), savedDelivery(first.inbox.read(), 'F1', first.host)], [[], undefined])
  world.answer = key => [read({ ...key, targetAttempt: 'W0' }, SENT)]
  const { looks, tried } = await first.settle()
  assert.deepEqual([looks[0].receipt, tried, first.sent()], ['conflict', [{ id: 'F1', status: 'conflict' }, { id: 'F2', status: 'locked' }], []])
  // Without such a trace the message goes out with the new settings, and only once.
  const clean = await working(t, { settings: 1 }, 'stale', 'stale')
  delete clean.world.settings
  for (let i = 0; i < 2; i++) await clean.first.settle()
  assert.deepEqual(clean.first.sent(), ['F1'])
})

test('a finding whose booking was refused has no message, so a later one does not wait for it', async t => {
  const { first } = await working(t, { refuse: 1 }, 'held', 'unknown')
  assert.deepEqual([first.sent(), savedDelivery(first.inbox.read(), 'F1', first.host)], [['F2'], undefined])
})

test('a stop around the save keeps nothing or the exact record, and a retry changes nothing more', async t => {
  for (const point of ['before', 'after'] as const) {
    const { world, first, restart } = await working(t), empty = first.f1()
    world.ms = 33
    world.answer = key => [read(key, 32)]
    const stop = (): never => { throw Error('stopped') }
    const broken: typeof first.inbox = { ...first.inbox, change: edit => point === 'before' ? first.inbox.change(state => { edit(state); return stop() }) : (first.inbox.change(edit), stop()) }
    assert.deepEqual(await saveReceipts(broken, first.host), [{ id: 'F1', look: 'failed', receipt: 'unavailable' }])
    const next = restart(), saved = next.f1()
    if (point === 'before') assert.deepEqual(saved, empty)
    else assert.deepEqual([saved.status.receipt, saved.status.turn, saved.consumedAtMs, saved.status.missed, saved.issued], ['consumed', 'turn 1', 32, true, empty.issued])
    world.ms = 40
    const { looks } = await next.settle()
    assert.deepEqual([looks, next.sent()], [[look(point === 'before' ? 'saved' : 'nothing new', 'consumed', true)], ['F1', 'F2']], point)
    if (point === 'after') assert.deepEqual(next.f1(), saved)
  }
})

test('without a present right to read, nothing is shown as read and F2 waits', async t => {
  const { world, first } = await working(t)
  world.ms = CLOSED
  world.answer = key => [read(key, 32)]
  const { looks, open } = await first.settle()
  assert.deepEqual([looks[0].receipt, open, first.sent()], ['locked', ['F1', 'F2'], ['F1']])
  assert.equal(savedDelivery(first.inbox.read(), 'F1', first.host), 'locked')
})

const accepted = (key: Direction, task: string, turn = 'turn 1'): Observation => ({ key, kind: 'accepted', turn, task })
const delivered = (key: Direction, atMs: number): Observation => ({ key, kind: 'delivered', atMs })
const orders = <T,>(items: T[]): T[][] => items.length ? items.flatMap((item, i) => orders(items.toSpliced(i, 1)).map(rest => [item, ...rest])) : [[]]
/** Every way to cut the list into parts that arrive one after another. The first one is the whole list. */
const cuts = <T,>(items: T[]) => Array.from({ length: 2 ** (items.length - 1) }, (_, bits) =>
  items.reduce<T[][]>((parts, item, i) => i && !(bits >> (i - 1) & 1) ? [...parts.slice(0, -1), [...parts.at(-1)!, item]] : [...parts, [item]], []))
/** What is saved about F1, and what is still held for it. */
function facts(run: ReturnType<typeof open>) {
  const { status: { receipt, acceptedTask, missed, ...more }, deliveredAtMs } = run.f1()
  return { receipt, task: 'taskConflict' in more ? 'conflict' : acceptedTask, missed, deliveredAtMs, early: run.inbox.read().early?.get('F1')?.length ?? 0, sent: run.sent().join() }
}

test('the same facts in every order and cut at every point leave the record of one look, also with a restart and two replays after each part', async t => {
  const key = address('F1'), none = { task: undefined, missed: false, deliveredAtMs: undefined, early: 0 }
  const cases: [string, Observation[], object][] = [
    ['one task', [accepted(key, 'A'), read(key, 18)], { ...none, receipt: 'consumed', task: 'A', sent: 'F1,F2' }],
    ['two tasks of one turn', [accepted(key, 'A'), accepted(key, 'B'), read(key, 18)], { ...none, receipt: 'consumed', task: 'conflict', sent: 'F1,F2' }],
    ['a task of another turn', [accepted(key, 'A', 'turn 2'), accepted(key, 'B'), read(key, 18)], { ...none, receipt: 'consumed', task: 'B', sent: 'F1,F2' }],
    ['the same task of two turns', [accepted(key, 'A', 'turn 2'), accepted(key, 'A'), read(key, 18)], { ...none, receipt: 'consumed', task: 'A', sent: 'F1,F2' }],
    ['another attempt and another message', [accepted({ ...key, targetAttempt: 'W2' }, 'A'), accepted(address('F2'), 'B'), read(key, 18)], { ...none, receipt: 'consumed', sent: 'F1,F2' }],
    ['two turns', [accepted(key, 'A'), read(key, 18), read(key, 19, 'turn 2')], { ...none, receipt: 'conflict' }],
    ['two deliveries', [delivered(key, 17), delivered(key, 16)], { ...none, receipt: 'delivered', deliveredAtMs: 16, sent: 'F1' }],
    ['everything', [{ key, kind: 'queued' }, delivered(key, 17), delivered(key, 16), accepted(key, 'A'), read(key, 18)], { ...none, receipt: 'consumed', task: 'A', deliveredAtMs: 16, sent: 'F1,F2' }],
  ]
  for (const [name, all, expected] of cases) await t.test(name, async t => {
    let whole: ReturnType<ReturnType<typeof open>['f1']> | undefined
    // The list of five has 1,920 ways. Its own order and the reverse are enough here.
    for (const order of all.length < 5 ? orders(all) : [all, all.toReversed()]) for (const parts of cuts(order)) {
      const { world, restart } = await working(t), label = parts.map(part => part.map(fact => fact.kind).join('+')).join(' | ')
      world.ms = 20
      let run = restart()
      for (const part of parts) for (const [i, answer] of [part, part, [], part].entries()) {
        world.answer = () => answer
        const before = facts(run)
        await run.settle()
        if (!i) run = restart()
        // A turn that only accepted has read nothing, and nothing is sent for it.
        if (before.receipt !== 'consumed' && part.every(fact => fact.kind === 'accepted')) assert.deepEqual({ ...facts(run), early: 0 }, { ...before, early: 0 }, label)
      }
      // If the first of two reads arrives alone, F2 rightly goes out before the conflict is known.
      const both = parts.some(part => part.filter(fact => fact.kind === 'consumed').length > 1)
      assert.deepEqual(facts(run), { sent: both ? 'F1' : 'F1,F2', ...expected }, label)
      assert.deepEqual(run.f1(), whole ??= run.f1(), label)
    }
  })
})

test('an early acceptance is saved once, proves nothing by itself and survives the deadline without a miss', async t => {
  const { world, first, restart } = await working(t), before = first.f1()
  const waiting = { tried: [{ id: 'F1', status: 'unknown' }, { id: 'F2', status: 'held' }], open: ['F1', 'F2'] }
  world.ms = 20
  // Only a complete acceptance with its four known fields is kept. The read to come does not count, also with a task.
  world.answer = key => [Object.assign(accepted(key, 'fix F1'), { note: 'private' }), accepted(key, ' '), accepted(key, 'no turn', ' '), accepted(key, 7 as never), Object.assign(read(key, 99), { task: 'wrong' })]
  assert.deepEqual(await first.settle(), { looks: [look('saved', 'unknown', false)], ...waiting })
  const next = restart(), state = next.inbox.read()
  assert.deepEqual(state.early, new Map([['F1', [accepted(address('F1'), 'fix F1')]]]))
  // The same answer, an empty one, none at all and the passing deadline change nothing that is saved.
  for (const [ms, answer, word] of [[21, world.answer, 'nothing new'], [22, () => [], 'nothing new'], [23, () => null, 'unanswered'], [33, world.answer, 'nothing new']] as const) {
    Object.assign(world, { ms, answer })
    assert.deepEqual(await next.settle(), { looks: [look(word, 'unknown', ms > DUE)], ...waiting })
    assert.deepEqual(next.inbox.read(), state)
  }
  // One that is first seen after the deadline records no miss either. The read was in time.
  world.answer = key => [accepted(key, 'later', 'turn 2')]
  assert.deepEqual([(await next.settle()).looks, next.f1()], [[look('saved', 'unknown', true)], before])
  world.answer = key => [read(key, 20)]
  assert.deepEqual((await next.settle()).looks[0], look('saved', 'consumed', false))
  assert.deepEqual(facts(next), { receipt: 'consumed', task: 'fix F1', missed: false, deliveredAtMs: undefined, early: 0, sent: 'F1,F2' })
})

test('control: without the held acceptance the task is lost, and the last of two tasks looks like the only one', async t => {
  for (const [later, task] of [[[], undefined], [['B'], 'B']] as const) {
    const { world, first } = await working(t)
    world.ms = 20
    world.answer = key => [accepted(key, 'A')]
    await first.settle()
    first.inbox.change(state => { delete state.early })
    world.answer = key => [...later.map(name => accepted(key, name)), read(key, 18)]
    await first.settle()
    assert.deepEqual(facts(first), { receipt: 'consumed', task, missed: false, deliveredAtMs: undefined, early: 0, sent: 'F1,F2' })
  }
})

test('a late read keeps the early task and its miss', async t => {
  const { world, first, restart } = await working(t)
  world.ms = 20
  world.answer = key => [accepted(key, 'fix F1')]
  await first.settle()
  world.ms = 33
  world.answer = key => [read(key, 32)]
  const next = restart()
  assert.deepEqual((await next.settle()).looks[0], look('saved', 'consumed', true))
  assert.equal(facts(next).task, 'fix F1')
})

test('each message keeps its own early acceptance', async t => {
  const { world, first, restart } = await working(t)
  world.ms = 20
  world.answer = key => [read(key, 15)]
  await first.settle()
  world.second = key => [accepted(key, 'fix F2', 'turn 2'), accepted(address('F1'), 'wrong', 'turn 2')]
  const saved = first.f1()
  await first.settle()
  world.second = key => [read(key, 20, 'turn 2')]
  const next = restart()
  assert.deepEqual((await next.settle()).open, [])
  assert.deepEqual([next.f1(), next.inbox.read().messages.get('F2')!.status.acceptedTask, next.sent()], [saved, 'fix F2', ['F1', 'F2']])
})

test('two messages on hold each keep the early task until the writer reads them at their origin', async t => {
  const { world, first, restart } = await working(t, { hold: true }, 'held', 'held')
  world.ms = 20
  world.answer = world.second = key => [accepted(key, 'fix ' + key.messageId)]
  assert.deepEqual((await first.settle()).looks, ['F1', 'F2'].map(id => ({ ...look('saved', 'held', false), id })))
  world.answer = world.second = key => [{ key, kind: 'pulled', turn: 'turn 1', atMs: 15, received: key.digest }]
  const next = restart()
  assert.deepEqual((await next.settle()).open, [])
  const { messages, early } = next.inbox.read()
  assert.deepEqual([...messages.values()].map(({ status }) => [status.receipt, status.acceptedTask, status.missed]), [['consumed', 'fix F1', false], ['consumed', 'fix F2', false]])
  assert.deepEqual([early!.size, next.sent()], [0, []])
})

test('an earlier delivery that is first seen after the deadline changes only its time, and the clock alone changes nothing', async t => {
  const { world, first } = await working(t)
  world.ms = 20
  world.answer = key => [delivered(key, 17)]
  await first.settle()
  const saved = first.f1()
  world.ms = 33
  assert.deepEqual([(await first.settle()).looks, first.f1()], [[look('nothing new', 'delivered', true)], saved])
  world.answer = key => [delivered(key, 18)]
  assert.deepEqual([(await first.settle()).looks, first.f1()], [[look('nothing new', 'delivered', true)], saved])
  world.answer = key => [delivered(key, 16)]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'delivered', true)])
  assert.deepEqual(first.f1(), { ...saved, deliveredAtMs: 16 })
  // So a read in time that is proven last is not missed, as if all had come at once.
  world.answer = key => [read(key, 20)]
  assert.deepEqual((await first.settle()).looks[0], look('saved', 'consumed', false))
  assert.equal(first.f1().deliveredAtMs, 16)
})

test('a stop around a save keeps the early acceptance and the read together, or neither', async t => {
  for (const point of ['before', 'after'] as const) for (const reads of [false, true]) {
    const { world, first, restart } = await working(t)
    world.ms = 20
    world.answer = key => [accepted(key, 'fix F1')]
    if (reads) await saveReceipts(first.inbox, first.host)
    const old = first.inbox.read()
    if (reads) world.answer = key => [read(key, 18)]
    const stop = (): never => { throw Error('stopped') }
    const broken: typeof first.inbox = { ...first.inbox, change: edit => point === 'before' ? first.inbox.change(state => { edit(state); return stop() }) : (first.inbox.change(edit), stop()) }
    assert.equal((await saveReceipts(broken, first.host))[0].look, 'failed')
    const next = restart(), shown = facts(next)
    if (point === 'before') assert.deepEqual(next.inbox.read(), old)
    else assert.deepEqual([shown.receipt, shown.task, shown.early], reads ? ['consumed', 'fix F1', 0] : ['unknown', undefined, 1])
    await next.settle()
    world.answer = key => [read(key, 18)]
    await next.settle()
    assert.deepEqual(facts(next), { receipt: 'consumed', task: 'fix F1', missed: false, deliveredAtMs: undefined, early: 0, sent: 'F1,F2' })
  }
})

type Run = ReturnType<typeof open>
/** One booking for each repair, then every dispatch of Message Delivery in order. Message IDs alone would hide a second wake. */
const effects = ({ inbox }: Run) => { const { booked, actions } = inbox.read(); return [booked.length, ...actions] }
const settleWith = ({ inbox, host }: Run, change: Partial<ReceiptHost<State>>) => settleFindings(inbox, { ...host, ...change })
/** The writer parks again, so the next finding belongs to another repair. */
const park = ({ inbox }: Run) => inbox.change(({ ticket }) => { ticket.wait = { ...ticket.wait!, id: 'park-2' } })
/** F1 was the one wake. The process ends, and now the endpoint proves its read, at 18 unless a test says more. */
async function reopened(t: TestContext, atMs = 18, ms = 20) {
  const { world, restart } = await start(t), run = restart()
  world.ms = ms
  world.answer = key => [read(key, atMs)]
  return { world, run, restart }
}

test('a writer that stays idle gets one wake for a repair, whatever is replayed, and the rest once it is active', async t => {
  for (const [atMs, ms] of [[18, 20], [32, 33]]) {
    const { world, run, restart } = await reopened(t, atMs, ms), replay = world.answer
    for (const answer of [replay, replay, () => [], () => null, replay]) {
      world.answer = answer
      const { tried, open } = await run.settle()
      assert.deepEqual([tried, open, effects(run)], [[{ id: 'F2', status: 'withheld' }], ['F2'], [1, 'F1 wake']])
    }
    world.target = () => 'active'
    const next = restart()
    for (let i = 0; i < 2; i++) {
      await next.settle()
      assert.deepEqual(effects(next), [1, 'F1 wake', 'F2 nextTurn'])
    }
    // A next turn is no licence for another wake either.
    receive(next, 'F3')
    world.second = key => [read(key, ms, 'turn 2')]
    world.target = () => 'idle'
    await next.settle()
    assert.deepEqual(effects(next), [1, 'F1 wake', 'F2 nextTurn'])
    world.target = () => 'active'
    await next.settle()
    assert.deepEqual(effects(next), [1, 'F1 wake', 'F2 nextTurn', 'F3 nextTurn'])
  }
})

test('only an active reading of the destination that was woken lets F2 go', async t => {
  const cases: [string, DeliveryState['target'], Partial<Direction>][] = [['unknown', 'pull', {}], ['stopped', 'stopped', {}],
    ...[{ session: 's2' }, { account: 'other' }, { route: 'other' }, { targetAttempt: 'W2' }, { source: 'other' }].map((elsewhere): typeof cases[number] => ['active at ' + JSON.stringify(elsewhere), 'active', elsewhere])]
  for (const [name, target, elsewhere] of cases) {
    const { world, run } = await reopened(t)
    Object.assign(world, { target: () => target, elsewhere })
    for (let i = 0; i < 2; i++) await run.settle()
    assert.deepEqual([effects(run), run.inbox.read().messages.has('F2')], [[1, 'F1 wake'], false], name)
    Object.assign(world, { target: () => 'active', elsewhere: {} })
    await run.settle()
    assert.deepEqual(effects(run), [1, 'F1 wake', 'F2 nextTurn'], name)
  }
})

test('a change after F2 was let through is seen where its message is saved', async t => {
  for (const [name, change] of [['idle again', { target: () => 'idle' }], ['another session', { elsewhere: { session: 's2' } }]] as const) for (const point of ['before', 'inside'] as const) {
    const { world, run } = await reopened(t), { host } = run
    world.target = () => 'active'
    // Before: the booking is found, and then the activity changes. Inside: it changes between the two readings of one transaction.
    const late: Partial<ReceiptHost<State>> = point === 'before' ? { facts: (state, id) => { if (state.ledger.observations.size > 1) Object.assign(world, change); return host.facts(state, id) } }
      : { enqueue: (...args) => { Object.assign(world, change); return host.enqueue(...args) } }
    const { tried } = await settleWith(run, late)
    assert.deepEqual([tried[0].status, effects(run), run.inbox.read().messages.has('F2')],
      // The notice is saved by now, so F2 stays with this wait.
      [point === 'before' ? 'locked' : 'Error: this repair already woke its writer', [1, 'F1 wake'], false], name + ' ' + point)
    Object.assign(world, { target: () => 'active', elsewhere: {} })
    for (let i = 0; i < 2; i++) await run.settle()
    assert.deepEqual(effects(run), [1, 'F1 wake', 'F2 nextTurn'], name + ' ' + point)
  }
})

test('a new wait is a new repair with its own wake, also for a finding that was held before', async t => {
  for (const heldBefore of [false, true]) {
    const { run } = await reopened(t)
    if (heldBefore) await run.settle()
    else await saveReceipts(run.inbox, run.host)
    park(run)
    for (let i = 0; i < 2; i++) await run.settle()
    assert.deepEqual(effects(run), [2, 'F1 wake', 'F2 wake'])
  }
  // Limit: the writer went idle only after the notice for F2 was saved. The notice keeps the old wait, so F2 stays open for a person.
  const { world, run } = await reopened(t)
  world.target = () => 'active'
  await settleWith(run, { enqueue: (...args) => { world.target = () => 'idle'; return run.host.enqueue(...args) } })
  park(run)
  assert.deepEqual([(await run.settle()).open, effects(run)], [['F2'], [1, 'F1 wake']])
})

test('a wake for other work holds nothing', async t => {
  for (const other of [{ repoId: '8' }, { scope: 'tools' }, { ref: '43' }, { generation: 'two' }]) {
    const { world, run } = await reopened(t)
    await run.settle()
    // The saved wake of F1 now belongs to the other work, so this repair has woken nobody.
    run.inbox.change(({ findings }) => { Object.assign(findings.get('F1')!.signal!, other) })
    world.answer = () => []
    await run.settle()
    assert.deepEqual(effects(run).slice(1), ['F1 wake', 'F2 wake'], JSON.stringify(other))
  }
})

test('a lost reply of the booking or of a save repeats neither the booking nor a dispatch', async t => {
  // The booking is refused at first, so nothing exists yet.
  const { world, first } = await start(t, { refuse: 2 }, 'held', 'held'), { inbox, host } = first
  /** The reply of each save is lost from this dispatch on, until the next pass. */
  const lost = async (dispatches: number) => {
    await settleFindings({ ...inbox, change(edit) {
      const answer = inbox.change(edit)
      if (inbox.read().actions.length === dispatches) throw Error('lost')
      return answer
    } }, host)
  }
  // F1 loses the reply about its booking. F2 finds that booking, so it has the one wake, and F1 is the later finding now.
  await settleWith(first, { admit: async (...args) => { await host.admit(...args); throw Error('lost') } })
  await lost(1)
  for (let i = 0; i < 2; i++) await first.settle()
  assert.deepEqual(effects(first), [1, 'F2 wake'])
  world.ms = 20
  world.second = key => [read(key, 18)]
  await first.settle()
  assert.deepEqual(effects(first), [1, 'F2 wake'])
  world.target = () => 'active'
  await lost(2)
  world.target = () => 'idle'
  for (let i = 0; i < 2; i++) await first.settle()
  assert.deepEqual(effects(first), [1, 'F2 wake', 'F1 nextTurn'])
})

test('a ping wakes the writer too, so the repair gets no second one', async t => {
  const { world, first } = await start(t, { ping: true }, 'held', 'held')
  world.ms = 20
  world.answer = key => [{ key, kind: 'pulled', turn: 'turn 1', atMs: 15, received: key.digest }]
  for (let i = 0; i < 2; i++) assert.deepEqual([(await first.settle()).open, effects(first)], [['F2'], [1, 'F1 ping']])
  park(first)
  await first.settle()
  assert.deepEqual(effects(first), [2, 'F1 ping', 'F2 ping'])
  // Limit: an active writer gets no ping. Message Delivery saves F2 as held, which is final, so F2 stays open for a person.
  const other = await start(t, { ping: true }, 'held', 'held')
  Object.assign(other.world, { ms: 20, answer: world.answer, target: () => 'active' })
  await other.first.settle()
  assert.equal(other.first.inbox.read().messages.get('F2')!.status.receipt, 'held')
  Object.assign(other.world, { target: () => 'idle' })
  park(other.first)
  assert.deepEqual([(await other.first.settle()).open, effects(other.first)], [['F2'], [1, 'F1 ping']])
})

test('a message for the next turn is no wake, so the first wake of the repair can still come, and only one', async t => {
  const { world, first } = await start(t, { target: () => 'active' })
  receive(first, 'F3')
  Object.assign(world, { ms: 20, target: () => 'idle', answer: (key: Direction) => [read(key, 18)], second: (key: Direction) => key.messageId === 'F2' ? [read(key, 20, 'turn 2')] : [] })
  for (let i = 0; i < 3; i++) await first.settle()
  assert.deepEqual(effects(first), [1, 'F1 nextTurn', 'F2 wake'])
  world.target = () => 'active'
  await first.settle()
  assert.deepEqual(effects(first), [1, 'F1 nextTurn', 'F2 wake', 'F3 nextTurn'])
})

test('control: a host that removes F1 after its read has lost the one wake, so F2 is a second one', async t => {
  const { run } = await reopened(t)
  await saveReceipts(run.inbox, run.host)
  run.inbox.change(({ findings, messages }) => { findings.delete('F1'); messages.delete('F1') })
  await run.settle()
  assert.deepEqual(effects(run), [1, 'F1 wake', 'F2 wake'])
})

/** The pass as it was before, with the same saved receipts and without the check. */
const plain = ({ inbox, host }: Run) => reconcileFindings(inbox, { ...host, delivery: (state, id) => savedDelivery(state, id, host) })

test('a file that already holds two wakes of one repair keeps both records and sends nothing more', async t => {
  const { run } = await reopened(t)
  await saveReceipts(run.inbox, run.host)
  await plain(run)
  const { messages } = run.inbox.read()
  for (let i = 0; i < 2; i++) assert.deepEqual((await run.settle()).tried, [{ id: 'F2', status: 'unknown' }])
  assert.deepEqual([effects(run), run.inbox.read().messages], [[1, 'F1 wake', 'F2 wake'], messages])
})

test('controls: without the check the idle writer is woken twice, and a hold for everything stops what may go', async t => {
  const blanket = (run: Run) => settleWith(run, { enqueue: (state, id, receipt, allowed) => run.host.enqueue(state, id, receipt, allowed && !state.sent.length) })
  const traces: [string, (world: World, run: Run) => void, object][] = [
    ['idle', () => {}, { settled: [1, 'F1 wake'], plain: [1, 'F1 wake', 'F2 wake'], blanket: [1, 'F1 wake'] }],
    ['another session', world => { world.target = () => 'active'; world.elsewhere = { session: 's2' } }, { settled: [1, 'F1 wake'], plain: [1, 'F1 wake', 'F2 nextTurn'], blanket: [1, 'F1 wake'] }],
    ['active', world => { world.target = () => 'active' }, { settled: [1, 'F1 wake', 'F2 nextTurn'], plain: [1, 'F1 wake', 'F2 nextTurn'], blanket: [1, 'F1 wake'] }],
    ['a new wait', (_, run) => park(run), { settled: [2, 'F1 wake', 'F2 wake'], plain: [2, 'F1 wake', 'F2 wake'], blanket: [2, 'F1 wake'] }],
  ]
  for (const [name, change, expected] of traces) {
    const seen: { [way: string]: unknown } = {}
    for (const [way, pass] of Object.entries({ settled: (run: Run) => run.settle(), plain, blanket })) {
      const { world, run } = await reopened(t)
      await saveReceipts(run.inbox, run.host)
      change(world, run)
      await pass(run)
      seen[way] = effects(run)
    }
    assert.deepEqual(seen, expected, name)
  }
})
