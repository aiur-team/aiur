// Real: checkPickup, repair and claim over one SQLite file, which is opened again after each stop.
// Simulated: the filed records, the reports with their failures, the check runs, the logins with their grants, and the clock. No ticket is made and no worker starts.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Evidence } from '../../group-tickets/src/acceptance.ts'
import { repair, type CurrentChecks, type Failure } from '../../group-tickets/src/repair.ts'
import { claim } from '../../work-claims/src/claim.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { checkPickup } from '../src/pickup.ts'
import { openRepairs, type Records, type RepairPickup } from './repair-pickup.mts'

const project = 'game', hour = 60 * 60_000, place = { target: 'web', cohort: 'desktop' }, check = 'door opens'
const end = { kind: 'live', branch: 'main', ...place, check } as const
const step = { scope: project, ref: 'T1', generation: '1', outcome: 'O1', version: 1, workKey: 'door' }, original = { ...step, end, at: 7, observedMs: 20, receipt: 'first' }
const failed = (source: string, at: number, failedMs: number | null): Failure => ({ ...step, ...place, source, receipt: source + ' saw it', at, failedMs })
const none: CurrentChecks = { evidence: [], elsewhere: [], runs: [] }
/** The agreed check passed in an ordinary session. */
function passed(at: number, ms: number): CurrentChecks {
  const receipt = 'run ' + ms, build = 'b' + at
  const facts: Evidence['facts'] = { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] }, serving: { target: 'web', build, changes: ['c'], at },
    exposure: { ...place, enabled: true, at }, use: { ...place, check, passed: true, independent: true, receipt, build, at } }
  return { evidence: [{ ...step, observedMs: ms, facts }], elsewhere: [], runs: [{ ...place, check, receipt, at, ranMs: ms }] }
}
const promise = (records: Records) => records.repairs.get('door')!
const ask = ({ history, links, checks }: ReturnType<typeof promise>) => repair(history, links, checks!)
const keyed = (key: string, asked = project) => JSON.stringify([asked, key])
// Mia and Tim each reported the broken door. Both reports are steps of the one repair ticket T2.
const reports = [{ ref: 'O2', version: 1, workKey: 'door-phone', original: 'door', scopes: ['src/door.ts'] }, { ref: 'O3', version: 1, workKey: 'gate-touch', original: 'door', scopes: ['src/door.ts'] }] as const

/** The repair is filed: its key is reserved and names the same ticket as both reports. */
function filed(asked = project): Records {
  const records: Records = {
    complete: { ledger: true, tracker: true }, claims: { leases: new Map(), receipts: new Map() },
    ledger: { messages: new Map(), outcomes: new Map(reports.map(({ ref, workKey }, i) => [ref, { versions: [{ source: 'chat-' + i, revision: 1, part: 'door', by: ['mia', 'tim'][i], quote: 'private',
      atMs: 40, summary: workKey, check: 'See it', withdrawn: false, released: { by: 'ann', atMs: 41 }, steps: [{ workKey, needs: ['need of ' + workKey], conflicts: [], turn: 1, ticket: 'T2', how: 'existing' as const }] }] }])) },
    tickets: new Map([['T2', { generation: 'g1', revision: 'r4', open: true, needs: reports.map(({ workKey }) => 'need of ' + workKey), consumers: ['O1', 'O2', 'O3'], applied: [], rows: [] }]]),
    keys: new Map(reports.map(({ workKey }) => [keyed(workKey, asked), 'T2'])),
    repairs: new Map([['door', { checks: none, history: { original, failures: [failed('chat-0', 8, 50), failed('chat-1', 8, 51)], restored: [], reserved: [] },
      links: { scope: project, ref: 'T1', generation: '1', version: 'v', complete: true, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end, agreedMs: 1 }] } }]]),
  }
  const needed = ask(promise(records))
  assert.ok(needed.state === 'open' && needed.start)
  promise(records).history.reserved = [needed.key]
  records.keys.set(keyed(needed.key, asked), 'T2')
  return records
}

