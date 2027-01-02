// Real: the records, releases and coverage of Intake, its request to the Tracker storage, the merge of two tickets, `repair`, `commitQueue` and `raiseRepair`.
// Simulated: the host's SQLite file with its clock, logins, rights and decisions, the people who compare reports and approve, the observed failures and the check runs.
// A restart closes and opens the file. No live tracker, queue, notice or worker is used.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import type { Records } from '../../group-intake/examples/repair-pickup.mts'
import { coverOutcome, recordOutcomes, releaseOutcome, type OutcomeStore } from '../../group-intake/src/outcomes.ts'
import { submitIntake, transferContext, type Desk } from '../../group-intake/src/submit.ts'
import type { Evidence } from '../../group-tickets/src/acceptance.ts'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { repair, type CurrentChecks, type Failure } from '../../group-tickets/src/repair.ts'
import { intakeTracker, type IntakeState, type IntakeStore, type IntakeTicket } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { commitQueue, type QueueReceipt, type QueueWriter } from '../src/commit.ts'
import { raiseRepair, type RaiseReview, type RaiseWriter } from '../src/raise.ts'
import { raiseFiledRepair, type FiledRaise, type FiledWriter, type QueueItem } from './filed-repair.mts'

type Edit = Parameters<Parameters<QueueWriter['transact']>[1]>[0]
type Raise = Parameters<Parameters<RaiseWriter['transact']>[1]>[0]
type Priority = { project: string, work: string, generation: string, decision: string, setter: string }
/** All that the host saves, in one row. */
type Saved = Omit<Records, 'claims' | 'tickets' | 'keys'> & {
  tracker: IntakeState<RepositoryState>, count: number
  /** The right of each login in Intake, and apart from it the one for the queue and its repairs. */
  access: Record<string, 'publish' | 'history' | 'denied' | 'unknown'>, rights: Record<string, boolean>
  queue: NonNullable<ReturnType<Edit['read']>>, items: QueueItem[], rows: Record<string, Priority>, edits: Map<string, QueueReceipt>
  /** The last explicit decision on each item, and what it was when a repair was filed there. */
  explicit: Record<string, string>, opened: Map<string, string>, policy: RaiseReview['policy'], effects: Map<string, ReturnType<Raise['effect']>>
}

const project = 'game', place = { target: 'web', cohort: 'desktop' }, check = 'door opens', end = { kind: 'live', branch: 'main', ...place, check } as const
const step = { scope: project, ref: 'T1', generation: '1', outcome: 'O1', version: 1, workKey: 'door' }
const failed = (source: string, at: number, failedMs: number | null): Failure => ({ ...step, ...place, source, receipt: source + ' saw it', at, failedMs })
const none: CurrentChecks = { evidence: [], elsewhere: [], runs: [] }
/** The agreed check passed in an ordinary session. */
function passed(at: number, ms: number): CurrentChecks {
  const receipt = 'run ' + ms, build = 'b' + at
  const facts: Evidence['facts'] = { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] }, serving: { target: 'web', build, changes: ['c'], at },
    exposure: { ...place, enabled: true, at }, use: { ...place, check, passed: true, independent: true, receipt, build, at } }
  return { evidence: [{ ...step, observedMs: ms, facts }], elsewhere: [], runs: [{ ...place, check, receipt, at, ranMs: ms }] }
}
const promise = (saved: Saved) => saved.repairs.get('door')!
const ask = ({ history, links, checks }: ReturnType<typeof promise>) => repair(history, links, checks!)
function openKey(saved: Saved) {
  const now = ask(promise(saved))
  assert.ok(now.state === 'open')
  return now.key
}

