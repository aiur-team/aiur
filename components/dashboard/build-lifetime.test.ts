import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { mountBuild, type BuildHost, type BuildView } from './src/build.ts'

type Ticket = Parameters<NonNullable<BuildHost['ticket']>>[0]

// The callbacks only count. Nothing leaves this file.
async function display(t: TestContext, early?: () => void) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  const life = new AbortController(), calls: string[] = [], tickets: Ticket[] = [], views: BuildView[] = []
  // Registered before Build, so it runs before Build can dispose.
  if (early) life.signal.addEventListener('abort',early,{ once:true })
  const host: BuildHost = {
    path:'/build', binding:frame.binding, signal:life.signal, view:'Kanban',
    now:()=>frame.now, current:()=>frame.stamp,
    read:filter=>frame.answers.find(({ result })=>result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null,
    links:{ Analytics:()=>calls.push('link'), Commands:()=>calls.push('commands') },
    ticket(item) {
      calls.push('ticket')
      tickets.push(item)
      item.root.append(Object.assign(document.createElement('p'),{ textContent:'Private ticket' }))
    },
    panels:{ status(view) { calls.push('draw'); views.push(view) } },
  }
  function mount() {
    const view = mountBuild(root as unknown as HTMLElement,host)
    if (view === 'invalidRoute') assert.fail('Invalid mount')
    t.after(view.dispose)
    return view
  }
  const click = (name: string) => {
    const item = root.all().find(item=>item.textContent === name || item.attrs.get('aria-label') === name || item.title === name)
    assert(item,name)
    item.dispatchEvent(new Event('click'))
    item.onclick?.()
  }
  const view = () => views.at(-1)!, row = () => Object.values(view().board.sections).flat()[0]
  return { root, frame, life, host, calls, tickets, mount, click, view, row,
    open:()=>view().open(row().id,row().identity.generation,view().root),
    // Only the gate that Build gives to a ticket. The real reply form is not part of this test.
    gate() { if (tickets.at(-1)!.current()) calls.push('gate') } }
}

type Shown = Awaited<ReturnType<typeof display>>
const actions: [string, string, (h: Shown) => void][] = [
  ['open a ticket','ticket',h=>h.open()],
  ['pass the ticket gate','gate',h=>h.gate()],
  ['follow a link','link',h=>h.click('Analytics')],
  ['open Commands','commands',h=>h.click('Commands')],
  ['change the view','draw',h=>h.view().change(()=>h.calls.push('change'))],
  ['filter','draw',h=>h.view().filter('lane','docs')],
]

function retired(h: Shown, at: string) {
  assert.equal(h.root.children.length,0,at+' removes the old view')
  assert(h.tickets.every(item=>item.signal.aborted),at+' closes tickets')
  h.calls.length = 0
  for (const [name,,act] of actions) if (name !== 'follow a link' && name !== 'open Commands') act(h)
  assert.deepEqual(h.calls,[],at+' retires old callbacks')
}

test('current Build actions still reach their local callbacks', async t => {
  for (const [name,call,act] of actions) {
    const h = await display(t), view = h.mount()
    h.open()
    h.calls.length = 0
    act(h)
    assert(h.calls.includes(call),name)
    assert(view.refresh())
  }
})

test('an earlier abort listener reaches no Build action and sees no session data', async t => {
  for (const [name,,act] of actions) {
    let early = () => {}, calls: string[] | undefined, left = 0
    const h = await display(t,()=>early())
    h.mount()
    h.open()
    early = () => {
      h.calls.length = 0
      act(h)
      calls = [...h.calls]
      left = h.root.children.length
    }
    h.life.abort()
    assert.deepEqual(calls,[],name)
    assert.equal(left,0,name+' removes the view before the callback returns')
    retired(h,name)
  }
})

