// The window rule and the evidence of dueWindow are the real ones. The store, the clock, the logins and the sources are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { windowStart } from './plan.ts'
import { auditChecks, runCheck, type AuditState, type AuditStore, type Reading } from './audit.ts'

const HOUR = 3_600_000, DAY = 24 * HOUR, monday = Date.UTC(2026, 11, 21), project = 'orchard', check = 'daily review'
const item = (id: string, digest = '1') => ({ id, digest, by: 'kim' })
type Login = { access: 'write' | 'read' | 'denied', grant?: string, independent?: boolean }

/** One project with a daily check of two sources, due by 06:00 UTC since Monday. Only `bytes` survive a restart. */
class World {
  ms = monday + HOUR; serial = 0; reads = 0; lose = false; bytes: Uint8Array
  items: Record<string, Reading['items']> = { requests: [], holds: [] }
  logins: Record<string, Login> = { executor: { access: 'write' }, timer: { access: 'write' }, watcher: { access: 'read', independent: true }, reader: { access: 'read' } }
  constructor(change: object) {
    this.bytes = serialize({ checks: new Map([[check, { period: 'daily', firstUtcMs: monday, withinMs: 6 * HOUR, sources: ['requests', 'holds'], runs: [], looks: new Map(), clockMs: 0, ...change }]]) } satisfies AuditState)
  }
  saved(): AuditState { return deserialize(this.bytes) }
  text() { return Buffer.from(this.bytes).toString('latin1') }
  store(login: string): AuditStore {
    return { transact: (asked, decide) => {
      const { access, grant = '1', independent = false } = this.logins[login] ?? { access: 'denied' }, may = asked === project ? access : 'denied'
      const state = may === 'denied' ? { checks: new Map() } : this.saved(), answer = decide(state, { ms: this.ms, access: may, caller: login, grant, independent })
      if (may !== 'denied') this.bytes = serialize(state)
      if (this.lose) throw Error('lost reply')
      return answer
    } }
  }
  async read(): Promise<Reading[]> { this.reads++; return Object.entries(this.items).map(([name, items]) => ({ project, name, readMs: this.ms, items })) }
  run(login: string, { run = 'run-' + ++this.serial, windowUtcMs = windowStart('daily', this.ms), read = () => this.read() }: { run?: string, windowUtcMs?: number, read?: () => Promise<Reading[]> } = {}) { return runCheck({ project, check, windowUtcMs, run }, this.store(login), read) }
  audit(login = 'watcher', page = {}) { return auditChecks({ project, check, ...page }, this.store(login)) }
  rows(login = 'watcher') { const audit = this.audit(login); assert.ok(audit.kind === 'audit', audit.kind); return audit.windows }
  results(login?: string): string[] { return this.rows(login).map(({ result }) => result) }
  at(day: number, hour = 1) { this.ms = monday + day * DAY + hour * HOUR; return this }
}
const world = (change: object = {}) => new World(change)
const result = (answer: Awaited<ReturnType<typeof runCheck>>) => 'receipt' in answer ? answer.kind + ' ' + answer.receipt.result : answer.kind

test('the coordinating session ends, and another login shows each missed day once, also after later days pass', async () => {
  const w = world()
  w.items.holds = [item('hold-1')]
  assert.equal(result(await w.run('executor')), 'saved changed')
  // The session ends. Nobody runs the check on Tuesday and Wednesday. A timer of another login runs it on Thursday.
  delete w.logins.executor
  assert.equal(result(await w.at(3).run('timer')), 'saved unchanged')
  w.items.requests = [item('ask-1')]
  assert.equal(result(await w.at(4).run('timer')), 'saved changed')
  const rows = w.at(4, 6).rows()
  assert.deepEqual(rows.map(({ position, windowUtcMs, result, watched }) => [position, (windowUtcMs - monday) / DAY, result, watched?.by]),
    [[1, 0, 'changed', 'watcher'], [2, 1, 'missed', 'watcher'], [3, 2, 'missed', 'watcher'], [4, 3, 'unchanged', 'watcher'], [5, 4, 'changed', 'watcher']])
  assert.equal(new Set(rows.map(({ key }) => key)).size, 5)
  assert.deepEqual(rows.map(({ runs }) => runs[0]?.found), [1, undefined, undefined, 1, 2])
  // Every reader gets the same rows, also after a restart. Pages have no gap and no double.
  assert.deepEqual([w.rows('reader'), w.rows('timer')], [rows, rows])
  const pages = [0, 2, 4, 5].map(after => { const page = w.audit('reader', { after, limit: 2 }); assert.ok(page.kind === 'audit'); return page })
  assert.deepEqual([pages.flatMap(({ windows }) => windows), pages.map(({ more }) => more)], [rows, [true, true, false, false]])
  // Days later these rows are still the same.
  assert.deepEqual(w.at(9).rows().slice(0, 5), rows)
})

