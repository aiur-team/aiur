import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { claim, type RepositoryState } from '../src/claim.ts'
import { assignmentDigest, createDesk, openDesk, type Assignment, type Location, type Task } from './desk.mts'

const task: Task = {
  action: 'acquire', repoId: 'R', workKey: '42', holder: 'slot-1', op: 'first', scopes: ['src/a.ts', 'manifest'],
  expectedGeneration: '0', ttlMs: 10, base: 'a'.repeat(40), packetDigest: 'b'.repeat(64),
}
const next = { ...task, holder: 'slot-2', op: 'second', expectedGeneration: '1' }
const evidence = 'c'.repeat(64)
const clearance = { workerStopped: true, checkoutChecked: true, digest: 'd'.repeat(64) }

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'claims-desk-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'desk.sqlite'), location = createDesk(file, task.repoId)
  let now = 100
  return { file, location, open: () => openDesk(location, () => now), at: (ms: number) => { now = ms } }
}

// Reopen with only the lead's private journal reference. Exit after commit, optionally before the reply.
if (process.argv[2] === '--lead') {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const desk = openDesk(input.location, () => 100)
  const result = input.assignment ? desk.acknowledge(input.assignment) : desk.reserve(input.task)
  if (input.lose) process.exit(23)
  writeSync(1, JSON.stringify(result))
  process.exit(0)
}

function leadProcess(location: Location, request: Task | Assignment, lose = false) {
  return new Promise<unknown>((resolve, reject) => {
    const child = execFile(process.execPath, [import.meta.filename, '--lead'], { env: {}, timeout: 15_000 },
      (error, out) => {
        if (lose && error?.code === 23 && !out) return resolve('reply lost')
        if (error) return reject(error)
        resolve(JSON.parse(out))
      })
    const input = 'digest' in request ? { assignment: request } : { task: request }
    child.stdin!.end(JSON.stringify({ location, ...input, lose }))
  })
}

test('a lost reservation reply survives the process and still blocks overlapping work after expiry', async t => {
  const { open, location, at } = fixture(t)
  assert.equal(await leadProcess(location, task, true), 'reply lost')
  const desk = open(), first = desk.lookup('first')
  assert.ok(first)
  const { assignment } = first
  assert.deepEqual([first.status, first.live, assignment.generation, assignment.expiresAtMs], ['reserved', true, '1', 110])
  assert.deepEqual(desk.reserve(task), assignment)
  at(110)
  assert.equal(open().lookup('first')?.live, false)
  assert.equal(open().acknowledge(assignment), false)
  assert.equal(open().reserve(next), 'blocked')
  const other = { ...task, op: 'other', workKey: '43', scopes: ['manifest', 'notes'] }
  assert.equal(open().reserve(other), 'blocked')
  assert.equal(typeof open().reserve({ ...other, op: 'notes', scopes: ['notes'] }), 'object')
  assert.equal(open().release(assignment, evidence), false)
  assert.equal(open().reconcile(assignment, { ...clearance, workerStopped: false }), false)
  assert.equal(open().reconcile(assignment, { ...clearance, checkoutChecked: false }), false)
  assert.equal(open().reserve(next), 'blocked')
  assert.equal(open().reconcile(assignment, clearance), true)
  assert.equal(open().reconcile(assignment, clearance), true)
  assert.equal(open().reconcile(assignment, { ...clearance, digest: evidence }), false)
  const replacement = open().reserve(next)
  assert.ok(typeof replacement === 'object')
  assert.equal(replacement.generation, '2')
  assert.equal(open().lookup('first')?.status, 'reconciled')
  assert.equal(open().returnEvidence(assignment, evidence), false)
  assert.equal(open().lookup('second')?.live, true)
})

test('the lease alone admits generation two without any evidence that the checkout is clear', () => {
  const claims: RepositoryState = { leases: new Map(), receipts: new Map() }
  assert.deepEqual(claim(task, { transact: (_, decide) => decide(claims, 100) }), { generation: '1', expiresAtMs: 110 })
  assert.deepEqual(claim(next, { transact: (_, decide) => decide(claims, 110) }), { generation: '2', expiresAtMs: 120 })
})

