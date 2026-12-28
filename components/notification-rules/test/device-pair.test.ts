// The project, device approvals, relay admissions and agent adapter are local fixtures.
// Each sender invocation starts with fresh connections and no in-memory send history.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { previewUnread } from '../../attention-inbox/src/preview.ts'
import { enroll } from '../../device-pairing/src/enroll.ts'
import { revokeBinding, withDependents, type DeviceBinding } from '../../device-pairing/src/revoke.ts'
import { enrollmentStore } from '../../device-pairing/src/store.ts'
import { read } from '../../event-journal/cursor.ts'
import { appendFact } from '../../event-journal/retained.ts'
import { deliver, type DeliveryState, type DeliveryStore } from '../../message-delivery/receipts.ts'
import { inspectPush } from '../../push-relay/src/receipt.ts'
import { retainedReceipts } from '../../push-relay/src/retained.ts'
import { request, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { previewNotice, type Notice, type NoticeFacts } from '../src/preview.ts'
import { reconcileNotice, type NoticeDecision, type NoticeHistory } from '../src/reconcile.ts'

const stream = { project: 'game', origin: 'requests', topic: 'design' }
const recipient = 'operator'
const skip = (reason: string) => ({ effect: 'skip', reason })
type Send = Extract<NoticeDecision, { key: string }>

function watchBuild() {
  const origin = {
    source: 'game', channel: 'issue-7', messageId: 'pr-8-comment', digest: 'v1', recipient: 'worker',
    account: 'local', session: 'session', targetAttempt: 'issue-7-run', route: 'local', addressed: true, fromAgent: false,
  }
  const listener: DeliveryState = {
    origin, current: origin, lookup: 'first', observations: [], target: 'idle', hold: false,
    settings: { channel: origin.channel, listener: origin.recipient, revision: 1, mode: 'sync', locked: true },
    event: { attention: 'immediate', revision: 1 }, adapter: { verified: true, wake: true, queue: true, ping: false, steer: false },
    nowMs: 9, readByMs: 10, readUntilMs: 20, sendUntilMs: 15,
  }
  const attempts: string[] = []
  const journal = new Map<string, DeliveryState['saved']>()
  const store: DeliveryStore = { transact(key, message, decide) {
    const saved = journal.get(key)
    const step = decide({ ...listener, origin: message, current: message, saved, lookup: saved ? 'existing' : 'first' })
    if (step.save) journal.set(key, step.save)
    if (step.dispatch) {
      attempts.push(step.dispatch)
      if (step.dispatch === 'wake') throw Error('wake reply lost')
    }
    return step.result
  } }
  listener.target = 'active'
  for (const messageId of ['issue-7-assigned', 'pr-8-opened']) {
    const reply = deliver({ ...origin, messageId, settingsRevision: 1, operation: 'dispatch' }, store)
    assert.ok(typeof reply === 'object' && !reply.wake)
  }
  listener.target = 'idle'
  const comment = { ...origin, settingsRevision: 1 }
  assert.equal(deliver({ ...comment, operation: 'dispatch' }, store), 'unavailable')
  listener.nowMs = 11
  listener.settings = { ...listener.settings, mode: 'mute', revision: 2 }
  listener.event = { attention: 'off', revision: 2 }

  const wakes = (project: string) => Array.from({ length: project === 'game' ? 1388 : 1 },
    () => ({ source: 'events', project, object: origin.messageId, revision: 1 }))
  const unread = new Map([['game', wakes('game')], ['other', wakes('other')]])
  return function snapshot() {
    const status = deliver({ ...comment, operation: 'reconcile' }, store)
    assert.ok(typeof status === 'object' && status.missed && status.receipt === 'unknown')
    const inbox = previewUnread({ projects: [...unread.keys()], sources: { events: {
      requiresAck: false, allowed: () => true,
      preview: project => ({ complete: true, items: unread.get(project)! }),
    } } })
    assert.deepEqual(attempts, ['nextTurn', 'nextTurn', 'wake'])
    assert.equal(inbox.count, 2)
    assert.deepEqual(inbox.gaps, [])
    return structuredClone({ settings: listener.settings, watch: listener.event, attempts, inbox })
  }
}

function requestHost() {
  const data: Project = { history: new Map(), notifications: new Map(), receipts: new Map(), gaps: [] }
  const authority: Authority = { transact: (_, decide) => decide(data, recipient, 100) }
  const request_id = 'design'
  function open(revision: number) {
    const receipt = request.open(authority, {
      request_id, revision, key: 'open-' + revision, question: 'Ship this revision?', options: ['yes', 'no'],
      evidenceHash: 'draft-' + revision, responder: { user: recipient }, blocking: true,
      requiredEffect: { step: 'release', reason: 'needs approval' },
    })
    assert.ok(typeof receipt === 'object')
    return receipt.receipt
  }
  function close() {
    const answer = answers.respond({ transact: (_, decide) => decide(data, { kind: 'user', id: recipient }) },
      { request_id, revision: 4, choice: 'yes', key: 'approve' })
    assert.ok(typeof answer === 'object')
    return answer.receipt
  }
  for (const rev of [1, 2, 3]) open(rev)
  return { data, open, close, latest: () => request.read(authority, request_id) }
}

function readHistory(db: DatabaseSync, receipts: DatabaseSync, notice: Notice, handle: string, now: number): NoticeHistory {
  const source = retainedReceipts(receipts, (caller, h) => caller === 'sender' && h === handle, () => now)
  const saved = db.prepare('SELECT key FROM attempts WHERE notice=?').all(JSON.stringify(notice))
  const keys = saved.map(row => String(row.key))
  for (const key of keys) {
    const receipt = inspectPush({ handle, key }, 'sender', source)
    if (typeof receipt === 'string' || receipt.admission !== 'accepted') return 'incomplete'
  }
  return keys
}

function previewAcrossRestart(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'notice-'))
  const host = join(root, 'sender.sqlite'), relay = join(root, 'relay.sqlite')
  const journal = new DatabaseSync(host), sink = new DatabaseSync(relay)
  t.after(() => { sink.close(); journal.close(); rmSync(root, { recursive: true }) })
  journal.exec('CREATE TABLE attempts(notice TEXT, key TEXT PRIMARY KEY)')
  sink.exec(`CREATE TABLE handles(handle TEXT PRIMARY KEY);
    CREATE TABLE sends(handle TEXT, idempotency_key TEXT, status INTEGER, created_at INTEGER, delivery TEXT,
      PRIMARY KEY(handle, idempotency_key))`)
  const store = withDependents(enrollmentStore(journal, () => 100))
  function pair(device: string) {
    const peer = { gateway: 'local', device }, approvalRef = randomUUID()
    store.transact(peer.gateway, state => {
      state.approvals.set(approvalRef, { ...peer, issuedAt: 50, expiresAt: 200, status: 'approved' })
    })
    const paired = enroll({ ...peer, approvalRef, operationId: randomUUID() }, peer, store)
    assert.ok(typeof paired === 'object')
    sink.prepare('INSERT INTO handles VALUES (?)').run(paired.binding)
    return { ...peer, ...paired }
  }
  const phone = pair('phone'), desktop = pair('desktop')
  const current = { allowed: true, subscribed: new Set([phone.binding]), now: 100 }
  const requests = requestHost()
  const targets = new Map<number, DeviceBinding[]>()
  function record(eventId: string, ref: 'needed' | 'closed', devices?: DeviceBinding[]) {
    const intent = requests.data.notifications.get(eventId)
    assert.ok(intent)
    if (devices) targets.set(intent.revision, devices)
    const position = appendFact({ ...stream, eventId, ref, digest: eventId }, journal, 20)
    assert.ok(typeof position === 'object' && !position.duplicate)
    return eventId
  }
  const opening = record(requests.open(4), 'needed', [phone, desktop])
  const close = () => record(requests.close(), 'closed')
  const calls: { handle: string, effect: Send }[] = []
  function admissions() {
    return sink.prepare('SELECT handle, idempotency_key AS key FROM sends ORDER BY rowid').all()
      .map(({ handle, key }) => ({ handle, key }))
  }

  function replay(id: string, mode: 'preview' | 'send' = 'send') {
    using db = new DatabaseSync(host)
    using receipts = new DatabaseSync(relay, { readOnly: true })
    const page = read({ ...stream, after: null, limit: 20 }, db, () => true)
    assert.ok(typeof page === 'object' && 'events' in page)
    const event = page.events.find(row => row.eventId === id)
    assert.ok(event && (event.ref === 'needed' || event.ref === 'closed'))
    const kind = event.ref
    const intent = requests.data.notifications.get(event.eventId)!
    const bindings = withDependents(enrollmentStore(db, () => current.now))
    return targets.get(intent.revision)!.map(target => {
      const { device, generation, binding: handle } = target
      const notice: Notice = { project: stream.project, recipient, request: intent.request_id,
        device, bindingGeneration: generation, rev: intent.revision }
      const latest = requests.latest()
      const binding = bindings.transact(target.gateway, state => state.bindings.get(device))
      const facts: NoticeFacts = {
        allowed: current.allowed, subscribed: current.subscribed.has(handle),
        bindingGeneration: binding?.active ? binding.generation : null,
        status: typeof latest === 'string' ? 'unknown' : latest.command ? 'closed' : 'open',
        rev: typeof latest === 'string' ? null : latest.revision,
      }
      if (mode === 'preview') return previewNotice(notice, facts)

      const history = readHistory(db, receipts, notice, handle, current.now)
      const effect = reconcileNotice(kind, notice, facts, history)
      if (typeof effect === 'object' && effect.effect !== 'skip') {
        db.prepare('INSERT INTO attempts VALUES (?, ?)').run(JSON.stringify(notice), effect.key)
        calls.push({ handle, effect })
        sink.prepare("INSERT INTO sends VALUES (?, ?, 202, ?, 'queued')").run(handle, effect.key, current.now)
      }
      return effect
    })
  }

  return { opening, close, replay, calls, admissions, current, phone, desktop, requests,
    revoke: () => assert.equal(revokeBinding(phone, phone, store), 'revoked'),
    replace: () => pair(phone.device),
    next: (replacement: DeviceBinding) => record(requests.open(5), 'needed', [replacement, desktop]),
  }
}