/** The door was fixed in T1, which is closed. Its queue item `door` is still there. */
function host(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'filed-')), path = join(root, 'host.sqlite')
  let db = new DatabaseSync(path), lose = false
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE host (id INTEGER PRIMARY KEY, saved BLOB NOT NULL)')
  const read = () => deserialize(db.prepare('SELECT saved FROM host').get()!.saved as Uint8Array) as Saved
  const put = (saved: Saved) => db.prepare('INSERT OR REPLACE INTO host VALUES (1, ?)').run(serialize(saved))
  /** One transaction. With `lose` it is saved and the reply is lost. */
  function change<T>(step: (saved: Saved) => T): T {
    db.exec('BEGIN IMMEDIATE')
    let answer
    try { const saved = read(); answer = step(saved); put(saved); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
    if (lose) { lose = false; throw Error('reply lost') }
    return answer
  }
  const works = ['A', 'door', 'B'], original = { ...step, end, at: 7, observedMs: 20, receipt: 'first' }
  put({
    count: 1, access: { mia: 'publish', tim: 'publish' }, rights: { ann: true, mia: true, tim: true }, complete: { ledger: true, tracker: true }, ledger: { messages: new Map(), outcomes: new Map() },
    tracker: { tickets: new Map([['T1', { generation: '1', revision: 'r1', open: false, needs: ['the door opens'], consumers: ['O1'], applied: [], rows: [] }]]),
      keys: new Map([[JSON.stringify([project, 'door']), 'T1']]), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } },
    repairs: new Map([['door', { checks: none, history: { original, failures: [failed('mia', 8, 50), failed('tim', 8, 51)], restored: [], reserved: [] },
      links: { scope: project, ref: 'T1', generation: '1', version: 'v', complete: true, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end, agreedMs: 1 }] } }]]),
    queue: { queue: 'main', revision: 'q0', order: works, projects: Object.fromEntries(works.map(work => [work, project])), holds: [], weights: { [project]: 1 }, weeklyBps: {}, accounts: [] },
    items: [{ work: 'door', scope: project, ref: 'T1', generation: '1' }], policy: 'allow', edits: new Map(), opened: new Map(), effects: new Map(),
    rows: Object.fromEntries(works.map(work => [work, { project, work, generation: '1', decision: 'initial', setter: 'owner' }])), explicit: Object.fromEntries(works.map(work => [work, 'initial'])),
  })

  const next = (saved: Saved) => () => String(++saved.count)
  const intake: OutcomeStore = { transact: (_, decide) => change(saved => decide(saved.ledger, { ms: 70, access: 'publish', wording: false, release: true, next: next(saved) })) }
  const storage: IntakeStore<RepositoryState> = { transact: (_, decide) => change(saved => decide(saved.tracker, { ms: 70, access: 'publish', grant: '1', next: next(saved), canReceive: () => true, idle: () => true, recorded: () => null })) }
  const tracker = intakeTracker(storage, { commit: commitEffect, close: closeIfCurrent,
    claim: input => claim(input, { transact: (_, decide) => storage.transact(project, ({ claims }, { ms }) => decide(claims, ms)) }) }, { id: 'ann', grant: '1' })
  /** Ann says which ticket has the work. Without one a new ticket is made. */
  const desk = (ref?: string): Desk => ({ tracker, grant: () => 1, covers: (needs, ticket) => ticket.ref === ref ? [...needs] : [], approve: async () => true, tell: tracker.tell })

  /** Put a ticket at the end of the queue. Its item has another name than the ticket. */
  const enqueue = (ref: string, work = 'item ' + ref) => change(({ tracker, queue, items, rows, explicit }) => {
    const { generation } = tracker.tickets.get(ref)!
    queue.order = [...queue.order, work]
    Object.assign(queue.projects, { [work]: project })
    queue.revision += '+'
    items.push({ work, scope: project, ref, generation })
    rows[work] = { project, work, generation, decision: 'initial', setter: 'owner' }
    explicit[work] = 'initial'
    return work
  })
  async function ticket(workKey: string, ref?: string) {
    const made = await submitIntake({ project, actor: 'ann', workKey, consumer: 'O1', needs: ['need of ' + workKey] }, desk(ref))
    assert.ok('ref' in made, JSON.stringify(made))
    return made.ref
  }
  /** One person reports the fault. Ann releases the words and says that `ref` has the work. */
  async function report(source: string, workKey: string, ref?: string, revision = 1) {
    const text = workKey + ' is stuck', steps = [{ workKey, needs: ['need of ' + workKey] }]
    const said = recordOutcomes({ project, source, revision, by: source, atMs: 60 + revision, text, pieces: [{ part: 'p', quote: text, kind: 'outcome', summary: 'It opens', check, steps }] }, intake)
    assert.ok(said.kind === 'saved')
    const [{ ref: outcome, version }] = said.outcomes
    assert.equal(releaseOutcome({ project, ref: outcome, version, by: 'ann', summary: 'It opens', check, steps }, intake).kind, 'released')
    assert.equal((await cover(outcome, version, ref)).kind, 'covered')
    return { ref: outcome, version, workKey }
  }
  const cover = (ref: string, version: number, at?: string) => coverOutcome({ project, ref, version, actor: 'ann' }, intake, desk(at))
  /** File the repair that is open now, at a new ticket or at one that exists, and save its key. */
  async function file(at?: string) {
    const key = openKey(read()), ref = await ticket(key, at)
    change(saved => { promise(saved).history.reserved = [...promise(saved).history.reserved, key] })
    return { key, ref }
  }
  const open = (key: string, work: string) => change(({ opened, explicit }) => { opened.set(key + work, explicit[work]) })

  const common = (saved: Saved, actor: string) => ({
    actor, nextRevision: 'q' + (saved.edits.size + 1), allowed: (queue: string) => queue === 'main' && saved.rights[actor], read: () => saved.queue,
    receipt: (id: string) => saved.edits.get(id), priorities: (_: string, works: readonly string[]) => works.map(work => saved.rows[work]),
  })
  function write(saved: Saved, [id, next, receipt]: Parameters<Edit['save']>) {
    Object.assign(saved.queue, next)
    saved.edits.set(id, receipt)
    for (const { work } of receipt.priority!.changes) Object.assign(saved.rows[work], { decision: next.revision, setter: receipt.actor })
  }
  /** The operator puts one item at this rank. */
  const move = (work: string, rank: number) => {
    const { queue: { revision, order, holds, weights, weeklyBps }, rows } = read(), moved = order.filter(other => other !== work).toSpliced(rank, 0, work)
    const prior = Object.fromEntries(order.filter((other, i) => moved[i] !== other).map(other => [other, { generation: rows[other].generation, decision: rows[other].decision }]))
    const result = commitQueue({ queue: 'main', actor: 'ann', expected: revision, key: 'move ' + revision, preview: false, change: 'order', order: moved, holds, weights, weeklyBps, priority: { project, reason: 'Reviewed', prior } },
      { transact: (_, decide) => change(saved => decide({ ...common(saved, 'ann'), save(...edit) { write(saved, edit); saved.explicit[work] = edit[1].revision } })) })
    assert.ok(typeof result === 'object', String(result))
  }
  let looks = 0, ends = false
  const shared = (saved: Saved, actor: string): Parameters<Parameters<FiledWriter['transact']>[1]>[0] => ({
    ...common(saved, actor), grant: () => saved.rights[actor] ? 'g1' : undefined, effect: (_, key) => saved.effects.get(key) ?? null,
    saveRaise(effect, edit) { if (edit) write(saved, edit); saved.effects.set(effect.key, effect) },
    records() {
      looks++
      if (ends) saved.rights[actor] = false
      if (!saved.ledger) return
      return { ...saved.tracker, ledger: saved.ledger, complete: saved.complete, repairs: saved.repairs, access: saved.access[actor] }
    },
    items: () => saved.items,
    decision(work, key) {
      const atOpen = saved.opened.get(key + work)
      return atOpen === undefined ? undefined : { atOpen, explicit: saved.explicit[work], policy: saved.policy, maxPlaces: 1, reason: 'Restore the door' }
    },
  })
  return {
    read, change, enqueue, ticket, report, cover, file, open, move, tracker, looks: () => looks, endDuring() { ends = true }, order: () => read().queue.order,
    /** With `first` the host runs the decision on those facts and rolls back. Then comes `between`, and the decision runs again. With `lost` that is saved without a reply. */
    raise(request: FiledRaise, { lost = false, first, between }: { lost?: boolean, first?: (saved: Saved) => void, between?: () => void } = {}) {
      return raiseFiledRepair(request, { transact(_, decide) {
        const run = (saved: Saved) => decide(shared(saved, request.actor))
        if (first) assert.throws(() => change(saved => { first(saved); run(saved); throw Error('rolled back') }), /rolled back/)
        between?.()
        lose = lost
        return change(run)
      } })
    },
    /** Control: the caller before this example. It takes the item that somebody names. */
    raiseItem: (key: string, work: string, generation: string) => raiseRepair({ project, queue: 'main', actor: 'mia', key }, {
      transact: (_, decide) => change(saved => decide({ ...shared(saved, 'mia'), review: () => ({ project, queue: 'main', revision: saved.queue.revision, work, generation, atOpen: 'initial', explicit: 'initial',
        policy: 'allow', maxPlaces: 1, reason: 'Restore the door', repair: { state: 'open', key, confirmed: true } }) })) }),
    restart() { db.close(); db = new DatabaseSync(path) },
  }
}

