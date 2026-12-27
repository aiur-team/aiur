// Three readers of one ledger. Ledger, ticket costs, prices, command line and HTTP routes are the real ones. Tracker, providers, runners, rate tables and the budget reader are simulated.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { invokeCommand } from '../../cli/invoke.ts'
import { emitResult } from '../../cli/output.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { dispatchScoped } from '../../web-api-host/dispatch.ts'
import { mountHttp } from '../../web-api-host/routes.ts'
import { applyMeasurement, assignAttempt, usage, type Assignment, type FindRates, type Ledger, type Measurement } from '../events.ts'
import type { Rates } from '../price.ts'

/** One breakdown of one ticket, or one attempt that needs no ticket. */
export type Query = { by: 'attempt' | 'model', ticket: string, snapshot: string, rates: string } | { by: 'attempt', ref: string }
type Costs = Exclude<ReturnType<typeof usage.ticketCosts>, string>
type Attempt = Exclude<ReturnType<typeof usage.attempt>, string>
type Failure = 'forbidden' | 'unavailable' | 'noRecord'
/** Amounts are text or null. null means unknown, and it is never shown as zero. */
export type Breakdown = { by: string, rows: Costs['attempts'] | Costs['models'] | Attempt[], totals: Costs['totals'] | null, unattributed: Costs['unattributed'], complete: boolean }
export type Reader = (query: Query) => Promise<Breakdown | Failure>

/**
 * Ask every reader the same question. A difference is reported, and no reader is preferred.
 * @returns The common answer, or `differs` with the answer of each reader.
 */
export async function compareTicketReads(query: Query, readers: Readonly<Record<string, Reader>>) {
  const answers = await Promise.all(Object.entries(readers).map(async ([name, read]) => [name, await read({ ...query })] as const))
  if (!answers.length) throw new TypeError('no reader')
  const [[, answer]] = answers
  return answers.every(([, other]) => isDeepStrictEqual(other, answer)) ? answer : { differs: Object.fromEntries(answers) }
}

/** The one read behind every reader. It picks a breakdown and calculates nothing. */
function readBreakdown(project: string, query: Query, ledger: Ledger, find: FindRates): Breakdown | Failure {
  if ('ref' in query) {
    const found = usage.attempt({ usageRef: query.ref }, ledger)
    if (typeof found === 'string') return found
    // The reader is for one project.
    return found.complete && found.project !== project ? 'unavailable' : { by: 'attempt', rows: [found], totals: null, unattributed: [], complete: found.complete }
  }
  const found = usage.ticketCosts({ project, ticket: query.ticket, snapshot: query.snapshot, rateRevision: query.rates }, ledger, find)
  if (typeof found === 'string') return found
  return { by: query.by, rows: query.by === 'attempt' ? found.attempts : found.models, totals: found.totals, unattributed: found.unattributed, complete: found.complete }
}

const statuses: Record<Failure, number> = { forbidden: 403, noRecord: 404, unavailable: 503 }
const operation = { owner: 'group-usage', operation: 'usage.breakdown', major: 1, effect: 'read' }
const string = { type: 'string' }, words = { by: string, ticket: string, snapshot: string, rates: string, ref: string }
const declared = { ...operation, inputSchema: { type: 'object', properties: words, required: ['by'] }, resultSchema: { type: 'object' },
  errorCodes: ['forbidden', 'unavailable', 'noRecord'], examples: [{ input: { by: 'attempt' }, error: 'unavailable' }] }
const cli = { path: ['usage', 'breakdown'], options: words, help: 'Read what a ticket used', example: 'aiur usage breakdown --by model --ticket T42 --snapshot S1 --rates p1', entryRef: 'usage/breakdown' }
const http = { method: 'GET', version: 'v1', path: '/usage/breakdown', permission: 'usage:read', projection: ['by', 'rows', 'totals', 'unattributed', 'complete'] }

