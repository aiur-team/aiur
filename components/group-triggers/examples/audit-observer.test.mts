// A timer tells Incident Alerts about its own check, and a later reader only finds the notice. Nobody looked at the quiet days until the observer does.
// Real: runCheck, auditChecks, the Requests source, followStream, commitNotice and one SQLite file. Simulated: the clock, the logins, the one Request and its route, the page service and the stops.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { followStream, type CoverageState, type CoverageStore } from '../../incident-alerts/src/coverage.ts'
import { commitNotice, type Delivery, type Notice } from '../../incident-alerts/src/notices.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import type { FollowUp } from '../../request/request-service/waits.ts'
import { auditChecks, runCheck, type AuditState, type AuditStore, type CheckedWindow, type Reading } from '../audit.ts'
import { windowStart } from '../plan.ts'
import { observeChecks, type Place } from './audit-observer.mts'
import { readRequestSource, type RequestHost } from './request-source.mts'

const HOUR = 3_600_000, DAY = 24 * HOUR, MONDAY = Date.UTC(2026, 8, 7), project = 'game', check = 'open requests'
const days = 102, missed = 50, stream = { project, origin: 'triggers', topic: check }, place = JSON.stringify(Object.values(stream))
const ask = { project, check, maxPages: 2 }
/** The one open Request of the creator and its reminder route, or its answer. */
type Waits = FollowUp['route'] | 'answered'
type Incident = (window: CheckedWindow) => ReturnType<Parameters<typeof followStream>[2]>
/** Each list of findings is its own incident, so the same list never pages twice. Bad checks of one kind join the open incident. An empty list is none. */
const incident: Incident = ({ key, result, runs, windowUtcMs }) => {
  const last = runs.at(-1), changed = result === 'changed'
  if (result === 'unchanged' || result === 'unmonitored' || (changed && !last?.found)) return null
  return { kind: 'failure', resource: changed ? check + ' ' + last!.evidence : check, code: changed ? 'findings-changed' : 'check-' + result, run: new Date(windowUtcMs).toISOString(),
    owner: 'operator', nextAction: changed ? 'Read the findings' : 'Run the check', evidenceRef: key }
}
type Login = { access: 'read' | 'write' | 'denied', independent: boolean }

