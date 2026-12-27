// A saved plan in a mock board. The planner runs first and hands over JSON. The viewer runs alone, without the planner or Node.
// The board, its size and the saved files are simulated. No browser, tracker or network is used.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { analyzeOrder } from '../planner/analyzeOrder.ts'
import { readOrder } from '../planner/readOrder.ts'
import type { AnnotatedOrder, projectScope } from '../renderer/scope.ts'

type View = Extract<ReturnType<typeof projectScope>, { revision: string }>
/** What the current reader may see. It is asked again for each reply and each click. */
export type Reader = { feature: string, tickets: readonly string[], gates: readonly string[] }
export type Board = { width: number, html: string }
/** Returns the saved plan as text. The board cannot write through this. */
export type Saved = { load(): Promise<string> }

const kinds = new Set(['depends_on', 'gates', 'contains', 'serializes_with', 'suggested_after'])
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/**
 * Show a saved plan and keep the place of the reader while newer plans arrive.
 * @param project - The projection of the installed viewer. It can be older than the program that saved the plan.
 */
export function reviewSavedOrder(board: Board, saved: Saved, reader: () => Reader, project: typeof projectScope) {
  let plan: AnnotatedOrder | undefined, trail: string[] = [], notice = '', asked = 0, shown = 0

  function read(next: AnnotatedOrder, selected?: string) {
    const { feature, tickets, gates } = reader()
    return project(next, { revision: next.order.revision, feature, selected, readable: { tickets, gates } })
  }
  function render() {
    const view = plan && read(plan, trail.at(-1))
    if (view === 'staleScope') { plan = undefined; trail = []; notice = 'This feature is not available' }
    const alert = notice && '<p role="alert">' + escape(notice) + '</p>'
    board.html = typeof view === 'object' ? alert + page(view, plan!, reader(), board.width) : alert
  }
  /** Go back over tickets that a newer plan or grant removed. */
  function settle() {
    if (plan) trail = trail.filter(id => { const view = read(plan!, id); return typeof view === 'object' && view.selected === id })
    render()
  }
  function accept(text: string) {
    try {
      const next = JSON.parse(text) as AnnotatedOrder, view = read(next)
      const old = plan ? '. Revision ' + plan.order.revision + ' is shown and is not current' : ''
      if (view === 'unsupportedMajor') notice = 'Unsupported version ' + String(next.major) + old
      // An edge that this viewer does not know can be a condition. Without it the waves would look complete.
      else if (next.order.edges.some(({ kind }) => !kinds.has(kind))) notice = 'Unsupported edge' + old
      else {
        // The projection does not check this part. A plan that cannot be drawn must not replace a good one.
        if (!next.analysis.criticalPath.every(id => typeof id === 'string')) throw new TypeError('Invalid longest chain')
        if (typeof view === 'object') page(view, next, reader(), board.width)
        plan = next
        notice = ''
      }
    } catch { notice = 'The saved plan cannot be read' + (plan ? '. Revision ' + plan.order.revision + ' is shown and is not current' : '') }
    settle()
  }
  return {
    async refresh() {
      const mine = ++asked, text = await saved.load().catch(() => '')
      // A revision has no order of its own, so the later question wins.
      if (mine < shown) return
      shown = mine
      accept(text)
    },
    /** Select a ticket that is visible now. The earlier one stays for `back`. */
    open(id: string) { trail.push(id); settle() },
    back() { trail.pop(); settle() },
    resize(width: number) { board.width = width; settle() },
  }
}

