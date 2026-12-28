import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { chooseProvider } from '../choose.ts'
import { proposeEffort } from '../effort.ts'
import type { FundedChoice, RouteReport } from '../health.ts'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { fundedWorker, type FundedProvider } from '../../group-runner/src/funded.ts'
import { openSession, type Saved, type Store } from '../../group-runner/src/public-session.ts'
import { recoverAttempt, type AdmissionRefusal } from '../../group-runner/src/recovery.ts'
import { reserve, spendSchema } from '../../spend-limits/reserve.ts'
import { releaseNonStart } from '../../spend-limits/settle.ts'

const route = {
  id: 'desk', provider: 'vendor', host: 'gateway', transport: 'cli', account: 'A',
  model: 'worker-1', family: 'worker', billing: 'subscription', billingRef: 'included',
} as const
const candidate = {
  route, granted: true, funding: 'funded', efforts: ['medium', 'high'], operations: ['run'],
} as const
const job = { host: route.host, operation: 'run', minimum: 'medium', candidates: [candidate] } as const
const phase = { from: 'medium', to: 'high' } as const
const boost = {
  ...phase, route, operation: job.operation, cost: 2, required: ['week'],
  evidence: { ...phase, model: route.model, matched: true, withinBudget: true, recoveryPreserved: true,
    pairs: [{ id: 'x', floorMs: 9, higherMs: 8 }, { id: 'y', floorMs: 10, higherMs: 7 }] },
}
type Choice = Extract<ReturnType<typeof chooseProvider>, { status: 'chosen' }>
type Offer = { choice: Choice, effort: Choice['effort'] }

function writer(t: TestContext, available: number) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(spendSchema)
  db.exec("INSERT INTO spend_policy VALUES (1, 'p1', 1, 1)")
  db.prepare("INSERT INTO spend_windows VALUES ('plan', 'week', 'p1', 'units', ?, 'A', NULL, NULL, NULL)")
    .run(String(available))
  return db
}

function held(db: DatabaseSync) {
  return Number(db.prepare('SELECT sum(held) AS amount FROM spend_holds WHERE open=1').get()?.amount)
}

function preview(available: number, reserved: number) {
  const account = { ...candidate, funding: available > reserved ? 'funded' : 'exhausted' } as const
  const forecast = { window: 'week', fresh: true, resetInMs: 900, surplus: available - 1, reserved, protected: 0 }
  return proposeEffort({ ...job, candidates: [account] }, { ...boost, forecasts: [forecast] })
}

function fingerprint(funded: FundedChoice, choice: Choice) {
  return createHash('sha256').update(JSON.stringify([funded, choice.intent])).digest('hex')
}

function fund(db: DatabaseSync, run: string, { choice, effort }: Offer) {
  const intent = { key: run, intentDigest: 'work-' + run }
  const slot = reserveAttempt(intent, db)
  assert.ok(typeof slot === 'object')
  const { attempt } = slot
  const { provider, account } = choice.route
  const ceiling = effort === 'high' ? '3' : '1'
  const request = {
    key: 'hold-' + attempt, project: 'repo', provider, run, attempt, account, initiative: 'build',
    windows: ['week'], policyRev: 'p1', unit: 'units', ceiling, enforcementRef: 'limit-' + attempt,
  }
  db.prepare("INSERT INTO spend_grants VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', 1, 'blocked')")
    .run(request.project, provider, run, attempt, account, account, request.initiative,
      request.policyRev, request.enforcementRef, request.unit, ceiling)
  const receipt = reserve(request, db)
  if (typeof receipt === 'string') return receipt
  const funded: FundedChoice = {
    attempt, limitRef: receipt.limitRef, operation: job.operation, effort, windows: request.windows,
    preview: { route: choice.route, login: 'operator', generation: 'g1' },
  }
  const inputHash = fingerprint(funded, choice)
  const payload = { inputHash, revision: 'source', deadlineMs: 1000, limitRef: receipt.limitRef }
  assert.deepEqual(reserveAttempt(intent, db, { attempt, payload }), { attempt, admitted: true })
  return { request, intent, payload, funded, choice }
}

type Admission = Exclude<ReturnType<typeof fund>, string>

