// Three readers of one ledger. Ledger, prices, command line and HTTP routes are the real ones. Tickets, providers, hosts and the budget reader are simulated.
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
import { applyMeasurement, usage, type Ledger, type Measurement } from '../events.ts'
import { priceUsage, type Money, type Rates, type Usage } from '../price.ts'

/** One breakdown of one ticket, or one attempt that needs no ticket. */
export type Query = { by: 'attempt' | 'model', ticket: string, snapshot: string } | { by: 'attempt', ref: string }
type Failure = 'forbidden' | 'unavailable'
type AttemptRow = { attempt: string | null, unit: string | null, actual: string | null, gaps: readonly string[] }
type ModelRow = { model: string, reported: Record<string, string> | null, estimate: Money & { complete: boolean } }
/** Amounts are text or null. null means unknown, and it is never shown as zero. */
export type Breakdown = { complete: boolean } & (
  | { by: 'attempt', rows: AttemptRow[], totals: Record<string, string> | null }
  | { by: 'model', rows: ModelRow[], totals: { reported: Record<string, string> | null, estimate: Record<string, string> | null } })
export type Reader = (query: Query) => Promise<Breakdown | Failure>
/** `ref` names the attempt that used this model. */
type Priced = { ref: string, model: string, usage: Usage, rates: Rates }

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

const nothing = { input: null, cached: null, cacheWrite: null, output: null }
/** The exact sums of the price module, one for each currency or unit. One unknown amount makes the sum unknown. */
function total(rows: readonly (readonly Money[] | null)[]) {
  if (rows.some(row => row === null)) return null
  const subscription = rows.flatMap(row => row!.map(({ currency, amount }) => ({ unit: currency, amount })))
  const sum = priceUsage({ tokens: nothing, charges: null, subscription }, { revision: 'sum', currency: 'USD', perMillion: {} })
  return sum === 'invalid' ? null : sum.subscription
}

/** Read each attempt once. Both views start here, so neither shows what the other one refuses. */
function resolveRefs(project: string, refs: string[], ledger: Ledger) {
  // The same attempt at two snapshots is still one attempt.
  const attempts = new Set(refs.map(ref => JSON.stringify(JSON.parse(ref).slice(0, 6))))
  if (attempts.size !== refs.length || refs.some(ref => JSON.parse(ref)[0] !== project)) return 'unavailable'
  const rows: AttemptRow[] = []
  for (const usageRef of refs) {
    const found = usage.attempt({ usageRef }, ledger)
    if (found === 'forbidden') return found
    if (found === 'unavailable') rows.push({ attempt: null, unit: null, actual: null, gaps: ['no evidence'] })
    else if (!found.complete) rows.push({ attempt: null, unit: null, actual: null, gaps: found.gaps })
    else rows.push({ attempt: found.attempt, unit: found.unit, actual: found.actual, gaps: [] })
  }
  return rows.every(row => row.gaps[0] === 'no evidence') ? 'unavailable' : rows
}

/** A simulated owner of the join. V1 has none yet (#9919). Every reader below calls it and calculates nothing. */
function readBreakdown(project: string, query: Query, ledger: Ledger): Breakdown | Failure {
  if (!ledger.permits(project, 'usage:read')) return 'forbidden'
  try {
    let refs = 'ref' in query ? [query.ref] : [], models: Priced[] = []
    if (!('ref' in query)) {
      const saved = ledger.db.prepare('SELECT attempts, models FROM tickets WHERE project=? AND ticket=? AND snapshot=?').get(project, query.ticket, query.snapshot)
      if (!saved) return 'unavailable'
      refs = JSON.parse(String(saved.attempts))
      models = JSON.parse(String(saved.models))
    }
    const attempts = resolveRefs(project, refs, ledger)
    if (typeof attempts === 'string') return attempts
    const known = attempts.every(row => row.actual !== null)
    if (query.by === 'attempt') {
      const totals = total(attempts.map(row => row.actual === null ? null : [{ currency: row.unit!, amount: row.actual }]))
      return { by: 'attempt', rows: attempts, totals, complete: known }
    }
    // A row must belong to an attempt of this ticket, and only once for each model.
    if (!models.length || new Set(models.map(({ ref, model }) => JSON.stringify([ref, model]))).size !== models.length || models.some(({ ref }) => !refs.includes(ref))) return 'unavailable'
    const rows = models.map(({ model, usage, rates }): ModelRow => {
      const priced = priceUsage(usage, rates)
      if (priced === 'invalid') throw new Error('damaged price')
      const { currency, amount, complete } = priced.estimate
      return { model, reported: priced.reported, estimate: { currency, amount, complete } }
    })
    // An attempt without a model row, or without its measurement, is a gap in the sum.
    const covered = known && refs.every(ref => models.some(row => row.ref === ref))
    const reported = covered ? total(rows.map(row => row.reported && Object.entries(row.reported).map(([currency, amount]) => ({ currency, amount })))) : null
    const estimate = covered ? total(rows.map(row => row.estimate.complete ? [row.estimate] : null)) : null
    return { by: 'model', rows, totals: { reported, estimate }, complete: !!reported && !!estimate }
  } catch {
    return 'unavailable'
  }
}

