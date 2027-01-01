// One sweep reports that PR 8 and PR 9 are ready. PR 8 was withdrawn meanwhile. PR 9 still has to get its one review.
// Real: checkpointSweep, the inbox and its SQLite file, reviewPass, reviewRound and reconcileTicket.
// Simulated: the pages, the ticket facts and the booking. A stop is an exception, then both files are opened again.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reconcileTicket } from '../../group-tickets/src/reconcile.ts'
import { advance, type Step } from '../../group-workflow/graph.ts'
import { reviewRound, type ReviewInput } from '../../group-workflow/round.ts'
import type { Observation } from '../../repository-mirror/observe.ts'
import { checkpointSweep, type Page } from '../../repository-mirror/sweep.ts'
import type { ReviewSnapshot } from '../review.ts'
import { openInbox } from './feedback-inbox.mts'
import { receiveReady, reconcileReady, type ReadyHost, type ReadyInbox } from './ready-inbox.mts'

const scope = { repoId: '7', scope: 'game', visibility: 'private' }
const at = (minute: number) => `2026-06-24T12:0${minute}:00Z`
const ready = (objectId: string, head = 'H1', minute = 1, more: Partial<Observation> = {}): Observation =>
  ({ ...scope, kind: 'pullRequest', objectId, version: at(minute), normalizedHash: objectId + head, head, draft: false, open: true, source: 'sweep', ...more })
const P8 = ready('8'), P9 = ready('9', 'H1', 2)

/** Complete facts of one ticket with a ready pull request in its first round. */
function facts(ref: string, id: string, head = 'H1'): ReviewSnapshot {
  const project = { repoId: '7', scope: 'game', ref, generation: 'one' }, pull = { id, head, base: 'B' }
  const writer = { ...project, actor: 'writer', claimGeneration: '5', actions: ['requestReview'] as const, expiresAtMs: 90 }
  const ticket: ReviewSnapshot['ticket'] = {
    ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: head, wait: { id: 'park', attempt: 'W1', claimGeneration: '5' },
    holds: {}, receipts: new Map(), notifications: new Map(),
    evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting', owner: 'self', granted: true, ready: true,
      automatic: false, competingOffer: false, labels: [], children: [], proof: null,
      steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
      prs: [{ ...pull, state: 'readyForReview', contribution: 'work' }],
    },
  }
  const { notification } = reconcileTicket({ ...project, kind: 'wake', actor: 'writer', claimGeneration: '5', pull, attempt: 'W1' },
    { transact: (_, apply) => apply(ticket, writer, '2') })
  assert.ok(notification)
  const steps: Step[] = [
    { id: 'make', by: { id: 'writer', family: 'one' }, kind: 'work', needs: [], instructions: 'code', retries: 0 },
    { id: 'read', by: { id: 'reader', family: 'two' }, kind: 'review', needs: ['make'], reviews: ['make'], instructions: 'review', differentFamily: true, retries: 0 },
  ]
  const available = new Set(['reader']), graph = advance({ steps, available })
  assert.ok(!graph.error)
  const { definition } = graph
  const approved = { feedback: 'none', change: 'work', target: { ...project, pull, round: 1, notification, step: 'read', writer: 'writer', reviewer: 'reader', claimGeneration: '5', definition } }
  const review: ReviewInput = { steps, available, approved, current: structuredClone(approved), receipts: [{ step: 'make', definition, by: 'writer' }],
    open: true, ready: true, complete: true, eligible: true, previous: [] }
  const round = reviewRound(review)
  assert.ok(round.status === 'ready')
  return { enabled: true, complete: true, ticket, writer, review, reviewer: { actor: 'reader', role: 'review', readOnly: true, expiresAtMs: 80, handoff: round.handoff } }
}

/** `views` is what the owners say about each pull request. `booked` belongs to the destination. */
type State = ReadyInbox & { views: Map<string, ReviewSnapshot>, booked: { pull: string, receipt: { key: string, attempt: string } }[] }
function initial(): State {
  const views = new Map([['8', facts('42', '8')], ['9', facts('43', '9')]])
  // The writer of PR 8 took it back after the page was read.
  views.get('8')!.review!.ready = false
  return { findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, ready: new Map(), views, booked: [] }
}

