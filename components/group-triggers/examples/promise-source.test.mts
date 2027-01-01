// A promise that is corrected with the same work key must show once as a change, and a part that was not read must never look like "nothing open".
// Real: recoverPromise, decide, runCheck, auditChecks and a SQLite file for the audit. Simulated: the ticket facts, the pages, the permissions, the clock and the logins.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { auditChecks, runCheck, type AuditState, type AuditStore, type Reading } from '../audit.ts'
import { windowStart } from '../plan.ts'
import { readPromiseSource, type PromiseHost, type PromisePage } from './promise-source.mts'

const HOUR = 3_600_000, DAY = 24 * HOUR, MONDAY = Date.UTC(2026, 11, 21), project = 'game', check = 'open promises', actor = 'auditor'
type Ticket = PromisePage['tickets'][number]
type Promised = Ticket['promises'][number]

/** One interrupted ticket with one promise. */
function interrupted(ref: string, change: { generation?: string, version?: number } = {}): Ticket {
  const { generation = '1', version = 1 } = change, ticket = { scope: project, ref, generation }
  return {
    ...ticket, revision: 'r1', attempt: 'A', publishedHead: null, holds: {}, notifications: new Map(), receipts: new Map(),
    promises: [{ ...ticket, outcome: 'door', version, workKey: 'paint', attempt: 'A', claimGeneration: 'c1', recipient: 'creator', destination: 'inbox-1', status: 'active' }],
    report: { ...ticket, revision: 'r1', attempt: 'A', claimGeneration: 'c1', stop: 'interrupted', progress: null, branch: null },
    evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'stopped', ready: true, automatic: true, granted: true, competingOffer: false,
      labels: [], steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null },
  }
}

/** The owners of the tickets. Each page has one ticket. */
class Tickets implements PromiseHost {
  ms = MONDAY + HOUR; list = 'v1'; asked: string[] = []; notify = false; rows: Ticket[]
  constructor(...rows: Ticket[]) { this.rows = rows }
  async page(project: string, actor: string, cursor: string | null): Promise<PromisePage | null> {
    this.asked.push('page ' + (cursor ?? 'first'))
    const at = Number(cursor ?? 0)
    return { project, revision: this.list, readMs: this.ms, complete: true, tickets: this.rows.slice(at, at + 1), next: at + 1 < this.rows.length ? String(at + 1) : null }
  }
  async grant(asked: Parameters<PromiseHost['grant']>[0]): ReturnType<PromiseHost['grant']> {
    const row = this.rows.find(({ ref }) => ref === asked.ref)!
    const { recipient, destination } = row.promises[0]
    return { ...asked, recipient, destination, revision: row.revision, expiresAtMs: this.ms + HOUR, notify: this.notify }
  }
  async revision(): Promise<string | null> { return this.list }
  nowMs() { return this.ms }
}
const read = (tickets: Tickets) => readPromiseSource({ project, actor }, tickets)
async function items(tickets: Tickets) {
  const { items } = await read(tickets)
  assert.ok(items)
  return items
}

/** One process with the saved audit. Only the file is left after a restart. */
function open(file: string, tickets: Tickets, source: (tickets: Tickets) => Promise<Reading> = read) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL) STRICT')
  const first: AuditState = { checks: new Map([[check, { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: ['promises'], runs: [], looks: new Map(), clockMs: 0 }]]) }
  db.prepare('INSERT OR IGNORE INTO audit VALUES (1, ?)').run(serialize(first))
  const host = {
    reads: 0, lose: false, close: () => db.close(),
    store: (caller: string): AuditStore => ({ transact(_, decide) {
      db.exec('BEGIN IMMEDIATE')
      const state: AuditState = deserialize(db.prepare('SELECT state FROM audit').get()!.state as Uint8Array)
      const answer = decide(state, { ms: tickets.ms, access: caller === 'timer' ? 'write' : 'read', caller, grant: '1', independent: caller === 'watcher' })
      db.prepare('UPDATE audit SET state = ?').run(serialize(state))
      db.exec('COMMIT')
      // The save after the read is safe in the file, and its answer is not.
      if (host.lose && host.reads) throw Error('lost reply')
      return answer
    } }),
    async run(run: string) {
      const answer = await runCheck({ project, check, windowUtcMs: windowStart('daily', tickets.ms), run }, host.store('timer'), () => { host.reads++; return source(tickets).then(row => [row]) })
      assert.ok('receipt' in answer, answer.kind)
      return { kind: answer.kind, ...answer.receipt }
    },
    days() {
      const audit = auditChecks({ project, check }, host.store('watcher'))
      assert.ok(audit.kind === 'audit')
      return audit.windows.map(({ result }) => result)
    },
  }
  return host
}
function folder(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'promise-source-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return (name: string) => join(dir, name + '.sqlite')
}

