import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { commitQueue } from '@aiur/group-queue/commit'
import { deliver } from '@aiur/message-delivery/receipts'

const ranks = { A: { generation: 'a1', decision: 'pA' }, B: { generation: 'b1', decision: 'pB' } }
const urgent = {
  queue: 'main', expected: 'r4', actor: 'maintainer', key: 'urgent', preview: false, change: 'order',
  order: [...'XBYA'], holds: [], weights: { P: 2, Q: 1 }, weeklyBps: {},
  priority: { project: 'P', reason: 'Urgent release repair', prior: ranks },
}
const later = {
  ...urgent, expected: 'r5', actor: 'editor', key: 'later', order: [...'XAYB'],
  priority: { project: 'P', reason: 'Repair completed', prior: {
    A: { generation: 'a1', decision: 'r5' }, B: { generation: 'b1', decision: 'r5' },
  } },
}
const digest = text => createHash('sha256').update(text).digest('hex')

const audience = {
  project: 'P', work: 'A', generation: 'a1', actor: 'maintainer', recipient: 'creator-A',
  source: 'queue/main', channel: 'private-A', account: 'one', session: 'original', targetAttempt: 'first', route: 'inbox',
}
function render(n) {
  return JSON.stringify({ project: n.project, work: n.work, generation: n.generation, from: n.from, to: n.to,
    actor: n.actor, reason: n.reason })
}

function address(notice, grant) {
  const { source, channel, recipient, account, session, targetAttempt, route } = grant
  return { source, channel, recipient, account, session, targetAttempt, route, addressed: true, fromAgent: false,
    messageId: notice.messageId, digest: digest(render(notice)) }
}

