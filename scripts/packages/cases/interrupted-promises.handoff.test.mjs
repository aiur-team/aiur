import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { recoverPromise } from '@aiur/group-tickets/promises'
import { deliver } from '@aiur/message-delivery/receipts'

const ticket = { scope: 'game', ref: 'T', generation: '1' }
const stoppedAt = 11 * 60_000, expiry = stoppedAt + 20
const step = { ...ticket, outcome: 'O1', version: 1, workKey: 'paint', attempt: 'A' }
const audience = { recipient: 'creator', destination: 'D1' }
const direction = { source: 'tickets', channel: 'inbox', recipient: audience.recipient, digest: 'notice-v1',
  account: 'team', session: 'private-session', targetAttempt: 'listener-1', route: 'local', addressed: true, fromAgent: true }
const binding = { ...step, ...audience, claimGeneration: 'c1', status: 'active' }
const saved = {
  ...ticket, revision: 'r1', attempt: 'A', publishedHead: null, holds: {}, notifications: new Map(), receipts: new Map(),
  promises: [binding, { ...binding, outcome: 'O2' }],
  report: { ...ticket, revision: 'r1', attempt: 'A', claimGeneration: 'c1', stop: 'interrupted', progress: null, branch: null },
  evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'stopped',
    ready: true, automatic: true, granted: true, competingOffer: false, labels: ['aiur:paused'],
    steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null },
}

// Simulated host grants. The same actor can read independently or through one authenticated route.
const readers = new Map([
  ['first', { actor: 'first', via: null }],
  ['second', { actor: 'second', via: null }],
  ['second-via-inbox', { actor: 'second', via: { ...direction } }],
])