/** Monday finds the promise, nobody runs Tuesday, the owners change something, and Wednesday and Thursday run again. */
async function week(file: string, tickets: Tickets, change: () => void, source?: typeof read) {
  const at = (day: number) => { tickets.ms = MONDAY + day * DAY + HOUR }
  const monday = open(file, tickets, source)
  const found = [(await monday.run('monday')).found]
  monday.close()
  change()
  at(2)
  const wednesday = open(file, tickets, source)
  found.push((await wednesday.run('wednesday')).found)
  at(3)
  found.push((await wednesday.run('thursday')).found)
  at(4)
  const days = wednesday.days()
  wednesday.close()
  return { days: days.join(' '), found }
}
const replace = (tickets: Tickets, ...rows: Ticket[]) => () => { tickets.rows = rows; tickets.list = 'v2' }
/** The earlier identity: only the outcome and the work key. */
const byWorkKey = async (tickets: Tickets): Promise<Reading> => {
  const seen = await read(tickets)
  return { ...seen, items: seen.items && tickets.rows.flatMap(({ promises }, i) => promises.map(({ outcome, workKey }) => ({ ...seen.items![i], id: JSON.stringify([outcome, workKey]) }))) }
}

test('a correction with the same work key shows once on Wednesday, and Tuesday stays missed', async t => {
  const file = folder(t), one = () => new Tickets(interrupted('T'))
  const changes: [string, (tickets: Tickets) => () => void, string, number[]][] = [
    ['version 2', tickets => replace(tickets, interrupted('T', { version: 2 })), 'changed missed changed unchanged', [1, 1, 1]],
    ['opened again', tickets => replace(tickets, interrupted('T', { generation: '2' })), 'changed missed changed unchanged', [1, 1, 1]],
    ['nothing', () => () => {}, 'changed missed unchanged unchanged', [1, 1, 1]],
    ['another equal promise', tickets => replace(tickets, interrupted('T'), interrupted('U')), 'changed missed changed unchanged', [1, 2, 2]],
    ['the last promise withdrawn', tickets => replace(tickets, { ...interrupted('T'), promises: [{ ...interrupted('T').promises[0], status: 'withdrawn' }] }), 'changed missed changed unchanged', [1, 0, 0]],
  ]
  for (const [name, change, days, found] of changes) {
    const tickets = one()
    assert.deepEqual(await week(file(name), tickets, change(tickets)), { days, found }, name)
  }
  // Control: the same week with the earlier identity misses the corrections and the second ticket.
  for (const [name, change] of changes.slice(0, 4)) {
    const tickets = one()
    assert.deepEqual(await week(file('control ' + name), tickets, change(tickets), byWorkKey), { days: 'changed missed unchanged unchanged', found: [1, 1, 1] }, name)
  }
})

test('a lost reply gives the first receipt again after a restart, without a second read', async t => {
  const file = folder(t)('lost'), tickets = new Tickets(interrupted('T')), before = open(file, tickets)
  before.lose = true
  await assert.rejects(before.run('wake'), /lost reply/)
  before.close()
  const asked = tickets.asked.length
  // The promise is corrected before the retry. The receipt is still about the first look.
  replace(tickets, interrupted('T', { version: 2 }))()
  tickets.ms += HOUR
  const after = open(file, tickets), again = await after.run('wake')
  assert.deepEqual([again.kind, again.result, again.found, again.savedMs], ['already saved', 'changed', 1, MONDAY + HOUR])
  assert.deepEqual([after.reads, tickets.asked.length], [0, asked])
  // The next day finds the correction.
  tickets.ms += DAY
  assert.equal((await after.run('tuesday')).result, 'changed')
  after.close()
})

