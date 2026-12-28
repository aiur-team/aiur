import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { read } from './cursor.ts'
import { appendFact } from './retained.ts'
import type { Filter } from './topics.ts'
import { bindEventRead, eventRead } from './eventRead.ts'

const stream = { project: 'game', origin: 'repo', topic: 'branch' }
const request = { topic: stream.topic, limit: 1 }
const denied = { ok: false, code: 'denied' }
const fact = (id: number, source = stream) => ({ ...source, eventId: String(id), digest: 'd' + id, ref: 'ref/' + id })

function journal(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => { if (db.isOpen) db.close() })
  return db
}

function append(db: DatabaseSync, first: number, last: number, keep = 100, source = stream) {
  let generation = ''
  for (let n = first; n <= last; n++) {
    const result = appendFact(fact(n, source), db, keep)
    assert.ok(typeof result === 'object')
    generation = result.streamGeneration
  }
  return generation
}

function select() {
  const selection = validateOperation(eventRead)
  assert.ok(typeof selection === 'object' && 'id' in selection)
  return selection
}

// Only the host's authority is simulated. Both clients read the retained SQLite journal.
async function client(db: DatabaseSync | 'liveOnly' | undefined, selected = stream) {
  const scope = { project: selected.project, actor: 'viewer', grant: 'current' }
  const checks: Filter[] = []
  const host = {
    origin: selected.origin, journal: db,
    allowed(caller: typeof scope, source: Filter): boolean {
      checks.push(source)
      return caller === scope && source.project === scope.project && source.origin === selected.origin && source.topic === selected.topic
    },
  }
  const binding = bindEventRead(scope, host)
  const owner = await binding.load()
  const sdk = bindOperation(select(), owner)
  async function cli(...args: string[]) {
    const out: string[] = [], err: string[] = []
    const status = await runCli({
      argv: ['event', 'read', ...args, '--json'], selected: [eventRead], validateOperation, scope,
      lookup: ref => ref === eventRead.cli.entryRef ? binding : undefined,
      stdout: { write: line => out.push(line) }, stderr: { write: line => err.push(line) },
    })
    assert.equal(out.length, 1)
    assert.deepEqual(err, [])
    return [status, JSON.parse(out[0])] as const
  }
  return { scope, host, checks, owner, sdk, cli }
}

test('CLI and SDK replay the same exclusive page without acknowledging it', async t => {
  const db = journal(t), generation = append(db, 1, 5)
  const f = await client(db)
  const before = db.prepare('SELECT total_changes()').get()
  db.exec('PRAGMA query_only=ON')
  const [status, first] = await f.cli('--topic', 'branch', '--limit', '4')
  assert.equal(status, 0)
  assert.deepEqual(first.value.events, [fact(1), fact(2), fact(3), fact(4)])
  assert.deepEqual(f.checks, [stream, stream])
  const after = first.value.next
  const [code, next] = await f.cli('--topic', 'branch', '--after', after, '--limit', '1')
  assert.equal(code, 0)
  assert.deepEqual(next, { ok: true, value: { events: [fact(5)], next: '5.' + generation } })
  assert.deepEqual(await f.sdk({ ...request, after }, f.scope), next)
  assert.deepEqual(await f.sdk({ ...request, after: next.value.next }, f.scope),
    { ok: true, value: { events: [], next: next.value.next } })
  const page = read({ ...stream, after: { streamGeneration: generation, sequence: 4 }, limit: 1 }, db, () => true)
  assert.deepEqual(page, { events: next.value.events, streamGeneration: generation, through: 5 })
  assert.deepEqual(db.prepare('SELECT total_changes()').get(), before)
})

test('retention loss requires a snapshot and a corrupt page never advances or discloses a prefix', async t => {
  const db = journal(t), generation = append(db, 1, 6)
  const f = await client(db)
  const [, before] = await f.cli('--topic', 'branch', '--limit', '6')
  append(db, 7, 11, 3)
  const [status, gap] = await f.cli('--topic', 'branch', '--after', before.value.next, '--limit', '3')
  assert.equal(status, 1)
  assert.deepEqual(gap, { ok: false, code: 'gap', oldest: 9, afterRefresh: '8.' + generation })
  const after = gap.afterRefresh
  assert.deepEqual(await f.sdk({ ...request, after }, f.scope),
    { ok: true, value: { events: [fact(9)], next: '9.' + generation } })
  db.exec("UPDATE facts SET ref='' WHERE sequence=10")
  assert.deepEqual(await f.sdk({ ...request, after, limit: 3 }, f.scope), { ok: false, code: 'corrupt' })
  db.exec("UPDATE facts SET ref='ref/10' WHERE sequence=10")
  const [, retry] = await f.cli('--topic', 'branch', '--after', after, '--limit', '3')
  assert.deepEqual(retry.value.events, [fact(9), fact(10), fact(11)])
})

test('same numbers in another source, project, topic or replacement journal never continue a cursor', async t => {
  const db = journal(t)
  append(db, 1, 12)
  const f = await client(db)
  const [, end] = await f.cli('--topic', 'branch', '--limit', '12')
  const after = end.value.next
  for (const other of [{ ...stream, origin: 'viewer' }, { ...stream, project: 'next' }, { ...stream, topic: 'pr' }, stream]) {
    const replacement = other === stream ? journal(t) : db
    const generation = append(replacement, 1, 15, 20, other)
    const c = await client(replacement, other)
    assert.deepEqual(await c.sdk({ topic: other.topic, limit: 3, after }, c.scope),
      { ok: false, code: 'gap', oldest: 1, afterRefresh: '0.' + generation })
  }
})

