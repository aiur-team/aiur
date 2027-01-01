// Launches without a ticket, from the reservation to the bill. Spend Limits, Usage Ledger, the work claim and the Runner's attempt,
// session and recovery are the real owners over one SQLite file. The provider, the policy publisher and the clock are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../../group-runner/src/recovery.ts'
import { openSession, type Provider, type Saved, type Store } from '../../group-runner/src/session.ts'
import { applyMeasurement, usage, type Measurement, type Scope } from '../../group-usage/events.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import type { ReserveRequest } from '../quote.ts'
import { reserve, spendSchema } from '../reserve.ts'
import { settle, type SettlementSource } from '../settle.ts'

type Launch = { key: string, intentDigest: string, place: string, hosted: boolean, deadlineMs: number, spend: ReserveRequest }
type Answer = { kind: 'running' } | { kind: 'settled', charged: string, released: string } | { kind: 'held' | 'refused', why: string }
type Truth = Pick<Receipt, 'disposition' | 'turn' | 'nonStart' | 'exit' | 'session'>
const input = { inputHash: 'brief-1', revision: 'main-1' }, never = { inputHash: 'never launched', revision: 'none', deadlineMs: 1 }

function world(t: TestContext, units: Record<string, string> = { short: '5' }) {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-')), path = join(dir, 'owner.db'), open: DatabaseSync[] = []
  t.after(() => { for (const db of open) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const connect = () => { const db = new DatabaseSync(path, { timeout: 5000 }); open.push(db); return db }
  const main = connect()
  main.exec(spendSchema)
  main.exec('CREATE TABLE host_state (name TEXT PRIMARY KEY, body BLOB NOT NULL) STRICT')
  main.prepare('INSERT INTO spend_policy VALUES (1, ?, 1, ?)').run('v1', Object.keys(units).length)
  for (const [pool, left] of Object.entries(units)) main.prepare("INSERT INTO spend_windows VALUES (?, ?, 'v1', 'turns', ?, 'Q', NULL, NULL, NULL)").run(pool, pool + '-1', left)
  const w = {
    main, ms: 1000, allowed: true,
    /** What the provider did, and what its owner can prove about it. */
    starts: [] as string[], arrives: true, replies: true, upload: true, truth: new Map<string, Truth>(),
    /** The final meter of one attempt. Without it nobody knows the cost, and a missing answer is never a zero. */
    meter: (attempt: string): number | undefined => w.used.get(attempt) ?? (w.metered && !w.starts.includes(attempt) ? 0 : undefined), metered: true, used: new Map<string, number>(), versions: new Map<string, number>(), before: new Map<string, () => void>(),
    /** The person approves one attempt and its limit. */
    approve(name: string, { place = 'slot', ceiling = '5', key = name, provider = 'service', hosted = false, project = 'P', alias = 'login' } = {}): Launch {
      const intent = { key, intentDigest: 'brief of ' + name }, made = reserveAttempt(intent, main)
      assert.ok(typeof made === 'object')
      const spend = { key, project, provider, run: 'run-' + name, attempt: made.attempt, account: alias, initiative: 'lab', policyRev: revision(), enforcementRef: 'bound', unit: 'turns', ceiling, windows: names() }
      main.prepare("INSERT INTO spend_grants VALUES (?, ?, ?, ?, ?, 'Q', 'lab', ?, 'bound', 'turns', ?, 'verified', 1, 'blocked')").run(project, provider, spend.run, made.attempt, alias, spend.policyRev, ceiling)
      return { ...intent, place, hosted, deadlineMs: w.ms + 99_000, spend }
    },
    /** The provider starts a new period, and the publisher renames the windows. */
    reset(left: Record<string, string>) {
      const next = 'v' + (Number(revision().slice(1)) + 1)
      main.exec("UPDATE spend_policy SET revision='" + next + "'")
      for (const [pool, units] of Object.entries(left)) main.prepare('UPDATE spend_windows SET policyRev=?, name=?, available=? WHERE pool=?').run(next, pool + '-' + next.slice(1), units, pool)
    },
    /** One caller with its own connection. It is lost at its effect number `stop`: before it, or after it and before the reply. */
    host({ stop = Infinity, lost = false } = {}) {
      const db = connect()
      let count = 0
      function effect<T>(name: string, step: () => T): T {
        const act = w.before.get(name)
        w.before.delete(name)
        act?.()
        if (++count > stop || (count === stop && !lost)) throw new Error('caller is gone')
        const result = step()
        if (count === stop) throw new Error('caller is gone')
        return result
      }
      return { db, effect, effects: () => count, now: () => w.ms, allowed: () => w.allowed, claims: keep(db, 'claims', () => w.ms), sessions: sessions(db), provider }
    },
    exposure: () => main.prepare('SELECT x.name, h.held, h.open FROM spend_exposure x JOIN spend_holds h USING (limitRef) ORDER BY x.name, h.key').all().map(row => Object.values(row).join(' ')),
    left: () => main.prepare('SELECT available FROM spend_windows ORDER BY pool').all().map(row => row.available),
    bills: () => main.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='spend_settlements'").get()!.n ? main.prepare('SELECT charged FROM spend_settlements').all().map(row => row.charged) : [],
  }
  const revision = () => String(main.prepare('SELECT revision FROM spend_policy').get()!.revision), names = () => main.prepare('SELECT name FROM spend_windows ORDER BY name').all().map(row => String(row.name))
  const provider: Provider = {
    async open({ attempt }) {
      if (w.arrives) w.starts.push(attempt)
      if (!w.arrives || !w.replies) throw new Error('no reply')
      return 'session-' + attempt
    },
    async find() { return null },
    async restrict(session, { tools, callsPerTurn }, { role, model }) { return { session, role, model, revision: input.revision, tools, callsPerTurn, uploadApproved: w.upload } },
    async receipts() { return [] }, async deliver() {}, async turn() { return assert.fail('no turn in this test') },
  }
  return w
}
type World = ReturnType<typeof world>
type Host = ReturnType<World['host']>

function saved<T>(db: DatabaseSync, name: string, empty: T, step: (body: T) => { result: unknown, save?: unknown }) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare('SELECT body FROM host_state WHERE name=?').get(name), { result, save } = step(row ? deserialize(row.body as Uint8Array) : empty)
    if (save !== undefined) db.prepare('INSERT INTO host_state VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET body=excluded.body').run(name, serialize(save))
    db.exec('COMMIT')
    return result
  } catch (error) { db.exec('ROLLBACK'); throw error }
}
const keep = (db: DatabaseSync, name: string, clock: () => number): ConditionalStore & { live(place: string): string | undefined, last(place: string): { holder: string, generation: string, live: boolean } | undefined } => ({
  transact: (_, decide) => saved<RepositoryState>(db, name, { leases: new Map(), receipts: new Map() }, state => ({ result: decide(state, clock()), save: state })) as ReturnType<typeof decide>,
  /** The last claim of this place, also when it ran out. The next claim must name its generation. */
  last: place => saved<RepositoryState>(db, name, { leases: new Map(), receipts: new Map() }, state => { const lease = state.leases.get(place); return { result: lease && { holder: lease.holder, generation: lease.generation, live: clock() < lease.expiresAtMs } } }) as ReturnType<ReturnType<typeof keep>['last']>,
  /** The claim that is current now. */
  live(place) { const lease = this.last(place); return lease?.live ? lease.holder + ' ' + lease.generation : undefined },
})
const sessions = (db: DatabaseSync): Store => ({ transact: <T>(attempt: string, decide: (state: Saved | undefined) => { result: T, save?: Saved }) => saved<Saved | undefined>(db, 'session ' + attempt, undefined, decide) as T })

