import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import type { OutgoingMessage, SendReply } from '../conversation-widget/src/bind.ts'
import type { Projection } from './src/build-board.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { buildExecutor, type ExecutorHost, type ExecutorReading } from './src/build-executor.ts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'

// The browser is simulated. The installed check in examples/build/executor.mjs uses real layout, focus and input.
async function display(t:TestContext, options:{ readonly?:boolean, early?:()=>void, bind?:(host:ExecutorHost)=>ExecutorHost }={}) {
  const root = simulatedDOM(t)
  const frame = await snapshot({planningInput,projectPlanning})
  let stamp:BuildStamp|null = frame.stamp
  const answer = structuredClone(frame.answers[0]) as { stamp:BuildStamp, result:Projection }
  const life = new AbortController()
  // Registered before Build, so it runs before Build can dispose.
  if (options.early) life.signal.addEventListener('abort',options.early,{once:true})
  const sent:OutgoingMessage[] = [], replies:PromiseWithResolvers<SendReply>[] = []
  const signals:AbortSignal[] = [], stamps:BuildStamp[] = []
  let sample:ExecutorReading|'unavailable'|null = {
    stamp:frame.stamp,expiresAtMs:frame.stamp.expiresAtMs,observedAtMs:frame.now-4000,thread:'main',attempt:'one',
    state:'working',activity:'Reviewing a change',writable:true,gap:false,
    entries:[{id:'1',attempt:'one',atMs:null,text:'Hello from the Executor'}],
  }
  const service:ExecutorHost = {
    read:()=>sample,
    send(stamp,message,signal) {
      stamps.push(stamp)
      const reply = Promise.withResolvers<SendReply>()
      sent.push(message)
      signals.push(signal)
      replies.push(reply)
      return reply.promise
    },
  }
  if (options.readonly) delete service.send
  const host:BuildHost = {
    path:'/build',binding:frame.binding,signal:life.signal,now:()=>frame.now,current:()=>stamp,read:()=>answer,
    executor:buildExecutor(options.bind?.(service) ?? service),
  }
  const build = mountBuild(root as unknown as HTMLElement,host)
  if (build==='invalidRoute') assert.fail('Invalid mount')
  t.after(build.dispose)
  type Item = ReturnType<typeof simulatedDOM> & { value:string, hidden:boolean, onkeydown?:(event:unknown)=>void }
  const all = (name:string)=>root.all().filter(item=>item.className.split(' ').includes(name)) as Item[]
  const find = (name:string)=>all(name)[0] as Item|undefined
  const text = ()=>root.all().map(item=>item.textContent).join('\n')
  const click = (item:Item|undefined)=>item!.dispatchEvent(new Event('click'))
  return {
    host,build,root,sent,replies,signals,stamps,first:frame.stamp as BuildStamp,find,all,text,click,life,
    input:()=>root.all().find(item=>'rows' in item) as Item|undefined,
    type(value:string) {
      const input = this.input()!
      input.value = value
      input.dispatchEvent(new Event('input'))
    },
    toggle:()=>click(find('executor-footer__toggle')),
    send:()=>click(find('cv-send')),
    change(next:Partial<ExecutorReading>|'unavailable'|null) {
      sample = next && typeof next==='object' ? {...sample as ExecutorReading,...next} : next
    },
    // A new generation of the same access. The Executor reading follows it.
    advance() {
      stamp = {...stamp!,generation:stamp!.generation+1}
      answer.stamp = stamp
      if (answer.result.kind==='ready') answer.result = {...answer.result,generation:stamp.generation}
      if (sample && typeof sample==='object') sample = {...sample,stamp}
      return build.refresh()
    },
    grant(next:BuildStamp|null) { stamp = next },
    get stamp() { return stamp },
  }
}

const board = 'bd-card'

test('no Executor leaves Build and its own navigation alone', async t => {
  const h = await display(t)
  assert(h.find('executor-footer'))
  h.change(null)
  assert(h.build.refresh())
  assert.equal(h.find('executor-footer'),undefined)
  assert(h.find(board))
  delete h.host.executor
  assert(h.build.refresh())
  assert(h.find(board))
})

test('a panel starts closed and shows only the reading for this snapshot', async t => {
  const h = await display(t)
  assert.equal(h.find('executor-footer__panel')!.hidden,true)
  assert.match(h.text(),/Working · Reviewing a change/)
  assert.doesNotMatch(h.text(),/Hello from the Executor/)
  h.toggle()
  assert.equal(h.find('executor-footer__panel')!.hidden,false)
  assert.match(h.text(),/Hello from the Executor/)
  assert.match(h.text(),/4s old/)
  h.change({observedAtMs:Number.MAX_SAFE_INTEGER})
  assert(h.build.refresh())
  assert.match(h.text(),/Age unknown/)
  assert.equal(h.sent.length,0,'drawing never sends')
})