/** Mia and Tim report the same fault. One repair is filed, and both reports are at its ticket. */
async function filed(t: TestContext, attached = false) {
  const w = host(t), { key, ref } = await w.file(attached ? await w.ticket('hinge') : undefined)
  const reports = [await w.report('mia', 'door-phone', ref), await w.report('tim', 'gate-touch', ref)], work = w.enqueue(ref)
  w.open(key, work)
  const request = (i = 0, now = key): FiledRaise => ({ project, queue: 'main', key: now, actor: ['mia', 'tim'][i], original: 'door', report: reports[i] })
  return { ...w, key, ref, work, reports, request, generation: w.read().tracker.tickets.get(ref)!.generation }
}
const applied = { outcome: 'applied' }, withheld = (why: string) => ({ outcome: 'withheld', why })

test('control: the item of the original ticket moves the wrong work and spends the one increase', async t => {
  const wrong = await filed(t), { key, work, generation } = wrong
  assert.deepEqual(wrong.order(), ['A', 'door', 'B', work])
  // Three ways to name the item. Only the last one is the repair.
  assert.deepEqual([wrong.raiseItem(key, work, '1'), wrong.order()], ['stale', ['A', 'door', 'B', work]])
  assert.deepEqual([wrong.raiseItem(key, 'door', '1'), wrong.order()], ['applied', ['door', 'A', 'B', work]])
  assert.deepEqual([wrong.raiseItem(key, work, generation), wrong.order()], ['applied', ['door', 'A', 'B', work]])
  const right = await filed(t)
  assert.deepEqual([right.raise(right.request()), right.order()], [applied, ['A', 'door', right.work, 'B']])
})

