// A daily check reads the open promises. It must not report "nothing open" when it could not look.
// recoverPromise, runCheck and auditChecks are real. The ticket facts, the grants, the clock, the logins, the host's reader and the saved bytes are simulated.
// One ticket, and a grant that always fits it: only its expiry and a revoked right are tried. A restart is a new host over the same bytes. No process, timer or service runs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { decide } from '../../group-tickets/src/decide.ts'
import { recoverPromise, type PromiseJournal } from '../../group-tickets/src/promises.ts'
import { auditChecks, runCheck, type AuditState, type AuditStore, type Reading } from '../audit.ts'
import { windowStart } from '../plan.ts'

const HOUR = 3_600_000, DAY = 24 * HOUR, MONDAY = Date.UTC(2026, 11, 21), project = 'game', check = 'open promises', source = 'promises'
const ticket = { scope: project, ref: 'T', generation: '1' }
const binding = { ...ticket, outcome: 'door', version: 1, workKey: 'paint', attempt: 'A', claimGeneration: 'c1', recipient: 'creator', destination: 'inbox-1', status: 'active' } as const
type Promised = PromiseJournal['promises'][number]
type Report = NonNullable<PromiseJournal['report']>

/** What the owners of the ticket say. `listed` is false when a part of the promise list could not be read. */
type Facts = { journal: Omit<PromiseJournal, 'atMs'>, listed: boolean, grantUntilMs: number }
function interrupted(): Facts {
  return { listed: true, grantUntilMs: MONDAY + 30 * DAY, journal: {
    ...ticket, revision: 'r1', attempt: 'A', publishedHead: null, promises: [binding], holds: {}, notifications: new Map(), receipts: new Map(),
    report: { ...ticket, revision: 'r1', attempt: 'A', claimGeneration: 'c1', stop: 'interrupted', progress: null, branch: null },
    evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'stopped', ready: true, automatic: true, granted: true, competingOffer: false,
      labels: [], steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null },
  } }
}
const status = (value: Promised['status']) => (facts: Facts) => { facts.journal.promises = [{ ...binding, status: value }] }
const evidence = (change: Partial<PromiseJournal['evidence']>) => (facts: Facts) => { facts.journal.evidence = { ...facts.journal.evidence, ...change } }
const pull = { id: '4', head: 'h1', base: 'main', contribution: 'c', state: 'review' } as const
const report = (change: Partial<Report>) => (facts: Facts) => { facts.journal.report = { ...facts.journal.report!, ...change } }

type Items = Reading['items']
type Convert = (facts: Facts, atMs: number) => Items
function ask({ journal, grantUntilMs }: Facts, atMs: number, promise: Promised) {
  const input = { ...promise, actor: 'auditor' }
  return recoverPromise(input, { ...journal, atMs }, { ...input, revision: journal.revision, expiresAtMs: grantUntilMs, notify: false })
}
const item = ({ outcome, workKey }: Promised, answer: object) =>
  ({ id: JSON.stringify([outcome, workKey]), digest: createHash('sha256').update(JSON.stringify(answer)).digest('hex'), by: 'tickets' })

function covered({ journal }: Facts, atMs: number, { workKey }: Promised) {
  const steps = journal.evidence.steps.filter(({ id }) => id === workKey)
  return steps.length > 0 && decide({ ...journal, atMs, evidence: { ...journal.evidence, steps } }).coverage.complete
}
/**
 * What a host must do: a known open promise is an item, also when its outcome is unresolved. A gap in its evidence makes the whole source unread.
 * The answer names only its first reason, so a gap can hide behind it. `decide` shows most of these gaps for the promise's own step. A pull without a head, or a blank
 * branch, progress or published head, can still hide behind `attempt` or `claim`. The promise stays listed then. A list without an open promise needs no evidence.
 */
