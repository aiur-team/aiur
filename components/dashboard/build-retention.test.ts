import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { mountBuild, type BuildHost, type BuildStamp, type BuildView } from './src/build.ts'

type Ticket = Parameters<NonNullable<BuildHost['ticket']>>[0]

// The page, both clocks, grants and connection are simulated. The real dialog is checked in examples/build/recovery.mjs.
async function display(t: TestContext) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  const life = new AbortController(), tickets: Ticket[] = [], views: BuildView[] = [], tries: PromiseWithResolvers<void>[] = []
  const timers = new Map<number,{ run(): void, at: number }>()
  let passed = 0, ids = 0, stamp: BuildStamp | null = { ...frame.stamp, expiresAtMs:frame.now + 600_000 }, online = true
  t.mock.method(performance,'now',()=>1_000 + passed)
  Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{
    setTimeout(run: () => void, ms: number) { timers.set(++ids,{ run, at:passed + ms }); return ids } }) })
  const { clearTimeout:stop } = globalThis
  t.mock.method(globalThis,'clearTimeout',(id: number)=>{ if (!timers.delete(id)) stop(id) })
  const state = { until:0, asked:0 }
  const host: BuildHost = {
    path:'/build', binding:frame.binding, signal:life.signal, view:'Kanban',
    now:()=>frame.now + passed, current:()=>stamp,
    read(filter) {
      const result = frame.answers.map(item=>item.result).find(result=>result.kind === 'ready' &&
        JSON.stringify(result.state.scope) === JSON.stringify(filter))
      return online && stamp && result?.kind === 'ready' ? { stamp, result:{ ...result, generation:stamp.generation } } : null
    },
    retain(stamp) { state.asked++; return state.until ? { stamp, untilMs:state.until } : null },
    reconnect() { const wait = Promise.withResolvers<void>(); tries.push(wait); return wait.promise },
    ticket(item) { tickets.push(item) },
    panels:{ status(view) { views.push(view) } },
  }
  const build = mountBuild(root as unknown as HTMLElement,host)
  if (build === 'invalidRoute') assert.fail('Invalid mount')
  t.after(build.dispose)
  const view = () => views.at(-1)!, rows = () => Object.values(view().board.sections).flat()
  return { root, frame, life, host, build, tickets, views, tries, state, view,
    now:()=>frame.now + passed,
    allow(ms: number) { state.until = frame.now + passed + ms },
    size:()=>rows().length,
    lanes:()=>rows().map(row=>row.lane),
    open(at = 0) { const row = rows()[at]; view().open(row.id,row.identity.generation,view().root) },
    openTickets:()=>tickets.filter(item=>!item.signal.aborted).map(item=>item.key.ticket),
    cut() { online = false },
    lose() { online = false; return build.refresh() },
    newer() { online = true; stamp = { ...(stamp ?? frame.stamp), generation:(stamp ?? frame.stamp).generation + 1, expiresAtMs:frame.now + passed + 600_000 } },
    /** The same plan comes back. */
    again() { online = true },
    grant(next: BuildStamp | null) { stamp = next },
    stamp:()=>stamp,
    cards:()=>root.querySelectorAll('.bd-card').length,
    button:()=>root.all().find(item=>item.textContent.startsWith('Reconnect'))!,
    status:()=>root.all().find(item=>item.attrs.get('role') === 'status' && item.textContent.includes('unavailable'))!,
    press() { this.button().dispatchEvent(new Event('click')) },
    settle:()=>new Promise(done=>setImmediate(done)),
    /** Move both clocks and run each timer at its time. */
    advance(ms: number) {
      const end = passed + ms
      for (;;) {
        const next = [...timers].filter(([,{ at }])=>at <= end).sort((a,b)=>a[1].at - b[1].at)[0]
        if (!next) break
        timers.delete(next[0])
        passed = Math.max(passed,next[1].at)
        next[1].run()
      }
      passed = end
    } }
}

