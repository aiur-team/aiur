import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { mountBuildProjects, type ProjectBuild, type ProjectChoice } from './src/build-projects.ts'
import { duration } from './src/build-readings.ts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'

// The page, clock, grants and connection are simulated. Focus and layout are checked in examples/build/recovery.mjs.
async function display(t: TestContext, options: Partial<BuildHost> = {}) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  frame.stamp.expiresAtMs = frame.now + 30_000
  const timers = new Map<number, () => void>()
  Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{
    setTimeout(run: () => void) { timers.set(timers.size+1,run); return timers.size } }) })
  // This listener is older than the ones that Build adds.
  let ending = () => {}
  const life = new AbortController(), asked: BuildStamp[] = [], tickets: string[] = [], drawn: string[] = []
  life.signal.addEventListener('abort',()=>ending())
  const link = { now:frame.now, online:true, stamp:frame.stamp as BuildStamp | null, answers:frame.answers }
  const host: BuildHost = {
    path:'/build', binding:frame.binding, signal:life.signal, view:'Kanban',
    now:()=>link.now, current:()=>link.stamp,
    read:filter=>link.online ? link.answers.find(({ result })=>result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null : null,
    ticket:({ key, root })=>{ tickets.push(key.ticket); root.append(Object.assign(document.createElement('p'),{ textContent:'Private ticket' })) },
    panels:{ workers:view=>{
      drawn.push('workers')
      if (!view.current()) return
      open = ()=>view.open('5',row().identity.generation,view.root)
      filter = ()=>view.filter('lane',row().lane!)
    } },
    ...options,
  }
  let open = () => {}, filter = () => {}
  const row = () => {
    const { result } = link.answers[0]
    assert(result.kind === 'ready')
    return Object.values(result.sections).flat().find(item=>item.id === '5')!
  }
  const view = mountBuild(root as unknown as HTMLElement,host)
  if (view === 'invalidRoute') assert.fail('Invalid mount')
  t.after(view.dispose)
  const has = (css: string) => root.querySelectorAll('.'+css)
  return { root, frame, life, host, link, view, asked, tickets, drawn, timers, has, open:()=>open(), filter:()=>filter(),
    filtered:()=>has('bd-fclear').length > 0,
    text:()=>root.all().map(item=>item.textContent).join('\n'),
    cards:()=>has('bd-card').length,
    onEnd(run: () => void) { ending = run },
    /** Permit this snapshot for some time after now. */
    allow(ms: number) {
      const untilMs = link.now + ms
      host.retain = stamp=>{ asked.push(stamp); return { stamp:{ ...stamp }, untilMs } }
      assert(view.refresh())
      return untilMs
    },
    newer(times = 1) {
      const stamp = { ...frame.stamp, generation:frame.stamp.generation+times }
      link.stamp = stamp
      link.answers = frame.answers.map(({ result })=>{
        assert(result.kind === 'ready')
        return { stamp, result:{ ...result, generation:stamp.generation } }
      })
    } }
}

type Shown = Awaited<ReturnType<typeof display>>
function cleared(h: Shown, why: string) {
  assert.equal(h.cards(),0,why)
  assert.equal(h.has('bd-offline').some(item=>item.all().some(part=>part.textContent.includes('snapshot'))),false,why)
  assert.equal(h.text().includes('Private ticket'),false,why)
  assert(h.text().includes('Build unavailable'),why)
}
const lost: [string, (h: Shown) => void][] = [
  ['reading gone',h=>{ h.link.online = false }],
  ['reading throws',h=>{ h.host.read = ()=>{ throw Error('Offline') } }],
  ['access unknown',h=>{ h.link.stamp = null }],
  ['access throws',h=>{ h.host.current = ()=>{ throw Error('Offline') } }],
  ['expired',h=>{ h.link.now = h.frame.stamp.expiresAtMs }],
]