type Report = Parameters<ReturnType<typeof openRepairs>['plan']>[0]
type Right = ReturnType<Parameters<typeof openRepairs>[2]['right']>
const granted = { access: 'publish', grant: 'g7' } as const
/** Each call opens the file again, as a new process of this worker would. */
function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'repair-pickup-')), file = join(root, 'records.sqlite'), clock = { ms: 100 }
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function visit<T>(step: (host: ReturnType<typeof openRepairs>) => T, actor = 'ben', right: () => Right = () => granted, asked = project) {
    const host = openRepairs(file, asked, { actor, right, clock: () => clock.ms })
    try { return step(host) } finally { host.close() }
  }
  const saved = (asked = project) => { let all: Records | undefined; visit(host => host.update(records => { all = structuredClone(records) }), 'ann', undefined, asked); return all! }
  return {
    file, clock, visit, saved,
    change: (change: (records: Records) => Records | void, asked?: string) => visit(host => host.update(change, filed(asked)), 'ann', undefined, asked),
    plan(report: Report = reports[0], actor?: string, asked?: string) {
      const answer = visit(host => host.plan(report), actor, undefined, asked)
      assert.ok(answer.kind === 'planned', JSON.stringify(answer))
      return answer.wanted
    },
    reserve: (wanted: RepairPickup, actor = wanted.actor, right?: () => Right) => visit(host => host.reserve(wanted), actor, right),
  }
}
const lease = { generation: '1', expiresAtMs: 100 + hour }

// A process of its own that stops at one of its reads of the right, or after the answer.
if (process.argv[2] === 'stop') {
  const [, , , file, wanted, at] = process.argv, stop = () => process.kill(process.pid, 'SIGKILL')
  let reads = 0
  openRepairs(file, project, { actor: 'ben', clock: () => 100, right() { if (++reads === Number(at)) stop(); return granted } }).reserve(JSON.parse(wanted))
  stop()
}
// The same as one of two processes. It waits in the first read of the right until the other one is there too, or for half a second.
if (process.argv[2] === 'both') {
  const [, , , file, wanted, me, other] = process.argv, { actor } = JSON.parse(wanted)
  let reads = 0
  function right() {
    writeFileSync(file + me, '')
    for (const until = Date.now() + 500; !reads && !existsSync(file + other) && Date.now() < until;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
    reads++
    return granted
  }
  process.stdout.write(openRepairs(file, project, { actor, right, clock: () => 100 }).reserve(JSON.parse(wanted)).kind)
  process.exit()
}

test('two reports lead to one lease, and only its worker gets it back after a stop', t => {
  for (const at of [1, 2, 3]) {
    const { file, change, plan, reserve, saved } = world(t)
    change(() => {})
    const first = plan(), second = plan(reports[1], 'eve')
    assert.deepEqual([first.ticket, second.ticket, first.repair], ['T2', 'T2', second.repair])
    const before = saved()
    assert.equal(spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'stop', file, JSON.stringify(first), String(at)], { env: {}, timeout: 20_000 }).signal, 'SIGKILL')
    // The second read comes after the save and before the commit. Only after the commit is there a lease.
    if (at < 3) {
      assert.deepEqual(saved(), before)
      assert.deepEqual(reserve(first), { kind: 'leased', lease })
    }
    assert.deepEqual(reserve(first), { kind: 'recovered', lease, work: 'ready' })
    assert.deepEqual(reserve(second), { kind: 'taken' })
    assert.deepEqual(reserve(first, 'eve'), { kind: 'refused', why: 'bad attempt' })
    assert.deepEqual(reserve(plan(reports[1])), { kind: 'taken' })
    assert.deepEqual([...saved().claims.leases].map(([ticket, { holder, generation }]) => [ticket, holder, generation]), [['T2', 'ben', '1']])
  }
})

