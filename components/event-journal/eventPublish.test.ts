import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { read } from './cursor.ts'
import { eventRead } from './eventRead.ts'
import { appendFact } from './retained.ts'
import { bindEventPublish, eventPublish, type ProjectPublication } from './eventPublish.ts'

const input = { key: 'e7', topic: 'build.ready', ref: 'build/7', digest: 'sha256:X' }
const stream = { project: 'game', origin: 'project:releases', topic: input.topic }
const fact = { ...stream, eventId: 'release-7', ref: input.ref, digest: input.digest }
const body = JSON.stringify({ ref: input.ref, digest: input.digest })
const flags = ['--topic', input.topic, '--key', input.key, '--stdin']
const denied = { ok: false, code: 'denied' }, conflict = { ok: false, code: 'conflict' }
const unavailable = { ok: false, code: 'unavailable' }
const uncertain = { ok: false, code: 'uncertain', key: input.key }

function journal(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'event-emit-'))
  const connections: DatabaseSync[] = []
  t.after(() => {
    for (const db of connections) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return () => {
    const db = new DatabaseSync(join(dir, 'journal.db'))
    connections.push(db)
    return db
  }
}

async function client(db: DatabaseSync | 'liveOnly' | undefined, mode: ProjectPublication['mode'] = 'first') {
  const scope = { project: 'game', actor: 'worker', grant: 'publish', run: 'run-4', attempt: 'A' }
  const permit: ProjectPublication = { ...scope, ...fact, key: input.key, revision: 'access-1', mode }
  const counters = { lookups: 0, reads: 0, checks: 0 }
  const host = {
    journal: db, keep: 1,
    authorize(subject: typeof scope, key: string): ProjectPublication | 'unknown' | undefined {
      counters.checks++
      return subject === scope && key === permit.key ? permit : undefined
    },
  }
  const selection = validateOperation(eventPublish)
  assert.ok(typeof selection === 'object' && 'id' in selection)
  const binding = bindEventPublish(scope, host)
  const owner = await binding.load(), sdk = bindOperation(selection, owner)
  async function cli(args = flags, stdin = body, afterRead?: () => void) {
    const replies: string[] = []
    const status = await runCli({
      argv: ['event', 'emit', ...args, '--json'], selected: [eventRead, eventPublish], validateOperation, scope,
      lookup(ref) {
        counters.lookups++
        return ref === eventPublish.cli.entryRef ? binding : undefined
      },
      read(source) {
        counters.reads++
        assert.deepEqual(source, { kind: 'stdin' })
        if (Buffer.byteLength(stdin) > 4096) throw Error('oversized private stream')
        afterRead?.()
        return stdin
      },
      stdout: { write: line => replies.push(line) }, stderr: { write: assert.fail },
    })
    assert.equal(replies.length, 1)
    return [status, JSON.parse(replies[0])] as const
  }
  return { scope, permit, host, counters, owner, cli, sdk }
}

test('a selected CLI fact survives reopening and an SDK repeat resolves the same receipt', async t => {
  const connect = journal(t), db = connect()
  const c = await client(db)
  const [status, help] = await c.cli(['--help'])
  assert.equal(status, 0)
  assert.equal(help.value[0].operation, 'event.publish')
  assert.deepEqual(help.value[0].sources, ['stdin'])
  assert.deepEqual(c.counters, { checks: 0, reads: 0, lookups: 0 })
  const [exit, result] = await c.cli()
  assert.equal(exit, 0)
  const { streamGeneration } = result.value
  assert.ok(streamGeneration)
  assert.deepEqual(result, { ok: true, value: { streamGeneration, sequence: 1, duplicate: false } })
  assert.deepEqual(read({ ...stream, limit: 10, after: null }, db, () => true),
    { streamGeneration, through: 1, events: [fact] })
  db.close()
  const reopened = connect()
  reopened.exec('PRAGMA query_only=ON')
  const replay = await client(reopened, 'lookup')
  const original = { ok: true, value: { streamGeneration, sequence: 1, duplicate: true } }
  assert.deepEqual(await replay.sdk(input, replay.scope), original)
  assert.deepEqual(await replay.cli(), [0, original])
  assert.deepEqual(await replay.cli([...flags, '--key', input.key]), [2, { ok: false, code: 'usage' }])
  assert.equal(reopened.prepare('SELECT total_changes() AS n').get()?.n, 0)
})

test('losing a commit reply can recover the same key but cannot reinsert an evicted fact', async t => {
  const connect = journal(t), db = connect()
  const commit = db.exec.bind(db)
  db.exec = sql => {
    commit(sql)
    if (sql === 'COMMIT') throw Error('private failure after commit')
  }
  const c = await client(db)
  assert.deepEqual(await c.cli(), [1, uncertain])
  assert.equal(db.prepare('SELECT count(*) AS n FROM facts').get()?.n, 1)
  db.close()
  const reopened = connect(), again = await client(reopened, 'lookup')
  const [exit, replay] = await again.cli()
  assert.equal(exit, 0)
  assert.deepEqual([replay.value.sequence, replay.value.duplicate], [1, true])
  appendFact({ ...fact, eventId: 'next' }, reopened, 1)
  assert.deepEqual(await again.sdk(input, again.scope), uncertain)
  assert.deepEqual(await again.cli(), [1, uncertain])
  assert.equal(reopened.prepare('SELECT last FROM streams').get()?.last, 2)
  assert.equal(reopened.prepare('SELECT event FROM facts').get()?.event, 'next')
})

test('topic, body and sender cannot replace an approved project fact', async t => {
  const db = journal(t)(), c = await client(db)
  assert.deepEqual(await c.cli(flags, JSON.stringify({ digest: 'other', ref: input.ref })), [1, conflict])
  assert.deepEqual(await c.sdk({ ...input, ref: 'other' }, c.scope), conflict)
  assert.deepEqual(await c.sdk({ ...input, key: 'new' }, c.scope), denied)
  assert.deepEqual(await c.sdk({ ...input, topic: 'project.other' }, c.scope), denied)
  for (const topic of ['github.push', 'merge.ready', 'system.started', 'approval.granted', 'branch']) {
    Object.assign(c.permit, { topic })
    assert.deepEqual(await c.sdk({ ...input, topic }, c.scope), denied)
  }
  for (const origin of ['github', 'system', 'agent', 'project:', 'project:\u0000']) {
    Object.assign(c.permit, { topic: input.topic, origin })
    assert.deepEqual(await c.cli(), [1, denied])
  }
  Object.assign(c.permit, stream)
  assert.deepEqual(await c.sdk(input, { ...c.scope }), denied)
  for (const k of ['actor', 'grant', 'run', 'attempt', 'project', 'key']) {
    const other = await client(db)
    Object.assign(other.permit, { [k]: 'other' })
    assert.deepEqual(await other.cli(), [1, denied], k)
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n, 0)
})

test('unexpected payload, duplicate options and raw authority fields never reach the grant', async t => {
  const db = journal(t)(), c = await client(db)
  const usage = [2, { ok: false, code: 'usage' }]
  for (const args of [flags.slice(0, -1), [...flags, '--topic', 'github.push'], [...flags, '--file', 'path']])
    assert.deepEqual(await c.cli(args), usage)
  assert.equal(c.counters.reads, 0)
  for (const key of ['actor', 'project', 'grant', 'origin', 'eventId', 'topic', 'key', 'retain', 'action', 'command']) {
    const forged = { ref: input.ref, digest: input.digest, [key]: 'private' }
    assert.deepEqual(await c.cli(flags, JSON.stringify(forged)), usage)
    assert.deepEqual(await c.cli([...flags, '--' + key, 'private']), usage)
  }
  for (const text of ['[]', '{}', '[', '{"ref":"7","digest":7}']) assert.deepEqual(await c.cli(flags, text), usage)
  assert.deepEqual(await c.cli(flags, ' '.repeat(4097)), [1, unavailable])
  for (const digest of [' ', '\ud800', 'd\u0000other', '😀'.repeat(1100)])
    assert.equal(await c.sdk({ ...input, digest }, c.scope), 'invalidInput')
  assert.throws(() => c.owner.parseIn({ ...input, retain: false }))
  assert.throws(() => c.owner.parseOut({ ...uncertain, ref: 'private' }))
  assert.throws(() => c.owner.parseOut({ ok: true, value: { sequence: 1, duplicate: false } }))
  assert.equal(c.counters.checks, 0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n, 0)
})

test('slot and journal changes during stdin or the SQLite transaction roll back the exact attempt', async t => {
  const connect = journal(t), db = connect()
  for (const field of ['project', 'actor', 'grant', 'run', 'attempt', 'key', 'eventId', 'topic', 'origin',
    'ref', 'digest', 'revision', 'mode', 'journal', 'keep']) {
    const c = await client(db)
    const authorize = c.host.authorize
    let checked = false
    c.host.authorize = (scope, key) => {
      if (db.isTransaction) {
        checked = true
        if (field === 'journal') c.host.journal = connect()
        else if (field === 'keep') c.host.keep++
        else Object.assign(c.permit, { [field]: 'other' })
      }
      return authorize(scope, key)
    }
    assert.deepEqual(await c.cli(), [1, denied], field)
    assert.equal(checked, true, field)
    assert.equal(db.isTransaction, false)
  }
  const c = await client(db)
  assert.deepEqual(await c.cli(flags, body, () => { c.scope.attempt = 'next' }), [1, denied])
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n, 0)
})