const operation = { owner: 'group-usage', operation: 'usage.breakdown', major: 1, effect: 'read' }
const string = { type: 'string' }, words = { by: string, ticket: string, snapshot: string, ref: string }
const declared = { ...operation, inputSchema: { type: 'object', properties: words, required: ['by'] }, resultSchema: { type: 'object' },
  errorCodes: ['forbidden', 'unavailable'], examples: [{ input: { by: 'attempt' }, error: 'unavailable' }] }
const cli = { path: ['usage', 'breakdown'], options: words, help: 'Read what a ticket used', example: 'aiur usage breakdown --by model --ticket 42 --snapshot S1', entryRef: 'usage/breakdown' }
const http = { method: 'GET', version: 'v1', path: '/usage/breakdown', permission: 'usage:read', projection: ['by', 'rows', 'totals', 'complete'] }

/** The three readers on one host. `printed` keeps the exact text that a person or a client gets. */
function readersOf(project: string, ledger: Ledger) {
  const printed: string[] = [], scope = { project, actor: 'operator', grant: 'g1' }
  const owner = (input: unknown) => readBreakdown(project, input as Query, ledger)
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
        if (typeof fields === 'string') return { status: fields === 'forbidden' ? 403 : 503, error: fields }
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
      assert.equal(response.status, error ? { forbidden: 403, unavailable: 503 }[error as Failure] : 200)
      return error ?? fields
    },
    // BO-25 runs in the same process, so it needs no text form.
    budget: async query => owner(query),
  }
  return { readers, printed, compare: (query: Query) => compareTicketReads(query, readers) }
}

const A = { project: 'orchard', provider: 'service', run: 'R1', attempt: '1', account: 'team-account', unit: 'turns' }
const rates = (perMillion: Rates['perMillion']): Rates => ({ revision: 'p1', currency: 'USD', perMillion })
const priced = (ref: string, model: string, input: number | null, output: number, amount: string | null, perMillion: Rates['perMillion']): Priced => ({ ref, model, rates: rates(perMillion),
  usage: { tokens: { input, cached: 0, cacheWrite: 0, output }, charges: amount === null ? null : [{ currency: 'USD', amount }], subscription: null } })
const large = (ref: string) => priced(ref, 'large', 200, 0, '0.3', { input: '2' }), small = (ref: string) => priced(ref, 'small', 0, 41, '0.12', { output: '10' })

function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ticket-read-')), path = join(root, 'owner.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function open() {
    const db = new DatabaseSync(path, { timeout: 5000 })
    t.after(() => { if (db.isOpen) db.close() })
    db.exec('CREATE TABLE IF NOT EXISTS tickets (project TEXT, ticket TEXT, snapshot TEXT, attempts TEXT, models TEXT)')
    return db
  }
  const db = open(), granted = new Set(['orchard']), ledger: Ledger = { db, permits: project => granted.has(project) }
  let event = 0
  function measure(amount: number | null, change: Partial<Measurement> = {}) {
    const receipt = applyMeasurement({ ...A, stream: 'session-' + (change.attempt ?? A.attempt), kind: 'event', epoch: 1, event: ++event, version: 1, amount, ...change }, db)
    assert.ok(typeof receipt === 'object' && receipt.usageRef)
    return receipt.usageRef
  }
  const save = (ticket: string, snapshot: string, attempts: string[], rows: Priced[] = [], project = 'orchard') =>
    db.prepare('INSERT INTO tickets VALUES (?, ?, ?, ?, ?)').run(project, ticket, snapshot, JSON.stringify(attempts), JSON.stringify(rows))
  return { root, db, open, granted, ledger, measure, save, ...readersOf('orchard', ledger) }
}
const attempt = (snapshot = 'S1', ticket = '42'): Query => ({ by: 'attempt', ticket, snapshot })
const model = (snapshot = 'S1', ticket = '42'): Query => ({ by: 'model', ticket, snapshot })

