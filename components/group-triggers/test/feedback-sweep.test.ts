// A reviewer posts a second finding on the same head and its webhook is lost. A sweep of the comments recovers it.
// checkpointSweep, record, reviewPass, mayDispatchRepair, reconcileTicket, deliver and readReceipt are real, over SQLite files.
// The comments, the ticket facts, the booking, the writer and the host that connects them are simulated. A stop is an exception.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { reconcileTicket } from '../../group-tickets/src/reconcile.ts'
import { deliver, readReceipt, type DeliveryState, type Direction } from '../../message-delivery/receipts.ts'
import type { Observation } from '../../repository-mirror/observe.ts'
import { checkpointSweep, record } from '../../repository-mirror/sweep.ts'
import { mayDispatchRepair, reviewPass, type ReviewHost, type ReviewLedger, type ReviewSignal, type ReviewSnapshot } from '../review.ts'

const scope = { repoId: '7', scope: 'game', visibility: 'private' }
const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const pull = { id: '8', head: 'H1', base: 'B' }, writer = { ...project, actor: 'writer', claimGeneration: '5' }
const at = (minute: number) => `2026-06-24T12:0${minute}:00Z`
const comment = (n: number, source: Observation['source']): Observation =>
  ({ ...scope, kind: 'comment', objectId: 'F' + n, version: at(n), normalizedHash: 'text ' + n, source })
const pullRequest = (minute: number): Observation =>
  ({ ...scope, kind: 'pullRequest', objectId: pull.id, version: at(minute), normalizedHash: pull.head, head: pull.head, source: 'sweep' })

type State = {
  view: ReviewSnapshot, ledger: ReviewLedger, signals: Map<string, ReviewSignal>, booked: { key: string, attempt: string }[]
  messages: Map<string, NonNullable<DeliveryState['saved']>>, facts: DeliveryState['observations'][number][]
  target: 'idle' | 'active', inbox: string[]
}

function initial(): State {
  const view: ReviewSnapshot = {
    enabled: true, complete: true, review: null, reviewer: null, writer: { ...writer, actions: ['repair'], expiresAtMs: 90 },
    ticket: {
      ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: pull.head,
      wait: { id: 'park', attempt: 'W1', claimGeneration: writer.claimGeneration }, holds: {}, receipts: new Map(), notifications: new Map(),
      evidence: {
        complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting', owner: 'self', granted: true, ready: true,
        automatic: false, competingOffer: false, labels: [], children: [], proof: null,
        steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }], prs: [{ ...pull, state: 'review', contribution: 'work' }],
      },
    },
  }
  return { view, ledger: { observations: new Map(), receipts: new Map() }, signals: new Map(), booked: [],
    messages: new Map(), facts: [], target: 'idle', inbox: [] }
}

// Every call opens the file again, so nothing but the committed journal carries over.
function change<T>(root: string, decide: (state: State) => T): T {
  using db = new DatabaseSync(join(root, 'host.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, value BLOB NOT NULL); BEGIN IMMEDIATE')
  const row = db.prepare('SELECT value FROM journal').get(), state: State = row ? deserialize(row.value as Uint8Array) : initial()
  const reply = decide(state)
  db.prepare('REPLACE INTO journal VALUES (1, ?)').run(serialize(state))
  db.exec('COMMIT')
  return reply
}
const look = (root: string) => change(root, state => state)

// Tickets saves each new finding once for the parked writer. A replay names the same notice.
function raise(state: State, finding: string): ReviewSignal {
  const known = state.signals.get(finding)
  if (known) return known
  const { ticket, writer: grant } = state.view, [pr] = ticket.evidence.prs
  ticket.evidence = { ...ticket.evidence, prs: [{ ...pr, finding:
    { ...pull, contribution: 'work', step: 'make', revision: finding, actionable: true, handled: false } }] }
  const wake = { kind: 'wake' as const, pull, attempt: 'W1', wait: 'park', finding }
  const { notification } = reconcileTicket({ ...writer, ...wake }, { transact: (_, apply) => apply(ticket, grant, '2') })
  assert.ok(notification)
  const signal: ReviewSignal = { ...project, ...wake, kind: 'repair', step: 'make', notification, origin: '', signalId: '' }
  state.signals.set(finding, signal)
  return signal
}

// What the writer's side has proven about one message.
function receiptOf({ messages, facts }: State, finding: string) {
  const saved = messages.get(finding)
  if (!saved) return
  const read = readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: facts })
  return typeof read === 'string' ? read : read.receipt
}

