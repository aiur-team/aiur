import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { commitQueue } from '@aiur/group-queue/commit'
import { restoreRank } from '@aiur/group-queue/restore'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { checkDeferrals, currentProposal, deferTicket } from '@aiur/group-tickets/deferral'
import { mayStartStep, reconcileTicket } from '@aiur/group-tickets/reconcile'
import { advance } from '@aiur/group-workflow/graph'
import { resumeStep } from '@aiur/group-workflow/instance'

test('Overlapping Workflow resumes share one Runner admission after a lost save reply', async t => {
  const steps = [{ id: 'build', kind: 'work', by: { id: 'worker' }, needs: [], instructions: 'build-r1', retries: 1 }]
  const input = { steps, available: new Set(['worker']), step: 'build', nowMs: 100, deadlineMs: 500 }
  const { definition } = advance(input)
  const scope = { scope: 'repo', ref: 'ticket', generation: 'g', actor: 'worker', claimGeneration: '1' }
  const pull = { id: 'P', base: 'b', head: 'h' }
  const finding = { ...pull, revision: 'change', step: 'build', contribution: 'c', actionable: true, handled: false }
  const wake = { ...scope, kind: 'wake', attempt: 'writer', wait: 'review', pull, finding: finding.revision }
  const grant = { ...scope, actions: ['start', 'repair'], expiresAtMs: 200 }
  const work = { id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }
  const evidence = { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'self',
    ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
    steps: [work], prs: [] }
  const ticket = { ...scope, attempt: null, revision: 'r', atMs: 100, publishedHead: null, evidence,
    holds: {}, receipts: new Map(), notifications: new Map() }
  const start = { ...scope, kind: 'start', step: 'build' }
  assert.equal(mayStartStep(ticket, grant, start), true)
  assert.equal(mayStartStep(ticket, grant, { ...start, step: 'other' }), false)
  evidence.steps = [{ id: 'build' }]
  assert.equal(mayStartStep(ticket, grant, start), false)

  Object.assign(ticket, { attempt: 'writer', publishedHead: 'h', wait: { id: 'review', attempt: 'writer', claimGeneration: '1' } })
  Object.assign(evidence, { attempt: 'waiting', confirmedLaunch: true, steps: [work],
    prs: [{ ...pull, state: 'review', contribution: 'c', finding }] })
  const notify = () => reconcileTicket(wake, { transact: (_, apply) => apply(ticket, grant, 'r2') })
  const { notification } = notify()
  assert.ok(notification)
  assert.equal(notify().status, 'recovered')
  const allowed = step => mayStartStep(ticket, grant, { ...wake, step })
  let saved = { id: notification, definition, version: 1, attempts: {} }
  const ready = Promise.withResolvers()
  let readers = 0, writes = 0
  const store = {
    async load() {
      const snapshot = structuredClone(saved)
      if (snapshot.version === 1) {
        if (++readers === 2) ready.resolve()
        await ready.promise
      }
      return snapshot
    },
    async commit(next, expected) {
      // Only one version can win. Neither caller receives its write result.
      if (saved.version === expected) {
        saved = structuredClone(next)
        writes++
      }
      throw Error('lost save reply')
    },
    async lookup() { assert.fail('no previous attempt') },
    async mayStart(step) { return allowed(step) },
  }
  const dependency = { id: 'base', delivered: null }
  work.prerequisites.push(dependency)
  const fresh = { ...store, load: async () => structuredClone(saved), commit() { assert.fail('blocked turn') } }
  for (const delivered of [null, false]) {
    dependency.delivered = delivered
    assert.deepEqual(await resumeStep(input, fresh), { status: 'held', reason: 'notAllowed' })
  }
  dependency.delivered = true
  const results = await Promise.all([resumeStep(input, store), resumeStep(input, store)])
  for (const result of results) {
    if (result.status !== 'start') assert.deepEqual(result, { status: 'stale' })
  }
  const offers = results.filter(result => result.status === 'start')
  assert.ok(offers.length > 0)
  const { key } = offers[0]
  assert.match(key, /\S/)
  assert.deepEqual([readers, writes, saved.version], [2, 1, 2])
  assert.deepEqual(saved.attempts, { build: [{ key, deadlineMs: 500 }] })
  for (const offer of offers) assert.deepEqual(offer, { status: 'start', key, deadlineMs: 500 })

  const dir = mkdtempSync(join(tmpdir(), 'resume-'))
  const file = join(dir, 'runner.db')
  let db
  t.after(() => {
    if (db?.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db = new DatabaseSync(file)
  const coordinated = { work: 'ticket', generation: '1', child: 'build' }
  const intent = { key, intentDigest: definition, coordinated }
  const { attempt } = reserveAttempt(intent, db)
  assert.match(attempt, /\S/)
  const payload = { inputHash: definition, revision: 'r1', deadlineMs: offers[0].deadlineMs, limitRef: 'local' }
  function admit() {
    const holdsClear = allowed(input.step)
    const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear }
    return reserveAttempt(intent, db, { attempt, payload, grant })
  }
  // A control arrives after Workflow's offer but before the Runner admission.
  evidence.labels = ['aiur:paused', 'aiur:blocked']
  assert.equal(admit(), 'denied')
  evidence.labels = ['aiur:blocked']
  assert.equal(admit(), 'denied')
  evidence.labels = []
  grant.claimGeneration = '2'
  assert.equal(admit(), 'denied')
  grant.claimGeneration = '1'
  for (const [index, offer] of offers.entries()) {
    assert.deepEqual(reserveAttempt({ ...intent, key: offer.key }, db), { attempt })
    assert.deepEqual(admit(), { attempt, admitted: index === 0 })
  }
  db.close()

  // A durable admission does not tell the restarted caller whether a worker launched.
  db = new DatabaseSync(file)
  const checkpoint = structuredClone(saved)
  const lookedUp = []
  const recovered = await resumeStep({ ...input, nowMs: 600, deadlineMs: 900 }, {
    async load() { return structuredClone(checkpoint) },
    async lookup(original) {
      lookedUp.push(original)
      assert.deepEqual(reserveAttempt({ ...intent, key: original }, db), { attempt })
      assert.deepEqual(admit(), { attempt, admitted: false })
      return { key: original, state: 'unknown' }
    },
    async mayStart() { assert.fail('uncertainty cannot authorize a retry') },
    async commit() { assert.fail('uncertainty cannot spend a retry') },
  })
  assert.deepEqual(lookedUp, [key])
  assert.deepEqual(recovered, { status: 'unknown', key, deadlineMs: 500, overdue: true })
  await returnAfterRelease(db)
})

/** Work held until release 5 returns after a missed event, and only the Runner admits it. */
async function returnAfterRelease(db) {
  const id = { scope: 'repo', ref: 'ticket', generation: 'g' }, planner = { ...id, actor: 'planner' }
  const start = { ...id, kind: 'start', actor: 'worker', claimGeneration: '1', step: 'build' }
  const evidence = { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'self', ready: true, automatic: true,
    granted: true, competingOffer: false, labels: [], children: [], proof: null, prs: [],
    steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }] }
  // Simulated: one store for the ticket and the queue, the grants and the owner of the releases. The Runner journal is a real local file.
  let ticket = { ...id, revision: 'r1', atMs: 0, attempt: null, publishedHead: null, evidence, holds: {}, receipts: new Map(),
    notifications: new Map(), deferrals: [], deferralReceipts: new Map(), priority: { rank: 2, decision: 'p1' } }
  let grant = { ...planner, actions: ['defer', 'end'], expiresAtMs: 1e12 }, lost = false, revisions = 1
  const authority = { transact(_, apply) {
    const next = structuredClone(ticket), answer = apply(next, grant, 'r' + ++revisions)
    ticket = next
    if (lost) throw Error('lost reply')
    return answer
  } }
  let queue = { queue: 'main', revision: 'q1', order: ['a', 'b', 'ticket', 'c', 'd'], holds: ['c'], weights: { p: 1 }, weeklyBps: {}, accounts: [],
    projects: { a: 'p', b: 'p', ticket: 'p', c: 'p', d: 'p' } }
  let allowed = true, dropped = false
  const receipts = new Map()
  const writer = actor => ({ transact(_, apply) {
    const mark = ({ restored }) => {
      const { decision, applied } = ticket.priority
      ticket.priority = { rank: queue.order.indexOf('ticket'), decision,
        applied: restored?.outcome === 'applied' ? { ...id, version: restored.version, decision: restored.decision } : applied }
    }
    const answer = apply({ actor, nextRevision: 'q' + ++revisions, allowed: name => allowed && name === 'main', read: () => queue,
      receipt: key => receipts.get(key),
      save(key, next, receipt) { queue = { ...queue, ...next }; receipts.set(key, receipt); mark(receipt) },
      note(key, receipt) { receipts.set(key, receipt); mark(receipt) },
      ticket(work, version) {
        if (work !== 'ticket') return
        const ended = [...ticket.deferralReceipts.values()].find(saved => saved.version === version)?.ended?.restore
        return { ...id, decision: ticket.priority.decision, ended, proposal: currentProposal(ticket) }
      } })
    if (dropped) { dropped = false; throw Error('lost reply') }
    return answer
  } })
  const reorder = order => {
    const { revision, holds, weights, weeklyBps } = queue
    const edit = { queue: 'main', actor: 'auto', key: 'auto-' + revision, expected: revision, preview: false, change: 'order', order, holds, weights, weeklyBps }
    assert.equal(typeof commitQueue(edit, writer('auto')), 'object')
  }
  const live = new Set(), end = { kind: 'release', target: 'prod', release: '5' }
  const observe = async asked => live.has(asked.target + '/' + asked.release) ? { end: asked, receipt: 'deploy' } : null
  const check = () => checkDeferrals(planner, { observe }, authority)
  const intent = { key: 'job', intentDigest: 'd', coordinated: { work: 'ticket', generation: '1', child: 'held' } }
  const { attempt } = reserveAttempt(intent, db)
  const admit = () => reserveAttempt(intent, db, { attempt, payload: { inputHash: 'd', revision: 'r1', deadlineMs: 1e12, limitRef: 'local' },
    grant: { ...intent.coordinated, attempt, owned: true, host: true, spend: true,
      holdsClear: mayStartStep(ticket, { ...start, actions: ['start'], expiresAtMs: 1e12 }, start) } })

  assert.equal(deferTicket({ ...planner, key: 'hold', revision: 'r1', reason: 'needs release 5', reviewAtMs: 1e9, end }, authority).status, 'held')
  reorder(['a', 'b', 'c', 'd', 'ticket'])
  live.add('staging/5')
  const { nextCheckAtMs } = await check()
  assert.equal(nextCheckAtMs, 300_000)
  assert.equal(admit(), 'denied')
  // Release 5 goes live and nobody listens. Without the right to end holds, the catch-up changes nothing.
  live.add('prod/5')
  ticket.atMs = nextCheckAtMs
  const { actions } = grant
  grant = { ...grant, actions: ['defer'] }
  assert.deepEqual(await check(), { status: 'withheld' })
  assert.equal(admit(), 'denied')
  grant = { ...grant, actions }
  // Two checks overlap, and the save that ends the hold loses its reply. The other one still proposes the rank from the receipt.
  const both = Promise.withResolvers()
  let looking = 0
  const together = () => checkDeferrals(planner, { async observe(asked) {
    if (++looking === 2) { lost = true; both.resolve() }
    await both.promise
    return observe(asked)
  } }, { transact(where, apply) { try { return authority.transact(where, apply) } finally { if (looking === 2) lost = false } } })
  const restore = { version: 'r2', rank: 2, decision: 'p1' }, proposed = { status: 'checked', ended: [], waiting: [], restore, nextCheckAtMs: 600_000 }
  assert.deepEqual(await Promise.all([together(), together()]), [{ status: 'uncertain' }, proposed])
  assert.deepEqual([ticket.deferrals, ticket.priority.rank, ticket.attempt], [[], 4, null])
  // The Queue was not reached. The next due check proposes the same version again, with no event.
  ticket.atMs = proposed.nextCheckAtMs
  const later = await check()
  assert.deepEqual(later, { ...proposed, nextCheckAtMs: 900_000 })
  // The queue happens to put the ticket at its old place and moves it away again. Without a record, the proposal stays.
  for (const order of [['a', 'b', 'ticket', 'c', 'd'], ['a', 'b', 'c', 'd', 'ticket']]) {
    reorder(order)
    assert.deepEqual(await check(), later)
  }
  const ask = actor => restoreRank({ queue: 'main', actor, work: 'ticket', ticket: id, restore: later.restore }, writer(actor))
  // Without the right to edit the queue, nothing moves. Then the first reader applies it and loses the reply.
  allowed = false
  assert.equal(ask('one'), 'denied')
  assert.equal(ticket.priority.rank, 4)
  allowed = true
  dropped = true
  assert.equal(ask('one'), 'unavailable')
  const done = ask('two')
  assert.deepEqual([done.actor, done.restored.outcome, done.restored.version, queue.order], ['one', 'applied', 'r2', ['a', 'b', 'ticket', 'c', 'd']])
  // The queue moves on by itself. Both readers get the first receipt, and the ticket asks for no more checks.
  reorder(['ticket', 'a', 'b', 'c', 'd'])
  assert.deepEqual([ask('one'), ask('two'), ticket.priority.rank], [done, done, 0])
  assert.deepEqual(await check(), { status: 'checked', ended: [], waiting: [] })
  assert.deepEqual([queue.holds, ticket.attempt], [['c'], null])
  assert.deepEqual([admit(), admit()], [{ attempt, admitted: true }, { attempt, admitted: false }])
}
