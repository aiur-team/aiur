import assert from 'node:assert/strict'
import test, {type TestContext} from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'
import { buildGantt } from './src/build-gantt.ts'
import { buildList } from './src/build-list.ts'
import { buildLinks, type BuildHistory } from './src/build-links.ts'

function address(path:string) {
  let at=0
  const entries:{state:unknown,url:string}[]=[{state:null,url:path}]
  let denied=false
  const browser=Object.assign(new EventTarget(),{
    history:{
      get state(){return entries[at].state},
      get length(){return entries.length},
      pushState(state:unknown,_title:string,url:string){
        if(denied)throw Error('Unavailable')
        entries.splice(++at,entries.length,{state,url})
      },
      replaceState(state:unknown,_title:string,url:string){entries[at]={state,url}},
    },
  })
  Object.defineProperty(browser,'location',{get:()=>new URL(entries[at].url,'https://host.example')})
  const pop=()=>browser.dispatchEvent(Object.assign(new Event('popstate'),{state:entries[at].state}))
  return {entries,browser:browser as unknown as Window,here:()=>entries[at].url,
    back(){if(at>0){at--;pop()}},forward(){if(at+1<entries.length){at++;pop()}},block(){denied=true}}
}

function reload(t:TestContext,h:Awaited<ReturnType<typeof shared>>) {
  h.build.dispose()
  const nav={type:'reload',name:h.browser.location.href}
  Object.assign(h.browser,{document:{},performance:{getEntriesByType:()=>[nav]}})
  const mounted=mountBuild(h.root as unknown as HTMLElement,h.host)
  if(mounted==='invalidRoute') assert.fail('Unexpected mount failure')
  t.after(mounted.dispose)
  return mounted
}

const unknown='This ticket link cannot be opened here.'
type Key={project:string,repository:string,ticket:string,generation:string}
/** One host table over the sample board. A reference is a name for one exact ticket, never a grant. */
async function shared(t:TestContext,url:string|((ref:(id:string,change?:Partial<Key>)=>string)=>string),change:(host:BuildHost)=>void=()=>{},opted=true) {
  const root=simulatedDOM(t)
  // The offline notice listens on the window. Its timers never run here.
  Object.defineProperty(globalThis,'window',{configurable:true,value:Object.assign(new EventTarget(),{setTimeout:()=>0})})
  const frame=await snapshot({planningInput,projectPlanning}), life=new AbortController()
  const table=new Map<string,Key>(), late:string[]=[], {binding}=frame
  const answer=frame.answers[0].result
  assert(answer.kind==='ready')
  const rows=Object.values(answer.sections).flat()
  const key=(id:string,change:Partial<Key>={}):Key=>({project:binding.project,repository:binding.repository,ticket:id,
    generation:rows.find(row=>row.id===id)?.identity.generation??'1',...change})
  const ref=(id:string,change?:Partial<Key>)=>{
    const value=key(id,change), known=[...table].find(([,item])=>JSON.stringify(item)===JSON.stringify(value))
    if(known)return known[0]
    const name='sample-reference-'+String(table.size).padStart(4,'0')
    table.set(name,value)
    return name
  }
  const links={
    refer:({ticket,project,repository,generation}:Key):string|null=>ref(ticket,{project,repository,generation}),
    resolve:(name:string):Key|null=>table.get(name)??null,
  }
  const page=address(typeof url==='string'?url:url(ref))
  let grant:BuildStamp|null=frame.stamp
  const opened:{key:Key,signal:AbortSignal,close():void,neighbors:{dependsOn:{id:string,open():void}[],unblocks:{id:string,open():void}[]}}[]=[]
  const host:BuildHost={
    path:'/build',binding,signal:life.signal,now:()=>frame.now,current:()=>grant,
    read:filter=>frame.answers.find(({result})=>result.kind==='ready'&&JSON.stringify(result.state.scope)===JSON.stringify(filter))??null,
    history:buildLinks(page.browser,opted?{tickets:links}:undefined),view:'Kanban',views:{List:buildList(),Gantt:buildGantt()},
    ticket:view=>{
      if(view.signal.aborted)late.push(view.key.ticket)
      opened.push(view as unknown as typeof opened[number])
    },
    panels:{workers:view=>{ if(view.current())api.open=id=>view.open(id,key(id).generation,view.root); if(view.current())api.filter=()=>view.filter('lane',rows.find(row=>row.lane!==rows.find(item=>item.id==='5')!.lane)!.lane!) }},
  }
  change(host)
  const build=mountBuild(root as unknown as HTMLElement,host)
  if(build==='invalidRoute')assert.fail('Unexpected mount failure')
  t.after(build.dispose)
  const api={...page,late,ids:rows.map(row=>row.id),root,frame,host,build,links,table,ref,key,opened,open:(_:string)=>{},filter:()=>{},
    now:()=>opened.filter(item=>!item.signal.aborted).map(item=>item.key.ticket),
    note:()=>root.all().filter(item=>item.textContent===unknown).length,
    press:(name:string)=>root.all().find(item=>item.dataset.focus===name)!.dispatchEvent(new Event('click')),
    cards:()=>root.querySelectorAll('.bd-card').length,
    grant(value:BuildStamp|null){grant=value}}
  const first={note:api.note(),opened:api.now()}
  // Install the panel actions of this object.
  build.refresh()
  return Object.assign(api,{first})
}

