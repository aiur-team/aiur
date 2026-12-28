// Installed caller with authenticated fixture facts and an on-disk journal. No CI, worker or GitHub connection.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { requestDescriptionCheck } from '@aiur/pr-evidence-check/refresh'
import { verify } from '@aiur/pr-evidence-check/verify'
import { allowsProtectedWrite, enqueueReviewed } from '@aiur/merge-queue/enqueue'
import { mayStartStep, reconcileTicket } from '@aiur/group-tickets/reconcile'

const target = { repo: 'owner/project', branch: 'main', base: 'B', policyRev: 'R' }
const pull = { ...target, head: 'H', pr: 7 }
const unitRule = { context: 'unit', producer: 'ci', kind: 'check', scope: 'commit' }
const rule = { context: 'description', producer: 'ci', kind: 'check', scope: 'pr', checkRef: 'policy-2' }
const unit = { ...unitRule, repo: pull.repo, sha: pull.head, attempt: 'unit-1', result: 'success' }
const first = { ...rule, ...pull, sha: pull.head, scopeHash: 'scope', descriptionRev: 'D1', attempt: 'v1', result: 'success', order: 1 }
const second = { ...first, descriptionRev: 'D2', attempt: 'v2', order: 2 }
const third = { ...first, descriptionRev: 'D3', attempt: 'v3', order: 3 }
function snapshot(revision, ...checks) {
  return { ...pull, scopeHash: 'scope', checksComplete: true, required: [unitRule, { ...rule, descriptionRev: revision }],
    evidence: [unit, ...checks] }
}
const edited = snapshot('D2', first, first)
const refresh = verify(edited).descriptions[0].request

let file = workerData
function store() {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
  return db
}

// Each worker opens its own connection. Only the transaction that inserts a row may report a new request.
function reserve() {
  return requestDescriptionCheck(refresh, { transact(subject, apply) {
    assert.deepEqual(subject, { repo: pull.repo, pr: pull.pr })
    const db = store()
    try {
      db.exec('BEGIN IMMEDIATE')
      const saved = db.prepare('SELECT id, payload FROM requests').all()
      const journal = new Map(saved.map(row => [row.id, JSON.parse(row.payload)]))
      const answer = apply({ authorized: true, live: edited, journal })
      if (journal.size > saved.length)
        db.prepare('INSERT INTO requests VALUES (?, ?)').run(refresh.key, JSON.stringify(journal.get(refresh.key)))
      db.exec('COMMIT')
      return answer
    } finally {
      db.close()
    }
  } })
}

function reader() {
  return new Promise((resolve, reject) => {
    const child = new Worker(new URL(import.meta.url), { workerData: file })
    let result
    child.once('message', value => { result = value })
    child.once('error', reject)
    child.once('exit', status => status === 0 ? resolve(result) : reject(Error('Reader failed')))
  })
}

// Feed only current failure findings into Ticket Handling. A stale success must not become a repair.
function repair(report) {
  const scope = { scope: pull.repo, ref: 'task', generation: 'g', actor: 'writer', claimGeneration: '1' }
  const pr = { id: '7', head: pull.head, base: pull.base }
  const finding = { ...pr, revision: 'body', contribution: 'change', step: 'build',
    actionable: report.failed.length > 0, handled: false }
  const wake = { ...scope, kind: 'wake', attempt: 'attempt', wait: 'review', pull: pr, finding: finding.revision }
  const grant = { ...scope, actions: ['repair'], expiresAtMs: 50 }
  const ticket = { ...scope, revision: 'r1', atMs: 1, attempt: 'attempt', publishedHead: pr.head,
    wait: { id: 'review', attempt: 'attempt', claimGeneration: '1' },
    holds: {}, notifications: new Map(), receipts: new Map(),
    evidence: { owner: 'self', complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting',
      ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
      steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }],
      prs: [{ ...pr, state: 'review', contribution: 'change', finding }] } }
  reconcileTicket(wake, { transact: (_, apply) => apply(ticket, grant, 'r2') })
  const eligible = mayStartStep(ticket, grant, { ...wake, step: 'build' })
  assert.equal(ticket.notifications.size, Number(eligible))
  assert.deepEqual(ticket.evidence.labels, [])
  if (!eligible) assert.equal(ticket.revision, 'r1')
  return Number(eligible)
}

