// The creator changes a provisional choice, and nobody hears of it. The next check must find it, and its link must reach the right person.
// It must also find a reminder route that was lost or came back, and another reminder time.
// Real: Request, Inbox, takeCase, runCheck, auditChecks and two SQLite files. Simulated: the people, their rights, the clock, the follow-up facts and the stops.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { takeCase, type Assignment } from '../../attention-inbox/src/assignment.ts'
import type { CaseLink } from '../../attention-inbox/src/inbox.ts'
import { request, type Project, type Question } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { listWaits, type FollowUp, type Wait } from '../../request/request-service/waits.ts'
import { auditChecks, runCheck, type AuditState, type AuditStore, type CheckPromise, type Reading } from '../audit.ts'
import { windowStart } from '../plan.ts'
import { readRequestSource, requestCheck, type Audience, type RequestHost, type RequestPart, type RequestView } from './request-source.mts'

const HOUR = 3_600_000, DAY = 24 * HOUR, MONDAY = Date.UTC(2026, 11, 21), check = 'open requests'
const coordinator: Audience = { project: 'game', actor: 'coordinator', parts: ['changes'] }
const author: Audience = { project: 'game', actor: 'author', parts: ['revisions'] }
const creator: Audience = { project: 'game', actor: 'creator', parts: ['requests'] }
const everyone = [coordinator, author, creator]

const promise: CheckPromise = { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: ['requests'] }
type Bound = NonNullable<ReturnType<typeof requestCheck>>
function bind(audience: Audience, registration = 'daily-v1') {
  const bound = requestCheck(audience, registration)
  assert.ok(bound)
  return bound
}

type Saved = { requests: Project, routes: Map<string, Assignment> }
const layout = (request_id: string, revision = 1): Question => ({ request_id, revision, key: request_id + revision, question: 'Which layout?', options: ['compact', 'wide', 'none'],
  evidenceHash: 'shot-' + revision, responder: { user: 'creator' }, blocking: false, provisionalOption: 'compact' })
const gate = (request_id: string, revision = 1): Question => ({ request_id, revision, key: request_id + revision, question: 'Is the mock fine?', options: ['approve', 'revise'],
  evidenceHash: 'mock', responder: { user: 'creator', executor: 'deputy' }, blocking: true, requiredEffect: { step: 'build', reason: 'Wait for the mock' } })