test('a parent that ends or changes during any access read stops the action', async t => {
  for (const [name,,act] of actions) for (const callback of ['current','now'] as const) for (const end of ['replaced','aborted']) {
    // Change the parent in the first, second, third... read until the action makes no further read.
    for (let nth=1, more=true; more; nth++) {
      assert(nth<60,'the reads are bounded')
      const h = await display(t), at = [name,callback,end,nth].join(' · ')
      const old = h.mount()
      h.open()
      let reads = 0, before: string[] | undefined
      const count = () => {
        if (++reads !== nth) return
        before = [...h.calls]
        if (end === 'aborted') h.life.abort()
        else h.host.signal = new AbortController().signal
      }
      const { current, now } = h.host
      if (callback === 'current') h.host.current = () => { const held = current(); count(); return held }
      else h.host.now = () => { const held = now(); count(); return held }
      act(h)
      more = reads>=nth
      Object.assign(h.host,{ current,now })
      if (!more) { assert(nth>1,at); old.dispose(); break }
      assert.deepEqual(h.calls,before,at)
      retired(h,at)
      assert.equal(old.refresh(),false,at)
      assert.equal(h.root.children.length,0,at)
    }
  }
})

test('a refresh after the parent changed reads nothing and leaves no view', async t => {
  const h = await display(t), view = h.mount()
  h.open()
  let reads = 0
  h.host.current = () => { reads++; return h.frame.stamp }
  h.host.signal = new AbortController().signal
  assert.equal(view.refresh(),false)
  assert.equal(reads,0)
  retired(h,'refresh')

  for (const lost of [()=>null,()=>{ throw Error('Offline') }]) {
    const h = await display(t), view = h.mount()
    h.host.current = () => {
      h.host.signal = new AbortController().signal
      return lost()
    }
    assert.equal(view.refresh(),false)
    assert.equal(h.root.children.length,0,'no notice for a session that Build does not know')
  }
})

test('Build reads the grant and expiry once per current answer and keeps its own revision', async t => {
  const h = await display(t)
  let calls = 0, initialGrants = 0, grants = 0, expiries = 0, unrelated = 0
  const { stamp,binding } = h.frame
  Object.defineProperty(binding,'grant',{get() { initialGrants++; return stamp.grant }})
  Object.defineProperty(binding,'unused',{enumerable:true,get() { unrelated++ }})
  h.host.rail = () => undefined
  const reused = {
    ...stamp,
    get grant() { grants++; return stamp.grant },
    get expiresAtMs() { expiries++; return stamp.expiresAtMs },
    get unused() { unrelated++; return false },
  }
  h.host.current = () => { calls++; return reused }
  const mount = h.mount()
  assert(h.view().current())
  assert.equal(initialGrants,1)
  assert.equal(grants,calls)
  assert.equal(expiries,calls)
  assert.equal(unrelated,0)
  reused.activityRevision = 'changed'
  assert.equal(h.view().current(),false)
  assert.equal(mount.refresh(),false,'a different revision needs a new generation')
})

test('an unreadable or malformed binding refuses the mount without installing a view', async t => {
  const h = await display(t)
  const { binding } = h.frame
  for (const value of [
    { ...binding,account:' ' },
    { ...binding,instance:'' },
    Object.defineProperty({ ...binding },'actor',{ get() { throw Error('Offline') } }),
  ]) {
    h.host.binding = value
    assert.equal(mountBuild(h.root as unknown as HTMLElement,h.host),'invalidRoute')
    assert.equal(h.root.children.length,0)
  }
})

test('a failed run reader lookup hides the run detail and leaves Kanban ready for recovery', async t => {
  const h = await display(t)
  const { assigned,evidence } = h.frame
  const runs = { pin:()=>assigned, read:()=>({ ...evidence,model:'Atlas' }) }
  let offline = false, looks = 0
  Object.defineProperty(h.host,'runs',{ get() {
    looks++
    if (offline) throw Error('Offline')
    return runs
  } })
  const mount = h.mount()
  const details = () => h.root.querySelector('.bd-card.now')!.querySelector('.bd-in')!.title
  assert.match(details(),/Model Atlas.*42%/)
  offline = true
  assert(mount.refresh())
  assert.match(details(),/Paused/)
  assert.doesNotMatch(details(),/Atlas|42%/)
  assert(h.root.querySelector('.bd-card.plan'))
  offline = false
  assert(mount.refresh())
  assert.match(details(),/Model Atlas.*42%/)
  assert.equal(looks,3)
})