test('nothing is clean until an independent login looked after the deadline', async () => {
  const w = world()
  await w.run('timer')
  assert.deepEqual(w.results(), [])
  // The look came before the deadline of this window.
  w.at(0, 6)
  assert.deepEqual([w.results('reader'), w.results('timer')], [['unmonitored'], ['unmonitored']])
  // The login that ran the check cannot vouch for itself, whatever the host says.
  w.logins.timer.independent = true
  assert.deepEqual([w.results('timer'), w.results('watcher'), w.results('reader')], [['unmonitored'], ['unchanged'], ['unchanged']])
  // Bad news needs no second login.
  w.at(1).items.holds = null
  await w.run('timer')
  assert.deepEqual([w.at(2, 6).rows('reader').map(({ result, watched }) => [result, watched?.by])], [[['unchanged', 'watcher'], ['incomplete', undefined], ['missed', undefined]]])
  // A list that became empty is a change, and it is clean only with an independent look, too.
  const v = world()
  v.items.holds = [item('hold-1')]
  await v.run('timer')
  v.at(1).items.holds = []
  await v.run('timer')
  assert.deepEqual([v.at(1, 6).results('reader'), v.results('watcher')], [['changed', 'unmonitored'], ['changed', 'changed']])
})

test('missing, partial, stale, foreign and torn facts and a failed read are never a clean run', async () => {
  const good = (name: string): Reading => ({ project, name, readMs: monday + HOUR, items: [] })
  const cases: [string, Reading[], string[]][] = [
    ['missing', [good('requests')], ['holds']], ['partial', [good('requests'), { ...good('holds'), items: null }], ['holds']],
    ['stale', [good('requests'), { ...good('holds'), readMs: monday + HOUR - 1 }], ['holds']], ['from later', [good('requests'), { ...good('holds'), readMs: monday + HOUR + 1 }], ['holds']],
    ...[NaN, Infinity, String(monday + HOUR), new Date(monday + HOUR), null, undefined].map((readMs): [string, Reading[], string[]] => ['no time ' + readMs, [good('requests'), { ...good('holds'), readMs: readMs as never }], ['holds']]),
    ['half a millisecond', [good('requests'), { ...good('holds'), readMs: monday + HOUR + 0.5 }], ['holds']], ['other project', [good('requests'), { ...good('holds'), project: 'harbor' }], ['holds']],
    ['twice', [good('requests'), good('holds'), good('holds')], ['holds']], ['torn', [good('requests'), { ...good('holds'), items: [item('a', '1'), item('a', '2')] }], ['holds']], ['nothing', [], ['holds', 'requests']],
    ['a hole', [good('requests'), { ...good('holds'), items: Array(1) }], ['holds']], ['a hole beside an item', [good('requests'), { ...good('holds'), items: Object.assign(Array(2), { 1: item('a') }) }], ['holds']],
    ['no item', [good('requests'), { ...good('holds'), items: [null as never] }], ['holds']], ['no reading', [good('requests'), null as never], ['holds']],
  ]
  for (const [name, readings, gap] of cases) {
    const w = world(), answer = await w.run('timer', { read: async () => readings })
    assert.ok(answer.kind === 'saved', name)
    assert.deepEqual([answer.receipt.result, answer.receipt.gap], ['incomplete', gap], name)
    assert.deepEqual(w.at(0, 6).results(), ['incomplete'], name)
  }
  const w = world()
  for (const read of [() => { throw Error('Tim is private') }, async () => { throw Error('Tim is private') }, async () => null as never]) assert.equal(result(await w.run('timer', { read })), 'saved failed')
  assert.doesNotMatch(w.text(), /Tim/)
  assert.deepEqual(w.at(0, 6).rows().map(({ result, runs }) => [result, runs.length]), [['failed', 3]])
  // A good retry before the deadline counts, and the failed runs stay visible.
  const v = world()
  for (const _ of [1, 2]) await v.run('timer', { run: 'bad', read: async () => { throw Error() } })
  assert.deepEqual([v.saved().checks.get(check)!.runs.length, result(await v.run('executor', { run: 'bad' })), v.reads], [1, 'already saved failed', 0])
  assert.equal(result(await v.run('timer')), 'saved unchanged')
  assert.deepEqual(v.at(0, 6).rows()[0].runs.map(({ result }) => result), ['failed', 'unchanged'])
})