test('all readers show the reported charge and the equivalent price apart, and repeated breakdowns change nothing', async t => {
  const w = world(t)
  const one = w.measure(3), two = w.measure(4, { attempt: '2' })
  w.save('42', 'S1', [one, two], [large(one), small(two)])
  const byModel = { by: 'model', complete: true, totals: { reported: { USD: '0.42' }, estimate: { USD: '0.00081' } }, rows: [
    { model: 'large', reported: { USD: '0.3' }, estimate: { currency: 'USD', amount: '0.0004', complete: true } },
    { model: 'small', reported: { USD: '0.12' }, estimate: { currency: 'USD', amount: '0.00041', complete: true } }] }
  const byAttempt = { by: 'attempt', complete: true, totals: { turns: '7' }, rows: [
    { attempt: '1', unit: 'turns', actual: '3', gaps: [] }, { attempt: '2', unit: 'turns', actual: '4', gaps: [] }] }
  const rows = () => w.db.prepare('SELECT count(*) AS n FROM measurements').get()!.n
  const before = rows()
  for (const query of [model(), attempt(), attempt(), model(), model()]) assert.deepEqual(await w.compare(query), query.by === 'model' ? byModel : byAttempt)
  assert.equal(rows(), before)
  // A later correction and a later price belong to a later snapshot.
  const later = w.measure(9, { event: 1, version: 2 })
  w.save('42', 'S2', [later], [priced(later, 'large', 200, 0, '0.3', { input: '20' })])
  assert.deepEqual([await w.compare(attempt()), await w.compare(model())], [byAttempt, byModel])
  assert.deepEqual((await w.compare(attempt('S2')) as Breakdown).totals, { turns: '9' })
  assert.deepEqual((await w.compare(model('S2')) as Breakdown).totals, { reported: { USD: '0.3' }, estimate: { USD: '0.004' } })
})

test('an outage, a missing record and a missing grant are no number for any reader', async t => {
  const w = world(t), ref = w.measure(3)
  w.save('42', 'S1', [ref], [large(ref), small(ref)])
  w.save('43', 'S1', [])
  for (const query of [attempt('S9'), model('S9'), attempt('S1', '44'), attempt('S1', '43'), model('S1', '43')]) assert.equal(await w.compare(query), 'unavailable')
  w.granted.clear()
  // Without access, a ticket that does not exist looks the same.
  for (const query of [attempt(), model(), attempt('S9'), { by: 'attempt', ref } as const]) assert.equal(await w.compare(query), 'forbidden')
  w.granted.add('orchard')
  w.db.close()
  for (const query of [attempt(), model(), { by: 'attempt', ref } as const]) assert.equal(await w.compare(query), 'unavailable')
  assert.equal(w.printed.length, 12 * 3)
  for (const text of w.printed) assert.doesNotMatch(text, /\d/)
})

test('one missing part makes the total unknown and keeps the known rows', async t => {
  const w = world(t), counter = { kind: 'counter', attempt: '2', stream: 'counter' } as const
  w.measure(5, { ...counter, event: 1 })
  // The running total falls without a new epoch. Nobody can explain it.
  const reset = w.measure(2, { ...counter, event: 2 })
  const one = w.measure(3)
  w.save('42', 'S1', [one, reset], [large(one), small(reset)])
  w.save('46', 'S1', [one], [large(one), priced(one, 'small', 0, 41, null, {})])
  assert.deepEqual(await w.compare(attempt()), { by: 'attempt', complete: false, totals: null, rows: [
    { attempt: '1', unit: 'turns', actual: '3', gaps: [] }, { attempt: null, unit: null, actual: null, gaps: ['counter dropped'] }] })
  assert.deepEqual(await w.compare({ by: 'attempt', ref: reset }), { by: 'attempt', complete: false, totals: null, rows: [
    { attempt: null, unit: null, actual: null, gaps: ['counter dropped'] }] })
  // The attempt with the reset has a good price. Its measurement is still not known.
  for (const ticket of ['42', '46']) {
    const prices = await w.compare(model('S1', ticket)) as Breakdown
    assert.deepEqual([prices.complete, prices.totals, prices.rows.length], [false, { reported: null, estimate: null }, 2])
  }
  assert.deepEqual((await w.compare(model()) as Breakdown).rows[0], { model: 'large', reported: { USD: '0.3' }, estimate: { currency: 'USD', amount: '0.0004', complete: true } })
  // One attempt has evidence and the other one has none.
  const lost = JSON.stringify([...JSON.parse(reset).slice(0, 6), 'other-ledger/1'])
  w.save('45', 'S1', [w.measure(4, { attempt: '4' }), lost])
  const half = await w.compare(attempt('S1', '45')) as Breakdown
  assert.deepEqual([half.complete, half.totals, half.rows[1]], [false, null, { attempt: null, unit: null, actual: null, gaps: ['no evidence'] }])
})

