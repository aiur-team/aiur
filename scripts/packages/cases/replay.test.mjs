import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { checkpointSweep, record } from '@aiur/repository-mirror/sweep'
import { appendFact } from '@aiur/event-journal/retained'
import { publish, subscribe } from '@aiur/event-journal/topics'
import { read } from '@aiur/event-journal/cursor'

const scope = { repoId: '7', scope: 'demo', visibility: 'private' }
const channel = { project: 'demo', origin: 'github', topic: 'ticket.42.comments' }
const comment = { ...scope, kind: 'comment', objectId: '31', source: 'sweep',
  version: '2026-06-24T12:00:00Z', normalizedHash: 'original' }
const edit = { ...comment, version: '2026-06-24T12:01:00Z', normalizedHash: 'edited' }

test('a lost journal acknowledgement repeats neither the comment nor its live notice', async t => {
  const root = mkdtempSync(join(tmpdir(), 'replay-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const open = name => new DatabaseSync(join(root, name))
  const delivered = [], notices = [], receipts = []
  const lost = new Error('acknowledgement lost after commit')

  async function sweep(page) {
    using mirror = open('mirror.db')
    using journal = open('journal.db')
    const stream = { bindings: new Set(), append: fact => appendFact(fact, journal, 2) }
    subscribe(stream, channel, fact => { notices.push(fact.digest) })
    return await checkpointSweep(scope, mirror, {
      async read(at) { return page(at, mirror) },
      async reread() { assert.fail('no disputed revisions') },
      async deliver(eventId, change) {
        delivered.push(eventId)
        const saved = publish(stream, { ...channel, eventId, retain: true,
          digest: change.normalizedHash, ref: change.objectId })
        assert.equal(saved.failed, 0)
        receipts.push(saved)
        if (receipts.length === 1) throw lost
        return true
      },
    }, 1)
  }

  function replay(after) {
    using journal = open('journal.db')
    return read({ ...channel, after, limit: 2 }, journal, () => true)
  }

  await sweep(() => ({ items: [], next: null, until: 'base' }))
  await assert.rejects(sweep((at, mirror) => {
    assert.deepEqual(at, { since: 'base', page: null })
    assert.equal(record(mirror, { ...comment, source: 'hook' }), 'emit')
    return { items: [comment], next: 'more', until: 'cut' }
  }), error => error === lost)

  const first = replay(null)
  assert.deepEqual(notices, ['original'])
  assert.deepEqual(first.events.map(e => e.digest), ['original'])
  assert.deepEqual(delivered, [first.events[0].eventId])
  assert.equal(first.through, 1)
  const after = { streamGeneration: first.streamGeneration, sequence: first.through }
  assert.deepEqual(receipts, [{ ...after, duplicate: false, failed: 0 }])

  const pending = { since: 'base', page: 'more' }
  assert.deepEqual(await sweep(at => {
    assert.deepEqual(at, pending)
    return 'deferred'
  }), { state: 'deferred', cursor: 'base', undelivered: 0 })
  assert.deepEqual(receipts.slice(1), [{ ...after, duplicate: true, failed: 0 }])
  assert.deepEqual(delivered, [first.events[0].eventId, first.events[0].eventId])
  assert.deepEqual(notices, ['original'])
  assert.deepEqual(replay(after).events, [])

  assert.deepEqual(await sweep(at => {
    assert.deepEqual(at, pending)
    return { items: [edit], next: null, until: 'later' }
  }), { state: 'complete', cursor: 'cut', undelivered: 0 })
  assert.deepEqual(notices, ['original', 'edited'])
  assert.deepEqual(receipts.slice(2), [{ ...after, sequence: 2, duplicate: false, failed: 0 }])
  const next = replay(after)
  assert.deepEqual(next.events.map(e => e.digest), ['edited'])
  assert.equal(next.events[0].eventId, delivered[2])
  assert.notEqual(next.events[0].eventId, first.events[0].eventId)
  assert.equal(next.through, 2)
})