test('two reports from two logins raise the filed ticket once, also after a lost reply, and the original stays closed', async t => {
  for (const attached of [false, true]) {
    const w = await filed(t, attached), { tickets } = w.read().tracker, after = ['A', 'door', w.work, 'B']
    assert.deepEqual(w.raise(w.request(), { lost: true }), { outcome: 'unavailable' })
    w.restart()
    const once = w.read()
    assert.deepEqual(once.queue.order, after)
    for (const i of [1, 0, 1]) assert.deepEqual(w.raise(w.request(i)), applied)
    assert.deepEqual(w.read(), once)
    // Somebody puts it back. A retry tells the first answer and moves nothing.
    w.move(w.work, 3)
    assert.deepEqual([w.raise(w.request(1)), w.order()], [applied, ['A', 'door', 'B', w.work]])
    assert.deepEqual(w.read().tracker.tickets, tickets)
    assert.equal(tickets.get('T1')!.open, false)
  }
})

/** The check passes, and Tickets saves the proof. */
function prove(saved: Saved) {
  const row = promise(saved), answer = ask({ ...row, checks: passed(8, 60) })
  assert.ok(answer.state === 'restored')
  row.history = { ...row.history, restored: [{ earned: answer.earned, covers: answer.covers }] }
}
type World = Awaited<ReturnType<typeof filed>>
const ticketOf = (saved: Saved, { ref }: World) => saved.tracker.tickets.get(ref)!
const itemOf = (saved: Saved, { ref }: World) => saved.items.find(item => item.ref === ref)!
const reportOf = (saved: Saved, { reports }: World) => saved.ledger.outcomes.get(reports[0].ref)!.versions.at(-1)!
/** One thing that is missing, unsettled or contradictory, and the reason. */
const changes: [string, (saved: Saved, w: World) => void, string][] = [
  ['the records could not be read', saved => { saved.ledger = undefined! }, 'unavailable'],
  ['Intake was not read completely', saved => { saved.complete.ledger = false }, 'unavailable'],
  ['Tracker was not read completely', saved => { saved.complete.tracker = false }, 'unavailable'],
  ['the right in Intake is unknown', saved => { saved.access.mia = 'unknown' }, 'unavailable'],
  ['the actor may only read', saved => { saved.access.mia = 'history' }, 'denied'],
  ['nobody knows the promise', saved => { saved.repairs.clear() }, 'not filed'],
  ['the promise is of another project', saved => { promise(saved).history.original = { ...promise(saved).history.original, scope: 'other' } }, 'not filed'],
  ['the checks could not be read', saved => { promise(saved).checks = null }, 'unavailable'],
  ['the check passes, and nobody saved that yet', saved => { promise(saved).checks = passed(8, 60) }, 'restored'],
  ['the proof is saved', prove, 'settled'],
  ['the promise was replaced', saved => { promise(saved).links.steps = [{ ...step, status: 'replaced' }] }, 'ended'],
  ['the links are incomplete', saved => { promise(saved).links.complete = false }, 'unknown'],
  ['no failure has a time', saved => { Object.assign(promise(saved).history, { reserved: [], failures: [failed('mia', 8, null)] }) }, 'unresolved'],
  ['no repair was started', saved => { promise(saved).history.reserved = [] }, 'not filed'],
  ['the repair names no ticket', (saved, { key }) => { saved.tracker.keys.delete(JSON.stringify([project, key])) }, 'not filed'],
  ['the filed ticket is missing', (saved, { ref }) => { saved.tracker.tickets.delete(ref) }, 'not filed'],
  ['the repair names the original ticket', (saved, { key }) => { saved.tracker.keys.set(JSON.stringify([project, key]), 'T1') }, 'pending'],
  ['the report names no ticket', (saved, w) => { delete reportOf(saved, w).steps[0].ticket }, 'pending'],
  ['the link of the report is missing', saved => { saved.tracker.keys.delete(JSON.stringify([project, 'door-phone'])) }, 'not filed'],
  ['the link of the report leads to the original', saved => { saved.tracker.keys.set(JSON.stringify([project, 'door-phone']), 'T1') }, 'changed'],
  ['the report is not released', (saved, w) => { delete reportOf(saved, w).released }, 'pending'],
  ['the report was withdrawn', (saved, w) => { reportOf(saved, w).withdrawn = true }, 'changed'],
  ['the ticket does not name the report', (saved, w) => { ticketOf(saved, w).consumers = ['O1'] }, 'pending'],
  ['the ticket is closed', (saved, w) => { ticketOf(saved, w).open = false }, 'changed'],
  ['the ticket was reopened, and the queue does not know it', (saved, w) => { ticketOf(saved, w).generation = 'next' }, 'other generation'],
  ['the queue has no item of it', (saved, { ref }) => { saved.items = saved.items.filter(item => item.ref !== ref) }, 'not in the queue'],
  ['its item is of another project', (saved, w) => { itemOf(saved, w).scope = 'other' }, 'not in the queue'],
  ['two items name it', (saved, { ref, generation }) => { saved.items.push({ work: 'door', scope: project, ref, generation }) }, 'more than one item'],
  ['the queue could not be read', saved => { saved.queue = undefined! }, 'unavailable'],
  ['the items could not be read', saved => { saved.items = undefined! }, 'unavailable'],
  ['nobody knows the decision when it was filed', saved => { saved.opened.clear() }, 'unavailable'],
]

