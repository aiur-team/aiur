import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { readExchange } from '@aiur/conversations/history'
import { TicketDetailController } from '@aiur/ticket-details/controller'
import { mountTicketDetail } from '@aiur/ticket-details/view'

// A single held journal, synthetic authorization and two independent readers. No tracker or session attachment.
const key = { project: 'game', repository: 'studio/game', ticket: '7', generation: 'first' }
const source = {
  project: key.project, repository: key.repository, ticket: JSON.stringify([key.ticket, key.generation]),
  account: 'provider', run: 'run', session: 'session', attempt: 'attempt',
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('a busy ticket restores its visible range and keeps references with the authorized rows', async t => {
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
  await checkFirstAppend()
  await checkPanel(t)
})

// The first reply arrives before the reader pages back. The host shows 60 rows, and only the granted reader says where its window starts.
async function checkFirstAppend() {
  let revision = 1
  const line = n => ({ source, position: n, recorded: 'line-' + n, role: 'assistant', excerpt: 'Reply ' + n, visibility: 'visible' })
  const rows = Array.from({ length: 120 }, (_, i) => line(i + 1))
  const journal = {
    grant: () => ({ source, revision: String(revision), grant: 'reader' }),
    load: scope => ({ scope, rows, complete: true }),
  }
  function client(scoped) {
    let notify
    const requests = []
    const controller = new TicketDetailController({
      subscribe(_, notice) { notify = notice; return () => {} },
      async read(_, signal, prior) {
        const first = prior?.('chat', 'reader', source.attempt)
        const start = rows.findIndex(row => row.visibility === 'visible' && row.recorded === first)
        const limit = start < 0 ? 60 : rows.length - start
        requests.push(limit)
        const { entries, next, gaps } = readExchange({ source, limit }, journal)
        return {
          status: 'read', key, revision, ...(scoped && { historyGrant: 'reader' }), sources: {},
          history: { chat: {
            entries: entries.map(row => ({ id: row.recorded, text: row.excerpt, attempt: source.attempt, atMs: null })),
            cursor: next ? JSON.stringify(next) : null, gap: gaps.length > 0,
          } },
        }
      },
      async earlier() { requests.push('earlier'); return { status: 'unavailable' } },
    })
    controller.open(key)
    return { controller, requests, refresh: () => notify({ status: 'changed', key, revision }) }
  }
  const plain = client(false), scoped = client(true)
  /** Exactly the rows from first through last, and a cursor to what came before them. */
  function shows({ controller: { state } }, first, last, gap) {
    const { entries, cursor, gap: gapped } = state.history.chat
    const expected = Array.from({ length: last - first + 1 }, (_, i) => ['line-' + (first + i), 'Reply ' + (first + i)])
    assert.deepEqual(entries.map(row => [row.id, row.text]), expected)
    assert.deepEqual([state.status, state.revision, JSON.parse(cursor).before, gapped], ['ready', revision, first, gap])
  }
  async function change() {
    revision++
    plain.refresh()
    scoped.refresh()
    await settle()
  }
  await settle()
  shows(plain, 61, 120, false)
  shows(scoped, 61, 120, false)
  rows.push(line(121))
  await change()
  shows(plain, 62, 121, false)
  shows(scoped, 61, 121, false)
  rows[60].visibility = 'hidden'
  await change()
  shows(plain, 62, 121, true)
  shows(scoped, 62, 121, true)
  // The number of rows in each request. Nobody asked for an earlier page.
  assert.deepEqual(plain.requests, [60, 60, 60])
  assert.deepEqual(scoped.requests, [60, 61, 60])
  plain.controller.close()
  scoped.controller.close()
}

// Use the installed dialog and its real panel lifetime. Only the DOM and the host's owners are simulated.
function hostRoot() {
  const document = {
    defaultView: { setInterval() {}, clearInterval() {} },
    createElement: () => ({
      ownerDocument: document, isConnected: true, getRootNode: () => document,
      showModal() { this.open = true }, close() { this.open = false },
      append() {}, replaceChildren() {}, setAttribute() {}, addEventListener() {}, focus() {}, remove() {},
    }),
  }
  return document.createElement('main')
}

function address({ key, revision }, grant, name, { attempt, id }) {
  return JSON.stringify([key.project, key.repository, key.ticket, key.generation, grant, revision, name, attempt, id])
}

async function checkPanel(t) {
  const root = hostRoot()
  const current = { id: 'same', attempt: 'second', atMs: 20, text: 'Keep the path' }
  const prior = { ...current, attempt: 'first' }
  const ticket = { ...current, attempt: null }
  const older = { ...current, id: 'earlier' }
  const chat = { entries: [current], cursor: 'back', gap: false }
  const transcript = session => JSON.stringify([source.account, source.run, session])
  const main = transcript('main'), side = transcript('side')
  const history = {
    [main]: chat, [side]: { ...chat, cursor: null },
    review: { entries: [prior], cursor: null, gap: false }, ticket: { entries: [ticket], cursor: null, gap: false },
  }
  const picture = { image: 'path' }, step = { step: 'draw' }
  const decision = { request: 'path', revision: 1, ratings: ['no', 'no'] }
  const revised = { ...decision, revision: 2, ratings: ['yes', 'no'] }
  // Simulate one held, authorized read. Only visible references are supplied, including for reachable earlier rows.
  function observe(key, revision, historyGrant, links) {
    const read = { status: 'read', key, observedMs: 20 }
    const sources = {
      attempt: { ...read, value: { id: 'second', worker: 'successor', outcome: 'running' } },
      holds: { ...read, value: [{ kind: 'paused', restricted: true }] }, checks: { status: 'unavailable' },
    }
    const snapshot = { status: 'read', key, revision, historyGrant, sources, history }
    const index = new Map(links.map(([name, row, ref]) => [address(snapshot, historyGrant, name, row), ref]))
    return { snapshot, index }
  }
  let held = observe(key, 4, 'reader', [
    // Only the attempt distinguishes these two links. The earlier one must not shadow the current picture.
    [main, current, picture], [main, prior, { image: 'previous path' }],
    [main, older, step], [side, current, step], ['review', prior, decision],
    ['ticket', ticket, { image: null }],
  ])
  const preview = t.mock.fn()
  let notice, opening, context, show, openDecision, page = { entries: [prior], cursor: null, gap: false }
  const dialog = mountTicketDetail(root, {
    reader: {
      subscribe(_, emit) { notice = emit; return () => { notice = undefined } },
      async read(selected) {
        if (!isDeepStrictEqual(selected, held.snapshot.key)) return { status: 'denied' }
        opening = held
        return opening.snapshot
      },
      async earlier(selected, name, asked) {
        const { revision, historyGrant } = opening.snapshot
        return { status: 'read', key: selected, revision, historyGrant, source: name, asked, ...await page }
      },
    },
    panel(panel) {
      context = panel
      const read = opening
      function reference(name, row) {
        if (panel.current() && read === held && !panel.history[name].gap)
          return read.index.get(address(panel, read.snapshot.historyGrant, name, row))
      }
      show = name => {
        const rows = panel.history[name]
        if (panel.signal.aborted || read !== held || !rows) return null
        return rows.entries.map(row => {
          const ref = reference(name, row)
          return ref ? [row.text, ref] : [row.text]
        })
      }
      openDecision = () => {
        const past = panel.history.review.entries.find(row => row.id === prior.id && row.attempt === prior.attempt)
        const ref = past && reference('review', past)
        if (ref) preview(ref)
      }
      return root.ownerDocument.createElement('article')
    },
  })
  assert.equal(dialog.open(key, root), true)
  await settle()
  assert.equal(context.detail.checks.status, 'unavailable')
  assert.equal(context.detail.holds.value[0].active, true)
  assert.deepEqual(context.target, { attempt: 'second', worker: 'successor' })
  const original = openDecision, plain = dialog.state.history
  original()
  assert.deepEqual(preview.mock.calls[0].arguments, [{ request: 'path', revision: 1, ratings: ['no', 'no'] }])
  assert.deepEqual(show(main), [['Keep the path', picture]])
  assert.deepEqual(show(side), [['Keep the path', step]])
  assert.deepEqual(show('ticket'), [['Keep the path', { image: null }]])

  async function earlier(panel) {
    const rows = await panel.loadEarlier(main)
    if (rows) panel.history[main] = rows
    return rows
  }
  const refused = await earlier(context)
  assert.deepEqual(refused, { ...chat, gap: true })
  assert.deepEqual(show(main), [['Keep the path']])
  page = { entries: [older, current], cursor: 'further', gap: false }
  await earlier(context)
  assert.deepEqual(show(main), [['Keep the path', step], ['Keep the path', picture]])
  assert.deepEqual(show('review'), [['Keep the path', decision]])

  // A late earlier page cannot repopulate a retired index, even when every row has the same words and time.
  async function replace(next) {
    const delayed = Promise.withResolvers()
    page = delayed.promise
    const previous = context, old = show, pending = earlier(previous)
    held = next
    const { key, revision } = next.snapshot
    if (!isDeepStrictEqual(key, previous.key)) dialog.open(key, root)
    else if (revision === previous.revision) dialog.refresh()
    else notice({ status: 'changed', key, revision })
    assert.equal(previous.signal.aborted, true)
    await settle()
    delayed.resolve({ entries: [older], cursor: null, gap: false })
    assert.equal(await pending, null)
    assert.equal(old(main), null)
    assert.deepEqual(context.history[main], chat)
  }
  await replace(observe(key, 5, 'reader', [['review', prior, revised]]))
  assert.deepEqual(show(main), [['Keep the path']])
  original()
  openDecision()
  assert.deepEqual(preview.mock.calls.map(call => call.arguments), [[decision], [revised]])
  await replace(observe(key, 5, 'restricted', []))
  assert.deepEqual(show('review'), [['Keep the path']])
  openDecision()
  assert.equal(preview.mock.callCount(), 2)
  const game = { ...key, project: 'other', repository: 'studio/other' }
  await replace(observe(game, 5, 'restricted', [[main, current, step]]))
  assert.deepEqual(show(main), [['Keep the path', step]])
  await replace(observe({ ...game, generation: 'reopened' }, 5, 'restricted', [[main, current, picture]]))
  assert.deepEqual(show(main), [['Keep the path', picture]])
  const disconnected = show
  notice({ status: 'lost' })
  assert.equal(context.current(), false)
  assert.deepEqual(show(main), [['Keep the path']])
  held = observe(context.key, 6, 'restricted', [[side, current, step]])
  assert.equal(dialog.refresh(), true)
  await settle()
  assert.equal(context.revision, 6)
  assert.equal(disconnected(main), null)
  assert.deepEqual(show(main), [['Keep the path']])
  assert.deepEqual(show(side), [['Keep the path', step]])
  page = { status: 'denied' }
  assert.equal(await context.loadEarlier(main), null)
  assert.deepEqual(dialog.state.history, {})
  assert.equal(show(main), null)
  dialog.dispose()

  // Roll back with a newly authorized text-only read, without the custom panel or reference index.
  const fallback = mountTicketDetail(root, { reader: {
    async read(selected) { return { status: 'read', key: selected, revision: 6, sources: {}, history } },
    async earlier() { return { status: 'denied' } },
  } })
  assert.equal(fallback.open(key, root), true)
  await settle()
  assert.deepEqual(fallback.state.history, plain)
  fallback.dispose()
}
