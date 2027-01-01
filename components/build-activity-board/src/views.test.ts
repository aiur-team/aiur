import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from '../fixtures/planning.ts'
import { planningInput, projectPlanning } from './planning.ts'
import { mountActivityViews, type ActivityIdentity, type ActivityOptions, type GraphContext } from './views.ts'

// A simulated DOM with the few parts that the board uses. A real browser is checked separately.
let active: Item | undefined
class Item {
  children: Item[] = []; parentElement: Item | null = null; className = ''; text = ''; scrollTop = 0; scrollLeft = 0
  attrs = new Map<string, string>(); styles = new Map<string, string>(); events = new EventTarget(); box = { top: 0, bottom: 0, left: 0, right: 0 }
  style = { setProperty: (key: string, value: string) => { this.styles.set(key, value) } }
  tagName: string
  constructor(tagName = 'main') { this.tagName = tagName }
  get ownerDocument() { return { createElement: (tag: string) => new Item(tag) } }
  get textContent(): string { return this.text + this.children.map(item => item.textContent).join(' ') }
  set textContent(value: string) { this.replaceChildren(); this.text = value }
  setAttribute(key: string, value: string) { this.attrs.set(key, value) }
  append(...items: Item[]) { for (const item of items) { item.remove(); item.parentElement = this; this.children.push(item) } }
  remove() {
    if (this.all().includes(active!)) active = undefined
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(item => item !== this)
    this.parentElement = null
  }
  replaceChildren(...items: Item[]) { for (const item of [...this.children]) item.remove(); this.append(...items) }
  all(): Item[] { return [this, ...this.children.flatMap(item => item.all())] }
  getRootNode() { return { activeElement: active ?? null } }
  getBoundingClientRect() { return this.box }
  focus() { active = this }
  addEventListener(type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) { this.events.addEventListener(type, listener, options) }
  /** Send one event upwards, as a browser does. */
  fire(type: string, key?: string, repeat = false) {
    const event = Object.assign(new Event(type, { cancelable: true }), { key, repeat })
    Object.defineProperty(event, 'target', { value: this })
    for (let node: Item | null = this; node; node = node.parentElement) node.events.dispatchEvent(event)
    return event
  }
}

const A = { repository: 'org/A', grant: 'a1', revision: 'r1' }
const ticket = (id: string, more = {}) => ({ id, generation: 'one', title: 'Title ' + id, lifecycle: 'Active' as 'Open' | 'Active' | 'Done', lane: 'L', pauses: [], blockers: [], ...more })
const data = (tickets = [ticket('8'), ticket('9')], frame = A) => ({
  access: [frame], asOfMs: 100, maxAgeMs: 20,
  snapshots: [{ ...frame, observedMs: 90, coverage: 'complete' as const, tickets, jobs: [], graph: [], attempts: [] }],
})
const identity = (id: string, more = {}): ActivityIdentity => ({ repository: 'org/A', grant: 'a1', kind: 'ticket', id, generation: 'one', ...more })

function open(options: Partial<ActivityOptions> = {}) {
  active = undefined
  const host = new Item(), opened: unknown[] = [], states: unknown[] = []
  const board = mountActivityViews(host as unknown as HTMLElement, { ...data(), onOpen: (item, view) => { opened.push([view, item.kind, item.id]) }, onState: state => { states.push(state) }, ...options })
  assert.ok(typeof board !== 'string')
  const cards = () => host.all().filter(item => item.attrs.get('tabindex') === '0')
  const card = (id: string) => {
    const found = cards().filter(item => item.attrs.get('aria-label')!.startsWith('#' + id + ' '))
    assert.equal(found.length, 1, id)
    return found[0]
  }
  return { host, board, opened, states, cards, card, selected: () => cards().filter(item => item.attrs.has('aria-current')).map(item => item.attrs.get('aria-label')!.split(' ')[0]),
    find: (className: string) => host.all().filter(item => item.className.split(' ').includes(className)) }
}
const focused = () => active?.attrs.get('aria-label')?.split(' ')[0]