/** One process. Only the file and the receipts of the page service are left after a restart. */
class Host {
  ms: number; sent: Notice[]; db: DatabaseSync; lose = ''; limit = 100; after = () => {}
  logins: Record<string, Login> = { timer: { access: 'write', independent: false }, 'watch-1': { access: 'read', independent: true }, 'watch-2': { access: 'read', independent: true } }
  constructor(file: string, ms: number, sent: Notice[]) {
    this.ms = ms
    this.sent = sent
    this.db = new DatabaseSync(file)
    this.db.exec('CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, state BLOB NOT NULL) STRICT')
  }
  change<S, T>(id: string, first: S, edit: (state: S) => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const row = this.db.prepare('SELECT state FROM saved WHERE id = ?').get(id), state: S = row ? deserialize(row.state as Uint8Array) : first, answer = edit(state)
      this.db.prepare('REPLACE INTO saved VALUES (?, ?)').run(id, serialize(state))
      this.db.exec('COMMIT')
      return answer
    } finally { if (this.db.isTransaction) this.db.exec('ROLLBACK') }
  }
  audit<T>(edit: (state: AuditState) => T, of = project) {
    return this.change<AuditState, T>('audit ' + of, { checks: new Map([[check, { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: ['requests'], runs: [], looks: new Map(), clockMs: 0 }]]) }, edit)
  }
  alerts<T>(edit: (state: CoverageState) => T) {
    return this.change<CoverageState, T>('alerts', { episodes: new Map(), seen: new Map(), notices: new Map(), deployments: new Map(), heard: new Map(), refused: new Map(), checkpoints: new Map() }, edit)
  }
  right(login: string): Login { return this.logins[login] ?? { access: 'denied', independent: false } }
  store(caller: string): AuditStore {
    return { transact: (of, decide) => {
      const answer = this.audit(state => decide(state, { ms: this.ms, caller, grant: '1', ...this.right(caller) }), of)
      this.after()
      return answer
    } }
  }
  /** The real source over a project with at most one Request, or without the right to read it. */
  requests(allowed = true, waits?: Waits): Reading {
    const requests: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }, followUps = new Map<string, FollowUp>()
    if (waits) {
      const opened = request.open({ project, transact: (_, run) => run(requests, 'author', MONDAY) }, { request_id: 'mock', revision: 1, key: 'mock', question: 'Is the mock fine?', options: ['approve', 'revise'],
        evidenceHash: 'mock', responder: { user: 'creator' }, blocking: true, requiredEffect: { step: 'build', reason: 'Wait for the mock' } })
      assert.ok(typeof opened === 'object', String(opened))
      if (waits !== 'answered') followUps.set(opened.receipt, { kind: 'routine', route: waits, remindAtMs: null })
      else assert.equal(typeof answers.respond({ project, transact: (_, run) => run(requests, { kind: 'user', id: 'creator' }) }, { request_id: 'mock', revision: 1, choice: 'approve', key: 'answer' }), 'object')
    }
    const host: RequestHost = { transact: (project, actor, read) => read({ project, actor, nowMs: this.ms, requests, routes: new Map(), signer: undefined, followUps, allowed: () => allowed }) }
    return readRequestSource({ project, actor: 'creator', parts: ['requests'] }, host).reading
  }
  async run(day: number, login = 'timer', allowed = true, waits?: Waits) {
    this.ms = MONDAY + day * DAY + HOUR
    const answer = await runCheck({ project, check, windowUtcMs: windowStart('daily', this.ms), run: login }, this.store(login), async () => [this.requests(allowed, waits)])
    return 'receipt' in answer ? answer.receipt.result : answer.kind
  }
  /** As AUDIT.md says under "Tell it once": Incident Alerts keeps the place, the notice and its receipt. */
  async tell(login: string, map = incident) {
    const rows = new Map<string, CheckedWindow>(), store: CoverageStore = { transact: decide => this.alerts(state => decide(state, () => this.right(login).access !== 'denied')) }
    const answer = await followStream(stream, { read: ({ after, limit }) => {
      const page = auditChecks({ project, check, after: after?.sequence ?? 0, limit }, this.store(login))
      assert.ok(page.kind === 'audit')
      for (const row of page.windows) rows.set(row.key, row)
      return { streamGeneration: 'first', through: (after?.sequence ?? 0) + page.windows.length, events: page.windows.map(({ key }) => ({ eventId: key, ref: key })) }
    } }, ref => map(rows.get(ref)!), store, undefined, this.limit)
    if (this.lose === 'host') throw Error('host stopped')
    const find = async ({ noticeKey }: Notice) => this.sent.some(notice => notice.noticeKey === noticeKey) ? { noticeKey, receipt: 'page ' + noticeKey } : null
    const delivery: Delivery = { allowed: () => this.right(login).access !== 'denied', lookup: find, send: async notice => {
      this.sent.push(notice)
      if (this.lose === 'page') throw Error('reply lost')
      return find(notice)
    } }
    for (const noticeKey of this.alerts(({ notices }) => [...notices.keys()]))
      await commitNotice({ noticeKey }, { transact: decide => this.alerts(state => decide(state, undefined as never)) }, delivery)
    return answer.stopped
  }
  looks() { return this.audit(({ checks }) => [...checks.get(check)!.looks.values()].map(({ by }) => by)) }
  notices() { return this.alerts(({ notices }) => [...notices.values()].map(({ notice, status }) => [notice.code, status])) }
  cursor() { return this.alerts(({ checkpoints }) => checkpoints.get(place)?.sequence) }
}

function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-observer-')), hosts: Host[] = [], sent: Notice[] = []
  t.after(() => { for (const host of hosts) host.db.close(); rmSync(dir, { recursive: true, force: true }) })
  /** A new process over the same file. */
  return () => { const host = new Host(join(dir, 'saved.sqlite'), hosts.at(-1)?.ms ?? MONDAY, sent); hosts.push(host); return host }
}
/** 101 quiet days and one without a run, all past their deadline. */
async function history(restart: () => Host) {
  const host = restart()
  for (let day = 0; day < days; day++) if (day !== missed) assert.equal(await host.run(day), 'unchanged')
  host.ms = MONDAY + (days - 1) * DAY + 7 * HOUR
  return host
}
const by = (login: string, count = days) => Array<string>(count).fill(login)