test('one missing, unsettled or contradictory fact withholds the increase and leaves everything as it was', async t => {
  const w = await filed(t), good = w.read()
  for (const [name, apply, why] of changes) {
    w.change(saved => { Object.assign(saved, structuredClone(good)); apply(saved, w) })
    const before = w.read()
    assert.notDeepEqual(before, good, name)
    assert.deepEqual(w.raise(w.request()), withheld(why), name)
    assert.deepEqual(w.read(), before, name)
  }
  // Nothing was spent.
  w.change(saved => { Object.assign(saved, good) })
  assert.deepEqual([w.raise(w.request()), w.order()], [applied, ['A', 'door', w.work, 'B']])
})

test('a new generation is raised once its queue row and priority row know it', async t => {
  const w = await filed(t)
  w.change(saved => { ticketOf(saved, w).generation = itemOf(saved, w).generation = 'next' })
  assert.deepEqual([w.raise(w.request()), w.order()], [{ outcome: 'stale' }, ['A', 'door', 'B', w.work]])
  w.change(saved => { saved.rows[w.work].generation = 'next' })
  assert.deepEqual([w.raise(w.request()), w.order()], [applied, ['A', 'door', w.work, 'B']])
})

test('a failure after the recovery needs its own ticket, and the old report raises nothing for it', async t => {
  for (const before of [false, true]) {
    const w = await filed(t)
    if (before) assert.deepEqual(w.raise(w.request()), applied)
    w.change(prove)
    w.change(saved => { promise(saved).history.failures = [...promise(saved).history.failures, failed('eve', 9, 90)] })
    const again = openKey(w.read()), order = w.order()
    assert.notEqual(again, w.key)
    // The finished repair keeps its answer. If it was never raised, it never will be.
    assert.deepEqual(w.raise(w.request()), before ? applied : withheld('other repair'))
    assert.deepEqual(w.raise(w.request(0, again)), withheld('not filed'))
    const next = await w.file(), work = w.enqueue(next.ref)
    assert.notEqual(next.ref, w.ref)
    w.open(next.key, work)
    // The old report is still at the old ticket.
    assert.deepEqual([w.raise(w.request(0, again)), w.order()], [withheld('pending'), [...order, work]])
    const report = await w.report('eve', 'door-again', next.ref), request = { ...w.request(1, again), report }
    for (let i = 0; i < 2; i++) assert.deepEqual([w.raise(request), w.order()], [applied, [...order.slice(0, 3), work, order[3]]])
  }
})