test('the scoped record binds the exact assignment, and a recomputed digest gives no permission', t => {
  const { open, location } = fixture(t), desk = open(), first = desk.reserve(task)
  assert.ok(typeof first === 'object')
  const fields = ['desk-v1', location.journal, 'R', '42', 'first', 'slot-1', ['manifest', 'src/a.ts'],
    task.base, task.packetDigest, '1', 110]
  const digest = createHash('sha256').update(JSON.stringify(fields)).digest('hex')
  assert.deepEqual(first, { journal: location.journal, repoId: 'R', workKey: '42', op: 'first', holder: 'slot-1',
    scopes: ['manifest', 'src/a.ts'], base: task.base, packetDigest: task.packetDigest, generation: '1', expiresAtMs: 110, digest })
  assert.equal(assignmentDigest(first), digest)
  assert.deepEqual(open().reserve({ ...task, scopes: ['manifest', 'src/a.ts', 'manifest'] }), first)
  for (const change of [{ holder: 'other' }, { scopes: ['manifest'] }, { base: '1'.repeat(40) },
    { packetDigest: '2'.repeat(64) }, { ttlMs: 20 }, { expectedGeneration: '1' }])
    assert.equal(open().reserve({ ...task, ...change }), 'conflict')
  const changes: Partial<Assignment>[] = [{ repoId: 'X' }, { workKey: '43' }, { journal: 'other' }, { op: 'else' },
    { holder: 'slot-2' }, { scopes: ['manifest'] }, { base: '1'.repeat(40) }, { packetDigest: '2'.repeat(64) },
    { generation: '2' }, { expiresAtMs: 111 }]
  for (const change of changes) {
    const altered: Assignment = { ...first, ...change }
    altered.digest = assignmentDigest(altered)
    assert.notEqual(altered.digest, digest)
    assert.equal(open().acknowledge(altered), false)
    assert.equal(open().reconcile(altered, clearance), false)
  }
  assert.equal(open().lookup('first')?.status, 'reserved')
})

test('a lost acknowledgement survives restart and release requires the same reviewed evidence', async t => {
  const { open, location, at } = fixture(t), first = open().reserve(task)
  assert.ok(typeof first === 'object')
  assert.equal(open().returnEvidence(first, evidence), false)
  assert.equal(open().release(first, evidence), false)
  assert.equal(await leadProcess(location, first, true), 'reply lost')
  assert.deepEqual(open().lookup('first'), { assignment: first, live: true, status: 'acknowledged' })
  assert.equal(open().acknowledge(first), true)
  for (let i = 0; i < 2; i++) assert.equal(open().returnEvidence(first, evidence), true)
  assert.equal(open().returnEvidence(first, clearance.digest), false)
  assert.equal(open().release(first, clearance.digest), false)
  at(105)
  assert.equal(open().release(first, evidence), true)
  assert.equal(open().lookup('first')?.live, false)
  const second = open().reserve(next)
  assert.ok(typeof second === 'object')
  assert.equal(second.generation, '2')
  assert.equal(open().release(first, evidence), true)
  assert.equal(open().release(first, clearance.digest), false)
  assert.deepEqual(open().reserve(task), first)
  assert.equal(open().acknowledge(first), false)
  assert.equal(open().lookup('first')?.status, 'released')
  assert.equal(open().lookup('second')?.live, true)
})

test('two independent processes reserve a common path at most once', async t => {
  const { location, open } = fixture(t)
  const rival = { ...task, op: 'rival', workKey: '43', holder: 'slot-2', scopes: ['other', 'manifest'] }
  const replies = await Promise.all([leadProcess(location, task), leadProcess(location, rival)])
  assert.equal(replies.filter(value => typeof value === 'object').length, 1)
  assert.equal(replies.filter(value => value === 'lost').length, 1)
  const desk = open()
  assert.equal(['first', 'rival'].filter(op => desk.lookup(op)?.live).length, 1)
})

test('only a pinned commit and a complete packet hash can start a delivery', t => {
  const desk = fixture(t).open()
  for (const bad of [{ base: 'v1' }, { base: task.base.slice(0, 7) }, { packetDigest: 'draft' },
    { packetDigest: 'z'.repeat(64) }, { packetDigest: task.packetDigest.slice(0, 63) }]) {
    assert.equal(desk.reserve({ ...task, ...bad }), 'conflict')
    assert.equal(desk.lookup(task.op), undefined)
  }
  assert.equal(typeof desk.reserve(task), 'object')
})

test('only scoped delivery fields are retained and path aliases fail before reserving', t => {
  const { open, file } = fixture(t), desk = open()
  for (const scope of ['../manifest', './manifest', '/manifest', 'src/../manifest', 'src//a.ts', 'src\\a.ts'])
    assert.equal(desk.reserve({ ...task, scopes: [scope] }), 'conflict')
  const privateTask = { ...task, notes: 'private-instructions', host: 'private-host', login: 'private-login' }
  const first = desk.reserve(privateTask)
  assert.ok(typeof first === 'object')
  assert.equal(first.generation, '1')
  assert.doesNotMatch(JSON.stringify(desk.lookup(task.op)), /private-/)
  assert.equal(readFileSync(file).includes('private-'), false)
  const other = fixture(t).open().reserve(task)
  assert.ok(typeof other === 'object')
  assert.notEqual(other.digest, first.digest)
  assert.equal(desk.acknowledge(other), false)
})