/** The three readers on one host. `printed` keeps the exact text that a person or a client gets. */
function readersOf(project: string, ledger: Ledger, find: FindRates = findRates) {
  const printed: string[] = [], scope = { project, actor: 'operator', grant: 'g1' }
  const owner = (input: unknown) => readBreakdown(project, input as Query, ledger, find)
  const lookup = () => ({ ...operation, load: async () => ({ ...operation, invoke(input: unknown) {
    const value = owner(input)
    return typeof value === 'string' ? { ok: false as const, code: value } : { ok: true as const, value }
  } }) })
  const grant = { viewer: 'operator', project, revision: 'g1', operation: operation.operation, permission: http.permission }
  const serve = mountHttp({ selected: [operation.operation], validateOperation, authorize: () => grant,
    installed: new Map([[operation.operation, { declaration: JSON.stringify({ ...declared, http }), load: () => (request, scope, route) => dispatchScoped({
      request, scope, route, project, ticket: 'breakdown', current: () => ({ ...grant, ticket: 'breakdown' }),
      load: () => () => {
        const fields = owner(Object.fromEntries(new URL(request.url).searchParams))
        if (typeof fields === 'string') return { status: statuses[fields], error: fields }
        return { revision: 'g1', fields }
      },
    }) }]]) })
  const readers: Record<string, Reader> = {
    async cli(query) {
      const argv = [...cli.path, ...Object.entries(query).flatMap(([name, value]) => ['--' + name, value]), '--json']
      const reply = await invokeCommand({ argv, scope, selected: [{ ...declared, cli }], validateOperation, lookup })
      let line = ''
      const stderr = { write: () => assert.fail('unexpected warning') }
      const status = emitResult({ ...reply, stdout: { write: text => { line += text } }, stderr })
      // The text for people comes from the same outcome.
      emitResult({ ...reply, json: false, stdout: { write: text => printed.push(text) }, stderr })
      printed.push(line)
      const outcome = JSON.parse(line)
      assert.equal(status, outcome.ok ? 0 : 1)
      return outcome.ok ? outcome.value : outcome.code
    },
    async http(query) {
      const response = await serve(new Request('https://fixture.invalid/api/v1/usage/breakdown?' + new URLSearchParams(query)))
      const body = await response.text(), { revision, error, ...fields } = JSON.parse(body)
      printed.push(body)
      assert.equal(response.status, error ? statuses[error as Failure] : 200)
      return error ?? fields
    },
    // BO-25 runs in the same process, so it needs no text form.
    budget: async query => owner(query),
  }
  return { readers, printed, compare: (query: Query) => compareTicketReads(query, readers) }
}

const A = { project: 'orchard', provider: 'service', run: 'R1', attempt: '1', account: 'team-account', unit: 'turns' }
const large = { family: 'large', release: 'large-2' }, small = { family: 'small', release: 'small-5' }
const prices: Record<string, Rates['perMillion']> = { 'p1/large-2': { input: '2' }, 'p1/small-5': { output: '10' }, 'p2/large-2': { input: '20' }, 'p2/small-5': { output: '10' } }
const findRates: FindRates = ({ release }, revision) => prices[revision + '/' + release] && { revision, currency: 'USD', perMillion: prices[revision + '/' + release] }

