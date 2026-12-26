import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyPage } from '../verify/src/page.ts'
import { mountDashboard, type Contribution, type SlotContext } from './shell.ts'

// Simulated DOM. Exercise real event lifetimes, local reads, and the installed Verify page interface.
class Item extends EventTarget {
  children: Item[] = []
  parentElement?: Item
  className = ''
  textContent = ''
  scrollTop = 0
  attrs = new Map<string, string>()
  ownerDocument = { createElement: () => new Item() }
  setAttribute(key: string, value: string) { this.attrs.set(key, value) }
  append(...items: Item[]) {
    for (const item of items) {
      item.parentElement = this
      this.children.push(item)
    }
  }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this)
    this.parentElement = undefined
  }
  replaceChildren(...items: Item[]) {
    for (const child of this.children) child.parentElement = undefined
    this.children = []
    this.append(...items)
  }
  all(): Item[] { return [this, ...this.children.flatMap(x => x.all())] }
  find(text: string) { return this.all().find(item => item.textContent === text) }
  click() { this.dispatchEvent(new Event('click')) }
  focus() {}
}
const rootOf = (item: Item) => item as unknown as HTMLElement
const scope = { actor: 'Kim', account: 'team', project: 'P', repository: 'team/A', grantRevision: 'g1' }
const route = { view: 'Build Order', path: [], filter: 'open', scrollTop: 0, focus: '' }
const graph = { id: route.view, version: '1', slot: 'page' } as const
const widget = { id: 'Request', version: '1', slot: 'panel' } as const
function open(host: Item, slots: Contribution[]) {
  const viewer = mountDashboard({ root: rootOf(host), scope, route, slots })
  assert.notEqual(viewer, 'invalidRoute')
  if (viewer === 'invalidRoute') throw new Error(viewer)
  return viewer
}

test('an incompatible panel cannot reset the graph or its keyboard selection', async () => {
  const host = new Item()
  let mounts = 0, keys = 0
  const viewer = open(host, [
    { ...widget, version: '2', load: () => assert.fail('incompatible module loaded') },
    { ...graph, mount({ root, signal }) {
      mounts++
      root.addEventListener('keydown', () => keys++, { signal })
      const link = root.ownerDocument.createElement('button')
      link.textContent = 'F'
      root.append(link)
      return () => {}
    } },
    { ...graph, id: 'Kanban', load: () => assert.fail('unselected view loaded') },
  ])
  await Promise.resolve()
  const button = host.find('F')!
  assert.ok(button)
  assert.ok(host.find('Request unavailable'))
  button.parentElement!.dispatchEvent(new Event('keydown'))
  viewer.hide('Request')
  assert.equal(host.find('Request unavailable'), undefined)
  assert.equal(host.find('F'), button)
  button.parentElement!.dispatchEvent(new Event('keydown'))
  assert.deepEqual([mounts, keys], [1, 2])
  viewer.dispose()
  assert.deepEqual(host.children, [])
})

test('an earlier A import, detached read and retired listeners cannot reach a new A after visiting B', async () => {
  const late = Promise.withResolvers<Extract<Contribution, { mount: unknown }>>()
  const observed: SlotContext[] = []
  let imports = 0, active = 0, clicks = 0, reads = 0
  const slot: Contribution = { ...widget, load: async () => {
    if (++imports === 1) return late.promise
    return { ...widget, mount(ctx) {
      observed.push(ctx)
      active++
      ctx.root.addEventListener('click', () => clicks++, { signal: ctx.signal })
      return () => { active-- }
    } }
  } }
  const slots: Contribution[] = [{ ...graph, mount() { return () => {} } }, slot]
  const host = new Item()
  const viewer = open(host, slots)
  const next = { route, slots, read() { reads++; return { state: 'empty' as const, value: [], validatedAtMs: 1 } } }
  viewer.replaceScope({ ...scope, repository: 'team/B' }, next)
  await new Promise<void>(done => setImmediate(done))
  const b = observed[0]
  assert.equal(b.scope.repository,'team/B')
  viewer.replaceScope(scope, next)
  late.resolve({ ...widget, mount() { assert.fail('superseded import mounted') } })
  await new Promise<void>(done => setImmediate(done))
  const a = observed[1]
  assert.notEqual(a.generation,b.generation)
  assert.equal(active,1)
  assert.equal(b.read('detail').state,'unavailable')
  assert.equal(reads,0)
  b.save({ ...route, filter: 'gone' })
  b.navigate(route)
  for (const view of observed) view.root.dispatchEvent(new Event('click'))
  assert.equal(clicks,1)
  assert.equal(imports,3)
  viewer.dispose()
  viewer.dispose()
  assert.equal(active,0)
})