test('a decision about the filed item stands, one about the original or a neighbour does not count, and a hold waits', async t => {
  for (const [name, rank, outcome, after] of [['filed', 1, 'superseded', ['A', 'filed', 'door', 'B']], ['door', 0, 'applied', ['door', 'A', 'filed', 'B']], ['B', 0, 'applied', ['B', 'A', 'filed', 'door']]] as const) {
    const w = await filed(t), named = (work: string) => work === 'filed' ? w.work : work
    w.move(named(name), rank)
    for (let i = 0; i < 2; i++) assert.deepEqual([w.raise(w.request(i)), w.order()], [{ outcome }, after.map(named)], name)
  }
  const w = await filed(t)
  w.change(saved => { saved.policy = 'hold' })
  assert.deepEqual([w.raise(w.request()), w.order()], [{ outcome: 'held' }, ['A', 'door', 'B', w.work]])
  w.change(saved => { saved.policy = 'allow' })
  assert.deepEqual([w.raise(w.request()), w.order()], [applied, ['A', 'door', w.work, 'B']])
})

test('a report that moved to other work no longer speaks for the repair, and the other report still does', async t => {
  const w = await filed(t), moved = await w.report('mia', 'wall', undefined, 2)
  const { outcomes } = w.read().ledger
  assert.notEqual(outcomes.get(moved.ref)!.versions[1].steps[0].ticket, w.ref)
  // The old ticket looks as before. Only Intake and the link of the new step show the move.
  assert.ok(ticketOf(w.read(), w).consumers.includes(moved.ref))
  assert.deepEqual(w.raise(w.request()), withheld('changed'))
  assert.deepEqual(w.raise({ ...w.request(), report: moved }), withheld('pending'))
  assert.deepEqual([w.raise(w.request(1)), w.order()], [applied, ['A', 'door', w.work, 'B']])

  // An edit with another work key that stays at the filed ticket still counts, but only as it is now.
  const edited = await filed(t), now = await edited.report('mia', 'door-touch', edited.ref, 2)
  assert.deepEqual(edited.raise(edited.request()), withheld('changed'))
  assert.deepEqual([edited.raise({ ...edited.request(), report: now }), edited.order()], [applied, ['A', 'door', edited.work, 'B']])
})