for (const end of ['abort','replace']) {
  test(`a run reader lookup can ${end} the mount before Build checks its links`, async t => {
    const h = await display(t), mount = h.mount()
    h.open()
    const { links } = h.host
    Object.defineProperty(h.host,'links',{ get() { h.calls.push('links'); return links } })
    Object.defineProperty(h.host,'runs',{ get() {
      h.calls.push('runs')
      if (end === 'abort') h.life.abort()
      else h.host.signal = new AbortController().signal
      return undefined
    } })
    h.calls.length = 0
    assert.equal(mount.refresh(),false)
    assert.deepEqual(h.calls,['runs'])
    retired(h,'run reader lookup')
  })
}

test('Kanban sends only the declared ticket identity fields to its timing reader', async t => {
  const h = await display(t)
  const { stamp,answers } = h.frame
  const row = answers[0].result.sections.now[0], expected = { ...row.identity }
  const { grant,...rest } = expected
  row.identity = Object.assign(new class { get grant() { return grant } },rest)
  let unrelated = 0
  Object.defineProperties(row.identity,{
    generation:{enumerable:false}, unused:{enumerable:true,get() { unrelated++ }},
  })
  const seen: (typeof expected)[] = []
  h.host.times = key => {
    if (key.id !== row.id) return null
    seen.push(key)
    return { stamp,ticket:key.id,generation:key.generation,expiresAtMs:stamp.expiresAtMs,complexity:4 }
  }
  h.mount()
  assert.match(h.root.querySelector('.bd-card.now')!.querySelector('.bd-in')!.title,/Complexity 4 of 5/)
  assert.equal(unrelated,0)
  assert.notEqual(seen[0],row.identity)
  assert.deepEqual(seen,[expected])
})

for (const reader of ['pin','times']) {
  for (const stop of ['none','abort','replace','different grant','different generation','reader getter']) {
    test(`${reader} checks access after reading the ticket and callback · ${stop}`, async t => {
      const h = await display(t)
      const ticket = h.frame.answers[0].result.sections.now[0]
      const { grant,generation } = ticket.identity
      let grants = 0, generations = 0, lookups = 0
      Object.defineProperties(ticket.identity,{
        grant:{ get() {
          if (++grants === 2) {
            if (stop === 'abort') h.life.abort()
            if (stop === 'replace') h.host.signal = new AbortController().signal
          }
          return grants > 1 && stop === 'different grant' ? 'other' : grant
        } },
        generation:{ get() { return ++generations > 1 && stop === 'different generation' ? 'later' : generation } },
      })
      const visits: string[] = []
      const runs = { pin:()=>null,read:()=>null }
      if (reader === 'pin') h.host.runs = runs
      const owner = reader === 'pin' ? runs : h.host
      Object.defineProperty(owner,reader,{ get() {
        lookups++
        if (stop === 'reader getter') h.life.abort()
        return function(this: unknown, key: { id: string }) {
          if (stop === 'reader getter' || key.id === ticket.id) visits.push(this === owner ? 'current' : 'unbound')
          return null
        }
      } })
      h.mount()
      if (reader === 'pin' && stop !== 'none' && stop !== 'reader getter') assert.equal(lookups,0)
      else assert(lookups > 0)
      if (stop !== 'reader getter') assert(grants >= 2)
      assert.deepEqual(visits,stop === 'none' ? ['current'] : [])
      if (stop === 'abort' || stop === 'replace' || stop === 'reader getter') assert.equal(h.root.children.length,0)
      else assert(h.root.querySelector('.bd-card.now'))
    })
  }
}

test('a filtered timing read stays tied to the original ticket generation', async t => {
  const h = await display(t), seen: string[] = []
  const filtered = h.frame.answers.find(answer => answer.result.state.scope.lane === 'general')!
  const ticket = filtered.result.sections.now[0], { generation } = ticket.identity
  h.host.times = key => {
    if (key.id === ticket.id) seen.push(key.generation)
    return null
  }
  const mount = h.mount()
  h.view().filter('lane','general')
  assert.deepEqual(seen,[generation,generation])
  ticket.identity = { ...ticket.identity,generation:'later' }
  assert(mount.refresh())
  assert.deepEqual(seen,[generation,generation])
})

for (const field of ['generation','grant'] as const) {
  test(`timing cannot follow a changed ${field} during its callback`, async t => {
    const h = await display(t)
    const { stamp,answers } = h.frame, ticket = answers[0].result.sections.now[0]
    let reads = 0
    h.host.times = key => {
      if (key.id !== ticket.id) return null
      reads++
      ticket.identity[field] = 'later'
      Object.assign(key,{[field]:'later'})
      return { stamp,ticket:key.id,generation:key.generation,expiresAtMs:stamp.expiresAtMs,complexity:4 }
    }
    h.mount()
    assert.equal(reads,1)
    assert.match(h.root.querySelector('.bd-card.now')!.querySelector('.bd-in')!.title,/Complexity unknown/)
  })
}