function page(view: View, { analysis }: AnnotatedOrder, { tickets: readable }: Reader, width: number) {
  const compact = width < 600, waves = [...view.tickets].sort((a, b) => a.wave! - b.wave!)
  const name = (id: string) => escape(view.tickets.find(ticket => ticket.id === id)?.title ?? id)
  const path = analysis.criticalPath.filter(id => readable.includes(id))
  const rows = waves.map(({ id, title, url, wave, external }) => '<li data-id="' + escape(id) + '"' + (view.selected === id ? ' aria-current="true" style="outline: 2px solid"' : '') + '>' +
    (/^https:\/\//.test(url) ? '<a href="' + escape(url) + '">' + escape(title) + '</a>' : escape(title)) + ' · wave ' + (wave! + 1) + (external ? ' · other feature' : '') + (view.selected === id ? ' · selected' : '') +
    view.holds.filter(hold => hold.ticket === id).map(hold => '<br><span data-hold="' + escape('on' in hold ? hold.on : 'restricted') + '">' + ('on' in hold ? 'Waits for ' + name(hold.on) : 'Waits for something you cannot see') + '</span>').join('') + '</li>')
  // The columns are an addition for wide boards. The list is always there.
  const columns = compact ? '' : '<div role="img" aria-label="Waves" style="display: flex; gap: 1rem">' +
    [...new Set(waves.map(({ wave }) => wave))].map(wave => '<div>' + waves.filter(ticket => ticket.wave === wave).map(({ title }) => escape(title)).join('<br>') + '</div>').join('') + '</div>'
  return '<section data-revision="' + escape(view.revision) + '" data-layout="' + (compact ? 'compact' : 'wide') + '" style="max-width: 100%; overflow-wrap: anywhere">' + columns +
    '<p data-path="' + escape(JSON.stringify(path)) + '">Longest chain: ' + path.map(name).join(' → ') + (path.length < analysis.criticalPath.length ? ' · some parts are not shown' : '') + '</p>' +
    (view.complete ? '' : '<p role="status">Some related work is not shown</p>') + '<ol style="list-style: none; padding: 4px">' + rows.join('') + '</ol></section>'
}

const base = { feature: 'F', tickets: ['E', 'F', 'G', 'D', 'A', 'B'], gates: ['design'] }
const edges = [['contains', 'E', 'F'], ['contains', 'E', 'G'], ['contains', 'F', 'D'], ['contains', 'G', 'A'], ['depends_on', 'D', 'A'], ['depends_on', 'A', 'B'], ['gates', 'D', 'design']]
/** The planner saves its plan as text. This is all that the viewer ever gets from it. */
function save(revision: string, without: readonly string[] = [], change: object = {}) {
  const tickets = base.tickets.filter(id => !without.includes(id)).map(id => ({ id, title: 'Ticket ' + id, url: 'https://example.test/' + id }))
  const raw = { revision, tickets, gates: [{ key: 'design' }], edges: edges.filter(([, from, to]) => !without.includes(from) && !without.includes(to)).map(([kind, from, to]) => ({ kind, from, to })) }
  const order = readOrder(raw)
  assert.ok(order.ok)
  const analysis = analyzeOrder(order.value)
  assert.ok(analysis.ok)
  return JSON.stringify({ major: 1, order: { ...order.value, tickets }, analysis, ...change })
}
/** The viewer in an empty context. An import of the planner, or any use of Node, would fail here. */
const packed: typeof projectScope = runInNewContext(stripTypeScriptTypes(readFileSync(new URL('../renderer/scope.ts', import.meta.url), 'utf8')).replace('export function', 'function') + '\nprojectScope')
function open(width = 390) {
  const board = { width, html: '' }, replies: PromiseWithResolvers<string>[] = [], used: string[] = [], reader = { now: base as Reader }
  // The tracker client of the host. The board only ever gets this one object, and each use is recorded.
  const tracker = { load() { const next = Promise.withResolvers<string>(); replies.push(next); return next.promise }, write() {}, select() {} }
  const saved = new Proxy(tracker, { get(target, name) { used.push(String(name)); return Reflect.get(target, name) } })
  const view = reviewSavedOrder(board, saved, () => reader.now, packed)
  /** Ask for a plan and answer at once. */
  async function show(text: string) { const done = view.refresh(); replies.at(-1)!.resolve(text); await done }
  return { board, replies, used, reader, view, show }
}
const ids = (html: string, name = 'data-id') => [...html.matchAll(new RegExp(name + '="([^"]*)"', 'g'))].map(match => match[1])
const selected = (html: string) => /data-id="([^"]*)" aria-current="true"/.exec(html)?.[1] ?? null

test('a newer plan without D clears the selection, and the late older reply does not bring it back', async () => {
  const { board, replies, used, view, show } = open()
  await show(save('r7'))
  view.open('D')
  assert.equal(selected(board.html), 'D')
  view.open('A')
  assert.equal(selected(board.html), 'A')
  view.back()
  assert.equal(selected(board.html), 'D')
  const old = view.refresh(), next = view.refresh()
  replies[2].resolve(save('r9', ['D']))
  await next
  const after = board.html
  assert.deepEqual([ids(after, 'data-revision'), selected(after), ids(after)], [['r9'], null, ['F']])
  replies[1].resolve(save('r8'))
  await old
  assert.equal(board.html, after)
  // D is gone from the way back, too.
  view.back()
  assert.equal(selected(board.html), null)
  // Three reads, and nothing else was used.
  assert.deepEqual(used, ['load', 'load', 'load'])
})

test('back after an opened blocker passes over a ticket that was removed', async () => {
  const { board, view, show } = open()
  await show(save('r7'))
  for (const id of ['F', 'D', 'A']) view.open(id)
  await show(save('r8', ['D']))
  // Without D nothing links A to this feature.
  assert.equal(selected(board.html), 'F')
  view.open('missing')
  assert.equal(selected(board.html), 'F')
  view.back()
  assert.equal(selected(board.html), null)
})

test('the compact view shows the selection and every ticket, and the columns are only an addition', async () => {
  const { board, view, show, used } = open()
  await show(save('r7'))
  view.open('D')
  const compact = board.html
  assert.deepEqual([ids(compact, 'data-layout'), ids(compact), selected(compact)], [['compact'], ['F', 'A', 'D'], 'D'])
  assert.match(compact, /Ticket D<\/a> · wave 3 · selected<br><span data-hold="A">Waits for Ticket A</)
  assert.match(compact, /Ticket A<\/a> · wave 2 · other feature</)
  assert.doesNotMatch(compact, /aria-label="Waves"/)
  view.resize(1200)
  assert.deepEqual([ids(board.html, 'data-layout'), ids(board.html), selected(board.html)], [['wide'], ids(compact), 'D'])
  assert.match(board.html, /aria-label="Waves"[^>]*><div>Ticket F<\/div><div>Ticket A<\/div><div>Ticket D<\/div>/)
  view.resize(390)
  assert.equal(board.html, compact)
  assert.deepEqual(used, ['load'])
})