test('a ticket link opens exactly that ticket on load and after a reload, and closing removes it',async t=>{
  const h=await shared(t,ref=>'/build?view=kanban&ticket='+ref('5'))
  assert.deepEqual(h.now(),['5'])
  assert.equal(h.note(),0)
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('5'))
  const again=reload(t,h)
  assert.deepEqual(h.now(),['5'])
  h.opened.at(-1)!.close()
  // The next reading does not open it again.
  assert(again.refresh())
  assert.deepEqual(h.now(),[])
  assert.equal(h.here(),'/build?view=kanban')
  assert.equal(h.entries.length,1)
  assert.deepEqual(Object.keys(h.entries[0].state as object).sort(),['aiurBuild','cursor'])
})

test('opening, a neighbour, a tab, Back and Forward keep the address on the ticket that is open',async t=>{
  const h=await shared(t,'/build')
  assert.equal(h.here(),'/build?view=kanban')
  h.open('5')
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('5'))
  assert.equal(h.entries.length,1)
  let other:{id:string,open():void}|undefined
  for(const id of h.ids) if(!other&&id!=='5') {
    h.open(id)
    const {dependsOn,unblocks}=h.opened.at(-1)!.neighbors
    other=[...dependsOn,...unblocks].find(item=>item.id!=='5')
  }
  assert(other)
  other.open()
  assert.deepEqual(h.now(),[other.id])
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref(other.id))
  h.press('view:List')
  assert.equal(h.here(),'/build?view=list&ticket='+h.ref(other.id))
  h.opened.at(-1)!.close()
  h.open('5')
  assert.equal(h.entries.length,2)
  h.back()
  assert.deepEqual(h.now(),[other.id])
  h.forward()
  assert.deepEqual(h.now(),['5'])
  h.opened.at(-1)!.close()
  h.back()
  h.forward()
  assert.deepEqual(h.now(),[],'an entry without a ticket closes the one from the other entry')
  // A late handler of a closed or replaced ticket changes nothing.
  const before=h.here()
  other.open()
  h.opened[0].close()
  assert.equal(h.here(),before)
  assert.deepEqual(h.now(),[])
})