test('the reader cannot take a source off the promise', async () => {
  for (const change of [(names: string[]) => names.pop(), (names: string[]) => names.fill('requests'), (names: string[]) => names.splice(0)]) {
    const w = world(), answer = await runCheck({ project, check, windowUtcMs: monday, run: 'r' }, w.store('timer'), async names => {
      change(names as string[])
      return [{ project, name: 'requests', readMs: w.ms, items: [] }]
    })
    assert.ok(answer.kind === 'saved')
    assert.deepEqual([answer.receipt.result, answer.receipt.gap, w.saved().checks.get(check)!.sources], ['incomplete', ['holds'], ['requests', 'holds']])
  }
  // The host hands out its own records. The promise of the save counts, and the reader still cannot change it.
  const w = world(), live = w.saved(), store: AuditStore = { transact: (_, decide) => decide(live, { ms: w.ms, access: 'write', caller: 'timer', grant: '1', independent: false }) }
  const answer = await runCheck({ project, check, windowUtcMs: monday, run: 'r' }, store, async names => { (names as string[]).pop(); return [{ project, name: 'requests', readMs: w.ms, items: [] }] })
  assert.ok(answer.kind === 'saved')
  assert.deepEqual([answer.receipt.gap, live.checks.get(check)!.sources], [['holds'], ['requests', 'holds']])
})

test('a lost reply gives the first receipt to another login, and a race saves one run', async () => {
  const w = world()
  w.items.holds = [item('hold-1')]
  const store = w.store('executor')
  let calls = 0
  await assert.rejects(runCheck({ project, check, windowUtcMs: monday, run: 'first' }, { transact: (asked, decide) => { w.lose = ++calls === 2; try { return store.transact(asked, decide) } finally { w.lose = false } } }, () => w.read()), /lost reply/)
  const [kept] = w.saved().checks.get(check)!.runs
  assert.equal(kept.found, 1)
  // The next login has other facts. It gets the saved receipt and reads nothing, also days later.
  w.items.holds = []
  for (const run of ['first', 'second']) assert.deepEqual(await w.run('timer', { run }), { kind: 'already saved', receipt: kept })
  w.at(2)
  for (const run of ['first', 'second']) assert.deepEqual(await w.run('timer', { run, windowUtcMs: monday }), { kind: 'already saved', receipt: kept })
  assert.deepEqual([w.reads, kept.by], [1, 'executor'])
  // The same name in another window is another run.
  assert.equal(result(await w.run('timer', { run: 'first' })), 'saved changed')

  const v = world()
  let open = () => {}
  const gate = new Promise<void>(done => { open = done }), read = async () => { await gate; return v.read() }
  const both = [v.run('timer', { read }), v.run('executor', { read })]
  open()
  const answers = await Promise.all(both)
  assert.deepEqual(answers.map(result).sort(), ['already saved unchanged', 'saved unchanged'])
  assert.equal(v.saved().checks.get(check)!.runs.length, 1)
})