/** One file with the Requests and assignments of every project, and one with the audit. Only the files are left after a restart. */
class Desk {
  ms = MONDAY + HOUR; reads = 0; lose: 'before' | 'after' | '' = ''; notices: string[] = []
  rights: Record<RequestPart, Set<string>> = { changes: new Set(['coordinator', 'second']), revisions: new Set(['author', 'helper']), requests: new Set(['creator']) }
  signer: RequestView['signer']
  followUp: FollowUp | undefined = { kind: 'routine', route: 'reachable', remindAtMs: null }
  /** Other facts for one Request. */
  own: Record<string, FollowUp> = {}
  files: DatabaseSync[]
  constructor(dir: string) {
    this.files = ['requests', 'audit'].map(name => new DatabaseSync(join(dir, name + '.sqlite')))
    for (const db of this.files) db.exec('CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, state BLOB NOT NULL) STRICT')
  }
  close() { for (const db of this.files) db.close() }
  change<S, T>(file: number, id: string, first: S, edit: (state: S) => T): T {
    const db = this.files[file]
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT state FROM saved WHERE id = ?').get(id), state: S = row ? deserialize(row.state as Uint8Array) : first, answer = edit(state)
      db.prepare('REPLACE INTO saved VALUES (?, ?)').run(id, serialize(state))
      db.exec('COMMIT')
      return answer
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  edit<T>(edit: (state: Saved) => T, project = 'game') {
    return this.change<Saved, T>(0, project, { requests: { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }, routes: new Map() }, edit)
  }
  open(question: Question, project = 'game') {
    const receipt = this.edit(({ requests }) => request.open({ project, transact: (_, run) => run(requests, 'author', this.ms) }, question), project)
    assert.ok(typeof receipt === 'object', String(receipt))
  }
  /** The creator answers, and every notice is lost. */
  answer(request_id: string, choice: string, revision = 1, project = 'game') {
    const command = this.edit(({ requests }) => answers.respond({ project, transact: (_, run) => run(requests, { kind: 'user', id: 'creator' }) },
      { request_id, revision, choice, key: request_id + revision }), project)
    assert.ok(typeof command === 'object', String(command))
    this.edit(({ requests }) => requests.notifications.clear(), project)
  }
  host: RequestHost = { transact: (project, actor, read) => this.edit(({ requests, routes }) => read({ project, actor, nowMs: this.ms, requests, routes, signer: this.signer,
    followUps: new Map([...requests.history].flatMap(([id, rows]) => { const facts = this.own[id] ?? this.followUp; return facts ? [[rows.at(-1)!.receipt.receipt, facts]] : [] })),
    allowed: (login, part) => this.rights[part].has(login) }), project) }
  read(audience: Audience) { return readRequestSource(audience, this.host) }
  links(audience: Audience) {
    const { links } = this.read(audience)
    assert.ok(links !== 'denied' && !links.gaps.length, JSON.stringify(links))
    return links.rows.map(({ link }) => link)
  }
  /** As in the installed cases: the facts are read again under the lock that saves the assignment. */
  take(actor: string, link: CaseLink, key = actor, reassign?: { handler: string, receipt: string }) {
    const { project, source } = link
    assert.ok(source === 'changes' || source === 'revisions')
    return takeCase({ link, key, ...(reassign && { reassign }) }, { notify: ({ handler }) => this.notices.push(handler), transact: (_, decide) => this.edit(({ requests, routes }) => {
      const page = request[source]({ project, transact: (_, run) => run(requests, actor, this.ms) }, { limit: 100 })
      if (typeof page === 'string' || !page.coverage.complete || page.next) return 'unavailable'
      const live = page.items.find(({ reference }) => reference === link.object)
      return decide(routes, { actor: actor, allowed: login => this.rights[source].has(login) || login === 'operator', canReassign: actor === 'operator',
        current: { ...link, open: !!live, revision: live?.revision ?? link.revision, ...(live && 'author' in live && { author: live.author }) } })
    }, project) })
  }
  /** Save a check in the journal of the project, beside the ones that it has. */
  register(name: string, change: Partial<CheckPromise> = {}, project = 'game') {
    this.change<AuditState, void>(1, project, { checks: new Map() }, ({ checks }) => { checks.set(name, { ...promise, ...change, runs: [], looks: new Map(), clockMs: 0 }) })
  }
  store(caller: string): AuditStore {
    return { transact: (project, decide) => {
      const saves = caller === 'timer' && this.reads > 0
      if (saves && this.lose === 'before') throw Error('stopped')
      const answer = this.change<AuditState, ReturnType<typeof decide>>(1, project, { checks: new Map([[check, { ...promise, runs: [], looks: new Map(), clockMs: 0 }]]) }, state =>
        decide(state, { ms: this.ms, access: caller === 'timer' ? 'write' : 'read', caller, grant: '1', independent: caller === 'watcher' }))
      if (saves && this.lose === 'after') throw Error('lost reply')
      return answer
    } }
  }
  async run(run: string, audience = coordinator, source = (): Reading => this.read(audience).reading, name = check) {
    const { project } = audience
    const answer = await runCheck({ project, check: name, windowUtcMs: windowStart('daily', this.ms), run }, this.store('timer'), async () => { this.reads++; return [source()] })
    assert.ok('receipt' in answer, answer.kind)
    return [answer.kind, answer.receipt.result, answer.receipt.found]
  }
  /** One run of a bound check. */
  view(bound: Bound, run = 'wake') { return this.run(run, bound, () => bound.read(this.host).reading, bound.check) }
  days(project = 'game', name = check) {
    const audit = auditChecks({ project, check: name }, this.store('watcher'))
    assert.ok(audit.kind === 'audit')
    return audit.windows.map(({ result }) => result)
  }
}
function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'request-source-')), desks: Desk[] = []
  t.after(() => { for (const desk of desks) desk.close(); rmSync(dir, { recursive: true, force: true }) })
  /** A new process over the same files. */
  return (day = 0) => { const desk = new Desk(dir); desk.ms += day * DAY; desks.push(desk); return desk }
}
/** The waits of the creator, straight from Request. */
function waitsOf(desk: Desk) {
  const waits = listWaits({ transact: (_, run) => desk.host.transact('game', 'creator', ({ nowMs, requests, followUps }) => run({ project: 'game', user: 'creator', nowMs, requests, followUps })) })
  assert.ok(typeof waits === 'object' && waits.complete)
  return waits.items
}
const items = (desk: Desk, audience: Audience) => desk.read(audience).reading.items?.length ?? null

