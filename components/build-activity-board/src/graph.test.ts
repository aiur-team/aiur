import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { projectScope } from '../../group-build-order/renderer/scope.ts'
import { attachBuildOrder, type BuildOrder, type GraphEvents, type GraphRenderer, type GraphState, type OrderSource } from './graph.ts'
import { mountActivityViews, type ActivityOptions } from './views.ts'

// A simulated DOM and a simulated renderer. A real browser is checked separately.
class Item {
  children: Item[] = []; parentElement: Item | null = null; className = ''; text = ''; scrollTop = 0; scrollLeft = 0
  attrs = new Map<string, string>(); style = { setProperty() {} }; tagName: string
  constructor(tagName = 'main') { this.tagName = tagName }
  get ownerDocument() { return { createElement: (tag: string) => new Item(tag) } }
  get textContent(): string { return [this.text, ...this.children.map(item => item.textContent)].filter(Boolean).join('|') }
  set textContent(value: string) { this.replaceChildren(); this.text = value }
  setAttribute(key: string, value: string) { this.attrs.set(key, value) }
  append(...items: Item[]) { for (const item of items) { item.remove(); item.parentElement = this; this.children.push(item) } }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(item => item !== this); this.parentElement = null }
  replaceChildren(...items: Item[]) { for (const item of [...this.children]) item.remove(); this.append(...items) }
  all(): Item[] { return [this, ...this.children.flatMap(item => item.all())] }
  getRootNode() { return { activeElement: null } }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0 } }
  addEventListener() {}
}

const frame = { repository: 'org/A', grant: 'a1', revision: 'r1' }
const ticket = (id: string, more = {}) => ({ id, generation: 'one', title: 'Title ' + id, lifecycle: 'Open' as const, pauses: [], blockers: [], ...more })
/** The board knows that B waits for work outside this view. */
const data = (tickets = [ticket('A'), ticket('B')], access = frame) => ({
  access: [access], asOfMs: 100, maxAgeMs: 20, snapshots: [{ ...access, observedMs: 90, coverage: 'complete' as const, tickets, jobs: [], attempts: [],
    graph: tickets.map(({ id, generation }) => ({ ...access, id, generation, dependency: id === 'B' ? 'outside' as const : 'clear' as const })) }],
})
/** Feature F contains A and B, and B needs X. The real owner decides what the reader sees. */
function order(hidden = ['X'], revision = 'o1'): BuildOrder {
  const ids = ['F', 'A', 'B', 'X'], edges = [['F', 'contains', 'A'], ['F', 'contains', 'B'], ['B', 'depends_on', 'X']] as const
  const plan = { revision, gates: [], tickets: ids.map(id => ({ id, title: 'Title ' + id, url: 'https://example.test/' + id })), edges: edges.map(([from, kind, to]) => ({ from, kind, to })) }
  const analysis = analyzeOrder(plan)
  assert.ok(analysis.ok)
  const result = projectScope({ major: 1, order: plan, analysis }, { revision, feature: 'F', readable: { tickets: ids.filter(id => !hidden.includes(id)), gates: [] } })
  assert.ok(typeof result === 'object')
  return result
}
const source = (more: Partial<OrderSource> = {}): OrderSource => ({ ...frame, order: order(), ...more })
const settle = () => new Promise(resolve => { setImmediate(resolve) })

function open(options: Partial<ActivityOptions> = {}, first: OrderSource | null = source(), broken: { load?: boolean, update?: boolean } = {}) {
  const host = new Item(), opened: string[] = [], visits: { events: GraphEvents, states: GraphState[], ended: number }[] = []
  let loads = 0
  const board = mountActivityViews(host as unknown as HTMLElement, { ...data(), onOpen: (item, view) => { opened.push(view + ' ' + item.id) }, ...options })
  assert.ok(typeof board !== 'string')
  const renderer: GraphRenderer = (canvas, events) => {
    const visit = { events, states: [] as GraphState[], ended: 0 }
    visits.push(visit)
    assert.equal(events.select('A'), false) // It is not ready yet.
    canvas.append(new Item('svg') as unknown as HTMLElement)
    return { update(state) { if (broken.update) throw Error('no layout'); visit.states.push(state) }, dispose() { visit.ended++ } }
  }
  const graph = attachBuildOrder(board, { source: first, async load() { loads++; if (broken.load) throw Error('offline'); return renderer } })
  return { host, board, graph, visits, opened, loads: () => loads, selected: () => board.capture()?.selected?.id, last: () => visits.at(-1)!.states.at(-1)!,
    drawn: () => host.all().filter(item => item.tagName === 'svg').length,
    show: async () => { assert.equal(board.setView('graph'), true); await settle() } }
}