test('a run answers for its own window only, also if a later window was saved while it was reading', async () => {
  for (const mondayRun of [true, false]) {
    const w = world()
    const answer = await w.run('timer', { run: 'slow', read: async () => {
      if (mondayRun) await w.run('executor', { run: 'monday' })
      await w.at(1).run('executor', { run: 'tuesday' })
      return w.read()
    } })
    // Monday has its own receipt, or none. The receipt of Tuesday is not an answer.
    if (mondayRun) assert.ok(answer.kind === 'already saved' && answer.receipt.run === 'monday' && answer.receipt.windowUtcMs === monday)
    else assert.deepEqual(answer, { kind: 'late' })
    assert.deepEqual(w.saved().checks.get(check)!.runs.map(({ run }) => run), mondayRun ? ['monday', 'tuesday'] : ['tuesday'])
  }
  const w = world()
  assert.deepEqual([await w.run('timer', { windowUtcMs: monday + DAY }), await w.run('timer', { windowUtcMs: monday + 1 }), await w.run('timer', { windowUtcMs: NaN }), w.reads], [{ kind: 'not due' }, { kind: 'invalid' }, { kind: 'invalid' }, 0])
  assert.deepEqual([await w.at(1).run('timer', { windowUtcMs: monday }), w.reads], [{ kind: 'late' }, 0])
})

test('a look counts only for the windows on its page, and stays what it was: a look in the past', async () => {
  const quiet = async () => { const w = world(); await w.run('timer'); await w.at(1).run('timer'); return w.at(1, 6) }
  let w = await quiet()
  w.audit('watcher', { limit: 1 })
  assert.deepEqual(w.results('reader'), ['unchanged', 'unmonitored'])
  // Pages without a window, a refused page and a look before the first deadline say nothing.
  w = await quiet()
  for (const page of [{ after: 2 }, { after: 99 }, { limit: 0 }]) w.audit('watcher', page)
  auditChecks({ project, check: 'other' }, w.store('watcher'))
  auditChecks({ project: 'harbor', check }, w.store('watcher'))
  assert.deepEqual(w.results('reader'), ['unmonitored', 'unmonitored'])
  w.audit('watcher', { after: 1 })
  assert.deepEqual(w.results('reader'), ['unmonitored', 'unchanged'])
  const early = world({ firstUtcMs: monday + DAY })
  early.audit()
  await early.at(1).run('timer')
  assert.deepEqual(early.at(1, 6).results('reader'), ['unmonitored'])
  // The watcher loses its right. Its past look stays with its time, and the next day has none.
  w = await quiet()
  w.audit()
  delete w.logins.watcher
  await w.at(2).run('timer')
  assert.equal(w.at(2, 6).audit('watcher').kind, 'denied')
  assert.deepEqual(w.rows('reader').map(({ result, watched }) => [result, watched]),
    [...Array(2).fill(['unchanged', { by: 'watcher', atMs: monday + DAY + 6 * HOUR }]), ['unmonitored', undefined]])
})

test('a late or backdated run saves nothing, and the missed day stays', async () => {
  const w = world().at(0, 6)
  assert.deepEqual(w.results(), ['missed'])
  assert.equal(result(await w.run('timer')), 'late')
  // The clock goes back behind the look that already said "missed".
  assert.equal(result(await w.at(0, 5).run('timer')), 'clock moved back')
  assert.equal(w.audit().kind, 'clock moved back')
  assert.equal(result(await w.at(1).run('timer')), 'saved unchanged')
  assert.deepEqual(w.at(1, 6).results(), ['missed', 'unchanged'])
  // It starts in time, and its read ends after the deadline or on the next day.
  for (const [day, hour] of [[2, 6], [3, 1]]) {
    const v = world().at(2)
    assert.equal(result(await v.run('timer', { read: async () => { v.at(day, hour); return v.read() } })), 'late')
    assert.deepEqual(v.at(2, 7 + (day - 2) * 24).results().slice(0, 3), ['missed', 'missed', 'missed'])
  }
  assert.equal(w.reads, 1)
})

