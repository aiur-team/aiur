import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { resolveAction, type ActionHost, type ActionJob } from './action.ts'
import {
  dispatchAction, type ActionStore, type DispatchRequest, type DispatchResult, type JobRecord, type ReservationSlot,
} from './dispatch.ts'

const target = { gateway: 'G', instance: 'B', boot: '1' }
const limits = { cpuMillis: 1000, memoryBytes: 500, diskBytes: 100, pids: 20, seconds: 60 }
const buildDigest = 'sha256:' + '1'.repeat(64)
function facts(boot = '1'): ActionHost {
  const machine = { ...target, boot }
  return {
    target: machine,
    grants: [{ project: 'game', action: 'preview.capture', target: machine }],
    recipes: [{
      project: 'game', action: 'preview.capture', revision: 'r3',
      viewport: { width: 1920, height: 1080 }, needs: limits,
    }],
    builds: [{ project: 'game', digest: buildDigest }],
    ceiling: limits,
  }
}
function preview(width = 640): ActionJob {
  const job = resolveAction({
    project: 'game', target, action: 'preview.capture', recipeRevision: 'r3',
    buildDigest, inputs: { width, height: 480 },
  }, facts())
  if (typeof job === 'string' || 'invalid' in job) assert.fail('preview must resolve')
  return job
}
const intent: DispatchRequest = { job: preview(), key: 'K', expectedGeneration: '4', deadlineMs: 200 }

function fixture() {
  const machine = {
    host: facts(), generation: '4' as string | null, nowMs: 100, starts: [] as ActionJob[],
    original: null as ReservationSlot['original'],
    before: async () => {}, after: async () => {},
  }
  const store: ActionStore = {
    current: () => machine.host,
    async reserveOrRead(scope, decide) {
      await machine.before()
      const answer = decide({
        ...machine,
        reserve(job, digest) {
          machine.starts.push(job)
          machine.original = { scope, digest, jobId: 'J', receipt: null }
          return 'J'
        },
      })
      await machine.after()
      return answer
    },
  }
  return { machine, store }
}

test('two simultaneous sends reserve K once and changed width conflicts with that reservation', async () => {
  const { store, machine } = fixture()
  const [first, second] = await Promise.all([dispatchAction(intent, store), dispatchAction(intent, store)])
  assert.equal(typeof first, 'object')
  assert.deepEqual(second, first)
  assert.deepEqual(machine.starts, [intent.job])
  if (typeof first === 'string') assert.fail(first)
  assert.equal(first.status, 'pending')
  assert.equal(first.jobId, 'J')
  assert.match(first.digest, /^sha256:[0-9a-f]{64}$/)
  assert.equal(await dispatchAction({ ...intent, job: preview(800) }, store), 'conflict')
  assert.equal(machine.starts.length, 1)
})

test('a different unused key cannot get a generation 4 job past a transfer to generation 5', async () => {
  const { store, machine } = fixture()
  const paused = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  machine.before = () => {
    paused.resolve()
    return resume.promise
  }
  const reply = dispatchAction({ ...intent, key: 'unused' }, store)
  await paused.promise
  machine.generation = '5'
  resume.resolve()
  assert.equal(await reply, 'stale')
  machine.generation = null
  assert.equal(await dispatchAction(intent, store), 'denied')
  assert.deepEqual(machine.starts, [])
})