test('two tickets with equal work keys and versions stay two items in any order', async () => {
  const both = await items(new Tickets(interrupted('T'), interrupted('U')))
  assert.equal(new Set(both.map(({ id }) => id)).size, 2)
  const sorted = (rows: typeof both) => rows.toSorted((a, b) => a.id < b.id ? -1 : 1)
  assert.deepEqual(sorted(await items(new Tickets(interrupted('U'), interrupted('T')))), sorted(both))
  // Each part of the identity counts alone. The rest of the promise and the reader's permission to notify do not.
  const [base] = await items(new Tickets(interrupted('T')))
  const changed = async (edit: (promise: Promised) => Partial<Promised>, attempt = 'A') => {
    const row = interrupted('T'), [promise] = row.promises, next = { ...promise, attempt, ...edit(promise) }
    const evidence = { ...row.evidence, steps: [{ ...row.evidence.steps[0], id: next.workKey }] }
    return (await items(new Tickets({ ...row, attempt, evidence, report: { ...row.report!, attempt }, promises: [next] })))[0]
  }
  for (const other of [await changed(() => ({ outcome: 'gate' })), await changed(() => ({ version: 2 })), await changed(() => ({ workKey: 'sand' })),
    await changed(() => ({}), 'B'), ...await items(new Tickets(interrupted('U'))), ...await items(new Tickets(interrupted('T', { generation: '2' })))]) assert.notEqual(other.id, base.id)
  assert.deepEqual(await changed(() => ({})), base)
  // Who is told, and under which claim, is no part of the promise.
  assert.deepEqual(await changed(() => ({ recipient: 'second', destination: 'inbox-2' })), base)
  const row = interrupted('T')
  assert.deepEqual(await items(new Tickets({ ...row, promises: [{ ...row.promises[0], claimGeneration: 'c2' }], report: { ...row.report!, claimGeneration: 'c2' } })), [base])
  // The same ticket, outcome and key in another project is another promise.
  const harbor = interrupted('T'), move = { scope: 'harbor' }
  const away = await readPromiseSource({ project: 'harbor', actor }, new Tickets({ ...harbor, ...move, promises: [{ ...harbor.promises[0], ...move }], report: { ...harbor.report!, ...move } }))
  assert.equal(away.items?.length, 1)
  assert.notEqual(away.items![0].id, base.id)
  const loud = new Tickets(interrupted('T'))
  loud.notify = true
  assert.deepEqual(await items(loud), [base])
  // New facts of the same promise change its digest only. The order of its pulls is no fact.
  const pulls = ['4', '5'].map(id => ({ id, head: 'h1', base: 'main', contribution: 'c', state: 'review' as const }))
  const pulled = async (prs: typeof pulls) => { const row = interrupted('T'); return items(new Tickets({ ...row, publishedHead: 'h1', evidence: { ...row.evidence, prs } })) }
  const [forth] = await pulled(pulls), [back] = await pulled(pulls.toReversed())
  assert.deepEqual([forth, forth.id, forth.digest === base.digest], [back, base.id, false])
  const torn = [pulls[0], { ...pulls[0], head: 'h2' }]
  assert.deepEqual(await pulled(torn), await pulled(torn.toReversed()))
  // Two pulls with one ID are not settled. Each of their fields still counts.
  for (const change of [{ head: 'h3' }, { base: 'next' }]) assert.notDeepEqual(await pulled(torn), await pulled([pulls[0], { ...torn[1], ...change }]))
  const named = torn.map(row => ({ ...row, id: '6' }))
  assert.notDeepEqual(await pulled(torn), await pulled(named))
  // Tickets sorts pulls by ID only, so the order of two with one ID must not pick its answer.
  const open = [found(), found({ revision: 'r2' })]
  assert.deepEqual(await items(new Tickets(waiting(open))), await items(new Tickets(waiting(open.toReversed()))))
  // The same closed ticket with another end is a change.
  const ends = await Promise.all((['noChange', 'cancelled'] as const).map(proof => items(new Tickets(done({ proof, prs: [] })))))
  assert.deepEqual([ends[0][0].id === ends[1][0].id, ends[0][0].digest === ends[1][0].digest], [true, false])
})

const gone = { ...interrupted('T').promises[0], status: 'withdrawn' as const }
const evidence = (change: Partial<Ticket['evidence']>, row = interrupted('T')): Ticket => ({ ...row, evidence: { ...row.evidence, ...change } })
const report = (change: Partial<NonNullable<Ticket['report']>>): Ticket => ({ ...interrupted('T'), report: { ...interrupted('T').report!, ...change } })
const pull = { id: '4', head: 'h1', base: 'main', contribution: 'c', state: 'review' } as const
const steps = [{ id: 'paint', prerequisiteCoverage: 'unavailable', prerequisites: [] }] as const

