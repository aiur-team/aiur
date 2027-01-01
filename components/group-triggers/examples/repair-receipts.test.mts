// The writer reads the message about F1 after its deadline, and the endpoint shows this read only once. F2 waits behind F1 in the same repair.
// Real: the inbox and its SQLite file, reconcileFindings with Tickets and Triggers, deliver and readReceipt.
// Simulated: the ticket facts, the booking, the writer, its endpoint and the clock. A stop is an exception, then the file is opened again.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { deliver, readReceipt, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import type { ReviewSnapshot } from '../review.ts'
import { openInbox, reconcileFindings, unresolved } from './feedback-inbox.mts'
import { keep, saveReceipts, savedDelivery, settleFindings, type ReceiptHost, type Receipts } from './repair-receipts.mts'

const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const writer = { ...project, actor: 'writer', claimGeneration: '5', actions: ['repair'] as const, expiresAtMs: 90 }
const SENT = 10, DUE = 30, CLOSED = 60
type State = Receipts & { ticket: ReviewSnapshot['ticket'], booked: { key: string, attempt: string }[], sent: string[] }

function initial(): State {
  return {
    findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, messages: new Map(), booked: [], sent: [],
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
type World = { ms: number, answer: (key: Direction) => Answer, second?: (key: Direction) => Answer, broken?: string, save?: typeof keep, settings?: number, refuse: number }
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
      const origin = messages.get(id)?.key ?? address(id)
      return { origin, current: origin, nowMs: world.ms, readByMs: DUE, readUntilMs: CLOSED, sendUntilMs: CLOSED, hold: false, target: 'idle', event: { attention: 'immediate', revision: 2 },
        settings: { channel: 'review', listener: 'writer', revision: 2, mode: 'sync', locked: true }, adapter: { verified: true, ping: true, queue: true, wake: true, steer: false } }
    },
    enqueue(state, id, _receipt, allowed) {
      const key = address(id), now = host.now(state, id)
      const result = deliver({ ...key, operation: 'dispatch', settingsRevision: world.settings ?? 2 }, { transact(_, __, decide) {
        const saved = state.messages.get(id)
        const step = decide({ ...now, lookup: saved ? 'existing' : 'first', saved, observations: [], sendUntilMs: allowed ? now.sendUntilMs : undefined })
        ;(world.save ?? keep)(state, id, step.save)
        if (step.dispatch) state.sent.push(id)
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
const address = (id: string): Direction => ({ source: 'repo-7', channel: 'review', messageId: id, digest: 'text ' + id, recipient: 'writer',
  account: 'local', session: 's1', targetAttempt: 'W1', route: 'fixture', addressed: true, fromAgent: true })
const read = (key: Direction, atMs: number, turn = 'turn 1'): Observation => ({ key, kind: 'consumed', turn, atMs })
const look = (look: string, receipt: string, missed: boolean) => ({ id: 'F1', look, receipt: { receipt, missed } })

const receive = ({ inbox }: ReturnType<typeof open>, id: string) => assert.equal(inbox.receive(id, { repoId: '7', scope: 'game', visibility: 'private', kind: 'comment', objectId: id, version: '2026-06-24T12:01:00Z', normalizedHash: id, head: 'H1', source: 'sweep' }), true)

/** F1 is sent at 10 and due at 30. F2 is saved and waits for the read of F1. */
async function start(t: TestContext, more: Partial<World> = {}, f1 = 'unknown', f2 = 'held') {
  const root = mkdtempSync(join(tmpdir(), 'receipts-')), world: World = { ms: SENT, answer: () => [], refuse: 0, ...more }, first = open(root, world)
  const opened = [first.inbox]
  t.after(() => { for (const inbox of opened) inbox.close(); rmSync(root, { recursive: true, force: true }) })
  for (const id of ['F1', 'F2']) receive(first, id)
  assert.deepEqual((await first.settle()).tried, [{ id: 'F1', status: f1 }, { id: 'F2', status: f2 }])
  return { world, first, /** A new process over the same file. */ restart() { const next = open(root, world); opened.push(next.inbox); return next } }
}

test('a late read stays consumed and missed after a restart, an empty answer and two replays, and F2 goes out once', async t => {
  const { world, first, restart } = await start(t)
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
  const { world, first, restart } = await start(t), other = restart(), both = () => Promise.all([first.settle(), other.settle()])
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
  const { world, first, restart } = await start(t)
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
  const { world, first } = await start(t), before = first.f1()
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
  const { world, first } = await start(t)
  world.save = ({ messages }, id, save) => !!save && !!messages.set(id, save)
  world.ms = 33
  await first.settle()
  world.answer = key => [read(key, 20)]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'consumed', true)])
})

test('a miss that is already recorded stays, also after the proof of a read in time', async t => {
  const { world, first } = await start(t)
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
  const { world, first, restart } = await start(t)
  world.ms = 20
  world.answer = key => [{ key, kind: 'delivered', atMs: 15 }]
  assert.deepEqual((await first.settle()).looks, [look('saved', 'delivered', false)])
  world.answer = () => []
  const next = restart(), { looks, tried, open } = await next.settle()
  assert.deepEqual([looks, tried, open], [[look('nothing new', 'delivered', false)], [{ id: 'F1', status: 'delivered' }, { id: 'F2', status: 'held' }], ['F1', 'F2']])
  assert.deepEqual(next.sent(), ['F1'])
  // First seen after the deadline, each of these facts also records the miss.
  for (const fact of [{ kind: 'delivered', atMs: 15 }, { kind: 'queued' }] as const) {
    const late = await start(t)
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
    const { world, first } = await start(t), before = first.f1()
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
    const { world, first } = await start(t)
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
  const { world, first } = await start(t)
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
  const { world, first } = await start(t)
  world.broken = 'F1'
  const { looks, tried, open } = await first.settle()
  assert.deepEqual([looks, tried, open, first.sent()], [[{ id: 'F1', look: 'failed', receipt: 'unavailable' }],
    [{ id: 'F1', status: 'Error: no facts' }, { id: 'F2', status: 'held' }], ['F1', 'F2'], ['F1']])
})

test('an unreadable fact beside a good one saves nothing and does not look like an empty answer', async t => {
  const { world, first } = await start(t), before = first.f1()
  world.ms = 20
  world.answer = key => [read(key, 15), null as never]
  assert.deepEqual([(await first.settle()).looks, first.f1()], [[look('failed', 'unknown', false)], before])
})

test('a host that fails at once, wrong settings or a damaged record is not taken for an empty answer', async t => {
  const { world, first: { inbox, host } } = await start(t)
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
  const { world, first, restart } = await start(t)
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
  const { world, first } = await start(t)
  world.ms = 33
  world.answer = key => [read(key, 32)]
  await first.settle()
  world.answer = key => [{ key, kind: 'accepted', turn: 'turn 1', task: 'fix F1' }]
  assert.deepEqual((await first.settle()).looks[0], look('saved', 'consumed', true))
  const { status, consumedAtMs } = first.f1()
  assert.deepEqual([status.acceptedTask, status.turn, consumedAtMs], ['fix F1', 'turn 1', 32])
  // Two tasks at once prove none, and that stays too.
  const other = await start(t)
  other.world.ms = 33
  other.world.answer = key => [read(key, 32)]
  await other.first.settle()
  other.world.answer = key => ['a', 'b'].map(task => ({ key, kind: 'accepted', turn: 'turn 1', task }))
  await other.first.settle()
  assert.equal('taskConflict' in other.first.f1().status, true)
})

test('a look sends nothing for a message that was never issued, and a trace of an older send stops it', async t => {
  // Old settings refuse both messages. So nothing of F1 is out, and F2 does not wait for it.
  const { world, first } = await start(t, { settings: 1 }, 'stale', 'stale')
  delete world.settings
  assert.deepEqual(await saveReceipts(first.inbox, first.host), ['F1', 'F2'].map(id => ({ ...look('nothing new', 'unavailable', false), id, receipt: 'unavailable' })))
  assert.deepEqual([first.sent(), savedDelivery(first.inbox.read(), 'F1', first.host)], [[], undefined])
  world.answer = key => [read({ ...key, targetAttempt: 'W0' }, SENT)]
  const { looks, tried } = await first.settle()
  assert.deepEqual([looks[0].receipt, tried, first.sent()], ['conflict', [{ id: 'F1', status: 'conflict' }, { id: 'F2', status: 'locked' }], []])
  // Without such a trace the message goes out with the new settings, and only once.
  const clean = await start(t, { settings: 1 }, 'stale', 'stale')
  delete clean.world.settings
  for (let i = 0; i < 2; i++) await clean.first.settle()
  assert.deepEqual(clean.first.sent(), ['F1'])
})

test('a finding whose booking was refused has no message, so a later one does not wait for it', async t => {
  const { first } = await start(t, { refuse: 1 }, 'held', 'unknown')
  assert.deepEqual([first.sent(), savedDelivery(first.inbox.read(), 'F1', first.host)], [['F2'], undefined])
})

test('a stop around the save keeps nothing or the exact record, and a retry changes nothing more', async t => {
  for (const point of ['before', 'after'] as const) {
    const { world, first, restart } = await start(t), empty = first.f1()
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
  const { world, first } = await start(t)
  world.ms = CLOSED
  world.answer = key => [read(key, 32)]
  const { looks, open } = await first.settle()
  assert.deepEqual([looks[0].receipt, open, first.sent()], ['locked', ['F1', 'F2'], ['F1']])
  assert.equal(savedDelivery(first.inbox.read(), 'F1', first.host), 'locked')
})