for (const stop of ['none','abort','replace']) {
  test(`run evidence checks access after looking up read · ${stop}`, async t => {
    const h = await display(t), calls: string[] = []
    const runs = { pin:()=>h.frame.assigned, read:()=>h.frame.evidence }
    Object.defineProperty(runs,'read',{ get() {
      calls.push('lookup')
      if (stop === 'abort') h.life.abort()
      if (stop === 'replace') h.host.signal = new AbortController().signal
      return function(this: unknown) {
        calls.push(this === runs ? 'read' : 'unbound')
        return h.frame.evidence
      }
    } })
    h.host.runs = runs
    h.mount()
    assert.deepEqual(calls,stop === 'none' ? ['lookup','read'] : ['lookup'])
    if (stop !== 'none') assert.equal(h.root.children.length,0)
  })
}

for (const end of ['abort','replace']) {
  const order = ['binding','actor','account','grant']
  for (const stop of order) {
    test(`the ${stop} getter can ${end} the host before the next mount read`, async t => {
      const h = await display(t)
      const { actor,account,grant,...rest } = h.frame.binding
      const visit = (name: string) => {
        h.calls.push(name)
        if (name !== stop) return
        if (end === 'abort') h.life.abort()
        else h.host.signal = new AbortController().signal
      }
      const binding = Object.assign(new class {
        get actor() { visit('actor'); return actor }
        get account() { visit('account'); return account }
        get grant() { visit('grant'); return grant }
      },rest)
      Object.defineProperty(h.host,'binding',{ get() { visit('binding'); return binding } })
      Object.defineProperty(h.host,'view',{ get() { visit('view'); return 'Kanban' } })
      assert.equal(mountBuild(h.root as unknown as HTMLElement,h.host),'invalidRoute')
      assert.deepEqual(h.calls,order.slice(0,order.indexOf(stop)+1),stop)
      assert.equal(h.root.children.length,0)
    })
  }

  test(`a rail expiry getter can ${end} the host without another preference lookup`, async t => {
    const h = await display(t)
    let ended = false
    const rail = () => { h.calls.push('resolve'); return undefined }
    if (end === 'abort') Object.defineProperty(h.host,'signal',{
      get() { if (ended) h.calls.push('signal'); return h.life.signal },
    })
    Object.defineProperty(h.host,'rail',{ get() { if (ended) h.calls.push('rail'); return rail } })
    h.host.current = () => ({
      ...h.frame.stamp, get expiresAtMs() {
        ended = true
        if (end === 'abort') h.life.abort()
        else h.host.signal = new AbortController().signal
        return h.frame.stamp.expiresAtMs
      },
    })
    h.host.now = () => { h.calls.push('now'); return h.frame.now }
    assert.equal(mountBuild(h.root as unknown as HTMLElement,h.host),'invalidRoute')
    assert(ended)
    assert.deepEqual(h.calls,[])
    assert.equal(h.root.children.length,0)
  })
}

for (const stop of ['wrong grant','abort on refresh','abort after read','abort during action']) {
  test(`current stamp · ${stop} stops further getters and host calls`, async t => {
    const h = await display(t), mount = h.mount()
    h.open()
    const { grant,generation,activityRevision,queueRevision,orderRevision,expiresAtMs,...rest } = h.frame.stamp
    const { current,now,read } = h.host
    const pin = Object.assign(new class {
      get grant() { h.calls.push('grant'); return stop === 'wrong grant' ? 'other' : grant }
      get generation() { h.calls.push('generation'); return generation }
      get activityRevision() {
        h.calls.push('activityRevision')
        h.life.abort()
        return activityRevision
      }
      get queueRevision() { h.calls.push('queueRevision'); return queueRevision }
      get orderRevision() { h.calls.push('orderRevision'); return orderRevision }
      get expiresAtMs() { h.calls.push('expiresAtMs'); return expiresAtMs }
    },rest)
    let first = stop === 'abort after read'
    h.host.current = () => {
      if (!first) return pin
      first = false
      return current()
    }
    h.host.now = () => { h.calls.push('now'); return now() }
    h.host.read = filter => { h.calls.push('read'); return read(filter) }
    h.calls.length = 0
    assert.equal(stop === 'abort during action' ? h.view().current() : mount.refresh(),false)
    if (stop === 'wrong grant') {
      assert.deepEqual(h.calls,['grant'])
      assert(h.root.querySelector('.kb-unavailable'))
      Object.assign(h.host,{current,now,read})
      assert(mount.refresh())
    } else {
      const before = stop === 'abort after read' ? ['now','read'] : stop === 'abort during action' ? ['now'] : []
      assert.deepEqual(h.calls,[...before,'grant','generation','activityRevision'])
      retired(h,'stamp getter')
    }
  })
}