test('after a lost notice and a missed day the changed answer shows once and links to the coordinator, and Tuesday stays missed', async t => {
  const restart = start(t), control = start(t)
  // Control: the same week with only the waits of the creator.
  const waitsOnly = (desk: Desk) => (): Reading => ({ project: 'game', name: 'requests', readMs: desk.ms,
    items: waitsOf(desk).map(({ object, revision }) => ({ id: object, digest: String(revision), by: 'request-service' })) })
  const week: [typeof restart, (desk: Desk) => (() => Reading) | undefined, unknown[][], string][] = [
    [restart, () => undefined, [['saved', 'unchanged', 0], ['saved', 'changed', 1], ['saved', 'unchanged', 1]], 'unchanged missed changed unchanged'],
    [control, waitsOnly, [['saved', 'unchanged', 0], ['saved', 'unchanged', 0], ['saved', 'unchanged', 0]], 'unchanged missed unchanged unchanged'],
  ]
  for (const [process, source, found, days] of week) {
    const monday = process()
    monday.open(layout('grid'))
    assert.deepEqual(await monday.run('monday', coordinator, source(monday)), found[0])
    monday.answer('grid', 'wide')
    for (const [i, day] of [2, 3].entries()) {
      const desk = process(day)
      assert.deepEqual(await desk.run('day ' + day, coordinator, source(desk)), found[i + 1])
    }
    assert.equal(process(4).days().join(' '), days)
  }
  // The earlier readers see nothing to do, and only the coordinator gets the link, at the revision of the Request.
  const desk = restart(3), { requests } = desk.edit(state => state)
  const page = request.list({ transact: (_, run) => run(requests, 'creator', 1) }, { limit: 10 })
  assert.ok(typeof page === 'object')
  assert.deepEqual([page.items, desk.links(author), desk.links(creator)], [[], [], []])
  const changes = request.changes({ project: 'game', transact: (_, run) => run(requests, 'coordinator', 1) }, { limit: 10 })
  assert.ok(typeof changes === 'object')
  assert.deepEqual(desk.links(coordinator), [{ project: 'game', source: 'changes', object: changes.items[0].reference, revision: 1 }])
})

test('a stop around the save and a replay give one receipt after a restart', async t => {
  for (const [lose, again] of [['before', 'saved'], ['after', 'already saved']] as const) {
    const restart = start(t), first = restart()
    first.open(layout('grid'))
    first.answer('grid', 'wide')
    first.lose = lose
    await assert.rejects(first.run('wake'), /stopped|lost reply/)
    const next = restart(), links = next.links(coordinator)
    assert.deepEqual([await next.run('wake'), next.reads], [[again, 'changed', 1], lose === 'before' ? 1 : 0])
    // A later change does not alter the saved receipt, and the replay reads nothing.
    next.open(layout('door'))
    next.answer('door', 'wide')
    const last = restart()
    for (const name of ['wake', 'another wake']) assert.deepEqual(await last.run(name), ['already saved', 'changed', 1])
    assert.deepEqual([last.reads, last.links(coordinator).length, last.links(coordinator).some(({ object }) => object === links[0].object)], [0, 2, true])
  }
})

test('a changed answer, revision work and a wait each reach only their own person', t => {
  const desk = start(t)()
  desk.open(layout('grid'))
  desk.open(gate('mock'))
  desk.open(gate('map'))
  desk.answer('grid', 'wide')
  desk.answer('mock', 'revise')
  assert.deepEqual(everyone.map(audience => desk.links(audience).map(({ source, revision }) => [source, revision])), [[['changes', 1]], [['revisions', 1]], [['requests', 1]]])
  assert.equal(desk.links(creator)[0].object, 'map')
  // One person with two parts keeps both apart. A part without a right is no empty list.
  const both: Audience = { ...coordinator, parts: ['changes', 'revisions'] }
  const { links } = desk.read(both)
  assert.ok(links !== 'denied')
  assert.deepEqual([links.rows.map(({ link }) => link), links.gaps, items(desk, both)], [desk.links(coordinator), [{ kind: 'source', project: 'game', source: 'revisions' }], null])
  desk.rights.revisions.add('coordinator')
  assert.deepEqual([desk.links(both), items(desk, both)], [desk.links(coordinator), 1])
  // The work of the author is not for another worker.
  assert.deepEqual([desk.links({ ...author, actor: 'helper' }), items(desk, { ...author, actor: 'helper' })], [[], 0])
  for (const { actor, parts } of everyone) {
    desk.rights[parts[0]].delete(actor)
    assert.deepEqual([desk.read({ project: 'game', actor, parts }).links, items(desk, { project: 'game', actor, parts })], ['denied', null])
  }
})

test('revision work that its reader refuses is a gap, also if the right is there a moment later', t => {
  const desk = start(t)(), broken = '\ud800'
  desk.open(gate('mock'))
  desk.answer('mock', 'revise')
  desk.rights.revisions.add(broken)
  let asked = 0
  const late: RequestHost = { transact: (project, actor, read) => desk.host.transact(project, actor, view => read({ ...view, allowed: () => asked++ > 0 })) }
  for (const [audience, host] of [[author, late], [{ ...author, actor: broken }, desk.host]] as const) {
    const { links, reading } = readRequestSource(audience, host)
    assert.deepEqual([links, reading.items], [{ rows: [], gaps: [{ kind: 'source', project: 'game', source: 'revisions' }] }, null])
  }
})