test('every check moves the timer to an earlier end, so no page event is needed', async t => {
  for (const how of ['refresh','Reconnect','return to the page','five seconds']) {
    const h = await display(t)
    h.allow(60_000)
    h.lose()
    assert(h.cards() > 0,how)
    h.advance(1_000)
    h.allow(how === 'five seconds' ? 4_100 : 100)
    if (how === 'refresh') assert.equal(h.build.refresh(),false,how)
    if (how === 'Reconnect') h.press()
    if (how === 'return to the page') window.dispatchEvent(new Event('focus'))
    if (how === 'five seconds') h.advance(4_000)
    assert(h.cards() > 0,how)
    // A later answer extends nothing.
    h.allow(60_000)
    h.advance(99)
    assert(h.cards() > 0,how+' keeps the last millisecond')
    h.advance(1)
    assert.equal(h.cards(),0,how+' then ends')
    h.build.dispose()
  }
})

test('a snapshot that stays allowed is asked about once every five seconds', async t => {
  const h = await display(t)
  h.allow(60_000)
  h.lose()
  h.build.refresh()
  h.build.refresh()
  const { asked } = h.state
  h.advance(20_000)
  assert.equal(h.state.asked - asked,4)
  assert(h.cards() > 0)
})

test('a board drawn while a pending try ends gets the old selection only if the host still allows it', async t => {
  for (const withdrawn of [true,false]) for (const nested of [true,false]) {
    const h = await display(t), at = withdrawn+' · '+nested, all = h.size()
    let inner: boolean | undefined
    h.host.reconnect = signal=>{
      if (nested) signal.addEventListener('abort',()=>{
        if (withdrawn) h.state.until = 0
        h.newer()
        inner = h.build.refresh()
      })
      return new Promise(()=>{})
    }
    h.open(h.lanes().indexOf('docs'))
    h.allow(60_000)
    const menu = () => h.root.all().find(item=>item.dataset.focus === 'filter:Lane')!, popups = () => h.root.querySelectorAll('.bd-pop').length
    menu().dispatchEvent(new Event('click'))
    menu().focus()
    h.root.querySelector('.kb')!.scrollTop = 120
    // The connection ends while this choice draws the board again.
    h.cut()
    h.root.querySelectorAll('.bd-opt').find(item=>item.textContent.startsWith('docs'))!.dispatchEvent(new Event('click'))
    assert(h.button(),at)
    h.button().focus()
    h.press()
    if (withdrawn && !nested) h.state.until = 0
    h.newer()
    const first = h.stamp()!.generation
    h.views.length = 0
    const kept = !withdrawn
    assert.equal(h.build.refresh(),!nested,at)
    if (nested) assert.equal(inner,true,at)
    assert.equal(h.views.length,1,at+' draws one board')
    assert.equal(h.view().stamp.generation,first + (nested ? 1 : 0),at)
    assert.equal(h.view().current(),true,at)
    assert.equal(h.size() < all,kept,at+' filter')
    assert.equal(h.root.querySelector('.kb')!.scrollTop,kept ? 120 : 0,at+' reading place')
    assert.equal(h.openTickets().length,kept ? 1 : 0,at+' ticket')
    // A ticket that comes back takes the focus itself.
    if (!kept) assert.notEqual(document.activeElement,menu(),at+' focus')
    menu().dispatchEvent(new Event('focus'))
    assert.equal(popups(),kept ? 1 : 0,at+' menu')
    assert.equal(h.build.refresh(),true,at)
    assert.equal(h.openTickets().length,kept ? 1 : 0,at+' stays')
    h.build.dispose()
  }
})

test('a board drawn inside the decision keeps the ticket that it brought back', async t => {
  const h = await display(t)
  h.open()
  h.allow(60_000)
  h.lose()
  h.newer()
  const { retain } = h.host
  let inner: boolean | undefined
  h.host.retain = stamp=>{
    if (inner === undefined) { inner = false; inner = h.build.refresh() }
    return retain!(stamp)
  }
  assert.equal(h.build.refresh(),false)
  assert.equal(inner,true)
  assert.equal(h.openTickets().length,1)
  assert.equal(h.build.refresh(),true)
  assert.equal(h.openTickets().length,1)
})