test('an outage or a reading of another snapshot hides the conversation and keeps the board', async t => {
  const h = await display(t), stamp = h.stamp!
  h.toggle()
  h.type('Private draft')
  const input = h.input()!
  const bad:(Partial<ExecutorReading>|'unavailable')[] = [
    'unavailable',{stamp:{...stamp,grant:'other'}},{stamp:{...stamp,project:'other'}},{stamp:{...stamp,actor:'other'}},
    {stamp:{...stamp,generation:stamp.generation+1}},{expiresAtMs:stamp.expiresAtMs-1},{thread:' '},{attempt:''},
    {state:'constructor' as never},
  ]
  const good = {stamp,expiresAtMs:stamp.expiresAtMs,thread:'main',attempt:'one',state:'working'} as const
  for (const change of bad) {
    h.change(change)
    assert(h.build.refresh())
    const bar = h.find('executor-footer')
    assert(h.build.refresh())
    assert.deepEqual(h.all('executor-footer'),[bar],'an ongoing outage is announced once')
    assert.match(h.text(),/Unavailable/)
    assert.doesNotMatch(h.text(),/Hello|Reviewing/,JSON.stringify(change))
    assert.equal(h.input(),undefined)
    assert(h.find(board),'the board stays')
    if (change!=='unavailable') h.change(good)
    else h.change({...good,observedAtMs:0,writable:true,gap:false,entries:[]})
  }
  assert(h.build.refresh())
  assert.equal(h.all('executor-footer').length,1,'the panel replaces the outage bar')
  assert(h.input())
  h.change('unavailable')
  assert(h.build.refresh())
  h.change(null)
  assert(h.build.refresh())
  assert.equal(h.find('executor-footer'),undefined,'lost access also removes the outage bar')
  assert.equal(input.value,'')
})

test('a contribution that throws leaves the board usable', async t => {
  let fault = false
  const h = await display(t,{bind:host=>({...host,read(stamp) { if (fault) throw Error('Offline'); return host.read(stamp) }})})
  fault = true
  assert(h.build.refresh())
  assert.match(h.text(),/Unavailable/)
  assert(h.find(board))
  h.host.executor = () => { throw Error('Broken') }
  assert(h.build.refresh())
  assert.equal(h.find('executor-footer'),undefined)
  assert(h.find(board))
})

test('a failing or careless contribution is removed with everything it drew', async t => {
  const h = await display(t)
  let fault = false
  h.host.executor = ({root}) => {
    root.append(Object.assign(document.createElement('p'),{textContent:'Drawn by a contribution'}))
    return () => { if (fault) throw Error('Broken') }
  }
  assert(h.build.refresh())
  assert.match(h.text(),/Drawn by a contribution/)
  fault = true
  assert(h.build.refresh())
  assert.doesNotMatch(h.text(),/Drawn by a contribution/)
  assert(h.find(board))
})

test('a panel stays removed after its own signal ends', async t => {
  const h = await display(t), life = new AbortController(), root = document.createElement('div') as unknown as ReturnType<typeof simulatedDOM>
  const stamp = h.stamp!, reading:ExecutorReading = {stamp,expiresAtMs:stamp.expiresAtMs,observedAtMs:0,thread:'main',attempt:'one',
    state:'working',entries:[],gap:false,writable:false}
  const update = buildExecutor({read:()=>reading})({root:root as unknown as HTMLElement,signal:life.signal,check() {}})
  const view = {stamp,asOfMs:1,current:()=>true,accepts:()=>true}
  update(view)
  assert.equal(root.children.length,1)
  life.abort()
  update(view)
  assert.equal(root.children.length,0)
})

test('a panel removed during its own read shows nothing', async t => {
  let during = () => {}
  const h = await display(t,{bind:host=>({...host,read(stamp) { during(); return host.read(stamp) }})})
  const { executor } = h.host
  for (const outage of [false,true]) {
    during = () => {}
    h.host.executor = executor
    if (outage) h.change('unavailable')
    assert(h.build.refresh())
    assert(h.find('executor-footer'))
    during = () => { delete h.host.executor }
    assert(h.build.refresh())
    assert.equal(h.find('executor-footer'),undefined)
  }
})

test('one conversation keeps its elements, draft and choice through a redraw', async t => {
  const h = await display(t)
  h.toggle()
  h.type('Half a thought')
  const input = h.input(), panel = h.find('executor-footer'), log = h.find('cv-log')
  assert(h.advance())
  assert.equal(h.find('cv-log'),log,'an unchanged transcript keeps its selection')
  h.change({state:'idle',activity:undefined,entries:[{id:'1',attempt:'one',atMs:null,text:'Hello from the Executor'},
    {id:'2',attempt:'one',atMs:null,text:'A later line'}]})
  assert(h.advance())
  assert.equal(h.find('executor-footer'),panel)
  assert.equal(h.input(),input)
  assert.equal(input!.value,'Half a thought')
  assert.equal(h.find('executor-footer__panel')!.hidden,false)
  assert.match(h.text(),/A later line/)
  assert.match(h.text(),/Idle/)
})

test('another attempt, thread or access starts closed with no draft and no old callback', async t => {
  for (const next of [{attempt:'two'},{thread:'other'}]) {
    const h = await display(t)
    h.toggle()
    h.type('For the first one')
    const input = h.input()!, send = h.find('cv-send')!
    h.change(next)
    assert(h.build.refresh())
    assert.equal(input.value,'')
    assert.notEqual(h.input(),input)
    assert.equal(h.input()!.value,'')
    assert.equal(h.find('executor-footer__panel')!.hidden,true)
    input.value = 'For the first one'
    input.dispatchEvent(new Event('input'))
    send.disabled = false
    h.click(send)
    await setImmediate()
    assert.equal(h.sent.length,0)
    h.build.dispose()
  }
  const h = await display(t), stamp = h.stamp
  h.toggle()
  h.type('Before the grant ended')
  h.grant(null)
  assert.equal(h.build.refresh(),false)
  assert.equal(h.find('executor-footer'),undefined)
  h.grant(stamp)
  assert(h.build.refresh())
  assert.equal(h.input()!.value,'')
  assert.equal(h.find('executor-footer__panel')!.hidden,true)
})