type Finding = NonNullable<Ticket['evidence']['prs'][number]['finding']>
const finding = (change: Partial<Finding> = {}): Finding => ({ revision: 'r1', head: 'h1', base: 'main', contribution: 'c', actionable: true, handled: false, step: 'paint', ...change })
const both = [interrupted('T').evidence.steps[0], { ...interrupted('T').evidence.steps[0], id: 'sound' }]
/** An attempt that waits at its pull. The ticket has a second step, without a promise. */
const waiting = (prs: Ticket['evidence']['prs'], change: Partial<Ticket['evidence']> = {}): Ticket =>
  ({ ...evidence({ attempt: 'waiting', owner: 'self', steps: both, prs, ...change }, report({ stop: null })), publishedHead: 'h1' })
/** The earlier digest: it knew only the ID, the head and the base of a pull. */
const byHead = (tickets: Tickets) => {
  const plain = new Tickets(...tickets.rows.map(row => ({ ...row, evidence: { ...row.evidence, prs: row.evidence.prs.map(({ finding: _, ...pull }) => ({ ...pull, state: 'checks' as const })) } })))
  return read(Object.assign(plain, { ms: tickets.ms, list: tickets.list }))
}
const checks = { ...pull, state: 'checks' } as const, found = (change?: Partial<Finding>) => ({ ...checks, finding: finding(change) }), second = { ...checks, id: '5' }

test('a new review or repair on the same head shows once on Wednesday after a missed Tuesday', async t => {
  const sound = (change: object) => ({ steps: [both[0], { ...both[1], ...change }] }), ready = { ...checks, state: 'readyForReview' } as const
  const file = folder(t), once = 'changed missed changed unchanged', quiet = 'changed missed unchanged unchanged'
  const changes: [string, Ticket, Ticket][] = [
    ['checks passed', waiting([checks]), waiting([ready])],
    ['a first finding', waiting([checks]), waiting([found()])],
    ['a second revision of the finding', waiting([found()]), waiting([found({ revision: 'r2' })])],
    ['a handled finding', waiting([found()]), waiting([found({ handled: true })])],
    ['a finding without a step', waiting([checks]), waiting([found({ step: undefined })])],
    ['a second revision without a step', waiting([found({ step: undefined })]), waiting([found({ step: undefined, revision: 'r2' })])],
    ['a finding with a step that is not listed', waiting([checks]), waiting([found({ step: 'pain' })])],
    ['a first finding behind the finding of another step', waiting([found({ step: 'sound' }), second]), waiting([found({ step: 'sound' }), { ...second, finding: finding() }])],
    ['a second revision behind the finding of another step', waiting([found({ step: 'sound' }), { ...second, finding: finding() }]), waiting([found({ step: 'sound' }), { ...second, finding: finding({ revision: 'r2' }) }])],
    ['a second finding after the first is handled', waiting([found(), { ...second, finding: finding() }]), waiting([found({ handled: true }), { ...second, finding: finding() }])],
    // The price of leaving out the finding of another step: Tickets itself would still wait for that repair.
    ['a ready pull with an open finding of another step', waiting([found({ step: 'sound' })]), waiting([{ ...found({ step: 'sound' }), state: 'readyForReview' }])],
    // Tickets then holds this repair back, so its decision for this promise did change.
    ['a pause of another step beside a finding without a step', waiting([found({ step: undefined })]), waiting([found({ step: undefined })], sound({ paused: 'wait' }))],
  ]
  for (const [name, before, after] of changes) {
    const tickets = new Tickets(before), control = new Tickets(before)
    assert.deepEqual(await week(file(name), tickets, replace(tickets, after)), { days: once, found: [1, 1, 1] }, name)
    assert.deepEqual(await week(file('control ' + name), control, replace(control, after), byHead), { days: quiet, found: [1, 1, 1] }, name)
  }
  // Control: another head shows with both.
  const moved = { ...waiting([{ ...found({ head: 'h2' }), head: 'h2' }]), publishedHead: 'h2' }
  for (const source of [read, byHead]) {
    const tickets = new Tickets(waiting([found()]))
    assert.equal((await week(file('head ' + source.name), tickets, replace(tickets, moved), source)).days, once)
  }
  const row = waiting([found(), second])
  const same: [string, Ticket, Ticket][] = [
    ['a new ticket revision', row, { ...row, revision: 'r9', report: { ...row.report!, revision: 'r9' } }],
    ['pulls in another order', waiting([found(), { ...second, finding: finding() }]), waiting([{ ...second, finding: finding() }, found()])],
    ['a finding of another step', waiting([checks]), waiting([found({ step: 'sound' })])],
    ['a finding of another step on a ready pull', waiting([ready]), waiting([{ ...found({ step: 'sound' }), state: 'readyForReview' }])],
    ['a second revision for another step', waiting([found({ step: 'sound' })]), waiting([found({ step: 'sound', revision: 'r2' })])],
    ['a pause of another step', row, waiting([found(), second], sound({ paused: 'wait' }))],
    ['a finding of another step before the same repair', waiting([checks, { ...second, finding: finding() }]), waiting([found({ step: 'sound' }), { ...second, finding: finding() }])],
    ['a handled finding of another step before the same repair', waiting([found({ step: 'sound' }), { ...second, finding: finding() }]), waiting([found({ step: 'sound', handled: true }), { ...second, finding: finding() }])],
    ['a pause of another step with both findings open', waiting([found({ step: 'sound' }), { ...second, finding: finding() }]), waiting([found({ step: 'sound' }), { ...second, finding: finding() }], sound({ paused: 'wait' }))],
    ['a pause of another step that would resume first', waiting([], { steps: both.toReversed() }), waiting([], { steps: [{ ...both[1], paused: 'wait' }, both[0]] })],
    ['unread prerequisites of another step', row, waiting([found(), second], sound({ prerequisiteCoverage: 'unavailable' }))],
  ]
  // A known gap: the finding of the second pull hides behind the first one, because the decision stays the same. It shows when the first is handled.
  same.push(['a second revision behind the first finding', waiting([found(), { ...second, finding: finding() }]), waiting([found(), { ...second, finding: finding({ revision: 'r2' }) }])])
  for (const [name, before, after] of same) {
    const tickets = new Tickets(before)
    assert.deepEqual(await week(file(name), tickets, replace(tickets, after)), { days: quiet, found: [1, 1, 1] }, name)
  }
})

