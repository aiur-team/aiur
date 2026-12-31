import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { inbox } from '@aiur/attention-inbox/inbox'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'

const creator = { kind: 'user', id: 'creator' }
const ask = (request_id, revision = 1) => ({
  request_id, revision, key: request_id + revision, question: 'Which layout?', options: ['compact', 'wide'],
  evidenceHash: 'shot-' + revision, responder: { user: creator.id }, blocking: false, provisionalOption: 'compact',
})

// One saved journal per project. Each coordinator has its own connection and only its current grant.
function connect(file, project, grants) {
  const db = new DatabaseSync(file, { timeout: 20_000 })
  db.exec('CREATE TABLE IF NOT EXISTS state(project TEXT PRIMARY KEY, body TEXT)')
  const load = () => {
    const saved = JSON.parse(db.prepare('SELECT body FROM state WHERE project = ?').get(project)?.body ?? '{"gaps":[]}')
    return { gaps: saved.gaps, ...Object.fromEntries(['history', 'receipts', 'notifications'].map(k => [k, new Map(saved[k])])) }
  }
  const update = change => {
    db.exec('BEGIN IMMEDIATE')
    const state = load(), result = change(state)
    db.prepare('INSERT OR REPLACE INTO state VALUES(?, ?)').run(project, JSON.stringify({ ...state,
      ...Object.fromEntries(['history', 'receipts', 'notifications'].map(k => [k, [...state[k]]])) }))
    db.exec('COMMIT')
    return result
  }
  const as = actor => ({ project, transact: (_, run) => grants.has(actor) ? update(s => run(s, actor, 1)) : 'forbidden' })
  const answer = input => answers.respond({ project, transact: (_, run) => update(s => run(s, creator)) }, { revision: 1, ...input })
  return { db, load, update, as, answer }
}

test('a second coordinator finds a changed provisional answer after the reply and the notice are lost', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-changes-')), file = join(dir, 'requests.db')
  const grants = new Set(['first', 'second']), hosts = []
  const open = project => (hosts.push(connect(file, project, grants)), hosts.at(-1))
  t.after(() => { hosts.forEach(host => host.db.close()); rmSync(dir, { recursive: true }) })
  const first = open('demo'), second = open('demo'), other = open('other')
  const changes = (host = second, query = { limit: 10 }, actor = 'second') => request.changes(host.as(actor), query)
  const quiet = project => ({ project, items: [], total: 0, coverage: { complete: true } })

  for (const id of ['same', 'layout']) assert.equal(request.open(first.as('first'), ask(id)).revision, 1)
  request.open(other.as('first'), ask('layout'))
  first.answer({ request_id: 'same', choice: 'compact', key: 'same' })
  other.answer({ request_id: 'layout', choice: 'compact', key: 'layout' })
  assert.deepEqual(changes(), quiet('demo'))
  // The answer is saved. Its reply never arrives, and the first coordinator stops with the notices unread.
  first.answer({ request_id: 'layout', choice: 'wide', key: 'layout' })
  first.update(state => state.notifications.clear())

  // Every earlier reader looks finished, for the changed answer as for the unchanged one.
  const reader = second.as('second')
  assert.deepEqual(request.list(reader, { limit: 10 }).items, [])
  assert.deepEqual(request.revisions(reader, { limit: 10 }).items, [])
  const page = read => project => {
    const { items, coverage } = read(second.as('second'), { limit: 10 })
    return { complete: coverage.complete, items: items.map(row => ({ ...row, project, object: row.request_id, open: true })) }
  }
  assert.deepEqual(inbox({ projects: ['demo'], sources: ['requests', 'revisions'], nowMs: 2, limit: 10 },
    { requests: page(request.list), revisions: page(request.revisions) }), { rows: [], gaps: [] })

  const saved = second.load(), found = changes()
  const { command } = saved.history.get('layout')[0]
  const { reference, ...item } = found.items[0]
  assert.deepEqual(item, { request_id: 'layout', revision: 1, command_id: command.command_id, evidenceHash: 'shot-1', choice: 'wide' })
  assert.deepEqual({ ...found, items: found.items.length }, { ...quiet('demo'), items: 1, total: 1 })
  assert.deepEqual(changes(first, undefined, 'first'), found)
  for (let retry = 0; retry < 2; retry++) {
    assert.equal(second.answer({ request_id: 'layout', choice: 'wide', key: 'layout' }).receipt, command.receipt)
    assert.deepEqual(changes(), found)
  }
  assert.deepEqual(second.load(), saved)

  // The other project uses the same Request ID. Only its own answer counts there.
  assert.deepEqual(changes(other), quiet('other'))
  request.open(other.as('first'), ask('layout', 2))
  other.answer({ request_id: 'layout', revision: 2, choice: 'wide', key: 'again' })
  assert.notEqual(changes(other).items[0].reference, reference)
  assert.deepEqual(changes(), found)
  grants.delete('second')
  assert.equal(changes(), 'forbidden')
  assert.deepEqual(changes(first, undefined, 'first'), found)
  grants.add('second')

  // A cut names the rest. A change that arrives behind the cursor still counts in the total.
  const more = id => {
    request.open(first.as('first'), ask(id))
    first.answer({ request_id: id, choice: 'wide', key: id })
  }
  more('zoom')
  const cut = changes(second, { limit: 1 })
  assert.deepEqual([cut.items.map(row => row.request_id), cut.next, cut.total], [['layout'], 'layout', 2])
  more('art')
  const rest = changes(second, { limit: 1, cursor: cut.next })
  assert.deepEqual([rest.items.map(row => row.request_id), rest.after, rest.next, rest.total], [['zoom'], 'layout', undefined, 3])
  assert.deepEqual(changes().items.map(row => row.request_id), ['art', 'layout', 'zoom'])

  // A replacement ends the change. The old answer stays readable as history.
  request.open(first.as('first'), ask('layout', 2))
  assert.deepEqual(changes().items.map(row => row.request_id), ['art', 'zoom'])
  assert.equal(request.read(second.as('second'), 'layout').command, undefined)
  assert.equal(request.read(second.as('second'), 'layout', 1).command.choice, 'wide')

  // An answer whose Command is lost leaves the sound row and a partial page, without naming the lost one.
  first.update(state => { delete state.history.get('art')[0].command })
  const partial = changes()
  assert.deepEqual([partial.items.map(row => row.request_id), partial.coverage], [['zoom'], { complete: false }])
})