test('a local retry and an async mount finishing after removal leave one graph and release each listener', async () => {
  const host = new Item()
  let graphs = 0, calls = 0, releases = 0
  const pending = Promise.withResolvers<() => void>()
  const viewer = open(host, [
    { ...graph, mount() { graphs++; return () => { graphs-- } } },
    { ...widget, load: async () => {
      if (++calls === 1) throw Error('private locator')
      return { ...widget, mount: () => pending.promise }
    } },
  ])
  await new Promise<void>(done => setImmediate(done))
  const retry = host.find('Retry Request')!
  assert.ok(retry)
  retry.click()
  retry.click()
  await new Promise<void>(done => setImmediate(done))
  viewer.hide('Request')
  pending.resolve(() => { releases++ })
  await new Promise<void>(done => setImmediate(done))
  assert.deepEqual([graphs,calls,releases],[1,2,1])
  assert.equal(host.find('Request unavailable'),undefined)
  viewer.dispose()
  assert.equal(graphs,0)
})

test('a scoped Verify page renders its actual empty, unavailable and dated states. Disabled actions stay unloaded.', t => {
  const host = new Item()
  const before = Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{ configurable: true, value: host.ownerDocument })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'document', before)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  const calls: string[] = []
  const page = { ...route, view: verifyPage.id }
  const slots: Contribution[] = [verifyPage, { id: 'Answer', slot: 'action', version: '1',
    load: () => { calls.push('answer'); throw Error() } }]
  const viewer = mountDashboard({ root: rootOf(host), route: page, scope, slots, now: () => 61000,
    read: section => {
      calls.push(section)
      return { state:'empty', value:[], validatedAtMs:1000 }
    } })
  assert.ok(viewer !== 'invalidRoute')
  assert.ok(host.find('No checks recorded yet.'))
  assert.ok(host.find('verify · Empty · 60s old at load'))
  viewer.replaceScope({ ...scope, grantRevision:'g2' }, { route:page, slots })
  assert.ok(host.find('Verification results unavailable.'))
  assert.equal(host.find('No checks recorded yet.'),undefined)
  assert.deepEqual(calls,['verify'])
  viewer.dispose()
})

test('validate initial and later selections, preserve Timeline first, load Build Order only on demand', () => {
  const host = new Item()
  const loaded: string[] = []
  const slots = ['Build Order','Projects','Features','Gateways','Workflows','Timeline','Gantt','List','Kanban'].map(id =>
    ({ ...graph, id, mount() { loaded.push(id); return () => {} } }))
  const options = { root:rootOf(host), scope, slots,
    allows: (next: SlotContext['route']) => next.path.length === 0 }
  for (const value of [{ ...route, view:'absent' }, { ...route, path:['private'] }, { ...route, scrollTop:NaN }])
    assert.equal(mountDashboard({ ...options, route:value }), 'invalidRoute')
  assert.equal(host.children.length,0)
  const viewer = mountDashboard({ ...options, route:{ ...route, view:'/' } })
  assert.ok(viewer !== 'invalidRoute')
  assert.deepEqual(loaded,['Timeline'])
  assert.equal(viewer.navigate({ ...route, path:['private'] }),false)
  host.find('Build Order')!.click()
  assert.deepEqual(loaded,['Timeline','Build Order'])
  host.find('Home')!.click()
  assert.deepEqual(loaded,['Timeline','Build Order','Timeline'])
  viewer.dispose()
})