test('a finding belongs to the promise of its step, and the identity of the promise stays', async () => {
  const two = (prs: Ticket['evidence']['prs']) => { const row = waiting(prs); return items(new Tickets({ ...row, promises: [...row.promises, { ...row.promises[0], workKey: 'sound' }] })) }
  const changed = async (before: Ticket['evidence']['prs'], after: Ticket['evidence']['prs']) => {
    const [a, b] = [await two(before), await two(after)]
    assert.deepEqual(a.map(({ id }) => id), b.map(({ id }) => id))
    return a.map(({ digest }, i) => digest !== b[i].digest)
  }
  assert.deepEqual(await changed([checks], [found()]), [true, false])
  assert.deepEqual(await changed([found({ step: 'sound' })], [found({ step: 'sound', revision: 'r2' })]), [false, true])
  assert.deepEqual(await changed([checks], [found({ step: undefined })]), [true, true])
  assert.deepEqual(await changed([checks], [{ ...checks, state: 'readyForReview' }]), [true, true])
  // Tickets names no repair for these, so they are no news here either.
  for (const old of [found({ head: 'h0' }), found({ base: 'next' }), found({ actionable: false }), found({ handled: true })]) assert.deepEqual(await changed([checks], [old]), [false, false])
  // While the ticket is held Tickets names nothing. The end of the hold shows with the finding of that time.
  const held = (row: Ticket): Ticket => ({ ...row, holds: { pause: { version: '1', actor: 'owner', reason: 'wait' } } }), digest = async (row: Ticket) => (await items(new Tickets(row)))[0].digest
  assert.equal(await digest(held(waiting([found()]))), await digest(held(waiting([found({ revision: 'r2' })]))))
  assert.equal(new Set(await Promise.all([held(waiting([found()])), waiting([found()]), waiting([found({ revision: 'r2' })])].map(digest))).size, 3)
})

test('a repeated request after a new repair gives the first receipt, also after a lost reply', async t => {
  const tickets = new Tickets(waiting([found()])), file = folder(t)('repair'), before = open(file, tickets)
  before.lose = true
  await assert.rejects(before.run('wake'), /lost reply/)
  before.close()
  replace(tickets, waiting([found({ revision: 'r2' })]))()
  const after = open(file, tickets), { kind, ...first } = await after.run('wake')
  assert.deepEqual([kind, first.result, first.found, after.reads], ['already saved', 'changed', 1, 0])
  tickets.ms += DAY
  const { kind: saved, ...next } = await after.run('tuesday')
  assert.deepEqual([saved, next.result, next.found], ['saved', 'changed', 1])
  assert.deepEqual([await after.run('tuesday'), after.reads], [{ kind: 'already saved', ...next }, 1])
  after.close()
})

/** A ticket that is done: closed, merged and without a step left. Its promise stays linked. */
const merged = { ...pull, state: 'merged' } as const
const done = (change: Partial<Ticket['evidence']> = {}) => ({ ...evidence({ closed: true, proof: 'merged', prs: [merged], steps: [], ...change }), publishedHead: 'h1' })