test('an interrupted refresh makes no further call to its host', async t => {
  for (const kind of ['replaced','aborted','refreshed','remounted'] as const) {
    // Interrupt the first, second, third... call of one refresh, starting with the end of the old board.
    for (let nth=1, more=true; more; nth++) {
      assert(nth<60,'the calls are bounded')
      const h = await display(t), at = [kind,nth].join(' · '), log: string[] = []
      const view = h.mount(), { current,now,read } = h.host
      const nextHost = { ...h.host }
      let next: ReturnType<typeof h.mount> | undefined, after = -1
      const count = (name: string) => {
        if (log.push(name) !== nth) return
        if (kind === 'aborted') h.life.abort()
        else if (kind === 'refreshed') assert(view.refresh(),at)
        else h.host.signal = nextHost.signal = new AbortController().signal
        if (kind === 'remounted') {
          const mounted = mountBuild(h.root as unknown as HTMLElement,nextHost)
          if (mounted === 'invalidRoute') assert.fail(at)
          t.after(mounted.dispose)
          next = mounted
        }
        after = log.length
      }
      h.view().signal.addEventListener('abort',()=>count('retire'),{ once:true })
      Object.assign(h.host,{
        current() { const held = current(); count('current'); return held },
        now() { const held = now(); count('now'); return held },
        read(filter: Parameters<typeof read>[0]) { const held = read(filter); count('read'); return held },
      })
      view.refresh()
      more = after !== -1
      Object.assign(h.host,{ current,now,read })
      if (nth === 1) assert.equal(log[0],'retire')
      if (!more) { assert.deepEqual(log.slice(0,5),['retire','current','now','read','current']); break }
      assert.deepEqual(log.slice(after),[],at)
      assert.equal(h.root.children.length,kind === 'refreshed' || kind === 'remounted' ? 1 : 0,at)
      if (kind === 'refreshed') assert(view.refresh(),at)
      if (next) {
        view.dispose()
        assert(next.refresh(),at)
        assert.equal(h.root.children.length,1,at)
      }
    }
  }
})

test('a host that refreshes Build and then fails keeps the newer board', async t => {
  const h = await display(t), view = h.mount(), { current } = h.host
  h.host.current = () => {
    h.host.current = current
    assert(view.refresh())
    throw Error('Offline')
  }
  assert.equal(view.refresh(),false)
  assert(h.view().current())
  h.open()
  assert.equal(h.calls.at(-1),'ticket')
})

test('a new mount keeps working when its host replaced the parent', async t => {
  for (const [name,call,act] of actions) for (const during of ['read','after'] as const) {
    const h = await display(t), old = h.mount()
    h.open()
    const { current } = h.host, stale = h.tickets.at(-1)!
    let next: ReturnType<typeof h.mount> | undefined
    const replace = () => {
      h.host.current = current
      h.host.signal = new AbortController().signal
      next = h.mount()
    }
    if (during === 'read') {
      h.host.current = () => { replace(); return current() }
      h.calls.length = 0
      act(h)
      assert.deepEqual(h.calls.filter(item=>item !== 'draw'),[],name)
    } else replace()
    assert(next)
    assert.equal(stale.current(),false,name)
    stale.close()
    old.refresh()
    old.dispose()
    assert.equal(h.root.children.length,1,name+' keeps the new view')
    h.open()
    h.calls.length = 0
    act(h)
    assert(h.calls.includes(call),name+' works in the new view')
    assert(next.refresh(),name)
  }
})

