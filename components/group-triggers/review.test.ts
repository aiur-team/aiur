import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, type Step } from '../group-workflow/graph.ts'
import { reviewRound, type ReviewInput } from '../group-workflow/round.ts'
import { reconcileTicket, type TicketJournal } from '../group-tickets/src/reconcile.ts'
import { mayDispatchRepair, mayDispatchReview, reviewPass, type ReviewHost, type ReviewLedger, type ReviewSignal, type ReviewSnapshot } from './review.ts'

const project = { scope: 'p', ref: '42', generation: '1', repoId: 'repo' }
const pull = { id: '8', head: 'H1', base: 'B' }
const writer = { ...project, actor: 'A', claimGeneration: '7' }
const steps: Step[] = [
  { id: 'make', by: { id: 'A', family: 'one' }, kind: 'work', needs: [], instructions: 'code', retries: 0 },
  { id: 'read', by: { id: 'B', family: 'two' }, kind: 'review', needs: ['make'], reviews: ['make'],
    instructions: 'review', differentFamily: true, retries: 0 },
]

function setup() {
  const ticket: TicketJournal = {
    ...project, revision: 'one', atMs: 1, attempt: 'W', publishedHead: pull.head,
    wait: { id: 'feedback', attempt: 'W', claimGeneration: writer.claimGeneration },
    evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting',
      owner: 'self', granted: true, ready: true, automatic: false, competingOffer: false,
      labels: [], steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }], children: [], proof: null,
      prs: [{ ...pull, state: 'readyForReview', contribution: 'patch' }],
    },
    holds: {}, receipts: new Map(), notifications: new Map(),
  }
  const grant = { ...writer, actions: ['requestReview', 'repair'] as const, expiresAtMs: 75 }
  const ready = reconcileTicket({ ...writer, kind: 'wake', pull, attempt: 'W' }, {
    transact: (_, apply) => apply(ticket, grant, 'two'),
  })
  assert.ok(ready.notification)
  const available = new Set(['B']), graph = advance({ steps, available })
  assert.ok(!graph.error)
  const { definition } = graph
  const target = { ...project, pull, round: 1, notification: ready.notification, step: 'read',
    writer: 'A', reviewer: 'B', claimGeneration: '7', definition }
  const approved = { target, feedback: 'empty', change: 'patch' }
  const review: ReviewInput = { steps, available, approved, current: structuredClone(approved),
    receipts: [{ step: 'make', definition, by: 'A' }], open: true, ready: true, complete: true, eligible: true, previous: [] }
  const round = reviewRound(review)
  assert.equal(round.status, 'ready')
  const event: ReviewSignal = { ...project, pull, kind: 'review', round: 1, origin: 'event', signalId: 'id' }
  const view: ReviewSnapshot = { enabled: true, complete: true, ticket, writer: grant, review,
    reviewer: { actor: 'B', role: 'review', readOnly: true, expiresAtMs: 70, handoff: round.handoff } }
  const ledger: ReviewLedger = { observations: new Map(), receipts: new Map() }
  const sent: string[] = []
  const host: ReviewHost = {
    transact: (_, apply) => apply(ledger, view),
    async admit(order, recheck) {
      assert.equal(recheck(view), true)
      sent.push(order.key)
      return { key: order.key, attempt: 'A1' }
    },
    async lookup() { return null },
  }
  return { event, view, ledger, host, sent }
}

test('a coordinator and a listener see two occurrences and one read-only review', async () => {
  const { host, event, ledger, sent } = setup()
  const expected = ['accepted', 'pending']
  const results = await Promise.all([reviewPass(event, host), reviewPass({ ...event, origin: 'sweep' }, host)])
  assert.deepEqual(results.map(x => x.status), expected)
  assert.equal((await reviewPass(event, host)).status, 'recovered')
  assert.equal(ledger.observations.size, 2)
  assert.equal(ledger.receipts.size, 1)
  assert.equal(sent.length, 1)
})

