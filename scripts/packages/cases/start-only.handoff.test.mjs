import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { importTrace, tracePositions } from '@aiur/group-telemetry/import'
import { resumeProjection, resumeWithStart } from '@aiur/run-snapshots/checkpoint'

if (!isMainThread) {
  // Only A has the original trace and journal. Nothing is copied back to B.
  using db = new DatabaseSync(':memory:')
  const { scope, cut } = workerData
  const stream = { scope, source: 'runner', epoch: 'e1' }
  const event = { ...stream, seq: 1, revision: 1, kind: 'start', occurredMs: 10 }
  const bytes = Buffer.from(JSON.stringify({ ...event, data: 'private input', dataRef: 'local' }) + '\n')
  const page = await importTrace({ file: 'trace', fileEpoch: 'e1',
    read: async (offset, most) => bytes.subarray(offset, offset + most) }, db, 1024)
  assert.equal(page.inserted, 1)
  const { rows, through } = tracePositions(stream, db, {
    after: 0, through: cut.through, limit: 1,
    permits: (who, at) => isDeepStrictEqual(who, stream) && at === cut.through,
  })
  const live = await resumeProjection({ ...scope, ...cut, asOfMs: 10, maxAgeMs: 5 }, {
    scope, accessGeneration: cut.accessGeneration, validatedMs: 10, position: through,
    events: [{ ...event, ...rows[0] }], terminal: null,
  })
  assert.equal(live.view.phase, 'running')
} else {
test('An independent reader after host loss can show a confirmed start without asserting activity', async () => {
  const scope = { project: 'game', run: '42', attempt: 'X' }
  const cut = { schema: 'v2', through: 1, accessGeneration: 'grant-1' }
  const host = new Worker(new URL(import.meta.url), { workerData: { scope, cut } })
  assert.deepEqual(await once(host, 'exit'), [0])

  // Simulate independent permission and confirmation sources. A successful import proves neither.
  let grant = cut.accessGeneration, confirmation = null, reads = 0
  async function display() {
    const accessGeneration = grant
    if (!accessGeneration) return 'denied'
    const query = { ...scope, ...cut, accessGeneration, asOfMs: 100, maxAgeMs: 5 }
    reads++
    const answer = await resumeWithStart(query, null, null, confirmation)
    if (grant !== accessGeneration) return 'denied'
    return typeof answer === 'string' ? answer : answer.view
  }
  assert.equal(await display(), 'unavailable')
  confirmation = { scope, ...cut, kind: 'start', label: 'Running' }
  assert.equal(await display(), 'unavailable')
  confirmation = { scope, ...cut, startConfirmed: 'true' }
  assert.equal(await display(), 'unavailable')
  confirmation = { scope, ...cut, startConfirmed: true }
  assert.deepEqual(await display(), {
    started: true, position: 0, phase: null, waitReasons: [], progress: null, terminalRecorded: false, exit: null, verified: null,
    coverage: 'partial', freshness: 'unknown', ageMs: null, reasons: [],
  })
  const pending = display()
  grant = null
  assert.equal(await pending, 'denied')
  const before = reads
  assert.equal(await display(), 'denied')
  assert.equal(reads, before)
  grant = 'grant-2'
  assert.equal(await display(), 'unavailable')
})
}