/**
 * What the writer reads for one stop. It never sees the submitted usage reference. The host supplies three facts: the proven stop, the
 * account behind the alias, and that this attempt has a stream of its own. The last saved row about the attempt gives the current snapshot,
 * and Usage reads the total there. A total that is incomplete or unknown keeps the hold.
 */
const evidence = (db: DatabaseSync, ours: Omit<Scope, 'snapshot'>, limitRef: string, stopReceipt: string): SettlementSource => ({
  stop: () => ({ ...ours, limitRef, stopReceipt, stopped: true }),
  currentUsage() {
    const { project, provider, run, attempt, unit } = ours
    // Usage has no public read for the current position of one attempt. This query stands in for it and only finds the position.
    // A row under another account or for another attempt counts too. It can be a correction, so an earlier reference is no longer current.
    const last = db.prepare(`SELECT (SELECT id FROM usage_ledger) || '/' || max(position) AS snapshot FROM measurements
      WHERE provider=? AND unit=? AND (stream=? OR (project=? AND run=? AND attempt=?))`).get(provider, unit, attempt, project, run, attempt)
    return usage.attempt({ ...ours, snapshot: String(last?.snapshot) }, { db, permits: () => true })
  },
})

/**
 * Start one approved launch, or find out what became of it. Any caller can run this again with the same launch.
 * Only a new admission starts a worker. Unused funds go back only after proof that no worker started or that it stopped.
 */