test('dispatch checks the same admission and live controls without changing the ledger', async () => {
  const { host, event, view, ledger } = setup()
  const got = await reviewPass(event, host)
  assert.equal(got.status, 'accepted')
  const { receipt } = got
  const before = structuredClone(ledger)
  assert.equal(mayDispatchReview(event, receipt, view, ledger), true)
  assert.equal(mayDispatchReview(event, { ...receipt, attempt: 'other' }, view, ledger), false)
  assert.equal(mayDispatchReview({ ...event, signalId: 'absent' }, receipt, view, ledger), false)
  assert.equal(mayDispatchReview(event, receipt, { ...view, writer: null }, ledger), false)
  assert.equal(mayDispatchReview(event, receipt, { ...view, complete: false }, ledger), false)
  assert.equal(mayDispatchReview(event, receipt, { ...view, enabled: false }, ledger), false)
  assert.equal(mayDispatchReview(event, receipt, view, { ...ledger, receipts: new Map() }), false)
  const newer = structuredClone(view)
  newer.review!.approved.feedback = newer.review!.current!.feedback = 'changed'
  assert.equal(mayDispatchReview(event, receipt, newer, ledger), false)
  assert.deepEqual(ledger, before)
})

test('a later round needs the saved admission of every earlier round', async () => {
  const { host, event, view, ledger, sent } = setup()
  const first = await reviewPass(event, host)
  assert.equal(first.status, 'accepted')
  const { ticket, review, reviewer } = view, { handoff } = reviewer!, next = { ...pull, head: 'H2' }
  ticket.publishedHead = 'H2'
  ticket.evidence = { ...ticket.evidence, prs: [{ ...next, state: 'readyForReview', contribution: 'patch-2' }] }
  const { notification } = reconcileTicket({ ...writer, kind: 'wake', pull: next, attempt: 'W' }, {
    transact: (_, apply) => apply(ticket, view.writer, 'three'),
  })
  assert.ok(notification)
  const finding = { id: 'F1', revision: 'F1-r1' }
  const approved = { target: { ...review!.approved.target, pull: next, round: 2, notification }, feedback: 'answered', change: 'patch-2' }
  view.review = { ...review!, approved, current: structuredClone(approved), previous: [{
    handoff, change: 'patch', attempt: 'A1', stop: { attempt: 'A1', confirmed: true },
    report: { attempt: 'A1', complete: true, findings: [finding] },
    observed: [{ ...finding, publication: 'posted', comment: 'c1', thread: 't1' }],
    answers: [{ ...finding, head: 'H2', outcome: 'fixed', commit: 'fix', test: 'green' }],
  }] }
  const round = reviewRound(view.review)
  assert.equal(round.status, 'ready')
  view.reviewer = { ...reviewer!, handoff: round.handoff }
  const signal: ReviewSignal = { ...project, pull: next, kind: 'review', round: 2, origin: 'event', signalId: 'round-2' }
  host.admit = async (order, recheck) => {
    assert.equal(recheck(view), true)
    sent.push(order.key)
    return { key: order.key, attempt: 'A2' }
  }
  const second = await reviewPass(signal, host)
  assert.equal(second.status, 'accepted')
  assert.equal(mayDispatchReview(signal, second.receipt, view, ledger), true)
  const [key] = sent, row = ledger.receipts.get(key)!
  for (const receipt of [null, { key, attempt: 'other' }]) {
    const receipts = new Map(ledger.receipts).set(key, { ...row, receipt })
    assert.equal(mayDispatchReview(signal, second.receipt, view, { ...ledger, receipts }), false)
  }
})

function raise({ view }: ReturnType<typeof setup>, revision: string, signalId: string): ReviewSignal {
  const { ticket, writer: grant } = view, wake = { kind: 'wake' as const, pull, attempt: 'W', wait: 'feedback', finding: revision }
  ticket.evidence = { ...ticket.evidence, prs: [{ ...pull, state: 'review', contribution: 'patch',
    finding: { ...pull, contribution: 'patch', step: 'make', revision, actionable: true, handled: false } }] }
  const { notification } = reconcileTicket({ ...writer, ...wake }, { transact: (_, apply) => apply(ticket, grant, 'next') })
  assert.ok(notification)
  return { ...project, ...wake, kind: 'repair', step: 'make', notification, origin: 'event', signalId }
}