test('a live feed, unknown intent or missing evidence grants no substitute route', async t => {
  for (const db of [undefined, 'liveOnly'] as const) {
    const c = await client(db)
    assert.deepEqual(await c.cli(), [1, db === 'liveOnly' ? { ok: false, code: 'liveOnly' } : unavailable])
  }
  const db = journal(t)()
  const c = await client(db)
  c.host.authorize = () => 'unknown'
  assert.deepEqual(await c.cli(), [1, uncertain])
  c.host.authorize = () => undefined
  assert.deepEqual(await c.cli(), [1, denied])
  const missing = await client(db, 'lookup')
  assert.deepEqual(await missing.cli(), [1, uncertain])
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n, 0)
  appendFact({ ...fact, ref: 'other' }, db, 1)
  assert.deepEqual(await missing.cli(), [1, conflict])
  assert.deepEqual(await (await client(db)).cli(), [1, conflict])
})

test('an interrupted publisher cannot disclose the committed position after losing access', async t => {
  const db = journal(t)(), c = await client(db)
  const commit = db.exec.bind(db)
  db.exec = sql => {
    commit(sql)
    if (sql === 'COMMIT') c.host.authorize = () => undefined
  }
  assert.deepEqual(await c.sdk(input, c.scope), uncertain)
  assert.equal(db.prepare('SELECT last FROM streams').get()?.last, 1)
  assert.deepEqual(await c.cli(), [1, denied])
  const replay = await client(db, 'lookup')
  const authorize = replay.host.authorize
  replay.host.authorize = (subject, key) => replay.counters.checks ? undefined : authorize(subject, key)
  assert.deepEqual(await replay.cli(), [1, denied])
  assert.equal(db.prepare('SELECT last FROM streams').get()?.last, 1)
})

test('an approved project topic can use its own publisher without leaking a fact or running a command', async t => {
  const db = journal(t)(), c = await client(db)
  const topic = 'project.assets.indexed'
  Object.assign(c.permit, { topic })
  const call = { ...input, topic }
  const abort = new AbortController()
  abort.abort()
  assert.equal(await c.sdk(call, c.scope, abort.signal), 'cancelledBeforeDispatch')
  assert.equal(c.counters.checks, 0)
  const result = await c.sdk(call, c.scope)
  assert.ok(typeof result === 'object' && result.ok)
  assert.deepEqual(result, {
    ok: true, value: { streamGeneration: result.value.streamGeneration, sequence: 1, duplicate: false },
  })
  const page = read({ ...stream, topic, limit: 1, after: null }, db, () => true)
  assert.ok(typeof page === 'object' && 'events' in page)
  assert.deepEqual(page.events, [{ ...fact, topic }])
  assert.deepEqual(await c.cli(['--stdin'], JSON.stringify(call)),
    [0, { ok: true, value: { ...result.value, duplicate: true } }])
  assert.equal(db.prepare('SELECT count(*) AS n FROM facts').get()?.n, 1)
})
