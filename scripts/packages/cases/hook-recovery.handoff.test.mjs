import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { read } from '@aiur/event-journal/cursor'
import { appendFact } from '@aiur/event-journal/retained'
import { publish, subscribe } from '@aiur/event-journal/topics'
import { admitCall, settleCall } from '@aiur/github-access/admission'
import { receiveComment } from '@aiur/repository-mirror/comment'
import { assessHook, sharedSweep } from '@aiur/repository-mirror/recovery'

const watch = { repoId: '17', scope: 'demo', visibility: 'private', kind: 'comment' }
const channel = { project: 'demo', origin: 'github', topic: 'repo.17.ticket.42.comments' }
const signer = Buffer.from('synthetic fixture only')

function fixture(n, body) {
  const version = '2026-06-24T12:0' + n + ':00Z'
  const bytes = Buffer.from(JSON.stringify({ action: n ? 'edited' : 'created', repository: { id: 17 },
    issue: { id: 42 }, comment: { id: 31, body, updated_at: version } }))
  const signature = 'sha256=' + createHmac('sha256', signer).update(bytes).digest('hex')
  const packet = { event: 'issue_comment', delivery: '086f4c5a-9a32-471b-815b-dd4213e10fe' + n, bytes, signature }
  const item = { ...watch, objectId: '31', version, normalizedHash: createHash('sha256').update(body).digest('hex') }
  return { packet, edit: { ...item, source: 'sweep' }, hook: { ...item, source: 'hook' } }
}

test('two workers repair one missed edit and a disconnected peer resumes behind the live reader', async () => {
  using mirror = new DatabaseSync(':memory:')
  using journal = new DatabaseSync(':memory:')
  const original = fixture(0, 'original'), missed = fixture(1, 'edit'), newer = fixture(2, 'next')
  const receive = change => receiveComment(mirror, watch, signer, change.packet)
  assert.equal(receive(original), 'emit')
  const timing = { nowMs: 35, maxAgeMs: 10, graceMs: 20 }
  const check = { ...watch, checkedAtMs: 35, subscription: 'missing',
    activity: { firstSeenMs: 10, edit: missed.edit, hook: null } }
  const quiet = { ...watch, repoId: '18' }
  assert.equal(assessHook(quiet, { ...quiet, checkedAtMs: 35, subscription: 'matched', activity: 'quiet' }, timing).delivery,
    'quiet')
  const unrelated = { ...check, activity: { ...check.activity, hook: original.hook } }
  assert.equal(assessHook(watch, unrelated, timing).delivery, 'unknown')
  const report = assessHook(watch, check, timing)
  assert.deepEqual([report.repoId, report.subscription, report.delivery], ['17', 'missing', 'stale'])

  const state = { cooldownUntilMs: 0, windows: {}, debits: [] }
  const quota = { transact: (_, decide) => decide(state, 35) }
  const limits = { actorPerHour: 10, idlePerHour: 1, keepForForeground: 0 }
  const started = Promise.withResolvers(), reply = Promise.withResolvers()
  const stream = { bindings: new Set(), append: fact => appendFact(fact, journal, 5) }
  const online = [], grants = []
  subscribe(stream, channel, fact => { online.push(fact.digest) })
  let requests = 0
  const recover = sharedSweep(watch, mirror, {
    async read() {
      const id = { quotaRef: 'shared', op: 'page-' + grants.length }
      const grant = admitCall({ ...id, actor: 'mirror', pool: 'core', units: 1, background: true, limits }, quota)
      grants.push(grant.kind)
      if (grant.kind === 'deferred') return 'deferred'
      assert.equal(grant.kind, 'admitted')
      requests++
      started.resolve()
      const page = await reply.promise
      assert.equal(settleCall({ ...id, hints: { limited: false, used: 1 } }, quota).kind, 'settled')
      return page
    },
    async reread() { assert.fail('no conflict') },
    async deliver(eventId, change) {
      const saved = publish(stream, { ...channel, eventId, retain: true, digest: change.normalizedHash, ref: change.objectId })
      assert.equal(saved.failed, 0)
      return true
    },
  }, 1, () => true)

  const replay = (after, allowed) => read({ ...channel, after, limit: 5 }, journal, () => allowed)
  const cursor = page => ({ sequence: page.through, streamGeneration: page.streamGeneration })
  const first = recover()
  await started.promise
  const before = replay(null, true)
  assert.deepEqual(before.events.map(event => event.digest), [original.edit.normalizedHash])
  const after = cursor(before)
  const second = recover()
  reply.resolve({ items: [missed.edit], next: null, until: 'cut' })
  const results = await Promise.all([first, second])
  assert.deepEqual(results.map(result => result.state), ['complete', 'complete'])
  assert.deepEqual(grants, ['admitted'])
  assert.throws(() => replay(after, false), /not allowed/)

  assert.equal(receive(missed), 'duplicate')
  assert.equal(receive(missed), 'duplicate')
  const restored = { ...check, subscription: 'matched', activity: { ...check.activity, hook: missed.hook } }
  assert.equal(assessHook(watch, restored, timing).delivery, 'confirmed')
  assert.equal(receive(newer), 'emit')
  assert.equal(receive(newer), 'duplicate')
  assert.deepEqual(await recover(), { state: 'deferred', cursor: 'cut', undelivered: 0 })
  assert.deepEqual(grants, ['admitted', 'deferred'])
  assert.equal(state.debits.length, 1)
  const digests = [original, missed, newer].map(change => change.edit.normalizedHash)
  assert.deepEqual(online, digests)
  const resumed = replay(after, true)
  assert.deepEqual(resumed.events.map(event => event.digest), digests.slice(1))
  assert.deepEqual(replay(cursor(resumed), true).events, [])
  assert.deepEqual(online, digests)
  assert.equal(requests, 1)
})