async function recoverAdmission({ key, intentDigest, place, hosted, deadlineMs, spend }: Launch, w: World, host: Host): Promise<Answer> {
  const { db, effect, claims } = host, intent = { key, intentDigest }, { attempt, project, provider, run, unit } = spend
  const hold = effect('reserve', () => reserve(spend, db))
  if (typeof hold === 'string') return { kind: 'refused', why: hold }
  const { limitRef } = hold, payload = { ...input, deadlineMs, limitRef }, ours = { project, provider, run, attempt, unit, account: 'Q' }

  /** Close the hold with the proven stop and the final usage of this attempt. A worker that never started must have a final zero. */
  function bill(stopReceipt: string, started = false): Answer {
    const amount = w.meter(attempt)
    if (amount === undefined) return { kind: 'held', why: 'usage is pending' }
    if (!started && amount !== 0) return { kind: 'held', why: 'usage contradicts the proof' }
    const receipt = effect('measure', () => applyMeasurement({ ...ours, kind: 'event', stream: attempt, epoch: 1, event: 1, version: w.versions.get(attempt) ?? 1, amount }, db))
    assert.ok(typeof receipt === 'object' && receipt.usageRef)
    const { usageRef } = receipt
    const paid = effect('settle', () => settle({ limitRef, usageRef, stopReceipt }, db, evidence(db, ours, limitRef, stopReceipt)))
    return typeof paid === 'object' ? { kind: 'settled', ...paid } : { kind: 'held', why: paid }
  }
  /** Take the only admission of this attempt for "never", so nobody can start it later. That proves that nothing was used. */
  function release(): Answer | undefined {
    const closed = effect('close', () => reserveAttempt(intent, db, { attempt, payload: { ...never, limitRef } }))
    return typeof closed === 'object' ? bill('never launched ' + attempt) : undefined
  }
  async function outcome(): Promise<Answer> {
    const found = await recoverAttempt(key, 0, {
      reservations: db, sessions: host.sessions, access: () => 'result', cancel: () => assert.fail('a read must not cancel'),
      async lookup(binding) { const truth = w.truth.get(attempt); return truth && { binding, ...payload, ...truth, events: [] } },
    })
    if (found === 'uncertain') return { kind: 'held', why: 'launch is uncertain' }
    if (found.disposition === 'ProvenNonStart') return bill('non-start ' + attempt)
    return found.disposition === 'Terminal' ? bill('stopped ' + attempt, true) : { kind: 'running' }
  }

  // Both callers of one launch use the same name, so the second one gets the first answer again. After its end, the claim is taken once more.
  const lease = effect('claim', () => {
    const last = claims.last(place), expectedGeneration = last?.generation ?? '0'
    if (last?.live && last.holder === key) return last
    // The claim of an earlier launch ran out, but nobody knows yet what became of its worker.
    if (last && last.holder !== key && unsettled(db, last.holder)) return 'lost'
    return claim({ repoId: project, workKey: place, scopes: [place], holder: key, op: JSON.stringify(['launch', key, expectedGeneration]), expectedGeneration, ttlMs: 60_000, action: 'acquire' }, claims)
  })
  if (lease === 'conflict') return { kind: 'held', why: 'claim is unknown' }
  // The answers above can be old. Everything is read again now, and once more at the start itself.
  const current = () => lease !== 'lost' && claims.live(place) === key + ' ' + lease.generation &&
    host.allowed() && host.now() < payload.deadlineMs && granted(db, spend, ours.account, limitRef)
  if (!current()) return release() ?? await outcome()
  const admission = effect('admit', () => reserveAttempt(intent, db, { attempt, payload }))
  if (typeof admission === 'string') return release() ?? { kind: 'held', why: admission }
  if (!admission.admitted) return outcome()
  let refused = false
  const session = await openSession({
    binding: { attempt, route: 'direct', account: ours.account, model: 'm-1', role: 'worker' }, step: 'work', revision: input.revision, required: [], optional: [], maxGuideBytes: 0, tools: { required: [], permitted: [] },
    limits: { turns: 1, callsPerTurn: 1, deadlineMs: payload.deadlineMs, spendCap: limitRef }, hosted, progressIntervalMs: 0,
  }, { ...host.provider, open: async binding => effect('start', () => {
    // The provider was not called, and only this caller could call it.
    refused = !current()
    if (refused) throw new Error('not current')
    return host.provider.open(binding)
  }) }, host.sessions, host.now)
  if (refused) return bill('refused at the start ' + attempt)
  return session.kind === 'ready' ? { kind: 'running' } : outcome()
}
const unsettled = (db: DatabaseSync, key: string) => !!db.prepare('SELECT 1 FROM spend_holds WHERE key=? AND open=1').get(key)