test('opening asks for access again before it shows anything', async t => {
  const lost:[string,(h:Awaited<ReturnType<typeof display>>)=>void,RegExp|null][] = [
    ['revoked',h=>h.grant(null),null],
    ['expired',h=>{ h.host.now = () => h.stamp!.expiresAtMs },null],
    ['no access',h=>h.change(null),null],
    ['outage',h=>h.change('unavailable'),/Unavailable/],
    ['removed',h=>{ delete h.host.executor },null],
  ]
  for (const [name,change,bar] of lost) {
    let reads = 0
    const h = await display(t,{bind:host=>({...host,read(stamp) { reads++; return host.read(stamp) }})})
    const toggle = h.find('executor-footer__toggle')
    change(h)
    reads = 0
    h.click(toggle)
    if (['revoked','expired','removed'].includes(name)) assert.equal(reads,0,'ended access asks the host nothing')
    assert.doesNotMatch(h.text(),/Hello from the Executor/,name)
    if (bar) assert.match(h.text(),bar)
    else assert.equal(h.find('executor-footer'),undefined,name)
    h.click(toggle)
    assert.doesNotMatch(h.text(),/Hello from the Executor/,name)
    h.build.dispose()
  }
  const other = await display(t)
  other.type('For the first one')
  const input = other.input()!
  other.change({attempt:'two',entries:[{id:'2',attempt:'two',atMs:null,text:'Second session'}]})
  other.toggle()
  assert.equal(input.value,'')
  assert.equal(other.find('executor-footer__panel')!.hidden,true,'another conversation starts closed')
  assert.doesNotMatch(other.text(),/Hello from the Executor|Second session/)
  other.toggle()
  assert.match(other.text(),/Second session/)
  assert.equal(other.input()!.value,'')
  other.toggle()
  const retired = other.find('executor-footer__toggle')
  other.change({attempt:'three'})
  assert(other.advance())
  const next = other.find('executor-footer')
  assert(other.advance())
  other.click(retired)
  assert.equal(other.find('executor-footer'),next,'a retired button leaves the next panel alone')

  const reader = await display(t)
  reader.change({writable:false,entries:[{id:'2',attempt:'one',atMs:null,text:'Newest line'}]})
  reader.toggle()
  assert.match(reader.text(),/Newest line/)
  assert.match(reader.text(),/Read only/)
  assert.equal(reader.input(),undefined)
})

test('a host may refresh Build during a read', async t => {
  let during = () => {}
  const h = await display(t,{bind:host=>({...host,read(stamp) {
    const run = during
    during = () => {}
    run()
    return host.read(stamp)
  }})})
  during = () => { h.advance() }
  h.toggle()
  assert.equal(h.find('executor-footer__panel')!.hidden,false)
  assert.match(h.text(),/Hello from the Executor/)
  h.type('Kept')
  const input = h.input()
  during = () => { h.advance() }
  h.build.refresh()
  assert.equal(h.input(),input,'the older update leaves the newer panel alone')
  assert.equal(input!.value,'Kept')
  h.toggle()
  during = () => { h.change({attempt:'two',entries:[]}); h.build.refresh() }
  h.toggle()
  assert.equal(h.all('executor-footer').length,1)
  assert.equal(h.find('executor-footer__panel')!.hidden,true)
  assert.doesNotMatch(h.text(),/Hello from the Executor/)
  assert.equal(input!.value,'')
})

