import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { readExchange } from '@aiur/conversations/history'
import { TicketDetailController } from '@aiur/ticket-details/controller'

// A single held journal, synthetic authorization and two independent readers. No tracker or session attachment.
const key = { project: 'game', repository: 'studio/game', ticket: '7', generation: 'first' }
const source = {
  project: key.project, repository: key.repository, ticket: JSON.stringify([key.ticket, key.generation]),
  account: 'provider', run: 'run', session: 'session', attempt: 'attempt',
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('a busy ticket can reopen the visible range from current Conversations rows in one refresh', async () => {
  let revision = 3, grant = 'reader-1', loads = 0
  const rows = Array.from({ length: 256 }, (_, n) => ({
    source, position: n, recorded: 'line-' + n, role: 'assistant', excerpt: 'Version one ' + n, visibility: 'visible',
  }))
  const journal = {
    grant: () => grant ? { source, revision: String(revision), grant } : undefined,
    load(scope) { loads++; return { scope, rows, complete: true } },
  }

  function client(scoped) {
    let notify, windowSize = 1
    const calls = [], gappedPages = []
    function exchange(limit, before, anchor) {
      calls.push([revision, limit])
      const page = readExchange({ source, limit, before }, journal)
      if (typeof page === 'string') return { status: page === 'denied' ? 'denied' : 'stale' }
      return {
        status: 'read', key, revision, ...(scoped && { historyGrant: page.scope.grant }),
        entries: page.entries.map(row => ({ id: row.recorded, text: row.excerpt, attempt: source.attempt, atMs: null })),
        cursor: page.next ? JSON.stringify(page.next) : null,
        gap: page.gaps.length > 0 || (anchor !== undefined && !page.entries.some(row => row.recorded === anchor)),
      }
    }
    const controller = new TicketDetailController({
      subscribe(_, notice) { notify = notice; return () => { notify = undefined } },
      async read(selected, signal, prior) {
        if (signal.aborted || !isDeepStrictEqual(selected, key)) return { status: 'denied' }
        const scope = journal.grant()
        const anchor = scope && prior?.('chat', scope.grant, scope.source.attempt)
        const start = anchor === undefined ? -1 : rows.findIndex(row => row.visibility === 'visible' && row.recorded === anchor)
        const limit = start < 0 ? windowSize : Math.min(200, rows.length - start)
        windowSize = 1
        const page = exchange(limit, undefined, anchor)
        if (page.status !== 'read') return page
        const { entries, cursor, gap, ...head } = page
        return { ...head, sources: {}, history: { chat: { entries, cursor, gap } } }
      },
      async earlier(selected, name, cursor, signal) {
        if (signal.aborted || name !== 'chat' || !isDeepStrictEqual(selected, key)) return { status: 'denied' }
        const page = exchange(1, JSON.parse(cursor))
        if (page.gap) gappedPages.push(page.entries.map(row => row.id))
        return { ...page, source: name, asked: cursor }
      },
    })
    controller.open(key)
    return { controller, calls, gappedPages, chat: () => controller.state.history.chat,
      reload() { windowSize = 3; return controller.reconnect() },
      refresh: () => notify({ status: 'changed', key, revision }) }
  }

  const plain = client(false), scoped = client(true)
  await settle()
  for (const viewer of [plain, scoped]) {
    assert.equal(await viewer.controller.loadEarlier('chat'), true)
    assert.deepEqual(viewer.chat().entries.map(row => row.id), ['line-254', 'line-255'])
  }
  const expired = JSON.parse(scoped.chat().cursor)
  revision = 4
  for (let i = 0; i < 10; i++) { plain.refresh(); scoped.refresh() }
  await settle()
  assert.equal(plain.chat().entries.length, 1)
  assert.deepEqual(scoped.chat().entries.map(row => row.id), ['line-254', 'line-255'])
  assert.deepEqual(plain.calls, [[3, 1], [3, 1], [4, 1]])
  assert.deepEqual(scoped.calls, [[3, 1], [3, 1], [4, 2]])
  assert.equal(readExchange({ source, limit: 1, before: expired }, journal), 'staleCursor')
  assert.equal(loads, 6)
  plain.controller.close()

  revision = 5
  rows[254].excerpt = 'Correction'
  rows.push({ ...rows[255], position: 256, recorded: 'line-256', excerpt: 'New reply' })
  scoped.refresh()
  await settle()
  assert.deepEqual(scoped.chat().entries.map(row => row.text), ['Correction', 'Version one 255', 'New reply'])
  revision = 6
  rows[254].visibility = 'hidden'
  scoped.refresh()
  await settle()
  assert.equal(scoped.chat().gap, true)
  assert.equal(await scoped.controller.loadEarlier('chat'), false)
  assert.deepEqual(scoped.gappedPages, [['line-255']])
  assert.deepEqual(scoped.chat().entries.map(row => row.id), ['line-256'])
  assert.equal(scoped.reload(), true)
  await settle()
  assert.deepEqual(scoped.calls.slice(-3), [[6, 1], [6, 1], [6, 3]])
  assert.deepEqual(scoped.chat().entries.map(row => row.id), ['line-253', 'line-255', 'line-256'])
  assert.equal(scoped.chat().gap, true)
  assert.doesNotMatch(JSON.stringify(scoped.chat()), /Correction|Version one 254|line-254/)
  revision = 7
  grant = undefined
  scoped.refresh()
  await settle()
  assert.equal(scoped.controller.state.status, 'denied')
  assert.equal(scoped.chat(), undefined)
  assert.equal(scoped.controller.reconnect(), false)
  assert.equal(loads, 10)
  scoped.controller.close()
})
