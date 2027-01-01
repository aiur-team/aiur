// A reviewer posts F2 on head H1 and its webhook is lost. The writer publishes H2, and F3 arrives there in the same sweep.
// Real: checkpointSweep, record, reconcileTicket, reviewPass, mayDispatchRepair, deliver, readReceipt and the two SQLite files.
// Simulated: the comments, the ticket facts, the booking, the writer and the clock. A stop is an exception, then both files are opened again.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deliver, readReceipt, type DeliveryState, type Direction } from '../../message-delivery/receipts.ts'
import type { Observation } from '../../repository-mirror/observe.ts'
import { checkpointSweep, record } from '../../repository-mirror/sweep.ts'
import type { ReviewSnapshot } from '../review.ts'
import { openInbox, reconcileFindings, unresolved, type Host, type Inbox } from './feedback-inbox.mts'

const scope = { repoId: '7', scope: 'game', visibility: 'private' }
const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const writer = { ...project, actor: 'writer', claimGeneration: '5', actions: ['repair'] as const, expiresAtMs: 90 }
const at = (minute: number) => `2026-06-24T12:0${minute}:00Z`
const comment = (n: number, head: string, source: Observation['source'] = 'sweep'): Observation =>
  ({ ...scope, kind: 'comment', objectId: 'F' + n, version: at(n), normalizedHash: 'text ' + n, head, source })
const F1 = comment(1, 'H1'), F2 = comment(2, 'H1'), F3 = comment(3, 'H2'), F4 = comment(4, 'H2')
const done = { state: 'complete', cursor: at(9), undelivered: 0 }

type State = Inbox & {
  ticket: ReviewSnapshot['ticket'], complete: boolean, booked: { key: string, attempt: string }[]
  messages: Map<string, NonNullable<DeliveryState['saved']>>, reads: DeliveryState['observations'][number][], sent: string[], stale?: string, quiet?: string
}