test('a host may refresh Build while it cancels a send', async t => {
  type Panel = Awaited<ReturnType<typeof display>>
  // The host changes access and refreshes from its own abort listener, in the middle of another update.
  async function during(outer:(h:Panel)=>void, inner:(h:Panel)=>void) {
    const h = await display(t)
    h.toggle()
    h.type('For A')
    h.send()
    await setImmediate()
    h.signals[0].addEventListener('abort',()=>inner(h),{once:true})
    outer(h)
    assert(h.signals[0].aborted)
    assert.doesNotMatch(h.text(),/Now private/)
    return h
  }
  const second = (h:Panel) => { h.change({attempt:'two',activity:'Now private',entries:[]}); h.advance() }
  const third = (h:Panel) => { h.change({attempt:'three',activity:'Newest',entries:[]}); h.advance() }

  const revoked = await during(second,h=>{ h.change(null); h.advance() })
  assert.equal(revoked.find('executor-footer'),undefined)
  assert.equal(revoked.input(),undefined)
  const quiet = await during(second,h=>h.grant(null))
  assert.equal(quiet.find('executor-footer'),undefined)

  for (const outer of [second,(h:Panel)=>{ h.change('unavailable'); h.build.refresh() },(h:Panel)=>{ h.change(null); h.build.refresh() }]) {
    const h = await during(outer,h=>{
      h.change({stamp:h.stamp!,expiresAtMs:h.stamp!.expiresAtMs,observedAtMs:0,thread:'main',attempt:'three',
        state:'working',activity:'Newest',writable:true,gap:false,entries:[]})
      h.advance()
    })
    assert.equal(h.all('executor-footer').length,1,'the newer panel stays')
    assert.match(h.text(),/Newest/)
    assert.doesNotMatch(h.text(),/Unavailable/)
    h.toggle()
    h.type('For C')
    h.send()
    await setImmediate()
    assert.deepEqual([h.sent.at(-1)!.text,h.sent.at(-1)!.scope.attempt],['For C','three'])
  }

  const writer = await during(h=>{ h.change({writable:false,activity:'Now private'}); h.advance() },
    h=>{ h.change({writable:true,activity:'Newest'}); h.advance() })
  assert.match(writer.text(),/Newest/)
  assert.doesNotMatch(writer.text(),/Read only/)
  writer.type('Still allowed')
  writer.send()
  await setImmediate()
  assert.equal(writer.sent.length,2)

  let old:ReturnType<Panel['find']>
  const moved = await during(h=>{ old = h.find('executor-footer'); h.change({writable:false,activity:'Now private'}); h.advance() },third)
  assert.doesNotMatch(old!.all().map(item=>item.textContent).join(),/Hello from the Executor/,'a retired panel draws nothing')
  assert.equal(moved.all('executor-footer').length,1)
  assert.match(moved.text(),/Newest/)

  const back = await during(second,h=>{ h.change({attempt:'one',activity:'Newest'}); h.advance() })
  assert.match(back.text(),/Newest/)
  back.toggle()
  back.type('Again')
  back.send()
  await setImmediate()
  assert.equal(back.sent.length,2,'a return to the same attempt gets a working panel')

  const granted = await during(h=>{ h.grant(null); h.build.refresh() },h=>{ h.grant(h.first); h.build.refresh() })
  assert(granted.find(board),'a newer grant keeps its board')
  assert.equal(granted.all('executor-footer').length,1)
  assert.doesNotMatch(granted.text(),/Build unavailable/)
})

test('access that ends while a send is cancelled shows nothing, with or without a refresh first', async t => {
  type Panel = Awaited<ReturnType<typeof display>>
  const lost:[string,(h:Panel)=>void,RegExp|null][] = [
    ['expired',h=>{ h.host.now = () => h.stamp!.expiresAtMs },null],
    ['revoked',h=>h.grant(null),null],
    ['no access',h=>h.change(null),null],
    ['removed',h=>{ delete h.host.executor },null],
    ['outage',h=>h.change('unavailable'),/Unavailable/],
  ]
  const outer:[string,(h:Panel)=>void][] = [
    ['open',h=>{ h.toggle(); h.change({writable:false,activity:'Now private'}); h.toggle() }],
    ['send',h=>{ h.toggle(); h.change({writable:false,activity:'Now private'}); h.build.refresh() }],
    ['replace',h=>{ h.change({attempt:'two',activity:'Now private'}); h.toggle(); h.toggle() }],
    ['update',h=>{ h.change({attempt:'two',activity:'Now private'}); h.build.refresh() }],
  ]
  for (const nested of [false,true]) for (const [path,start] of outer) for (const [name,end,bar] of lost) {
    let reads = 0
    const h = await display(t,{bind:host=>({...host,read(stamp) { reads++; return host.read(stamp) }})})
    h.toggle()
    h.type('A')
    h.send()
    await setImmediate()
    // The host's last change here is silent. Build gets no refresh for it.
    h.signals[0].addEventListener('abort',()=>{ if (nested) h.advance(); end(h) },{once:true})
    reads = 0
    start(h)
    const at = path+' · '+name+(nested ? ' after a refresh' : '')
    assert(h.signals[0].aborted,at)
    assert.doesNotMatch(h.text(),/Hello from the Executor|Now private/,at)
    assert.equal(h.input(),undefined,at)
    if (bar) assert.match(h.text(),bar,at)
    else assert.equal(h.find('executor-footer'),undefined,at)
    assert(reads<=(nested ? 4 : 3),at+' reads '+reads)
    h.build.dispose()
  }
})

