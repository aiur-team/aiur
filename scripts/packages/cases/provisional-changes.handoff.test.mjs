import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { revisionCases, takeCase } from '@aiur/attention-inbox/assignment'
import { inbox } from '@aiur/attention-inbox/inbox'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'

const creator = { kind: 'user', id: 'creator' }
const ask = (request_id, revision = 1) => ({
  request_id, revision, key: request_id + revision, question: 'Which layout?', options: ['compact', 'wide'],
  evidenceHash: 'shot-' + revision, responder: { user: creator.id }, blocking: false, provisionalOption: 'compact',
})

const saves = ['history', 'receipts', 'notifications', 'routes']

// One saved journal per project. Each coordinator has its own connection and only its current grant.
function connect(file, project, grants) {
  const db = new DatabaseSync(file, { timeout: 20_000 })
  db.exec('CREATE TABLE IF NOT EXISTS state(project TEXT PRIMARY KEY, body TEXT)')
  const load = () => {
    const saved = JSON.parse(db.prepare('SELECT body FROM state WHERE project = ?').get(project)?.body ?? '{"gaps":[]}')
    return { gaps: saved.gaps, ...Object.fromEntries(saves.map(k => [k, new Map(saved[k])])) }
  }
  const update = change => {
    db.exec('BEGIN IMMEDIATE')
    const state = load(), result = change(state)
    db.prepare('INSERT OR REPLACE INTO state VALUES(?, ?)').run(project, JSON.stringify({ ...state,
      ...Object.fromEntries(saves.map(k => [k, [...state[k]]])) }))
    db.exec('COMMIT')
    return result
  }
  const as = actor => ({ project, transact: (_, run) => grants.has(actor) ? update(s => run(s, actor, 1)) : 'forbidden' })
  const answer = input => answers.respond({ project, transact: (_, run) => update(s => run(s, creator)) }, { revision: 1, ...input })
  const review = input => answers.review({ project, transact: (_, run) => update(s => run(s, creator)) }, { revision: 1, ...input })
  return { db, load, update, as, answer, review }
}