function initial(): State {
  return {
    findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, complete: true,
    booked: [], messages: new Map(), reads: [], sent: [],
    ticket: {
      ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: 'H1',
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

/** One process. Everything in it is lost on a stop, and only the two files remain. */
function open(root: string, more: Partial<Host<State>> = {}) {
  const inbox = openInbox(join(root, 'host.sqlite'), initial()), mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  const host: Host<State> = {
    facts({ ticket, complete, findings }, id) {
      const [pr] = ticket.evidence.prs, { head } = findings.get(id)!.change
      const finding = { revision: id, head: head!, base: 'B', contribution: 'work', step: 'make', actionable: true, handled: false }
      return { enabled: true, complete, review: null, reviewer: null, writer,
        ticket: { ...ticket, evidence: { ...ticket.evidence, prs: [{ ...pr, finding }] } } }
    },
    admit: async ({ key }, recheck) => inbox.change(state => {
      if (!recheck(state)) return 'refused'
      const receipt = { key, attempt: 'repair-' + (state.booked.length + 1) }
      state.booked.push(receipt)
      return receipt
    }),
    lookup: async key => inbox.read().booked.find(row => row.key === key) ?? null,
    enqueue(state, id, receipt, allowed) {
      const { objectId, normalizedHash } = state.findings.get(id)!.change
      const key: Direction = { source: 'repo-7', channel: 'review', messageId: id, digest: receipt.key + normalizedHash, recipient: 'writer',
        account: 'local', session: 's1', targetAttempt: 'W1', route: 'fixture', addressed: true, fromAgent: true }
      const result = deliver({ ...key, operation: 'dispatch', settingsRevision: state.stale === objectId ? 2 : 3 }, { transact(_, __, decide) {
        const saved = state.messages.get(id)
        const step = decide({ lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: 10, readByMs: 30, readUntilMs: 40,
          sendUntilMs: allowed ? 40 : undefined, hold: state.quiet === objectId, target: 'idle', observations: state.reads,
          event: { attention: 'immediate', revision: 3 }, settings: { channel: 'review', listener: 'writer', revision: 2, mode: 'sync', locked: true },
          adapter: { verified: true, ping: true, queue: true, wake: true, steer: false } })
        if (step.save) state.messages.set(id, step.save)
        if (step.dispatch) state.sent.push(objectId)
        return step.result
      } })
      return typeof result === 'string' ? result : result.receipt
    },
    delivery({ messages, reads }, id) {
      const saved = messages.get(id)
      if (!saved) return
      const read = readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: reads })
      const known = typeof read === 'string' ? read : read.receipt
      // A hold and a saved preview were never issued, so nothing waits for their reader. Any other record without its issuance is damaged.
      const { issued, status } = saved, unsent = !issued && 'wake' in status && !status.wake && ['held', 'unknown'].includes(status.receipt)
      return unsent && known !== 'consumed' ? undefined : known
    },
    ...more,
  }
  const name = (id: string) => inbox.read().findings.get(id)!.change.objectId
  return {
    inbox, host,
    hook: (change: Observation) => record(mirror, { ...change, source: 'hook' }),
    /** One sweep over a complete page. `deliver` is all that it may acknowledge with. */
    sweep: (items: Observation[], deliver = async (id: string, change: Observation) => inbox.receive(id, change)) =>
      checkpointSweep(scope, mirror, {
        async read() { return { items, next: null, until: at(9) } },
        async reread() { return assert.fail('nothing is disputed') }, deliver,
      }, 1),
    reconcile: async () => (await reconcileFindings(inbox, host)).map(({ id, status }) => name(id) + ' ' + status),
    open: () => unresolved(inbox.read(), host).map(name),
    /** The writer's own turn is the only proof of a read. No other fact about the message proves one. */
    reads: (finding: string, ...facts: ('delivered' | 'failed' | 'superseded')[]) => inbox.change(({ messages, reads }) => {
      const [, { key }] = [...messages].find(([id]) => name(id) === finding)!
      for (const kind of facts) reads.push({ key, kind, atMs: 10 })
      if (!facts.length) reads.push({ key, kind: 'consumed', turn: 'turn ' + finding, atMs: 10 })
    }),
    close() { inbox.close(); mirror.close() },
  }
}

// The writer got F1 on H1, fixed it, published H2 and waits again. Nobody has seen F2 yet.
async function start(t: TestContext, read = true, wait?: string, quiet?: string) {
  const root = mkdtempSync(join(tmpdir(), 'inbox-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const run = open(root)
  run.inbox.change(state => { state.quiet = quiet })
  run.hook(F1)
  assert.deepEqual(await run.sweep([F1]), done)
  assert.deepEqual(await run.reconcile(), [quiet ? 'F1 held' : 'F1 unknown'])
  if (read) run.reads('F1')
  publish(run, wait)
  run.close()
  return root
}
const publish = ({ inbox }: ReturnType<typeof open>, wait = 'park-2') => inbox.change(({ ticket }) => {
  ticket.publishedHead = 'H2'
  ticket.wait = { ...ticket.wait!, id: wait }
  ticket.evidence = { ...ticket.evidence, prs: [{ ...ticket.evidence.prs[0], head: 'H2' }] }
})
const page = [F1, F2, F3]

test('control: a host that acknowledges only a sent message never gets to F3', async t => {
  const run = open(await start(t))
  for (let i = 0; i < 3; i++) {
    const result = await run.sweep(page, async (id, change) => {
      run.inbox.receive(id, change)
      await run.reconcile()
      return run.host.delivery(run.inbox.read(), id) !== undefined
    })
    assert.deepEqual(result, { ...done, undelivered: 2 })
    assert.deepEqual([run.inbox.read().sent, run.open()], [['F1'], ['F2']])
  }
  // The same files with the inbox: F3 goes out, and F2 is still open.
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  run.close()
})

test('F3 is booked and sent once after a stop around the save or the acknowledgement and two replays of both sources, and F2 stays open', async t => {
  const stop = () => { throw Error('stopped') }
  for (const [point, saved, undelivered] of [['before the save', ['F1'], 2], ['after the save', ['F1', 'F2'], 2], ['after the acknowledgement', ['F1', 'F2', 'F3'], 0]] as const) {
    const root = await start(t), first = open(root)
    if (point === 'after the acknowledgement') assert.deepEqual(await first.sweep(page), done)
    else await assert.rejects(first.sweep(page, async (id, change) => {
      if (point === 'after the save') first.inbox.receive(id, change)
      return stop()
    }), /stopped/)
    first.close()

    const second = open(root), names = () => [...second.inbox.read().findings.values()].map(row => row.change.objectId)
    assert.deepEqual([names(), second.inbox.read().sent], [saved, ['F1']], point)
    // What the source still has to hand over is not the same as what the host still has to settle.
    assert.deepEqual(await second.sweep(page, async () => false), { ...done, undelivered }, point)
    assert.deepEqual(second.open(), saved.slice(1), point)
    for (let i = 0; i < 2; i++) {
      for (const change of page) assert.equal(second.hook(change), 'duplicate')
      assert.deepEqual(await second.sweep(page), done, point)
      assert.deepEqual(await second.reconcile(), ['F2 withheld', 'F3 unknown'], point)
    }
    second.reads('F3')
    assert.deepEqual([await second.reconcile(), second.open()], [['F2 withheld'], ['F2']], point)
    const { sent, booked, findings, ticket, ledger } = second.inbox.read(), rows = [...findings.values()]
    assert.deepEqual([names(), sent], [['F1', 'F2', 'F3'], ['F1', 'F3']], point)
    // Two repairs with their own keys, each on the head and the wait of its finding. F2 has neither a notice nor a booking.
    assert.deepEqual(rows.map(row => row.receipt), [booked[0], undefined, booked[1]], point)
    assert.deepEqual(rows.map(row => row.signal && [row.signal.pull.head, row.signal.wait]), [['H1', 'park-1'], undefined, ['H2', 'park-2']], point)
    assert.deepEqual([booked.length, ledger.receipts.size, ticket.notifications.size], [2, 2, 2], point)
    second.close()
  }
})

test('F3 stays withheld while the ticket still has the wait of H1, and goes out with the new wait', async t => {
  const run = open(await start(t, true, 'park-1'))
  assert.deepEqual(await run.sweep(page), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 withheld'])
  publish(run)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  assert.deepEqual(run.inbox.read().sent, ['F1', 'F3'])
  run.close()
})

test('a pause or partial evidence holds F3 until it ends', async t => {
  for (const [name, hold, end] of [
    ['pause', ({ ticket }: State) => { ticket.holds.pause = { actor: 'owner', version: '1', reason: 'wait' } }, ({ ticket }: State) => { delete ticket.holds.pause }],
    ['partial snapshot', (state: State) => { state.complete = false }, (state: State) => { state.complete = true }],
    ['partial ticket', ({ ticket }: State) => { ticket.evidence = { ...ticket.evidence, complete: false } }, ({ ticket }: State) => { ticket.evidence = { ...ticket.evidence, complete: true } }],
  ] as const) {
    const run = open(await start(t))
    run.inbox.change(hold)
    assert.deepEqual(await run.sweep(page), done)
    for (let i = 0; i < 2; i++) await run.reconcile()
    assert.deepEqual([run.inbox.read().sent, run.open()], [['F1'], ['F2', 'F3']], name)
    run.inbox.change(end)
    for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'], name)
    assert.deepEqual(run.inbox.read().sent, ['F1', 'F3'], name)
    run.close()
  }
})

test('a second finding of the same repair waits until the first is read, and an unknown delivery is never sent again', async t => {
  const run = open(await start(t))
  assert.deepEqual(await run.sweep([...page, F4]), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown', 'F4 held'])
  run.reads('F3')
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F4 unknown'])
  const { sent, booked } = run.inbox.read()
  assert.deepEqual([sent, booked.length], [['F1', 'F3', 'F4'], 2])
  run.close()
})

test('a message that is only delivered, failed, superseded or contradicting resolves nothing and releases nothing in its repair', async t => {
  for (const ends of [['delivered'], ['failed'], ['superseded'], ['failed', 'superseded']] as const) {
    const run = open(await start(t))
    assert.deepEqual(await run.sweep([...page, F4]), done)
    await run.reconcile()
    run.reads('F3', ...ends)
    for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 ' + (ends[1] ? 'conflict' : ends[0]), 'F4 held'])
    assert.deepEqual([run.inbox.read().sent, run.open()], [['F1', 'F3'], ['F2', 'F3', 'F4']])
    run.close()
  }
})

test('a listener hold or old settings stop the message of F3 only, and it stays open', async t => {
  for (const [knob, status] of [['quiet', 'held'], ['stale', 'stale']] as const) {
    const run = open(await start(t))
    run.inbox.change(state => { state[knob] = 'F3' })
    assert.deepEqual(await run.sweep([...page, F4]), done)
    assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 ' + status, 'F4 unknown'])
    assert.deepEqual([run.inbox.read().sent, run.open()], [['F1', 'F4'], ['F2', 'F3', 'F4']])
    run.close()
  }
})

test('a new wait books and sends nothing until the earlier message of the same writer is known to have arrived', async t => {
  for (const facts of [[], ['failed'], ['superseded'], ['failed', 'superseded']] as const) {
    const run = open(await start(t, false))
    if (facts.length) run.reads('F1', ...facts)
    // F3 is saved and visible, but not booked.
    assert.deepEqual(await run.sweep(page), done)
    for (let i = 0; i < 2; i++) assert.deepEqual((await run.reconcile()).slice(1), ['F2 withheld', 'F3 held'])
    const { sent, booked } = run.inbox.read()
    assert.deepEqual([sent, booked.length, run.open()], [['F1'], 1, ['F1', 'F2', 'F3']], String(facts))
    run.close()
  }
  for (const [facts, left] of [[['delivered'], ['F1', 'F2', 'F3']], [[], ['F2', 'F3']]] as const) {
    const run = open(await start(t, false))
    assert.deepEqual(await run.sweep(page), done)
    await run.reconcile()
    run.reads('F1', ...facts)
    for (let i = 0; i < 2; i++) assert.equal((await run.reconcile()).at(-1), 'F3 unknown')
    const { sent, booked } = run.inbox.read()
    // A delivery lets the next repair go. Only a read takes F1 off the list.
    assert.deepEqual([sent, booked.length, run.open()], [['F1', 'F3'], 2, left])
    run.close()
  }
})

test('an earlier message that was held and never issued does not hold the next repair', async t => {
  const run = open(await start(t, false, undefined, 'F1'))
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual(await run.reconcile(), ['F1 held', 'F2 withheld', 'F3 unknown'])
  assert.deepEqual([run.inbox.read().sent, run.open()], [['F3'], ['F1', 'F2', 'F3']])
  run.close()
})

test('a message to another attempt holds every later repair, even after its read', async t => {
  const run = open(await start(t))
  run.inbox.change(({ ticket }) => { ticket.attempt = 'W2'; ticket.wait = { ...ticket.wait!, id: 'park-3', attempt: 'W2' } })
  assert.deepEqual(await run.sweep(page), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 held'])
  const { sent, booked } = run.inbox.read()
  assert.deepEqual([sent, booked.length], [['F1'], 1])
  run.close()
})

test('a fault or a doubt about the earlier message at the booking books nothing, and a later pass recovers', async t => {
  for (const name of ['fault', 'doubt'] as const) {
    const root = await start(t), base = open(root)
    let bad = true
    const run = open(root, {
      async admit(order, recheck) {
        try { return await base.host.admit(order, recheck) } finally { bad = false }
      },
      // The notice of F3 is saved first, so only the check at the booking meets this.
      delivery(state, id) {
        if (!bad || state.ticket.notifications.size < 2 || state.findings.get(id)!.change.objectId !== 'F1') return base.host.delivery(state, id)
        if (name === 'fault') throw Error('no answer')
        return 'conflict'
      },
    })
    assert.deepEqual(await run.sweep([F3]), done)
    assert.deepEqual((await run.reconcile()).at(-1), 'F3 held', name)
    assert.deepEqual([bad, run.inbox.read().booked.length], [false, 1], name)
    for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F3 unknown'], name)
    const { sent, booked } = run.inbox.read()
    assert.deepEqual([sent, booked.length], [['F1', 'F3'], 2], name)
    run.close()
    base.close()
  }
})

test('F3 goes out on the newest wait if the writer parks again while F1 is in doubt', async t => {
  const run = open(await start(t, false))
  assert.deepEqual(await run.sweep(page), done)
  assert.equal((await run.reconcile()).at(-1), 'F3 held')
  publish(run, 'park-3')
  assert.equal((await run.reconcile()).at(-1), 'F3 held')
  run.reads('F1')
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  assert.deepEqual([...run.inbox.read().findings.values()].map(row => row.signal?.wait), ['park-1', undefined, 'park-3'])
  run.close()
})

test('F4 goes out on the newest wait if the writer reads F3 and parks again on the same head', async t => {
  const run = open(await start(t))
  assert.deepEqual(await run.sweep([...page, F4]), done)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown', 'F4 held'])
  run.reads('F3')
  publish(run, 'park-3')
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F4 unknown'])
  const { sent, booked } = run.inbox.read()
  assert.deepEqual([sent, booked.length], [['F1', 'F3', 'F4'], 3])
  run.close()
})

test('a message for another pull request does not hold F3', async t => {
  const run = open(await start(t, false))
  run.inbox.change(({ ticket }) => { ticket.evidence = { ...ticket.evidence, prs: [{ ...ticket.evidence.prs[0], id: '9' }] } })
  assert.deepEqual(await run.sweep(page), done)
  assert.equal((await run.reconcile()).at(-1), 'F3 unknown')
  assert.deepEqual([run.inbox.read().sent, run.open()], [['F1', 'F3'], ['F1', 'F2', 'F3']])
  run.close()
})

test('a pause or a doubt about the earlier message between the booking and the message is seen before the send', async t => {
  for (const [name, happen, end] of [
    ['pause', ({ ticket }: State) => { ticket.holds.pause = { actor: 'owner', version: '1', reason: 'wait' } }, ({ ticket }: State) => { delete ticket.holds.pause }],
    // A second turn claims the same read, so none is proven.
    ['doubt', ({ reads }: State) => { reads.push({ key: reads[0].key, kind: 'consumed', turn: 'other', atMs: 10 }) }, ({ reads }: State) => { reads.pop() }],
  ] as const) {
    const run = open(await start(t)), { change } = run.inbox
    let happened = false
    assert.deepEqual(await run.sweep(page), done)
    // The booking of F3 is the second saved receipt. The change comes before the next step of the host.
    const lines = await reconcileFindings({ ...run.inbox, change: edit => change(state => {
      if (!happened && [...state.ledger.receipts.values()].filter(row => row.receipt).length === 2) {
        happened = true
        happen(state)
      }
      return edit(state)
    }) }, run.host)
    assert.deepEqual([happened, lines.map(row => row.status), run.inbox.read().sent], [true, ['withheld', 'locked'], ['F1']], name)
    change(end)
    assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'], name)
    const { sent, booked } = run.inbox.read()
    assert.deepEqual([sent, booked.length], [['F1', 'F3'], 2], name)
    run.close()
  }
})

test('facts that move an old finding to the current head are refused', async t => {
  const root = await start(t), plain = open(root), run = open(root, { facts(state, id) {
    const view = plain.host.facts(state, id), [pr] = view.ticket.evidence.prs
    return { ...view, ticket: { ...view.ticket, evidence: { ...view.ticket.evidence, prs: [{ ...pr, finding: { ...pr.finding!, head: pr.head } }] } } }
  } })
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  assert.deepEqual(run.inbox.read().sent, ['F1', 'F3'])
  run.close()
  plain.close()
})

test('a booking with a lost reply stays open until it is found, and is not booked again', async t => {
  const root = await start(t), base = open(root)
  let visible = false
  const run = open(root, {
    async admit(order, recheck) { await base.host.admit(order, recheck); return null },
    lookup: async key => visible ? base.host.lookup(key) : null,
  })
  assert.deepEqual(await run.sweep(page), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 pending'])
  assert.deepEqual([run.inbox.read().sent, run.open()], [['F1'], ['F2', 'F3']])
  visible = true
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  const { sent, booked } = run.inbox.read()
  assert.deepEqual([sent, booked.length], [['F1', 'F3'], 2])
  run.close()
  base.close()
})

test('a stop before the booking recovers if the host promises one booking for each repair', async t => {
  const root = await start(t), base = open(root)
  let stopped = false
  const run = open(root, { booksRepairOnce: true, admit: async ({ key }, recheck) => base.inbox.change(state => {
    if (!stopped) { stopped = true; throw Error('stopped') }
    // Look, check and book in one step, so two passes cannot both book.
    const known = state.booked.find(row => row.key === key), current = recheck(state)
    if (known) return known
    if (!current) return 'refused'
    const receipt = { key, attempt: 'repair-' + (state.booked.length + 1) }
    state.booked.push(receipt)
    return receipt
  }) })
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 pending'])
  await Promise.all([run.reconcile(), run.reconcile()])
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  const { sent, booked } = run.inbox.read()
  assert.deepEqual([sent, booked.length], [['F1', 'F3'], 2])
  run.close()
  base.close()
})

test('a head that moves after the booking, or a fault while F2 is read, stops only F2', async t => {
  const root = mkdtempSync(join(tmpdir(), 'inbox-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const base = open(root), run = open(root, {
    async admit(order, recheck) {
      const receipt = await base.host.admit(order, recheck)
      if (base.inbox.read().booked.length === 1) publish(base)
      return receipt
    },
  })
  // F2 is booked on H1 while it is current. Its message was not sent when H2 came.
  assert.deepEqual(await run.sweep([F2, F3]), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 held', 'F3 unknown'])
  assert.deepEqual([run.inbox.read().sent, run.open()], [['F3'], ['F2', 'F3']])
  run.close()
  base.close()

  for (const part of ['facts', 'delivery'] as const) {
    const other = await start(t), plain = open(other), broken = open(other, { [part](state: State, id: string) {
      if (state.findings.get(id)!.change.objectId === 'F2') throw Error('no answer')
      return plain.host[part](state, id)
    } })
    assert.deepEqual(await broken.sweep(page), done)
    assert.deepEqual(await broken.reconcile(), ['F2 Error: no answer', 'F3 unknown'], part)
    broken.close()
    plain.close()
  }
})

test('a lost sweep journal repeats known events from the other source, and F3 still gets through', async t => {
  const root = await start(t), first = open(root)
  assert.deepEqual(await first.sweep([F1, F2]), done)
  first.close()
  rmSync(join(root, 'mirror.sqlite'))
  const run = open(root)
  // The webhook names no head here. The saved change keeps the one from the sweep.
  run.hook({ ...F2, head: undefined })
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  const { findings, sent } = run.inbox.read()
  assert.deepEqual([[...findings.values()].map(row => row.change), sent], [[{ ...F1, source: 'hook' }, F2, F3], ['F1', 'F3']])
  run.close()
})

test('a first webhook without a head holds nothing back, and the head comes from the source', async t => {
  const root = await start(t), plain = open(root), run = open(root, { facts(state, id) {
    const { ticket, ...view } = plain.host.facts(state, id), [pr] = ticket.evidence.prs
    const head = { F1: 'H1', F2: 'H1', F3: 'H2' }[state.findings.get(id)!.change.objectId]!
    return { ...view, ticket: { ...ticket, evidence: { ...ticket.evidence, prs: [{ ...pr, finding: { ...pr.finding!, head } }] } } }
  } })
  for (const change of [F2, F3]) run.hook({ ...change, head: undefined })
  assert.deepEqual(await run.sweep(page), done)
  for (let i = 0; i < 2; i++) assert.deepEqual(await run.reconcile(), ['F2 withheld', 'F3 unknown'])
  assert.deepEqual([run.inbox.read().sent, [...run.inbox.read().findings.values()].map(row => row.change.head)], [['F1', 'F3'], ['H1', undefined, undefined]])
  run.close()
  plain.close()
})

test('contradicting content under a known ID is refused, and a deletion is never offered', async t => {
  const run = open(await start(t)), { receive, read } = run.inbox
  assert.deepEqual([receive('e', F3), receive('e', F3), receive('e', { ...F3, normalizedHash: 'other' }), receive('e', { ...F3, head: 'H1' })], [true, true, false, false])
  assert.deepEqual(read().findings.get('e'), { change: F3 })
  receive('gone', { ...F4, deleted: true })
  assert.deepEqual(await run.reconcile(), ['F3 unknown', 'F4 withheld'])
  run.close()
})
