import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createHmac } from 'node:crypto'
import { checkpointSweep } from './sweep.ts'
import { receiveComment } from './comment.ts'

const scope = { repoId: '17', scope: 'demo', visibility: 'private' }
const secret = new TextEncoder().encode('a synthetic test signer')
const id = '01435e90-9b62-4231-a0e2-ec3f3c19d7b0'
function delivery(repo = 17, body = 'private text', updated_at = '2026-01-01T08:59:00Z') {
  const bytes = new TextEncoder().encode(JSON.stringify({
    action: 'created', repository: { id: repo }, issue: { id: 321 },
    comment: { id: 99, updated_at, body, user: { id: 7 } },
  }))
  return { bytes, delivery: id, event: 'issue_comment',
    signature: 'sha256=' + createHmac('sha256', secret).update(bytes).digest('hex') }
}

test('only the original bytes for this repository produce a notice. Delivery IDs cannot name other bytes', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const good = delivery()
  const receive = (payload: typeof good) => receiveComment(db, scope, secret, payload)
  for (const payload of [delivery(18), { ...good, signature: '' }, { ...good, event: 'push' },
    { ...good, delivery: '' }, { ...good, delivery: 'not-a-guid' },
    { ...good, bytes: new Uint8Array([...good.bytes, 32]) }]) {
    assert.equal(receive(payload), 'denied')
  }
  assert.equal(receiveComment(db, scope, new Uint8Array(), good), 'denied')
  assert.equal(receive(good), 'emit')
  assert.equal(receive(good), 'duplicate')
  assert.equal(receive(delivery(17, 'other bytes')), 'denied')
  assert.equal(receive({ ...good, delivery: id.slice(0, -1) + '1' }), 'duplicate')
  const ids: string[] = []
  await checkpointSweep(scope, db, {
    read: async () => 'deferred', reread: async () => 'deferred',
    async deliver(_, change) {
      ids.push(change.objectId)
      assert.equal(change.kind, 'comment')
      assert.equal(change.source, 'hook')
      assert.ok(!JSON.stringify(change).includes('private text'))
      return true
    },
  }, 1)
  assert.deepEqual(ids, ['99'])
})

test('invalid comment dates and missing scope leave the delivery available for a valid notice', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const badDate = delivery(17, 'comment', '2026-02-31T08:59:00Z')
  assert.equal(receiveComment(db, scope, secret, badDate), 'denied')
  assert.equal(receiveComment(db, { ...scope, visibility: '' }, secret, delivery()), 'denied')
  assert.equal(receiveComment(db, scope, secret, delivery()), 'emit')
})

test('an unacknowledged notice survives redelivery, stays in scope and retries under one event ID', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const attempts: string[] = []
  let acknowledge = false
  const drain = (repoId: string) => checkpointSweep({ ...scope, repoId }, db, {
    read: async () => 'deferred', reread: async () => 'deferred',
    async deliver(eventId) { attempts.push(eventId); return acknowledge },
  }, 1)
  assert.equal(receiveComment(db, scope, secret, delivery()), 'emit')
  assert.equal((await drain('18')).undelivered, 0)
  assert.deepEqual(attempts, [])
  assert.equal((await drain('17')).undelivered, 1)
  assert.ok(attempts.length)
  const failed = attempts.length
  assert.equal(receiveComment(db, scope, secret, delivery()), 'duplicate')
  acknowledge = true
  assert.equal((await drain('17')).undelivered, 0)
  assert.equal((await drain('17')).undelivered, 0)
  assert.equal(attempts.length, failed + 1)
  assert.equal(new Set(attempts).size, 1)
})