test('without a right nothing is read or saved, and a right that ends during the read saves nothing', async () => {
  for (const login of ['nobody', 'reader', 'watcher']) {
    const w = world(), before = w.saved()
    assert.deepEqual([await w.run(login), w.reads, w.saved()], [{ kind: 'denied' }, 0, before], login)
  }
  const w = world(), before = w.saved()
  assert.deepEqual([w.audit('nobody'), auditChecks({ project: 'harbor', check }, w.store('watcher')), await runCheck({ project: 'harbor', check, windowUtcMs: monday, run: 'r' }, w.store('timer'), () => w.read())], Array(3).fill({ kind: 'denied' }))
  assert.deepEqual([w.reads, w.saved()], [0, before])
  // The host answers for another login at the save.
  const u = world(), [one, two] = [u.store('timer'), u.store('executor')]
  let calls = 0
  assert.deepEqual(await runCheck({ project, check, windowUtcMs: monday, run: 'r' }, { transact: (asked, decide) => (++calls === 1 ? one : two).transact(asked, decide) }, () => u.read()), { kind: 'denied' })
  // A new grant for the same login does not continue the old run.
  for (const login of [{ access: 'denied' }, { access: 'read' }, { access: 'write', grant: '2' }] as Login[]) {
    const v = world()
    assert.deepEqual(await v.run('timer', { read: async () => { v.logins.timer = login; return v.read() } }), { kind: 'denied' })
    assert.deepEqual([v.saved().checks.get(check)!.runs, v.at(0, 6).results()], [[], ['missed']])
  }
})

test('an answer is a copy, so its reader cannot change the journal', async () => {
  const w = world().at(0), live = w.saved(), store: AuditStore = { transact: (_, decide) => decide(live, { ms: w.ms, access: 'write', caller: 'timer', grant: '1', independent: false }) }
  const saved = await runCheck({ project, check, windowUtcMs: monday, run: 'r' }, store, () => w.read()), kept = structuredClone(live)
  assert.ok('receipt' in saved)
  saved.receipt.result = 'failed'
  w.at(0, 6)
  const audit = auditChecks({ project, check }, store)
  assert.ok(audit.kind === 'audit')
  audit.windows[0].runs[0].result = 'failed'
  assert.deepEqual(live.checks.get(check)!.runs, kept.checks.get(check)!.runs)
})

test('two items of different sources can have the same ID, and the records and answers have no item', async () => {
  const w = world()
  w.items.requests = [{ id: 'Tim is stuck', digest: 'secret words', by: 'Mia' }]
  w.items.holds = w.items.requests
  const answer = await w.run('timer')
  assert.ok(answer.kind === 'saved')
  assert.deepEqual([answer.receipt.result, answer.receipt.found], ['changed', 2])
  assert.doesNotMatch(w.text() + JSON.stringify([answer, w.at(0, 6).audit()]), /Tim|secret|Mia/)
})