test('a complete empty source has no items, and a promise that is not settled is still one', async () => {
  for (const [name, rows, count] of [
    ['no ticket', [], 0], ['no promise', [{ ...interrupted('T'), promises: [] }], 0], ['only a withdrawn one', [{ ...interrupted('T'), promises: [gone] }], 0],
    ['only a replaced one', [{ ...interrupted('T'), promises: [{ ...gone, status: 'replaced' }] }], 0],
    ['a stop that nobody confirmed', [report({ stop: null })], 1], ['a claim that is not clear', [evidence({ competingOffer: true })], 1],
    ['a delivered ticket', [done()], 1], ['a cancelled ticket', [done({ proof: 'cancelled', prs: [] })], 1],
    ['a delivered ticket that is not closed yet', [done({ closed: false })], 1],
    ['a delivered ticket whose closing is held', [{ ...done({ closed: false }), holds: { pause: { version: '1', actor: 'owner', reason: 'wait' } } }], 1],
    ['a delivered ticket beside an open one', [done(), interrupted('U')], 2],
    ['a cancelled ticket whose step is still listed', [evidence({ closed: true, proof: 'cancelled' })], 1],
    ['a live attempt', [evidence({ attempt: 'running' }, report({ stop: null }))], 1],
    ['gaps of another step', [evidence({ steps: [...interrupted('T').evidence.steps, { ...steps[0], id: 'sound' }] })], 1],
  ] as [string, Ticket[], number][]) assert.equal((await items(new Tickets(...rows))).length, count, name)
})