test('every reference that does not lead to this exact ticket shows one same text and leaves the board',async t=>{
  const cases:[string,(ref:(id:string,change?:Partial<Key>)=>string)=>string,((host:BuildHost)=>void)?][]=[
    ['unknown',()=>'sample-reference-9999'],['a bare number',()=>'5'],['a long number',()=>'0000000000000005'],
    ['malformed',()=>'sample.reference.0001'],['empty',()=>''],['too long',()=>'a'.repeat(65)],
    ['repeated',ref=>ref('5')+'&ticket='+ref('5')],['conflicting',ref=>ref('5')+'&ticket='+ref('4')],
    ['other repository, same number',ref=>ref('5',{repository:'other/repository'})],
    ['other project',ref=>ref('5',{project:'other'})],['another generation',ref=>ref('5',{generation:'reopened'})],
    ['not on the board',ref=>ref('hidden')],['no ticket reader',ref=>ref('5'),host=>{ delete host.ticket }],
  ]
  let text:string|undefined
  for(const [name,make,change] of cases) {
    const h=await shared(t,ref=>'/build?view=kanban&ticket='+make(ref),change)
    // A careless table that knows these names changes nothing.
    for(const loose of ['5','','sample.reference.0001','a'.repeat(65)])h.table.set(loose,h.key('5'))
    // The text belongs to the first paint, so look at a fresh mount.
    const page=address('/build?view=kanban&ticket='+make(h.ref))
    h.host.history=buildLinks(page.browser,{tickets:h.links})
    h.build.dispose()
    const build=mountBuild(h.root as unknown as HTMLElement,h.host)
    if(build==='invalidRoute')assert.fail('Unexpected mount failure')
    t.after(build.dispose)
    assert.deepEqual(h.now(),[],name)
    assert.equal(h.note(),1,name)
    assert(h.cards()>0,name)
    assert.equal(page.here(),'/build?view=kanban',name)
    const seen=h.root.all().map(item=>item.textContent).join('\n')
    text??=seen
    if(name!=='no ticket reader')assert.equal(seen,text,name+' tells nothing else')
    build.dispose()
  }
})

test('without opt-in a ticket stays out of the address and a reference opens nothing',async t=>{
  const h=await shared(t,ref=>'/build?view=kanban&ticket='+ref('5'),undefined,false)
  assert.deepEqual(h.opened,[])
  assert.equal(h.first.note,0)
  assert.equal(h.here(),'/build?view=kanban')
  h.open('5')
  assert.deepEqual(h.now(),['5'])
  assert.equal(h.here(),'/build?view=kanban')
})

test('a reference that the host cannot give back exactly is never written',async t=>{
  const h=await shared(t,'/build')
  const {refer,resolve}=h.links
  const broken:[string,()=>void][]=[
    ['none',()=>{ h.links.refer=()=>null }],['number',()=>{ h.links.refer=()=>'5'; h.links.resolve=()=>h.key('5') }],
    ['address part',()=>{ h.links.refer=()=>'sample-reference&project=private'; h.links.resolve=()=>h.key('5') }],
    ['another project',()=>{ h.links.resolve=()=>h.key('5',{project:'other'}) }],
    ['throws',()=>{ h.links.refer=()=>{ throw Error('Host') } }],
    ['resolve throws',()=>{ h.links.resolve=()=>{ throw Error('Host') } }],
    ['another ticket',()=>{ h.links.resolve=()=>h.key('4') }],
    ['another generation',()=>{ h.links.resolve=()=>h.key('5',{generation:'reopened'}) }],
    ['another repository',()=>{ h.links.resolve=()=>h.key('5',{repository:'other/repository'}) }],
  ]
  for(const [name,change] of broken) {
    Object.assign(h.links,{refer,resolve})
    h.open('4')
    assert.match(h.here(),/&ticket=/,name)
    change()
    h.open('5')
    assert.deepEqual(h.now(),['5'],name+' still opens the ticket')
    assert.equal(h.here(),'/build?view=kanban',name)
    h.opened.at(-1)!.close()
  }
})