// Two coordinators share changed answers. Review work stays with its author. Both notices are lost.
function share(hosts, grants) {
  const project = 'desk', notices = [], [one, two] = hosts
  const host = { first: one, second: two, designer: two }
  let limit = 10
  const routed = { changes: id => id !== 'designer' && grants.has(id), revisions: id => id === 'designer' }
  const whole = page => typeof page === 'object' && page.coverage.complete && !page.next
  // Read the owner again inside the lock that saves the assignment. A partial or cut page decides nothing.
  const store = (actor, listed) => ({
    notify: notice => notices.push(notice.handler),
    transact: (link, run) => grants.has(actor) ? host[actor].update(state => {
      const page = listed ?? request[link.source]({ project, transact: (_, read) => read(state, actor, 1) }, { limit })
      if (!whole(page)) return 'unavailable'
      const live = page.items.find(row => row.reference === link.object)
      return run(state.routes, { actor, allowed: routed[link.source],
        current: { ...link, open: live !== undefined, revision: live?.revision ?? link.revision, author: live?.author } })
    }) : 'denied',
  })
  const work = (actor, source) => request[source](host[actor].as(actor), { limit })
  const rows = actor => inbox({ projects: [project], sources: ['changes', 'revisions'], nowMs: 2, limit: 10 }, {
    revisions: () => routed.revisions(actor) ? revisionCases(project, work(actor, 'revisions'), store(actor)) : 'forbidden',
    changes: () => {
      if (!routed.changes(actor)) return 'forbidden'
      const page = work(actor, 'changes')
      return { complete: whole(page), items: page.items.map(row =>
        ({ project, source: 'changes', object: row.reference, revision: row.revision, open: true, createdMs: null })) }
    },
  })
  const shown = (source, { reference, revision }) =>
    ({ rows: [{ link: { project, source, object: reference, revision }, ageMs: null }], gaps: [] })
  const take = (actor, { link }, key = actor, listed) => takeCase({ link, key }, store(actor, listed))

  request.open(one.as('designer'), ask('grid'))
  const mocks = { ...ask('mocks'), options: [], provisionalOption: undefined, blocking: true,
    review: { mode: 'multiple', cards: [{ id: 'a', label: 'A' }] }, requiredEffect: { step: 'mock', reason: 'Choose' } }
  request.open(one.as('designer'), mocks)
  const { optionsHash } = request.read(one.as('designer'), 'mocks')
  one.answer({ request_id: 'grid', choice: 'wide', key: 'grid' })
  one.review({ request_id: 'mocks', key: 'mocks', optionsHash, review: { likes: [], dislikes: [], notes: 'Bigger map', reviewAgain: true } })
  assert.equal(one.load().notifications.size, 4)
  one.update(state => state.notifications.clear())

  // Each coordinator sees the one changed answer. Only the author sees the review.
  const listed = work('first', 'changes'), [grid] = listed.items, [mock] = work('designer', 'revisions').items
  const seen = shown('changes', grid), [old] = seen.rows, review = shown('revisions', mock)
  for (let read = 0; read < 2; read++) {
    for (const actor of ['first', 'second']) assert.deepEqual(rows(actor), seen)
    assert.deepEqual(rows('designer'), review)
  }
  const taken = take('first', old)
  assert.equal(taken.handler, 'first')
  assert.equal(take('second', old), 'taken')
  assert.deepEqual(take('first', old), taken)
  assert.deepEqual([take('designer', old), take('first', review.rows[0])], ['denied', 'denied'])
  assert.equal(take('designer', review.rows[0]).handler, 'designer')
  // An assignment hides and finishes nothing. Both coordinators still see the row.
  for (const actor of ['first', 'second']) assert.deepEqual(rows(actor), seen)

  // A new question ends the old case, also for its holder. A different answer is a new case for either of them.
  request.open(one.as('designer'), { ...ask('grid', 2), options: ['compact', 'wide', 'none'] })
  assert.deepEqual(rows('second'), { rows: [], gaps: [] })
  assert.deepEqual([take('first', old), take('second', old)], ['stale', 'stale'])
  one.answer({ request_id: 'grid', revision: 2, choice: 'none', key: 'grid-2' })
  const [next] = work('second', 'changes').items
  assert.notEqual(next.reference, grid.reference)
  for (const actor of ['first', 'second']) assert.deepEqual(rows(actor), shown('changes', next))
  const [fresh] = shown('changes', next).rows
  assert.equal(take('second', fresh).handler, 'second')
  assert.deepEqual([take('first', fresh), take('first', old)], ['taken', 'stale'])
  assert.deepEqual(notices, ['first', 'designer', 'second'])

  // Control: a host that trusts the list it read earlier confirms the replaced answer.
  assert.deepEqual(take('first', old, 'first', listed), taken)

  // Without the holder's access or a whole page, nobody gets a new assignment.
  grants.delete('second')
  assert.deepEqual([take('second', fresh), rows('second'), take('first', fresh)], ['denied', 'denied', 'taken'])
  grants.add('second')
  const held = () => {
    assert.equal(take('second', fresh), 'unavailable')
    assert.deepEqual(rows('second').gaps, [{ kind: 'source', project, source: 'changes' }])
  }
  request.open(one.as('designer'), ask('lost'))
  one.answer({ request_id: 'lost', choice: 'wide', key: 'lost' })
  limit = 1
  held()
  limit = 10
  assert.equal(take('second', fresh).handler, 'second')
  one.update(state => { delete state.history.get('lost')[0].command })
  held()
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

  // Act only while an uncut, complete page and the latest question both show the same answer.
  const current = item => {
    const page = changes(second, { limit: 10 }), now = request.read(second.as('second'), item.request_id)
    return page.coverage.complete && !page.next && page.items.some(row => row.reference === item.reference) &&
      now.revision === item.revision && now.evidenceHash === item.evidenceHash &&
      now.command?.command_id === item.command_id && now.command.choice === item.choice
  }
  assert.equal(current(found.items[0]), true)

  // Between two pages the first item is replaced and another arrives behind the cursor. The count still agrees.
  const more = id => {
    request.open(first.as('first'), ask(id))
    first.answer({ request_id: id, choice: 'wide', key: id })
  }
  const ids = page => page.items.map(row => row.request_id)
  more('zoom')
  const cut = changes(second, { limit: 1 })
  assert.deepEqual([ids(cut), cut.next, cut.total], [['layout'], 'layout', 2])
  request.open(first.as('first'), ask('layout', 2))
  more('art')
  const rest = changes(second, { limit: 1, cursor: cut.next })
  assert.deepEqual([ids(rest), rest.after, rest.next, rest.total], [['zoom'], 'layout', undefined, 2])
  const whole = changes(second, { limit: 10 })
  assert.deepEqual([ids(whole), whole.after, whole.next, whole.coverage], [['art', 'zoom'], undefined, undefined, { complete: true }])

  // The old answer stays readable as history, but it is no longer work to do.
  assert.equal(request.read(second.as('second'), 'layout', 1).command.choice, 'wide')
  assert.equal(request.read(second.as('second'), 'layout').command, undefined)
  assert.deepEqual([current(cut.items[0]), current(rest.items[0])], [false, true])

  // An answer whose Command is lost leaves the sound row and a partial page, without naming the lost one.
  first.update(state => { delete state.history.get('art')[0].command })
  const partial = changes()
  assert.deepEqual([partial.items.map(row => row.request_id), partial.coverage], [['zoom'], { complete: false }])

  grants.add('designer')
  share([open('desk'), open('desk')], grants)
})