function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ticket-read-')), path = join(root, 'owner.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function open() {
    const db = new DatabaseSync(path, { timeout: 5000 })
    t.after(() => { if (db.isOpen) db.close() })
    return db
  }
  const db = open(), granted = new Set(['orchard']), ledger: Ledger = { db, permits: project => granted.has(project) }
  let event = 0
  function measure(amount: number | null, change: Partial<Measurement> = {}) {
    const receipt = applyMeasurement({ ...A, stream: 'session-' + (change.attempt ?? A.attempt), kind: 'event', epoch: 1, event: ++event, version: 1, amount, ...change }, db)
    assert.ok(typeof receipt === 'object')
    return receipt
  }
  function assign(change: Partial<Assignment> = {}) {
    const { account, unit, ...name } = A, saved = assignAttempt({ ...name, ticket: 'T42', model: large, version: 1, ...change }, db)
    assert.ok(typeof saved === 'object')
    return saved.snapshot
  }
  /** The newest snapshot, also after a record of another table. */
  function last() {
    const { id, n } = db.prepare('SELECT id, (SELECT max(position) FROM (SELECT position FROM measurements UNION SELECT position FROM assignments)) AS n FROM usage_ledger').get()!
    return id + '/' + n
  }
  /** Every count of one attempt, and its charge in 1/100 USD. Returns the last snapshot. */
  function use(attempt: string, input: number, output: number, cents: number, change: Partial<Measurement> = {}) {
    for (const [unit, amount] of Object.entries({ 'tokens.input': input, 'tokens.cached': 0, 'tokens.cacheWrite': 0, 'tokens.output': output })) measure(amount, { attempt, unit, ...change })
    return measure(cents, { attempt, unit: 'charge.USD.2', ...change }).snapshot
  }
  /** Attempt 1 used the large model and attempt 2 the small one. */
  function two() {
    use('1', 200, 0, 30)
    use('2', 0, 41, 12)
    assign()
    return assign({ attempt: '2', model: small })
  }
  return { root, db, open, granted, ledger, measure, assign, last, use, two, ...readersOf('orchard', ledger) }
}
type World = ReturnType<typeof world>
const by = (kind: 'attempt' | 'model', snapshot: string, ticket = 'T42', rates = 'p1'): Query => ({ by: kind, ticket, snapshot, rates })
/** Both breakdowns of all three readers, and the direct read. Their totals and gaps are the same. */
async function costs(w: World, snapshot: string, ticket = 'T42', rates = 'p1') {
  const direct = usage.ticketCosts({ project: 'orchard', ticket, snapshot, rateRevision: rates }, w.ledger, findRates)
  assert.ok(typeof direct === 'object', String(direct))
  const { attempts, models, totals, unattributed, complete } = direct
  assert.deepEqual(await w.compare(by('attempt', snapshot, ticket, rates)), { by: 'attempt', rows: attempts, totals, unattributed, complete })
  assert.deepEqual(await w.compare(by('model', snapshot, ticket, rates)), { by: 'model', rows: models, totals, unattributed, complete })
  return direct
}
const unknown = { units: null, reported: null, estimate: null }

test('all readers show the reported charge and the equivalent price apart, bound to attempts and observed models', async t => {
  const w = world(t), first = w.two(), found = await costs(w, first), rows = () => w.db.prepare('SELECT count(*) AS n FROM measurements').get()!.n, before = rows()
  assert.deepEqual([found.complete, found.totals.reported, found.totals.estimate], [true, { USD: '0.42' }, { USD: '0.00081' }])
  assert.deepEqual(found.totals.units, { 'charge.USD.2': '42', 'tokens.cacheWrite': '0', 'tokens.cached': '0', 'tokens.input': '200', 'tokens.output': '41' })
  assert.deepEqual(found.attempts.map(({ attempt, model, reported, estimate, gaps }) => ({ attempt, model, reported, estimate, gaps })), [
    { attempt: '1', model: { provider: 'service', ...large }, reported: { USD: '0.3' }, estimate: { USD: '0.0004' }, gaps: [] },
    { attempt: '2', model: { provider: 'service', ...small }, reported: { USD: '0.12' }, estimate: { USD: '0.00041' }, gaps: [] }])
  assert.deepEqual(found.models.map(({ model, attempts, reported, estimate }) => ({ release: model?.release, attempts, reported, estimate })), [
    { release: 'large-2', attempts: 1, reported: { USD: '0.3' }, estimate: { USD: '0.0004' } }, { release: 'small-5', attempts: 1, reported: { USD: '0.12' }, estimate: { USD: '0.00041' } }])
  // Each amount leads back to its own measurement.
  for (const { attempt, accounts } of found.attempts) for (const { usageRef, unit, actual } of accounts.flatMap(one => one.usage)) {
    const proof = usage.attempt({ usageRef: usageRef! }, w.ledger)
    assert.ok(typeof proof === 'object' && proof.complete)
    assert.deepEqual([proof.attempt, proof.unit, proof.actual, proof.snapshot], [attempt, unit, actual, first])
  }
  // A second attempt with the same model joins its row. A new price changes only the estimate.
  w.use('3', 100, 0, 1)
  const later = w.assign({ attempt: '3' }), more = await costs(w, later, 'T42', 'p2')
  assert.deepEqual([more.models.map(row => [row.model!.release, row.attempts]), more.totals.reported, more.totals.estimate], [[['large-2', 2], ['small-5', 1]], { USD: '0.43' }, { USD: '0.00641' }])
  assert.deepEqual(await costs(w, first), found)
  assert.equal(Number(rows()) - Number(before), 5)
})