test('two processes at the same time get one lease, and the other one hears that it is taken', async t => {
  const { file, change, plan } = world(t)
  change(() => {})
  const said = await Promise.all([plan(), plan(reports[1], 'eve')].map(async (wanted, i) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'both', file, JSON.stringify(wanted), String(i), String(1 - i)], { env: {}, timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] })
    let text = ''
    child.stdout.on('data', part => { text += part })
    await once(child, 'close')
    return text
  }))
  assert.deepEqual(said.sort(), ['leased', 'taken'])
})

/** Control: the same transaction and the same checks of Intake and Work Claims, but nobody asks if the promise is still broken. */
function weaker({ change }: ReturnType<typeof world>, wanted: RepairPickup, right: Right = granted) {
  let answer: ReturnType<typeof claim> = 'lost'
  change(({ ledger, keys, tickets, claims, complete }) => {
    const ref = keys.get(keyed(wanted.workKey))
    if (!ref || !tickets.has(ref) || !right || checkPickup(wanted, { project, actor: wanted.actor, ...right, ledger, complete: complete.ledger,
      link: { ...tickets.get(ref)!, project, workKey: wanted.workKey, ticket: ref, complete: complete.tracker } }) !== 'ready') return
    answer = claim({ repoId: project, workKey: wanted.ticket, scopes: wanted.scopes, holder: wanted.actor, op: wanted.op, expectedGeneration: wanted.expectedGeneration, ttlMs: hour, action: 'acquire' },
      { transact: (_, decide) => decide(claims, 100) })
  })
  return answer
}

/** The checks pass, and Tickets saves the proof. */
function prove(records: Records) {
  const row = promise(records), answer = ask({ ...row, checks: passed(8, 60) })
  assert.ok(answer.state === 'restored')
  row.history = { ...row.history, restored: [{ earned: answer.earned, covers: answer.covers }] }
  row.checks = none
}
const breaks = (records: Records, file = false) => {
  prove(records)
  const { history } = promise(records)
  history.failures = [...history.failures, failed('chat-9', 9, 90)]
  const again = ask(promise(records))
  assert.ok(again.state === 'open' && again.start)
  if (file) history.reserved = [...history.reserved, again.key]
}
const ticket = (records: Records) => records.tickets.get('T2')!
/** What changes between the plan and the reservation, why no lease is given, and if the control gives one. */
const changes: [string, (records: Records) => void, string, boolean][] = [
  ['the check passes, and nobody saved that yet', records => { promise(records).checks = passed(8, 60) }, 'restored', true],
  ['the proof is saved', prove, 'settled', true],
  ['broken again after the proof', records => breaks(records), 'other repair', true],
  ['broken again, and that repair is filed', records => breaks(records, true), 'other repair', true],
  ['the promise was replaced', records => { promise(records).links.steps = [{ ...step, status: 'replaced' }] }, 'ended', true],
  ['the links are incomplete', records => { promise(records).links.complete = false }, 'unknown', true],
  ['the checks could not be read', records => { promise(records).checks = null }, 'unavailable', true],
  ['no failure has a time, and no repair was started', records => { Object.assign(promise(records).history, { reserved: [], failures: [failed('chat-0', 8, null)] }) }, 'unresolved', true],
  ['no repair was started', records => { promise(records).history.reserved = [] }, 'not filed', true],
  ['nobody knows this promise', records => { records.repairs.clear() }, 'not filed', true],
  ['the repair moved to another ticket', records => { for (const key of records.keys.keys()) if (key.includes('regression')) records.keys.set(key, 'T3') }, 'other ticket', true],
  ['the repair names no ticket', records => { for (const key of records.keys.keys()) if (key.includes('regression')) records.keys.delete(key) }, 'not filed', true],
  ['the ticket was closed for T3', records => { records.tickets.set('T3', { ...ticket(records) }); ticket(records).open = false }, 'changed', false],
  ['the report moved to another ticket', records => { records.tickets.set('T3', ticket(records)); records.keys.set(keyed('door-phone'), 'T3') }, 'changed', false],
  ['the report names no ticket', records => { records.keys.delete(keyed('door-phone')) }, 'not filed', false],
  ['the ticket is gone', records => { records.tickets.clear() }, 'not filed', false],
  ['the ticket was edited', records => { ticket(records).revision = 'r5' }, 'changed', false],
  ['the ticket was reopened', records => { ticket(records).generation = 'g2' }, 'changed', false],
  ['the tracker could not be read completely', records => { records.complete.tracker = false }, 'unavailable', false],
  ['Intake could not be read completely', records => { records.complete.ledger = false }, 'unavailable', false],
]
/** What a new plan says where that differs. It names the key and the ticket of now. */
const replanned: Record<string, string> = { 'broken again after the proof': 'not filed', 'broken again, and that repair is filed': 'not filed', 'the report moved to another ticket': 'pending' }