function granted(db: DatabaseSync, r: ReserveRequest, account: string, limitRef: string) {
  // This caller permits included units only. The worker and hold must match the account behind the alias.
  return !!db.prepare(`SELECT 1 FROM spend_grants g
    JOIN spend_holds h USING (project, run, attempt, account, unit)
    JOIN spend_policy p ON p.revision=g.policyRev
    WHERE p.accepting=1 AND h.open=1 AND h.limitRef=? AND h.key=? AND h.held=g.ceiling
      AND g.project=? AND g.provider=? AND g.run=? AND g.attempt=?
      AND g.alias=? AND g.account=? AND g.initiative=? AND g.policyRev=?
      AND g.enforcementRef=? AND g.unit=? AND g.ceiling=? AND g.enforcement='verified'
      AND g.includedOnly=1 AND g.overage='blocked'`)
    .get(limitRef, r.key, r.project, r.provider, r.run, r.attempt, r.account, account, r.initiative,
      r.policyRev, r.enforcementRef, r.unit, r.ceiling)
}

const held = { kind: 'held', why: 'launch is uncertain' }, go = (w: World, launch: Launch, options = {}) => recoverAdmission(launch, w, w.host(options))

test('two callers of one launch start one worker, and a second launch cannot use the same units', async t => {
  const w = world(t), first = w.approve('A'), second = w.approve('B', { place: 'other slot' })
  assert.deepEqual(await Promise.all([go(w, first), go(w, first)]), [{ kind: 'running' }, held])
  assert.deepEqual([w.starts, w.exposure(), await go(w, second)], [[first.spend.attempt], ['short-1 5 1'], { kind: 'refused', why: 'exhausted' }])
  // The owner of the worker can say now that it runs. That gives nothing back.
  w.truth.set(first.spend.attempt, { disposition: 'Started', turn: 0, session: 'session-' + first.spend.attempt })
  assert.deepEqual([await go(w, first), w.exposure(), w.starts.length], [{ kind: 'running' }, ['short-1 5 1'], 1])
})

test('a launch that loses its claim gives its whole hold back once, and can never start later', async t => {
  const w = world(t, { short: '10' }), winner = w.approve('A'), loser = w.approve('B')
  assert.deepEqual(await go(w, winner), { kind: 'running' })
  const back = { kind: 'settled', charged: '0', released: '5' }
  assert.deepEqual([await go(w, loser), w.exposure(), w.left()], [back, ['short-1 5 1', 'short-1 5 0'], ['10']])
  // The place is free now. The old launch is over. Its key opens nothing, and its units are not returned twice.
  w.ms += 60_000
  assert.deepEqual([await go(w, loser), w.starts, w.bills(), w.left()], [{ kind: 'refused', why: 'stale' }, [winner.spend.attempt], ['0'], ['10']])
  // The five units are there for a new approved launch.
  assert.deepEqual([await go(w, w.approve('C', { place: 'other slot' })), w.starts.length], [{ kind: 'running' }, 2])
})