test('missing coverage, a live topic and storage errors are never successful empty pages', async t => {
  const db = journal(t)
  for (const entry of [undefined, 'liveOnly' as const, db]) {
    const c = await client(entry)
    assert.deepEqual(await c.sdk(request, c.scope), { ok: false, code: entry ? 'liveOnly' : 'unavailable' })
  }
  const c = await client(db)
  append(db, 1, 2)
  db.exec('BEGIN')
  assert.deepEqual(await c.sdk(request, c.scope), { ok: false, code: 'unavailable' })
  assert.ok(db.isTransaction)
})

test('revoked access hides pages, gaps and coverage without falling back to actor as origin', async t => {
  const db = journal(t)
  append(db, 1, 1, 1, { ...stream, origin: 'viewer' })
  append(db, 1, 2)
  for (const after of [undefined, '0.replaced']) {
    const f = await client(db)
    const input = after ? { ...request, after } : request
    let calls = 0
    f.host.allowed = () => ++calls === 1
    assert.deepEqual(await f.sdk(input, f.scope), denied)
    assert.equal(calls, 2)
  }
  const f = await client(db)
  assert.deepEqual(await f.sdk(request, { ...f.scope, actor: 'other' }), denied)
  assert.deepEqual(await f.sdk({ ...request, topic: 'private' }, f.scope), denied)
  f.host.origin = 'viewer'
  assert.deepEqual(await f.sdk(request, f.scope), denied)
  const missing = await client(undefined)
  missing.host.allowed = () => { throw Error('No host grant') }
  assert.deepEqual(await missing.sdk(request, missing.scope), denied)
})

test('unknown selectors, ambiguous cursors and duplicate flags cannot reach the journal', async t => {
  const db = journal(t), f = await client(db)
  const flags = ['--topic', 'branch', '--limit', '1']
  assert.equal((await f.cli('--help'))[0], 0)
  for (const field of ['--topic', '--origin', '--actor', '--project', '--limit', '--consume', '--approve']) {
    assert.equal((await f.cli(...flags, field, '1'))[0], 2)
  }
  for (const extra of [{ topic: ' ' }, { origin: 'repo' }, { actor: 'viewer' }, { project: 'game' }, { limit: 0 },
    { limit: 2.3 }, { after: '4' }, { after: '4.' }, { after: '04.id' }, { after: '1e3.g' }, { after: '-1.g' }, { after: null }]) {
    assert.equal(await f.sdk({ ...request, ...extra } as never, f.scope), 'invalidInput')
  }
  assert.equal(await f.sdk(request, f.scope, AbortSignal.abort()), 'cancelledBeforeDispatch')
  assert.deepEqual(f.checks, [])
})

test('the SDK rejects inconsistent pages, consumption claims and cursor-bearing errors', async t => {
  const f = await client(journal(t))
  const page = { events: [fact(1)], next: '1.g' }
  for (const value of [{ ...page, consumed: true }, { ...page, approved: true }, { ...page, next: 'unknown' },
    { ...page, events: [fact(1, { ...stream, origin: 'other' })] }, { ...page, events: [{ ...fact(1), body: 'hidden' }] },
    { ...page, events: [fact(1), fact(2)] }, { ...page, events: [fact(1), fact(2, { ...stream, topic: 'other' })], next: '2.g' }]) {
    const bad = bindOperation(select(), { ...f.owner, invoke: () => ({ ok: true, value }) })
    assert.equal(await bad(request, f.scope), 'invalidReply')
  }
  for (const reply of [{ ok: false, code: 'denied', next: '4.g' },
    { ok: false, code: 'gap', oldest: 4, afterRefresh: '4.g' }, { ok: false, code: 'bogus' }]) {
    const bad = bindOperation(select(), { ...f.owner, invoke: () => reply })
    assert.equal(await bad(request, f.scope), 'invalidReply')
  }
})

test('journal and grant changes during the final check hide the result', async t => {
  const db = journal(t)
  append(db, 1, 2)
  for (const change of ['journal', 'actor', 'grant']) {
    const f = await client(db)
    let calls = 0
    f.host.allowed = () => {
      if (++calls === 2) {
        if (change === 'journal') f.host.journal = undefined
        else if (change === 'actor') f.scope.actor = 'other'
        else f.scope.grant = 'later'
      }
      return true
    }
    assert.deepEqual(await f.sdk(request, f.scope), denied)
  }
})

test('a blank identity cannot make a journal readable', async t => {
  const db = journal(t)
  append(db, 1, 1)
  for (const scope of [{ project: stream.project, actor: ' ', grant: 'grant' },
    { project: stream.project, actor: 'viewer', grant: ' ' }]) {
    const entry = bindEventRead(scope, { origin: stream.origin, journal: db, allowed: () => true })
    assert.deepEqual(await bindOperation(select(), await entry.load())(request, scope), denied)
  }
})

test('oversized requests stop at the existing journal cap and can resume', async t => {
  const db = journal(t), generation = append(db, 1, 1001, 1001)
  const f = await client(db)
  const [, page] = await f.cli('--topic', 'branch', '--limit', '9999')
  assert.equal(page.value.events.length, 1000)
  assert.deepEqual(page.value.events.at(-1), fact(1000))
  assert.deepEqual(await f.sdk({ ...request, after: page.value.next }, f.scope),
    { ok: true, value: { events: [fact(1001)], next: '1001.' + generation } })
})