test('after a cancellation only the newest access decides, whoever cancelled', async t => {
  type Panel = Awaited<ReturnType<typeof display>>
  const cancel:[string,(h:Panel)=>void][] = [
    ['downgrade',h=>{ h.change({writable:false,activity:'Outer'}); h.build.refresh() }],
    ['downgrade on opening',h=>{ h.toggle(); h.change({writable:false,activity:'Outer'}); h.toggle() }],
    ['replacement',h=>{ h.change({attempt:'other',activity:'Outer'}); h.build.refresh() }],
    ['access removed',h=>{ h.change(null); h.build.refresh() }],
    ['outage',h=>{ h.change('unavailable'); h.build.refresh() }],
    ['slot removed',h=>{ delete h.host.executor; h.build.refresh() }],
    ['Build revoked',h=>{ h.grant(null); h.build.refresh() }],
    ['disposed',h=>h.build.dispose()],
  ]
  const finish:[string,(h:Panel)=>void][] = [
    ['lasts',()=>{}],['no access',h=>h.change(null)],['outage',h=>h.change('unavailable')],
    ['slot removed',h=>{ delete h.host.executor }],['revoked',h=>h.grant(null)],
    ['expired',h=>{ h.host.now = () => h.first.expiresAtMs }],
    ['slot removed and revoked',h=>{ delete h.host.executor; h.grant(null) }],
  ]
  for (const [outer,start] of cancel) for (const nested of ['none','one','two','slot returns','grant returns']) for (const [end,lose] of finish) {
    const at = [outer,nested,end].join(' · ')
    let reads = 0
    const h = await display(t,{bind:host=>({...host,read(stamp) { reads++; return host.read(stamp) }})}), slot = h.host.executor
    h.toggle()
    h.type('A')
    h.send()
    await setImmediate()
    h.signals[0].addEventListener('abort',()=>{
      if (nested!=='none') {
        const stamp = h.stamp ?? h.first, attempt = nested==='one' ? 'one' : 'two'
        // In the last two, Build replaces the whole panel before the callback returns.
        if (nested==='slot returns') delete h.host.executor
        if (nested==='grant returns') h.grant(null)
        if (nested.endsWith('returns')) h.build.refresh()
        h.grant(stamp)
        h.host.executor = slot
        h.change({stamp,expiresAtMs:stamp.expiresAtMs,observedAtMs:0,thread:'main',attempt,state:'working',
          activity:'Newest',writable:true,gap:false,entries:[{id:'n',attempt,atMs:null,text:'Newest line'}]})
        h.advance()
      }
      lose(h)
    },{once:true})
    reads = 0
    start(h)
    assert(h.signals[0].aborted,at)
    assert(reads<=5,at+' reads '+reads)
    const disposed = outer==='disposed', shown = h.all('executor-footer').length
    if (disposed || end!=='lasts') {
      assert.doesNotMatch(h.text(),/Outer|Newest|Hello/,at)
      assert.equal(h.input(),undefined,at)
      if (disposed || end!=='outage') assert.equal(shown,0,at)
      assert(shown<=1,at)
      if (disposed || ['revoked','expired','slot removed and revoked'].includes(end)) assert.equal(h.find(board),undefined,at)
    } else if (nested!=='none') {
      assert.equal(shown,1,at)
      assert(h.find(board),at)
      assert.match(h.text(),/Newest/,at)
      assert.doesNotMatch(h.text(),/Outer|Unavailable/,at)
      h.type('B')
      h.send()
      await setImmediate()
      assert.deepEqual(h.sent.map(({text,scope})=>[text,scope.attempt]),[['A','one'],['B',nested==='one' ? 'one' : 'two']],at)
    }
    h.build.dispose()
  }
})

test('opening waits for a reading that no other refresh replaced', async t => {
  for (const end of [(h:Awaited<ReturnType<typeof display>>)=>h.grant(null),(h:Awaited<ReturnType<typeof display>>)=>h.change(null)]) {
    let during = () => {}
    const h = await display(t,{bind:host=>({...host,read(stamp) {
      const run = during, held = host.read(stamp)
      during = () => {}
      run()
      return held
    }})})
    during = () => { h.advance(); end(h) }
    h.toggle()
    assert.doesNotMatch(h.text(),/Hello from the Executor/)
    assert.equal(h.find('executor-footer'),undefined)
  }
  let replace = () => {}
  const other = await display(t,{bind:host=>({...host,read(stamp) {
    const run = replace, held = host.read(stamp)
    replace = () => {}
    run()
    return held
  }})})
  replace = () => { other.advance() }
  other.toggle()
  assert.equal(other.find('executor-footer__panel')!.hidden,false)
  other.toggle()
  replace = () => { other.change({attempt:'two',activity:'Now private'}); other.advance(); other.change(null) }
  other.toggle()
  assert.equal(other.find('executor-footer'),undefined,'the replacement needs access too')
})

test('a host that refreshes Build in every read cannot loop or break the board', async t => {
  for (const every of [1,2]) for (const start of ['open','refresh'] as const) {
    let reads = 0, deepest = 0, depth = 0, busy = false
    const h = await display(t,{bind:host=>({...host,read(stamp) {
      depth++
      deepest = Math.max(deepest,depth)
      // The limit only stops a broken panel. A correct one stays far below it.
      if (busy && ++reads<20 && reads%every===0) h.advance()
      depth--
      return host.read(stamp)
    }})})
    h.toggle()
    h.type('Kept through one refresh')
    const input = h.input()!
    busy = true
    reads = every===1 ? 18 : 17
    h.build.refresh()
    assert.equal(reads,every===1 ? 20 : 19,'one read refreshed Build and the next one settled')
    assert.equal(h.input(),input,'a refresh during a read keeps the draft')
    assert.equal(input.value,'Kept through one refresh')

    if (start==='open') h.toggle()
    reads = 0
    if (start==='open') h.toggle()
    else h.build.refresh()
    const at = every+' '+start
    assert(reads<=10,at+' reads '+reads)
    if (every===1) {
      assert.equal(h.find('executor-footer'),undefined,at+' closes when it never settles')
      assert.equal(input.value,'')
    }
    assert(h.find(board),at)
    assert.doesNotMatch(h.text(),/Build unavailable/)
    busy = false
    assert(h.build.refresh())
    assert.equal(deepest,1,'reads never nest')
    if (h.find('executor-footer__panel')!.hidden) h.toggle()
    assert.match(h.text(),/Hello from the Executor/)
    h.type('Works again')
    h.send()
    await setImmediate()
    assert.equal(h.sent.at(-1)!.text,'Works again')
    h.build.dispose()
  }
})