test('a correction of a count or a model belongs to a later snapshot', async t => {
  const w = world(t)
  w.measure(200, { unit: 'tokens.input', event: 1 })
  w.measure(0, { unit: 'tokens.output' })
  for (const unit of ['tokens.cached', 'tokens.cacheWrite']) w.measure(0, { unit })
  const first = w.assign({ model: null }), before = await costs(w, first)
  assert.deepEqual([before.attempts[0].model, before.attempts[0].gaps, before.totals.estimate, before.totals.units!['tokens.input'], before.complete], [null, ['missing charge', 'unknown model'], null, '200', false])
  // Without a charge the reported sum is unknown and not free.
  assert.equal(before.totals.reported, null)
  const second = w.assign({ version: 2 }), third = w.measure(300, { unit: 'tokens.input', event: 1, version: 2 }).snapshot
  assert.deepEqual([(await costs(w, second)).totals.estimate, (await costs(w, third)).totals.estimate, await costs(w, first)], [{ USD: '0.0004' }, { USD: '0.0006' }, before])
  // A unit that was measured later is not part of an earlier snapshot.
  w.measure(1, { unit: 'searches' })
  assert.deepEqual(await costs(w, first), before)
  // The attempt moves to another ticket.
  const moved = w.assign({ version: 3, ticket: 'T43' })
  assert.deepEqual([await w.compare(by('attempt', moved)), (await costs(w, moved, 'T43')).totals.estimate, (await costs(w, third)).attempts.length], ['noRecord', { USD: '0.0006' }, 1])
  // A repeated record is no new one, and an older version changes nothing.
  assert.equal(w.assign({ version: 3, ticket: 'T43' }), moved)
  assert.equal((await costs(w, w.assign({ version: 1, model: small }), 'T43')).attempts[0].model?.release, 'large-2')
})

test('a swapped or contradictory assignment is named, also if the sum agrees', async t => {
  const w = world(t), good = await costs(w, w.two())
  // Another writer exchanges the two models. All charges and counts stay the same.
  w.assign({ model: small })
  const swapped = await costs(w, w.assign({ attempt: '2', model: large }))
  assert.deepEqual([swapped.totals.units, swapped.totals.reported], [good.totals.units, good.totals.reported])
  assert.deepEqual([swapped.complete, swapped.totals.estimate, swapped.attempts.map(row => [row.model, row.gaps]), swapped.models.map(row => row.attempts)], [false, null, [[null, ['two models']], [null, ['two models']]], [2]])
  // A reader that exchanges them itself is caught by the comparison.
  w.assign({ version: 2 })
  const last = w.assign({ attempt: '2', model: small, version: 2 })
  const wrong: Reader = async query => {
    const found = await w.readers.budget(query)
    if (typeof found === 'string') return found
    const [one, two] = found.rows as Costs['attempts']
    return { ...found, rows: [{ ...one, model: two.model }, { ...two, model: one.model }] }
  }
  assert.ok('differs' in Object(await compareTicketReads(by('attempt', last), { ...w.readers, wrong })))
  assert.equal((await costs(w, last)).complete, true)
  // Two tickets claim one attempt. It is certain for neither.
  const both = w.assign({ version: 2, ticket: 'T43' })
  for (const ticket of ['T42', 'T43']) {
    const found = await costs(w, both, ticket), row = found.attempts.find(({ attempt }) => attempt === '1')!
    assert.deepEqual([row.gaps, row.units, row.reported, row.estimate, found.totals, found.complete], [['two tickets'], null, null, null, unknown, false])
  }
})