const honest: Convert = (facts, atMs) => {
  if (!facts.listed || facts.journal.evidence.granted !== true || atMs >= facts.grantUntilMs) return null
  const found: NonNullable<Items>[number][] = []
  for (const promise of facts.journal.promises) {
    if (promise.status === 'withdrawn' || promise.status === 'replaced') continue
    const answer = ask(facts, atMs, promise)
    if (answer.status === 'withheld' || facts.journal.report === null || !covered(facts, atMs, promise)) return null
    if (answer.status === 'unresolved' && ['stale', 'coverage'].includes(answer.reason)) return null
    found.push(item(promise, answer))
  }
  return found
}
/** The control: what an interactive view may do. It drops each answer that it did not get. */
const dropped: Convert = (facts, atMs) => facts.journal.promises.flatMap(promise => {
  const answer = ask(facts, atMs, promise)
  return answer.status === 'withheld' ? [] : [item(promise, answer)]
})

/** One host process. Only `bytes` are left after a restart. */
class Host {
  ms = MONDAY + HOUR; reads = 0; lose = false; bytes: Uint8Array; facts: Facts; convert: Convert
  constructor(facts: Facts, convert = honest, bytes?: Uint8Array) {
    this.facts = facts
    this.convert = convert
    this.bytes = bytes ?? serialize({ checks: new Map([[check, { period: 'daily', firstUtcMs: MONDAY, withinMs: 6 * HOUR, sources: [source], runs: [], looks: new Map(), clockMs: 0 }]]) } satisfies AuditState)
  }
  store(caller: string): AuditStore {
    return { transact: (_, decide) => {
      const state: AuditState = deserialize(this.bytes)
      const answer = decide(state, { ms: this.ms, access: caller === 'timer' ? 'write' : 'read', caller, grant: '1', independent: caller === 'watcher' })
      this.bytes = serialize(state)
      // `lose` is for the save after a read, or for a look. The bytes are safe and the answer is not.
      if (this.lose && (this.reads || caller === 'watcher')) throw Error('lost reply')
      return answer
    } }
  }
  run(run: string, windowUtcMs = windowStart('daily', this.ms)) {
    return runCheck({ project, check, windowUtcMs, run }, this.store('timer'), async names => {
      this.reads++
      return names.map(name => ({ project, name, readMs: this.ms, items: this.convert(this.facts, this.ms) }))
    })
  }
  look(after = 0) {
    const audit = auditChecks({ project, check, after }, this.store('watcher'))
    assert.ok(audit.kind === 'audit', audit.kind)
    return audit.windows
  }
  at(day: number, hour = 1) { this.ms = MONDAY + day * DAY + hour * HOUR; return this }
  restart(day: number, hour = 1) { return new Host(this.facts, this.convert, this.bytes).at(day, hour) }
}
function receipt(answer: Awaited<ReturnType<typeof runCheck>>, kind = 'saved') {
  assert.ok('receipt' in answer, answer.kind)
  assert.equal(answer.kind, kind)
  return answer.receipt
}

