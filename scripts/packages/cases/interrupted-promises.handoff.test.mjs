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

// Only the ticket facts, grants, clock and endpoint are simulated. SQLite retains the issue and issuance across logins.
function login(file, actor, nowMs) {
  const db = new DatabaseSync(file)
  const load = key => {
    const row = db.prepare('SELECT value FROM records WHERE key=?').get(key)
    return row && deserialize(row.value)
  }
  const store = (key, value) => db.prepare('INSERT OR REPLACE INTO records VALUES (?,?)').run(key, serialize(value))
  const session = { read, offer, close: () => db.close(), access: true, route: direction, notify: true,
    queued: () => db.prepare('SELECT value FROM queue').all().map(row => deserialize(row.value)) }
  function read() {
    if (!session.access) return []
    const record = load('ticket')
    return record.promises.flatMap(({ scope, ref, generation, outcome, version, workKey, attempt }) => {
      const request = { scope, ref, generation, outcome, version, workKey, attempt, actor }
      const grant = { ...request, ...audience, revision: record.revision, expiresAtMs: expiry, notify: session.notify }
      const result = recoverPromise(request, { ...record, atMs: nowMs }, grant)
      return result.status === 'withheld' ? [] : [{ outcome, ...result }]
    })
  }
  function offer(notice, { lost = false, operation = 'dispatch', observations = [] } = {}) {
    const origin = { ...load(audience.destination), messageId: notice.messageId }
    return deliver({ ...origin, settingsRevision: 1, operation }, {
      transact(key, request, decide) {
        db.exec('BEGIN IMMEDIATE')
        const prior = load(key)
        const allowed = read().some(row => isDeepStrictEqual(row.notice, notice)) &&
          isDeepStrictEqual({ ...session.route, messageId: notice.messageId }, request)
        const step = decide({
          lookup: prior ? 'existing' : 'first', saved: prior, origin, current: allowed ? origin : null,
          nowMs, readByMs: stoppedAt + 15,
          readUntilMs: allowed ? expiry : undefined, sendUntilMs: allowed ? expiry : undefined,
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
  const db = new DatabaseSync(file)
  let client
  t.after(() => {
    client?.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec('CREATE TABLE records(key TEXT PRIMARY KEY, value BLOB); CREATE TABLE queue(value BLOB)')
  const store = (key, value) => db.prepare('INSERT OR REPLACE INTO records VALUES (?,?)').run(key, serialize(value))
  store('ticket', saved)
  store(audience.destination, direction)
  client = login(file, 'first', stoppedAt)
  const [first] = client.read()
  assert.deepEqual([first.status, first.work, first.paused, first.phase], ['interrupted', 'queued', true, 'in_progress'])
  assert.deepEqual(client.queued(), [])
  client.route = { ...direction, route: 'other' }
  assert.equal(client.offer(first.notice), 'locked')
  assert.deepEqual(client.queued(), [])
  client.route = direction
  assert.equal(client.offer(first.notice, { lost: true }), 'unavailable')
  const key = { ...direction, messageId: first.notice.messageId }
  assert.deepEqual(client.queued(), [{ action: 'queue', request: key }])
  client.close()

  // A checkpoint has since been found. The tracker and prior attempt still belong to the same ticket.
  const checkpoint = { ...saved, revision: 'r2', report: { ...saved.report, revision: 'r2', progress: 'checkpoint-1' } }
  store('ticket', checkpoint)
  client = login(file, 'second', stoppedAt + 2)
  const [next, other] = client.read()
  assert.deepEqual([next.outcome, other.outcome], ['O1', 'O2'])
  assert.deepEqual([next.work, next.progress, next.attempt, next.held], ['progress', 'checkpoint-1', 'A', true])
  assert.deepEqual(next.notice, first.notice)
  assert.deepEqual(other.notice, first.notice)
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
  store('ticket', { ...linked, revision: 'r6', report: { ...linked.report, revision: 'r6' } })
  client.access = false
  assert.deepEqual(client.read(), [])
  assert.equal(client.offer(first.notice), 'locked')
  client.access = true
  client.notify = false
  assert.equal('notice' in client.read()[0], false)
  assert.equal(client.offer(first.notice, proof), 'locked')
  client.notify = true
  assert.equal(client.offer({ ...first.notice, destination: 'D2' }), 'locked')
  assert.equal(client.offer({ ...first.notice, recipient: 'other' }), 'locked')
  for (const change of [{ account: 'other' }, { session: 'other' }, { targetAttempt: 'new' }, { route: 'other' }]) {
    client.route = { ...direction, ...change }
    assert.equal(client.offer(first.notice), 'locked')
  }
  client.route = direction
  assert.equal(client.offer(first.notice).receipt, 'delivered')
  assert.deepEqual(client.queued(), [{ action: 'queue', request: key }])
})