test('a hidden prerequisite of B stays visible as a hold in the graph and after the graph is gone', async () => {
  const { host, board, graph, visits, last, show, loads } = open()
  await show()
  assert.match(host.textContent, /Some related work is not shown\|#B Title B waits for something you cannot see/)
  assert.deepEqual(last().order.holds, [{ ticket: 'B', restricted: true }])
  assert.equal(visits[0].events.select('B'), true)
  // The hidden ticket cannot be selected, and its name is nowhere.
  assert.equal(visits[0].events.select('X'), false)
  assert.doesNotMatch(host.textContent + JSON.stringify(last()), /Title X|"X"|#X/)
  graph.detach()
  assert.deepEqual([board.capture()!.view, board.capture()!.selected?.id], ['list', 'B'])
  assert.match(host.textContent, /B\|Title B · org\/A\|Open\|Waits for work outside this view/)
  assert.deepEqual([visits[0].ended, loads(), board.setView('graph')], [1, 1, false])
})

test('an authorized prerequisite outside the board is named, and it cannot be selected here', async () => {
  const { host, visits, last, show } = open({}, source({ order: order([]) }))
  await show()
  assert.match(host.textContent, /#B Title B waits for #X Title X/)
  assert.doesNotMatch(host.textContent, /not shown/)
  assert.deepEqual([...last().onBoard], ['A', 'B'])
  assert.equal(visits[0].events.select('X'), false)
})

test('a removed renderer that answers late changes nothing, and a second mount has one listener', async () => {
  const { board, visits, selected, opened, show, last, drawn, loads } = open()
  const origin = new Item() as unknown as HTMLElement
  await show()
  visits[0].events.select('B')
  const [first] = visits[0].states
  first.keepZoom(3)
  board.setView('list')
  const late = () => [visits[0].events.select('A'), visits[0].events.open('A', origin), first.keepZoom(9)]
  assert.deepEqual([late(), selected(), opened, drawn()], [[false, false, undefined], 'B', [], 0])
  await show()
  assert.deepEqual([late(), selected(), opened], [[false, false, undefined], 'B', []])
  assert.deepEqual([visits.length, visits.map(({ ended }) => ended), drawn(), loads()], [2, [1, 0], 1, 1])
  assert.deepEqual([last().selected, last().zoom], ['B', 3])
  assert.equal(visits[1].events.open('A', origin), true)
  assert.deepEqual([selected(), opened], ['A', ['graph A']])
  board.dispose()
  assert.deepEqual([visits[1].ended, visits[1].events.select('B')], [1, false])
})

test('zoom stays for one revision and starts again with the next', async () => {
  const { graph, visits, last, show, board } = open()
  await show()
  for (const value of [2, NaN, 0, -1, Infinity]) last().keepZoom(value)
  graph.update(source())
  assert.equal(last().zoom, 2)
  const old = last()
  graph.update(source({ order: order(['X'], 'o2') }))
  assert.equal(last().zoom, 1)
  // A delayed zoom of the old order is not a zoom of the new one, and it does not come back with the old revision.
  old.keepZoom(5)
  graph.update(source({ order: order(['X'], 'o2') }))
  assert.equal(last().zoom, 1)
  graph.update(source())
  old.keepZoom(5)
  graph.update(source())
  assert.equal(last().zoom, 1)
  last().keepZoom(4)
  // Another feature of the same revision has its own zoom.
  graph.update(source({ order: { ...order(), feature: 'G' } }))
  assert.equal(last().zoom, 1)
  assert.deepEqual([visits.length, visits[0].ended, board.capture()!.view], [1, 0, 'graph'])
})

test('new data keeps the renderer when both parts come in one turn, and closes it when one is missing', async () => {
  const next = { ...frame, revision: 'r2' }, fresh = source({ revision: 'r2', order: order(['X'], 'o2') })
  for (const boardFirst of [true, false]) {
    const { graph, board, visits, last, show, host, selected } = open()
    await show()
    const steps = [() => { board.update(data(undefined, next)) }, () => { graph.update(fresh) }]
    if (!boardFirst) steps.reverse()
    steps[0]()
    // In between nothing can be selected.
    assert.deepEqual([visits[0].events.select('A'), selected()], [false, undefined])
    steps[1]()
    await settle()
    assert.deepEqual([visits.length, visits[0].ended, last().order.revision], [1, 0, 'o2'])
    assert.equal(visits[0].events.select('B'), true)
    // Now the order never comes.
    board.update(data(undefined, { ...frame, revision: 'r3' }))
    await settle()
    assert.deepEqual([visits[0].ended, visits[0].events.select('A')], [1, false])
    assert.match(host.textContent, /Build order unavailable/)
    assert.doesNotMatch(host.textContent, /Title B/)
  }
  // The reader leaves before the end of the turn.
  const { board, visits, show, host } = open()
  await show()
  board.update(data(undefined, next))
  board.setView('list')
  await settle()
  assert.deepEqual([visits[0].ended, /unavailable/.test(host.textContent)], [1, false])
})

test('missing data stays unavailable here, and old or foreign access shows nothing', async () => {
  const { host, graph, board, visits, show, drawn, loads } = open(data([ticket('A'), ticket('B'), ticket('C')]), null)
  await show()
  assert.match(host.textContent, /Build order unavailable/)
  assert.deepEqual([visits.length, drawn()], [0, 0])
  graph.update(source())
  assert.equal(drawn(), 1)
  // C is on the board, but not in this order.
  assert.equal(visits[0].events.select('C'), false)
  for (const other of [{ order: null }, { grant: 'old' }, { revision: 'r0' }, { repository: 'org/B' }] as Partial<OrderSource>[]) {
    graph.update(source(other))
    // Lost access and a missing order close at once. A newer revision may still come in this turn.
    if (other.revision) await settle()
    assert.deepEqual([drawn(), visits.at(-1)!.events.select('A')], [0, false], JSON.stringify(other))
    assert.match(host.textContent, /Build order unavailable/)
    assert.doesNotMatch(host.textContent, /Title B/)
    graph.update(source())
    assert.deepEqual([drawn(), visits.at(-2)!.events.select('A'), board.capture()!.selected], [1, false, null])
  }
  // Access changes on the board first. The old order disappears at once.
  board.update(data(undefined, { ...frame, grant: 'a2' }))
  assert.equal(drawn(), 0)
  assert.doesNotMatch(host.textContent, /Title B/)
  graph.update(source({ grant: 'a2' }))
  assert.deepEqual([drawn(), loads()], [1, 1])
  // Two different grants for one repository are not clear.
  board.update({ ...data(), access: [frame, { ...frame, grant: 'a2' }] })
  assert.equal(drawn(), 0)
})

test('a number with two generations, a job and a filtered ticket are not mixed up', async () => {
  const base = data([ticket('A'), ticket('A', { generation: 'two' }), ticket('B', { lane: 'L' })])
  const jobs = [{ id: 'B', generation: 'one', title: 'Export', lane: 'L' }]
  const { visits, last, show, board } = open({ ...base, snapshots: [{ ...base.snapshots[0], jobs }] })
  await show()
  assert.deepEqual([...last().onBoard], ['B'])
  assert.equal(visits[0].events.select('A'), false)
  board.restore({ view: 'graph', scope: { lane: 'L' }, selected: { ...frame, revision: undefined, kind: 'job', id: 'B', generation: 'one' } })
  assert.deepEqual([board.capture()!.selected?.kind, last().selected], ['job', null])
  assert.equal(visits[0].events.select('B'), true)
  assert.deepEqual([board.capture()!.selected?.kind, last().selected], ['ticket', 'B'])
  board.setScope({ lane: 'other' })
  assert.deepEqual([[...last().onBoard], last().selected], [[], null])
})

test('a list visit loads no graph, and a graph that fails leaves the holds and the list', async () => {
  const quiet = open()
  quiet.board.setView('kanban')
  await settle()
  assert.equal(quiet.loads(), 0)
  // The reader leaves before the module is there.
  quiet.board.setView('graph')
  quiet.board.setView('list')
  await settle()
  assert.deepEqual([quiet.visits.length, quiet.loads()], [0, 1])
  for (const broken of [{ load: true }, { update: true }]) {
    const { host, board, show, drawn, visits, loads } = open({}, source(), broken)
    await show()
    assert.match(host.textContent, /The graph could not be shown\|Some related work is not shown\|#B Title B waits for something you cannot see/)
    board.update(data())
    await settle()
    assert.deepEqual([drawn(), loads(), visits.map(({ ended }) => ended)], [0, 1, broken.update ? [1] : []])
    board.setView('list')
    assert.match(host.textContent, /Title A/)
    // The next visit tries again.
    broken.load = broken.update = false
    await show()
    assert.equal(drawn(), 1)
    assert.doesNotMatch(host.textContent, /could not/)
  }
})