test('R4 survives a lost wake and sender restarts with one alert, its withdrawal and no inbox changes', t => {
  const { opening, close, replay, current, phone, desktop, calls, admissions } = previewAcrossRestart(t)
  const snapshot = watchBuild(), before = snapshot()
  const [alert, excluded] = replay(opening, 'preview')
  assert.ok(typeof alert === 'object' && alert.effect === 'alert')
  assert.deepEqual(excluded, skip('not-subscribed'))
  assert.deepEqual([calls, admissions()], [[], []])
  assert.deepEqual(replay(opening), [alert, excluded])
  assert.deepEqual(replay(opening), [skip('already-alerted'), excluded])
  const closing = close()
  current.subscribed.clear()
  const [withdrawal, none] = replay(closing)
  assert.ok(typeof withdrawal === 'object' && withdrawal.effect === 'retract')
  assert.equal(withdrawal.originalKey, alert.key)
  assert.notEqual(withdrawal.key, alert.key)
  assert.deepEqual(none, skip('never-alerted'))
  current.subscribed.add(desktop.binding)
  assert.deepEqual(replay(opening), [excluded, skip('closed')])
  assert.deepEqual(replay(closing), [skip('already-withdrawn'), none])
  const handle = phone.binding
  assert.deepEqual(calls, [{ handle, effect: alert }, { handle, effect: withdrawal }])
  assert.deepEqual(admissions(), [{ handle, key: alert.key }, { handle, key: withdrawal.key }])
  assert.deepEqual(snapshot(), before)
})