type Tell = (host: Host, login: string) => Promise<unknown>
type Observe = (host: Host, login: string) => { kind: string, next: number, windows: CheckedWindow[] }
const tell: Tell = (host, login) => host.tell(login)
const observe: Observe = (host, login) => observeChecks(ask, host.store(login))

/** The whole story with any reader of alerts and any observer. */
async function replay(t: TestContext, tell: Tell, observe: Observe) {
  const restart = start(t), timer = await history(restart)
  // The timer reads its own work, and the reply of the page is lost.
  timer.lose = 'page'
  await tell(timer, 'timer')
  // A new host finds the notice and reaches the end. That is no look at any day.
  const reader = restart()
  await tell(reader, 'watch-1')
  assert.deepEqual([reader.notices(), reader.looks()], [[['check-missed', 'confirmed']], []])
  const cursor = reader.cursor(), observer = restart(), seen = observe(observer, 'watch-1')
  assert.deepEqual([seen.kind, seen.next, observer.looks(), observer.cursor()], ['covered', days, by('watch-1'), cursor])
  assert.deepEqual(seen.windows.map(({ result }) => result), Array.from({ length: days }, (_, day) => day === missed ? 'missed' : 'unchanged'))
  // More passes and readers change no look and send nothing.
  const later = restart()
  assert.equal(observe(later, 'watch-2').kind, 'covered')
  await tell(later, 'watch-2')
  assert.deepEqual([later.looks(), later.sent.map(({ code }) => code)], [by('watch-1'), ['check-missed']])
}

test('the observer looks at all 102 windows after the alerts reached their end, and the missed one has a single page', async t => {
  await replay(t, tell, observe)
})

test('the replay refuses an observer that trusts the alerts, and a reader that skips them', async t => {
  const fails = (tell: Tell, observe: Observe, message: RegExp) => assert.rejects(replay(t, tell, observe), error => error instanceof assert.AssertionError && message.test(error.message))
  // The place of the alerts is behind every window, so this pass gets none of them and cannot say "covered".
  await fails(tell, (host, login) => observeChecks(ask, host.store(login), { project, check, next: host.cursor()!, manual: [] }), /\+ +'continued',\n- +'covered'/)
  // A found notice counts here as a look at everything before it.
  await fails(tell, host => ({ kind: host.notices().every(([, status]) => status === 'confirmed') ? 'covered' : 'manual', next: host.cursor()!, windows: [] }), /watch-1/)
  await fails(async () => {}, observe, /check-missed/)
})

/** Codex's six days and then a list that comes back, with any mapping of a window to an incident. */
async function findings(t: TestContext, map: Incident) {
  const restart = start(t), day = (limit = 3) => Object.assign(restart(), { limit }), told = (host: Host) => host.sent.map(({ code }) => code)
  const timer = day(), results = ['changed', 'incomplete', 'missed', 'changed', 'unchanged', 'changed'], wanted = ['findings-changed', 'check-incomplete', 'check-missed', 'findings-changed']
  // The route of the one Request is lost on Monday and back on Thursday. On Saturday the creator answered.
  assert.deepEqual([await timer.run(0, 'timer', true, 'unreachable'), await timer.run(1, 'timer', false, 'unreachable'), await timer.run(3, 'timer', true, 'reachable'),
    await timer.run(4, 'timer', true, 'reachable'), await timer.run(5, 'timer', true, 'answered')], results.filter(result => result !== 'missed'))
  timer.ms = MONDAY + 5 * DAY + 7 * HOUR
  // The first host saves one page of notices and stops before it sends. The second goes on and loses the reply of each send. The third finds the receipts.
  timer.lose = 'host'
  timer.after = () => { timer.after = () => { throw Error('reply lost') } }
  await assert.rejects(timer.tell('timer', map), /host stopped/)
  assert.deepEqual([timer.notices(), timer.cursor(), timer.sent], [wanted.slice(0, 3).map(code => [code, 'saved']), 3, []])
  const second = day()
  second.lose = 'page'
  assert.equal(await second.tell('watch-1', map), 'end')
  const third = day()
  assert.equal(await third.tell('watch-2', map), 'end')
  assert.deepEqual([third.notices(), told(third)], [wanted.map(code => [code, 'confirmed']), wanted], 'six days')
  // The cursor of the alerts is at the end, and the observer still gets both pages with all six days, also again.
  const pages = { ...ask, limit: 3 }
  for (const login of ['watch-1', 'watch-2', 'watch-1']) {
    const host = day(), first = observeChecks({ ...pages, maxPages: 1 }, host.store(login)), again = observeChecks({ ...pages, maxPages: 1 }, host.store(login)), rest = observeChecks({ ...pages, maxPages: 1 }, host.store(login), first)
    assert.deepEqual([first, [...first.windows, ...rest.windows].map(({ result }) => result), rest.next, host.cursor()], [again, results, 6, 6])
  }
  // The same two lists come back. They join their incidents, while another missed day joins its own.
  const later = day()
  assert.deepEqual([await later.run(6, 'timer', true, 'unreachable'), await later.run(8, 'timer', true, 'reachable'), await later.run(9, 'timer', true, 'answered')], ['changed', 'changed', 'changed'])
  later.ms += 6 * HOUR
  // Nobody independent looked at the last days yet, so the empty one is unmonitored.
  assert.equal(observeChecks(ask, later.store('timer')).windows.at(-1)!.result, 'unmonitored')
  assert.equal(await later.tell('timer', map), 'end')
  assert.deepEqual([await day().tell('watch-1', map), told(later), later.cursor()], ['end', wanted, 10], 'repeated list')
}