test('a lost grant writes and opens nothing, and a link waits for the first authorized board',async t=>{
  const h=await shared(t,'/build')
  h.open('5')
  const here=h.here()
  let calls=0
  const {refer,resolve}=h.links
  h.links.refer=key=>{ calls++; return refer(key) }
  h.links.resolve=name=>{ calls++; return resolve(name) }
  h.grant(null)
  h.build.refresh()
  h.opened.at(-1)!.close()
  h.back()
  assert.deepEqual([h.here(),calls],[here,0])
  // Access that returns does not reopen the ticket that the loss forgot.
  h.grant(h.frame.stamp)
  h.build.refresh()
  assert.deepEqual(h.now(),[])
  assert.equal(h.here(),'/build?view=kanban')

  const next=address('/build?view=kanban&ticket='+h.ref('5'))
  h.host.history=buildLinks(next.browser,{tickets:h.links})
  h.build.dispose()
  h.grant(null)
  calls=0
  const late=mountBuild(h.root as unknown as HTMLElement,h.host)
  if(late==='invalidRoute')assert.fail('Unexpected mount failure')
  t.after(late.dispose)
  assert.deepEqual([h.now(),calls,h.note()],[[],0,0])
  h.grant(h.frame.stamp)
  late.refresh()
  assert.deepEqual(h.now(),['5'])
})

test('a retained snapshot keeps the link of its ticket, and a filter that hides the ticket removes it',async t=>{
  const h=await shared(t,'/build')
  const {read}=h.host
  h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
  h.build.refresh()
  h.open('5')
  const here=h.here()
  h.host.read=()=>null
  h.build.refresh()
  assert.deepEqual(h.now(),[])
  assert.equal(h.here(),here)
  h.host.read=read
  h.build.refresh()
  assert.deepEqual(h.now(),['5'])
  assert.equal(h.here(),here)
  h.filter()
  assert.deepEqual(h.now(),[])
  assert.equal(h.here(),'/build?view=kanban')
})

test('host code inside a lookup that refreshes, replaces or ends Build leaves the newest address',async t=>{
  for(const call of ['refer','resolve'] as const) for(const [name,act] of [
    ['another ticket',(h:Awaited<ReturnType<typeof shared>>)=>h.open('4')],
    ['refresh',(h:Awaited<ReturnType<typeof shared>>)=>{ h.build.refresh() }],
    ['lost',(h:Awaited<ReturnType<typeof shared>>)=>{ h.grant(null) }],
    ['ended',(h:Awaited<ReturnType<typeof shared>>)=>h.build.dispose()],
  ] as const) {
    const h=await shared(t,'/build'), at=call+' · '+name
    const plain=h.links[call] as unknown as (value:never)=>never
    let armed=true
    Object.assign(h.links,{[call]:(value:never)=>{
      const answer=plain(value)
      if(armed){ armed=false; act(h) }
      return answer
    }})
    h.open('5')
    assert.deepEqual(h.late,[],at+' calls no reader for a ticket that already closed')
    if(name==='lost'||name==='ended') {
      assert.deepEqual(h.now(),[],at)
      assert.equal(h.here(),'/build?view=kanban',at)
    } else {
      const id=name==='refresh'?'5':'4'
      assert.deepEqual(h.now(),[id],at)
      assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref(id),at)
    }
  }
})

test('Back while the board is unavailable cannot leave another ticket open under that address',async t=>{
  const h=await shared(t,'/build')
  h.open('5')
  h.press('view:List')
  h.opened.at(-1)!.close()
  h.open('4')
  const {read}=h.host
  h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
  h.build.refresh()
  h.host.read=()=>null
  h.build.refresh()
  h.back()
  h.host.read=read
  h.build.refresh()
  // The entry that Back reached had ticket 5 on Kanban.
  assert.deepEqual(h.now(),['5'])
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('5'))
  h.forward()
  assert.deepEqual(h.now(),['4'])
  assert.equal(h.here(),'/build?view=list&ticket='+h.ref('4'))
})