test('an answer, lost access, missing status or a revoked target between preview and send cancels the handoff', t => {
  for (const change of ['answer', 'access', 'status', 'pairing', 'superseded'] as const) {
    const f = previewAcrossRestart(t)
    const [alert] = f.replay(f.opening, 'preview')
    assert.ok(typeof alert === 'object' && alert.effect === 'alert')
    if (change === 'answer') f.close()
    if (change === 'access') f.current.allowed = false
    if (change === 'status') f.requests.data.gaps.push('missing')
    if (change === 'pairing') f.revoke()
    if (change === 'superseded') f.next(f.phone)
    const expected = {
      answer: skip('closed'), access: skip('no-access'), status: 'refresh_required',
      pairing: skip('not-paired'), superseded: skip('superseded'),
    }
    assert.deepEqual(f.replay(f.opening)[0], expected[change])
    assert.deepEqual([f.calls, f.admissions()], [[], []])
  }
})

test('a closure waits for project access even when this phone received the alert', t => {
  const f = previewAcrossRestart(t)
  const [alert] = f.replay(f.opening)
  assert.ok(typeof alert === 'object' && alert.effect === 'alert')
  const closed = f.close()
  f.current.allowed = false
  assert.deepEqual(f.replay(closed), [skip('no-access'), skip('no-access')])
  assert.equal(f.calls.length, 1)
  f.current.allowed = true
  const [withdrawal] = f.replay(closed)
  assert.ok(typeof withdrawal === 'object' && withdrawal.effect === 'retract')
  assert.equal(withdrawal.originalKey, alert.key)
  assert.deepEqual(f.admissions().map(row => row.key), [alert.key, withdrawal.key])
})