test('a review never permits a repair and a repair never permits a review', async () => {
  const reading = setup(), fixing = setup()
  const signal = raise(fixing, 'F1-r1', 'comment')
  for (const [{ host, view, ledger }, event, expected] of [[reading, reading.event, [true, false]], [fixing, signal, [false, true]]] as const) {
    const got = await reviewPass(event, host)
    assert.equal(got.status, 'accepted')
    assert.deepEqual([mayDispatchReview, mayDispatchRepair].map(check => check(event, got.receipt, view, ledger)), expected)
  }
})

test('a repair needs its own admission, signal, current finding and live controls', async () => {
  const kit = setup(), { host, view, ledger } = kit
  const first = raise(kit, 'F1-r1', 'comment')
  const got = await reviewPass(first, host)
  assert.equal(got.status, 'accepted')
  const { receipt } = got, before = structuredClone(ledger)
  assert.equal(mayDispatchRepair(first, receipt, view, ledger), true)
  const refused: Record<string, Parameters<typeof mayDispatchRepair>> = {
    'another attempt': [first, { ...receipt, attempt: 'other' }, view, ledger],
    'no attempt': [first, { ...receipt, attempt: '' }, view, ledger],
    'another operation': [first, { ...receipt, key: 'other' }, view, ledger],
    'absent signal': [{ ...first, signalId: 'absent' }, receipt, view, ledger],
    'no writer': [first, receipt, { ...view, writer: null }, ledger],
    'expired grant': [first, receipt, { ...view, writer: { ...view.writer!, expiresAtMs: 1 } }, ledger],
    'repair not granted': [first, receipt, { ...view, writer: { ...view.writer!, actions: ['requestReview'] } }, ledger],
    'incomplete read': [first, receipt, { ...view, complete: false }, ledger],
    'rule disabled': [first, receipt, { ...view, enabled: false }, ledger],
    'moved head': [first, receipt, { ...view, ticket: { ...view.ticket, publishedHead: 'H2' } }, ledger],
    'empty ledger': [first, receipt, view, { ...ledger, receipts: new Map() }],
    'unresolved admission': [first, receipt, view, { ...ledger,
      receipts: new Map([[receipt.key, { ...ledger.receipts.get(receipt.key)!, receipt: null }]]) }],
  }
  for (const [name, input] of Object.entries(refused)) assert.equal(mayDispatchRepair(...input), false, name)
  assert.deepEqual(ledger, before)
})

// The destination keeps one booking per key. Each caller can be lost before or after it.
function bookings(kit: ReturnType<typeof setup>) {
  const saved = new Map<string, string>()
  const admit = (lost?: 'before' | 'after'): ReviewHost['admit'] => async ({ key }, recheck) => {
    if (lost === 'before') return null
    if (!recheck(kit.view)) return 'refused'
    if (!saved.has(key)) saved.set(key, 'A' + (saved.size + 1))
    return lost ? null : { key, attempt: saved.get(key)! }
  }
  return { saved, admit }
}

test('a later signal books a lost repair only when the host promises one booking', async () => {
  for (const [promise, status, booked] of [[true, 'accepted', 1], [undefined, 'pending', 0], [false, 'pending', 0]] as const) {
    const kit = setup(), { host, view, ledger } = kit, { saved, admit } = bookings(kit)
    Object.assign(host, { booksRepairOnce: promise, admit: admit('before') })
    const signal = raise(kit, 'F1-r1', 'comment'), again = { ...signal, origin: 'sweep' }
    assert.equal((await reviewPass(signal, host)).status, 'pending')
    host.admit = admit()
    view.ticket.holds.pause = { version: '2', reason: 'request', actor: 'owner' }
    assert.equal((await reviewPass(again, host)).status, 'held')
    assert.equal(saved.size, 0)
    delete view.ticket.holds.pause
    assert.deepEqual([(await reviewPass(again, host)).status, saved.size], [status, booked])
    assert.equal(ledger.receipts.size, 1)
  }
})