test('the tracker still says open, but only a repair that is still needed gets a lease', t => {
  for (const [name, apply, why, control] of changes) {
    const now = world(t)
    now.change(() => {})
    const wanted = now.plan()
    now.change(apply)
    const before = now.saved()
    assert.deepEqual(now.reserve(wanted), { kind: 'refused', why }, name)
    assert.deepEqual(now.saved(), before, name)
    const fresh = now.visit(host => host.plan(reports[0]))
    if (['the ticket was edited', 'the ticket was reopened'].includes(name)) assert.equal(fresh.kind, 'planned', name)
    // A new plan names the key and the ticket of now, so only these reasons differ.
    else assert.deepEqual(fresh, { kind: 'refused', why: replanned[name] ?? why }, name)
    assert.deepEqual(weaker(now, wanted), control ? lease : 'lost', name)
  }
})

test('a right that ended or cannot be read gives no lease, also if that happens during the decision', t => {
  const { change, plan, reserve, saved, visit } = world(t), other = { access: 'publish', grant: 'g8' } as const
  change(() => {})
  const wanted = plan(), before = saved()
  const cases: [Right, string][] = [[other, 'denied'], [{ ...granted, access: 'history' }, 'denied'], [{ ...granted, access: 'unknown' }, 'unavailable'], [null, 'unavailable']]
  for (const [right, why] of cases) assert.deepEqual(reserve(wanted, 'ben', () => right), { kind: 'refused', why })
  for (const [right, why] of cases) {
    const reads: Right[] = [granted, right]
    assert.deepEqual(reserve(wanted, 'ben', () => reads.shift()!), { kind: 'refused', why })
    assert.equal(reads.length, 0)
  }
  // The host can give the same object twice and change it in between.
  const shared: { access: 'publish' | 'denied', grant: string } = { ...granted }
  let reads = 0
  assert.deepEqual(reserve(wanted, 'ben', () => { if (++reads === 2) shared.access = 'denied'; return shared }), { kind: 'refused', why: 'denied' })
  // After a failed read the same host works on.
  const fails: (() => Right)[] = [() => granted, () => { throw Error('down') }, () => null]
  visit(host => {
    assert.throws(() => host.reserve(wanted), /down/)
    assert.deepEqual(host.reserve(wanted), { kind: 'refused', why: 'unavailable' })
  }, 'ben', () => fails.shift()!())
  // Another worker cannot use a plan that nobody used yet.
  assert.deepEqual(reserve(wanted, 'eve'), { kind: 'refused', why: 'denied' })
  // Without scopes nothing can be reserved, so there is no plan either.
  const { scopes: _, ...unscoped } = wanted
  assert.deepEqual(reserve(unscoped as RepairPickup), { kind: 'refused', why: 'invalid' })
  for (const scopes of [[], ['']]) assert.deepEqual([visit(host => host.plan({ ...reports[0], scopes })), reserve({ ...wanted, scopes })], [{ kind: 'refused', why: 'invalid' }, { kind: 'refused', why: 'invalid' }])
  // A plan for a report that nobody filed tells only a reader with the right that it is missing.
  const missing = { ...reports[0], workKey: 'nobody' }, asked = (right: Right) => visit(host => host.plan(missing), 'ben', () => right)
  assert.deepEqual([granted, cases[1][0], cases[2][0], null].map(asked), ['not filed', 'denied', 'unavailable', 'unavailable'].map(why => ({ kind: 'refused', why })))
  assert.deepEqual(saved(), before)
  // Another field, such as the time of the read, is no change of the right.
  let readMs = 0
  assert.deepEqual(reserve(wanted, 'ben', () => Object.assign({ readMs: ++readMs }, granted)), { kind: 'leased', lease })
  // The order of the fields means nothing.
  const turned = Object.fromEntries(Object.entries(wanted).reverse()) as RepairPickup
  assert.deepEqual(reserve(turned), { kind: 'recovered', lease, work: 'ready' })
  // The worker with the lease hears it too.
  for (const [right, why] of cases) {
    const reads: Right[] = [granted, right]
    assert.deepEqual(reserve(wanted, 'ben', () => reads.shift()!), { kind: 'recovered', lease, work: why })
  }
  // A right that comes back during the decision needs a new try.
  const back: Right[] = [null, granted]
  assert.deepEqual(reserve(wanted, 'ben', () => back.shift()!), { kind: 'recovered', lease, work: 'unavailable' })
  // Records that were not read completely cannot say that the report is missing.
  for (const complete of [{ ledger: true, tracker: false }, { ledger: false, tracker: true }]) {
    change(records => { records.complete = complete })
    assert.deepEqual(asked(granted), { kind: 'refused', why: 'unavailable' })
  }
})