test('an earlier abort listener cannot use a panel that Build has not disposed yet', async t => {
  type Panel = Awaited<ReturnType<typeof display>>
  const late:[string,(h:Panel)=>void][] = [
    ['send',h=>h.send()],['enter',h=>h.input()?.onkeydown?.({key:'Enter',preventDefault() {}})],
    ['open',h=>{ h.toggle(); if (h.find('executor-footer')) h.toggle() }],['refresh',h=>{ h.build.refresh() }],
    ['refresh and send',h=>{ h.build.refresh(); if (h.input()) h.send() }],
  ]
  for (const [name,act] of late) {
    let reads = 0, seen = ''
    let early = () => {}
    const h = await display(t,{early:()=>early(),bind:host=>({...host,read(stamp) { reads++; return host.read(stamp) }})})
    h.toggle()
    h.type('A')
    const input = h.input()!
    early = () => { reads = 0; act(h); seen = h.text() }
    h.life.abort()
    await setImmediate()
    assert.equal(h.sent.length,0,name)
    assert.equal(reads,0,name+' reads')
    assert.doesNotMatch(seen,/Hello from the Executor|Reviewing/,name+' retires the text at once')
    assert.equal(input.value,'',name)
    assert.equal(h.find('executor-footer'),undefined,name)
  }
})

test('a host session that ends or changes in any callback retires the old panel', async t => {
  type Panel = Awaited<ReturnType<typeof display>>
  const actions:[string,(h:Panel)=>void][] = [
    ['send',h=>h.send()],['refresh',h=>{ h.build.refresh() }],['open',h=>{ h.toggle(); h.toggle() }],
    ['downgrade',h=>{ h.change({writable:false}); h.build.refresh() }],
  ]
  const ends:[string,(h:Panel)=>void][] = [
    ['replaced',h=>{ h.host.signal = new AbortController().signal }],['aborted',h=>h.life.abort()],
  ]
  for (const [action,act] of actions) for (const callback of ['current','now','read'] as const) for (const [end,lose] of ends) {
    // End the session in the first, second, third... call of this callback until the action has no further call.
    for (let nth=1, more=true; more; nth++) {
      assert(nth<40,'the calls are bounded')
      let calls = 0, armed = false, sentBefore = 0
      const count = (name:string,h:()=>Panel) => { if (armed && name===callback && ++calls===nth) { sentBefore = h().sent.length; lose(h()) } }
      const h:Panel = await display(t,{bind:host=>({...host,read(stamp) { count('read',()=>h); return host.read(stamp) }})})
      const { current, now } = h.host
      h.host.current = () => { const held = current(); count('current',()=>h); return held }
      h.host.now = () => { const held = now(); count('now',()=>h); return held }
      h.toggle()
      h.type('A')
      const input = h.input()!, at = [action,callback,end,nth].join(' · ')
      armed = true
      act(h)
      more = calls>=nth
      armed = false
      if (!more) { h.build.dispose(); break }
      await setImmediate()
      assert.equal(h.sent.length,sentBefore,at)
      assert.doesNotMatch(h.text(),/Hello from the Executor|Reviewing/,at)
      assert.equal(h.find('executor-footer'),undefined,at)
      assert.equal(input.value,'',at)
      for (const signal of h.signals) assert(signal.aborted,at)
      let mounts = 0
      h.host.executor = () => { mounts++; return () => {} }
      h.build.refresh()
      assert.equal(mounts,0,at+' stays retired')
      h.build.dispose()
    }
  }
})

test('a new host session gets its own panel and the old one cannot return', async t => {
  for (const during of ['send','cancel'] as const) {
    const h = await display(t), old = h.input
    h.toggle()
    h.type('Old words')
    const input = old()!
    const next = document.createElement('div')
    let second:ReturnType<typeof mountBuild>|undefined
    const replace = () => {
      h.host.signal = new AbortController().signal
      h.root.append(next as never)
      second = mountBuild(next,h.host)
      if (second!=='invalidRoute') t.after(second.dispose)
    }
    if (during==='send') {
      const { current } = h.host
      h.host.current = () => {
        h.host.current = current
        replace()
        return current()
      }
      h.send()
      await setImmediate()
      assert.equal(h.sent.length,0)
    } else {
      h.send()
      await setImmediate()
      h.signals[0].addEventListener('abort',replace,{once:true})
      h.change({writable:false})
      h.build.refresh()
      assert.equal(h.sent.length,1)
      h.change({writable:true})
    }
    assert.equal(input.value,'',during)
    assert(second && second!=='invalidRoute')
    second.refresh()
    h.build.refresh()
    h.build.dispose()
    assert.equal(h.all('executor-footer').length,1,during+' keeps only the new panel')
    h.toggle()
    h.type('New words')
    h.send()
    await setImmediate()
    assert.equal(h.sent.at(-1)!.text,'New words')
    second.dispose()
  }
})

test('a host that changes its own reading cannot move a draft to another conversation', async t => {
  for (const next of [{attempt:'two'},{thread:'other'}]) for (const refresh of [true,false]) {
    let held:ExecutorReading|undefined
    const h = await display(t,{bind:host=>({...host,read:stamp=>held ??= {...host.read(stamp) as ExecutorReading}})})
    h.toggle()
    h.type('For the first one')
    const input = h.input()!, send = h.find('cv-send')!
    Object.assign(held!,next)
    if (refresh) assert(h.build.refresh())
    else h.click(send)
    await setImmediate()
    assert.equal(h.sent.length,0)
    assert.equal(input.value,'')
    assert.notEqual(h.input(),input)
    assert.equal(h.find('executor-footer__panel')!.hidden,true)
    h.toggle()
    h.type('For the next one')
    h.send()
    await setImmediate()
    assert.deepEqual(h.sent.map(({text,scope})=>[text,scope.thread,scope.attempt]),
      [['For the next one',held!.thread,held!.attempt]])
    h.build.dispose()
  }
})