test('two editor connections, a lost acknowledgment and a clean restart find one original job on disk', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'host-action-'))
  const path = join(directory, 'target.sqlite')
  const host = facts()
  let lose = true
  function editor(db: DatabaseSync): ActionStore {
    return {
      current: () => host,
      async reserveOrRead(scope, decide) {
        await new Promise<void>(resolve => setImmediate(resolve))
        db.exec('BEGIN IMMEDIATE')
        let outcome: DispatchResult
        try {
          const row = db.prepare('SELECT scope, digest, jobId, receipt FROM jobs WHERE scope = ?').get(scope)
          const original = row && {
            scope: String(row.scope), digest: String(row.digest), jobId: String(row.jobId),
            receipt: row.receipt === null ? null : JSON.parse(String(row.receipt)),
          }
          outcome = decide({
            original: original ?? null, host, generation: '4', nowMs: 100,
            reserve(job, digest) {
              assert.deepEqual(job, intent.job)
              db.prepare('INSERT INTO jobs VALUES (?, ?, ?, NULL)').run(scope, digest, 'job-1')
              return 'job-1'
            },
          })
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        if (lose) {
          lose = false
          throw new Error('committed, response lost')
        }
        return outcome
      },
    }
  }
  try {
    const one = new DatabaseSync(path), two = new DatabaseSync(path)
    const evidence = { jobId: 'job-1', exitCode: 0 }
    let digest
    try {
      one.exec('CREATE TABLE jobs(scope TEXT PRIMARY KEY, digest TEXT, jobId TEXT, receipt TEXT)')
      const [lost, second] = await Promise.all([dispatchAction(intent, editor(one)), dispatchAction(intent, editor(two))])
      assert.equal(lost, 'uncertain')
      if (typeof second === 'string') assert.fail(second)
      assert.equal(second.status, 'pending')
      assert.equal(second.jobId, 'job-1')
      digest = second.digest
      assert.equal(one.prepare('UPDATE jobs SET receipt = ?').run(JSON.stringify(evidence)).changes, 1)
    } finally {
      one.close()
      two.close()
    }

    Object.assign(host, facts('2'))
    const clean = new DatabaseSync(path)
    try {
      assert.deepEqual(await dispatchAction(intent, editor(clean)), {
        status: 'recorded', jobId: 'job-1', digest, receipt: evidence,
      })
      clean.exec('DELETE FROM jobs')
      assert.equal(await dispatchAction(intent, editor(clean)), 'uncertain')
      assert.equal(clean.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 0)
    } finally {
      clean.close()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a matching job name cannot stand in for the original ID, durable scope or receipt', async () => {
  const { store, machine } = fixture()
  const original = await dispatchAction(intent, store)
  if (typeof original === 'string') assert.fail(original)
  const record = machine.original
  if (!record || record === 'uncertain') assert.fail('no record')
  machine.host = facts('2')
  machine.generation = '5'
  machine.nowMs = 300
  assert.deepEqual(await dispatchAction(intent, store), original)
  const reconcile = { ...intent, knownJobId: 'J' }
  const other = { jobId: 'other', name: 'J', exitCode: 0 }
  for (const replacement of [
    { ...record, jobId: 'other', receipt: other }, { ...record, receipt: other },
    { ...record, scope: 'other' }, { ...record, digest: '' }, { ...record, receipt: { delivered: true } },
    { ...record, receipt: undefined }, 'uncertain' as const, null,
  ]) {
    machine.original = replacement
    assert.equal(await dispatchAction(reconcile, store), 'uncertain')
  }
  assert.equal(machine.starts.length, 1)
})

test('a changed deadline, request generation or resource bound cannot change the reserved body', async () => {
  const { store, machine } = fixture()
  const first = await dispatchAction(intent, store)
  const reordered = { ...intent.job, inputs: { height: 480, width: 640 }, target: { boot: '1', instance: 'B', gateway: 'G' } }
  assert.deepEqual(await dispatchAction({ ...intent, job: reordered }, store), first)
  for (const change of [
    { deadlineMs: 201 }, { expectedGeneration: '5' }, { job: { ...intent.job, recipeRevision: 'r4' } },
    { job: { ...intent.job, limits: { ...limits, seconds: 10 } } },
    { job: { ...intent.job, buildDigest: 'sha256:' + '2'.repeat(64) } },
  ]) assert.equal(await dispatchAction({ ...intent, ...change }, store), 'conflict')
  assert.equal(machine.starts.length, 1)
})

test('expiration and missing evidence are distinct. A reconciliation never creates a reservation', async () => {
  const { store, machine } = fixture()
  machine.nowMs = intent.deadlineMs
  assert.equal(await dispatchAction(intent, store), 'expired')
  machine.original = 'uncertain'
  assert.equal(await dispatchAction(intent, store), 'uncertain')
  machine.nowMs = 100
  assert.equal(await dispatchAction(intent, store), 'uncertain')
  machine.original = null
  assert.equal(await dispatchAction({ ...intent, lookupOnly: true }, store), 'uncertain')
  assert.equal(await dispatchAction({ ...intent, knownJobId: 'J' }, store), 'uncertain')
  assert.deepEqual(machine.starts, [])
})

test('revocation before reservation blocks the job and revocation before disclosure hides every reply', async () => {
  const { store, machine } = fixture()
  machine.before = async () => { machine.host.grants = [] }
  assert.equal(await dispatchAction(intent, store), 'denied')
  assert.deepEqual(machine.starts, [])
  machine.before = async () => {}
  machine.host = facts()
  machine.after = async () => { machine.host.grants = [] }
  assert.equal(await dispatchAction(intent, store), 'denied')
  assert.equal(machine.starts.length, 1)
  assert.equal(await dispatchAction(intent, store), 'denied')
  assert.equal(await dispatchAction({ ...intent, job: preview(800) }, store), 'denied')
  assert.equal(machine.starts.length, 1)
})

test('a caller cannot add instructions, loosen limits or mutate the input while awaiting the store', async () => {
  const { store, machine } = fixture()
  const extra = { ...intent, command: 'unapproved' }
  assert.equal(await dispatchAction(extra, store), 'invalid')
  const hidden = Object.defineProperty({ ...intent.job.inputs }, 'command', { value: 'unapproved' })
  assert.equal(await dispatchAction({ ...intent, job: { ...intent.job, inputs: hidden } }, store), 'invalid')
  for (const input of [
    { ...intent, key: '' }, { ...intent, expectedGeneration: '' }, { ...intent, deadlineMs: NaN },
    { ...intent, job: { ...intent.job, command: 'unapproved' } },
    { ...intent, job: { ...intent.job, inputs: { ...intent.job.inputs, path: 'file' } } },
    { ...intent, job: { ...intent.job, limits: { ...limits, pids: 100 } } },
  ]) assert.equal(await dispatchAction(input, store), 'invalid')
  assert.deepEqual(machine.starts, [])
  const mutable = structuredClone(intent)
  machine.before = async () => {
    Object.assign(mutable.job.inputs, { width: 800 })
    Object.assign(mutable, { key: 'other' })
  }
  const result = await dispatchAction(mutable, store)
  assert.deepEqual(machine.starts, [intent.job])
  assert.deepEqual(await dispatchAction(intent, store), result)
})

test('128 authorization, restart, ownership, deadline and history cases admit one new reservation', async () => {
  const original = fixture()
  await dispatchAction(intent, original.store)
  const saved = original.machine.original
  if (!saved || saved === 'uncertain') assert.fail('expected original record')
  const changed: JobRecord = { ...saved, digest: 'sha256:' + '0'.repeat(64) }
  const absent = [
    'pending', 'stale', 'expired', 'expired', 'uncertain', 'uncertain', 'uncertain', 'uncertain',
    'uncertain', 'uncertain', 'uncertain', 'uncertain', 'uncertain', 'uncertain', 'uncertain', 'uncertain',
  ]
  const rows = [[null, null], [saved, 'pending'], [changed, 'conflict'], ['uncertain', 'uncertain']] as const
  let checked = 0
  let starts = 0
  for (const [record, known] of rows) {
    for (let mask = 0; mask < 32; mask++) {
      const { machine, store } = fixture()
      machine.original = record
      machine.generation = mask & 1 ? '5' : '4'
      machine.nowMs = mask & 2 ? 200 : 199
      machine.host = facts(mask & 4 ? '2' : '1')
      if (mask & 16) machine.host.grants = []
      const result = await dispatchAction({ ...intent, lookupOnly: Boolean(mask & 8) }, store)
      const expected = mask & 16 ? 'denied' : known ?? absent[mask]
      assert.equal(typeof result === 'string' ? result : result.status, expected)
      assert.equal(machine.starts.length, mask === 0 && record === null ? 1 : 0)
      checked++
      starts += machine.starts.length
    }
  }
  assert.deepEqual([checked, starts], [128, 1])
})