test('a lookup that refreshes Build during Back opens the ticket of that address once',async t=>{
  const h=await shared(t,'/build')
  h.open('5')
  h.press('view:List')
  h.opened.at(-1)!.close()
  const {resolve}=h.links
  let armed=true
  h.links.resolve=name=>{
    if(armed){ armed=false; h.build.refresh() }
    return resolve(name)
  }
  h.back()
  assert.equal(armed,false)
  for(const step of ['at once','after a refresh']) {
    assert.deepEqual(h.now(),['5'],step)
    assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('5'),step)
    assert.equal(h.note(),0,step)
    if(step==='at once')h.build.refresh()
  }
})

test('closing the ticket that such a lookup opened closes it for good',async t=>{
  const h=await shared(t,'/build')
  h.open('5')
  h.press('view:List')
  h.opened.at(-1)!.close()
  const {resolve}=h.links
  let armed=true
  h.links.resolve=name=>{
    if(armed){ armed=false; h.build.refresh() }
    return resolve(name)
  }
  h.back()
  assert.equal(armed,false)
  h.opened.at(-1)!.close()
  h.build.refresh()
  assert.deepEqual(h.now(),[])
  assert.equal(h.here(),'/build?view=kanban')
})

test('a closed ticket gets its reference back when it opens again, and a setting never brings it back',async t=>{
  const h=await shared(t,'/build')
  h.press('view:Gantt')
  for(const step of ['first','again']) {
    h.open('5')
    assert.equal(h.here(),'/build?view=gantt&ticket='+h.ref('5'),step)
    h.opened.at(-1)!.close()
    assert.equal(h.here(),'/build?view=gantt',step)
  }
  h.press('span:7')
  assert.equal(h.here(),'/build?view=gantt&span=7')
  h.open('5')
  assert.equal(h.here(),'/build?view=gantt&span=7&ticket='+h.ref('5'))
})

test('a table that refreshes Build while it draws leaves the newest board in control of the address',async t=>{
  const h=await shared(t,'/build'), {refer}=h.links
  h.open('5')
  let armed=true
  h.links.refer=key=>{
    if(armed){ armed=false; h.build.refresh() }
    return refer(key)
  }
  h.build.refresh()
  assert.equal(armed,false)
  assert.deepEqual(h.now(),['5'])
  h.opened.at(-1)!.close()
  h.open('4')
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('4'))
})

test('an address that changed while offline opens its ticket only by the table and board of the new reading',async t=>{
  const changes:[string,(h:Awaited<ReturnType<typeof shared>>)=>void,string[],number,boolean][]=[
    ['unchanged',()=>{},['5'],0,true],
    ['reference withdrawn',h=>{ h.links.resolve=()=>null },[],1,false],
    ['ticket reopened',h=>{ h.links.resolve=()=>h.key('5',{generation:'before'}) },[],1,false],
    ['other repository, same number',h=>{ h.links.resolve=()=>h.key('5',{repository:'other/repository'}) },[],1,false],
  ]
  for(const retained of [true,false]) for(const [name,change,open,note,linked] of changes) {
    const h=await shared(t,'/build'), {read}=h.host, at=name+' · '+retained
    h.open('5')
    h.press('view:List')
    h.opened.at(-1)!.close()
    if(retained)h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
    h.build.refresh()
    h.host.read=()=>null
    h.build.refresh()
    h.back()
    assert.deepEqual([h.now(),h.note()],[[],0],at+' waits')
    change(h)
    h.host.read=read
    h.build.refresh()
    assert.deepEqual([h.now(),h.note()],[open,note],at)
    assert.equal(h.here(),'/build?view=kanban'+(linked?'&ticket='+h.ref('5'):''),at)
  }
})