test('the promise never lets a review start twice', async () => {
  const kit = setup(), { host, event } = kit, { saved, admit } = bookings(kit)
  Object.assign(host, { booksRepairOnce: true, admit: admit('before') })
  assert.equal((await reviewPass(event, host)).status, 'pending')
  host.admit = admit()
  assert.equal((await reviewPass({ ...event, origin: 'sweep' }, host)).status, 'pending')
  assert.equal(saved.size, 0)
})

test('a refusal releases the repair, and the next signal finds a booking made meanwhile', async () => {
  const kit = setup(), { host, ledger } = kit, { saved, admit } = bookings(kit)
  const signal = raise(kit, 'F1-r1', 'comment'), refusal = Promise.withResolvers<void>(), booking = Promise.withResolvers<void>()
  host.booksRepairOnce = true
  const first = reviewPass(signal, { ...host, async admit() { await refusal.promise; return 'refused' } })
  const second = reviewPass({ ...signal, origin: 'sweep' }, { ...host,
    async admit(order, recheck) { await booking.promise; return admit()(order, recheck) } })
  refusal.resolve()
  assert.equal((await first).status, 'held')
  assert.equal(ledger.receipts.size, 0)
  booking.resolve()
  assert.equal((await second).status, 'pending')
  host.admit = admit()
  assert.equal((await reviewPass(signal, host)).status, 'accepted')
  assert.deepEqual([...ledger.receipts.values()].map(row => row.receipt?.attempt), ['A1'])
  assert.equal(saved.size, 1)
})

test('a later signal that is refused releases the lost repair too', async () => {
  const kit = setup(), { host, ledger } = kit, { admit } = bookings(kit), signal = raise(kit, 'F1-r1', 'comment')
  Object.assign(host, { booksRepairOnce: true, admit: admit('before') })
  assert.equal((await reviewPass(signal, host)).status, 'pending')
  host.admit = async () => 'refused'
  assert.equal((await reviewPass(signal, host)).status, 'held')
  assert.equal(ledger.receipts.size, 0)
})

test('a second finding shares the admission and leaves the first one held', async () => {
  const kit = setup(), { host, view, ledger, sent } = kit
  const first = raise(kit, 'F1-r1', 'comment-1')
  const got = await reviewPass(first, host)
  assert.equal(got.status, 'accepted')
  const { receipt } = got, second = raise(kit, 'F2-r1', 'comment-2')
  assert.equal(mayDispatchRepair(second, receipt, view, ledger), false)
  assert.deepEqual(await reviewPass(second, host), { status: 'recovered', receipt })
  assert.deepEqual([first, second].map(signal => mayDispatchRepair(signal, receipt, view, ledger)), [false, true])
  assert.deepEqual(sent, [receipt.key])
})

test('a lost reply keeps one operation pending until the correct receipt is observed', async () => {
  const { host, event, sent } = setup()
  host.admit = async order => { sent.push(order.key); throw Error('lost reply') }
  assert.equal((await reviewPass(event, host)).status, 'pending')
  assert.equal((await reviewPass(event, host)).status, 'pending')
  host.lookup = async () => ({ key: 'other', attempt: 'A1' })
  assert.equal((await reviewPass(event, host)).status, 'pending')
  host.lookup = async () => ({ key: sent[0], attempt: 'A1' })
  assert.equal((await reviewPass(event, host)).status, 'recovered')
  assert.equal(sent.length, 1)
})

test('authority is rechecked at acceptance even if a new grant would yield the same round key', async () => {
  const { host, event, view } = setup()
  let checked = false
  host.admit = async (_order, recheck) => {
    const other = structuredClone(view)
    other.ticket.atMs = 70
    assert.equal(recheck(other), false)
    const replaced = structuredClone(view)
    replaced.reviewer!.handoff.claimGeneration = 'later'
    assert.equal(recheck(replaced), false)
    checked = true
    return null
  }
  assert.equal((await reviewPass(event, host)).status, 'pending')
  assert.ok(checked)
})