function plan(live) {
  const report = verify(live)
  const required = live.required.map(({ context, producer }) => ({ name: context, producer }))
  const checks = required.filter(row => report.satisfied.includes(JSON.stringify(['check', row.name, row.producer])))
    .map(row => ({ ...row, ...pull, result: 'success' }))
  const decision = report.descriptions?.find(row => row.kind === 'checked')
  const review = { ...pull, approved: true, independentHuman: true }
  return { key: 'submit', provider: 'native', generation: 1, authorityRef: 'grant', authorized: true,
    paused: false, method: 'squash', mode: 'after_approval', proofRefs: [unit.attempt, ...(decision ? [decision.proofRef] : [])],
    admission: { ...target, required, protected: true, current: true, enforced: true, writers: ['native'], actor: 'maintainer',
      allowAuthorMerge: false, principals: [], members: [{ ...pull, author: 'writer', internal: true,
        draft: false, review, carried: [], checks }] } }
}

async function submit(snapshot, current, expected) {
  const journal = new Map(), writes = []
  const result = await enqueueReviewed(plan(snapshot), {
    provider: 'native', atomic: true, transact: apply => apply(journal),
    async lookup() { assert.fail('unexpected second submission') },
    async enqueue(intent, allowed) {
      const live = plan(current)
      if (!allowed(live)) return { kind: 'refused', complete: true, intent }
      writes.push(intent)
      return { kind: 'queued', entry: 'E', complete: true, intent }
    },
  })
  assert.equal(result.kind, expected)
  return writes
}

async function run() {
  assert.deepEqual(verify(edited).satisfied, ['["check","unit","ci"]'])
  assert.equal((await submit(edited, edited, 'blocked')).length, 0)
  store().close()
  assert.deepEqual((await Promise.all([reader(), reader()])).sort(), ['recorded', 'requested'])
  assert.equal(reserve(), 'recorded')
  const db = store()
  const requests = db.prepare('SELECT payload FROM requests').all().map(row => JSON.parse(row.payload))
  db.close()
  assert.deepEqual(requests, [refresh])

  // Counterfactual. Per-reader journals ask twice. Treating stale evidence as failure also wakes a repair.
  const isolated = [1, 2].map(() => requestDescriptionCheck(refresh, {
    transact: (_, apply) => apply({ authorized: true, live: edited, journal: new Map() }),
  }))
  assert.deepEqual(isolated, ['requested', 'requested'])
  const stale = verify(edited)
  assert.equal(repair({ ...stale, failed: stale.stale }), 1)

  const waiting = snapshot('D2', { ...second, result: 'in_progress' }, first)
  assert.equal(verify(waiting).descriptions, undefined)
  assert.equal((await submit(waiting, waiting, 'blocked')).length, 0)
  const current = snapshot('D2', second, first, second)
  const repairs = [edited, waiting, current].reduce((total, input) => total + repair(verify(input)), 0)
  assert.equal(repair(verify(snapshot('D2', { ...second, result: 'failure' }))), 1)
  const admitted = await submit(current, current, 'queued')
  assert.equal(admitted.length, 1)
  const [intent] = admitted
  assert.equal(allowsProtectedWrite(intent, plan(snapshot('D3', second))), false)
  assert.equal(allowsProtectedWrite(intent, plan(snapshot('D2', { ...second, attempt: 'replacement' }))), false)
  const replaced = snapshot('D3', third)
  assert.equal((await submit(current, replaced, 'refused')).length, 0)
  // Negative control. Dropping the revision from proofRefs would let a different green description through.
  assert.equal(allowsProtectedWrite(intent, { ...plan(replaced), proofRefs: intent.proofRefs }), true)
  assert.equal(repairs,0)
}

async function approvalGate() {
  const optional = { ...second, producer: 'optional', attempt: 'extra', order: 4 }
  const failed = { ...second, result: 'failure' }
  const red = snapshot('D2', optional, failed, first)
  assert.equal(verify(red).failed.length, 1)
  assert.equal((await submit(red, red, 'blocked')).length, 0)
  const corrected = snapshot('D3', first, optional, failed)
  assert.equal(verify(corrected).descriptions[0].kind, 'refresh')
  assert.equal((await submit(corrected, corrected, 'blocked')).length, 0)
  const green = snapshot('D3', optional, first, third, failed)
  assert.equal((await submit(green, green, 'queued')).length, 1)
  assert.equal((await submit(green, red, 'refused')).length, 0)
}

if (!isMainThread) {
  parentPort.postMessage(reserve())
} else {
test('LIFE-25 and LAND-25 · one check per description and only current passing evidence can land', async t => {
  const root = mkdtempSync(join(tmpdir(),'description-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  file = join(root,'requests.sqlite')
  await run()
  await approvalGate()
})
}