test('a changed grant opens nothing and asks the table nothing after Back',async t=>{
  const h=await shared(t,'/build')
  h.open('5')
  h.press('view:List')
  h.opened.at(-1)!.close()
  let calls=0
  h.links.resolve=()=>{ calls++; return h.key('5') }
  h.grant({...h.frame.stamp,grantRevision:'changed'})
  h.back()
  h.build.refresh()
  assert.deepEqual([h.now(),calls,h.cards(),h.note()],[[],0,0,0])
})

test('a refused grant or decision drops the reference from this entry, and a lost connection keeps it',async t=>{
  const cases:[string,boolean,(h:Awaited<ReturnType<typeof shared>>)=>void][]=[
    ['connection lost',false,()=>{}],
    ['allowed snapshot',false,h=>{ h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000}) }],
    ['grant unknown',false,h=>{ h.grant(null) }],
    ['refused at once',true,h=>{ h.host.retain=()=>null }],
    ['refused later',true,h=>{
      h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
      h.build.refresh()
      h.host.retain=()=>null
    }],
    ['grant replaced',true,h=>{ h.grant({...h.frame.stamp,grantRevision:'changed'}) }],
  ]
  for(const back of [false,true]) for(const [name,dropped,change] of cases) {
    const h=await shared(t,'/build'), {read}=h.host, at=name+' · '+back
    h.open('5')
    if(back) {
      h.press('view:List')
      h.opened.at(-1)!.close()
    }
    h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
    h.build.refresh()
    if(back) {
      // The entry behind holds the link. Back reaches it while offline.
      h.host.read=()=>null
      h.build.refresh()
      h.back()
    } else delete h.host.retain
    const length=h.entries.length, linked='/build?view=kanban&ticket='+h.ref('5')
    if(back&&name==='connection lost')continue
    h.host.read=()=>null
    if(!back&&(name==='refused at once'||name==='refused later')) {
      h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
      h.host.read=read
      h.build.refresh()
      h.host.read=()=>null
    }
    change(h)
    h.build.refresh()
    assert.equal(h.here(),dropped?'/build?view=kanban':linked,at)
    assert.equal(h.entries.length,length,at+' adds no entry')
    assert.deepEqual(h.now(),[],at)
    assert.equal(h.note(),0,at)
    if(!dropped)continue
    // Access that returns later opens nothing by itself.
    h.grant(h.frame.stamp)
    h.host.read=read
    h.build.refresh()
    assert.deepEqual(h.now(),[],at)
    assert.equal(h.here(),'/build?view=kanban',at)
    // A link that was waiting gets the same text as any other rejected one.
    assert.equal(h.note(),back?1:0,at)
  }
})

test('a refusal leaves an address that belongs to another owner alone',async t=>{
  for(const state of [null,{router:'other'},{aiurBuild:'1-2-3-4',cursor:0}]) {
    const h=await shared(t,'/build')
    h.open('5')
    const url='/build?view=kanban&ticket=other-router-name-01'
    h.browser.history.replaceState(state,'',url)
    h.grant({...h.frame.stamp,grantRevision:'changed'})
    h.build.refresh()
    assert.equal(h.here(),url)
    assert.deepEqual(h.entries[0].state,state)
  }
})