test('a link is taken once with fresh facts, also after a lost reply, and the read takes nothing', t => {
  const restart = start(t), desk = restart()
  desk.open(layout('grid'))
  desk.answer('grid', 'wide')
  const [old] = desk.links(coordinator)
  assert.equal(desk.edit(({ routes }) => routes.size), 0)
  const taken = desk.take('coordinator', old), next = restart()
  assert.ok(typeof taken === 'object')
  assert.deepEqual([next.take('coordinator', old), next.take('second', old), next.edit(({ routes }) => routes.size)], [taken, 'taken', 1])
  assert.deepEqual([desk.notices, next.notices], [['coordinator'], []])
  // An assignment finishes nothing, so the link stays.
  assert.deepEqual(next.links(coordinator), [old])
  // The link from before a new question is stale for everyone, and the new answer is another case.
  next.open(layout('grid', 2))
  assert.deepEqual([next.links(coordinator), next.take('coordinator', old), next.take('second', old)], [[], 'stale', 'stale'])
  next.answer('grid', 'wide', 2)
  const [fresh] = next.links(coordinator)
  assert.deepEqual([fresh.revision, fresh.object !== old.object, next.take('second', fresh) !== 'taken', next.take('coordinator', fresh)], [2, true, true, 'taken'])
})

test('after a reassignment only the new handler has the revision work', async t => {
  const desk = start(t)(), helper = { ...author, actor: 'helper' }
  desk.open(gate('mock'))
  desk.answer('mock', 'revise')
  const [link] = desk.links(author), taken = desk.take('author', link)
  assert.ok(typeof taken === 'object')
  assert.deepEqual(await desk.run('monday', helper), ['saved', 'unchanged', 0])
  assert.ok(typeof desk.take('operator', link, 'move', { handler: 'helper', receipt: taken.receipt }) === 'object')
  assert.deepEqual([desk.links(author), desk.links(helper), desk.notices], [[], [link], ['author', 'helper']])
  desk.ms += DAY
  assert.deepEqual(await desk.run('tuesday', helper), ['saved', 'changed', 1])
  // The handler loses the right. Then nobody can say that no work is open.
  desk.rights.revisions.delete('helper')
  assert.deepEqual([items(desk, author), items(desk, helper)], [null, null])
})

test('the same number of other entries is a change', async t => {
  const desk = start(t)(), at = async (name: string) => { desk.ms += DAY; return desk.run(name) }
  desk.open(layout('grid'))
  desk.answer('grid', 'wide')
  await desk.run('monday')
  desk.open(layout('grid', 2))
  desk.answer('grid', 'wide', 2)
  assert.deepEqual(await at('the same choice for the next revision'), ['saved', 'changed', 1])
  desk.open(layout('grid', 3))
  desk.open(layout('door'))
  desk.answer('door', 'wide')
  assert.deepEqual([await at('another Request'), await at('nothing')], [['saved', 'changed', 1], ['saved', 'unchanged', 1]])
  // The list is empty again. That is a change too, and then nothing more.
  desk.open(layout('door', 2))
  assert.deepEqual([await at('empty'), await at('still empty')], [['saved', 'changed', 0], ['saved', 'unchanged', 0]])
})

test('the same Request in another project stays there', async t => {
  const desk = start(t)(), other = { ...coordinator, project: 'other' }
  for (const project of ['game', 'other']) desk.open(layout('grid'), project)
  desk.answer('grid', 'wide')
  assert.deepEqual([desk.links(coordinator).length, desk.links(other)], [1, []])
  assert.deepEqual([await desk.run('wake'), await desk.run('wake', other)], [['saved', 'changed', 1], ['saved', 'unchanged', 0]])
  desk.answer('grid', 'wide', 1, 'other')
  assert.notEqual(desk.links(other)[0].object, desk.links(coordinator)[0].object)
  // A host that gives the view of another project or person proves nothing.
  for (const wrong of [{ project: 'other' }, { actor: 'second' }]) {
    const host: RequestHost = { transact: (project, actor, read) => desk.host.transact(project, actor, view => read({ ...view, ...wrong })) }
    const { links, reading } = readRequestSource(coordinator, host)
    assert.deepEqual([links, reading.items], [{ rows: [], gaps: [{ kind: 'source', project: 'game', source: 'changes' }] }, null])
  }
})