// Read the saved messages and the current facts, decide and save in one transaction. The host, not Triggers, waits for the first read.
function dispatch(state: State, signal: ReviewSignal, receipt: { key: string, attempt: string }, finding: string) {
  const key: Direction = { source: 'repo-7', channel: 'review', messageId: finding, digest: receipt.key + finding, recipient: 'writer',
    account: 'local', session: 's1', targetAttempt: 'W1', route: 'fixture', addressed: true, fromAgent: true }
  const unread = [...state.messages.keys()].some(other => other !== finding && receiptOf(state, other) !== 'consumed')
  const allowed = mayDispatchRepair(signal, receipt, state.view, state.ledger) && !unread
  deliver({ ...key, operation: 'dispatch', settingsRevision: 3 }, { transact(_, __, decide) {
    const saved = state.messages.get(finding)
    const step = decide({ lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: 10, readByMs: 30, readUntilMs: 40,
      sendUntilMs: allowed ? 40 : undefined, hold: false, target: state.target, observations: state.facts,
      event: { attention: 'immediate', revision: 3 }, settings: { channel: 'review', listener: 'writer', revision: 2, mode: 'sync', locked: true },
      adapter: { verified: true, ping: true, queue: true, wake: true, steer: false } })
    if (step.save) state.messages.set(finding, step.save)
    if (step.dispatch) state.inbox.push(finding + ' ' + step.dispatch)
    return step.result
  } })
}

// What happens to the host at one point while it handles an event.
type During = { pass?: () => void, message?: () => void }
const stop = () => { throw new Error('stopped') }

/** One observed comment, from either source. Returns whether its message is saved, so an event is acknowledged only then. */
async function handle(root: string, finding: string, origin: string, signalId: string, before: During = {}) {
  before.pass?.()
  const signal = { ...change(root, state => raise(state, finding)), origin, signalId }
  const host: ReviewHost = {
    transact: (_, apply) => change(root, state => apply(state.ledger, state.view)),
    async admit({ key }, recheck) {
      return change(root, state => {
        if (!recheck(state.view)) return 'refused'
        const receipt = { key, attempt: 'repair-' + (state.booked.length + 1) }
        state.booked.push(receipt)
        return receipt
      })
    },
    // Every booking succeeds here, so none is ever in doubt.
    async lookup() { return assert.fail('no booking is in doubt') },
  }
  const result = await reviewPass(signal, host)
  before.message?.()
  return change(root, state => {
    if ('receipt' in result && result.receipt) dispatch(state, signal, result.receipt, finding)
    return state.messages.has(finding)
  })
}

/** One sweep over a complete page. A pull request names no finding, so the host can only acknowledge it. */
async function sweep(root: string, items: Observation[], before?: During) {
  using mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  return await checkpointSweep(scope, mirror, {
    async read() { return { items, next: null, until: at(9) } },
    async reread() { return assert.fail('nothing is disputed') },
    async deliver(eventId, { kind, objectId }) { return kind !== 'comment' || handle(root, objectId, 'sweep', eventId, before) },
  }, 1)
}

async function webhook(root: string, n: number) {
  using mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  record(mirror, comment(n, 'hook'))
  return handle(root, 'F' + n, 'hook', 'hook-' + n)
}

// The writer reads the first finding. Its own turn is the only proof.
function read(state: State) {
  state.facts.push({ key: state.messages.get('F1')!.key, kind: 'consumed', turn: 'turn-1', atMs: 10 })
}