test('a missing count, model, rate or measurement makes the sum unknown and keeps the known rows', async t => {
  const w = world(t)
  w.two()
  const gaps = async (snapshot: string, rates = 'p1') => { const found = await costs(w, snapshot, 'T42', rates); return [found.attempts.at(-1)!.gaps, found.totals.estimate, found.complete, found.attempts[0].estimate?.USD] }
  const lost = w.assign({ attempt: '3' })
  assert.deepEqual([await gaps(lost), (await costs(w, lost)).totals], [[['no evidence'], null, false, '0.0004'], unknown])
  assert.deepEqual(await gaps(w.measure(5, { attempt: '3', unit: 'tokens.input' }).snapshot), [['missing charge', 'missing count or rate'], null, false, '0.0004'])
  // A small charge keeps its zeros.
  const cent = await costs(w, w.measure(5, { attempt: '7', unit: 'charge.USD.4' }).snapshot)
  assert.deepEqual(cent.unattributed[0].reported, { USD: '0.0005' })
  assert.deepEqual(await gaps(w.measure(5, { attempt: '3', unit: 'charge.USD.0' }).snapshot), [['missing count or rate'], null, false, '0.0004'])
  assert.deepEqual((await costs(w, w.last())).totals.reported, { USD: '5.42' })
  assert.deepEqual(await gaps(w.assign({ attempt: '3', version: 2, model: { family: 'large', release: 'large-9' } })), [['no rates'], null, false, '0.0004'])
  assert.deepEqual(await gaps(w.measure(null, { attempt: '3', unit: 'turns' }).snapshot), [['unknown amount'], null, false, '0.0004'])
  // Nobody has this price list.
  assert.deepEqual(await gaps(w.last(), 'p9'), [['unknown amount'], null, false, undefined])
  // The rate table answers with another revision, or with a damaged rate.
  const query = { project: 'orchard', ticket: 'T42', snapshot: lost, rateRevision: 'p1' }
  for (const [find, gap] of [[() => ({ revision: 'p2', currency: 'USD', perMillion: { input: '1' } }), 'other rate revision'], [() => ({ revision: 'p1', currency: 'USD', perMillion: { input: 'x' } }), 'impossible count or rate']] as const) {
    const found = usage.ticketCosts(query, w.ledger, find)
    assert.ok(typeof found === 'object')
    assert.deepEqual([found.attempts[0].gaps, found.attempts[0].estimate, found.attempts[0].reported], [[gap], null, { USD: '0.3' }])
  }
  // A counter that falls without a new epoch cannot be explained.
  const counter = { kind: 'counter', attempt: '4', stream: 'counter' } as const
  w.measure(5, { ...counter, event: 1 })
  w.measure(2, { ...counter, event: 2 })
  assert.deepEqual((await gaps(w.assign({ attempt: '4' })))[0], ['counter dropped'])
})

test('alternate accounts of one attempt all count, and an unproven one is a gap', async t => {
  const w = world(t)
  w.use('1', 200, 0, 30)
  w.use('1', 100, 0, 10, { account: 'spare-account', stream: 'spare' })
  const found = await costs(w, w.assign())
  assert.deepEqual([found.complete, found.totals.reported, found.totals.estimate, found.attempts[0].accounts.length], [true, { USD: '0.4' }, { USD: '0.0006' }, 2])
  const { snapshot, usageRef } = w.measure(1, { account: undefined, unit: 'searches' }), open = await costs(w, snapshot)
  assert.equal(usageRef, null)
  assert.deepEqual([open.attempts[0].gaps.includes('unknown account'), open.totals, open.attempts[0].accounts.find(row => row.account === null)!.usage[0]], [true, unknown,
    { account: null, unit: 'searches', usageRef: null, actual: null, gaps: ['unknown account'] }])
})

test('each account needs its own counts and charge before anything is added', async t => {
  const w = world(t), spare = { account: 'spare-account', stream: 'spare' }
  w.assign()
  w.use('1', 100, 0, 42)
  // The second account reports one zero and nothing else.
  const one = await costs(w, w.measure(0, { ...spare, unit: 'tokens.output' }).snapshot), [first, second] = ['team-account', 'spare-account'].map(name => one.attempts[0].accounts.find(row => row.account === name)!)
  assert.deepEqual([first.reported, first.estimate, first.gaps], [{ USD: '0.42' }, { USD: '0.0002' }, []])
  assert.deepEqual([second.units, second.reported, second.estimate, second.gaps], [{ 'tokens.output': '0' }, null, null, ['missing charge', 'missing count or rate']])
  assert.deepEqual([one.complete, one.attempts[0].gaps, one.totals], [false, second.gaps, { units: { 'charge.USD.2': '42', 'tokens.cacheWrite': '0', 'tokens.cached': '0', 'tokens.input': '100', 'tokens.output': '0' }, reported: null, estimate: null }])
  // The counts arrive, and only the charge is missing.
  for (const unit of ['tokens.input', 'tokens.cached', 'tokens.cacheWrite']) w.measure(0, { ...spare, unit })
  const counted = await costs(w, w.last())
  assert.deepEqual([counted.complete, counted.attempts[0].gaps, counted.totals.reported, counted.totals.estimate], [false, ['missing charge'], null, { USD: '0.0002' }])
  // A reported zero is free, and then everything is known.
  const free = await costs(w, w.measure(0, { ...spare, unit: 'charge.USD.2' }).snapshot)
  assert.deepEqual([free.complete, free.attempts[0].gaps, free.totals.reported, free.totals.estimate], [true, [], { USD: '0.42' }, { USD: '0.0002' }])
  // One account reports more cached than input tokens. The sum of both accounts looks possible.
  const crossed = await costs(w, w.measure(50, { ...spare, unit: 'tokens.cached' }).snapshot)
  assert.deepEqual([crossed.complete, crossed.attempts[0].gaps, crossed.totals.estimate, crossed.totals.units!['tokens.cached']], [false, ['impossible count or rate'], null, '50'])
})