test('sending checks access again before it reaches the host', async t => {
  const h = await display(t)
  h.toggle()
  h.type('Too late')
  assert(h.advance())
  h.change({writable:false})
  h.send()
  await setImmediate()
  assert.equal(h.sent.length,0)
  assert.equal(h.input(),undefined,'the lost permission removes the composer at once')
  assert.match(h.text(),/Read only/)
  assert.match(h.text(),/Hello from the Executor/)

  const other = await display(t)
  other.toggle()
  other.type('Too late')
  other.change({attempt:'two',entries:[]})
  other.send()
  await setImmediate()
  assert.equal(other.sent.length,0)
  assert.doesNotMatch(other.text(),/Hello from the Executor/)

  const gone = await display(t)
  gone.toggle()
  gone.type('Too late')
  gone.grant(null)
  gone.send()
  await setImmediate()
  assert.equal(gone.sent.length,0)
  assert.equal(gone.find('executor-footer'),undefined)
})

test('a send continues through a redraw and its answer settles only the words it sent', async t => {
  const h = await display(t)
  h.toggle()
  h.type('First')
  assert(h.advance())
  h.send()
  await setImmediate()
  assert.deepEqual(h.stamps,[h.stamp],'the host gets the current snapshot')
  assert.deepEqual(h.sent.map(({text,scope})=>[text,scope.thread,scope.attempt]),[['First','main','one']])
  assert(h.advance())
  assert.equal(h.signals[0].aborted,false)
  h.type('Second')
  const {draftId,version} = h.sent[0]
  h.replies[0].resolve({status:'accepted',messageId:'m1',draftId,version})
  await setImmediate()
  assert.equal(h.input()!.value,'Second')
  assert.match(h.text(),/Sent/)
  assert.doesNotMatch(h.text(),/Operator/,'accepted is no delivery')
  h.change({entries:[{id:'m1',attempt:'one',atMs:null,text:'First',delivery:'delivered'}]})
  assert(h.build.refresh())
  assert.match(h.text(),/Operator · delivered/)
})

test('a late answer cannot clear the draft of the next conversation', async t => {
  const h = await display(t)
  h.toggle()
  h.type('First')
  h.send()
  await setImmediate()
  h.change({attempt:'two'})
  assert(h.build.refresh())
  assert(h.signals[0].aborted)
  h.toggle()
  h.type('For the second one')
  const {draftId,version} = h.sent[0]
  h.replies[0].resolve({status:'accepted',messageId:'m1',draftId,version})
  await setImmediate()
  assert.equal(h.input()!.value,'For the second one')
  assert.equal(h.find('cv-feedback')!.textContent,'')
})

test('a late refusal cannot put the words back into a retired text box', async t => {
  const h = await display(t)
  h.toggle()
  h.type('Private words')
  h.send()
  await setImmediate()
  const input = h.input()!
  h.change(null)
  assert(h.build.refresh())
  h.replies[0].resolve({status:'refused'})
  await setImmediate()
  assert.equal(input.value,'')
})

test('access that ends while a lookup is open stops the next send', async t => {
  const lookup = Promise.withResolvers<SendReply>()
  const h = await display(t,{bind:host=>({...host,lookup:()=>lookup.promise})})
  h.toggle()
  h.type('Once')
  h.send()
  await setImmediate()
  h.replies[0].resolve({status:'uncertain'})
  await setImmediate()
  h.send()
  h.change({writable:false})
  lookup.resolve({status:'refused'})
  await setImmediate()
  assert.equal(h.sent.length,1)
  assert.equal(h.input(),undefined)
})

test('an unanswered send is looked up, never repeated blindly', async t => {
  const lookups:unknown[] = []
  const h = await display(t,{bind:host=>({...host,async lookup(_stamp,key) { lookups.push(key); return {status:'uncertain'} }})})
  h.toggle()
  h.type('Once')
  h.send()
  await setImmediate()
  h.replies[0].reject(Error('Lost'))
  await setImmediate()
  assert.equal(h.find('cv-feedback')!.textContent,'Delivery unconfirmed')
  assert(h.advance())
  assert.equal(h.find('cv-send')!.textContent,'Check & retry')
  h.send()
  await setImmediate()
  assert.equal(lookups.length,1)
  assert.equal(h.sent.length,1)
})

test('a read-only host and an ended session offer no text box', async t => {
  const h = await display(t,{readonly:true})
  h.toggle()
  assert.equal(h.input(),undefined)
  assert.match(h.text(),/Read only/)
  const ended = await display(t)
  ended.toggle()
  ended.type('Unsent')
  ended.change({state:'ended'})
  assert(ended.build.refresh())
  assert.equal(ended.input(),undefined)
  assert.match(ended.text(),/Session ended/)
  assert.match(ended.text(),/Hello from the Executor/)
})

test('Escape closes the panel from inside and returns to its button', async t => {
  const h = await display(t)
  h.toggle()
  const press = (more={})=>h.find('executor-footer')!.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape',...more}))
  press({isComposing:true})
  assert.equal(h.find('executor-footer__panel')!.hidden,false)
  press()
  assert.equal(h.find('executor-footer__panel')!.hidden,true)
  assert.equal(document.activeElement,h.find('executor-footer__toggle') as unknown)
  assert.doesNotMatch(h.text(),/Hello from the Executor/)
})