test('a worker learns of its lease also after the repair is no longer needed, and nobody else gets one', t => {
  const { clock, change, plan, reserve, saved, visit } = world(t)
  change(() => {})
  const first = plan(), second = plan(reports[1], 'eve')
  assert.equal(reserve(first).kind, 'leased')
  change(prove)
  assert.deepEqual(reserve(first), { kind: 'recovered', lease, work: 'settled' })
  assert.deepEqual(reserve(first, 'ben', () => null), { kind: 'recovered', lease, work: 'unavailable' })
  assert.deepEqual(reserve(second), { kind: 'refused', why: 'settled' })
  assert.equal(saved().claims.leases.get('T2')?.holder, 'ben')
  // The lease runs out. The saved answer is then history and no lease.
  clock.ms = lease.expiresAtMs
  assert.deepEqual(reserve(first), { kind: 'ended' })
  assert.deepEqual(visit(host => host.plan(reports[1]), 'eve'), { kind: 'refused', why: 'settled' })
})

test('a lost race or an expired lease leaves nothing stuck while the repair is still needed', t => {
  const { clock, change, plan, reserve } = world(t)
  change(() => {})
  const first = plan(), second = plan(reports[1], 'eve')
  assert.equal(reserve(first).kind, 'leased')
  assert.deepEqual(reserve(second), { kind: 'taken' })
  // A renewal keeps the lease, so the same attempt finds it with its new end.
  clock.ms += 10
  change(({ claims }) => { changeHolder({ repoId: project, workKey: 'T2', holder: 'ben', scopes: first.scopes, op: 'renew', expectedGeneration: '1', ttlMs: hour, action: 'renew' }, { transact: (_, decide) => decide(claims, clock.ms) }) })
  assert.deepEqual(reserve(first), { kind: 'recovered', lease: { ...lease, expiresAtMs: clock.ms + hour }, work: 'ready' })
  clock.ms += hour
  // An old attempt never becomes a new lease. A new plan does.
  assert.deepEqual([reserve(first), reserve(second)], [{ kind: 'ended' }, { kind: 'taken' }])
  const next = plan(reports[1], 'eve')
  assert.deepEqual(reserve(next), { kind: 'leased', lease: { generation: '2', expiresAtMs: clock.ms + hour } })
  assert.deepEqual([reserve(first), reserve(next).kind], [{ kind: 'ended' }, 'recovered'])
  clock.ms--
  assert.deepEqual(reserve({ ...plan(reports[1], 'eve'), expectedGeneration: '2' }), { kind: 'refused', why: 'unavailable' })
  clock.ms++
  assert.deepEqual(reserve({ ...plan(reports[1], 'eve'), expectedGeneration: 'x' }), { kind: 'refused', why: 'bad attempt' })
})