test('two different lists of findings around a missed day give two notices, and a list that comes back gives none', async t => {
  await findings(t, incident)
})

test('the findings refuse one incident for all changes, one for each day and one for an empty list', async t => {
  const fails = (map: Incident, message: RegExp) => assert.rejects(findings(t, map), error => error instanceof assert.AssertionError && message.test(error.message))
  const also = (change: (window: CheckedWindow) => object): Incident => window => { const found = incident(window); return found && window.result === 'changed' ? { ...found, ...change(window) } : found }
  await fails(also(() => ({ resource: check })), /six days/)
  await fails(also(({ windowUtcMs }) => ({ resource: check + ' ' + windowUtcMs })), /repeated list/)
  await fails(window => incident(window) ?? (window.runs.at(-1)?.found === 0 && window.result === 'changed' ? incident({ ...window, runs: [{ ...window.runs.at(-1)!, found: 1 }] }) : null), /six days/)
})

test('a partial pass names its next position, and a new process continues there or starts again', async t => {
  const restart = start(t)
  await history(restart)
  const first = observeChecks({ ...ask, maxPages: 1 }, restart().store('watch-1'))
  assert.ok(first.kind === 'incomplete')
  assert.deepEqual([first.why, first.from, first.next, first.windows.length, restart().looks().length], ['page limit', 0, 100, 100, 100])
  const saved: Place = JSON.parse(JSON.stringify(first)), host = restart(), rest = observeChecks({ ...ask, maxPages: 1 }, host.store('watch-2'), saved)
  assert.deepEqual([rest.kind, rest.from, rest.next, rest.windows.map(({ position }) => position)], ['continued', 100, days, [101, 102]])
  assert.deepEqual(host.looks(), [...by('watch-1', 100), 'watch-2', 'watch-2'])
  // Only a call from the start can speak for every window. It repeats no look.
  const whole = observeChecks(ask, host.store('watch-1'))
  assert.deepEqual([whole.kind, whole.from, host.looks().length], ['covered', 0, days])
  // No new window, then one more.
  const none = observeChecks(ask, host.store('watch-1'), rest)
  assert.deepEqual([none.kind, none.from, none.windows, host.looks().length], ['continued', days, [], days])
  assert.equal(await host.run(days), 'unchanged')
  assert.equal(observeChecks(ask, host.store('watch-1')).next, days)
  host.ms += 6 * HOUR
  assert.deepEqual([observeChecks(ask, host.store('watch-1')).next, host.looks().length], [days + 1, days + 1])
  for (const [change, earlier] of [[{ maxPages: 0 }], [{ maxPages: Infinity }], [{ limit: 0 }], [{ check: 'other' }, rest], [{ project: 'other' }, rest]] as const) {
    const wrong = observeChecks({ ...ask, ...change }, host.store('watch-1'), earlier)
    assert.ok(wrong.kind === 'incomplete' && wrong.why === 'invalid', JSON.stringify(change))
  }
})