/** One process over the two files. */
function open(root: string, more: Partial<ReadyHost<State>> = {}) {
  const inbox = openInbox(join(root, 'host.sqlite'), initial()), mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  const host: ReadyHost<State> = {
    facts: ({ views }, pull) => views.get(pull)!,
    admit: async ({ key, work }, recheck) => inbox.change(state => {
      if (!recheck(state)) return 'refused'
      const receipt = { key, attempt: 'review-' + (state.booked.length + 1) }
      state.booked.push({ pull: work.kind === 'review' ? work.handoff.pull.id : 'repair', receipt })
      return receipt
    }),
    lookup: async key => inbox.read().booked.find(({ receipt }) => receipt.key === key)?.receipt ?? null,
    ...more,
  }
  const save = async (id: string, change: Observation) => receiveReady(inbox, id, change)
  return {
    inbox, host,
    sweep: (items: Observation[], deliver = save, next: string | null = null, page: Partial<Page> = {}) => checkpointSweep(scope, mirror, {
      async read() { return { items, next, until: at(9), ...page } },
      async reread() { return assert.fail('nothing is disputed') }, deliver,
    }, 1),
    async pass() {
      const lines = await reconcileReady(inbox, host)
      return lines.map(({ pull, status, receipt }) => [pull, status, ...receipt ? [receipt.attempt] : []].join(' '))
    },
    booked: () => inbox.read().booked.map(({ pull }) => pull),
    edit: (pull: string, change: (view: ReviewSnapshot) => void) => inbox.change(({ views }) => change(views.get(pull)!)),
    close() { inbox.close(); mirror.close() },
  }
}
function start(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ready-')), runs: ReturnType<typeof open>[] = []
  t.after(() => { for (const run of runs) run.close(); rmSync(root, { recursive: true, force: true }) })
  /** A new process over the same files. */
  return (more?: Partial<ReadyHost<State>>) => { const run = open(root, more); runs.push(run); return run }
}
const done = { state: 'complete', cursor: at(9), undelivered: 0 }, page = [P8, P9]

test('control: a host that acknowledges only a recovered review strands PR 9 behind PR 8', async t => {
  const run = start(t)()
  for (let i = 0; i < 2; i++) {
    const result = await run.sweep(page, async (id, change) => {
      receiveReady(run.inbox, id, change)
      return (await reconcileReady(run.inbox, run.host)).find(line => line.id === id)!.status === 'recovered'
    })
    assert.deepEqual([result, run.booked()], [{ ...done, undelivered: 2 }, []])
  }
  // The same files with the inbox: PR 9 gets its review, and PR 8 is still held.
  assert.deepEqual(await run.sweep(page), done)
  assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 accepted review-1'], ['9']])
})

test('PR 9 is booked once after a stop around the save or the acknowledgement, a repeated sweep and two replays', async t => {
  const stop = () => { throw Error('stopped') }
  for (const [point, saved, undelivered] of [['before the save', ['8'], 1], ['after the save', ['8', '9'], 1], ['after the acknowledgement', ['8', '9'], 0]] as const) {
    const restart = start(t), first = restart()
    if (undelivered) await assert.rejects(first.sweep(page, async (id, change) => {
      if (change.objectId === '9' && point === 'before the save') stop()
      const held = receiveReady(first.inbox, id, change)
      if (change.objectId === '9') stop()
      return held
    }), /stopped/)
    else assert.deepEqual(await first.sweep(page), done)
    const next = restart()
    assert.deepEqual([...next.inbox.read().ready.values()].map(({ objectId }) => objectId), saved, point)
    assert.deepEqual(next.booked(), [])
    assert.deepEqual(await next.sweep(page), done, point)
    assert.deepEqual(await next.pass(), ['8 held', '9 accepted review-1'], point)
    const last = restart(), { ledger } = next.inbox.read()
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await last.sweep(page), done)
      assert.deepEqual([await last.pass(), last.booked()], [['8 held', '9 recovered review-1'], ['9']], point)
      assert.deepEqual(last.inbox.read().ledger, ledger)
    }
  }
})

test('after a lost reply the next process finds the first receipt, and a booking in doubt is never made again', async t => {
  const restart = start(t), first = restart()
  first.edit('8', ({ review }) => { review!.ready = true })
  await first.sweep(page)
  const { admit } = first.host
  // PR 8 stops before its booking and PR 9 after it. The caller cannot tell them apart.
  first.host.admit = async (order, recheck) => {
    if (order.work.kind === 'review' && order.work.handoff.pull.id === '9') await admit(order, recheck)
    throw Error('lost reply')
  }
  assert.deepEqual([await first.pass(), first.booked()], [['8 pending', '9 pending'], ['9']])
  const [{ receipt }] = first.inbox.read().booked
  const next = restart()
  for (let i = 0; i < 2; i++) assert.deepEqual([await next.pass(), next.booked()], [['8 pending', '9 recovered review-1'], ['9']])
  assert.deepEqual((await reconcileReady(next.inbox, next.host))[1].receipt, receipt)
  // PR 8 stays in doubt for a person, also without its readiness or while the destination cannot be read.
  next.edit('8', ({ review }) => { review!.ready = false })
  next.host.lookup = async () => { throw Error('offline') }
  assert.deepEqual(await next.pass(), ['8 pending', '9 recovered review-1'])
})