const damages: [string, (view: RequestView) => void][] = [
  ['a page is missing', ({ requests }) => { requests.gaps.push('page 2') }],
  ['a changed answer is lost', ({ requests }) => { delete requests.history.get('door')![0].command }],
  ['a changed answer was never offered', ({ requests }) => { requests.history.get('door')![0].command!.choice = 'huge' }],
  ['a blocking answer was never offered', ({ requests }) => { requests.history.get('mock')![0].command!.choice = 'huge' }],
  ['a blocking answer is lost', ({ requests }) => { delete requests.history.get('mock')![0].command }],
  ['the history of a Request is lost', ({ requests }) => { requests.history.delete('door') }],
]
test('a part that is missing or damaged is a gap for everyone and never an empty list', async t => {
  for (const [name, damage] of damages) {
    const restart = start(t), desk = restart()
    for (const id of ['grid', 'door']) { desk.open(layout(id)); desk.answer(id, 'wide') }
    desk.open(gate('mock'))
    desk.answer('mock', 'approve')
    assert.deepEqual(everyone.map(audience => items(desk, audience)), [2, 0, 0])
    await desk.run('before')
    desk.edit(state => damage(state as RequestView))
    for (const audience of everyone) {
      const { links } = desk.read(audience)
      assert.ok(links !== 'denied')
      assert.deepEqual([links.gaps, items(desk, audience)], [[{ kind: 'source', project: 'game', source: audience.parts[0] }], null], name + ', ' + audience.actor)
      // What is still certain keeps its link.
      if (audience === coordinator) assert.ok(links.rows.length, name)
    }
    desk.ms += DAY
    assert.deepEqual(await desk.run('after'), ['saved', 'incomplete', undefined], name)
  }
})

test('a wait without its follow-up facts stays visible as a gap, and a host that cannot read is no empty list', async t => {
  const desk = start(t)()
  desk.open(gate('map'))
  assert.deepEqual([desk.links(creator).length, items(desk, creator)], [1, 1])
  desk.followUp = undefined
  const { links } = desk.read(creator)
  assert.ok(links !== 'denied')
  assert.deepEqual([links.rows.length, links.gaps.length, items(desk, creator)], [1, 1, null])
  const hosts: [RequestHost['transact'], unknown][] = [[() => 'unavailable', 1], [() => { throw Error('offline') }, 1], [() => 'forbidden', 'denied']]
  for (const [transact, gaps] of hosts) {
    const { links, reading } = readRequestSource(creator, { transact })
    assert.deepEqual([links === 'denied' ? links : links.gaps.length, reading.items], [gaps, null])
  }
  assert.deepEqual([desk.read({ ...creator, parts: [] }).links, items(desk, { ...creator, parts: [] })], ['denied', null])
  // A change of the reason is news, and the time alone is not.
  desk.followUp = { kind: 'routine', route: 'reachable', remindAtMs: desk.ms + 1 }
  await desk.run('monday', creator)
  desk.ms += DAY
  assert.deepEqual(await desk.run('tuesday', creator), ['saved', 'unchanged', 1])
  desk.ms += DAY
  desk.followUp = { ...desk.followUp, kind: 'hold' }
  assert.deepEqual(await desk.run('wednesday', creator), ['saved', 'changed', 1])
})

test('a wait that is asked again, a second wait and a permission that now covers one are changes', async t => {
  const desk = start(t)(), at = async () => { desk.ms += DAY; return desk.run('day ' + desk.ms, creator) }
  desk.open(gate('map'))
  await desk.run('monday', creator)
  desk.ms += HOUR
  const { links } = desk.read(creator)
  assert.ok(links !== 'denied')
  assert.deepEqual(links.rows, [{ link: { project: 'game', source: 'requests', object: 'map', revision: 1 }, ageMs: HOUR }])
  desk.open(gate('map', 2))
  assert.deepEqual([await at(), desk.links(creator)[0].revision], [['saved', 'changed', 1], 2])
  const { receipt: { receipt: opening }, optionsHash } = desk.edit(({ requests }) => requests.history.get('map')![1])
  desk.followUp = { kind: 'routine', route: 'reachable', remindAtMs: null, instruction: { kind: 'standing', id: 'rule', executor: 'deputy', project: 'game', user: 'creator',
    object: 'map', revision: 2, opening, step: 'build', evidenceHash: 'mock', optionsHash, choice: 'approve', expiresMs: MONDAY + 30 * DAY } }
  // Without the deputy the rule covers nothing.
  await at()
  desk.signer = { kind: 'executor', id: 'deputy', delegated: true }
  assert.deepEqual([await at(), await at()], [['saved', 'changed', 1], ['saved', 'unchanged', 1]])
  for (const id of ['mill', 'mine']) desk.open(gate(id))
  assert.deepEqual([await at(), desk.links(creator).map(({ object }) => object)], [['saved', 'changed', 3], ['map', 'mill', 'mine']])
})

/** What the owner of the reminders says. The check only reads it. */
const reminder = (route: FollowUp['route'], remindAtMs: number | null): FollowUp => ({ kind: 'routine', route, remindAtMs })