test('removing the panel or ending the mount retires its text', async t => {
  const h = await display(t)
  h.toggle()
  h.type('Draft')
  const input = h.input()!
  delete h.host.executor
  h.send()
  await setImmediate()
  assert.equal(h.sent.length,0)
  assert(h.build.refresh())
  assert.equal(h.find('executor-footer'),undefined)
  assert.equal(input.value,'')
  const other = await display(t)
  other.toggle()
  other.type('Draft')
  const kept = other.input()!
  other.life.abort()
  assert.equal(kept.value,'')
  assert.equal(other.find('executor-footer'),undefined)
})

// #10164. Observe the real panel independently of the BO-48 reference model.
test('an outer read cannot undo a newer redraw, even if the host reuses its reading', async t => {
  for (const action of ['open','refresh'] as const) for (const change of ['same','attempt','thread','denied'] as const) {
    let during = () => {}
    let shared: ExecutorReading | undefined
    const h = await display(t,{bind:host=>({...host,read(stamp) {
      const reading = host.read(stamp)
      if (!reading || reading==='unavailable') return reading
      const reuse = change==='thread' || change==='attempt'
      const held = reuse ? (shared = Object.assign(shared ?? {},reading)) : reading
      const interrupt = during
      during = () => {}
      interrupt()
      return held
    }})})
    h.toggle()
    h.type('For the first conversation')
    const input = h.input()!, submit = h.find('cv-send')!
    if (action==='open') h.toggle()
    during = () => {
      if (change==='denied') h.change(null)
      else h.change({activity:'New reading',entries:[],...(change==='same' ? {} : {[change]:'two'})})
      h.build.refresh()
    }
    if (action==='open') h.toggle()
    else h.build.refresh()
    assert.doesNotMatch(h.text(),/Reviewing a change|Hello from the Executor/)
    if (change==='denied') {
      assert.equal(h.find('executor-footer'),undefined)
      assert.equal(input.value,'')
      assert(h.find(board))
      h.build.dispose()
      continue
    }
    assert.match(h.text(),/New reading/)
    assert.equal(h.find('executor-footer__panel')!.hidden,change!=='same')
    if (change==='same') {
      assert.equal(h.input(),input)
      assert.equal(input.value,'For the first conversation')
    } else {
      assert.equal(input.value,'')
      input.value = 'Retired draft'
      input.dispatchEvent(new Event('input'))
      submit.disabled = false
      h.click(submit)
      await setImmediate()
      assert.equal(h.sent.length,0)
      h.toggle()
      assert.equal(h.input()!.value,'')
    }
    h.type('For the current conversation')
    h.send()
    await setImmediate()
    assert.deepEqual(h.sent.map(({text,scope})=>[text,scope.thread,scope.attempt]),
      [['For the current conversation',change==='thread'?'two':'main',change==='attempt'?'two':'one']])
    h.build.dispose()
  }
})

test('a loss during cancellation leaves a working board and recovery owns its own draft', async t => {
  for (const nested of [false,true]) {
    const h = await display(t)
    h.toggle()
    h.type('Pending')
    h.send()
    await setImmediate()
    const input = h.input()!
    h.type('Unsent')
    h.signals[0].addEventListener('abort',()=>{
      if (nested) {
        h.change({writable:true,activity:'Intermediate'})
        h.advance()
      }
      h.change('unavailable')
    },{once:true})
    h.change({writable:false,activity:'Outer'})
    h.build.refresh()
    assert(h.signals[0].aborted)
    assert.equal(input.value,'')
    assert.equal(h.input(),undefined)
    assert.equal(h.find('executor-footer__summary')!.textContent,'Unavailable')
    assert.doesNotMatch(h.text(),/Outer|Intermediate|Hello from the Executor/)

    const small = () => h.root.all().find(item=>item.dataset.ksize==='line')!
    assert.equal(small().getAttribute('aria-pressed'),'false')
    small().dispatchEvent(new Event('click'))
    assert.equal(small().getAttribute('aria-pressed'),'true')
    assert(h.find(board))

    h.change({stamp:h.stamp!,expiresAtMs:h.first.expiresAtMs,observedAtMs:0,thread:'main',attempt:'one',
      state:'idle',activity:'Recovered',writable:true,gap:false,entries:[]})
    assert(h.advance())
    assert.match(h.text(),/Recovered/)
    assert.equal(h.find('executor-footer__panel')!.hidden,true)
    h.toggle()
    assert.equal(h.input()!.value,'')
    h.type('After recovery')
    const accept = async (index:number) => {
      const {draftId,version} = h.sent[index]
      h.replies[index].resolve({status:'accepted',messageId:'m'+index,draftId,version})
      await setImmediate()
    }
    await accept(0)
    assert.equal(h.input()!.value,'After recovery')
    assert.equal(h.find('cv-feedback')!.textContent,'')
    h.send()
    await setImmediate()
    assert.deepEqual(h.sent.map(message=>message.text),['Pending','After recovery'])
    await accept(1)
    assert.equal(h.input()!.value,'')
    assert.equal(h.find('cv-feedback')!.textContent,'Sent')
    h.build.dispose()
  }
})