test('simulated B uses shared local observations after A is gone, including delayed media, scroll, reload and disconnect', t => {
  const events: string[] = []
  t.mock.method(globalThis, 'fetch', (target: string) => {
    events.push('transport ' + target)
    return Promise.resolve(new Response('saved'))
  })
  function sync(cause: 'scheduled' | 'viewer') {
    events.push(cause + ' job', cause + ' admission')
    void fetch('fixture:REST')
    void fetch('fixture:GraphQL')
  }
  function trace(viewers: number, fault?: 'delayed' | 'substitution') {
    events.length = 0
    if (fault !== 'substitution') sync('scheduled')
    const callbacks: (() => void)[] = []
    let listeners = 0, actions = 0, localReads = 0
    const record = { state:'ready' as const, value:'2 tickets · 4 min remaining', validatedAtMs:1000 }
    const slots: Contribution[] = [
      { ...graph, mount({ root, read, signal }) {
        listeners++
        const board = read('board')
        root.textContent = board.state === 'ready' ? String(board.value) : 'Unknown'
        root.addEventListener('scroll', () => { read('history') }, { signal })
        callbacks.push(() => {
          read('media')
          if (fault === 'delayed' || (fault === 'substitution' && !events.length)) sync('viewer')
        })
        return () => { listeners-- }
      } },
      { ...widget, mount({ read }) { read('settings'); return () => {} } },
      { id:'change', version:'1', slot:'action', mount() { actions++; return () => { actions-- } } },
    ]
    // Shared owner, with a known empty history and a missing gateway instead of a network fallback.
    const read: SlotContext['read'] = name => {
      localReads++
      if (name === 'board') return record
      if (name === 'history') return { state:'empty', value:[], validatedAtMs:1000 }
      return { state:'unavailable', reason:'missing source' }
    }
    const boards = Array.from({ length:viewers }, () => {
      const host = new Item()
      const viewer = mountDashboard({ root:rootOf(host), scope, route, slots, read, current:true, now:()=>2000 })
      assert.ok(viewer !== 'invalidRoute')
      return { host, viewer }
    })
    assert.equal(actions,viewers)
    for (const {host,viewer} of boards) {
      assert.ok(host.find('board · 1s old at load'))
      host.find('Reload')!.click()
      viewer.replaceScope(scope, { route, slots, read, current:false, now:()=>62000 })
      assert.ok(host.find('board · 61s old at load'))
      assert.ok(host.find('settings · Unknown · missing source'))
      for (let i=0;i<20;i++) host.find(record.value)!.dispatchEvent(new Event('scroll'))
      assert.ok(host.find('board · 61s old at load  ·  history · Empty · 61s old at load'))
    }
    assert.equal(actions,0)
    assert.equal(listeners,viewers)
    for (const {viewer} of boards) viewer.dispose()
    assert.equal(listeners,0)
    const before = localReads
    for (const later of callbacks) later()
    assert.equal(localReads,before)
    return [...events]
  }
  const background = ['scheduled job','scheduled admission','transport fixture:REST','transport fixture:GraphQL']
  for (const count of [0,1,3,10,50]) assert.deepEqual(trace(count), background)
  assert.ok(trace(1,'delayed').length > background.length)
  const substitute = trace(1,'substitution')
  assert.equal(substitute.length,background.length)
  assert.notDeepEqual(substitute,background)
})

test('a second disposal cannot wipe a replacement viewer in the same host', () => {
  const host = new Item()
  const slots = [{ ...graph, mount: () => () => {} }]
  const first = open(host, slots)
  first.dispose()
  const replacement = open(host, slots)
  first.dispose()
  assert.ok(host.find('Build Order'))
  replacement.dispose()
})

test('a changed import or duplicate ID cannot substitute an action for a panel', async () => {
  const host = new Item()
  let effects = 0
  const mount = () => { effects++; return () => {} }
  const swapped = { ...widget, slot: 'action' as const, mount }
  const page = { ...graph, mount: () => () => {} }
  const viewer = open(host, [page, { ...widget, load: async () => swapped }])
  await new Promise<void>(done => setImmediate(done))
  assert.ok(host.find('Request unavailable'))
  viewer.replaceScope(scope, { route, slots: [page, swapped, { ...widget, mount }], current: true })
  await new Promise<void>(done => setImmediate(done))
  assert.equal(effects,0)
  assert.ok(host.find('Build Order'))
  viewer.dispose()
})

test('reload expires the entire frame before running the first cleanup. Closing one panel keeps the page active.', () => {
  const host = new Item()
  let page: SlotContext | undefined, panel: SlotContext | undefined
  const retained: boolean[] = []
  const viewer = open(host, [
    { ...graph, mount(context) {
      page = context
      const observe = () => retained.push(panel?.signal.aborted === false)
      context.signal.addEventListener('abort', observe, { once: true })
      return observe
    } },
    { ...widget, mount(context) { panel = context; return () => {} } },
  ])
  viewer.hide('Request')
  assert.equal(page!.signal.aborted,false)
  assert.equal(panel!.signal.aborted,true)
  host.find('Request')!.click()
  const old = panel
  host.find('Reload')!.click()
  assert.equal(old!.signal.aborted,true)
  assert.equal(panel!.signal.aborted,false)
  assert.deepEqual(retained,[false,false])
  viewer.dispose()
  assert.deepEqual(retained,[false,false,false,false])
})

test('losing the selected path stops reads and reload retires the page without remounting', () => {
  const host = new Item()
  let grant = true, mounts = 0, reads = 0
  let captured: SlotContext | undefined
  const viewer = mountDashboard({
    root: rootOf(host), scope, route: { ...route, path: ['42'] }, allows: () => grant,
    slots: [{ ...graph, mount(context) {
      mounts++
      captured = context
      context.root.textContent = 'private details'
      return () => {}
    } }],
    read() { reads++; return { state:'ready', value:'sensitive', validatedAtMs: 42 } },
  })
  assert.ok(viewer !== 'invalidRoute' && captured)
  assert.equal(captured.read('ticket').state, 'ready')
  grant = false
  const denied = captured.read('ticket')
  host.find('Reload')!.click()
  assert.deepEqual([mounts, reads, denied.state, captured.signal.aborted, !!host.find('private details')],
    [1, 1, 'unavailable', true, false])
  assert.ok(host.find('This view is no longer available.'))
  viewer.dispose()
})