test('without a host decision every loss still clears the board, the ticket and its selection', async t => {
  for (const [name,lose] of lost) {
    const h = await display(t)
    h.open()
    assert.deepEqual(h.tickets,['5'])
    lose(h)
    assert.equal(h.view.refresh(),false,name)
    cleared(h,name)
    assert.equal(h.has('bd-offline').length,0,name+' adds no control that the host did not offer')
    Object.assign(h.link,{ online:true, now:h.frame.now })
    h.host.current = ()=>h.link.stamp
    h.newer()
    h.host.read = filter=>h.link.answers.find(({ result })=>result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null
    assert(h.view.refresh(),name)
    assert.deepEqual(h.tickets,['5'],name+' does not reopen the ticket')
  }
})

test('a current decision for the exact snapshot keeps only inert cards after each kind of loss', async t => {
  for (const [name,lose] of lost) {
    const h = await display(t)
    h.allow(60_000)
    h.open()
    const cards = h.cards()
    h.drawn.length = h.asked.length = 0
    lose(h)
    assert.equal(h.view.refresh(),false,name)
    assert.equal(h.cards(),cards,name)
    assert(cards > 0)
    assert(h.text().includes('Connection lost. Read-only snapshot.'),name)
    assert(h.has('bd-card').every(card=>card.getAttribute('role') !== 'button'),name+' opens nothing')
    assert.equal(h.text().includes('Private ticket'),false,name+' closes the ticket')
    assert.deepEqual(h.drawn,[],name+' draws no panel')
    assert(h.asked.length > 0)
    for (const stamp of h.asked) assert.deepEqual(stamp,h.frame.stamp,name+' names the exact snapshot')
  }
})

test('any answer but a finite one for this snapshot clears at once', async t => {
  const answers: [string, (h: Shown) => ReturnType<NonNullable<BuildHost['retain']>>][] = [
    ['none',()=>null],
    ['ended',h=>({ stamp:h.frame.stamp, untilMs:h.link.now })],
    ['endless',h=>({ stamp:h.frame.stamp, untilMs:Infinity })],
    ['not a time',h=>({ stamp:h.frame.stamp, untilMs:NaN })],
    ['another generation',h=>({ stamp:{ ...h.frame.stamp, generation:h.frame.stamp.generation+1 }, untilMs:h.link.now+60_000 })],
    ['another grant',h=>({ stamp:{ ...h.frame.stamp, grant:'other' }, untilMs:h.link.now+60_000 })],
    ['another person',h=>({ stamp:{ ...h.frame.stamp, actor:'other' }, untilMs:h.link.now+60_000 })],
    ['error',()=>{ throw Error('Offline') }],
  ]
  for (const [name,answer] of answers) {
    const h = await display(t)
    h.allow(60_000)
    h.open()
    h.link.online = false
    h.host.retain = ()=>answer(h)
    assert.equal(h.view.refresh(),false,name)
    cleared(h,name)
    // A permission that comes later has nothing left to show.
    h.host.retain = stamp=>({ stamp, untilMs:h.link.now+60_000 })
    assert.equal(h.view.refresh(),false,name)
    cleared(h,name+', then allowed')
  }
})

test('a replaced grant clears before the host is asked, and an ended session leaves nothing', async t => {
  const h = await display(t)
  h.allow(60_000)
  h.open()
  h.asked.length = 0
  h.link.stamp = { ...h.frame.stamp, grantRevision:'b' }
  assert.equal(h.view.refresh(),false)
  cleared(h,'replaced')
  assert.deepEqual(h.asked,[])

  const held = await display(t)
  held.allow(60_000)
  held.link.online = false
  held.view.refresh()
  assert(held.cards() > 0)
  held.life.abort()
  assert.equal(held.root.children.length,0)
  assert.equal(held.view.refresh(),false)
  assert.equal(held.root.children.length,0)
})

test('withdrawing the decision clears on the next page event, timer or refresh', async t => {
  const events: [string, (h: Shown) => void][] = [
    ['page shown again',()=>{ document.dispatchEvent(new Event('visibilitychange')) }],
    ['window focused',()=>{ window.dispatchEvent(new Event('focus')) }],
    ['page restored',()=>{ window.dispatchEvent(new Event('pageshow')) }],
    ['timer',h=>{ [...h.timers.values()].at(-1)!() }],
    ['refresh',h=>{ h.view.refresh() }],
  ]
  for (const [name,act] of events) {
    const h = await display(t)
    h.allow(60_000)
    h.link.online = false
    h.view.refresh()
    act(h)
    assert(h.cards() > 0,name+' alone keeps it')
    h.host.retain = ()=>null
    act(h)
    cleared(h,name)
  }
})

test('the end time can move earlier but never later, whatever the clock does', async t => {
  const still = t.mock.method(performance,'now',()=>1_000)
  const h = await display(t)
  const untilMs = h.allow(60_000)
  h.link.online = false
  h.view.refresh()
  h.host.retain = stamp=>({ stamp, untilMs:untilMs+600_000 })
  h.link.now = untilMs-1
  h.view.refresh()
  assert(h.cards() > 0,'one millisecond left')
  h.link.now = untilMs
  h.view.refresh()
  cleared(h,'a later answer extends nothing')
  still.mock.restore()

  // The host's date moves back or stops. The browser's steady timer continues.
  for (const back of [30_000,0]) {
    let steady = 1_000
    const clock = t.mock.method(performance,'now',()=>steady)
    const h = await display(t)
    h.allow(60_000)
    h.link.online = false
    h.view.refresh()
    h.link.now -= back
    steady += 59_999
    h.view.refresh()
    assert(h.cards() > 0)
    steady += 1
    h.view.refresh()
    cleared(h,back ? 'clock moved back' : 'clock stopped')
    clock.mock.restore()
  }
})

test('an expired reading stays expired after the clock moves back, with or without a decision', async t => {
  for (const allowed of [false,true]) {
    const h = await display(t)
    if (allowed) h.allow(1_000)
    const start = h.link.now
    h.link.now = h.frame.stamp.expiresAtMs + (allowed ? 1_000 : 0)
    assert.equal(h.view.refresh(),false)
    cleared(h,'expired')
    h.link.now = start
    assert.equal(h.view.refresh(),false,'the same reading cannot come back')
    cleared(h,'moved back')
    h.newer()
    assert(h.view.refresh(),'a newer reading can')
    assert(h.cards() > 0)
  }
})

test('a live reading keeps its end when the clock moves back before it and then partly recovers', async t => {
  let steady = 1_000
  t.mock.method(performance,'now',()=>steady)
  const h = await display(t), { expiresAtMs } = h.frame.stamp, left = expiresAtMs-h.link.now
  assert(h.view.refresh())
  h.link.now -= 60_000
  steady += left-1
  assert(h.view.refresh(),'one millisecond left')
  steady += 1
  assert.equal(h.view.refresh(),false)
  cleared(h,'ended behind the clock')
  h.link.now = expiresAtMs-1
  assert.equal(h.view.refresh(),false,'a clock that is still early revives nothing')
  cleared(h,'partly recovered')
})

test('a new reading brings back the same view and the ticket that was open, not one that was closed', async t => {
  const h = await display(t)
  h.allow(60_000)
  h.filter()
  assert(h.filtered())
  h.open()
  h.link.online = false
  h.view.refresh()
  h.link.online = true
  h.newer()
  assert(h.view.refresh())
  assert.deepEqual(h.tickets,['5','5'])
  assert(h.filtered())
  assert.equal(h.has('bd-offline').length,0)

  // The same number in another generation is another ticket.
  h.link.online = false
  h.view.refresh()
  h.link.online = true
  h.newer(2)
  h.link.answers = structuredClone(h.link.answers)
  for (const { result } of h.link.answers) if (result.kind === 'ready') {
    for (const item of Object.values(result.sections).flat()) if (item.id === '5') item.identity = { ...item.identity, generation:'reopened' }
  }
  assert(h.view.refresh())
  assert.deepEqual(h.tickets,['5','5'])
})
function row(h: Shown) {
  for (const { result } of h.link.answers) if (result.kind === 'ready') {
    for (const item of Object.values(result.sections).flat()) if (item.id === '5') return item
  }
  assert.fail('Missing ticket')
}

test('Reconnect tries once at a time and a late result changes nothing', async t => {
  const h = await display(t), tries: (PromiseWithResolvers<void> & { signal: AbortSignal })[] = []
  h.host.reconnect = signal=>{ const wait = Promise.withResolvers<void>(); tries.push({ ...wait, signal }); return wait.promise }
  h.allow(60_000)
  h.link.online = false
  h.view.refresh()
  const control = () => h.root.all().find(item=>item.textContent.startsWith('Reconnect'))!
  const press = () => control().dispatchEvent(new Event('click'))
  const settle = () => new Promise(done=>setImmediate(done))
  press()
  press()
  assert.equal(tries.length,1)
  assert.equal(control().textContent,'Reconnecting…')
  tries[0].reject(Error('Offline'))
  await settle()
  assert(h.text().includes('Could not reconnect. Read-only snapshot.'))
  assert(h.cards() > 0)

  // The host answers, but there is still no newer reading.
  press()
  tries[1].resolve()
  await settle()
  assert.equal(control().textContent,'Reconnect')
  press()
  h.link.online = true
  h.newer()
  assert(h.view.refresh(),'the host refreshed first')
  assert(tries[2].signal.aborted)
  let reads = 0
  const { read } = h.host
  h.host.read = filter=>{ reads++; return read(filter) }
  tries[2].resolve()
  await settle()
  assert.equal(reads,0,'the late answer reads nothing')

  h.link.online = false
  h.view.refresh()
  press()
  h.view.dispose()
  assert(tries[3].signal.aborted)
  tries[3].resolve()
  await settle()
  assert.equal(h.root.children.length,0)
})

test('one attempt ends after ten seconds and the next one can still succeed', async t => {
  const h = await display(t)
  h.host.reconnect = ()=>new Promise(()=>{})
  h.allow(60_000)
  h.link.online = false
  h.view.refresh()
  t.mock.timers.enable({ apis:['setTimeout'] })
  const control = h.root.all().find(item=>item.textContent === 'Reconnect')!
  control.dispatchEvent(new Event('click'))
  t.mock.timers.tick(9_999)
  assert.equal(control.textContent,'Reconnecting…')
  t.mock.timers.tick(1)
  await new Promise(done=>setImmediate(done))
  assert.equal(control.textContent,'Reconnect')
  h.host.reconnect = async()=>{ h.link.online = true; h.newer() }
  control.dispatchEvent(new Event('click'))
  await new Promise(done=>setImmediate(done))
  assert.equal(h.has('bd-offline').length,0)
  assert(h.cards() > 0)
})

test('a project keeps its own snapshot only while the viewer may still open that project', async t => {
  for (const end of ['grant','list','switch']) {
    const h = await display(t), area = document.createElement('div') as unknown as HTMLElement
    const { binding } = h.frame, { project,repository,instance,grant,grantRevision } = binding
    const first: ProjectChoice = { project,repository,instance,grant,grantRevision,name:'First' }
    const second = { ...first, project:'other', repository:'other', name:'Second' }
    let projects: ProjectChoice[] = [first,second], online = true, opened = 0, asked = 0
    const view = mountBuildProjects(area,{ viewer:binding, signal:h.life.signal, now:()=>h.link.now, requested:first,
      list:()=>({ actor:binding.actor, account:binding.account, expiresAtMs:h.link.now+60_000, projects }),
      open(choice,signal): ProjectBuild | null {
        if (opened++) return null
        return { path:'/build', view:'Kanban', binding:{ ...binding }, signal, now:()=>h.link.now, current:()=>h.frame.stamp,
          read:filter=>online ? h.host.read(filter) : null,
          retain:stamp=>{ asked++; return { stamp, untilMs:h.link.now+60_000 } } }
      } })
    assert(view !== 'invalidRoute')
    t.after(view.dispose)
    const settle = () => new Promise(done=>setImmediate(done)), page = area as unknown as Shown['root']
    const cards = () => page.querySelectorAll('.bd-card').length
    await settle()
    assert(cards() > 0)
    online = false
    view.refresh()
    assert(page.querySelector('.bd-offline'),end)
    assert(cards() > 0,end)
    asked = 0
    if (end === 'grant') projects = [{ ...first, grantRevision:'b' },second]
    if (end === 'list') projects = [second]
    if (end === 'switch') page.querySelectorAll('.bp-choice').find(item=>item.textContent === 'Second')!.dispatchEvent(new Event('click'))
    else view.refresh()
    await settle()
    assert.equal(cards(),0,end)
    assert.equal(page.querySelector('.bd-offline'),null,end)
    assert.equal(asked,0,end+' leaves nothing to ask about')
  }
})

test('the snapshot keeps the values that were shown when the host later edits its own reading', async t => {
  const h = await display(t), title = row(h).title
  h.allow(60_000)
  for (const { result } of h.link.answers) if (result.kind === 'ready') {
    for (const item of Object.values(result.sections).flat()) item.title = 'Edited later'
  }
  h.link.online = false
  h.view.refresh()
  assert(h.cards() > 0)
  assert(h.text().includes(title))
  assert.equal(h.text().includes('Edited later'),false)
  // Removing a row from the same object changes nothing either. A newer reading shows what the host has now.
  const cards = h.cards()
  for (const { result } of h.link.answers) if (result.kind === 'ready') result.sections.plan.length = 0
  h.view.refresh()
  assert.equal(h.cards(),cards)
  h.link.online = true
  h.newer()
  assert(h.view.refresh())
  assert(h.text().includes('Edited later'))
  assert(h.cards() < cards)
})

test('a replayed older reading cannot replace the snapshot of a newer one', async t => {
  const h = await display(t)
  h.newer(2)
  h.allow(60_000)
  const { answers, stamp } = h.link
  h.link.online = false
  h.view.refresh()
  h.link.online = true
  h.newer(1)
  assert.equal(h.view.refresh(),false)
  assert.equal(h.has('bd-offline').length,1)
  Object.assign(h.link,{ answers, stamp })
  assert(h.view.refresh(),'the reading that was shown is still valid')
})

test('one refresh commits one checked reading, so an expired one cannot follow a discarded newer one', async t => {
  // The host answers with the newer reading for some calls and then replays the expired one.
  for (let calls=1; calls<=8; calls++) {
    const h = await display(t), start = h.link.now, title = row(h).title
    const old = { stamp:h.link.stamp, answers:h.link.answers }
    h.host.retain = stamp=>({ stamp, untilMs:h.frame.stamp.expiresAtMs+60_000 })
    assert(h.view.refresh())
    h.link.now = h.frame.stamp.expiresAtMs
    h.view.refresh()
    assert.equal(h.has('bd-offline').length,1)
    h.link.now = start
    h.newer()
    h.link.answers = structuredClone(h.link.answers)
    for (const { result } of h.link.answers) if (result.kind === 'ready') {
      for (const item of Object.values(result.sections).flat()) item.title = 'Newer'
    }
    let left = calls
    const { read } = h.host, step = () => { if (!left--) Object.assign(h.link,old) }
    h.host.current = ()=>{ step(); return h.link.stamp }
    h.host.read = filter=>{ step(); return read(filter) }
    h.view.refresh()
    for (const again of [false,true]) {
      if (again) h.view.refresh()
      const live = h.has('bd-card').some(card=>card.getAttribute('role') === 'button')
      assert(!live || !h.text().includes(title),`expired reading shown live after ${calls} calls`)
    }
  }
})

test('a refresh inside the abort of a pending try keeps the newer board and starts no other try', async t => {
  for (const [name,end] of [
    ['refresh',(h: Shown)=>h.view.refresh()],
    ['lost decision',(h: Shown)=>{ h.host.retain = ()=>null; h.view.refresh() }],
  ] as const) {
    const h = await display(t)
    let calls = 0
    h.open()
    h.allow(60_000)
    h.link.online = false
    h.host.reconnect = signal=>{
      calls++
      signal.addEventListener('abort',()=>{
        h.link.online = true
        h.newer(2)
        h.root.all().filter(item=>item.textContent.startsWith('Reconnect')).forEach(item=>item.dispatchEvent(new Event('click')))
        assert(h.view.refresh(),name)
      })
      return new Promise(()=>{})
    }
    h.view.refresh()
    h.tickets.length = 0
    h.root.all().find(item=>item.textContent === 'Reconnect')!.dispatchEvent(new Event('click'))
    if (name === 'refresh') { h.link.online = true; h.newer() }
    end(h)
    await new Promise(done=>setImmediate(done))
    assert(h.cards() > 0,name)
    assert.equal(h.has('bd-offline').length + h.has('kb-unavailable').length,0,name)
    assert.equal(h.root.querySelectorAll('.bd-vp').length,1,name)
    assert.equal(calls,1,name)
    // The decision still allows the snapshot in the first case, so the newer board opens its ticket.
    assert.equal(h.tickets.length,name === 'refresh' ? 1 : 0,name+' ticket')
    assert.equal(h.view.refresh(),true,name)
  }
})

test('Reconnect calls nothing once the session ended or was replaced, also before Build hears of it', async t => {
  for (const retained of [false,true]) for (const how of ['ended','replaced']) {
    const h = await display(t)
    let calls = 0
    h.host.reconnect = async()=>{ calls++ }
    if (retained) h.allow(60_000)
    h.link.online = false
    h.view.refresh()
    const control = h.root.all().find(item=>item.textContent === 'Reconnect')!
    const press = () => { control.dispatchEvent(new Event('click')) }
    if (how === 'ended') { h.onEnd(press); h.life.abort() }
    else { h.host.signal = new AbortController().signal; press() }
    assert.equal(calls,0,how+(retained ? ' with a snapshot' : ' without a snapshot'))
  }
})

test('the snapshot survives an Executor panel that asks for access while it closes', async t => {
  const h = await display(t), life: AbortSignal[] = []
  const answers: boolean[] = []
  h.host.executor = ({ root,signal })=>{
    root.append(document.createElement('footer'))
    life.push(signal)
    let shown: { current(): boolean } | undefined
    signal.addEventListener('abort',()=>answers.push(shown!.current()))
    return view=>{ shown = view }
  }
  h.allow(60_000)
  h.link.now = h.frame.stamp.expiresAtMs
  h.host.retain = stamp=>({ stamp, untilMs:h.link.now+60_000 });
  [...h.timers.values()].at(-1)!()
  assert(life.at(-1)!.aborted)
  assert.deepEqual(answers,[false])
  assert(h.cards() > 0,'the snapshot stays')
  assert.equal(h.has('bd-offline').length,1)
  assert.equal(h.root.querySelector('footer'),null)
})

test('a clock that fails while the age is drawn leaves no board without a timer', async t => {
  // Each number of good answers before the clock fails.
  for (let good=0; good<6; good++) {
    const h = await display(t), { now } = h.host
    h.allow(60_000)
    h.link.online = false
    h.view.refresh()
    let left = good
    h.host.now = ()=>{ if (!left--) throw Error('Clock'); return now() }
    const before = h.timers.size
    let failed = false
    try { [...h.timers.values()].at(-1)!() } catch { failed = true }
    assert.equal(failed,false,'fails inside after '+good)
    assert(!h.cards() || h.timers.size > before,'a board without a timer after '+good)
  }
})

test('a try that ends its own session settles and leaves no timer', async t => {
  for (const how of ['abort','dispose']) {
    const h = await display(t), open = new Set<unknown>()
    const { setTimeout:start, clearTimeout:stop } = globalThis
    t.mock.method(globalThis,'setTimeout',(run: () => void, ms: number) => { const id = start(run,ms); open.add(id); return id })
    t.mock.method(globalThis,'clearTimeout',(id: NodeJS.Timeout) => { open.delete(id); stop(id) })
    h.host.reconnect = ()=>{ how === 'abort' ? h.life.abort() : h.view.dispose(); return new Promise(()=>{}) }
    h.link.online = false
    h.view.refresh()
    h.root.all().find(item=>item.textContent === 'Reconnect')!.dispatchEvent(new Event('click'))
    await new Promise(done=>setImmediate(done))
    assert.equal(open.size,0,how)
    assert.equal(h.root.children.length,0,how)
    t.mock.restoreAll()
  }
})

test('host code that ends, replaces or refreshes Build during the decision leaves one safe view', async t => {
  for (const during of ['abort','replace','refresh','dispose']) {
    const h = await display(t)
    h.allow(60_000)
    h.link.online = false
    let depth = 0
    h.host.retain = stamp=>{
      if (during === 'abort') h.life.abort()
      else if (during === 'replace') h.host.signal = new AbortController().signal
      else if (during === 'dispose') h.view.dispose()
      else if (!depth++) h.view.refresh()
      return { stamp, untilMs:h.link.now+60_000 }
    }
    assert.equal(h.view.refresh(),false,during)
    if (during === 'refresh') assert(h.has('bd-offline').length + h.has('kb-unavailable').length === 1,during)
    else assert.equal(h.root.children.length,0,during)
  }
})

const press = (h: Shown) => h.root.all().find(item=>item.textContent === 'Reconnect')!.dispatchEvent(new Event('click'))
const isLive = (h: Shown) => h.has('bd-card').some(card=>card.getAttribute('role') === 'button')

test('a settled try cannot retire a board that arrived before its continuation', async t => {
  for (const kept of [true,false]) for (let turns=0; turns<=6; turns++) {
    const h = await display(t), at = `${kept} · ${turns}`
    if (kept) h.allow(60_000)
    let settle = () => {}
    h.host.reconnect = ()=>new Promise<void>(done=>{ settle = done })
    h.link.online = false
    h.view.refresh()
    press(h)
    settle()
    for (let i=0; i<turns; i++) await Promise.resolve()
    h.link.online = true
    h.newer()
    // The try may already have brought this reading back itself.
    h.view.refresh()
    assert(isLive(h),at)
    h.link.online = false
    await new Promise(done=>setImmediate(done))
    assert(isLive(h),at+' keeps the newer board')
  }
})

test('a host callback is not called when reading it ended the session', async t => {
  for (const name of ['reconnect','retain'] as const) {
    const h = await display(t)
    let calls = 0, end = false
    h.allow(60_000)
    const { retain } = h.host
    const run = name === 'retain' ? (stamp: BuildStamp)=>{ calls++; return retain!(stamp) } : ()=>{ calls++ }
    Object.defineProperty(h.host,name,{ configurable:true, get() { if (end) h.life.abort(); return run } })
    if (name === 'retain') h.host.reconnect = async ()=>{}
    h.link.online = false
    h.view.refresh()
    assert.equal(h.has('bd-offline').length,1)
    calls = 0
    end = true
    press(h)
    await new Promise(done=>setImmediate(done))
    assert.equal(calls,0,name)
    assert.equal(h.root.children.length,0,name)
  }
})

test('a refresh while Build reads a host callback leaves only the newer board', async t => {
  for (const name of ['reconnect','retain'] as const) for (let nth=1; nth<=6; nth++) {
    const h = await display(t), at = `${name} · ${nth}`
    h.allow(60_000)
    const value = name === 'retain' ? h.host.retain : async ()=>{}
    let reads = 0, back = false
    Object.defineProperty(h.host,name,{ configurable:true, get() {
      if (++reads === nth) {
        h.link.online = back = true
        h.newer()
        assert(h.view.refresh(),at)
      }
      return value
    } })
    h.link.online = false
    h.view.refresh()
    if (!back) continue
    assert(isLive(h),at)
    assert.equal(h.root.querySelectorAll('.bd-vp').length,1,at)
    assert.equal(h.has('bd-offline').length + h.has('kb-unavailable').length,0,at)
  }
  // The same while a board is drawn. The copy must belong to the board on the page.
  const h = await display(t), asked: number[] = []
  let nested = false
  Object.defineProperty(h.host,'retain',{ configurable:true, get() {
    if (!nested) { nested = true; h.newer(); h.view.refresh() }
    return (stamp: BuildStamp)=>{ asked.push(stamp.generation); return { stamp, untilMs:h.link.now+60_000 } }
  } })
  h.view.refresh()
  h.link.online = false
  h.view.refresh()
  assert(asked.length > 0)
  assert(asked.every(value=>value === h.frame.stamp.generation+1),'asks about the newer board only')
})

test('a live board ends by the steady timer when the host clock stops, slows down or moves back', async t => {
  let steady = performance.now()
  t.mock.method(performance,'now',()=>steady)
  const clocks: [string,(h: Shown,part: number)=>void][] = [
    ['stopped',()=>{}],
    ['slower',h=>{ h.link.now += 1 }],
    ['moved back',(h,part)=>{ h.link.now = h.frame.now + (part === 1 ? 1_000 : 500) }],
  ]
  for (const [name,move] of clocks) for (const slow of [false,true]) {
    const h = await display(t), ttl = h.frame.stamp.expiresAtMs - h.frame.now, at = `${name} · ${slow}`
    if (slow) {
      // A long read counts too, because the time was taken before it.
      h.newer()
      const { read } = h.host
      let first = true
      h.host.read = filter=>{ if (first) steady += ttl/2; first = false; return read(filter) }
      h.view.refresh()
    }
    for (let part=1; part<=(slow ? 1 : 3); part++) {
      assert(isLive(h),at)
      steady += ttl/4
      move(h,part);
      [...h.timers.values()].at(-1)!()
    }
    assert(isLive(h),at+' before its end')
    steady += ttl/4 + 1
    move(h,4)
    // The timer can run late. An action before it must not open anything.
    h.open()
    assert.deepEqual(h.tickets,[],at);
    [...h.timers.values()].at(-1)!()
    cleared(h,at)
  }
})

test('a clock that fails in the expiry timer never leaves a live board without a timer', async t => {
  for (const fail of [()=>{ throw Error('Clock') },()=>NaN]) for (let nth=1; nth<=4; nth++) {
    const h = await display(t), { now } = h.host, before = h.timers.size
    let reads = 0
    h.host.now = ()=>++reads >= nth ? fail() : now();
    [...h.timers.values()].at(-1)!()
    if (isLive(h)) assert(h.timers.size > before,`a new timer after ${nth} reads`)
    else cleared(h,String(nth))
  }
})

test('a newer accepted plan retires the older copy, whatever happens to its own', async t => {
  const cases: [string,(h: Shown)=>void][] = [
    ['retain left out',h=>{
      const { retain } = h.host
      delete h.host.retain
      h.newer()
      h.view.refresh()
      h.host.retain = retain
    }],
    ['a board that cannot be copied',h=>{
      h.newer()
      const { result } = h.link.answers[0]
      assert(result.kind === 'ready')
      Object.assign(result,{ extra:()=>{} })
      h.view.refresh()
    }],
    ['lost while it was painted',h=>{
      h.newer()
      const { read } = h.host
      let end = false
      Object.defineProperty(h.host,'runs',{ configurable:true, get() { end = true; h.link.online = false; h.host.current = ()=>{ throw Error('Offline') } } })
      h.host.read = filter=>end ? null : read(filter)
      h.view.refresh()
    }],
  ]
  for (const [name,act] of cases) {
    const h = await display(t), asked: number[] = [], title = row(h).title
    h.host.retain = stamp=>{ asked.push(stamp.generation); return { stamp, untilMs:h.link.now+60_000 } }
    assert(h.view.refresh())
    act(h)
    for (const { result } of h.link.answers) if (result.kind === 'ready') result.sections.plan.length = 0
    h.link.online = false
    h.view.refresh()
    assert.equal(asked.includes(h.frame.stamp.generation),false,name+' never asks for the older plan')
    if (name !== 'lost while it was painted') cleared(h,name)
    else assert.equal(h.text().includes(title),false,name)
  }
})

test('a host callback that cannot be read still ends the Executor, the ticket and every timer', async t => {
  const losses: [string,(h: Shown)=>void][] = [
    ['timer',h=>{ h.link.now = h.frame.stamp.expiresAtMs; [...h.timers.values()].at(-1)!() }],
    ['refresh',h=>{ h.link.online = false; h.view.refresh() }],
    ['access',h=>{ h.link.stamp = null; h.open() }],
  ]
  for (const [name,lose] of losses) for (const broken of [['retain'],['reconnect'],['retain','reconnect']]) {
    let panel: AbortSignal | undefined
    const at = name+' · '+broken.join(), h = await display(t,{ reconnect:async ()=>{},
      executor:({ root, signal })=>{
        panel = signal
        root.append(Object.assign(document.createElement('textarea'),{ textContent:'Private draft' }))
        return ()=>{}
      } })
    h.allow(60_000)
    h.open()
    assert(h.text().includes('Private draft'))
    for (const key of broken) Object.defineProperty(h.host,key,{ configurable:true, get() { throw Error('Host') } })
    const timers = h.timers.size
    assert.doesNotThrow(()=>lose(h),at)
    assert(panel?.aborted,at)
    assert.equal(h.text().includes('Private draft'),false,at)
    assert.equal(h.text().includes('Private ticket'),false,at)
    assert.equal(h.text().includes('Reconnect'),!broken.includes('reconnect'),at)
    if (!broken.includes('retain')) { assert(h.cards() > 0,at); continue }
    cleared(h,at)
    assert.equal(h.timers.size,timers,at+' starts no timer')
  }
})

test('a reading that was already expired when Build first saw it needs a newer one', async t => {
  for (const [name,first] of [['mounted expired',true],['arrived expired',false]] as const) {
    let late = first
    const ended = Number.MAX_SAFE_INTEGER, h = await display(t,first ? { now:()=>late ? ended : h.link.now } : {})
    if (!first) { h.newer(); h.link.now = h.frame.stamp.expiresAtMs }
    assert.equal(h.view.refresh(),false,name)
    late = false
    h.link.now = h.frame.now
    assert.equal(h.view.refresh(),false,name+' stays expired')
    cleared(h,name)
    // The same generation cannot get a later end, and an older one cannot return.
    const stamp = { ...h.frame.stamp, generation:h.link.stamp!.generation, expiresAtMs:h.frame.stamp.expiresAtMs+60_000 }
    h.link.stamp = stamp
    h.link.answers = h.link.answers.map(item=>({ ...item, stamp }))
    assert.equal(h.view.refresh(),false,name+' with a later end')
    if (!first) {
      Object.assign(h.link,{ stamp:h.frame.stamp, answers:h.frame.answers })
      assert.equal(h.view.refresh(),false,name+' then an older one')
    }
    h.newer(2)
    assert(h.view.refresh(),name+' then a newer one')
    assert(isLive(h),name)
  }
})

test('a newer board that arrives while a loss clears the page opens without the old ticket, filter or draft', async t => {
  for (const how of ['lost decision','live loss']) {
    const panels: AbortSignal[] = []
    let drafts = 0
    const h = await display(t,{ executor:({ root,signal })=>{
      panels.push(signal)
      root.append(Object.assign(document.createElement('textarea'),{ textContent:'Draft '+ ++drafts }))
      return ()=>{}
    } })
    let armed = false
    const arrive = () => {
      if (!armed) return
      armed = false
      Object.assign(h.link,{ online:true, now:h.frame.now })
      h.newer(2)
      assert(h.view.refresh(),how)
    }
    if (how === 'lost decision') h.host.reconnect = signal=>{ signal.addEventListener('abort',arrive); return new Promise(()=>{}) }
    else h.host.ticket = ({ key,signal })=>{ h.tickets.push(key.ticket); signal.addEventListener('abort',arrive) }
    h.allow(60_000)
    h.filter()
    assert(h.filtered())
    h.open()
    const opened = h.tickets.length
    armed = true
    if (how === 'lost decision') {
      h.link.online = false
      h.view.refresh()
      h.root.all().find(item=>item.textContent === 'Reconnect')!.dispatchEvent(new Event('click'))
      h.host.retain = ()=>null
      h.view.refresh()
    } else {
      h.link.now = h.frame.stamp.expiresAtMs;
      [...h.timers.values()].at(-1)!()
    }
    assert.equal(armed,false,how)
    assert(isLive(h),how+' keeps the newer board')
    assert.equal(h.tickets.length,opened,how+' reopens no ticket')
    assert.equal(h.filtered(),false,how+' keeps no filter')
    assert(panels[0].aborted,how)
    assert.equal(h.text().includes('Draft 1'),false,how)
    assert(h.text().includes('Draft 2'),how)
  }
})

test('redrawing the same reading does not make its snapshot look new', async t => {
  const h = await display(t), base = readyAge(h)
  const age = () => h.has('bd-offline')[0].all().find(item=>item.textContent.endsWith(' old'))?.textContent
  h.allow(60_000)
  h.link.now += 10_000
  assert(h.view.refresh())
  h.link.online = false
  h.view.refresh()
  assert.equal(age(),duration(base+10_000)+' old')
  h.link.online = true
  h.newer()
  assert(h.view.refresh())
  h.link.online = false
  h.view.refresh()
  assert.equal(age(),duration(base)+' old','a newer reading has its own age')
})

function readyAge(h: Shown) {
  const { result } = h.link.answers[0]
  assert(result.kind === 'ready')
  return result.ageMs
}

test('a newer reading that arrives expired leaves the shown plan only with a decision for exactly that plan', async t => {
  const cases: [string,boolean,(h: Shown)=>void][] = [
    ['decision',true,()=>{}],
    ['no callback',false,h=>{ delete h.host.retain }],
    ['refused',false,h=>{ h.host.retain = ()=>null }],
    ['unknown',false,h=>{ h.host.retain = ()=>{ throw Error('Offline') } }],
    ['decision for the newer plan',false,h=>{ h.host.retain = ()=>({ stamp:h.link.stamp!, untilMs:h.link.now+60_000 }) }],
    ['changed grant',false,h=>{ h.link.stamp = { ...h.link.stamp!, grantRevision:'changed' } }],
  ]
  for (const [name,kept,change] of cases) {
    const h = await display(t), base = readyAge(h)
    h.allow(90_000)
    h.newer()
    h.link.now = h.frame.stamp.expiresAtMs
    change(h)
    h.asked.length = 0
    assert.equal(h.view.refresh(),false,name)
    assert.equal(isLive(h),false,name)
    if (!kept) { cleared(h,name); continue }
    assert(h.cards() > 0,name)
    for (const stamp of h.asked) assert.deepEqual(stamp,h.frame.stamp,name)
    assert(h.asked.length > 0)
    const age = () => h.has('bd-offline')[0].all().find(item=>item.textContent.endsWith(' old'))?.textContent
    assert.equal(age(),duration(base + h.frame.stamp.expiresAtMs - h.frame.now)+' old')
    // The clock moves back: the age and the expiry stay.
    h.link.now = h.frame.now
    assert.equal(h.view.refresh(),false,name)
    assert.equal(age(),duration(base + h.frame.stamp.expiresAtMs - h.frame.now)+' old')
    // A later refusal or a changed grant clears it.
    h.link.stamp = { ...h.link.stamp!, grantRevision:'changed' }
    h.view.refresh()
    cleared(h,name+' then a changed grant')
  }
})

test('a newer stamp whose data fails cannot bring back the expired older reading', async t => {
  for (const retained of [false,true]) for (const [kind,fail] of [['null',()=>null],['throws',()=>{ throw Error('Offline') }]] as const) {
    const h = await display(t), { read } = h.host, at = kind+' · '+retained
    const old = { stamp:h.link.stamp, answers:h.link.answers }
    if (retained) h.allow(90_000)
    h.link.now = h.frame.stamp.expiresAtMs
    h.newer()
    h.link.stamp = { ...h.link.stamp!, expiresAtMs:h.frame.stamp.expiresAtMs+30_000 }
    h.host.read = fail
    assert.equal(h.view.refresh(),false,at)
    const age = h.has('bd-offline')[0]?.all().find(item=>item.textContent.endsWith(' old'))?.textContent
    if (retained) assert.equal(age,duration(readyAge(h)+h.frame.stamp.expiresAtMs-h.frame.now)+' old',at)
    // The older plan stays only as the read-only copy that the host still allows.
    assert.equal(h.cards() > 0,retained,at)
    assert.equal(isLive(h),false,at)
    h.host.read = read
    h.link.now = h.frame.now
    Object.assign(h.link,old)
    assert.equal(h.view.refresh(),false,at+' replayed')
    window.dispatchEvent(new Event('focus'))
    assert.equal(h.has('bd-offline')[0]?.all().find(item=>item.textContent.endsWith(' old'))?.textContent,age,at+' keeps its age')
    assert.equal(isLive(h),false,at)
    h.newer(2)
    assert(h.view.refresh(),at)
  }
})

test('no card or group key stays on the page once the board may not be shown', async t => {
  const keys = (h: Shown) => h.root.all().flatMap(item=>[...Object.values(item.dataset),...item.attrs.values()]).map(String)
  for (const key of ['card','filter:Lane','ticket:secret:generation']) for (const how of ['no decision','decision ends','refused later']) {
    const h = await display(t,{ reconnect:async ()=>{} }), at = key+' · '+how
    if (how !== 'no decision') h.allow(60_000)
    const target = key === 'card' ? h.has('bd-card')[0] : h.root.all().find(item=>item.dataset.focus === 'view:Kanban')!
    if (key !== 'card') target.dataset.focus = key
    const name = target.dataset.focus!
    assert(name,at)
    target.focus()
    h.link.online = false
    h.view.refresh()
    const control = h.root.all().find(item=>item.textContent === 'Reconnect')!
    // The browser moves the focus here by itself. See examples/build/recovery.mjs.
    control.focus()
    assert.equal(control.dataset.focus,'reconnect',at+' carries no key')
    if (how === 'decision ends') { h.link.now += 60_000; [...h.timers.values()].at(-1)!() }
    if (how === 'refused later') { h.host.retain = ()=>null; h.view.refresh() }
    cleared(h,at)
    assert.equal(keys(h).some(item=>item.includes(name)),false,at)
    h.link.online = true
    h.link.now = h.frame.now
    h.newer()
    assert(h.view.refresh(),at)
    assert.notEqual((document.activeElement as HTMLElement | null)?.dataset?.focus,name,at+' does not return to the old place')
  }
  // With a decision the key stays inside Build and focus returns to the same card.
  const h = await display(t,{ reconnect:async ()=>{} })
  h.allow(60_000)
  const card = h.has('bd-card')[0], name = card.dataset.focus
  card.focus()
  h.link.online = false
  h.view.refresh()
  h.root.all().find(item=>item.textContent === 'Reconnect')!.focus()
  h.link.online = true
  h.newer()
  assert(h.view.refresh())
  assert.equal((document.activeElement as HTMLElement | null)?.dataset?.focus,name)
})

test('a newer stamp from an earlier clock time does not make the snapshot younger or longer', async t => {
  const h = await display(t), base = readyAge(h)
  const age = () => h.has('bd-offline')[0].all().find(item=>item.textContent.endsWith(' old'))?.textContent
  h.allow(25_000)
  h.link.now += 20_000
  h.link.online = false
  h.view.refresh()
  assert.equal(age(),duration(base+20_000)+' old')
  h.link.now = h.frame.now
  h.newer()
  h.view.refresh()
  // Returning to the page draws the age again.
  window.dispatchEvent(new Event('focus'))
  assert.equal(age(),duration(base+20_000)+' old')
  h.link.now += 25_000
  h.view.refresh()
  cleared(h,'its first end')
})