test('an admission cannot move to a different grant or a revised report under the same operation key', async () => {
  for (const pending of [false, true]) {
    const { host, view, event, sent } = setup()
    let lookups = 0
    if (pending) host.admit = async (order, recheck) => {
      assert.ok(recheck(view))
      sent.push(order.key)
      return null
    }
    host.lookup = async key => { lookups++; return { key, attempt: 'old' } }
    assert.equal((await reviewPass(event, host)).status, pending ? 'pending' : 'accepted')
    const fresh = { ...event, signalId: 'second' }
    const changed = view.review!
    changed.approved.feedback = changed.current!.feedback = 'new'
    assert.equal((await reviewPass(fresh, host)).status, 'held')
    changed.approved.feedback = changed.current!.feedback = 'empty'
    const newer = '8'
    view.writer!.claimGeneration = newer
    view.ticket.wait!.claimGeneration = newer
    changed.approved.target.claimGeneration = changed.current!.target.claimGeneration = newer
    view.reviewer!.handoff.claimGeneration = newer
    view.ticket.notifications.get(view.reviewer!.handoff.notification)!.claimGeneration = newer
    assert.equal((await reviewPass(fresh, host)).status, 'held')
    assert.deepEqual([lookups, sent.length], [0, 1])
  }
})

test('recheck the accepted feedback revision even if the destination key is stable', async () => {
  const { host, view, event } = setup()
  let check: boolean | undefined
  host.admit = async (_, recheck) => {
    view.review!.approved.feedback = view.review!.current!.feedback = 'another snapshot'
    check = recheck(view)
    return 'refused'
  }
  await reviewPass(event, host)
  assert.equal(check, false)
})

test('unknown or stale input cannot authorize either the first call or a replay', async () => {
  const { event, host, view, sent } = setup()
  for (const change of [{ round: 2 }, { generation: 'stale' }, { repoId: 'other' }, { signalId: '' },
    { pull: { ...pull, base: 'another' } }, { pull: { ...pull, head: 'H0' } }]) {
    assert.equal((await reviewPass({ ...event, ...change }, host)).status, 'held')
  }
  const before = structuredClone(view)
  for (const patch of [{ enabled: false }, { complete: false }, { writer: null }, { reviewer: null }, { review: null }]) {
    Object.assign(view, before, patch)
    assert.equal((await reviewPass(event, host)).status, 'held')
  }
  Object.assign(view, before)
  view.ticket.notifications.clear()
  assert.equal((await reviewPass(event, host)).status, 'held')
  assert.deepEqual(sent, [])
})

test('a receipt alone cannot claim success if the host skipped its required check', async () => {
  const { event, host, ledger } = setup()
  host.admit = async ({ key }) => ({ key, attempt: 'unproved' })
  assert.equal((await reviewPass(event, host)).status, 'pending')
  assert.deepEqual([...ledger.receipts.values()].map(row => row.receipt), [null])
})

test('a confirmed refusal releases the operation, an ambiguous answer never does', async () => {
  const { event, host, ledger } = setup()
  const admit = host.admit
  host.admit = async () => 'refused'
  assert.equal((await reviewPass(event, host)).status, 'held')
  assert.equal(ledger.receipts.size, 0)
  host.admit = admit
  assert.equal((await reviewPass(event, host)).status, 'accepted')
  assert.equal(ledger.observations.size, 1)
})

test('a contradictory or malformed owner receipt cannot masquerade as a recovered attempt', async () => {
  const { event, host, ledger, sent } = setup()
  await reviewPass(event, host)
  ledger.receipts.get(sent[0])!.receipt = { key: 'other', attempt: 'bad' }
  assert.equal((await reviewPass(event, host)).status, 'pending')
  assert.equal(sent.length, 1)
})

test('a saved admission remains private during a pause and after grant expiry', async () => {
  const { event, host, sent, view } = setup()
  assert.equal((await reviewPass(event, host)).status, 'accepted')
  const saved = structuredClone(view)
  view.ticket.holds.pause = { version: '2', reason: 'request', actor: 'owner' }
  assert.equal((await reviewPass(event, host)).status, 'held')
  Object.assign(view, saved)
  view.ticket.atMs = 75
  assert.equal((await reviewPass(event, host)).status, 'held')
  assert.equal(sent.length, 1)
})