function competeForBoost(t: TestContext, available: number, [first, second]: string[]) {
  const db = writer(t, available)
  const a = preview(available, held(db)), b = preview(available, held(db))
  assert.equal(a.status, 'raised')
  assert.equal(b.status, 'raised')
  assert.deepEqual(a.choice, chooseProvider(job))
  const winner = fund(db, first, a)
  assert.ok(typeof winner === 'object')
  assert.equal(fund(db, second, b), 'exhausted')
  assert.equal(held(db), 3)
  return { db, winner, remaining: preview(available, held(db)) }
}

test('both callers see the same last boost. Only one can fund it, in either order', t => {
  for (const order of [['left', 'right'], ['right', 'left']]) {
    const { db, winner, remaining } = competeForBoost(t, 4, order)
    assert.equal(winner.funded.effort, 'high')
    assert.equal(remaining.status, 'floor')
    assert.equal(remaining.reason, 'insufficient')
    const retry = fund(db, order[1] + '-fresh', remaining)
    assert.ok(typeof retry === 'object')
    assert.equal(retry.funded.effort, 'medium')
    assert.equal(held(db), 4)
    assert.equal(preview(4, held(db)).status, 'hold')
  }
})

test('a stale boost does not imply even a funded floor', t => {
  const { remaining, db } = competeForBoost(t, 3, ['left', 'right'])
  assert.equal(remaining.status, 'hold')
  assert.deepEqual(remaining.excluded, [{ id: route.id, reason: 'exhausted' }])
  assert.equal(held(db), 3)
})

function report({ funded }: Admission): RouteReport {
  const { attempt, preview, effort, limitRef } = funded
  return { attempt, effort, limitRef, events: [], fresh: true, held: true,
    current: { ...preview, granted: true, signedIn: true, operations: ['run'] } }
}

async function start({ funded }: Admission, observed: RouteReport | undefined, reply?: RouteReport) {
  let saved: Saved | undefined
  const sessions: Store = {
    transact(_, decide) {
      const step = decide(structuredClone(saved))
      if (step.save) saved = structuredClone(step.save)
      return step.result
    },
  }
  const effects = { opens: 0, work: 0 }
  const adapter: FundedProvider = {
    async open() { effects.opens++; return 'session' },
    async find() { return null },
    async restrict(session, rules) {
      return { ...rules, session, role: 'builder', model: funded.preview.route.model,
        effort: funded.effort, revision: 'source', report: reply }
    },
    async receipts() { return [] },
    async deliver() { assert.fail('no guides in this fixture') },
    async turn() { effects.work++; return { output: 'done' } },
  }
  const { binding, provider } = fundedWorker(funded, () => observed, adapter)
  const session = await openSession({
    binding: { ...binding, role: 'builder' }, step: 'edit', revision: 'source',
    required: [], optional: [], maxGuideBytes: 0, tools: { required: [], permitted: [] },
    hosted: false, progressIntervalMs: 0,
    limits: { turns: 1, callsPerTurn: 1, deadlineMs: 1000, spendCap: funded.limitRef },
  }, provider, sessions, () => 0)
  if (session.kind === 'ready') assert.equal((await session.turn('work')).kind, 'done')
  return { sessions, effects, kind: session.kind }
}

test('a changed login cannot spend A’s hold. Only a fenced refusal and final billing reopen capacity', async t => {
  const { db, winner } = competeForBoost(t, 3, ['first', 'second'])
  const good = report(winner)
  const current = { ...good.current, route: { ...good.current.route, account: 'B' } }
  const { sessions, effects, kind } = await start(winner, { ...good, current }, good)
  assert.deepEqual([kind, effects], ['unsupported', { opens: 0, work: 0 }])

  const { request, payload, intent } = winner
  const { attempt } = request
  const { limitRef } = payload
  const proof: AdmissionRefusal = {
    attempt, ...payload, intentDigest: intent.intentDigest, disposition: 'ProvenNonStart',
    nonStart: 'retryable', requestRef: 'refusal', fenced: 'attempt',
  }
  const read = (reply?: AdmissionRefusal) => recoverAttempt(intent.key, 0, {
    sessions, reservations: db, refusal: async () => reply, access: () => 'result',
    lookup: assert.fail, cancel: assert.fail,
  })
  assert.equal(await read(), 'uncertain')
  assert.equal(await read({ ...proof, attempt: 'other' }), 'uncertain')
  const result = await read(proof)
  assert.ok(result !== 'uncertain' && result.disposition === 'ProvenNonStart' && result.requestRef)
  const ref = { limitRef, requestRef: result.requestRef }
  const release = (final: boolean) => releaseNonStart(ref, db, {
    permits: id => id === limitRef,
    refusal: () => final ? { ...request, ...proof, noCharge: true } : undefined,
  })
  assert.equal(release(false), 'uncertain')
  assert.equal(preview(3, held(db)).status, 'hold')
  assert.deepEqual(release(true), { requestRef: ref.requestRef, released: '3' })
  assert.equal(reserve(request, db), 'stale')
  const reranked = preview(3, held(db))
  assert.equal(reranked.status, 'raised')
  const retry = fund(db, 'fresh-attempt', reranked)
  assert.ok(typeof retry === 'object')
  assert.notEqual(retry.funded.attempt, attempt)
  assert.notEqual(retry.funded.limitRef, limitRef)
  const ready = await start(retry, report(retry), report(retry))
  assert.deepEqual([ready.kind, ready.effects], ['ready', { opens: 1, work: 1 }])
  assert.equal(held(db), 3)
})