test('a launch without an answer keeps its units over a reset, for every caller, and nobody starts or pays for another one', async t => {
  const w = world(t), launch = w.approve('A')
  w.replies = false
  assert.deepEqual([await go(w, launch), w.starts.length], [held, 1])
  w.replies = true
  w.reset({ short: '5' })
  w.ms += 90_000
  // A new period. The first caller, another caller and one with a fresh approval of the same units.
  for (let run = 0; run < 2; run++) assert.deepEqual(await go(w, launch), held)
  assert.deepEqual([w.exposure(), w.left(), w.bills(), w.starts.length], [['short-1 5 1'], ['5'], [], 1])
  assert.deepEqual(await go(w, w.approve('B', { place: 'other slot' })), { kind: 'refused', why: 'exhausted' })
  // Paid units are no way out.
  const paid = w.approve('C', { place: 'third slot', provider: 'paid' })
  w.main.exec("UPDATE spend_grants SET overage='possible' WHERE provider='paid'")
  assert.deepEqual([await go(w, paid), w.starts.length], [{ kind: 'refused', why: 'unenforceable' }, 1])
  // The worker did run and stopped. It used three units of the old period, so the new one keeps its five.
  w.truth.set(launch.spend.attempt, { disposition: 'Terminal', turn: 0, exit: 0, session: 'session-x' })
  // Its usage is not reported yet. That is no zero.
  assert.deepEqual([await go(w, launch), w.bills(), w.exposure()], [{ kind: 'held', why: 'usage is pending' }, [], ['short-1 5 1']])
  w.used.set(launch.spend.attempt, 3)
  assert.deepEqual(await go(w, launch), { kind: 'settled', charged: '3', released: '2' })
  assert.deepEqual([(await go(w, launch)), w.bills(), w.exposure(), w.left(), w.starts.length], [{ kind: 'refused', why: 'stale' }, ['3'], ['short-1 5 0'], ['5'], 1])
})

test('a hosted launch: the answer is lost, the period ends, the owner proves that nothing started, and the units return once', async t => {
  const w = world(t), launch = w.approve('A', { hosted: true }), back = { kind: 'settled', charged: '0', released: '5' }
  w.arrives = false
  assert.deepEqual(await go(w, launch), held)
  w.reset({ short: '5' })
  w.ms += 60_000
  // Another caller cannot release it, take its place or charge a replacement.
  assert.deepEqual([await go(w, launch), await go(w, w.approve('B')), w.exposure(), w.bills()], [held, { kind: 'refused', why: 'exhausted' }, ['short-1 5 1'], []])
  w.truth.set(launch.spend.attempt, { disposition: 'ProvenNonStart', turn: 0, nonStart: 'retryable' })
  assert.deepEqual([await go(w, launch), await go(w, launch), w.exposure(), w.bills(), w.left(), w.starts], [back, { kind: 'refused', why: 'stale' }, ['short-1 5 0'], ['0'], ['5'], []])
  // The place is taken again at the generation that is seen, after the claim of the old launch ran out.
  w.arrives = true
  w.ms += 60_000
  assert.deepEqual([await go(w, w.approve('C', { hosted: true })), w.starts.length, w.host().claims.live('slot')], [{ kind: 'running' }, 1, 'C 3'])
  // Without the permission to upload, a hosted worker gets no work, and its units stay until its end is proven.
  const closed = world(t), quiet = closed.approve('A', { hosted: true })
  closed.upload = false
  assert.deepEqual([await go(closed, quiet), closed.exposure(), closed.bills()], [held, ['short-1 5 1'], []])
})

test('a place stays closed while its earlier launch has no outcome, also when the claim ran out and units are left', async t => {
  const w = world(t, { short: '20' }), first = w.approve('A'), second = w.approve('B')
  w.replies = false
  assert.deepEqual(await go(w, first), held)
  w.replies = true
  w.ms += 60_000
  assert.deepEqual([await go(w, second), w.starts], [{ kind: 'settled', charged: '0', released: '5' }, [first.spend.attempt]])
  w.truth.set(first.spend.attempt, { disposition: 'Terminal', turn: 0, exit: 0, session: 'session-x' })
  w.used.set(first.spend.attempt, 2)
  assert.deepEqual(await go(w, first), { kind: 'settled', charged: '2', released: '3' })
  w.ms += 60_000
  assert.deepEqual([await go(w, w.approve('C')), w.starts.length], [{ kind: 'running' }, 2])
})