test('a check starts and ends on its windows, and an unusable promise or request says so', async () => {
  const w = world({ firstUtcMs: monday + DAY, untilMs: monday + 3 * DAY })
  assert.equal(result(await w.run('timer')), 'not due')
  assert.equal(result(await w.at(2).run('timer')), 'saved unchanged')
  assert.equal(result(await w.at(3).run('timer')), 'not due')
  assert.deepEqual(w.at(30).rows().map(({ windowUtcMs, result }) => [(windowUtcMs - monday) / DAY, result]), [[1, 'missed'], [2, 'unchanged']])
  for (const change of [{ firstUtcMs: -DAY }, { firstUtcMs: monday + 1 }, { firstUtcMs: NaN }, { withinMs: 0 }, { withinMs: DAY + 1 }, { withinMs: 1.5 }, { sources: [] }, { sources: ['a', 'a'] }, { sources: [' '] }, { sources: 'ab' }, { sources: Object.assign(Array(2), { 1: 'requests' }) }, { sources: Array(1) }, { sources: ['requests', undefined] }, { sources: undefined }, { untilMs: NaN }, { untilMs: monday }, { untilMs: monday - DAY }, { untilMs: null }, { firstUtcMs: String(monday) }, { firstUtcMs: Infinity }, { withinMs: String(HOUR) }, { untilMs: monday + 1 }, { period: 'yearly' }, { period: 'constructor' }, { period: undefined }]) {
    const v = world(change)
    assert.deepEqual([await v.run('timer'), v.audit(), v.reads], [{ kind: 'invalid' }, { kind: 'invalid' }, 0], JSON.stringify(change))
  }
  const v = world()
  for (const page of [{ after: -1 }, { after: 0.5 }, { limit: 0 }, { limit: 1001 }]) assert.deepEqual(v.audit('watcher', page), { kind: 'invalid' })
  assert.deepEqual(await v.run('timer', { run: ' ' }), { kind: 'invalid' })
  assert.deepEqual([auditChecks({ project, check: 'other' }, v.store('watcher')), await runCheck({ project, check: 'other', windowUtcMs: monday, run: 'r' }, v.store('timer'), () => v.read())], Array(2).fill({ kind: 'unknown check' }))
  // Long before the first window there is no row, and a host without a login or a clock is refused.
  assert.deepEqual(world({ firstUtcMs: monday + 9 * DAY }).audit(), { kind: 'audit', windows: [], more: false })
  const store = v.store('timer')
  for (const broken of [{ caller: ' ' }, { grant: '' }, { ms: NaN }]) {
    const host: AuditStore = { transact: (asked, decide) => store.transact(asked, (state, now) => decide(state, { ...now, ...broken })) }
    assert.deepEqual([auditChecks({ project, check }, host), await runCheck({ project, check, windowUtcMs: monday, run: 'r' }, host, () => v.read()), v.saved().checks.get(check)!.runs], [{ kind: 'invalid' }, { kind: 'invalid' }, []])
  }
  // Hours and weeks use the same windows as the other triggers.
  for (const [period, length] of [['hourly', HOUR], ['weekly', 7 * DAY]] as const) {
    const u = world({ period, withinMs: length })
    u.ms = monday + 2 * length
    assert.deepEqual(u.rows().map(({ windowUtcMs }) => windowUtcMs), [monday, monday + length], period)
  }
})

// What one day can bring. "seen" is the digest that the source had when the run was complete.
const days = { nothing: [], same: ['ok'], other: ['ok 2'], failed: ['fail'], partial: ['gap'], 'failed, then same': ['fail', 'ok'], late: ['late'] } as const
type Day = keyof typeof days
const watchers = ['none', 'the runner', 'independent'] as const

/** Written from the promises. It never calls the code. */
function expected(story: readonly Day[], watcher: typeof watchers[number]) {
  let last = ''
  return story.map(day => {
    if (day === 'nothing' || day === 'late') return 'missed'
    if (day === 'failed') return 'failed'
    if (day === 'partial') return 'incomplete'
    const now = day === 'other' ? '2' : '1', before = last
    last = now
    return now !== before ? 'changed' : watcher === 'independent' ? 'unchanged' : 'unmonitored'
  })
}

test('all 1,029 stories of three days agree with the written promise, and a check of the newest window alone does not', async () => {
  const names = Object.keys(days) as Day[], counts: Record<string, number> = {}
  let stories = 0, weaker = 0
  for (const a of names) for (const b of names) for (const c of names) for (const watcher of watchers) {
    const w = world(), story = [a, b, c]
    for (const [day, name] of story.entries()) for (const [turn, step] of days[name].entries()) {
      w.at(day, step === 'late' ? 7 : 1 + turn).items = { requests: [], holds: step === 'gap' ? null : [item('hold', step === 'ok 2' ? '2' : '1')] }
      await w.run('timer', step === 'fail' ? { read: async () => { throw Error() } } : {})
    }
    if (watcher === 'the runner') w.logins.timer.independent = true
    const rows = w.at(2, 8).results(watcher === 'independent' ? 'watcher' : watcher === 'none' ? 'reader' : 'timer'), wanted = expected(story, watcher)
    assert.deepEqual(rows, wanted, JSON.stringify([story, watcher]))
    for (const row of rows) counts[row] = (counts[row] ?? 0) + 1
    // The weaker rule: a run in the newest window answers for the days before it.
    if (!['missed', 'failed', 'incomplete'].includes(rows[2]) && wanted.slice(0, 2).some(row => ['missed', 'failed', 'incomplete'].includes(row))) weaker++
    stories++
  }
  assert.deepEqual([stories, weaker], [1029, 360])
  assert.deepEqual(counts, { changed: 1053, failed: 441, incomplete: 441, missed: 882, unchanged: 90, unmonitored: 180 })
})
