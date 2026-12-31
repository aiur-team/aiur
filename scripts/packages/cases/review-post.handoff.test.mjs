import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual as same } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { claim, ownsChild } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'

const ticket = { scope: 'studio', ref: '42', generation: 'T1' }
const pull = { id: '8', base: 'B', head: 'H1' }
const route = { ...ticket, repoId: 'game', pr: pull.id, audience: 'team', publisher: 'host' }
const publisher = { repoId: route.repoId, workKey: 'review-42', holder: route.publisher, scope: 'pr-8-comments' }
const writer = { ...ticket, actor: 'writer', claimGeneration: '7' }
const F1 = { id: 'F1', revision: 'F1-r1', path: 'ship.ts', line: 9, body: 'A repeated frame moves twice.' }
const F2 = { id: 'F2', revision: 'F2-r1', path: 'ship.ts', line: 20, body: 'Focus loss leaves a key down.' }
const digest = body => createHash('sha256').update(body).digest('hex')
const disconnected = 81

const leases = state => ({ transact: (_, decide) => decide(state.claims, state.now) })

// The host supplies one authoritative snapshot and clock per transaction.
function lock(file, run) {
  const db = new DatabaseSync(file)
  try {
    db.exec('BEGIN IMMEDIATE')
    const state = deserialize(db.prepare('SELECT data FROM desk').get().data)
    const result = run(state)
    db.prepare('UPDATE desk SET data = ?').run(serialize(state))
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

function notify(state, finding) {
  const journal = { ...state.journal, atMs: state.now }
  const grant = state.writerGrant?.repoId === route.repoId ? state.writerGrant : null
  const intent = { ...writer, kind: 'wake', pull, attempt: 'W1' }
  if (finding) {
    const rejection = { revision: finding.revision, head: pull.head, base: pull.base,
      step: 'build', actionable: true, handled: false, contribution: 'patch' }
    journal.evidence = { ...journal.evidence,
      prs: journal.evidence.prs.map(pr => pr.id === pull.id ? { ...pr, finding: rejection } : pr) }
    intent.finding = finding.revision
    intent.wait = 'wait-1'
  }
  return reconcileTicket(intent, {
    transact: (_, decide) => decide(journal, grant, journal.revision + '+'),
  })
}

function prepare(file) {
  const state = {
    now: 10, claims: { leases: new Map(), receipts: new Map() },
    receipts: new Map(), intents: new Map(), linked: new Map(), manual: new Set(),
    requests: 0, posts: [], reads: 0, complete: true, mode: 'draft',
    grant: { route: { ...route }, read: true, publish: true, until: 50 },
    writerGrant: { ...writer, repoId: route.repoId, actions: ['requestReview', 'repair'], expiresAtMs: 50 },
    journal: {
      ...ticket, repoId: route.repoId, revision: 'v1', attempt: 'W1', publishedHead: pull.head,
      wait: { id: 'wait-1', attempt: 'W1', claimGeneration: writer.claimGeneration },
      holds: {}, receipts: new Map(), notifications: new Map(),
      evidence: {
        complete: true, closed: false, attempt: 'waiting', confirmedLaunch: true, owner: 'self',
        granted: true, ready: true, automatic: false, competingOffer: false, children: [], labels: [], proof: null,
        steps: [{ id: 'build', prerequisites: [], prerequisiteCoverage: 'complete' }],
        prs: [{ ...pull, state: 'readyForReview', contribution: 'patch' }],
      },
    },
  }
  const approved = notify(state)
  assert.equal(approved.status, 'applied')
  // Both findings belong to this report even when the active review moves on.
  const origin = { route, pull, number: 1, notification: approved.notification }
  state.report = { origin, findings: [F1, F2] }
  state.round = structuredClone(origin)
  const request = { ...publisher, action: 'acquire', scopes: [publisher.scope], ttlMs: 20 }
  const lease = claim({ ...request, op: 'reserve', expectedGeneration: '0' }, leases(state))
  assert.deepEqual(lease, { generation: '1', expiresAtMs: 30 })
  state.sender = { ...request, child: 'sender', op: 'delegate', expectedGeneration: lease.generation }
  assert.deepEqual(claim(state.sender, leases(state)), lease)
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE desk (data BLOB NOT NULL)')
    db.prepare('INSERT INTO desk VALUES (?)').run(serialize(state))
  } finally { db.close() }
}

function mayRead({ grant, now, journal, report }) {
  return same(grant?.route, route) && grant.read === true && now < grant.until &&
    same(report.origin.route, route) && same(report.origin.pull, pull) &&
    journal.scope === ticket.scope && journal.ref === ticket.ref &&
    journal.generation === ticket.generation && journal.repoId === route.repoId
}

function currentFinding(state, finding) {
  return same(state.report.findings.filter(row => row.id === finding.id), [finding])
}

function mayPublish(state, finding) {
  if (!mayRead(state) || state.grant.publish !== true || state.mode !== 'publish' ||
      !same(state.round, state.report.origin) || !currentFinding(state, finding)) return false
  // Rechecking readiness must never recreate a missing notification.
  const ready = notify({ ...state, journal: structuredClone(state.journal) })
  return ready.status === 'recovered' && ready.notification === state.round.notification
}

// Only this invocation's synchronous write can lead to a send. The receipt also returns on replay.
function intent(state, finding, issue) {
  if (!mayRead(state)) return 'withheld'
  const { origin } = state.report
  const payload = { ...origin, finding }
  const op = JSON.stringify([origin.route, origin.number, finding.id])
  const effect = { ...publisher, generation: state.sender.expectedGeneration, op, digest: digest(JSON.stringify(payload)) }
  const access = issue && mayPublish(state, finding) ? 'publish' : 'history'
  let fresh = false
  const result = commitEffect(effect, {
    transactEffect(_, decide) {
      return decide({ claims: state.claims, receipts: state.receipts, nowMs: state.now, access,
        write() {
          state.intents.set(op, payload)
          fresh = true
        },
      })
    },
  })
  if (access === 'history' && result === 'lost' && !state.intents.has(op)) return 'draft'
  if (result.id !== op) return result
  if (!same(state.intents.get(op), payload)) return 'uncertain'
  return { fresh, sender: state.sender, order: { op, payload } }
}

// A separate endpoint transaction. It has no duplicate suppression.
function issue(file, finding, { beforeSend, disconnect } = {}) {
  const permit = lock(file, state => intent(state, finding, true))
  if (!permit.fresh) return permit.order ? 'inspect' : permit
  const { order } = permit
  if (beforeSend) lock(file, beforeSend)
  const response = lock(file, state => {
    if (!same(order.payload, { ...state.round, finding }) ||
        !mayPublish(state, finding) || !ownsChild(permit.sender, leases(state))) return 'withheld'
    assert.deepEqual(state.intents.get(order.op), order.payload)
    assert.ok(state.receipts.has(order.op))
    const number = ++state.requests
    state.posts.push({ ...order, comment: 'C' + number, thread: 'T' + number })
    return 'accepted'
  })
  if (disconnect && response === 'accepted') process.exit(disconnected)
  return response
}

if (process.argv[2] === 'send') {
  issue(process.argv[3], F1, { disconnect: true })
  assert.fail('caller received a reply')
}

// The host has a complete, authenticated snapshot of the original endpoint or must wait.
function recover(file, finding) {
  return lock(file, state => {
    const saved = intent(state, finding, false)
    const { id, revision } = finding
    const head = state.journal.publishedHead
    if (saved === 'draft' && head && head !== pull.head && currentFinding(state, finding)) {
      return { observed: { id, revision, publication: 'draft' }, reason: 'superseded', needsDisposition: true }
    }
    if (!saved.order) return saved
    state.reads++
    const { op, payload } = saved.order
    const matches = state.posts.filter(row => row.op === op)
    const post = matches[0]
    const { comment, thread } = post ?? {}
    const link = { comment, thread, digest: digest(payload.finding.body) }
    if (!currentFinding(state, finding) || state.complete !== true || matches.length !== 1 || !same(post.payload, payload) ||
        ![comment, thread].every(id => typeof id === 'string' && id.trim()) ||
        (state.linked.has(op) && !same(state.linked.get(op), link))) {
      state.manual.add(op)
      return 'unresolved'
    }
    state.linked.set(op, link)
    const repair = same(state.round, state.report.origin) ? notify(state, finding).status : 'withheld'
    return { observed: { id, revision, publication: 'posted', comment, thread },
      digest: link.digest, repair }
  })
}

function counts(file) {
  return lock(file, s => ({
    requests: s.requests, posts: s.posts.length, issued: s.receipts.size, linked: s.linked.size,
    repairs: [...s.journal.notifications.values()].filter(n => n.kind === 'repair').length,
    manual: s.manual.size,
  }))
}

function interrupt(file) {
  prepare(file)
  assert.equal(issue(file, F1), 'draft')
  lock(file, state => { state.mode = 'publish' })
  const child = spawnSync(process.execPath, [import.meta.filename, 'send', file],
    { timeout: 5000, encoding: 'utf8', env: {} })
  assert.equal(child.status, disconnected, child.stderr)
  assert.deepEqual(counts(file), { requests: 1, posts: 1, issued: 1, linked: 0, repairs: 0, manual: 0 })
}

function exact(file) {
  interrupt(file)
  assert.equal(issue(file, F1), 'inspect')
  assert.equal(lock(file, s => s.requests), 1, 'replay cannot post twice')
  assert.equal(recover(file, { ...F1, body: 'different text' }), 'conflict')
  assert.equal(recover(file, { ...F1, revision: 'F1-r2' }), 'conflict')
  assert.equal(lock(file, s => s.reads), 0)
  const observed = { id: 'F1', revision: 'F1-r1', publication: 'posted', comment: 'C1', thread: 'T1' }
  const expected = { observed, digest: digest(F1.body), repair: 'applied' }
  assert.deepEqual(recover(file, F1), expected)
  assert.deepEqual(recover(file, F1), { ...expected, repair: 'recovered' })
  assert.deepEqual(counts(file), { requests: 1, posts: 1, issued: 1, linked: 1, repairs: 1, manual: 0 })
  const original = lock(file, s => s.posts[0])
  for (const edit of [{ comment: 'replacement' }, { thread: 'other' },
    { payload: { ...original.payload, finding: { ...F1, body: 'Edited after confirmation' } } }]) {
    lock(file, s => { s.posts = [{ ...original, ...edit }] })
    assert.equal(recover(file, F1), 'unresolved')
  }
  assert.equal(issue(file, F1), 'inspect')
  assert.deepEqual(counts(file), { requests: 1, posts: 1, issued: 1, linked: 1, repairs: 1, manual: 1 })
}

function ambiguous(file) {
  interrupt(file)
  const original = lock(file, s => s.posts[0])
  for (const posts of [[], [original, { ...original, comment: 'C2' }], [{ ...original, thread: '' }],
    [{ ...original, payload: { ...original.payload, finding: { ...F1, line: 12 } } }]]) {
    lock(file, s => { s.posts = posts })
    assert.equal(recover(file, F1), 'unresolved')
    assert.equal(issue(file, F1), 'inspect')
    assert.deepEqual(counts(file), { requests: 1, posts: posts.length, issued: 1, linked: 0, repairs: 0, manual: 1 })
  }
  lock(file, s => {
    s.posts = [original]
    s.complete = false
  })
  assert.equal(recover(file, F1), 'unresolved')
  lock(file, s => {
    s.complete = true
    s.report.findings[0].revision = 'F1-r2'
  })
  assert.equal(recover(file, F1), 'unresolved', 'the source finding changed')
  assert.equal(counts(file).repairs, 0)
}

function afterChange(file, number, head) {
  interrupt(file)
  lock(file, s => {
    s.journal.publishedHead = head
    s.journal.evidence.prs[0].head = head
    if (number !== 1) {
      s.round.number = number
      s.round.pull = { ...pull, head }
      if (head !== pull.head) s.round.notification = null
    }
  })
  assert.deepEqual(recover(file, F1), {
    observed: { id: 'F1', revision: 'F1-r1', publication: 'posted', comment: 'C1', thread: 'T1' },
    digest: digest(F1.body), repair: 'withheld',
  })
  assert.equal(issue(file, F1), 'inspect')
  assert.equal(issue(file, F2), 'draft')
  if (head !== pull.head) {
    assert.deepEqual(recover(file, F2), { observed: { id: 'F2', revision: 'F2-r1', publication: 'draft' },
      reason: 'superseded', needsDisposition: true })
  }
  assert.deepEqual(counts(file), { requests: 1, posts: 1, issued: 1, linked: 1, repairs: 0, manual: 0 })
}

function access(file) {
  interrupt(file)
  const grant = lock(file, s => s.grant)
  for (const change of [null, { ...grant, read: false }, { ...grant, until: 10 },
    ...Object.keys(route).map(field => ({ ...grant, route: { ...route, [field]: 'other' } }))]) {
    lock(file, s => { s.grant = change })
    assert.equal(recover(file, F1), 'withheld')
    assert.equal(issue(file, F1), 'withheld')
    assert.equal(issue(file, F2), 'withheld')
  }
  assert.equal(lock(file, s => s.reads), 0)
  lock(file, s => {
    s.grant = { ...grant, publish: false }
    s.now = 30
    s.writerGrant = null
  })
  assert.equal(issue(file, F2), 'draft')
  assert.equal(recover(file, F1).repair, 'withheld')
  assert.deepEqual(counts(file), { requests: 1, posts: 1, issued: 1, linked: 1, repairs: 0, manual: 0 })
}

function beforeRequest(file) {
  prepare(file)
  lock(file, s => { s.mode = 'publish' })
  for (const change of [{ line: 21 }, { path: 'other.ts' }, { revision: 'new' }, { body: 'changed' }])
    assert.equal(issue(file, { ...F1, ...change }), 'draft')
  lock(file, s => { s.journal.evidence.prs[0].base = 'other' })
  assert.equal(issue(file, F1), 'draft')
  lock(file, s => {
    s.journal.evidence.prs[0].base = pull.base
    s.journal.notifications.clear()
  })
  assert.equal(issue(file, F1), 'draft')
  assert.equal(issue(file, F1), 'draft')
  assert.equal(counts(file).issued, 0)
  lock(file, s => {
    assert.equal(notify(s).status, 'applied')
    s.now = 30
  })
  assert.equal(issue(file, F1), 'lost', 'lease expired at commit')
  assert.deepEqual(counts(file), { requests: 0, posts: 0, issued: 0, linked: 0, repairs: 0, manual: 0 })
}

function interruptedBeforeSend(file, beforeSend) {
  prepare(file)
  lock(file, s => { s.mode = 'publish' })
  assert.equal(issue(file, F1, { beforeSend }), 'withheld')
  // Restore access, but leave any newer round in place for the retry.
  lock(file, s => {
    s.grant = { route, read: true, publish: true, until: 50 }
    s.journal.repoId = route.repoId
    s.writerGrant.repoId = route.repoId
  })
  assert.equal(issue(file, F1), 'inspect')
  assert.equal(recover(file, F1), 'unresolved')
  assert.deepEqual(counts(file), { requests: 0, posts: 0, issued: 1, linked: 0, repairs: 0, manual: 1 })
}

test('recover an interrupted review comment and propose one repair for the waiting writer', t => {
  const dir = mkdtempSync(join(tmpdir(), 'review-post-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  beforeRequest(join(dir, 'stale.sqlite'))
  interruptedBeforeSend(join(dir, 'revoked.sqlite'), s => { s.grant = null })
  interruptedBeforeSend(join(dir, 'rerouted.sqlite'), s => { s.grant.route.repoId = 'fork' })
  interruptedBeforeSend(join(dir, 'expired.sqlite'), s => { s.now = 30 })
  interruptedBeforeSend(join(dir, 'round.sqlite'), s => { s.round.number = 2 })
  interruptedBeforeSend(join(dir, 'journal.sqlite'), s => { s.journal.repoId = 'fork' })
  interruptedBeforeSend(join(dir, 'writer.sqlite'), s => { s.writerGrant.repoId = 'fork' })
  exact(join(dir, 'confirmed.sqlite'))
  ambiguous(join(dir, 'uncertain.sqlite'))
  afterChange(join(dir, 'superseded.sqlite'), 1, 'H2')
  afterChange(join(dir, 'new-round.sqlite'), 2, 'H2')
  afterChange(join(dir, 'same-head.sqlite'), 2, 'H1')
  access(join(dir, 'access.sqlite'))
})