test('an answer about another project or check gives no place, and a pass continued from the refusal reads every window', async t => {
  const host = start(t)()
  host.ms = MONDAY + (days - 1) * DAY + 7 * HOUR
  host.audit(({ checks }) => checks.set('second', structuredClone(checks.get(check)!)))
  for (const other of [{ project: 'second game' }, { check: 'second' }]) {
    // The timer cannot vouch for a window, so its answer also has manual positions.
    const earlier = observeChecks({ ...ask, maxPages: 1 }, host.store('timer'))
    assert.deepEqual([earlier.next, earlier.manual.length], [100, 100])
    const refused = observeChecks({ ...ask, ...other }, host.store('watch-1'), earlier)
    assert.ok(refused.kind === 'incomplete')
    assert.deepEqual([refused.why, refused.project, refused.check, refused.from, refused.next, refused.manual, refused.windows], ['invalid', other.project ?? project, other.check ?? check, 0, 0, [], []])
    const all = observeChecks({ ...ask, ...other }, host.store('watch-1'), refused)
    assert.deepEqual([all.kind, all.from, all.windows.length], ['covered', 0, days])
  }
  // A wrong page count keeps the place of its own check.
  const first = observeChecks({ ...ask, maxPages: 1 }, host.store('watch-1')), wrong = observeChecks({ ...ask, maxPages: 0 }, host.store('watch-1'), first)
  assert.deepEqual([wrong.kind, wrong.next], ['incomplete', 100])
})

test('a lost answer, an ended right or a clock that moved back after the first page is incomplete at 100', async t => {
  const stops: [string, (host: Host) => void, number][] = [
    ['unavailable', host => { host.after = () => { throw Error('reply lost') } }, days], ['denied', host => { delete host.logins['watch-1'] }, 100], ['clock moved back', host => { host.ms-- }, 100],
  ]
  for (const [why, stop, looks] of stops) {
    const restart = start(t)
    await history(restart)
    const host = restart()
    host.after = () => { host.after = () => {}; stop(host) }
    const seen = observeChecks(ask, host.store('watch-1'))
    assert.ok(seen.kind === 'incomplete')
    // The look of a lost answer is saved. The place still asks for that page again.
    assert.deepEqual([seen.why, seen.next, seen.windows.length, host.looks().length], [why, 100, 100, looks])
    const next = restart()
    if (why === 'clock moved back') next.ms++
    assert.deepEqual([observeChecks(ask, next.store('watch-2'), seen).kind, next.looks().length, observeChecks(ask, next.store('watch-2')).kind], ['continued', days, 'covered'], why)
  }
})

test('a login that cannot vouch for a window leaves it manual, and bad or missing facts stay visible', async t => {
  const restart = start(t), host = restart()
  const empty = observeChecks(ask, host.store('watch-1'))
  assert.deepEqual([empty.kind, empty.next], ['empty', 0])
  host.logins['watch-2'].access = 'write'
  assert.deepEqual([await host.run(0), await host.run(1, 'watch-2'), await host.run(2, 'timer', false)], ['unchanged', 'unchanged', 'incomplete'])
  host.ms += 6 * HOUR
  const look = (login: string) => { const { kind, manual, windows } = observeChecks({ ...ask, limit: 2 }, host.store(login)); return [kind, manual, windows.map(({ result }) => result).join()] }
  assert.deepEqual(look('timer'), ['manual', [1, 2, 3], 'unmonitored,unmonitored,incomplete'])
  // An independent login ran the second day itself. The position stays manual in a continued pass, too.
  const half = observeChecks({ ...ask, maxPages: 1, limit: 2 }, host.store('watch-2')), rest = observeChecks(ask, host.store('watch-2'), half)
  assert.deepEqual([half.kind, half.manual, rest.kind, rest.manual], ['incomplete', [2], 'manual', [2]])
  // A fitting login that continues reads only later windows. It has to start again, as below.
  assert.deepEqual(observeChecks(ask, host.store('watch-1'), rest).manual, [2])
  assert.deepEqual(look('watch-1'), ['covered', [], 'unchanged,unchanged,incomplete'])
  assert.deepEqual([look('timer')[0], host.looks()], ['covered', ['watch-2', 'watch-2', 'watch-1']])
  // Another project or check shows nothing.
  const unknown = observeChecks({ ...ask, check: 'other' }, host.store('watch-1')), denied = observeChecks(ask, host.store('nobody'))
  assert.ok(unknown.kind === 'incomplete' && denied.kind === 'incomplete')
  assert.deepEqual([unknown.why, denied.why, denied.windows], ['unknown check', 'denied', []])
})