test('a second reader sees unannounced work and its generation through return and release', async t => {
  const { open, location } = fixture(t), reader = open()
  const initial = reader.snapshot()
  assert.equal(await leadProcess(location, task, true), 'reply lost')
  const writer = open(), first = writer.lookup(task.op)!.assignment
  assert.equal(initial.generation('42'), '0')
  assert.deepEqual(initial.outstanding, [])
  const seen = reader.snapshot()
  assert.equal(seen.generation('42'), '1')
  assert.equal(seen.generation('042'), '0')
  assert.deepEqual(seen.outstanding, [{
    workKey: '42', op: 'first', scopes: ['manifest', 'src/a.ts'], generation: '1', expiresAtMs: 110,
    packetDigest: task.packetDigest, status: 'reserved', live: true,
  }])
  seen.outstanding[0].scopes.pop()
  assert.ok(writer.acknowledge(first))
  assert.equal(reader.snapshot().outstanding[0].status, 'acknowledged')
  assert.ok(writer.returnEvidence(first, evidence))
  const returned = open().snapshot()
  assert.equal(returned.outstanding[0].status, 'returned')
  assert.deepEqual(returned.outstanding[0].scopes, first.scopes)
  assert.ok(writer.release(first, evidence))
  const cleared = reader.snapshot()
  assert.deepEqual(cleared.outstanding, [])
  assert.equal(cleared.generation('42'), '1')
  assert.equal(typeof writer.reserve({ ...next, expectedGeneration: cleared.generation('42') }), 'object')
  assert.equal(cleared.generation('42'), '1')
  assert.equal(open().snapshot().generation('42'), '2')
  assert.deepEqual(reader.snapshot().outstanding.map(row => row.op), ['second'])
})

test('one sample keeps expired deliveries visible until the stopped checkout is reconciled', t => {
  const { open, at, location } = fixture(t), writer = open()
  const first = writer.reserve(task)
  assert.ok(typeof first === 'object')
  assert.ok(writer.acknowledge(first))
  assert.equal(typeof writer.reserve({ ...task, op: 'independent', workKey: 'review-42', scopes: ['b'], ttlMs: 11 }), 'object')
  let now = 110
  const view = openDesk(location, () => now++).snapshot()
  assert.equal(now, 111)
  assert.deepEqual(view.outstanding.map(r => [r.workKey, r.status, r.live]), [
    ['42', 'acknowledged', false], ['review-42', 'reserved', true],
  ])
  at(109)
  assert.throws(() => open().snapshot(), /clock/)
  at(110)
  assert.equal(writer.reserve(next), 'blocked')
  assert.ok(writer.reconcile(first, clearance))
  const cleared = open().snapshot()
  assert.deepEqual(cleared.outstanding.map(r => r.workKey), ['review-42'])
  assert.equal(cleared.generation('42'), '1')
  assert.equal(cleared.generation('review-42'), '1')
})

test('a missing, replaced or mismatched journal cannot supply an empty desk', t => {
  const { location, file, open } = fixture(t)
  assert.equal(statSync(file).mode & 0o077, 0)
  assert.throws(() => createDesk(file, 'R'))
  assert.throws(() => openDesk({ ...location, repoId: 'wrong' }))
  const desk = open()
  renameSync(file, file + '.original')
  assert.throws(open)
  assert.throws(() => desk.snapshot())
  assert.throws(() => desk.reserve(task))
  assert.equal(existsSync(file), false)
  createDesk(file, 'R')
  assert.throws(open)
  assert.throws(() => desk.snapshot())
  assert.throws(() => desk.lookup('first'))
})

test('a failed commit saves neither the lease nor the delivery and a clock rollback cannot revive it', t => {
  const { file, open, at } = fixture(t), desk = open()
  const db = new DatabaseSync(file)
  try {
    db.exec("CREATE TRIGGER refuse BEFORE UPDATE ON desk BEGIN SELECT RAISE(ABORT,'disk unavailable'); END")
    assert.throws(() => desk.reserve(task), /disk unavailable/)
    db.exec('DROP TRIGGER refuse')
    db.exec('CREATE TRIGGER skip BEFORE UPDATE ON desk BEGIN SELECT RAISE(IGNORE); END')
    assert.throws(() => desk.reserve(task), /not saved/)
    db.exec('DROP TRIGGER skip')
  } finally { db.close() }
  assert.equal(open().lookup('first'), undefined)
  const first = open().reserve(task)
  assert.ok(typeof first === 'object')
  assert.equal(first.generation, '1')
  at(110)
  assert.deepEqual(open().reserve(task), first)
  at(109)
  assert.equal(open().lookup('first')?.live, false)
  assert.equal(open().acknowledge(first), false)
  assert.equal(open().reconcile(first, clearance), false)
})