test('only proof from the owner of the launch gives the units back, exactly once', async t => {
  const w = world(t), launch = w.approve('A')
  w.arrives = false
  assert.deepEqual([await go(w, launch), await go(w, launch), w.starts, w.exposure()], [held, held, [], ['short-1 5 1']])
  // A proof with a session, or for another turn, contradicts itself.
  for (const wrong of [{ disposition: 'ProvenNonStart', turn: 0 }, { disposition: 'ProvenNonStart', turn: 0, nonStart: 'retryable', session: 's' }, { disposition: 'ProvenNonStart', turn: 1, nonStart: 'retryable' }, { disposition: 'Terminal', turn: 0, session: 's' }] as Truth[]) {
    w.truth.set(launch.spend.attempt, wrong)
    assert.deepEqual([await go(w, launch), w.bills()], [held, []])
  }
  w.truth.set(launch.spend.attempt, { disposition: 'ProvenNonStart', turn: 0, nonStart: 'retryable' })
  // The proof needs the final zero of the meter, too.
  w.metered = false
  assert.deepEqual([await go(w, launch), w.bills()], [{ kind: 'held', why: 'usage is pending' }, []])
  w.used.set(launch.spend.attempt, 1)
  assert.deepEqual([await go(w, launch), w.bills(), w.exposure()], [{ kind: 'held', why: 'usage contradicts the proof' }, [], ['short-1 5 1']])
  w.used.clear()
  w.metered = true
  const both = await Promise.all([go(w, launch), go(w, launch)])
  assert.deepEqual([both[0], w.bills(), w.exposure(), w.left()], [{ kind: 'settled', charged: '0', released: '5' }, ['0'], ['short-1 5 0'], ['5']])
  // A new try needs a new approval. This attempt starts nothing, also when the provider works again.
  w.arrives = true
  assert.deepEqual([await go(w, launch), w.starts], [{ kind: 'refused', why: 'stale' }, []])
  assert.deepEqual([await go(w, w.approve('A2', { place: 'other slot' })), w.starts.length], [{ kind: 'running' }, 1])
})

test('a share, a permission, a deadline or a claim that changes after the reservation stops the launch and returns the units', async t => {
  const changes: [string, (w: World) => void][] = [
    ['a smaller share', w => { w.reset({ short: '2' }) }], ['the same share in a new period', w => { w.reset({ short: '5' }) }],
    ['no more admissions', w => { w.main.exec('UPDATE spend_policy SET accepting=0') }], ['no permission', w => { w.allowed = false }], ['a late caller', w => { w.ms = 100_000 }],
    ['a grant that is taken back', w => { w.main.exec('DELETE FROM spend_grants') }], ['a grant for less', w => { w.main.exec("UPDATE spend_grants SET ceiling='1'") }],
    ['a claim that ran out', w => { w.ms += 60_000 }],
  ]
  for (const [field, value] of [
    ['account', 'R'], ['alias', 'other'], ['provider', 'other'], ['initiative', 'other'], ['policyRev', 'v2'],
    ['enforcementRef', 'other'], ['enforcement', 'advisory'], ['unit', 'money'], ['includedOnly', 0],
    ['overage', 'possible'], ['overage', 'unknown'], ['overage', null],
  ] as const) {
    changes.push([`grant ${field} changed to ${value}`, w => { w.main.prepare(`UPDATE spend_grants SET ${field}=?`).run(value) }])
  }
  // Right after the reservation, and as the very last thing before the provider is called. A claim cannot run out before it is given.
  for (const [reason, change] of changes) for (const step of ['claim', 'start']) {
    if (reason === 'a claim that ran out' && step === 'claim') continue
    const w = world(t), launch = w.approve('A'), name = reason + ' at ' + step
    w.before.set(step, () => { change(w) })
    const [left] = reason === 'a smaller share' ? ['2'] : ['5']
    assert.deepEqual([await go(w, launch), w.starts, w.left(), w.exposure()], [{ kind: 'settled', charged: '0', released: '5' }, [], [left], ['short-1 5 0']], name)
    assert.equal(w.before.has(step), false, name)
    // The same launch is over, and nothing is returned twice.
    assert.deepEqual([(await go(w, launch)).kind, w.starts, w.bills()], ['refused', [], ['0']], name)
  }
  // Another worker has the place at the start, or the meter does not answer. The units stay until it does.
  const taken = world(t), slow = taken.approve('A')
  taken.metered = false
  taken.before.set('start', () => { taken.host().claims.transact('P', state => { state.leases.get('slot')!.holder = 'other'; return 'lost' }) })
  assert.deepEqual([await go(taken, slow), taken.starts, taken.exposure()], [{ kind: 'held', why: 'usage is pending' }, [], ['short-1 5 1']])
  // Before the reservation nothing is held at all.
  const early = world(t), stopped = early.approve('A')
  early.main.exec('UPDATE spend_policy SET accepting=0')
  assert.deepEqual([await go(early, stopped), early.exposure(), early.starts], [{ kind: 'refused', why: 'stale' }, [], []])
  // The claim was given and its answer lost. When the next caller comes, it has run out, and that caller takes the place again.
  const w = world(t), launch = w.approve('A')
  await assert.rejects(go(w, launch, { stop: 2, lost: true }), { message: 'caller is gone' })
  w.ms += 60_000
  assert.deepEqual([await go(w, launch), w.starts.length, w.host().claims.live('slot')], [{ kind: 'running' }, 1, 'A 2'])
  // A clock that goes back says nothing about the claim. The units stay, and the same launch goes on later.
  const back = world(t), waiting = back.approve('A')
  await go(back, back.approve('B', { ceiling: '1', place: 'other slot' }))
  back.main.exec("UPDATE spend_windows SET available='6'")
  back.ms = 10
  assert.deepEqual([await go(back, waiting), back.starts.length, back.exposure().length], [{ kind: 'held', why: 'claim is unknown' }, 1, 2])
})