test('usage without a ticket is listed apart, and another project is never shown', async t => {
  const w = world(t), first = await costs(w, w.two())
  w.use('9', 500, 0, 50)
  w.use('1', 800, 0, 80, { project: 'harbor', stream: 'harbor-session' })
  w.assign({ project: 'harbor' })
  w.assign({ project: 'harbor', attempt: '2', ticket: 'T50', version: 9 })
  // The same attempt number of another run or provider is another attempt.
  w.use('1', 700, 0, 70, { run: 'R2', stream: 'other-run' })
  w.measure(1, { run: 'R2', stream: 'other-run', unit: 'searches' })
  w.use('1', 600, 0, 60, { provider: 'rival', stream: 'rival-session' })
  const last = w.last(), found = await costs(w, last)
  assert.deepEqual([found.totals, found.complete, found.attempts.length], [first.totals, true, 2])
  assert.deepEqual(found.unattributed.map(row => [row.provider, row.run, row.attempt, row.model, row.reported, row.estimate]), [
    ['rival', 'R1', '1', null, { USD: '0.6' }, null], ['service', 'R1', '9', null, { USD: '0.5' }, null], ['service', 'R2', '1', null, { USD: '0.7' }, null]])
  assert.doesNotMatch(w.printed.join(''), /harbor/)
  assert.deepEqual(first.unattributed, [])
  w.granted.add('harbor')
  assert.deepEqual((await readersOf('harbor', w.ledger).compare(by('model', last)) as Breakdown).totals!.reported, { USD: '0.8' })
})

test('an outage, a missing record and an ended grant are no number for any reader', async t => {
  const w = world(t), snapshot = w.two(), ref = w.measure(3, { attempt: '5' }).usageRef!, alone = { by: 'attempt', ref } as const
  for (const query of [by('attempt', 'S9'), by('model', snapshot + '0')]) assert.equal(await w.compare(query), 'unavailable')
  for (const change of [{ ticket: '' }, { rateRevision: '' }]) assert.equal(usage.ticketCosts({ project: 'orchard', ticket: 'T42', snapshot, rateRevision: 'p1', ...change }, w.ledger, findRates), 'unavailable')
  assert.equal(await w.compare(by('model', snapshot, 'T44')), 'noRecord')
  w.granted.clear()
  // Without access, a ticket that does not exist looks the same.
  for (const query of [by('attempt', snapshot), by('model', snapshot, 'T44'), by('attempt', 'S9'), alone]) assert.equal(await w.compare(query), 'forbidden')
  w.granted.add('orchard')
  // The grant ends while the ledger is read.
  let asked = 0
  assert.equal(usage.ticketCosts({ project: 'orchard', ticket: 'T42', snapshot, rateRevision: 'p1' }, { db: w.db, permits: () => ++asked < 9 }, findRates), 'forbidden')
  // A failed rate table is no free ticket.
  assert.equal(usage.ticketCosts({ project: 'orchard', ticket: 'T42', snapshot, rateRevision: 'p1' }, w.ledger, () => { throw new Error('offline') }), 'unavailable')
  w.db.close()
  for (const query of [by('attempt', snapshot), by('model', snapshot), alone]) assert.equal(await w.compare(query), 'unavailable')
  assert.equal(w.printed.length, 10 * 3)
  for (const text of w.printed) assert.doesNotMatch(text, /\d/)
})