test('a reminder route that comes back after a missed day is a change, and so is a lost route or another time, but never the clock alone', async t => {
  const past = MONDAY, saturday = MONDAY + 5 * DAY
  // Each day is a new process over the same two files. On Saturday only the clock moves, and the reminder becomes due.
  const week: [number, FollowUp][] = [[0, reminder('unreachable', past)], [2, reminder('reachable', past)], [3, reminder('reachable', past)], [4, reminder('reachable', saturday)],
    [5, reminder('reachable', saturday)], [6, reminder('unreachable', saturday)], [7, reminder('unreachable', saturday)], [8, reminder('unknown', saturday)], [9, reminder('unknown', null)]]
  /** A control: the same waits with another comparison. */
  const other = (pick: (wait: Wait, nowMs: number) => unknown[]) => (desk: Desk) => (): Reading => ({ project: 'game', name: 'requests', readMs: desk.ms,
    items: waitsOf(desk).map(wait => ({ id: wait.object, digest: JSON.stringify(pick(wait, desk.ms)), by: 'request-service' })) })
  const comparisons: [string, (desk: Desk) => (() => Reading) | undefined, string][] = [
    ['this source', () => undefined, 'changed missed changed unchanged changed unchanged changed unchanged changed changed'],
    ['step and decision only', other(wait => [wait.step, wait.decision]), 'changed missed unchanged unchanged unchanged unchanged unchanged unchanged unchanged unchanged'],
    ['also the clock', other((wait, nowMs) => [wait.step, wait.decision, wait.route, wait.remindAtMs, nowMs]), 'changed missed changed changed changed changed changed changed changed changed'],
    // Saturday is the false one.
    ['also whether it is due', other(wait => [wait.step, wait.decision, wait.route, wait.remindAtMs, wait.reminderDue]), 'changed missed changed unchanged changed changed changed unchanged changed changed'],
  ]
  for (const [name, source, days] of comparisons) {
    const process = start(t), first = process()
    first.open(gate('map'))
    const before = first.edit(state => state), due: boolean[] = []
    for (const [day, followUp] of week) {
      const desk = process(day)
      desk.followUp = followUp
      due.push(waitsOf(desk)[0].reminderDue)
      const [kind, , found] = await desk.run('day ' + day, creator, source(desk))
      assert.deepEqual([kind, found, desk.reads], ['saved', 1, 1], name)
      // The saved Requests stay as they were. Nobody got a notice or the work.
      assert.deepEqual([desk.edit(state => state), desk.edit(({ routes }) => routes.size), desk.notices.length], [before, 0, 0])
    }
    assert.deepEqual(due, [false, true, true, false, true, false, false, false, false])
    assert.equal(process(10).days().join(' '), days, name)
  }
})

test('a retry of the run that found the route again reads nothing, also if the route is lost meanwhile', async t => {
  for (const [lose, again] of [['before', 'saved'], ['after', 'already saved']] as const) {
    const restart = start(t), monday = restart()
    monday.open(gate('map'))
    monday.followUp = reminder('unreachable', MONDAY)
    await monday.run('monday', creator)
    const wednesday = restart(2), next = restart(2), last = restart(2)
    wednesday.lose = lose
    await assert.rejects(wednesday.run('wednesday', creator), /stopped|lost reply/)
    assert.deepEqual([await next.run('wednesday', creator), next.reads], [[again, 'changed', 1], lose === 'before' ? 1 : 0])
    last.followUp = reminder('unreachable', MONDAY)
    for (const name of ['wednesday', 'another wake']) assert.deepEqual(await last.run(name, creator), ['already saved', 'changed', 1])
    assert.deepEqual([last.reads, restart(3).days().join(' ')], [0, 'changed missed changed'])
  }
})

test('a changed reminder keeps the same item, concerns only its own person, and an incomplete day in between hides nothing', async t => {
  const desk = start(t)(), all = () => everyone.map(audience => desk.read(audience).reading.items)
  desk.open(gate('map'))
  desk.open(layout('grid'))
  desk.answer('grid', 'wide')
  desk.followUp = reminder('unreachable', MONDAY)
  const [changes, revisions, [wait]] = all() as NonNullable<Reading['items']>[], link = desk.links(creator)
  await desk.run('monday', creator)
  desk.followUp = reminder('reachable', MONDAY)
  const after = all()
  assert.deepEqual([after[0], after[1], after[2]!.map(({ id, by }) => ({ id, by })), desk.links(creator)], [changes, revisions, [{ id: wait.id, by: wait.by }], link])
  assert.notEqual(after[2]![0].digest, wait.digest)
  // Nobody can read the reminder on Tuesday. That is a gap, and Wednesday is compared with Monday.
  desk.ms += DAY
  desk.followUp = undefined
  assert.deepEqual(await desk.run('tuesday', creator), ['saved', 'incomplete', undefined])
  desk.ms += DAY
  desk.followUp = reminder('reachable', MONDAY)
  assert.deepEqual(await desk.run('wednesday', creator), ['saved', 'changed', 1])
})