test('an unsupported plan shows no wave as current, first or later', async () => {
  // This newer format has a new required edge. The older viewer must not drop it in silence.
  const required = { kind: 'requires_review', from: 'D', to: 'B' }, r8 = JSON.parse(save('r8')), changed = { order: { ...r8.order, edges: [...r8.order.edges, required] } }
  for (const [text, words] of [[save('r8', [], { ...changed, major: 2 }), 'Unsupported version 2'], [save('r8', [], changed), 'Unsupported edge'], ['{', 'The saved plan cannot be read'], ['null', 'The saved plan cannot be read'],
    ...[undefined, null, 'D', [7]].map(criticalPath => [save('r8', [], { analysis: { ...r8.analysis, criticalPath } }), 'The saved plan cannot be read'])]) {
    const { board, view, show } = open()
    await show(text)
    assert.equal(board.html, '<p role="alert">' + words + '</p>')
    await show(save('r7'))
    assert.doesNotMatch(board.html, /role="alert"/)
    view.open('D')
    const before = board.html
    await show(text)
    assert.equal(board.html, '<p role="alert">' + words + '. Revision r7 is shown and is not current</p>' + before)
  }
})

test('the saved plan opens offline with the same revision, longest chain and blockers as the headless reader', async () => {
  const text = save('r7'), { order } = JSON.parse(text), headless = analyzeOrder(order)
  assert.ok(headless.ok)
  const { board, view, replies, show } = open()
  await show(text)
  const holds = headless.holds.filter(({ ticket }) => ticket === 'D').map(({ on }) => on)
  const page = () => [ids(board.html, 'data-revision')[0], JSON.parse(ids(board.html, 'data-path')[0].replaceAll('&quot;', '"')), ids(board.html, 'data-hold')]
  assert.deepEqual([headless.criticalPath, holds], [['B', 'A', 'D'], ['A', 'design']])
  assert.deepEqual(page(), [headless.revision, headless.criticalPath, holds])
  // The connection is gone. The plan stays, but nobody calls it current.
  const lost = view.refresh()
  replies.at(-1)!.reject(new Error('offline'))
  await lost
  assert.match(board.html, /^<p role="alert">The saved plan cannot be read. Revision r7 is shown/)
  assert.deepEqual(page(), [headless.revision, headless.criticalPath, holds])
})

test('a reader who loses access keeps no title, selection or longest chain of it', async () => {
  const { board, view, reader, show } = open()
  await show(save('r7'))
  view.open('D')
  view.open('A')
  reader.now = { ...base, tickets: ['E', 'F', 'D'], gates: [] }
  view.back()
  assert.equal(selected(board.html), 'D')
  assert.doesNotMatch(board.html, /Ticket A|Ticket B|design|"A"|&quot;A&quot;/)
  assert.match(board.html, /some parts are not shown/)
  assert.match(board.html, /Some related work is not shown/)
  assert.deepEqual(ids(board.html, 'data-hold'), ['restricted'])
  view.open('A')
  assert.equal(selected(board.html), 'D')
  reader.now = { ...base, tickets: [] }
  view.resize(400)
  assert.equal(board.html, '<p role="alert">This feature is not available</p>')
  // Access comes back. The old plan stays away until it is read again.
  reader.now = base
  view.resize(390)
  assert.equal(board.html, '<p role="alert">This feature is not available</p>')
})

test('a selected ticket that was hidden for a moment is not selected again', async () => {
  const { board, view, reader, show } = open()
  await show(save('r7'))
  view.open('D')
  reader.now = { ...base, tickets: base.tickets.filter(id => id !== 'D') }
  view.resize(400)
  // A is still visible. Something about it is not shown, and the board says so.
  assert.deepEqual([ids(board.html), selected(board.html)], [['F', 'A'], null])
  assert.match(board.html, /Some related work is not shown/)
  reader.now = base
  view.resize(390)
  assert.deepEqual([ids(board.html), selected(board.html)], [['F', 'A', 'D'], null])
})

test('titles and links from a plan are shown as text', async () => {
  const plan = JSON.parse(save('r7'))
  Object.assign(plan.order.tickets.find(({ id }: { id: string }) => id === 'D'), { title: '<img src=x onerror="x">', url: 'javascript:alert(1)' })
  const { board, show } = open()
  await show(JSON.stringify(plan))
  assert.doesNotMatch(board.html, /<img|javascript:/)
  assert.match(board.html, /<li data-id="D">&lt;img src=x onerror=&quot;x&quot;&gt; · wave/)
})