test('a clock that fails or goes back never makes an old lease ready', t => {
  const { file, clock, change, plan, reserve, saved } = world(t)
  change(() => {})
  const first = plan(), before = saved()
  for (const ms of [NaN, -1]) {
    clock.ms = ms
    assert.deepEqual(reserve(first), { kind: 'refused', why: 'unavailable' })
  }
  assert.deepEqual(saved(), before)
  clock.ms = 100
  assert.equal(reserve(first).kind, 'leased')
  // One decision reads the clock once, so a clock that is right again a moment later changes nothing.
  for (const times of [[NaN, 100], [99, 100]]) {
    const unsteady = openRepairs(file, project, { actor: 'ben', right: () => granted, clock: () => times.shift()! })
    try { assert.deepEqual(unsteady.reserve(first), { kind: 'recovered', lease, work: 'unavailable' }) } finally { unsteady.close() }
    assert.equal(times.length, 1)
  }
  // The lease is over by now, but this clock cannot show it.
  for (const ms of [NaN, 99, 100.5]) {
    clock.ms = ms
    assert.deepEqual(reserve(first), { kind: 'recovered', lease, work: 'unavailable' })
  }
  clock.ms = lease.expiresAtMs
  assert.deepEqual(reserve(first), { kind: 'ended' })
})

test('an attempt is all of its fields, and a plan during a lease waits for its end', t => {
  const { clock, change, plan, reserve } = world(t)
  change(() => {})
  const first = plan(), { ref, workKey } = reports[1]
  assert.equal(reserve(first).kind, 'leased')
  // The same ID with the other report or another repair is not the attempt that got the lease.
  assert.deepEqual(reserve({ ...first, ref, workKey }), { kind: 'taken' })
  assert.deepEqual(reserve({ ...first, repair: 'later' }), { kind: 'refused', why: 'other repair' })
  const waiting = plan(reports[1], 'eve')
  assert.equal(waiting.expectedGeneration, '1')
  assert.deepEqual(reserve(waiting), { kind: 'taken' })
  // The answer is saved, so this attempt stays taken. An unused plan of the same time gets the lease.
  const unused = plan(reports[1], 'eve')
  clock.ms = lease.expiresAtMs
  assert.deepEqual([reserve(waiting), reserve(unused)], [{ kind: 'taken' }, { kind: 'leased', lease: { generation: '2', expiresAtMs: clock.ms + hour } }])
})

test('another project in the same file keeps its records and gives no lease to this attempt', t => {
  const { change, plan, reserve, saved, visit } = world(t)
  change(() => {})
  const wanted = plan()
  assert.deepEqual(visit(host => host.reserve(wanted), 'ben', undefined, 'editor'), { kind: 'refused', why: 'unavailable' })
  change(() => {}, 'editor')
  const before = saved('editor')
  assert.deepEqual(visit(host => host.reserve(wanted), 'ben', undefined, 'editor'), { kind: 'refused', why: 'denied' })
  assert.equal(reserve(wanted).kind, 'leased')
  assert.deepEqual(saved('editor'), before)
  // The same worker, report and ticket names belong to another lease there.
  const there = plan(reports[0], 'ben', 'editor'), mine = saved()
  assert.deepEqual(visit(host => host.reserve(there), 'ben', undefined, 'editor'), { kind: 'leased', lease })
  assert.deepEqual(saved(), mine)
})