test('each wait is compared with its own reminder, also when two of them swap', async t => {
  const desk = start(t)(), back = reminder('reachable', MONDAY), lost = reminder('unreachable', MONDAY), later = reminder('unreachable', MONDAY + DAY)
  for (const id of ['map', 'mill']) desk.open(gate(id))
  const days: [FollowUp, FollowUp, string][] = [[back, back, 'changed'], [back, lost, 'changed'], [back, lost, 'unchanged'], [lost, back, 'changed'], [lost, later, 'changed'], [later, lost, 'changed'], [back, lost, 'changed']]
  for (const [i, [map, mill, result]] of days.entries()) {
    desk.own = { map, mill }
    assert.deepEqual(await desk.run('day ' + i, creator), ['saved', result, 2], 'day ' + i)
    desk.ms += DAY
  }
})

test('two people with one check name share its first receipt, and with bound checks each gets its own answer in any order', async t => {
  const people = [bind(author), bind(coordinator)], shown = (desk: Desk) => people.map(bound => desk.links(bound).map(({ object, revision }) => [object, revision]))
  /** On Monday both have one item. Then the choice of the coordinator is replaced, the count stays, and nobody hears of it. */
  async function monday(process: () => Desk, run: (desk: Desk) => Promise<unknown>) {
    const desk = process()
    desk.open(gate('mock'))
    desk.answer('mock', 'revise')
    desk.open(layout('grid'))
    desk.answer('grid', 'wide')
    await run(desk)
    const before = shown(desk)
    desk.open(layout('grid', 2))
    desk.answer('grid', 'none', 2)
    return before
  }
  // Control: one name for both. Each person uses another run name, and the coordinator still gets the answer of the author.
  const shared = start(t), old = await monday(shared, desk => desk.run('author monday', author)), tuesday = shared(1)
  assert.deepEqual([await tuesday.run('author tuesday', author), tuesday.reads], [['saved', 'unchanged', 1], 1])
  assert.deepEqual([await tuesday.run('coordinator tuesday', coordinator), tuesday.reads], [['already saved', 'unchanged', 1], 1])
  assert.deepEqual([shown(tuesday)[0], shown(tuesday)[1].map(([, revision]) => revision)], [old[0], [2]])

  for (const order of [people, people.toReversed()]) {
    const process = start(t), before = await monday(process, async desk => {
      for (const { check } of people) desk.register(check)
      for (const bound of order) assert.deepEqual(await desk.view(bound), ['saved', 'changed', 1])
    })
    const desk = process(1), answers = new Map([[people[0], 'unchanged'], [people[1], 'changed']])
    for (const bound of order) assert.deepEqual(await desk.view(bound), ['saved', answers.get(bound), 1])
    assert.equal(desk.reads, 2)
    // Inbox shows the same: the work of the author as before, and the choice for the second revision.
    const [own, choice] = shown(desk)
    assert.deepEqual([own, choice.length, choice[0][1], choice[0][0] === before[1][0][0]], [before[0], 1, 2, false])
    // The names are found again after a restart. A retry and another run name read nothing.
    const again = process(1)
    for (const run of ['wake', 'another wake']) for (const { project, actor, parts } of order) {
      const bound = bind({ project, actor, parts })
      assert.deepEqual(await again.view(bound, run), ['already saved', actor === 'author' ? 'unchanged' : 'changed', 1])
    }
    assert.equal(again.reads, 0)
    assert.deepEqual(people.map(({ check }) => process(2).days('game', check).join(' ')), ['changed unchanged', 'changed changed'])
  }
})

test('two sets of parts of one person are two checks, and lost access or a lost route stays with its own check', async t => {
  const process = start(t), desk = process(), one = bind(coordinator), two = bind({ ...coordinator, parts: ['revisions', 'changes'] }), waits = bind(creator), all = [one, two, waits]
  desk.rights.revisions.add('coordinator')
  for (const { check } of all) desk.register(check)
  desk.open(layout('grid'))
  desk.answer('grid', 'wide')
  desk.open(gate('map'))
  const day = async (i: number, prepare: (next: Desk) => void = () => {}) => {
    const next = process(i), answers: unknown[] = []
    next.rights.revisions.add('coordinator')
    prepare(next)
    for (const bound of all) answers.push((await next.view(bound)).slice(1))
    assert.equal(next.reads, all.length)
    return answers
  }
  assert.deepEqual(await day(0), [['changed', 1], ['changed', 1], ['changed', 1]])
  assert.deepEqual(await day(1, next => next.rights.revisions.delete('coordinator')), [['unchanged', 1], ['incomplete', undefined], ['unchanged', 1]])
  assert.deepEqual(await day(2, next => { next.followUp = reminder('unreachable', null) }), [['unchanged', 1], ['unchanged', 1], ['changed', 1]])
  // The facts about the reminder are missing. That is a gap for the creator and never an empty list.
  assert.deepEqual(await day(3, next => { next.followUp = undefined }), [['unchanged', 1], ['unchanged', 1], ['incomplete', undefined]])
})