test('a ticket that the person closed stays closed, whatever that close finds', async t => {
  type Shown = Awaited<ReturnType<typeof display>>
  const finds: [string,(h: Shown)=>void][] = [
    ['nothing',()=>{}],
    ['expired',h=>h.grant({ ...h.stamp()!, expiresAtMs:h.now() })],
    ['access unknown',h=>h.grant(null)],
    ['connection gone',h=>{ h.host.current = ()=>{ throw Error('Offline') } }],
  ]
  for (const [name,find] of finds) for (const order of ['close first','loss inside the close','no close']) {
    const h = await display(t), at = name+' · '+order, { current } = h.host
    h.open()
    h.allow(60_000)
    const item = h.tickets.at(-1)!, before = h.stamp()!
    find(h)
    // The dialog can run other callbacks before it reports the close.
    if (order === 'loss inside the close') item.current()
    if (order !== 'no close') item.close()
    h.host.current = current
    h.grant(before)
    h.newer()
    assert.equal(h.build.refresh(),true,at)
    assert.deepEqual(h.openTickets(),order === 'no close' ? [item.key.ticket] : [],at)
    h.build.dispose()
  }
})

test('only the ticket that is open can be closed, and the end of a paint is no close', async t => {
  const h = await display(t)
  h.open(0)
  const old = h.tickets.at(-1)!
  h.open(1)
  const now = h.tickets.at(-1)!.key.ticket
  assert.notEqual(now,old.key.ticket)
  old.close()
  assert.deepEqual(h.openTickets(),[now])
  assert.equal(h.build.refresh(),true)
  assert.deepEqual(h.openTickets(),[now])

  // A host can also clean up by calling close when Build ends its panel.
  h.host.ticket = item=>{ h.tickets.push(item); item.signal.addEventListener('abort',()=>item.close()) }
  h.build.refresh()
  h.build.refresh()
  assert.deepEqual(h.openTickets(),[now])
  h.allow(60_000)
  h.lose()
  h.newer()
  h.build.refresh()
  assert.deepEqual(h.openTickets(),[now])
})

test('a try without a snapshot that finds no reading says so in the same place', async t => {
  const h = await display(t)
  h.lose()
  const button = h.button(), status = h.status()
  assert.equal(status.textContent,'Build unavailable')
  button.focus()
  for (const answered of [true,false,true]) {
    h.press()
    assert.equal(button.textContent,'Reconnecting…')
    if (answered) h.tries.at(-1)!.resolve()
    else h.tries.at(-1)!.reject(Error('Offline'))
    await h.settle()
    assert.equal(h.status(),status,'the same live region')
    assert.equal(status.textContent,'Could not reconnect. Build unavailable')
    assert.equal(h.button(),button)
    assert.equal(button.textContent,'Reconnect')
    assert.equal(document.activeElement,button as unknown as Element)
    assert.equal(h.cards(),0)
  }
  h.press()
  h.newer()
  h.tries.at(-1)!.resolve()
  await h.settle()
  assert(h.cards() > 0)
  assert.equal(h.tries.length,4)
})

test('a newer refresh that finds nothing while a try ends leaves the notice in charge', async t => {
  for (const kept of [true,false]) {
    const h = await display(t)
    let inner: boolean | undefined
    h.host.reconnect = signal=>{
      signal.addEventListener('abort',()=>{ h.cut(); inner = h.build.refresh() })
      return new Promise(()=>{})
    }
    h.open()
    const { ticket } = h.tickets.at(-1)!.key
    if (kept) h.allow(60_000)
    h.lose()
    const button = h.button()
    button.focus()
    h.press()
    h.again()
    h.views.length = 0
    assert.equal(h.build.refresh(),false)
    assert.equal(inner,false)
    await h.settle()
    assert.equal(h.views.length,0,'draws nothing as live')
    assert.equal(h.cards() > 0,kept)
    assert.equal(h.openTickets().length,0)
    assert.equal(h.button(),button)
    assert.equal(button.textContent,'Reconnect')
    assert.equal(document.activeElement,button as unknown as Element)
    h.again()
    assert.equal(h.build.refresh(),true)
    assert.deepEqual(h.openTickets(),kept ? [ticket] : [])
    h.build.dispose()
  }
})

test('a try that succeeded is not ended by the refresh that follows it', async t => {
  const h = await display(t)
  let ended = 0
  const { reconnect } = h.host
  h.host.reconnect = signal=>{ signal.addEventListener('abort',()=>ended++); return reconnect!(signal) }
  h.lose()
  h.press()
  h.newer()
  h.tries.at(-1)!.resolve()
  await h.settle()
  assert(h.cards() > 0)
  assert.equal(ended,0)
})