test('Back or Forward at any moment of a recovery never reopens a closed ticket',async t=>{
  for(const opted of [true,false]) for(const way of ['back','forward'] as const) for(const there of ['none','open','closed']) for(const closed of [true,false]) {
    let fired=true, most=0
    for(let nth=1;fired;nth++) {
      const h=await shared(t,'/build',undefined,opted), {read,current}=h.host, at=[opted,way,there,closed,nth].join(' · ')
      const go=()=>h[way](), close=()=>h.opened.at(-1)!.close()
      h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
      h.build.refresh()
      if(way==='forward')h.press('view:List')
      // The entry to return to: it never had a ticket, still has one, or had one that was closed.
      if(there!=='none')h.open('5')
      if(there==='closed')close()
      if(way==='back')h.press('view:List')
      else { h.back(); h.build.refresh() }
      if(h.now().length)close()
      h.open('4')
      if(closed)close()
      h.host.read=()=>null
      h.build.refresh()
      let left=nth
      const step=()=>{ if(!--left)go() }
      h.host.read=filter=>{ step(); return read(filter) }
      h.host.current=()=>{ step(); return current() }
      const {retain}=h.host
      h.host.retain=stamp=>{ step(); return retain(stamp) }
      h.build.refresh()
      fired=left<=0
      most=nth
      h.host.read=read
      h.host.current=current
      if(!fired)go()
      h.build.refresh()
      const ticket=opted&&there==='open'?['5']:[], view=way==='back'?'Kanban':'List'
      assert.deepEqual(h.now(),ticket,at)
      assert.equal(h.here(),'/build?view='+view.toLowerCase()+(ticket.length?'&ticket='+h.ref('5'):''),at)
      assert.equal(h.root.all().find(item=>item.attrs.get('aria-selected')==='true')?.dataset.focus,'view:'+view,at)
      assert.equal(h.entries.length,2,at)
    }
    assert(most>10,'a recovery asks the host often')
  }
})

test('closing a ticket removes its reference also without access, but never the one of another entry',async t=>{
  for(const way of ['access lost','offline','offline after Back'] as const) {
    const h=await shared(t,'/build'), {read}=h.host
    h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
    h.build.refresh()
    h.open('5')
    h.press('view:List')
    if(way==='offline after Back') {
      h.opened.at(-1)!.close()
      h.open('4')
    }
    const {close}=h.opened.at(-1)!, length=h.entries.length
    if(way==='access lost') h.grant(null)
    else {
      h.host.read=()=>null
      h.build.refresh()
    }
    if(way==='offline after Back')h.back()
    close()
    const back=way==='offline after Back', here=back?'/build?view=kanban&ticket='+h.ref('5'):'/build?view=list'
    assert.equal(h.here(),here,way)
    h.grant(h.frame.stamp)
    h.host.read=read
    h.build.refresh()
    assert.deepEqual(h.now(),back?['5']:[],way)
    assert.equal(h.here(),here,way)
    assert.equal(h.note(),0,way)
    assert.equal(h.entries.length,length,way)
  }
})

test('a refusal that lets the host draw a newer board keeps the reference of the ticket on that board',async t=>{
  const h=await shared(t,'/build'), {read}=h.host
  h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
  h.build.refresh()
  h.open('5')
  h.host.reconnect=signal=>new Promise(()=>signal.addEventListener('abort',()=>{
    h.host.read=read
    h.build.refresh()
    h.open('4')
  }))
  h.host.read=()=>null
  h.build.refresh()
  h.press('reconnect')
  h.host.retain=()=>null
  h.build.refresh()
  assert.deepEqual(h.now(),['4'])
  assert.equal(h.here(),'/build?view=kanban&ticket='+h.ref('4'))
})

test('a view that saves a setting after the ticket closed writes no reference',async t=>{
  let save:((value:{list:'lanes'})=>void)|undefined
  const h=await shared(t,'/build',host=>{ host.views={List:view=>{ save=value=>view.presentation!.save(value) }} })
  h.press('view:List')
  h.open('5')
  h.opened.at(-1)!.close()
  save!({list:'lanes'})
  assert.equal(h.here(),'/build?view=list&list=lanes')
})

/** The contract that hosts could implement before ticket links existed. */
type EarlierHistory=(input:{path:'/'|'/build',signal:AbortSignal,initial:string,open(view:never):void})=>{
  requested:'List'
  begin(view:string,current:()=>boolean):{restore?:object,save(value:object):void,finish(...args:unknown[]):void}
  scroll<T>(previous:T):T
}

