import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { mountBuildProjects, type ProjectBuild, type ProjectChoice } from './src/build-projects.ts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'

// The page, clock, grants and connection are simulated. Focus and layout are checked in examples/build/recovery.mjs.
async function display(t: TestContext, options: Partial<BuildHost> = {}) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  const timers = new Map<number, () => void>()
  Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{
    setTimeout(run: () => void) { timers.set(timers.size+1,run); return timers.size } }) })
  const life = new AbortController(), asked: BuildStamp[] = [], tickets: string[] = [], drawn: string[] = []
  const link = { now:frame.now, online:true, stamp:frame.stamp as BuildStamp | null, answers:frame.answers }
  const host: BuildHost = {
    path:'/build', binding:frame.binding, signal:life.signal, view:'Kanban',
    now:()=>link.now, current:()=>link.stamp,
    read:filter=>link.online ? link.answers.find(({ result })=>result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null : null,
    ticket:({ key, root })=>{ tickets.push(key.ticket); root.append(Object.assign(document.createElement('p'),{ textContent:'Private ticket' })) },
    panels:{ workers:view=>{ drawn.push('workers'); if (view.current()) open = ()=>view.open('5',row().identity.generation,view.root) } },
    ...options,
  }
  let open = () => {}
  const row = () => {
    const { result } = link.answers[0]
    assert(result.kind === 'ready')
    return Object.values(result.sections).flat().find(item=>item.id === '5')!
  }
  const view = mountBuild(root as unknown as HTMLElement,host)
  if (view === 'invalidRoute') assert.fail('Invalid mount')
  t.after(view.dispose)
  const has = (css: string) => root.querySelectorAll('.'+css)
  return { root, frame, life, host, link, view, asked, tickets, drawn, timers, has, open:()=>open(),
    text:()=>root.all().map(item=>item.textContent).join('\n'),
    cards:()=>has('bd-card').length,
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

  // The host's date moves back or stops. The browser's steady timer continues.
  for (const back of [30_000,0]) {
    const h = await display(t)
    let steady = performance.now()
    const clock = t.mock.method(performance,'now',()=>steady)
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
  const h = await display(t), { expiresAtMs } = h.frame.stamp, left = expiresAtMs-h.link.now
  let steady = performance.now()
  t.mock.method(performance,'now',()=>steady)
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
  h.open()
  h.link.online = false
  h.view.refresh()
  h.link.online = true
  h.newer()
  assert(h.view.refresh())
  assert.deepEqual(h.tickets,['5','5'])
  assert.equal(h.has('bd-offline').length,0)

  // The same number in another generation is another ticket.
  h.link.online = false
  h.view.refresh()
  h.link.online = true
  h.newer(2)
  row(h).identity = { ...row(h).identity, generation:'reopened' }
  h.view.refresh()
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