test('a missing, late or wrong confirmation cannot launch work or free the boost', async t => {
  for (const failure of ['missing', 'late', 'effort', 'model', 'provider', 'account'] as const) {
    const { db, winner } = competeForBoost(t, 3, ['first', 'second'])
    const good = report(winner)
    const bad = failure === 'missing' ? undefined : failure === 'late' ? { ...good, attempt: 'old' }
      : failure === 'effort' ? { ...good, effort: 'medium' as const }
      : { ...good, current: { ...good.current, route: { ...good.current.route, [failure]: 'different' } } }
    const denied = await start(winner, bad, good)
    assert.deepEqual(denied.effects, { opens: 0, work: 0 }, failure)
    const lost = await start(winner, good, bad)
    assert.deepEqual([lost.kind, lost.effects], ['unsupported', { opens: 1, work: 0 }], failure)
    assert.deepEqual(reserve(winner.request, db), { limitRef: winner.funded.limitRef, held: '3' })
    assert.equal(preview(3, held(db)).status, 'hold')
  }
})

function resolve(revision: string, model: string, fresh = true) {
  const release = { provider: route.provider, alias: 'worker', id: model, channel: 'stable' } as const
  const policy = {
    decisionRef: 'plan-' + revision,
    gateway: { revision: 'g1', levels: { 3: { model: 'worker:latest', effort: 'high' } } },
    repository: { revision: 'r1', levels: {} },
    ticket: { revision: 't1', tags: ['complexity:3'], authorized: ['complexity'] },
    catalog: { revision, fresh, releases: [release] },
  } as const
  return chooseProvider({ ...job, policy, candidates: [{ ...candidate, route: { ...route, model } }] })
}

test('resolve latest again before reserving. A lost receipt recovers the admitted revision only', t => {
  const db = writer(t, 3)
  const initial = resolve('c1', 'worker-1')
  assert.equal(initial.status, 'chosen')
  assert.equal(resolve('c2', 'worker-2', false).status, 'hold')
  assert.equal(held(db), 0)
  const current = resolve('c2', 'worker-2')
  assert.equal(current.status, 'chosen')
  assert.notEqual(initial.intent?.decisionRef, current.intent?.decisionRef)
  const grant = fund(db, 'build', { choice: current, effort: current.effort })
  assert.ok(typeof grant === 'object')
  // The host keeps the selected settings. Runner and Spend Limits retain their respective receipts.
  const journal = JSON.stringify(grant)
  const { request, intent, payload, choice, funded } = JSON.parse(journal) as Admission
  const attempt = request.attempt
  const newer = resolve('c3', 'worker-3')
  assert.equal(newer.status, 'chosen')
  assert.deepEqual(reserve(request, db), { limitRef: payload.limitRef, held: '3' })
  assert.equal(payload.inputHash, fingerprint(funded, choice))
  assert.deepEqual(reserveAttempt(intent, db, { attempt, payload }), { attempt, admitted: false })
  const changed = { ...funded, preview: { ...funded.preview, route: newer.route } }
  const inputHash = fingerprint(changed, newer)
  assert.equal(reserveAttempt(intent, db, { attempt, payload: { ...payload, inputHash } }), 'conflict')
  assert.deepEqual([choice.intent?.catalogRevision, funded.preview.route.model, funded.effort],
    ['c2', 'worker-2', 'high'])
  assert.equal(held(db), 3)
})