test('host B reads the costs of host A after A and its disk are gone', async t => {
  const w = world(t), disk = join(w.root, 'host-a')
  mkdirSync(disk)
  writeFileSync(join(disk, 'transcript.ndjson'), 'private')
  const snapshot = w.two(), before = await costs(w, snapshot)
  // This attempt has no ticket. Another project uses the same names.
  const ref = w.measure(3, { attempt: '5' }).usageRef!, twin = w.measure(8, { project: 'harbor', stream: 'harbor-session' }).usageRef!
  rmSync(disk, { recursive: true })
  w.db.close()
  assert.equal(existsSync(disk), false)
  const db = w.open(), grants = new Set(['orchard']), ledger: Ledger = { db, permits: project => grants.has(project) }, b = readersOf('orchard', ledger)
  assert.deepEqual((await b.compare(by('attempt', snapshot)) as Breakdown).rows, before.attempts)
  const alone = await b.compare({ by: 'attempt', ref }) as Breakdown, [proof] = alone.rows as Attempt[]
  assert.ok(proof.complete)
  const { usageRef, snapshot: at, complete, actual, ...scope } = proof
  assert.deepEqual([usageRef, scope, actual, JSON.parse(ref)[6]], [ref, { ...A, attempt: '5' }, '3', at])
  // B may read both projects. A reference of one is still no answer for the other.
  grants.add('harbor')
  assert.equal(await b.compare({ by: 'attempt', ref: twin }), 'unavailable')
  assert.equal(typeof await readersOf('harbor', ledger).compare({ by: 'attempt', ref: twin }), 'object')
  // Each part of the identity counts. A changed one finds nothing.
  for (const [i, part] of ['harbor', 'other', 'R2', '9', 'other', 'tokens', 'other-ledger/1'].entries()) {
    const forged = JSON.parse(ref)
    forged[i] = part
    assert.equal(await b.compare({ by: 'attempt', ref: JSON.stringify(forged) }), 'unavailable')
  }
  for (const broken of ['{', '[]', 'null']) assert.equal(await b.compare({ by: 'attempt', ref: broken }), 'unavailable')
})

test('an assignment without a usable identity is not saved, and an old ledger still answers', t => {
  const w = world(t), { account, unit, ...name } = A, good: Assignment = { ...name, ticket: 'T42', model: large, version: 1 }
  const wrong = [{ project: '' }, { provider: ' ' }, { run: '' }, { attempt: '\ud800' }, { ticket: '' }, { model: { family: '', release: 'large-2' } }, { model: { family: 'large', release: '' } }, { version: 0 }, { version: 1.5 }, { model: undefined as never }, { model: {} as never }, { model: 'large-2' as never }]
  for (const change of wrong) assert.equal(assignAttempt({ ...good, ...change }, w.db), 'invalid')
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()!.n, 0)
  w.db.exec('BEGIN')
  assert.equal(assignAttempt(good, w.db), 'unavailable')
  w.db.exec('ROLLBACK')
  const ref = w.measure(3).usageRef!
  w.db.exec('DROP TABLE assignments')
  assert.equal(typeof usage.attempt({ usageRef: ref }, w.ledger), 'object')
  // A failed save leaves no receipt and no row.
  w.assign()
  w.db.exec("CREATE TRIGGER full BEFORE INSERT ON assignments BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  assert.throws(() => assignAttempt({ ...good, version: 2 }, w.db), /disk full/)
  assert.deepEqual([w.db.isTransaction, w.db.prepare('SELECT count(*) AS n FROM assignments').get()!.n], [false, 1])
})

test('a reader with another answer is reported and not hidden', async t => {
  const w = world(t), snapshot = w.two(), old: Reader = async () => 'unavailable'
  const result = await compareTicketReads(by('attempt', snapshot), { ...w.readers, old })
  assert.ok(typeof result === 'object' && 'differs' in result)
  assert.deepEqual(Object.keys(result.differs), ['cli', 'http', 'budget', 'old'])
  assert.equal(result.differs.old, 'unavailable')
  await assert.rejects(compareTicketReads(by('attempt', snapshot), {}), /no reader/)
})