test('a replacement phone receives only a fresh, explicitly subscribed alert', t => {
  const f = previewAcrossRestart(t)
  const [first] = f.replay(f.opening)
  assert.ok(typeof first === 'object' && first.effect === 'alert')
  f.revoke()
  const second = f.replace()
  assert.equal(f.phone.generation, 1)
  assert.equal(second.generation, 2)
  const closing = f.close()
  assert.deepEqual(f.replay(closing)[0], skip('other-pairing'))
  assert.deepEqual(f.replay(f.opening)[0], skip('other-pairing'))
  const next = f.next(second)
  assert.deepEqual(f.replay(next)[0], skip('not-subscribed'))
  assert.equal(f.calls.length, 1)
  f.current.subscribed.add(second.binding)
  const [fresh] = f.replay(next)
  assert.ok(typeof fresh === 'object' && fresh.effect === 'alert')
  assert.notEqual(fresh.key, first.key)
  assert.deepEqual(f.calls, [{ handle: f.phone.binding, effect: first }, { handle: second.binding, effect: fresh }])
  assert.deepEqual(f.admissions(), [{ handle: f.phone.binding, key: first.key }, { handle: second.binding, key: fresh.key }])
})

test('an expired relay receipt holds both replays while another revision can still alert', t => {
  const f = previewAcrossRestart(t)
  f.replay(f.opening)
  f.current.now += 86_400
  assert.equal(f.replay(f.opening)[0], 'refresh_required')
  assert.equal(f.replay(f.close())[0], 'refresh_required')
  assert.equal(f.calls.length, 1)
  const [fresh] = f.replay(f.next(f.phone))
  assert.ok(typeof fresh === 'object' && fresh.effect === 'alert')
  assert.deepEqual(f.calls.map(call => call.effect.effect), ['alert', 'alert'])
  assert.equal(f.admissions().length, 2)
})