test('a model row counts only with the attempt of this ticket and project', async t => {
  const w = world(t), one = w.measure(3), two = w.measure(4, { attempt: '2' }), twin = w.measure(8, { project: 'harbor', stream: 'harbor-session' })
  w.granted.add('harbor')
  // A later correction makes a second reference to the first attempt.
  const again = w.measure(3, { event: 1, version: 2 })
  const refused: [string[], Priced[]][] = [[[twin], [large(twin)]], [[one, twin], [large(one), small(twin)]], [[one], [large(twin)]], [[one], [large(one), small(two)]],
    [[one, one], [large(one)]], [[one, again], [large(one), small(again)]], [[one], [large(one), large(one)]], [[one], []]]
  for (const [i, [refs, rows]] of refused.entries()) {
    w.save('T' + i, 'S1', refs, rows)
    assert.equal(await w.compare(model('S1', 'T' + i)), 'unavailable')
  }
  // The references are good for the attempt view if only the model rows are wrong.
  assert.deepEqual(await Promise.all(refused.map(async (_, i) => typeof await w.compare(attempt('S1', 'T' + i)))), ['string', 'string', 'object', 'object', 'string', 'string', 'object', 'object'])
  // One attempt has no model row, or no measurement.
  const lost = JSON.stringify([...JSON.parse(two).slice(0, 6), 'other-ledger/1'])
  w.save('gap', 'S1', [one, two], [large(one)])
  w.save('lost', 'S1', [one, lost], [large(one), small(lost)])
  for (const ticket of ['gap', 'lost']) {
    const found = await w.compare(model('S1', ticket)) as Breakdown
    assert.deepEqual([found.complete, found.totals], [false, { reported: null, estimate: null }])
  }
  // One attempt can use two models.
  w.save('both', 'S1', [one], [large(one), small(one)])
  assert.deepEqual((await w.compare(model('S1', 'both')) as Breakdown).totals, { reported: { USD: '0.42' }, estimate: { USD: '0.00081' } })
})

test('host B resolves a charge of host A after A and its disk are gone', async t => {
  const w = world(t), disk = join(w.root, 'host-a')
  mkdirSync(disk)
  writeFileSync(join(disk, 'transcript.ndjson'), 'private')
  // This attempt has no ticket. Another project uses the same names.
  const ref = w.measure(3), twin = w.measure(8, { project: 'harbor', stream: 'harbor-session' })
  rmSync(disk, { recursive: true })
  w.db.close()
  assert.equal(existsSync(disk), false)
  const db = w.open(), grants = new Set(['orchard']), ledger: Ledger = { db, permits: project => grants.has(project) }, b = readersOf('orchard', ledger)
  assert.deepEqual(await b.compare({ by: 'attempt', ref }), { by: 'attempt', complete: true, totals: { turns: '3' }, rows: [{ attempt: '1', unit: 'turns', actual: '3', gaps: [] }] })
  const proof = usage.attempt({ usageRef: ref }, ledger)
  assert.ok(typeof proof === 'object' && proof.complete)
  const { usageRef, snapshot, complete, actual, ...scope } = proof
  assert.deepEqual([usageRef, scope, actual, JSON.parse(ref)[6]], [ref, A, '3', snapshot])
  // B may read both projects. A reference of one is still no answer for the other.
  grants.add('harbor')
  assert.equal(await b.compare({ by: 'attempt', ref: twin }), 'unavailable')
  assert.deepEqual((await readersOf('harbor', ledger).compare({ by: 'attempt', ref: twin }) as Breakdown).totals, { turns: '8' })
  // Each part of the identity counts. A changed one finds nothing.
  for (const [i, part] of ['harbor', 'other', 'R2', '9', 'other', 'tokens', 'other-ledger/1'].entries()) {
    const forged = JSON.parse(ref)
    forged[i] = part
    assert.equal(await b.compare({ by: 'attempt', ref: JSON.stringify(forged) }), 'unavailable')
  }
  for (const broken of ['{', '[]', 'null']) assert.equal(await b.compare({ by: 'attempt', ref: broken }), 'unavailable')
})

test('a reader with another answer is reported and not hidden', async t => {
  const w = world(t)
  w.save('42', 'S1', [w.measure(3)])
  const old: Reader = async () => 'unavailable'
  const result = await compareTicketReads(attempt(), { ...w.readers, old })
  assert.ok(typeof result === 'object' && 'differs' in result)
  assert.deepEqual(Object.keys(result.differs), ['cli', 'http', 'budget', 'old'])
  assert.equal(result.differs.old, 'unavailable')
  await assert.rejects(compareTicketReads(attempt(), {}), /no reader/)
})