type Want = 'withheld' | 'interrupted' | 'unresolved' | null
const cases: [name: string, change: (facts: Facts) => void, answer: Want, result: string, found?: number][] = [
  ['no promise at all', facts => { facts.journal.promises = [] }, null, 'unchanged', 0],
  ['only a withdrawn promise', status('withdrawn'), 'withheld', 'unchanged', 0],
  ['only a replaced promise', status('replaced'), 'withheld', 'unchanged', 0],
  ['an interrupted promise', () => {}, 'interrupted', 'changed', 1],
  ['a stop that nobody confirmed', report({ stop: null }), 'unresolved', 'changed', 1],
  ['a claim that is not clear', evidence({ competingOffer: true }), 'unresolved', 'changed', 1],
  ['a proof that is not settled', evidence({ proof: 'merged' }), 'unresolved', 'changed', 1],
  ['a pull with another head', evidence({ prs: [pull] }), 'unresolved', 'changed', 1],
  ['a reader that expired', facts => { facts.grantUntilMs = MONDAY + HOUR }, 'withheld', 'incomplete'],
  ['a reader that expired, over a list with nothing open', facts => { facts.grantUntilMs = MONDAY + HOUR; status('withdrawn')(facts) }, 'withheld', 'incomplete'],
  ['a right that was revoked', evidence({ granted: false }), 'withheld', 'incomplete'],
  ['a right that was revoked, over a list with nothing open', facts => { evidence({ granted: false })(facts); status('withdrawn')(facts) }, 'withheld', 'incomplete'],
  ['a link that is not settled', status('unsettled'), 'withheld', 'incomplete'],
  ['a promise list with a missing part', facts => { facts.listed = false }, 'interrupted', 'incomplete'],
  ['an empty promise list with a missing part', facts => { facts.listed = false; facts.journal.promises = [] }, null, 'incomplete'],
  ['a report that could not be read', facts => { facts.journal.report = null }, 'unresolved', 'incomplete'],
  ['a report of an older revision', report({ revision: 'r0' }), 'unresolved', 'incomplete'],
  ['evidence with a missing part', evidence({ complete: false }), 'unresolved', 'incomplete'],
  ['a pull without a head', evidence({ prs: [{ ...pull, head: '' }] }), 'unresolved', 'incomplete'],
  ['a missing part behind a claim that is not clear', evidence({ complete: false, competingOffer: true }), 'unresolved', 'incomplete'],
  ['unread prerequisites behind a stop that nobody confirmed', facts => { evidence({ steps: [{ id: 'paint', prerequisiteCoverage: 'unavailable', prerequisites: [] }] })(facts); report({ stop: null })(facts) }, 'unresolved', 'incomplete'],
  ['a missing step behind a stop that nobody confirmed', facts => { evidence({ steps: [] })(facts); report({ stop: null })(facts) }, 'unresolved', 'incomplete'],
  ['unread prerequisites of another step', evidence({ steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }, { id: 'sound', prerequisiteCoverage: 'unavailable', prerequisites: [] }] }), 'interrupted', 'changed', 1],
  ['an owner that could not be read', evidence({ owner: 'unknown' }), 'unresolved', 'incomplete'],
  ['nothing open, and evidence that nobody needs is missing', facts => { evidence({ complete: false })(facts); status('withdrawn')(facts) }, 'withheld', 'unchanged', 0],
]
async function first([, change]: typeof cases[number], convert: Convert) {
  const facts = interrupted()
  change(facts)
  const host = new Host(facts, convert), [promise] = facts.journal.promises
  return { answer: promise ? ask(facts, host.ms, promise).status : null, saved: receipt(await host.run('wake-1')) }
}

test('only a complete look at the promises can say that nothing is open', async t => {
  for (const row of cases) await t.test(row[0], async () => {
    const [, , want, result, found] = row, { answer, saved } = await first(row, honest)
    assert.equal(answer, want)
    assert.deepEqual([saved.result, saved.found, saved.gap], [result, found, result === 'incomplete' ? [source] : undefined])
  })
})

test('control: a host that drops what it could not read reports these gaps as nothing open', async () => {
  const wrong: string[] = []
  for (const row of cases) {
    const { saved } = await first(row, dropped)
    if (row[3] === 'incomplete' && saved.result === 'unchanged') {
      assert.deepEqual([saved.found, saved.gap], [0, undefined])
      wrong.push(row[0])
    }
  }
  assert.deepEqual(wrong, [
    'a reader that expired', 'a reader that expired, over a list with nothing open', 'a right that was revoked',
    'a right that was revoked, over a list with nothing open', 'a link that is not settled', 'an empty promise list with a missing part'])
})

test('a reader that gets its right back completes the same window, and the gap stays visible', async () => {
  const facts = interrupted(), host = new Host(facts)
  facts.grantUntilMs = host.ms
  assert.equal(receipt(await host.run('wake-1')).result, 'incomplete')
  facts.grantUntilMs = MONDAY + 30 * DAY
  // The first name keeps its own answer. Only a new try reads again.
  assert.equal(receipt(await host.run('wake-1'), 'already saved').result, 'incomplete')
  assert.equal(host.reads, 1)
  const again = receipt(await host.run('wake-2'))
  assert.deepEqual([again.result, again.found, host.reads], ['changed', 1, 2])
  const [row] = host.at(0, 6).look()
  assert.deepEqual([row.result, row.runs.map(({ result }) => result)], ['changed', ['incomplete', 'changed']])
  // The right ends again the next day. The open promise did not go away, and the next complete look compares with Monday.
  facts.grantUntilMs = host.at(1).ms
  assert.equal(receipt(await host.run('wake-3')).result, 'incomplete')
  facts.grantUntilMs = MONDAY + 30 * DAY
  const quiet = receipt(await host.run('wake-4'))
  assert.deepEqual([quiet.result, quiet.found], ['unchanged', 1])
  // The same promise with another answer is a change. Its number is not.
  facts.journal.report!.progress = 'checkpoint'
  const moved = receipt(await host.at(2).run('wake-5'))
  assert.deepEqual([moved.result, moved.found], ['changed', 1])
  facts.journal.promises = [{ ...binding, status: 'withdrawn' }]
  const empty = receipt(await host.at(3).run('wake-6'))
  assert.deepEqual([empty.result, empty.found], ['changed', 0])
})