const gaps: [string, string, (view: ReviewSnapshot) => void][] = [
  ['a missing page', 'incomplete', view => { view.complete = false }],
  ['no round', 'incomplete', view => { view.review = null }],
  ['a round that is not known', 'incomplete', view => { view.review!.current = null }],
  ['a missing page of the round', 'held', view => { view.review!.complete = false }],
  ['incomplete evidence', 'held', view => { view.ticket.evidence = { ...view.ticket.evidence, complete: false } }],
  ['another repository', 'incomplete', view => { view.review!.current!.target.repoId = '8' }],
  ['another pull request', 'incomplete', view => { view.review!.current!.target.pull = { ...view.review!.current!.target.pull, id: '8' } }],
  ['a newer head', 'another head', view => { Object.assign(view, facts('43', '9', 'H2')) }],
  ['no reviewer', 'held', view => { view.reviewer = null }],
  ['a right of the writer that ended', 'held', view => { view.ticket.atMs = 90 }],
  ['a rule that is off', 'held', view => { view.enabled = false }],
  ['a hold on the ticket', 'held', view => { view.ticket.holds.pause = { version: '2', reason: 'request', actor: 'owner' } }],
]
test('without fresh and complete facts nothing is booked, and with them the same saved event gets its review', async t => {
  for (const [name, status, change] of gaps) {
    const run = start(t)()
    run.edit('9', change)
    await run.sweep(page)
    assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 ' + status], []], name)
    run.inbox.change(({ views }) => views.set('9', facts('43', '9')))
    assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 accepted review-1'], ['9']], name)
  }
  // Facts that cannot be read stop only their own pull request.
  const run = start(t)()
  run.inbox.change(({ views }) => views.delete('8'))
  await run.sweep(page)
  const [first, second] = await run.pass()
  assert.deepEqual([/^8 TypeError/.test(first), second], [true, '9 accepted review-1'])
})

test('facts that change before the booking refuse it, and the next pass tries again', async t => {
  const run = start(t)(), { admit } = run.host
  await run.sweep(page)
  const edits: [string, (state: State) => void, (state: State) => void][] = [
    ['withdrawn', ({ views }) => { views.get('9')!.review!.ready = false }, ({ views }) => { views.get('9')!.review!.ready = true }],
    ['unreadable', ({ views }) => { views.delete('9') }, ({ views }) => { views.set('9', facts('43', '9')) }],
  ]
  for (const [name, edit, undo] of edits) {
    run.host.admit = (order, recheck) => { run.inbox.change(edit); return admit(order, recheck) }
    await run.pass()
    assert.deepEqual(run.booked(), [], name)
    run.inbox.change(undo)
  }
  run.host.admit = admit
  assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 accepted review-1'], ['9']])
})

test('an event that is a draft, closed, deleted or without a head starts nothing', async t => {
  for (const [more, status] of [[{ draft: true }, 'not ready'], [{ open: false }, 'not ready'], [{ deleted: true }, 'not ready'], [{ head: undefined }, 'incomplete']] as const) {
    const run = start(t)()
    await run.sweep([P8, { ...P9, ...more }])
    assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 ' + status], []])
  }
})

test('a page that is not read yet leaves the sweep incomplete, and its pull request comes with the next one', async t => {
  const run = start(t)()
  assert.deepEqual(await run.sweep([P8], undefined, 'page 2'), { state: 'incomplete', cursor: null, undelivered: 0 })
  assert.deepEqual([await run.pass(), run.booked()], [['8 held'], []])
  assert.deepEqual(await run.sweep([P9]), done)
  assert.deepEqual([await run.pass(), run.booked()], [['8 held', '9 accepted review-1'], ['9']])
})

test('a new head replaces the older event, and a booking in doubt for the older head stays visible', async t => {
  for (const lost of [false, true]) {
    const run = start(t)(), { admit } = run.host
    await run.sweep(page)
    if (lost) run.host.admit = async () => null
    await run.pass()
    run.host.admit = admit
    run.inbox.change(({ views }) => views.set('9', facts('43', '9', 'H2')))
    assert.deepEqual(await run.sweep([ready('9', 'H2', 3)]), done)
    assert.deepEqual(await run.pass(), ['8 held', lost ? '9 pending' : '9 superseded', lost ? '9 accepted review-1' : '9 accepted review-2'])
    assert.deepEqual((await run.pass()).at(-1), lost ? '9 recovered review-1' : '9 recovered review-2')
  }
})

test('only pull requests are saved here, and other content for the same event is refused', async t => {
  const { inbox } = start(t)(), before = inbox.read()
  assert.equal(receiveReady(inbox, 'F', { ...P8, kind: 'comment' }), false)
  assert.deepEqual(inbox.read(), before)
  assert.deepEqual([P9, { ...P9, source: 'hook' } as const, { ...P9, head: 'H2' }].map(input => receiveReady(inbox, 'E', input)), [true, true, false])
  assert.deepEqual([...inbox.read().ready], [['E', P9]])
  assert.equal(inbox.read().findings.size, 0)
})