test('anything missing, withheld, stale or changed makes the whole source incomplete', async t => {
  const other = interrupted('U')
  // A healthy ticket stands before each bad one. So its item must not make the source look read.
  const facts: [string, Ticket][] = [
    ['a right that was revoked', evidence({ granted: false })],
    ['a right that was revoked, with nothing open', { ...evidence({ granted: false }), promises: [gone] }],
    ['a link that is not settled', { ...interrupted('T'), promises: [{ ...gone, status: 'unsettled' }] }],
    ['the same promise twice', { ...interrupted('T'), promises: [...interrupted('T').promises, ...interrupted('T').promises] }],
    ['a promise of another attempt', { ...interrupted('T'), attempt: 'B' }],
    ['a promise of another ticket', { ...interrupted('T'), promises: interrupted('X').promises }],
    ['no report', { ...interrupted('T'), report: null }],
    ['a report of an older revision', report({ revision: 'r0' })],
    ['evidence with a missing part', evidence({ complete: false })],
    ['coverage that is no answer', evidence({ complete: 'partial' as never })],
    ['a missing part behind an unclear claim', evidence({ complete: false, competingOffer: true })],
    ['unread prerequisites behind an unconfirmed stop', evidence({ steps }, report({ stop: null }))],
    ['a missing step behind an unconfirmed stop', evidence({ steps: [] }, report({ stop: null }))],
    ...(['id', 'head', 'base'] as const).map((field): [string, Ticket] =>
      ['a pull without its ' + field + ' behind an unconfirmed stop', evidence({ prs: [{ ...pull, [field]: '' }] }, report({ stop: null }))]),
    ['blank progress behind an unconfirmed stop', report({ stop: null, progress: '' })],
    ['a closed ticket without a proof', done({ proof: null })],
    ['a closed ticket without a proof whose step is still listed', evidence({ closed: true })],
    ['a closed ticket without a proof behind an unconfirmed stop', evidence({ closed: true }, report({ stop: null }))],
    ['a merged ticket whose step is still listed', done({ steps: interrupted('T').evidence.steps })],
    ['a ticket that needed no change whose step is still listed', done({ proof: 'noChange', prs: [], steps: interrupted('T').evidence.steps })],
    ['a closed state that is no answer', evidence({ closed: null as never })],
    ['a closed state that is missing', evidence({ closed: undefined })],
    ['a delivered ticket with a missing part', done({ complete: false })],
    ['a cancelled ticket with a missing part', done({ proof: 'cancelled', prs: [], complete: false })],
    ['a cancelled ticket that still has another step', done({ proof: 'cancelled', prs: [], steps: [{ ...steps[0], id: 'sound', prerequisiteCoverage: 'complete' }] })],
    ['a cancelled ticket with a child that is no answer', done({ proof: 'cancelled', prs: [], children: ['yes' as never] })],
    ['a delivered ticket with an older report', { ...done(), report: { ...done().report!, revision: 'r0' } }],
    ['an open ticket whose step is gone', evidence({ steps: [], prs: [pull] })],
    ['a delivered ticket with another pull in review', done({ prs: [merged, { ...pull, id: '5' }] })],
    ['another step without a name behind an unconfirmed stop', evidence({ steps: [...interrupted('T').evidence.steps, { ...steps[0], id: ' ' }] }, report({ stop: null }))],
    ['another step that is listed twice behind an unconfirmed stop', evidence({ steps: [...interrupted('T').evidence.steps, { ...steps[0], id: 'sound' }, { ...steps[0], id: 'sound' }] }, report({ stop: null }))],
    ['a blank branch behind an unconfirmed stop', report({ stop: null, branch: ' ' })],
    ['a blank published head behind an unclear claim', { ...evidence({ competingOffer: true }), publishedHead: '' }],
    ['a child that is no answer', evidence({ children: ['yes' as never] })],
    ['a ticket of another project', { ...interrupted('T'), scope: 'harbor', promises: [] }],
    ['a ticket without a reference', { ...interrupted(''), promises: [] }],
    ['the same ticket twice', { ...interrupted('U'), promises: [] }],
  ]
  for (const [name, row] of facts) assert.deepEqual(await read(new Tickets(other, row)), { project, name: 'promises', readMs: MONDAY + HOUR, items: null }, name)

  const patch = (edit: (page: PromisePage, tickets: Tickets) => Partial<PromisePage> | null) => (tickets: Tickets) => {
    const page = tickets.page.bind(tickets)
    tickets.page = async (...args) => { const row = (await page(...args))!, next = args[2] !== null && edit(row, tickets); return next === null ? null : { ...row, ...next || {} } }
  }
  const hosts: [string, (tickets: Tickets) => void][] = [
    ['a page that is missing', patch(() => null)],
    ['a page that is not complete', patch(() => ({ complete: false }))],
    ['a page of another project', patch(() => ({ project: 'harbor' }))],
    ['a page of a newer list', patch(() => ({ revision: 'v2' }))],
    ['a page without a time', patch(() => ({ readMs: NaN }))],
    ['a page whose tickets are no list', patch(() => ({ tickets: '' as never }))],
    ['a cursor that repeats', patch(() => ({ tickets: [], next: '1' }))],
    ['a list that does not end', tickets => {
      const page = tickets.page.bind(tickets)
      tickets.page = async (project, actor, cursor) => ({ ...(await page(project, actor, null))!, tickets: [], next: Number(cursor ?? 0) < 1500 ? String(Number(cursor ?? 0) + 1) : null })
    }],
    ['a list without a version', tickets => { tickets.list = '' }],
    ['a page that throws', tickets => { tickets.page = async () => { throw Error('private') } }],
    ['a list that changed after its last page', tickets => { tickets.revision = async () => 'v2' }],
    ['a version that cannot be read again', tickets => { tickets.revision = async () => null }],
    ['a missing permission', tickets => { tickets.grant = async () => null }],
    ['a permission that throws', tickets => { tickets.grant = async () => { throw Error('private') } }],
    ['a permission that ended during the read', tickets => {
      const grant = tickets.grant.bind(tickets), until = tickets.ms + 1
      tickets.grant = async asked => ({ ...(await grant(asked))!, expiresAtMs: until })
      tickets.revision = async () => { tickets.ms++; return tickets.list }
    }],
    ['a permission for another reader', tickets => { const grant = tickets.grant.bind(tickets); tickets.grant = async asked => ({ ...(await grant(asked))!, actor: 'other' }) }],
  ]
  for (const [name, edit] of hosts) {
    const tickets = new Tickets(other, interrupted('T'))
    assert.equal((await items(tickets)).length, 2)
    edit(tickets)
    assert.equal((await read(tickets)).items, null, name)
  }

  // The saved check names the gap. It never says that nothing changed, and a later complete look still finds the correction.
  const tickets = new Tickets(other, interrupted('T')), host = open(folder(t)('gap'), tickets), good = tickets.page
  assert.equal((await host.run('one')).result, 'changed')
  replace(tickets, other, interrupted('T', { version: 2 }))()
  tickets.ms += DAY
  tickets.page = async () => null
  const bad = await host.run('two')
  assert.deepEqual([bad.result, bad.gap, bad.found], ['incomplete', ['promises'], undefined])
  tickets.page = good
  assert.deepEqual([(await host.run('two')).result, (await host.run('three')).result], ['incomplete', 'changed'])
  host.close()
})