test('while the filed ticket is merged into another one nothing is raised, and afterwards the survivor is', async t => {
  const w = await filed(t), survivor = await w.ticket('hinge'), work = w.enqueue(survivor), shelf = w.tracker.shelf(project)
  w.open(w.key, work)
  const revision = (ref: string) => w.read().tracker.tickets.get(ref)!.revision
  const transfer = { source: { ref: w.ref, revision: revision(w.ref) }, survivor: { ref: survivor, revision: revision(survivor), claim: null } }
  assert.equal(await transferContext(transfer, { ...shelf, close: async () => { throw Error('stopped') } }), 'interrupted')
  const copied = w.read()
  assert.deepEqual(w.raise(w.request()), withheld('being merged'))
  // A claim stops the merge, and nothing here shows that. An edit of one ticket ends the wait.
  const claimed = structuredClone(copied)
  claimed.tracker.claims.leases.set(w.ref, { holder: 'ben', generation: '1', expiresAtMs: 1000, scopes: [], children: new Map() })
  w.change(saved => { Object.assign(saved, claimed) })
  assert.equal(await transferContext(transfer, shelf), 'source is owned')
  assert.deepEqual(w.raise(w.request()), withheld('being merged'))
  w.change(saved => { Object.assign(saved, copied) })
  // After an edit or the end of the survivor, or for a merge of another ticket, nothing waits.
  const over: ((from: IntakeTicket, to: IntakeTicket) => void)[] = [from => { from.revision += ' edited' }, (_, to) => { to.revision += ' edited' }, (_, to) => { to.open = false },
    (_, to) => { to.copied!.transfer = to.copied!.transfer.replace(JSON.stringify(w.ref), '"T1"') }]
  for (const edit of over) {
    w.change(({ tracker: { tickets } }) => edit(tickets.get(w.ref)!, tickets.get(survivor)!))
    assert.notDeepEqual(w.read(), copied)
    assert.deepEqual([w.raise(w.request()), w.order()], [applied, ['A', 'door', w.work, 'B', work]])
    w.change(saved => { Object.assign(saved, copied) })
  }
  assert.equal(await transferContext(transfer, shelf), 'closed')
  // Intake still names the closed ticket until it is asked again.
  for (const i of [0, 1]) assert.deepEqual(w.raise(w.request(i)), withheld('pending'))
  assert.equal((await w.cover(w.reports[0].ref, 1, survivor)).kind, 'covered')
  assert.deepEqual([w.raise(w.request()), w.order()], [applied, ['A', 'door', 'B', work, w.work]])

  // Raised just before its merge, the repair has had its increase. The survivor stays where it is.
  const early = await filed(t), other = await early.ticket('hinge'), at = (ref: string) => ({ ref, revision: early.read().tracker.tickets.get(ref)!.revision })
  early.open(early.key, early.enqueue(other))
  assert.deepEqual(early.raise(early.request()), applied)
  const order = early.order()
  assert.equal(await transferContext({ source: at(early.ref), survivor: { ...at(other), claim: null } }, early.tracker.shelf(project)), 'closed')
  assert.equal((await early.cover(early.reports[0].ref, 1, other)).kind, 'covered')
  assert.deepEqual([early.raise(early.request()), early.order()], [applied, order])
})