// One serialized host. SQLite keeps each owner's records through a close and reopen.
function disk(t) {
  const root = mkdtempSync(join(tmpdir(), 'notices-')), path = join(root, 'records.db')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE records (id TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const get = key => {
    const row = db.prepare('SELECT value FROM records WHERE id = ?').get(key)
    if (row) return JSON.parse(row.value)
  }
  const put = (key, value) => db.prepare('INSERT OR REPLACE INTO records VALUES (?, ?)').run(key, JSON.stringify(value))
  function lock(apply) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = apply()
      db.exec('COMMIT')
      return result
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  const attempts = () => db.prepare("SELECT * FROM records WHERE id LIKE 'delivery-%' ORDER BY id").all()
  return { get, put, lock, attempts, restart() { db.close(); db = new DatabaseSync(path) } }
}

function queue({ get, put, lock }) {
  put('head', { queue: 'main', order: [...'XAYB'], revision: 'r4', projects: { X: 'Q', Y: 'Q', A: 'P', B: 'P' },
    holds: [], weights: { P: 2, Q: 1 }, accounts: [], weeklyBps: {} })
  put('owners', Object.entries(ranks).map(([work, prior]) => ({ work, project: 'P', ...prior, setter: 'creator-' + work })))
  const auth = { actor: 'maintainer', allowed: true }
  function transact(name, decide, replay = false) {
    return decide({
      actor: auth.actor, allowed: key => auth.allowed && key === name && name === 'main',
      nextRevision: get('head').revision === 'r4' ? 'r5' : 'r6',
      read: () => replay ? undefined : get('head'),
      receipt: key => get('receipt-' + key),
      priorities: (project, keys) => get('owners').filter(o => o.project === project && keys.includes(o.work)),
      save(key, next, receipt) {
        assert.equal(replay, false)
        const owners = get('owners')
        for (const change of receipt.priority.changes) {
          const row = owners.find(o => o.work === change.work)
          row.setter = receipt.actor
          row.decision = receipt.revision
        }
        put('owners', owners)
        put('head', { ...get('head'), ...next })
        // Only A has an authorized route in this fixture. Preserve it with the reviewed edit.
        for (const n of receipt.priority.demotions) {
          if (n.work === audience.work && n.project === audience.project && n.generation === audience.generation &&
              n.recipient === audience.recipient && n.actor === audience.actor) {
            put('origin-' + n.messageId, address(n, audience))
          }
        }
        put('receipt-' + key, receipt)
      },
    })
  }
  const write = edit => lock(() => commitQueue(edit, { transact }))
  const replay = () => commitQueue(urgent, { transact: (name, decide) => transact(name, decide, true) })
  return { auth, write, replay }
}

function currentTicket(db, notice) {
  const { work, project, generation } = notice
  const head = db.get('head')
  const matches = db.get('owners').filter(row => row.work === work)
  return head.projects[work] === project && head.order.filter(id => id === work).length === 1 &&
    matches.length === 1 && matches[0].project === project && matches[0].generation === generation
}

// Only this synchronous host can change the grant, the ticket or the endpoint. No other writer between commit and submit.
function courier(db, q, notice, endpoint) {
  const state = { grant: audience, read: true, send: true, complete: true, fault: '', observations: [], now: 10, readUntilMs: 100, sendUntilMs: 80 }
  const key = 'origin-' + notice.messageId
  const record = id => db.get('delivery-' + id)
  function run(operation, request = db.get(key), body = render(notice)) {
    return deliver({ ...request, operation, settingsRevision: 2 }, { transact(id, intent, decide) {
      const step = db.lock(() => {
        const { now, readUntilMs, sendUntilMs } = state
        if (!state.read || !state.send || !state.complete || ![now, readUntilMs, sendUntilMs].every(Number.isSafeInteger) ||
            now < 0 || now >= readUntilMs || now >= sendUntilMs) throw Error('authority unavailable')
        const original = q.replay().priority?.demotions.find(n => n.messageId === intent.messageId)
        const origin = db.get(key), grant = state.grant
        if (!original || !isDeepStrictEqual(original, notice) || !origin || !isDeepStrictEqual(origin, intent) ||
            !grant || grant.generation !== original.generation || grant.work !== original.work ||
            grant.project !== original.project || grant.actor !== original.actor || grant.recipient !== original.recipient ||
            !isDeepStrictEqual(address(original, grant), origin) || digest(body) !== origin.digest ||
            !currentTicket(db, original)) throw Error('authority unavailable')
        const saved = record(id)
        const decision = decide({
          lookup: saved ? 'existing' : 'first', saved, origin, current: intent, nowMs: now,
          readByMs: 90, readUntilMs, sendUntilMs, hold: false, target: 'active',
          event: { attention: 'queued', revision: 2 }, observations: state.observations,
          settings: { channel: grant.channel, listener: grant.recipient, revision: 1, mode: 'async', locked: true },
          adapter: { verified: true, ping: false, queue: true, wake: false, steer: false },
        })
        if (decision.save) db.put('delivery-' + id, decision.save)
        return decision
      })
      if (step.dispatch) {
        if (state.fault === 'after reservation') throw Error('host interrupted')
        endpoint.push({ body, intent, action: step.dispatch, reserved: record(id)?.issued })
        if (state.fault === 'after send') throw Error('reply lost')
      }
      return step.result
    } })
  }
  return { state, run }
}

function change(t, postpone = false) {
  const db = disk(t), q = queue(db)
  const saved = q.write(urgent)
  assert.equal(saved.revision, 'r5')
  assert.deepEqual(saved.priority.demotions.map(n => n.work), ['A'])
  function reorder() {
    q.auth.actor = 'editor'
    const next = q.write(later)
    assert.equal(next.revision, 'r6')
    assert.deepEqual(next.priority.demotions.map(n => n.work), ['B'])
    q.auth.actor = 'maintainer'
  }
  if (!postpone) reorder()
  db.restart()
  const [notice] = db.lock(q.replay).priority.demotions
  assert.deepEqual(notice, saved.priority.demotions[0])
  const weaker = db.get('owners').find(row => row.work === notice.work).setter
  assert.equal(weaker, postpone ? 'maintainer' : 'editor')
  assert.equal(notice.recipient, 'creator-A')
  const endpoint = []
  return { db, q, notice, endpoint, reorder, origin: db.get('origin-' + notice.messageId),
    client: () => courier(db, q, notice, endpoint) }
}

function refuseDrift(t) {
  const { db, q, client, endpoint, origin, notice } = change(t)
  const { state, run } = client()
  for (const operation of ['dispatch', 'reconcile']) {
    for (const field of Object.keys(audience)) {
      state.grant = { ...audience, [field]: 'other' }
      assert.equal(run(operation), 'unavailable', field)
      state.grant = audience
    }
    for (const field of ['complete', 'read', 'send']) {
      state[field] = false
      assert.equal(run(operation), 'unavailable', field)
      state[field] = true
    }
    q.auth.allowed = false
    assert.equal(run(operation), 'unavailable')
    q.auth.allowed = true
    assert.equal(run(operation, origin, 'different text'), 'unavailable')
    assert.equal(run(operation, { ...origin, recipient: 'editor' }), 'unavailable')
    assert.equal(run(operation, { ...origin, channel: 'private-B' }), 'unavailable')
    assert.equal(courier(db, q, { ...notice, reason: 'another reason' }, endpoint).run(operation), 'unavailable')
  }
  assert.deepEqual(db.attempts(), [])
  assert.equal(endpoint.length, 0)
  assert.equal(run('reconcile'), 'unavailable')
  assert.equal(run('dispatch').receipt, 'unknown')
  assert.equal(endpoint.length, 1)
}

function refuseStaleNotice(t) {
  for (const issued of [false, true]) {
    const { db, client, endpoint, origin } = change(t)
    const { state, run } = client()
    if (issued) {
      assert.equal(run('dispatch').receipt, 'unknown')
      state.observations = [{ kind: 'delivered', atMs: 12, key: origin }]
    }
    const before = db.attempts()
    function withheld() {
      for (const operation of ['reconcile', 'dispatch']) {
        assert.equal(run(operation), 'unavailable')
        assert.deepEqual(db.attempts(), before)
        assert.equal(endpoint.length, Number(issued))
      }
    }
    const owners = db.get('owners'), a = owners.find(o => o.work === 'A'), rest = owners.filter(o => o.work !== 'A')
    state.now = 20
    for (const rows of [rest, [...rest, { ...a, generation: 'a2' }], [...rest, { ...a, project: 'Q' }], [...owners, a]]) {
      db.put('owners', rows)
      withheld()
    }
    db.put('owners', owners)
    const head = db.get('head')
    db.put('head', { ...head, order: head.order.filter(id => id !== 'A') })
    withheld()
    db.put('head', head)
    for (const field of ['readUntilMs', 'sendUntilMs']) {
      const expires = state[field]
      state[field] = state.now
      withheld()
      delete state[field]
      withheld()
      state[field] = expires
    }
  }
}

test('preserve the reviewed recipient, body and issued attempt through a reorder and a lost reply', t => {
  refuseDrift(t)
  refuseStaleNotice(t)
  for (const fault of ['after reservation', 'after send']) {
    const { db, client, endpoint, origin, reorder } = change(t, true)
    const first = client()
    first.state.fault = fault
    assert.equal(first.run('dispatch'), 'unavailable')
    const attempt = db.attempts()
    assert.equal(attempt.length, 1)
    reorder()
    db.restart()
    const { run, state } = client()
    state.now = 20
    state.grant = { ...audience, targetAttempt: 'replacement' }
    assert.equal(run('dispatch'), 'unavailable')
    assert.equal(run('reconcile'), 'unavailable')
    state.grant = audience
    state.read = false
    assert.equal(run('reconcile'), 'unavailable')
    state.read = true
    assert.deepEqual(db.attempts(), attempt)
    assert.equal(run('reconcile').receipt, 'unknown')
    assert.equal(run('dispatch').receipt, 'unknown')
    if (fault === 'after reservation') {
      assert.deepEqual(endpoint, [])
      continue
    }
    assert.equal(endpoint.length, 1)
    const [{ body, intent, action, reserved }] = endpoint
    assert.equal(action, 'queue')
    assert.deepEqual(reserved, { action: 'queue', atMs: 10 })
    assert.deepEqual(intent, origin)
    assert.deepEqual(JSON.parse(body), { project: 'P', work: 'A', generation: 'a1', from: 0, to: 1,
      actor: 'maintainer', reason: 'Urgent release repair' })
    const read = { kind: 'consumed', atMs: 16, turn: 't1', key: intent }
    state.observations = [{ kind: 'delivered', key: intent, atMs: 12 }, { ...read, key: { ...intent, session: 'other' } }]
    const accepted = run('reconcile')
    assert.equal(accepted.receipt, 'delivered')
    assert.equal(accepted.turn, undefined)
    state.observations = [read]
    assert.equal(run('reconcile').receipt, 'consumed')
    assert.equal(run('dispatch').turn, 't1')
    assert.equal(db.attempts().length, 1)
    assert.equal(endpoint.length, 1)
  }
})