test('a closed ticket without a proof can be read again in the same window after its repair', async t => {
  const file = folder(t), bad = evidence({ closed: true }), other = interrupted('U')
  const orders: [string, (row: Ticket) => Ticket[]][] = [['alone', row => [row]], ['last', row => [other, row]], ['first', row => [row, other]]]
  // The owner proves the end, or opens the ticket again because its work is not done.
  const repairs: [string, Ticket][] = [['proven', done()], ['opened again', interrupted('T')]]
  for (const [order, rows] of orders) for (const [repair, good] of repairs) {
    const name = order + ' ' + repair, tickets = new Tickets(...rows(bad)), found = rows(good).length
    const before = open(file(name), tickets), { kind: _, ...gap } = await before.run('one')
    assert.deepEqual([gap.result, gap.gap, gap.found, gap.evidence, before.reads], ['incomplete', ['promises'], undefined, undefined, 1], name)
    before.close()
    replace(tickets, ...rows(good))()
    tickets.ms += HOUR
    // The first request keeps its answer and reads nothing. Only a new one reads the repaired record.
    const after = open(file(name), tickets), asked = tickets.asked.length
    assert.deepEqual([await after.run('one'), after.reads, tickets.asked.length], [{ kind: 'already saved', ...gap }, 0, asked], name)
    const fresh = await after.run('two')
    assert.deepEqual([fresh.kind, fresh.result, fresh.found, after.reads, tickets.asked.length], ['saved', 'changed', found, 1, asked + found], name)
    assert.deepEqual([await after.run('one'), (await after.run('three')).run, after.reads], [{ kind: 'already saved', ...gap }, 'two', 1], name)
    tickets.ms += DAY
    const next = await after.run('tuesday')
    assert.deepEqual([next.kind, next.result, next.found, after.reads], ['saved', 'unchanged', found, 2], name)
    after.close()
  }
})

test('a page that is newer than the clock hides behind no older one, in either order', async () => {
  const now = MONDAY + HOUR
  /** A check that starts and ends at the same time. Each page names its own time. */
  async function checked(times: number[]) {
    const tickets = new Tickets(...times.map((_, i) => interrupted('T' + i))), page = tickets.page.bind(tickets)
    tickets.page = async (...args) => ({ ...(await page(...args))!, readMs: times[Number(args[2] ?? 0)] })
    const fresh: AuditState = { checks: new Map([[check, { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: ['promises'], runs: [], looks: new Map(), clockMs: 0 }]]) }
    const answer = await runCheck({ project, check, windowUtcMs: MONDAY, run: 'r' },
      { transact: (_, decide) => decide(fresh, { ms: now, access: 'write', caller: 'timer', grant: '1', independent: false }) }, async () => [await read(tickets)])
    assert.ok('receipt' in answer)
    return answer.receipt.result
  }
  for (const times of [[now + 1], [now, now + 1], [now + 1, now], [now - 1, now], [now, now - 1]]) assert.equal(await checked(times), 'incomplete', times.map(ms => ms - now).join())
  assert.equal(await checked([now, now]), 'changed')
})

const state: AuditState = { checks: new Map([[check, { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: ['promises'], runs: [], looks: new Map(), clockMs: 0 }]]) }

test('the time of the source is its oldest page, and a host that changes its own objects cannot change the answer', async () => {
  const tickets = new Tickets(interrupted('T'), interrupted('U')), page = tickets.page.bind(tickets), expected = await items(new Tickets(interrupted('T'), interrupted('U')))
  const given: PromisePage[] = [], shared = {}, grant = tickets.grant.bind(tickets)
  tickets.grant = async asked => {
    Object.assign(shared, await grant(asked))
    asked.ref = 'later'
    return shared as Awaited<ReturnType<typeof grant>>
  }
  tickets.page = async (...args) => {
    for (const { tickets } of given) for (const row of tickets) Object.assign(row, { promises: [], generation: 'later' })
    const row = structuredClone((await page(...args))!)
    given.push(row)
    return { ...row, readMs: args[2] === null ? tickets.ms - 5 : tickets.ms }
  }
  assert.deepEqual(await read(tickets), { project, name: 'promises', readMs: tickets.ms - 5, items: expected })
  // A cached page from before the run is refused by the check itself.
  tickets.rows = [interrupted('T')]
  const answer = await runCheck({ project, check, windowUtcMs: MONDAY, run: 'r' }, { transact: (_, decide) => decide(state, { ms: tickets.ms, access: 'write', caller: 'timer', grant: '1', independent: false }) }, async () => [await read(tickets)])
  assert.ok('receipt' in answer && answer.receipt.result === 'incomplete')
})
