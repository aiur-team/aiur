import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from '@aiur/group-runner/attempt'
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
})