/** A worker of A that stopped after three of its five units, or never started. B is another project with another alias of the same account. */
async function stopped(t: TestContext, started = true) {
  const w = world(t), a = w.approve('A'), b = w.approve('B', { ceiling: '2', place: 'other slot', project: 'P2', alias: 'second login' })
  const { project, provider, run, attempt, unit } = a.spend, ours = { project, provider, run, attempt, unit, account: 'Q' }, other = w.host().db
  w.arrives = started
  assert.deepEqual(await go(w, a), started ? { kind: 'running' } : held)
  w.truth.set(attempt, started ? { disposition: 'Terminal', turn: 0, exit: 0, session: 'session-' + attempt } : { disposition: 'ProvenNonStart', turn: 0, nonStart: 'retryable' })
  if (started) w.used.set(attempt, 3)
  /** Another connection saves a measurement of this worker. */
  const measure = (more: Partial<Measurement> = {}) => {
    const receipt = applyMeasurement({ ...ours, kind: 'event', stream: attempt, epoch: 1, event: 1, version: 2, amount: 4, ...more }, other)
    assert.ok(typeof receipt === 'object')
    return receipt.usageRef
  }
  return { w, a, b, ours, measure }
}
const exhausted = { kind: 'refused', why: 'exhausted' }, three = { kind: 'settled', charged: '3', released: '2' }, four = { kind: 'settled', charged: '4', released: '1' }

test('a correction just before the settlement keeps the hold, and the corrected usage is charged once', async t => {
  const plain = await stopped(t)
  assert.deepEqual([await go(plain.w, plain.b), await go(plain.w, plain.a), await go(plain.w, plain.b), plain.w.bills()], [exhausted, three, { kind: 'running' }, ['3']])
  for (const lost of [undefined, false, true]) {
    const { w, a, b, ours, measure } = await stopped(t), name = 'lost: ' + lost
    w.before.set('settle', () => { measure() })
    // The next caller has the old number too. Its reference can still be read, but it is not current.
    for (let run = 0; run < 2; run++) assert.deepEqual([await go(w, a), w.bills(), w.exposure(), await go(w, b)], [{ kind: 'held', why: 'conflict' }, [], ['short-1 5 1'], exhausted], name)
    w.used.set(ours.attempt, 4)
    w.versions.set(ours.attempt, 2)
    // The settlement is effect five of this path.
    if (lost !== undefined) await assert.rejects(go(w, a, { stop: 5, lost }), { message: 'caller is gone' }, name)
    assert.deepEqual([await go(w, a), w.bills(), w.left()], [lost ? { kind: 'refused', why: 'stale' } : four, ['4'], ['1']], name)
    // The settlement itself can be repeated on a new connection, but only for the same stop.
    const limitRef = String(w.main.prepare("SELECT limitRef FROM spend_holds WHERE key='A'").get()!.limitRef), usageRef = measure()!
    const again = (stopReceipt: string) => { const { db } = w.host(); return settle({ limitRef, usageRef, stopReceipt }, db, evidence(db, ours, limitRef, stopReceipt)) }
    const same = { charged: '4', released: '1' }
    assert.deepEqual(['stopped ', 'stopped ', 'another stop of '].map(stop => again(stop + ours.attempt)), [same, same, 'conflict'], name)
    assert.deepEqual([w.bills(), w.left(), await go(w, b)], [['4'], ['1'], exhausted], name)
  }
})