test('an earlier history adapter without ticket hooks still paints, opens, closes and recovers',async t=>{
  const calls:string[]=[], given:unknown[]=[]
  const earlier:EarlierHistory=()=>({
    requested:'List',
    begin:view=>({save(){},finish(...args:unknown[]){ calls.push(view); given.push(...args) }}),
    scroll:previous=>previous,
  })
  // This assignment is the type check of the old contract.
  const history:BuildHistory=earlier
  const h=await shared(t,'/build',host=>{ host.history=history }), {read}=h.host
  const usable=(at:string)=>{
    assert.equal(h.root.all().some(item=>item.textContent==='Build unavailable'),false,at)
    assert.equal(h.root.all().find(item=>item.attrs.get('aria-selected')==='true')?.dataset.focus,'view:List',at)
  }
  usable('first paint')
  h.host.retain=stamp=>({stamp,untilMs:h.frame.now+60_000})
  h.build.refresh()
  h.open('5')
  assert.deepEqual(h.now(),['5'])
  // An allowed loss keeps the ticket, a refused one ends it.
  h.host.read=()=>null
  h.build.refresh()
  assert.deepEqual(h.now(),[])
  h.host.read=read
  assert.equal(h.build.refresh(),true)
  assert.deepEqual(h.now(),['5'])
  h.opened.at(-1)!.close()
  h.build.refresh()
  assert.deepEqual(h.now(),[])
  usable('closed')
  h.open('5')
  h.host.read=()=>null
  h.build.refresh()
  h.host.retain=()=>null
  h.build.refresh()
  h.grant({...h.frame.stamp,grantRevision:'changed'})
  h.build.refresh()
  h.grant(h.frame.stamp)
  h.host.read=read
  assert.equal(h.build.refresh(),true)
  assert.deepEqual(h.now(),[])
  usable('recovered')
  // A live board whose grant is replaced ends and returns as well.
  h.grant({...h.frame.stamp,grantRevision:'changed'})
  assert.equal(h.build.refresh(),false)
  assert(h.root.all().some(item=>item.textContent==='Build unavailable'))
  h.grant(h.frame.stamp)
  assert.equal(h.build.refresh(),true)
  usable('recovered again')
  assert.equal(h.note(),0)
  assert.equal(h.here(),'/build')
  assert(calls.length>=5&&calls.every(view=>view==='List'))
  // It never asked for ticket links, so it gets no project, repository or ticket.
  assert.deepEqual(given,[])
})

test('without an offline snapshot a replaced grant still forgets the link that Back reached, and an interruption keeps it',async t=>{
  const other=(h:Awaited<ReturnType<typeof shared>>)=>h.grant({...h.frame.stamp,grantRevision:'replaced'})
  const cases:[string,boolean,(h:Awaited<ReturnType<typeof shared>>)=>void][]=[
    ['replaced after Back',true,h=>{ h.back(); other(h); h.build.refresh() }],
    ['replaced before Back',true,h=>{ other(h); h.build.refresh(); h.back() }],
    ['interrupted only',false,h=>{ h.back(); h.build.refresh() }],
    ['grant unknown',false,h=>{ h.back(); h.grant(null); h.build.refresh() }],
  ]
  for(const [name,forgotten,act] of cases) {
    const h=await shared(t,'/build'), {read}=h.host, {resolve}=h.links
    let lookups=0
    h.open('5')
    h.press('view:List')
    h.opened.at(-1)!.close()
    h.links.resolve=reference=>{ lookups++; return resolve(reference) }
    h.host.read=()=>null
    h.build.refresh()
    act(h)
    const here='/build?view=kanban'+(forgotten?'':'&ticket='+h.ref('5'))
    assert.deepEqual([h.here(),lookups],[here,0],name)
    h.grant(h.frame.stamp)
    h.host.read=read
    h.build.refresh()
    assert.deepEqual(h.now(),forgotten?[]:['5'],name)
    assert.equal(h.here(),here,name)
    assert.equal(h.note(),forgotten?1:0,name)
    if(forgotten)assert.equal(lookups,0,name)
    assert.equal(h.entries.length,2,name)
  }
})