test('the name of a check covers every part of the reading and nothing else, and a reading that is not clear gets none', () => {
  const both: Audience = { ...coordinator, parts: ['changes', 'revisions'] }, base = bind(both)
  for (const parts of [['revisions', 'changes'], ['changes', 'revisions', 'changes']] as RequestPart[][]) assert.deepEqual([bind({ ...both, parts }).check, bind({ ...both, parts }).parts], [base.check, base.parts])
  // A saved check is found only by this exact name, so it must stay the same in later versions.
  assert.equal(bind(coordinator).check, 'requests-e889ee5e8edd62b469a0eded329355db95f84bc1f6215a74f058c5bd4c21e8e5')
  const others = [bind(both, 'daily-v2'), bind({ ...both, project: 'other' }), bind({ ...both, actor: 'second' }), bind(coordinator), bind({ ...both, parts: ['changes', 'revisions', 'requests'] })]
  assert.equal(new Set([base, ...others].map(({ check }) => check)).size, 6)
  // The same letters with another border between two fields are another reading.
  for (const [a, b] of [[{ project: 'a', actor: 'bc' }, { project: 'ab', actor: 'c' }], [{ project: 'a","b', actor: 'c' }, { project: 'a', actor: 'b","c' }]])
    assert.notEqual(bind({ ...both, ...a }).check, bind({ ...both, ...b }).check)
  assert.notEqual(bind({ ...both, project: 'bc' }, 'a').check, bind({ ...both, project: 'c' }, 'ab').check)
  // Nobody can put another name or another part on a binding.
  assert.deepEqual([Object.isFrozen(base), Object.isFrozen(base.parts)], [true, true])
  // The caller changes its own object later. The check still reads what its name says.
  const parts: RequestPart[] = ['changes'], changing = { ...coordinator, parts }, bound = bind(changing), asked: string[] = []
  parts.push('revisions')
  changing.actor = 'second'
  const { links } = bound.read({ transact: (project, actor) => { asked.push(project, actor); return 'unavailable' } })
  assert.ok(links !== 'denied')
  assert.deepEqual([bound.check, bound.parts, asked, links.gaps], [bind(coordinator).check, ['changes'], ['game', 'coordinator'], [{ kind: 'source', project: 'game', source: 'changes' }]])
  for (const blank of ['', ' ', '\ud800']) {
    assert.equal(requestCheck(coordinator, blank), undefined)
    for (const field of ['project', 'actor']) assert.equal(requestCheck({ ...coordinator, [field]: blank }, 'daily-v1'), undefined)
  }
  // A place that was never filled is no part, also beside a real one.
  const unfilled = new Array(1), mixed = new Array(2)
  mixed[1] = 'changes'
  for (const wrong of [[], ['incidents'], ['changes', 'other'], unfilled, mixed, ['changes', undefined], null, 'changes']) assert.equal(requestCheck({ ...coordinator, parts: wrong as never }, 'daily-v1'), undefined)
})

test('a shared check ends at a later window and keeps its history, and the bound checks begin there', async t => {
  const process = start(t), monday = process(), end = MONDAY + 2 * DAY, people = [bind(author), bind(coordinator)]
  monday.open(layout('grid'))
  monday.answer('grid', 'wide')
  monday.register(check)
  await monday.run('monday')
  const tuesday = process(1)
  tuesday.change<AuditState, void>(1, 'game', { checks: new Map() }, ({ checks }) => { checks.get(check)!.untilMs = end })
  for (const { check } of people) tuesday.register(check, { firstUtcMs: end })
  assert.deepEqual(await tuesday.run('tuesday'), ['saved', 'unchanged', 1])
  const wednesday = process(2)
  // The first run of a new check has nothing to compare with, so open work shows once more.
  for (const [i, found] of [['unchanged', 0], ['changed', 1]].entries()) assert.deepEqual(await wednesday.view(people[i]), ['saved', ...found])
  assert.deepEqual([check, ...people.map(({ check }) => check)].map(name => process(3).days('game', name).join(' ')), ['changed unchanged', 'unchanged', 'changed'])
})