function login(db, loginId, nowMs, reads) {
  const load = key => {
    reads.push(key)
    const row = db.prepare('SELECT value FROM records WHERE key=?').get(key)
    return row && deserialize(row.value)
  }
  const store = (key, value) => db.prepare('INSERT OR REPLACE INTO records VALUES (?,?)').run(key, serialize(value))
  const session = { read, offer, close: () => db.close(), access: true, route: direction, notify: true, nowMs }
  function read() {
    const { nowMs } = session
    const reader = readers.get(loginId)
    if (session.access !== true || !reader ||
        !Number.isSafeInteger(nowMs) || nowMs < 0 || nowMs >= expiry) return []
    if (reader.via !== null && !isDeepStrictEqual(reader.via, session.route)) return []
    const record = load('ticket')
    return record.promises.flatMap(({ scope, ref, generation, outcome, version, workKey, attempt }) => {
      const request = { scope, ref, generation, outcome, version, workKey, attempt, actor: reader.actor }
      const grant = { ...request, ...audience, revision: record.revision, expiresAtMs: expiry, notify: session.notify }
      const result = recoverPromise(request, { ...record, atMs: nowMs }, grant)
      return result.status === 'withheld' ? [] : [{ outcome, ...result }]
    })
  }
  function offer(notice, { lost = false, operation = 'dispatch', observations = [] } = {}) {
    try {
      db.exec('BEGIN IMMEDIATE')
    } catch (error) {
      if (error.code === 'ERR_SQLITE_ERROR' && error.errcode === 5) return 'unavailable' // SQLITE_BUSY
      throw error
    }
    try {
      const checked = notice && read().find(row => isDeepStrictEqual(row.notice, notice))?.notice
      if (!checked) return 'locked'
      const origin = { ...load(checked.destination), messageId: checked.messageId }
      if (origin.recipient !== checked.recipient ||
          !isDeepStrictEqual({ ...session.route, messageId: checked.messageId }, origin)) return 'locked'
      return submit(origin, operation, observations, lost)
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
  }
  function submit(origin, operation, observations, lost) {
    return deliver({ ...origin, settingsRevision: 1, operation }, {
      transact(key, request, decide) {
        const prior = load(key)
        const step = decide({
          lookup: prior ? 'existing' : 'first', saved: prior, origin, current: origin,
          nowMs: session.nowMs, readByMs: stoppedAt + 15, readUntilMs: expiry, sendUntilMs: expiry,
          settings: { channel: origin.channel, listener: origin.recipient, revision: 1, mode: 'sync', locked: true },
          hold: false, event: null, target: 'active', observations,
          adapter: { verified: true, queue: true, wake: false, steer: false, ping: false },
        })
        if (step.save) store(key, step.save)
        if (step.dispatch) db.prepare('INSERT INTO queue VALUES (?)').run(serialize({ action: step.dispatch, request }))
        db.exec('COMMIT')
        if (lost) throw Error('reply lost after commit')
        return step.result
      },
    })
  }
  return session
}

test('a second login recovers two promises after one lost reply without sending again or widening access', t => {
  const dir = mkdtempSync(join(tmpdir(), 'promises-')), file = join(dir, 'ticket.db')
  const connect = () => new DatabaseSync(file, { timeout: 0 })
  const db = connect()
  let client
  t.after(() => {
    client?.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec('CREATE TABLE records(key TEXT PRIMARY KEY, value BLOB); CREATE TABLE queue(value BLOB)')
  const store = (key, value) => db.prepare('INSERT OR REPLACE INTO records VALUES (?,?)').run(key, serialize(value))
  const queued = () => db.prepare('SELECT value FROM queue').all().map(row => deserialize(row.value))
  const records = () => db.prepare('SELECT key, value FROM records ORDER BY key').all()
  const reads = []
  function contend(notice) {
    const holder = login(db, 'second', stoppedAt, reads)
    assert.deepEqual(holder.read()[0].notice, notice)
    const before = records()
    reads.length = 0
    db.exec('BEGIN IMMEDIATE')
    try {
      assert.equal(client.offer(notice), 'unavailable')
      // Starting a nested transaction is a caller error. Leave the outer transaction alone.
      assert.throws(() => holder.offer(notice), { code: 'ERR_SQLITE_ERROR', errcode: 1 })
      assert.equal(db.isTransaction, true)
      assert.deepEqual(reads, [])
      client.access = false
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
    assert.equal(client.offer(notice), 'locked')
    assert.deepEqual(reads, [])
    assert.deepEqual(records(), before)
    assert.deepEqual(queued(), [])
    client.access = true
  }
  function rejectWrongRecipient(notice) {
    const wrong = { ...direction, recipient: 'other' }
    store(audience.destination, wrong)
    client.route = wrong
    const before = records(), queue = queued()
    reads.length = 0
    const result = client.offer(notice)
    assert.deepEqual(queued(), queue)
    assert.equal(result, 'locked')
    assert.deepEqual(reads, ['ticket', audience.destination])
    assert.deepEqual(records(), before)
    store(audience.destination, direction)
    client.route = direction
  }
  store('ticket', saved)
  store(audience.destination, direction)
  client = login(connect(), 'first', stoppedAt, reads)
  const [first] = client.read()
  assert.deepEqual([first.status, first.work, first.paused, first.phase], ['interrupted', 'queued', true, 'in_progress'])
  assert.deepEqual(queued(), [])
  rejectWrongRecipient(first.notice)
  client.route = { ...direction, route: 'other' }
  assert.equal(client.offer(first.notice), 'locked')
  assert.deepEqual(queued(), [])
  client.route = direction
  contend(first.notice)
  assert.equal(client.offer(first.notice, { lost: true }), 'unavailable')
  const key = { ...direction, messageId: first.notice.messageId }
  assert.deepEqual(queued(), [{ action: 'queue', request: key }])
  client.close()

  // A checkpoint has since been found. The tracker and prior attempt still belong to the same ticket.
  const checkpoint = { ...saved, revision: 'r2', report: { ...saved.report, revision: 'r2', progress: 'checkpoint-1' } }
  store('ticket', checkpoint)
  client = login(connect(), 'second', stoppedAt + 2, reads)
  const [next, other] = client.read()
  assert.deepEqual([next.outcome, other.outcome], ['O1', 'O2'])
  assert.deepEqual([next.work, next.progress, next.attempt, next.held], ['progress', 'checkpoint-1', 'A', true])
  assert.deepEqual(next.notice, first.notice)
  assert.deepEqual(other.notice, first.notice)
  rejectWrongRecipient(next.notice)
  assert.equal(client.offer(next.notice).receipt, 'unknown')
  const proof = { operation: 'reconcile', observations: [{ key, kind: 'delivered', atMs: stoppedAt + 1 }] }
  assert.equal(client.offer(next.notice, proof).receipt, 'delivered')

  const branch = { ...checkpoint, revision: 'r3', report: { ...checkpoint.report, revision: 'r3', branch: 'feature' } }
  store('ticket', branch)
  assert.equal(client.read()[0].work, 'branch')
  const pull = { id: '7', head: 'h1', base: 'main', state: 'checks', contribution: 'c' }
  const linked = { ...branch, revision: 'r4', report: { ...branch.report, revision: 'r4' },
    publishedHead: 'h1', evidence: { ...branch.evidence, prs: [pull] } }
  store('ticket', linked)
  const [kept] = client.read()
  assert.deepEqual([kept.work, kept.progress, kept.branch, kept.pulls[0].id, kept.paused], ['pull', 'checkpoint-1', 'feature', '7', true])
  assert.deepEqual(kept.notice, first.notice)
  store('ticket', { ...linked, revision: 'r5' })
  assert.equal(client.read()[0].reason, 'stale')
  assert.equal(client.offer(first.notice), 'locked')
  store('ticket', { ...linked, revision: 'r6', report: { ...linked.report, revision: 'r6' },
    evidence: { ...linked.evidence, steps: [] } })
  const [held] = client.read()
  assert.deepEqual([held.status, held.reason, held.work, held.held], ['unresolved', 'coverage', 'pull', true])
  reads.length = 0
  assert.equal(client.offer(first.notice), 'locked')
  assert.deepEqual(reads, ['ticket'])
  store('ticket', { ...linked, revision: 'r7', report: { ...linked.report, revision: 'r7' } })
  client.access = false
  reads.length = 0
  assert.deepEqual(client.read(), [])
  assert.equal(client.offer(first.notice), 'locked')
  assert.deepEqual(reads, [])
  client.access = true
  client.notify = false
  assert.equal('notice' in client.read()[0], false)
  assert.equal(client.offer(first.notice, proof), 'locked')
  assert.deepEqual(reads, ['ticket', 'ticket'])
  client.notify = true
  assert.equal(client.offer({ ...first.notice, destination: 'D2' }), 'locked')
  assert.equal(client.offer({ ...first.notice, recipient: 'other' }), 'locked')
  const changes = [{ account: 'other' }, { channel: 'other' }, { session: 'other' },
    { targetAttempt: 'new' }, { route: 'other' }, { recipient: 'other' }]
  for (const change of changes) {
    client.route = { ...direction, ...change }
    assert.equal(client.read()[0].work, 'pull')
    reads.length = 0
    assert.equal(client.offer(first.notice), 'locked')
    assert.deepEqual(reads, ['ticket', audience.destination])
  }
  client.route = direction
  assert.equal(client.offer(first.notice).receipt, 'delivered')
  client.close()

  client = login(connect(), 'second-via-inbox', stoppedAt + 3, reads)
  assert.equal(client.read()[0].work, 'pull')
  for (const change of changes) {
    client.route = { ...direction, ...change }
    reads.length = 0
    assert.equal(client.read().length, 0)
    assert.equal(client.offer(first.notice, proof), 'locked')
    assert.deepEqual(reads, [])
  }
  client.route = direction
  assert.equal(client.read()[0].work, 'pull')
  client.nowMs = expiry
  reads.length = 0
  assert.deepEqual(client.read(), [])
  assert.equal(client.offer(first.notice, proof), 'locked')
  assert.deepEqual(reads, [])
  client.close()
  client = login(connect(), 'unrelated', stoppedAt + 3, reads)
  assert.deepEqual(client.read(), [])
  assert.equal(client.offer(first.notice), 'locked')
  assert.deepEqual(reads, [])
  assert.deepEqual(queued(), [{ action: 'queue', request: key }])
})