test('the hold stays while the current usage of the stop is not certain, and other usage does not disturb it', async t => {
  const rows: [string, Partial<Measurement>, string | undefined][] = [
    ['no amount', { amount: null }, 'uncertain'], ['no account', { account: undefined }, 'uncertain'], ['no stream', { stream: undefined }, 'uncertain'],
    ['two amounts for one version', { version: 1 }, 'uncertain'], ['the use of another attempt', { attempt: 'other' }, 'uncertain'],
    ['the alias in place of the account', { account: 'login' }, 'conflict'], ['one more event', { event: 2, version: 1, amount: 1 }, 'conflict'],
    ['the same amount again', { amount: 3 }, 'conflict'],
    ['another worker', { attempt: 'other', stream: 'other' }, undefined], ['another unit', { unit: 'tokens.input' }, undefined],
    ['the same names in another project', { project: 'P2', stream: 'other' }, undefined],
    ['the same names at another provider', { provider: 'other' }, undefined],
  ]
  for (const [name, more, why] of rows) {
    const { w, a, b, measure } = await stopped(t)
    w.before.set('settle', () => { measure(more) })
    assert.deepEqual([await go(w, a), w.bills(), await go(w, b)], why ? [{ kind: 'held', why }, [], exhausted] : [three, ['3'], { kind: 'running' }], name)
  }
  // A worker that never started has a final zero. Later usage contradicts the proof.
  const { w, a, b, measure } = await stopped(t, false)
  w.before.set('settle', () => { measure({ amount: 1 }) })
  assert.deepEqual([await go(w, a), w.bills(), await go(w, b)], [{ kind: 'held', why: 'conflict' }, [], exhausted])
})

test('a caller that is lost at any effect is replaced: never two workers, no unit lost and none returned twice', async t => {
  const plain = world(t), whole = plain.host()
  assert.deepEqual([await recoverAdmission(plain.approve('A'), plain, whole), whole.effects()], [{ kind: 'running' }, 4])
  for (let stop = 1; stop <= whole.effects(); stop++) for (const lost of [false, true]) {
    const w = world(t), launch = w.approve('A'), at = stop + (lost ? ' after' : ' before')
    // The start is caught by the session, so this caller ends with an uncertain launch.
    if (stop === 4) assert.deepEqual(await go(w, launch, { stop, lost }), held, at)
    else await assert.rejects(go(w, launch, { stop, lost }), { message: 'caller is gone' }, at)
    const admitted = stop === 4 || (stop === 3 && lost)
    // Before the admission the next caller starts the worker. After it, nobody does.
    assert.deepEqual([await go(w, launch), w.starts.length, w.exposure()], [admitted ? held : { kind: 'running' }, stop === 4 ? Number(lost) : admitted ? 0 : 1, ['short-1 5 1']], at)
    assert.deepEqual([(await go(w, launch)).kind, w.starts.length <= 1, w.bills()], ['held', true, []], at)
  }
  // The same while the units go back.
  const lose = async (w: World) => { await go(w, w.approve('A', { ceiling: '1' })); return w.approve('B', { ceiling: '4' }) }
  const full = world(t), loser = await lose(full), first = full.host()
  assert.deepEqual([await recoverAdmission(loser, full, first), first.effects()], [{ kind: 'settled', charged: '0', released: '4' }, 5])
  for (let stop = 1; stop <= first.effects(); stop++) for (const lost of [false, true]) {
    const w = world(t), launch = await lose(w), at = 'release ' + stop + (lost ? ' after' : ' before')
    await assert.rejects(go(w, launch, { stop, lost }), { message: 'caller is gone' }, at)
    const again = await go(w, launch), over = stop === 5 && lost
    assert.deepEqual([again, w.bills(), w.exposure().sort(), w.starts.length], [over ? { kind: 'refused', why: 'stale' } : { kind: 'settled', charged: '0', released: '4' }, ['0'], full.exposure().sort(), 1], at)
  }
})
