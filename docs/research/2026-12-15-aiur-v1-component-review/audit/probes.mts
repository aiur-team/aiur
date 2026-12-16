// Run from a checkout with Node 24. No factory, provider, ticket writes or network.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { Worker } from 'node:worker_threads'
import { change, gateEvidence, start } from '../../../../src/priv/workflow_engine/engine.mts'
import { requestLadder } from '../../../../src/priv/workflow_engine/ladder.mts'
import { read, write } from '../../../../src/priv/workflow_engine/store.mts'

const triggers = [
  { name: 'cleanup', schedule: 'daily', event: null },
  { name: 'refresh', schedule: null, event: 'repo.ready' }
]

// The planner is a Node entry point. Isolate its argv and capture its JSON output.
async function plan(signal: { now: number } | { topic: string, id: string }) {
  const planner = new Worker(new URL('../../../../src/priv/agent_triggers/plan.mts', import.meta.url), {
    argv: [JSON.stringify(triggers), JSON.stringify(signal)], stdout: true
  })
  const [[code], rows] = await Promise.all([once(planner, 'exit'), json(planner.stdout)])
  assert.equal(code, 0)
  assert(Array.isArray(rows))
  for (const row of rows) assert.match(row.id, /^aiur-trigger:[a-f0-9]{64}$/)
  return rows
}

const first = await plan({ now: 0 })
assert.equal(first.length, 1)
assert.equal(first[0].name, 'cleanup')
assert.deepEqual(first, await plan({ now: 86_399_999 }))
assert.notEqual(first[0].id, (await plan({ now: 86_400_000 }))[0].id)
const event = { topic: 'repo.ready', id: '4' }
const matching = await plan(event)
assert.equal(matching.length, 1)
assert.equal(matching[0].name, 'refresh')
assert.deepEqual(matching, await plan(event))
assert.notEqual(matching[0].id, (await plan({ ...event, id: '5' }))[0].id)
assert.deepEqual(await plan({ ...event, topic: 'repo.other' }), [])
console.log('BO-18 passed schedule windows, topic selection and repeated event IDs')

const ticket = { id: '123', identifier: '123', title: 'Fixture', url: 'https://example.org/' }
const now = '2026-12-03T00:00:00Z'
const ladder = start(ticket, requestLadder, now)
assert.equal(ladder.attempts[0].stage, 'mock')

const branch = (id: string) => ({ id, lane: 'review', needs: [], work: 'Run ' + id })
const definition = {
  version: 1, id: 'audit',
  stages: [branch('a'), branch('b'), {
    id: 'review', lane: 'review', needs: ['a', 'b'],
    gate: { question: 'Ready?', authority: 'human_required', authority_basis: 'product', return_to: 'a' }
  }]
}
const job = start(ticket, definition, now)
assert.deepEqual(job.attempts.map(a => [a.stage, a.status]), [['a', 'ready'], ['b', 'ready']])
for (const stage of ['b', 'a']) {
  assert.equal(job.current.review, undefined)
  const attempt = job.current[stage]
  change(job, { op: 'claim', attempt }, now)
  const token = job.attempts.find(a => a.id === attempt)?.lease?.token
  assert(token)
  const completed = { op: 'complete', attempt, token, output: 'finished ' + stage } as const
  change(job, completed, now)
  const snapshot = structuredClone(job)
  change(job, completed, now)
  assert.deepEqual(job, snapshot)
  assert.throws(() => change(job, { ...completed, output: 'changed' }, now), /output changed/)
}

const root = await mkdtemp(join(tmpdir(), 'aiur-audit-'))
try {
  await write(root, ticket.id, job)
  const restored = await read(root, ticket.id)
  assert.equal(restored.revision, job.revision)
  assert.deepEqual(restored.attempts.map(a => a.status), ['completed', 'completed', 'waiting'])
  assert.equal(restored.reviewers?.review, 'requester')
  assert.deepEqual(gateEvidence(restored, restored.definition.stages[2]).stages.map(s => s.output),
    ['finished a', 'finished b'])
} finally {
  await rm(root, { recursive: true, force: true })
}
console.log('BO-19 passed parallel dependencies, completion replay, changed result rejection and saved gate recovery')