test('a reading lives from when Build first saw its stamp, also when its data failed then', async t => {
  let steady = performance.now()
  t.mock.method(performance,'now',()=>steady)
  for (const [kind,fail] of [['null',()=>null],['throws',()=>{ throw Error('Offline') }]] as const) for (const late of [false,true]) {
    // The wall clock stands still. Only the steady timer moves.
    const h = await display(t), { read } = h.host, ttl = h.frame.stamp.expiresAtMs - h.frame.now, at = kind+' · '+late
    h.host.read = fail
    const build = h.mount()
    assert.equal(h.calls.length,0,at)
    steady += late ? ttl : ttl - 1_000
    h.host.read = read
    assert.equal(build.refresh(),!late,at)
    assert.equal(h.calls.includes('draw'),!late,at)
    steady += 1_000
    assert.equal(build.refresh(),false,at+' then its end')
  }
})

type Stamp = NonNullable<ReturnType<BuildHost['current']>>
function supply(h: Shown, stamp: Stamp) {
  h.host.current = ()=>stamp
  h.host.read = filter=>{
    const result = h.frame.answers.map(item=>item.result).find(result=>result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter))
    return result?.kind === 'ready' ? { stamp, result:{ ...result, generation:stamp.generation } } : null
  }
}

test('a new reading restores filter, ticket and focus only while the snapshot is still allowed', async t => {
  let steady = 1_000
  t.mock.method(performance,'now',()=>steady)
  const cases: [string,boolean,(h: Shown)=>void][] = [
    ['still allowed',true,()=>{}],
    ['its time is over',false,()=>{ steady += 1_000 }],
    ['over and refused',false,h=>{ steady += 1_000; h.host.retain = ()=>null }],
    ['refused early',false,h=>{ h.host.retain = ()=>null }],
    ['unreadable',false,h=>{ h.host.retain = ()=>{ throw Error('Offline') } }],
  ]
  for (const [name,kept,change] of cases) for (const what of ['ticket','focus']) {
    const h = await display(t), { now, stamp } = h.frame, at = name+' · '+what
    // Timers never fire here.
    Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
    const next = (n: number) => supply(h,{ ...stamp, generation:stamp.generation+n, expiresAtMs:now+30_000 })
    const size = () => Object.values(h.view().board.sections).flat().length
    next(1)
    h.host.retain = stamp=>({ stamp, untilMs:now+1_000 })
    h.host.reconnect = async ()=>{}
    const build = h.mount(), all = size()
    h.view().filter('lane','docs')
    const some = size()
    assert(some && some < all)
    const card = h.root.querySelectorAll('.bd-card')[0], key = card.dataset.focus
    assert(key)
    if (what === 'ticket') h.open()
    else card.focus()
    const open = () => h.tickets.filter(item=>!item.signal.aborted).length
    h.host.read = ()=>null
    assert.equal(build.refresh(),false,at)
    assert.equal(open(),0,at)
    // The browser moves the focus here by itself.
    h.root.all().find(item=>item.textContent === 'Reconnect')!.focus()
    // No timer and no page event runs between the change and the new reading.
    change(h)
    next(2)
    assert.equal(build.refresh(),true,at)
    assert.equal(size(),kept ? some : all,at)
    assert.equal(open(),kept && what === 'ticket' ? 1 : 0,at)
    if (what === 'focus') assert.equal((document.activeElement as HTMLElement | null)?.dataset?.focus === key,kept,at)
    build.dispose()
  }
})

test('a new reading that Build cannot time replaces the older one and loses the time it waited', async t => {
  let steady = 1_000
  t.mock.method(performance,'now',()=>steady)
  for (const [name,broken] of [['not a number',()=>NaN],['throws',()=>{ throw Error('Clock') }]] as const) for (const late of [false,true]) {
    const h = await display(t), { now, stamp } = h.frame, at = name+' · '+late
    const old = { ...stamp, expiresAtMs:now+60_000 }, newer = { ...stamp, generation:stamp.generation+1, expiresAtMs:now+30_000 }
    supply(h,old)
    const build = h.mount()
    supply(h,newer)
    h.host.now = broken
    assert.equal(build.refresh(),false,at)
    // The clock works again but stands still.
    h.host.now = ()=>now
    supply(h,old)
    assert.equal(build.refresh(),false,at+' keeps the older one away')
    steady += late ? 30_000 : 29_999
    supply(h,newer)
    assert.equal(build.refresh(),!late,at)
    steady += 1
    assert.equal(build.refresh(),false,at+' then its end')
    build.dispose()
  }
})