test('closing a ticket whose reader refreshes Build closes the ticket that this refresh opened again', async t => {
  const h = await display(t), live = new Set<Ticket>()
  let peak = 0, refreshes = 0, listen = true, always = false
  // Like Ticket Details: the subscription ends first, then the close is reported.
  h.host.ticket = item=>{
    h.tickets.push(item)
    live.add(item)
    peak = Math.max(peak,live.size)
    item.signal.addEventListener('abort',()=>stop(item))
  }
  const stop = (item: Ticket)=>{
    if (!live.delete(item) || !listen) return
    listen = always
    refreshes++
    assert.equal(h.build.refresh(),true)
  }
  const rows = Object.values(h.view().board.sections).flat(), row = rows[0]
  const card = () => h.root.querySelectorAll('.bd-card').find(item=>item.dataset.focus === key)!
  const key = h.root.querySelectorAll('.bd-card').find(item=>item.dataset.id === row.id)!.dataset.focus
  h.view().open(row.id,row.identity.generation,card() as unknown as HTMLElement)
  const first = h.tickets.at(-1)!
  assert.equal(h.build.refresh(),false,'the reader drew a newer board')
  assert.deepEqual(h.openTickets(),[first.key.ticket])
  // Every stop from here on refreshes Build, also the one of the ticket that was opened again.
  listen = always = true
  const shown = h.tickets.at(-1)!
  stop(shown)
  assert.deepEqual(h.openTickets(),[first.key.ticket],'the refresh opened it again')
  shown.close()
  assert.deepEqual(h.openTickets(),[])
  assert.equal(live.size,0)
  assert.equal(document.activeElement,card() as unknown as Element,'the focus returns to the card')
  listen = always = false
  h.build.refresh()
  assert.deepEqual(h.openTickets(),[])
  h.open(1)
  const other = h.tickets.at(-1)!.key.ticket
  shown.close()
  first.close()
  assert.deepEqual(h.openTickets(),[other],'an older ticket closes nothing')
  assert(refreshes >= 3)
  assert.equal(peak,1)
})

test('a board that ends and refreshes Build never leaves two readers for one ticket', async t => {
  const h = await display(t), live = new Set<Ticket>()
  let peak = 0
  h.host.ticket = item=>{
    h.tickets.push(item)
    live.add(item)
    peak = Math.max(peak,live.size)
    item.signal.addEventListener('abort',()=>live.delete(item))
  }
  h.open()
  h.view().signal.addEventListener('abort',()=>h.build.refresh(),{ once:true })
  h.build.refresh()
  assert.equal(h.openTickets().length,1)
  assert.deepEqual([live.size,peak],[1,1])
})

test('a refresh that finds nothing lets the pending try go on', async t => {
  const h = await display(t)
  let ended = 0
  const { reconnect } = h.host
  h.host.reconnect = signal=>{ signal.addEventListener('abort',()=>ended++); return reconnect!(signal) }
  h.allow(60_000)
  h.lose()
  h.press()
  assert.equal(h.build.refresh(),false)
  assert.equal(ended,0)
  h.newer()
  h.tries.at(-1)!.resolve()
  await h.settle()
  assert.equal(h.view().current(),true)
})

test('a board drawn while an expired snapshot ends its try starts at its own place', async t => {
  const h = await display(t)
  let inner: boolean | undefined
  h.host.reconnect = signal=>{
    signal.addEventListener('abort',()=>{ h.newer(); inner = h.build.refresh() })
    return new Promise(()=>{})
  }
  h.root.querySelector('.kb')!.scrollTop = 120
  h.allow(2_000)
  h.lose()
  h.press()
  h.advance(2_000)
  assert.equal(inner,true)
  assert(h.cards() > 0)
  assert.equal(h.root.querySelector('.kb')!.scrollTop,0)
})

test('a ticket that opens while another one closes keeps the focus', async t => {
  const h = await display(t), field = h.root.sibling()
  h.host.ticket = item=>{
    h.tickets.push(item)
    if (h.tickets.length === 1) item.signal.addEventListener('abort',()=>h.open(1))
    else field.focus()
  }
  h.open(0)
  h.tickets[0].close()
  assert.deepEqual(h.openTickets(),[h.tickets[1].key.ticket])
  assert.equal(document.activeElement,field as unknown as Element)
})