test('timeline to board keeps the ticket, its text and the focus when the picture is missing', () => {
  const picture = new Item('img'), asked: string[] = []
  const { board, card, opened, selected, find, cards } = open({ state: { view: 'timeline' }, times: () => ({ startMs: 10, endMs: null }),
    media: ({ identity: { id } }) => { asked.push(id); if (id === '9') throw Error('no picture'); return picture as unknown as HTMLElement } })
  assert.equal(find('bd-media').length, 1)
  picture.fire('error')
  assert.equal(find('bd-media').length, 0)
  card('8').focus()
  assert.equal(card('8').fire('keydown', 'Enter').defaultPrevented, true)
  // The key is held down. That is still one action.
  assert.equal(card('8').fire('keydown', 'Enter', true).defaultPrevented, true)
  assert.deepEqual(opened, [['timeline', 'ticket', '8']])
  assert.equal(board.setView('kanban'), true)
  assert.deepEqual([focused(), selected()], ['#8', ['#8']])
  assert.match(card('8').textContent, /#8 Title 8/)
  assert.equal(cards().length, 2)
  // The picture of 8 failed, so the text card is all that is left on the board.
  assert.equal(find('bd-media').length, 0)
  // A new view or order asks for no picture again. New data does.
  assert.deepEqual(asked, ['8', '9'])
  board.update(data())
  assert.deepEqual(asked, ['8', '9', '8', '9'])
})

test('a picture that fails while the list is shown is not used again', () => {
  const pictures: Item[] = []
  const { board, find } = open({ ...data([ticket('8')]), state: { view: 'kanban' }, media: () => { pictures.push(new Item('img')); return pictures.at(-1) as unknown as HTMLElement } })
  board.setView('list')
  pictures[0].fire('error')
  board.setView('kanban')
  assert.deepEqual([find('bd-media').length, pictures.length], [0, 1])
  // A late failure of an old picture does not remove the new one.
  board.update(data([ticket('8')]))
  pictures[0].fire('error')
  board.setView('timeline')
  assert.deepEqual([find('bd-media').length, pictures.length], [1, 2])
})

test('focus and selection follow ticket 8 when 9 takes its place, and stop at another generation', () => {
  const { board, card, selected, host } = open({ state: { view: 'kanban' } })
  card('8').focus()
  card('8').fire('click')
  board.update(data([ticket('9'), ticket('8')]))
  board.setView('list')
  assert.deepEqual([focused(), selected()], ['#8', ['#8']])
  // The same number, filed again, is other work.
  board.update(data([ticket('9'), ticket('8', { generation: 'two' })]))
  assert.deepEqual([focused(), selected()], ['List', []])
  // A card that the board does not own does not get or lose the focus.
  const outside = new Item('button')
  outside.focus()
  board.setView('kanban')
  assert.equal(active, outside)
  assert.ok(host.children.length === 1)
})

test('another view scrolls the board to the focused or selected ticket', () => {
  const { board, card, find } = open({ times: () => ({ startMs: 1, endMs: 2 }) })
  card('9').fire('click')
  const [viewport] = find('activity-viewport')
  viewport.box = { top: 0, bottom: 50, left: 0, right: 50 }
  const place = Item.prototype.getBoundingClientRect
  Item.prototype.getBoundingClientRect = function () { return this === viewport ? this.box : { top: 70, bottom: 90, left: -20, right: 10 } }
  try {
    viewport.scrollTop = 5
    board.setView('timeline')
    assert.deepEqual([viewport.scrollTop, viewport.scrollLeft], [70, -20])
    // The same view keeps the place of the reader.
    viewport.scrollTop = 33
    board.update(data())
    assert.equal(viewport.scrollTop, 33)
    // Each view remembers its own place.
    viewport.box = { top: 0, bottom: 90, left: -30, right: 10 }
    board.setView('list')
    assert.equal(viewport.scrollTop, 5)
    board.setView('timeline')
    assert.equal(viewport.scrollTop, 33)
  } finally { Item.prototype.getBoundingClientRect = place }
})

test('a card says every hold, and unknown evidence is not shown as ready', () => {
  const held = ticket('8', { pauses: [{ reason: 'test runs' }], blockers: [{ reason: 'request:Q', step: 'ship' }] })
  const rows = data([held, ticket('9'), ticket('7', { lifecycle: 'Done' })]), frame = { ...A, id: '9', generation: 'one' }
  const graph = [{ ...frame, dependency: 'unmet' as const, impact: { revision: 'r1', authorized: true, count: 3 } }]
  const attempts = [{ ...frame, kind: 'ticket' as const, stalled: true, provider: null }]
  const { card, board, host, find } = open({ ...rows, snapshots: [{ ...rows.snapshots[0], graph, attempts }], state: { view: 'kanban' } })
  const words = (id: string) => card(id).children.map(item => item.text)
  assert.deepEqual(words('8'), ['#8 Title 8', 'Paused: test runs', 'Blocked: request:Q (ship)', 'Dependencies unknown'])
  assert.deepEqual(words('9'), ['#9 Title 9', 'Waits for other work', 'No progress', '3 waiting for this'])
  assert.deepEqual(words('7'), ['#7 Title 7'])
  assert.deepEqual(find('completed'), [card('7')])
  // Without jobs there is no column for other work.
  assert.equal(find('kb-col').length, 3)
  assert.match(card('8').attrs.get('aria-label')!, /Active, Paused: test runs, Blocked: request:Q \(ship\)/)
  // The source says how old it is, and why it cannot be trusted.
  assert.match(host.textContent, /org\/A · 0s old/)
  board.update({ ...rows, asOfMs: 5000 })
  assert.match(host.textContent, /org\/A · 4s old · stale sample/)
})

test('a changed grant or unreadable data leaves no row and no selection behind', () => {
  const { board, card, cards, opened, host, selected } = open()
  const old = card('8')
  old.fire('click')
  assert.equal(board.update({ ...data(), access: [{ ...A, grant: 'a2' }] }), true)
  assert.deepEqual([cards().length, board.capture()!.selected], [0, null])
  assert.doesNotMatch(host.textContent, /Title/)
  old.fire('click')
  old.fire('keydown', 'Enter')
  assert.equal(opened.length, 1)
  assert.equal(board.update({ ...data(), access: null as never }), false)
  assert.deepEqual([cards().length, board.capture(), board.setView('kanban')], [0, null, false])
  assert.match(host.textContent, /unavailable/)
  assert.equal(board.update(data()), true)
  assert.deepEqual([cards().length, selected()], [2, []])
  const empty = new Item()
  assert.equal(mountActivityViews(empty as unknown as HTMLElement, { ...data(), access: null as never }), 'invalid_snapshot')
  assert.equal(empty.children.length, 0)
})

test('a saved link restores view, filter and ticket under the current access, or changes nothing', () => {
  const { board, card, selected, states } = open()
  board.setScope({ lane: 'L' })
  card('9').fire('click')
  board.setView('kanban')
  const saved = JSON.parse(JSON.stringify(board.capture()))
  assert.deepEqual(saved, { view: 'kanban', scope: { lane: 'L' }, selected: identity('9') })
  assert.deepEqual(states.at(-1), saved)
  board.setScope({})
  board.setView('list')
  const here = board.capture()
  for (const bad of [{ ...saved, selected: identity('5') }, { ...saved, selected: identity('9', { generation: 'two' }) }, { ...saved, selected: identity('9', { grant: 'old' }) },
    { ...saved, scope: { lane: 4 } }, { view: 'pie', scope: {}, selected: null }, { view: 'list', scope: { lane: 4 }, selected: null }, { view: 'list', scope: {} }, null]) {
    const count = states.length
    assert.equal(board.restore(bad), false, JSON.stringify(bad))
    assert.deepEqual([board.capture(), states.length], [here, count])
  }
  assert.equal(board.restore(saved), true)
  assert.deepEqual([board.capture(), selected()], [saved, ['#9']])
  assert.equal(board.restore({ view: 'list', scope: {}, selected: null }), true)
  assert.deepEqual(selected(), [])
  // The caller cannot change the board through a captured state.
  board.capture()!.scope.lane = 'other'
  assert.deepEqual(board.capture()!.scope, {})
})

test('the timeline follows real time, shortens idle time and lists work without a time', () => {
  const HOUR = 3_600_000, spans: Record<string, [number, number]> = { 1: [0, 2], 2: [1, 3], 3: [6, 7], 4: [100, 102], 6: [9, 8], 8: [102, 102] }
  const tickets = ['1', '2', '3', '4', '5', '6', '7', '8'].map(id => ticket(id))
  const { card, find } = open({ ...data(tickets), state: { view: 'timeline' }, times: ({ id }) => {
    if (id === '7') throw Error('no times')
    return spans[id] && { startMs: spans[id][0] * HOUR, endMs: spans[id][1] * HOUR }
  } })
  const at = (id: string) => ['top', 'height', 'left'].map(name => parseFloat(card(id).styles.get(name)!))
  // 36 pixels an hour under a heading of 28. Three idle hours keep their size, and 93 become 30 pixels.
  // Work that starts when other work ends uses the same place, and one moment still gets a card.
  assert.deepEqual(['1', '2', '3', '4', '8'].map(at), [[28, 70, 0], [64, 70, 50], [244, 34, 0], [310, 70, 0], [382, 32, 0]])
  const [rest] = find('activity-unplaced')
  assert.deepEqual(['5', '6', '7'].map(id => card(id).parentElement), [rest, rest, rest])
  assert.equal(find('activity-lane')[0].styles.get('height'), '416px')
  // Running work ends at the time of the data.
  const { card: live } = open({ ...data([ticket('1'), ticket('2')]), asOfMs: 4 * HOUR, state: { view: 'timeline' }, times: ({ id }) => ({ startMs: id === '1' ? 0 : HOUR, endMs: null }) })
  assert.deepEqual(['1', '2'].map(id => live(id).styles.get('height')), ['142px', '106px'])
})

test('a finished ticket without a known run end leaves the time axis until its end is known', () => {
  const HOUR = 3_600_000, ends: Record<string, number | null> = { 8: null, 9: null }
  const at = (hour: number, more = {}) => {
    const next = data([ticket('8', more), ticket('9')])
    return { ...next, asOfMs: hour * HOUR, snapshots: [{ ...next.snapshots[0], observedMs: hour * HOUR }] }
  }
  for (const [closure, text] of [[undefined, 'Done'], [{ end: 9 * HOUR, status: 'closed' }, 'Closed · 1970-01-01'], [{ end: 8 * HOUR, status: 'not_planned' }, 'Not planned · 1970-01-01']] as const) {
    const done = { lifecycle: 'Done', closure }
    ends[8] = null
    const { board, card, cards, find, selected } = open({ ...at(10), state: { view: 'timeline' }, times: ({ id }) => ({ startMs: 6 * HOUR, endMs: ends[id] }) })
    const look = () => ['8', '9'].map(id => card(id).styles.get('height') ?? card(id).parentElement!.attrs.get('aria-label'))
    card('8').fire('click')
    card('8').focus()
    assert.deepEqual(look(), ['142px', '142px'])
    // 9 still runs and grows with each refresh. 8 was closed, which does not say when its worker stopped.
    for (const [hour, height] of [[11, '178px'], [12, '214px'], [14, '286px']] as const) {
      board.update(at(hour, done))
      assert.deepEqual(look(), ['Time unavailable', height])
      assert.deepEqual([cards().length, find('activity-unplaced').length, selected(), focused()], [2, 1, ['#8'], '#8'])
      assert.equal(card('8').attrs.get('aria-label')!.startsWith('#8 Title 8, ' + text), true)
    }
    for (const view of ['list', 'kanban', 'timeline'] as const) {
      board.setView(view)
      assert.deepEqual([cards().length, selected(), focused()], [2, ['#8'], '#8'])
      assert.match(card('8').attrs.get('aria-label')!, new RegExp(text))
    }
    ends[8] = 9 * HOUR
    for (const [hour, height] of [[15, '322px'], [16, '358px']] as const) {
      board.update(at(hour, done))
      assert.deepEqual(look(), ['106px', height])
      assert.deepEqual([cards().length, find('activity-unplaced').length, selected(), focused()], [2, 0, ['#8'], '#8'])
    }
  }
})

test('closed and dropped tickets of the planner keep their tracker times beside a timeline without run ends', async () => {
  const HOUR = 3_600_000, START = Date.parse('2026-12-22T06:00:00Z'), ends: Record<string, number> = {}
  const read = await fixture(false, 1, 1)
  Object.assign(read.tracker.data.at(-1)!, { reason: 'not_planned' })
  const later = (hours: number) => {
    const move = <T extends { observedMs: number }>(page: T) => ({ ...page, observedMs: page.observedMs + hours * HOUR })
    return { ...read, asOfMs: read.asOfMs + hours * HOUR, activity: move(read.activity), tracker: move(read.tracker), queue: move(read.queue), order: move(read.order) }
  }
  const { board, card, cards, find } = open({ ...planningInput(read), state: { view: 'timeline' },
    times: ({ id }) => ['5', '6', '101'].includes(id) ? { startMs: START, endMs: ends[id] ?? null } : undefined })
  const look = () => ['5', '6', '101'].map(id => Math.round(parseFloat(card(id).styles.get('height') ?? '0')))
  const unplaced = () => find('activity-unplaced')[0].children.slice(1).map(item => item.attrs.get('aria-label')!.split(' ')[0])
  const finished = () => {
    const plan = projectPlanning(later(4))
    assert.equal(plan.kind, 'ready')
    return plan.sections.hist.map(row => [row.id, row.status, row.end])
  }
  const tracked = [['6', 'closed', START + 3 * HOUR], ['101', 'not_planned', START + 2 * HOUR]]
  for (const hours of [0, 4]) {
    board.update(planningInput(later(hours)))
    // Only ticket 5 still runs, so only its bar follows the clock.
    assert.deepEqual(look(), [142 + hours * 36, 0, 0])
    assert.deepEqual(unplaced(), ['#1', '#2', '#3', '#4', '#6', '#7', '#101'])
    assert.equal(cards().length, 8)
  }
  assert.deepEqual(finished(), tracked)
  board.setView('kanban')
  assert.deepEqual(find('kb-h').map(item => item.textContent), ['To do3', 'Backlog2', 'In progress1', 'Done2'])
  board.setView('list')
  assert.deepEqual([cards().length, card('6').children[2].text, card('101').children[2].text], [8, 'Closed · 2026-12-22', 'Not planned · 2026-12-22'])
  // A run that ended at another moment than the tracker ticket is drawn to its own end.
  Object.assign(ends, { 6: START + 2.5 * HOUR, 101: START + HOUR })
  board.setView('timeline')
  assert.deepEqual([look(), unplaced()], [[286, 88, 34], ['#1', '#2', '#3', '#4', '#7']])
  assert.deepEqual(finished(), tracked)
})

test('Done opens in steps of 40 and keeps the keyboard at the first new card', () => {
  const { find, cards, board } = open({ ...data(Array.from({ length: 90 }, (_, i) => ticket(String(i + 1), { lifecycle: 'Done' }))), state: { view: 'kanban' } })
  assert.deepEqual([cards().length, find('kb-more')[0].text], [40, 'Show 40 more'])
  find('kb-more')[0].fire('click')
  assert.deepEqual([cards().length, focused(), find('kb-more')[0].text], [80, '#41', 'Show 10 more'])
  board.setView('list')
  assert.equal(cards().length, 90)
  board.setView('kanban')
  find('kb-more')[0].fire('click')
  assert.deepEqual([cards().length, find('kb-more').length], [90, 0])
})

test('a finished ticket stays selected and focused on the board, also as number 50', () => {
  const many = data(Array.from({ length: 130 }, (_, i) => ticket(String(i + 1), { lifecycle: 'Done' })))
  const { board, card, cards, selected, find } = open(many)
  card('50').fire('click')
  card('50').focus()
  board.setView('kanban')
  assert.deepEqual([focused(), selected(), cards().length], ['#50', ['#50'], 80])
  // The focused ticket alone, without a selection. 80 and 81 are on both sides of a step.
  for (const [id, count] of [['80', 80], ['81', 120]] as const) {
    const other = open(many)
    other.card(id).focus()
    other.board.setView('kanban')
    assert.deepEqual([focused(), other.selected(), other.cards().length], ['#' + id, [], count])
  }
  // An update keeps the keyboard on "Show more".
  active = undefined
  find('kb-more')[0].focus()
  board.update(many)
  assert.equal(active, find('kb-more')[0])
})

test('a job is its own work, and a link of the host in a card keeps its action', () => {
  const link = new Item('a'), jobs = [{ id: '8', generation: 'one', title: 'Export' }], base = data()
  const { cards, opened, find, card, board } = open({ ...base, snapshots: [{ ...base.snapshots[0], jobs }], state: { view: 'kanban' }, media: ({ identity: { id } }) => id === '9' ? link as unknown as HTMLElement : undefined })
  assert.deepEqual(find('kb-h').map(item => item.textContent), ['To do0', 'In progress2', 'Done0', 'Other work1'])
  assert.equal(link.fire('click').defaultPrevented, false)
  card('9').fire('keydown', 'Tab')
  assert.deepEqual(opened, [])
  cards().find(item => item.attrs.get('aria-label')!.startsWith('Job 8'))!.fire('keydown', ' ')
  assert.deepEqual(opened, [['kanban', 'job', '8']])
  assert.deepEqual(find('kb-col').map(item => item.attrs.get('aria-label')), ['To do, 0 items', 'In progress, 2 items', 'Done, 0 items', 'Other work, 1 item'])
  // A click beside the cards, and a failed picture that is not a card's, do nothing.
  find('kb')[0].fire('click')
  find('kb')[0].fire('error')
  board.setView('list')
  assert.deepEqual(cards().map(item => item.children[0].text), ['#8', '#9', 'Job 8'])
  assert.equal(opened.length, 1)
})

test('no graph is needed, and a removed or replaced graph can do nothing', () => {
  const seen: GraphContext[] = [], ended: string[] = []
  const graph = (name: string) => ({ render(context: GraphContext) { seen.push(context) }, hide() { ended.push(name) } })
  const { board, selected, card, opened, find } = open({ state: { view: 'graph' } })
  assert.deepEqual([board.capture()!.view, board.setView('graph'), board.setView('pie' as never)], ['list', false, false])
  card('9').fire('click')
  const detach = board.attachGraph(graph('first'))
  assert.equal(seen.length, 0)
  card('9').focus()
  assert.equal(board.setView('graph'), true)
  // The card is gone, and the keyboard is at the graph.
  assert.equal(active?.attrs.get('aria-label'), 'Build Order')
  assert.deepEqual([seen[0].selected, seen[0].rows.length], [identity('9'), 2])
  board.update(data())
  assert.equal(seen[1].host, seen[0].host)
  const origin = new Item() as unknown as HTMLElement
  seen[1].select(identity('8'))
  seen[1].open(identity('9'), origin)
  seen[1].open(identity('5'), origin)
  assert.deepEqual([board.capture()!.selected, opened], [identity('9'), [['list', 'ticket', '9'], ['graph', 'ticket', '9']]])
  detach()
  detach()
  for (const { select, open } of seen) { select(identity('8')); open(identity('8'), origin) }
  assert.deepEqual([board.capture()!.view, selected(), ended, opened.length, find('activity-graph').length], ['list', ['#9'], ['first'], 2, 0])
  // Leaving the graph hides it. A call from an earlier visit does nothing on the next one.
  const visits = graph('visits'), remove = board.attachGraph(visits), start = seen.length
  board.setView('graph')
  board.setView('kanban')
  seen[start].select(identity('8'))
  board.setView('graph')
  seen[start].select(identity('8'))
  assert.deepEqual([board.capture()!.selected, ended], [identity('9'), ['first', 'visits']])
  // The keyboard goes from the graph to the selected ticket.
  ;(seen.at(-1)!.host as unknown as Item).focus()
  remove()
  assert.deepEqual([focused(), ended.splice(1)], ['#9', ['visits', 'visits']])
  // Only the last attached graph is active.
  const before = seen.length, old = board.attachGraph(graph('second'))
  board.setView('graph')
  board.attachGraph(graph('third'))
  assert.deepEqual([seen.length - before, ended], [2, ['first', 'second']])
  old()
  seen[before].select(identity('8'))
  assert.deepEqual([board.capture()!.view, board.capture()!.selected, ended.length], ['graph', identity('9'), 2])
  board.dispose()
  seen.at(-1)!.select(identity('8'))
  assert.deepEqual(ended, ['first', 'second', 'third'])
})

test('after disposal the board is gone and late calls do nothing', () => {
  const { board, host, card, opened, states } = open()
  const old = card('8'), count = states.length
  board.dispose()
  board.dispose()
  old.fire('click')
  assert.deepEqual([host.children, board.setView('kanban'), board.setScope({}), board.update(data()), board.capture()], [[], false, false, false, null])
  assert.equal(board.restore({ view: 'list', scope: {}, selected: null }), false)
  const ended: number[] = []
  board.attachGraph({ render() { ended.push(0) }, hide() { ended.push(1) } })()
  assert.deepEqual([opened, states.length, ended], [[], count, []])
})

test('an open ticket without a plan stays Open, distinct from scheduled and backlog work', () => {
  const pending = (id: string, position: number | null, pickup = false, queueHeld = false) =>
    ticket(id, { lifecycle: 'Open', planning: { position, pickup }, queueHeld })
  const unknown = ticket('7', { lifecycle: 'Open' })
  const { board, card, cards, find } = open({ ...data([unknown]), state: { view: 'kanban' } })
  const columns = () => find('kb-h').map(node => node.textContent)
  const ids = () => cards().map(node => node.attrs.get('aria-label')?.split(' ')[0])
  assert.deepEqual(columns(), ['Open1', 'In progress0', 'Done0'])
  board.update(data([pending('1', null), pending('2', 2, true), pending('3', 1, false, true), pending('4', null, true)]))
  assert.deepEqual(columns(), ['To do3', 'Backlog1', 'In progress0', 'Done0'])
  assert.deepEqual(ids(), ['#3', '#2', '#4', '#1'])
  assert.match(card('3').textContent, /Queue hold/)
  card('2').focus()
  card('2').fire('click')
  board.update(data([pending('1', 2), pending('2', 1, true), pending('3', null), pending('4', null, true)]))
  assert.deepEqual([ids(), focused()], [['#2', '#1', '#4', '#3'], '#2'])
  board.setScope({ queueHeld: true })
  assert.deepEqual(ids(), [])
  board.setScope({})
  const old = data([pending('3', 1, false, true), ticket('4', { lifecycle: 'Open', planning: { position: -1, pickup: true } })])
  board.update({ ...old, asOfMs: 150 })
  assert.deepEqual(columns(), ['Open2', 'In progress0', 'Done0'])
  assert.doesNotMatch(card('3').textContent, /Queue hold/)
  board.update(old)
  assert.deepEqual(columns(), ['To do1', 'Open1', 'In progress0', 'Done0'])
})

test('Done sorts before paging and retains the keyboard on older work after switching views', () => {
  const history = data(Array.from({ length: 41 }, (_, i) => ticket(String(i + 1), {
    lifecycle: 'Done', closure: { end: i, status: i === 40 ? 'not_planned' : 'closed' },
  })))
  const { board, card, cards, selected, find } = open({ ...history, state: { view: 'kanban' } })
  assert.equal(cards()[0], card('41'))
  assert.equal(cards().length, 40)
  assert.deepEqual(find('np'), [card('41')])
  assert.deepEqual(find('completed'), [])
  assert.match(card('41').textContent, /Not planned · 1970-01-01/)
  assert.match(card('40').attrs.get('aria-label')!, /Closed · 1970-01-01/)
  board.setView('list')
  assert.match(card('41').textContent, /Not planned · 1970-01-01/)
  card('1').focus()
  card('1').fire('click')
  board.setView('kanban')
  assert.deepEqual([focused(), selected(), cards().length], ['#1', ['#1'], 41])
  assert.equal(cards().at(-1), card('1'))
  board.update({ ...history, access: [] })
  assert.equal(cards().length, 0)
})