test('a refresh inside the decision replaces the outer one, which then reads and changes nothing', async t => {
  t.mock.method(performance,'now',()=>1_000)
  for (const inner of ['same plan drawn','drawn','drawn, then no data','drawn, then a copy of it','seen without data']) for (const ended of [false,true]) {
    const h = await display(t), { now, stamp } = h.frame, at = inner+' · '+ended
    Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
    const next = (n: number) => supply(h,{ ...stamp, generation:stamp.generation+n, expiresAtMs:now+30_000 })
    const lose = () => { h.host.read = ()=>null }
    const cards = () => h.root.querySelectorAll('.bd-card').length
    let drawn: number[] = [], ask = () => false
    const { status } = h.host.panels!
    h.host.panels!.status = view=>{ status!(view); drawn.push(view.stamp.generation-stamp.generation) }
    h.host.retain = stamp=>ask() ? null : { stamp, untilMs:now+1_000 }
    next(1)
    const build = h.mount()
    lose()
    build.refresh()
    // The outer refresh reads the second plan. Its decision then brings the third one.
    next(2)
    drawn = []
    let reads = 0
    ask = ()=>{
      ask = ()=>false
      if (inner !== 'same plan drawn') next(3)
      if (inner === 'seen without data') lose()
      build.refresh()
      if (inner.startsWith('drawn, then')) lose()
      if (inner === 'drawn, then a copy of it') build.refresh()
      const { read } = h.host
      h.host.read = filter=>{ reads++; return read(filter) }
      return ended
    }
    assert.equal(build.refresh(),false,at)
    assert.equal(reads,0,at)
    assert.deepEqual(drawn,inner === 'seen without data' ? [] : inner === 'same plan drawn' ? [2] : [3],at)
    const live = h.view().current()
    assert.equal(live,inner !== 'drawn, then a copy of it' && inner !== 'seen without data',at)
    // Without the third plan only a decision that did not end keeps the first copy.
    assert.equal(cards() > 0,inner !== 'seen without data' || !ended,at)
    if (inner !== 'same plan drawn') {
      next(2)
      assert.equal(build.refresh(),false,at+' refuses the second plan')
    }
    next(3)
    assert.equal(build.refresh(),true,at)
    assert.equal(h.view().stamp.generation,stamp.generation+3,at)
    build.dispose()
  }
})

test('after any two refreshes inside the decision the outer one changes nothing', async t => {
  t.mock.method(performance,'now',()=>1_000)
  const steps = [['draw',2],['draw',3],['no data',2],['no data',3],['no stamp',2],['fails',2]] as const
  for (const first of steps) for (const second of [undefined,...steps]) for (const ended of [false,true]) {
    const h = await display(t), { now, stamp } = h.frame, at = [first,second,ended].join(' · ')
    Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
    const next = (n: number) => supply(h,{ ...stamp, generation:stamp.generation+n, expiresAtMs:now+30_000 })
    const { status } = h.host.panels!
    let drawn: number[] = []
    h.host.panels!.status = view=>{ status!(view); drawn.push(view.stamp.generation-stamp.generation) }
    let ask = () => false
    h.host.retain = stamp=>ask() ? null : { stamp, untilMs:now+1_000 }
    next(1)
    const build = h.mount()
    h.host.read = ()=>null
    build.refresh()
    next(2)
    drawn = []
    const expected: number[] = [], results: boolean[] = [], wanted: boolean[] = []
    let newest = 2, live = false, cards = 0
    const count = () => h.root.querySelectorAll('.bd-card').length
    ask = ()=>{
      ask = ()=>false
      for (const step of [first,second]) if (step) {
        const [what,n] = step
        next(n)
        if (what === 'no data') h.host.read = ()=>null
        if (what === 'no stamp') h.host.current = ()=>null
        if (what === 'fails') h.host.read = ()=>{ throw Error('Read') }
        live = what === 'draw' && n >= newest
        if (live) expected.push(n)
        if (what !== 'no stamp') newest = Math.max(newest,n)
        // An assertion in here would only end the decision.
        wanted.push(live)
        results.push(build.refresh())
      }
      cards = count()
      // From here on every reading would work.
      next(newest)
      return ended
    }
    assert.equal(build.refresh(),false,at)
    assert.deepEqual(results,wanted,at)
    assert.deepEqual(drawn,expected,at)
    if (live) assert.equal(count(),cards,at)
    if (drawn.length) assert.equal(h.view().current(),live,at)
    assert.equal(build.refresh(),true,at+' and the next one works')
    assert.equal(h.view().stamp.generation,stamp.generation+newest,at)
    build.dispose()
  }
})