// The first finding came by webhook and woke the writer, who works now. A first sweep acknowledges it,
// so a later stop or hold meets only the second finding.
async function start(t: TestContext, consumed = true) {
  const root = mkdtempSync(join(tmpdir(), 'feedback-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  assert.equal(await webhook(root, 1), true)
  change(root, state => {
    assert.deepEqual(state.inbox, ['F1 wake'])
    state.target = 'active'
    if (consumed) read(state)
  })
  assert.deepEqual(await sweep(root, [comment(1, 'sweep')]), done)
  return root
}

const both = [comment(1, 'sweep'), comment(2, 'sweep')]
const done = { state: 'complete', cursor: at(9), undelivered: 0 }
const seen = (root: string) => [...look(root).ledger.observations.values()].map(({ signal: s }) => s.kind === 'repair' && s.finding + ' ' + s.origin)

test('a lost second comment on the same head reaches the writer once, after a stop and a replay of both sources', async t => {
  for (const [point, saved] of [['pass', ['F1 hook', 'F1 sweep']], ['message', ['F1 hook', 'F1 sweep', 'F2 sweep']]] as const) {
    const root = await start(t)
    await assert.rejects(sweep(root, both, { [point]: stop }), /stopped/)
    assert.deepEqual([look(root).inbox, seen(root)], [['F1 wake'], saved], point)
    for (let i = 0; i < 2; i++) {
      assert.equal(await webhook(root, 1), true)
      assert.deepEqual(await sweep(root, both), done)
    }
    // The lost webhook can still arrive late.
    assert.equal(await webhook(root, 2), true)
    const { inbox, booked, ledger } = look(root)
    assert.deepEqual(inbox, ['F1 wake', 'F2 nextTurn'])
    assert.equal(booked.length, 1)
    assert.deepEqual([...ledger.receipts.values()].map(row => row.receipt), booked)
    assert.deepEqual(seen(root).sort(), ['F1 hook', 'F1 sweep', 'F2 hook', 'F2 sweep'])
  }
})

test('a pause, an unread first finding, partial evidence or another head holds the second finding until it ends', async t => {
  const holds: Record<string, (state: State) => void> = {
    pause: ({ view }) => { view.ticket.holds.pause = { actor: 'owner', version: '1', reason: 'wait' } },
    // Triggers leaves this check to the host, so this case tests the host above with a real receipt.
    'unread first finding': () => {},
    'partial snapshot': ({ view }) => { view.complete = false },
    'partial ticket': ({ view }) => { view.ticket.evidence = { ...view.ticket.evidence, complete: false } },
    'another published head': ({ view }) => { view.ticket.publishedHead = 'H2' },
    'another observed head': ({ view: { ticket } }) => {
      ticket.evidence = { ...ticket.evidence, prs: [{ ...ticket.evidence.prs[0], head: 'H2' }] }
    },
  }
  for (const [name, hold] of Object.entries(holds)) {
    const unread = name === 'unread first finding', root = await start(t, !unread)
    let view: ReviewSnapshot
    // The fact changes after the pass, so the check before the message has to find it. Later passes meet it earlier.
    assert.deepEqual(await sweep(root, both, { message: () => change(root, state => {
      view = structuredClone(state.view)
      hold(state)
    }) }), { ...done, undelivered: 1 }, name)
    assert.deepEqual(seen(root), ['F1 hook', 'F1 sweep', 'F2 sweep'], name)
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await sweep(root, both), { ...done, undelivered: 1 }, name)
      assert.equal(await webhook(root, 2), false, name)
    }
    assert.deepEqual([look(root).inbox, look(root).booked.length], [['F1 wake'], 1], name)
    change(root, state => {
      state.view = view
      if (unread) read(state)
    })
    assert.deepEqual(await sweep(root, both), done, name)
    assert.deepEqual([look(root).inbox, look(root).booked.length], [['F1 wake', 'F2 nextTurn'], 1], name)
  }
})

test('control: a sweep of the head alone ends complete and never sees the second finding', async t => {
  const root = await start(t)
  // A comment can move the time of its pull request. That is an event, but it still names no finding.
  for (const minute of [1, 1, 2]) {
    assert.deepEqual(await sweep(root, [pullRequest(minute)]), done)
    assert.deepEqual([look(root).inbox, seen(root).includes('F2 sweep')], [['F1 wake'], false])
  }
  assert.deepEqual(await sweep(root, both), done)
  assert.deepEqual(look(root).inbox, ['F1 wake', 'F2 nextTurn'])
})