test('a login that may not publish in Intake hears the same answer, whatever is true of the work', async t => {
  const w = await filed(t), good = w.read(), states: ((saved: Saved) => void)[] = [() => {}, prove, saved => { promise(saved).links.complete = false }, saved => { saved.repairs.clear() },
    saved => { saved.tracker.tickets.delete(w.ref) }, saved => { saved.items = [] }, saved => { saved.complete.tracker = false }]
  for (const [access, why] of [['history', 'denied'], ['denied', 'denied'], ['unknown', 'unavailable']] as const) for (const apply of states) {
    w.change(saved => { Object.assign(saved, structuredClone(good)); saved.access.mia = access; apply(saved) })
    const before = w.read()
    assert.deepEqual(w.raise(w.request()), withheld(why), access)
    assert.deepEqual(w.read(), before)
  }
})

test('a reason comes only from a run that was saved and answered', async t => {
  const w = await filed(t), before = w.read(), lacks = (saved: Saved) => { ticketOf(saved, w).consumers = [] }
  w.change(lacks)
  assert.deepEqual(w.raise(w.request(), { first: saved => { Object.assign(saved, structuredClone(before)) } }), withheld('pending'))
  // Without a reply the caller cannot know that nothing was saved.
  assert.deepEqual(w.raise(w.request(), { lost: true }), { outcome: 'unavailable' })
  assert.deepEqual([w.order(), w.read().effects.size], [before.queue.order, 0])
  w.change(saved => { Object.assign(saved, before) })
  // The first run finds a gap. The second one saves the increase, and its reply is lost.
  assert.deepEqual(w.raise(w.request(), { lost: true, first: lacks }), { outcome: 'unavailable' })
  assert.deepEqual([w.order(), w.raise(w.request())], [['A', 'door', w.work, 'B'], applied])

  // The last run finds the ticket, but not who set its priority. The reason of the first run does not explain that.
  w.change(saved => { Object.assign(saved, structuredClone(before)); saved.rows[w.work].setter = '' })
  assert.deepEqual(w.raise(w.request(), { first: lacks }), { outcome: 'unavailable' })

  // Tim gets the increase after Mia's first run, and her second one cannot begin.
  w.change(saved => { Object.assign(saved, structuredClone(before)) })
  assert.deepEqual(w.raise(w.request(), { first: lacks, between() { assert.deepEqual(w.raise(w.request(1)), applied); throw Error('busy') } }), { outcome: 'unavailable' })
  assert.deepEqual([w.order(), w.raise(w.request())], [['A', 'door', w.work, 'B'], applied])
})

test('a login without the right learns nothing, not even the reason', async t => {
  const w = await filed(t)
  w.change(saved => { saved.rights.mia = false })
  const before = w.read()
  assert.deepEqual([w.raise(w.request()), w.looks()], [{ outcome: 'denied' }, 0])
  assert.deepEqual(w.read(), before)
  assert.deepEqual([w.raise(w.request(1)), w.looks()], [applied, 1])
  assert.deepEqual([w.raise(w.request()), w.looks()], [{ outcome: 'denied' }, 1])
  // The right ends while the records are read.
  for (const key of [w.key, 'another repair']) {
    const late = await filed(t)
    late.endDuring()
    assert.deepEqual([late.raise({ ...late.request(), key }), late.looks(), late.order()], [{ outcome: 'denied' }, 1, ['A', 'door', 'B', late.work]])
  }
})