for (const [name, expired, result] of [['incomplete', true, 'incomplete'], ['complete', false, 'changed']] as const) {
  test(`a lost reply of a saved ${name} check gives the first receipt again and reads nothing`, async () => {
    const facts = interrupted(), host = new Host(facts)
    if (expired) facts.grantUntilMs = host.ms
    host.lose = true
    await assert.rejects(host.run('wake-1'), /lost reply/)
    // The facts are different now. The receipt is about the first look.
    facts.grantUntilMs = MONDAY + 30 * DAY
    facts.journal.promises = []
    const next = host.restart(0, 2), saved = receipt(await next.run('wake-1'), 'already saved')
    assert.deepEqual([saved.result, saved.savedMs, saved.run, next.reads], [result, MONDAY + HOUR, 'wake-1', 0])
    // Also days later, for its own window.
    const late = next.restart(3)
    assert.deepEqual(receipt(await late.run('wake-1', MONDAY), 'already saved'), saved)
    assert.equal(late.reads, 0)
    assert.deepEqual(late.look()[0].runs, [saved])
  })
}

test('a skipped window is missed once, also after a lost look, a restart and a good later day', async () => {
  const facts = interrupted(), monday = new Host(facts)
  assert.equal(receipt(await monday.run('wake-1')).result, 'changed')
  // Nobody runs Tuesday. Before its deadline it is not missed yet.
  const tuesday = monday.restart(1, 5)
  assert.deepEqual(tuesday.look().map(({ result }) => result), ['changed'])
  // A late wake cannot fill it, and it reads nothing.
  tuesday.at(1, 6)
  assert.equal((await tuesday.run('wake-2')).kind, 'late')
  assert.equal(tuesday.reads, 0)
  tuesday.lose = true
  assert.throws(() => tuesday.look(1), /lost reply/)

  const wednesday = tuesday.restart(2)
  const reported = new Set<string>()
  /** A simulated reader. It saves each key with its report, so the same row in another page gives no second report. */
  function news(host: Host, after: number) {
    const keys = host.look(after).filter(({ result }) => result === 'missed').map(({ key }) => key).filter(key => !reported.has(key))
    for (const key of keys) reported.add(key)
    return keys
  }
  const key = JSON.stringify([project, check, MONDAY + DAY])
  assert.deepEqual(news(wednesday, 1), [key])
  assert.equal(receipt(await wednesday.run('wake-3')).result, 'unchanged')
  // The reader restarts and lost its position. The row has the same key. After its position the row does not come again.
  const later = wednesday.restart(2, 6)
  assert.deepEqual([news(later, 1), news(later, 0)], [[], []])
  assert.deepEqual(later.look(2).map(({ position, result }) => [position, result]), [[3, 'unchanged']])
  // A look from the start shows the same row at the same place, and Wednesday did not repair it.
  const rows = later.look()
  assert.deepEqual(rows.map(({ position, result }) => [position, result]), [[1, 'changed'], [2, 'missed'], [3, 'unchanged']])
  assert.deepEqual([rows[1].key, rows[1].runs, rows[1].watched], [key, [], { by: 'watcher', atMs: MONDAY + DAY + 6 * HOUR }])
  // Tuesday cannot be filled from Wednesday.
  assert.equal((await later.run('wake-4', MONDAY + DAY)).kind, 'late')
  assert.deepEqual(later.look(), rows)
})