test('a refresh inside the offline reading ends that reading, also when it finds nothing', async t => {
  t.mock.method(performance,'now',()=>1_000)
  for (const where of ['read','current','now'] as const) {
    const h = await display(t), { now, stamp } = h.frame
    Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
    h.host.retain = stamp=>({ stamp, untilMs:now+1_000 })
    supply(h,{ ...stamp, expiresAtMs:now+30_000 })
    const build = h.mount(), { host } = h, { read, current } = host, clock = host.now
    host.read = ()=>null
    build.refresh()
    let calls = 0, inside: boolean | undefined
    const good = () => {
      host.read = filter=>{ calls++; return read(filter) }
      host.current = ()=>{ calls++; return current() }
      host.now = ()=>{ calls++; return clock() }
      host.retain = stamp=>{ calls++; return { stamp, untilMs:now+1_000 } }
    }
    good()
    const usual = host[where] as (...args: never[]) => unknown
    Object.assign(host,{ [where]:(...args: never[])=>{
      const answer = usual(...args)
      good()
      host.read = ()=>null
      inside = build.refresh()
      good()
      calls = 0
      return answer
    } })
    assert.equal(build.refresh(),false,where)
    assert.equal(inside,false,where)
    assert.equal(calls,0,where+' asks the host nothing more')
    assert.equal(build.refresh(),true,where)
    build.dispose()
  }
})

test('access that ends inside the decision draws nothing, also when a good new reading waits', async t => {
  t.mock.method(performance,'now',()=>1_000)
  const ends: [string,(h: Shown,build: { dispose(): void })=>void][] = [
    ['no change',()=>{}],
    ['grant replaced',h=>{ const { current } = h.host; h.host.current = ()=>({ ...current()!, grantRevision:'other' }) }],
    ['session ended',h=>h.life.abort()],
    ['session replaced',h=>{ h.host.signal = new AbortController().signal }],
    ['disposed',(_,build)=>build.dispose()],
  ]
  for (const [name,end] of ends) for (const allowed of [true,false]) {
    const h = await display(t), { now, stamp } = h.frame, at = name+' · '+allowed, good = name === 'no change'
    Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
    const next = (n: number) => supply(h,{ ...stamp, generation:stamp.generation+n, expiresAtMs:now+30_000 })
    next(1)
    h.host.retain = stamp=>({ stamp, untilMs:now+1_000 })
    const build = h.mount()
    h.open()
    h.host.read = ()=>null
    build.refresh()
    next(2)
    const { retain } = h.host
    h.host.retain = stamp=>{ end(h,build); return allowed ? retain(stamp) : null }
    h.calls.length = 0
    assert.equal(build.refresh(),good,at)
    assert.deepEqual(h.calls,good ? allowed ? ['draw','ticket'] : ['draw'] : [],at)
    if (!good) assert.equal(h.view().current(),false,at)
    build.dispose()
  }
})

test('one good refresh after an ended decision reads the new plan once', async t => {
  t.mock.method(performance,'now',()=>1_000)
  const h = await display(t), { now, stamp } = h.frame
  Object.defineProperty(globalThis,'window',{ configurable:true, value:Object.assign(new EventTarget(),{ setTimeout:()=>0 }) })
  const next = (n: number) => supply(h,{ ...stamp, generation:stamp.generation+n, expiresAtMs:now+30_000 })
  next(1)
  h.host.retain = stamp=>({ stamp, untilMs:now+1_000 })
  const build = h.mount()
  h.host.read = ()=>null
  build.refresh()
  h.host.retain = ()=>null
  next(2)
  const { read } = h.host
  let whole = 0
  h.host.read = filter=>{ if (!Object.keys(filter).length) whole++; return read(filter) }
  assert.equal(build.refresh(),true)
  assert.equal(whole,1)
})
