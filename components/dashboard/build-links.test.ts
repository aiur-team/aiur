import assert from 'node:assert/strict'
import test, {type TestContext} from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'
import { buildTimeline } from './src/build-timeline.ts'
import { buildGantt } from './src/build-gantt.ts'
import { buildList } from './src/build-list.ts'
import { buildLinks } from './src/build-links.ts'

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

async function setup(t:TestContext,url:string,options:{path?:'/'|'/build',off?:boolean,tickets?:boolean,initial?:'Kanban',dag?:boolean|'only'}={}) {
  const root=simulatedDOM(t)
  const page=address(url)
  const frame=await snapshot({planningInput,projectPlanning})
  const life=new AbortController()
  let grant:BuildStamp|null=frame.stamp
  let opened=0, writes=0
  const host:BuildHost={
    path:options.path??'/build', binding:frame.binding,signal:life.signal,now:()=>frame.now,current:()=>grant,
    read:()=>frame.answers[0],history:options.off?undefined:buildLinks(page.browser),
    view:options.initial,views:{Timeline:buildTimeline(),Gantt:buildGantt(),List:buildList(),'Build order':()=>{opened++}},
    ticket:options.tickets?()=>{writes++}:undefined,
  }
  let drawn=0
  if(options.dag==='only')host.views={}
  if(options.dag)host.views!.DAG=()=>{drawn++}
  const mounted=mountBuild(root as unknown as HTMLElement,host)
  if(mounted==='invalidRoute')assert.fail('Unexpected mount failure')
  t.after(mounted.dispose)
  const tabs=()=>root.all().filter(item=>item.attrs.get('role')==='tab')
  const tab=(key:string)=>tabs().find(item=>item.attrs.get('aria-label')===key)!
  const button=(key:string)=>root.all().find(item=>item.dataset.focus===key)!
  const press=(key:string)=>button(key).dispatchEvent(new Event('click'))
  const selected=()=>tabs().find(item=>item.attrs.get('aria-selected')==='true')?.attrs.get('aria-label')
  return {...page,root,host,tab,button,press,selected,mounted,opened:()=>opened,drawn:()=>drawn,writes:()=>writes,
    revoke(){grant=null},abort(){life.abort()}}
}

test('V0 List alias canonicalizes without copying secrets, ticket IDs or private filters into browser state',async t=>{
  const h=await setup(t,'/?view=gantt&view=list&list=epics&model=private&lane=secret&ticket=42&project=personal#chat',{path:'/'})
  assert.equal(h.selected(),'List')
  assert.equal(h.button('list:lanes').attrs.get('aria-pressed'),'true')
  assert.equal(h.here(),'/?view=list&list=lanes')
  h.press('list:features')
  assert.equal(h.here(),'/?view=list&list=features')
  assert.equal(h.entries.length,1)
  h.press('view:Kanban')
  assert.equal(h.here(),'/?view=kanban')
  h.back()
  assert.equal(h.button('list:features').attrs.get('aria-pressed'),'true')
  assert.equal(h.opened(),0)
  assert.doesNotMatch(JSON.stringify(h.entries),/operator|private|secret|42&|personal|chat|github|lane=|ticket=|workspace/)
})

test('axis controls replace one link, explicit tab choices push once and Back and Forward restore only public settings',async t=>{
  const h=await setup(t,'/build?view=gantt&live=min&span=7&trees=1&ticket=654321',{tickets:true})
  assert.equal(h.selected(),'Gantt')
  assert.equal(h.here(),'/build?view=gantt&trees=1&live=min&span=7')
  assert.equal(h.button('minimize').attrs.get('aria-expanded'),'false')
  assert.equal(h.button('trace').attrs.get('aria-pressed'),'true')
  h.press('trace')
  h.press('span:30')
  h.press('minimize')
  assert.equal(h.here(),'/build?view=gantt&span=30')
  h.press('view:Timeline')
  h.press('view:Timeline')
  h.mounted.refresh()
  assert.equal(h.here(),'/build')
  assert.equal(h.entries.length,2)
  h.back()
  assert.equal(h.selected(),'Gantt')
  assert.equal(h.button('span:30').attrs.get('aria-pressed'),'true')
  assert.equal(document.activeElement,h.tab('Gantt'))
  h.forward()
  assert.equal(h.selected(),'Timeline')
  assert.equal(h.entries.length,2)
  assert.equal(h.writes(),0)
})

test('browser shortcuts pass through and keyboard tab activation shares the same history as pointer input',async t=>{
  const h=await setup(t,'/build')
  const item=h.tab('Timeline')
  item.focus()
  const key=(altKey:boolean)=>{
    const event=Object.assign(new Event('keydown',{cancelable:true}),{key:'ArrowRight',altKey})
    Object.defineProperty(event,'target',{value:item})
    item.parent!.dispatchEvent(event)
    return event.defaultPrevented
  }
  assert.equal(key(true),false)
  assert.equal(document.activeElement,item)
  assert(key(false))
  assert.equal(document.activeElement,h.tab('Kanban'))
  assert.equal(h.entries.length,1)
  // Native buttons dispatch click on Enter or Space.
  document.activeElement!.dispatchEvent(new Event('click'))
  assert.equal(h.here(),'/build?view=kanban')
  h.press('view:Build order')
  assert.equal(h.opened(),1)
  assert.equal(h.here(),'/build?view=build-order')
  h.back()
  assert.equal(h.selected(),'Kanban')
  assert.equal(h.entries.length,3)
})

test('unavailable settings and non-decimal spans never become routes or activate unavailable controls',async t=>{
  const h=await setup(t,'/build?view=list&list=priority&ticket=120')
  assert.equal(h.here(),'/build?view=list')
  assert.equal(h.button('list:priority').disabled,true)
  h.press('view:Gantt')
  delete h.host.views!.List
  h.back()
  assert.equal(h.selected(),'Timeline')
  assert.equal(h.here(),'/build')
  assert(h.root.all().some(item=>item.textContent==='Previous view unavailable. Showing Timeline.'))
  assert.equal(document.activeElement?.getAttribute('role'),'heading')
})

test('a revoked grant or disposed mount cannot restore or lazy load a page on Back',async t=>{
  const h=await setup(t,'/build?view=build-order')
  assert.equal(h.opened(),1)
  h.press('view:List')
  h.revoke()
  h.back()
  assert.equal(h.selected(),undefined)
  assert.equal(h.opened(),1)
  h.abort()
  h.forward()
  assert.equal(h.selected(),undefined)
})

test('browser history failure leaves local navigation available',async t=>{
  const h=await setup(t,'/build?view=gantt&span=7.0&live=no&trees=1')
  assert.equal(h.here(),'/build?view=gantt')
  h.block()
  h.press('view:List')
  assert.equal(h.selected(),'List')
  h.press('view:Kanban')
  assert.equal(h.selected(),'Kanban')
})

test('without opt-in, the host owns its entire location',async t=>{
  const h=await setup(t,'/build?view=build-order',{off:true})
  assert.equal(h.selected(),'Timeline')
  h.press('view:Gantt')
  assert.deepEqual(h.entries,[{state:null,url:'/build?view=build-order'}])
})

test('each selection remembers its own scroll in memory, including visits to the same tab',async t=>{
  const h=await setup(t,'/build?view=list')
  const viewport=()=>h.root.querySelector('.bd-vp')!
  viewport().scrollTop=120
  h.press('view:Kanban')
  viewport().scrollTop=15
  h.press('view:List')
  viewport().scrollTop=310
  h.back()
  assert.equal(viewport().scrollTop,15)
  h.back()
  assert.equal(viewport().scrollTop,120)
  h.forward()
  h.forward()
  assert.equal(viewport().scrollTop,310)
  h.back()
  h.press('view:Timeline')
  assert.notEqual(viewport().scrollTop,310)
  for(const entry of h.entries) {
    assert.deepEqual(Object.keys(entry.state as object).sort(),['aiurBuild','cursor'])
  }
})

function remount(t:TestContext,h:Awaited<ReturnType<typeof setup>>,reload=true) {
  h.mounted.dispose()
  if(reload) {
    const nav={type:'reload',name:h.browser.location.href}
    Object.assign(h.browser,{document:{},performance:{getEntriesByType:()=>[nav]}})
  }
  const mounted=mountBuild(h.root as unknown as HTMLElement,h.host)
  if(mounted==='invalidRoute') assert.fail('Unexpected mount failure')
  t.after(mounted.dispose)
  return mounted
}

test('reload in the middle of the stack accepts public tabs in either direction and forgets local scroll',async t=>{
  const h=await setup(t,'/build?view=list&list=lanes',{tickets:true})
  h.root.querySelector('.bd-vp')!.scrollTop=123
  h.press('view:Gantt')
  h.press('span:7')
  h.press('view:Kanban')
  h.back()
  remount(t,h)
  assert.equal(h.selected(),'Gantt')
  h.back()
  assert.equal(h.selected(),'List')
  assert.equal(h.button('list:lanes').attrs.get('aria-pressed'),'true')
  assert.equal(h.root.querySelector('.bd-vp')!.scrollTop,0)
  h.forward()
  assert.equal(h.here(),'/build?view=gantt&span=7')
  assert.equal(h.button('span:7').attrs.get('aria-pressed'),'true')
  h.forward()
  assert.equal(h.selected(),'Kanban')
  h.back()
  h.press('view:Timeline')
  assert.equal(h.entries.length,3)
  assert.equal(h.here(),'/build')
  assert.equal(h.writes(),0)
})

test('a reloaded link must still be authorized to open its previous tab',async t=>{
  const h=await setup(t,'/build?view=build-order')
  h.press('view:List')
  remount(t,h)
  h.revoke()
  h.back()
  assert.equal(h.selected(),undefined)
  assert.equal(h.opened(),1)
})

test('Back on reload rejects a private target and respects the new host’s available views',async t=>{
  const h=await setup(t,'/build?view=build-order',{tickets:true})
  h.press('view:Kanban')
  remount(t,h)
  h.entries[0].url='/build?view=build-order&ticket=private'
  h.back()
  assert.equal(h.selected(),'Kanban')
  h.forward()
  h.entries[0].url='/build?view=build-order'
  delete h.host.views!['Build order']
  h.back()
  assert.equal(h.selected(),'Timeline')
  assert.equal(h.opened(),1)
  assert.equal(h.writes(),0)
})

test('a second mount on the reloaded document belongs to a new host',async t=>{
  const h=await setup(t,'/build?view=list')
  h.press('view:Kanban')
  remount(t,h).dispose()
  remount(t,h,false)
  h.back()
  assert.equal(h.selected(),'Kanban')
})

test('private or malformed locations and unrelated state cannot continue a navigation chain',async t=>{
  const h=await setup(t,'/build?view=list')
  h.press('view:Kanban')
  const [previous,current]=h.entries
  const state=current.state as {aiurBuild:string,cursor:number}
  for(const [suffix,entry] of [
    ['&ticket=private',state],['#chat',state],['&view=kanban',state],
    ['',{...state,cursor:-1}],['',{...state,cursor:1.5}],['',{...state,cursor:'1'}],
    ['',{...state,viewer:'private'}],['',{...state,aiurBuild:'other'}],
  ] as const) {
    previous.state={aiurBuild:entry.aiurBuild,cursor:0}
    current.url='/build?view=kanban'+suffix
    current.state=entry
    const next=remount(t,h)
    assert.equal(h.here(),'/build?view=kanban')
    h.back()
    assert.equal(h.selected(),'Kanban')
    next.dispose()
    h.forward()
  }
})

test('only a matching mount receives browser navigation',async t=>{
  const h=await setup(t,'/build?view=list')
  h.press('view:Kanban')
  h.entries[0].state={aiurBuild:'other',cursor:0}
  h.back()
  assert.equal(h.selected(),'Kanban')
  h.abort()
})

test('unsupported paths stay with the host',async t=>{
  const next=await setup(t,'/other?view=build-order')
  assert.equal(next.opened(),0)
  next.press('view:Gantt')
  assert.deepEqual(next.entries,[{state:null,url:'/other?view=build-order'}])
})

test('delayed or malformed contributions cannot write private values or update history after grant loss',async t=>{
  const h=await setup(t,'/build')
  let save: ((value:{list:string})=>void)|undefined
  h.host.views!.List=view=>{
    save=view.presentation!.save
    save({list:'sensitive name&project=other'})
  }
  h.press('view:List')
  assert.equal(h.here(),'/build?view=list')
  assert(save)
  h.revoke()
  save({list:'features'})
  assert.equal(h.here(),'/build?view=list')
  assert.equal(h.selected(),undefined)
})

test('a default Kanban host can still share and reopen Timeline explicitly',async t=>{
  const h=await setup(t,'/build?view=graph&span=07',{initial:'Kanban'})
  assert.equal(h.selected(),'Timeline')
  assert.equal(h.here(),'/build?view=graph&span=7')
  h.press('view:List')
  h.back()
  assert.equal(h.selected(),'Timeline')
  assert.equal(h.button('span:7').attrs.get('aria-pressed'),'true')
})

test('the DAG opens first where a host supplies it, and every older link and host choice keeps its view',async t=>{
  const first=await setup(t,'/build',{dag:true})
  assert.equal(first.selected(),'DAG')
  assert.equal(first.here(),'/build?view=dag')
  assert.equal(first.drawn(),1)
  first.press('view:Timeline')
  assert.equal(first.here(),'/build?view=graph')
  first.back()
  assert.equal(first.selected(),'DAG')
  for(const [url,label] of [['/build?view=graph&span=7','Timeline'],['/build?view=build-order','Stack'],['/build?view=list','List']]) {
    const h=await setup(t,url,{dag:true})
    assert.equal(h.selected(),label)
    assert.equal(h.here(),url)
    assert.equal(h.drawn(),0)
  }
  const chosen=await setup(t,'/build',{dag:true,initial:'Kanban'})
  assert.equal(chosen.selected(),'Kanban')
  // A shared DAG link still works on a host without it. The tab stays visible but cannot be chosen.
  const without=await setup(t,'/build?view=dag')
  assert.equal(without.selected(),'Timeline')
  assert.equal(without.tab('DAG').disabled,true)
})

test('an older short Timeline link keeps its view and settings where the DAG is now the default',async t=>{
  for(const [query,saved] of [['span=7&trees=1&live=min','trees=1&live=min&span=7'],['span=07','span=7'],['trees=1','trees=1'],['live=min','live=min']]) {
    // The page that wrote the link opened on Timeline.
    const writer=await setup(t,'/build?'+query,{tickets:true})
    assert.equal(writer.here(),'/build?'+saved)
    const h=await setup(t,writer.here(),{dag:true,tickets:true})
    assert.equal(h.selected(),'Timeline')
    assert.equal(h.here(),'/build?view=graph&'+saved)
    assert.equal(h.drawn(),0)
    // The new address opens the same view again, and Back returns to it from the DAG.
    const again=await setup(t,h.here(),{dag:true,tickets:true})
    assert.equal(again.selected(),'Timeline')
    assert.equal(again.here(),h.here())
    h.press('view:DAG')
    assert.equal(h.here(),'/build?view=dag')
    h.back()
    assert.equal(h.selected(),'Timeline')
    assert.equal(h.here(),'/build?view=graph&'+saved)
    assert.equal(h.button('trace').attrs.get('aria-pressed'),String(saved.includes('trees')))
    assert.equal(h.button('minimize').attrs.get('aria-expanded'),String(!saved.includes('live')))
    h.forward()
    assert.equal(h.selected(),'DAG')
    assert.equal(h.entries.length,2)
  }
  // Nothing here names Timeline: a default, an unsupported or malformed value, or a view that is not known.
  for(const query of ['','?span=1','?span=999','?span=-7','?span=7&span=x','?trees=true','?live=MIN','?list=lanes','?ticket=42','?view=dag&span=7','?view=unknown&span=7','?view=&span=7']) {
    const h=await setup(t,'/build'+query,{dag:true})
    assert.equal(h.selected(),'DAG',query)
    assert.equal(h.here(),'/build?view=dag')
  }
  const list=await setup(t,'/build?view=list&span=7',{dag:true})
  assert.equal(list.selected(),'List')
  // The host decides its default and the views it offers.
  const chosen=await setup(t,'/build?span=7',{dag:true,initial:'Kanban'})
  assert.equal(chosen.selected(),'Kanban')
  const only=await setup(t,'/build?span=7',{dag:'only'})
  assert.equal(only.selected(),'DAG')
})

async function trip(t:TestContext) {
  // The reading must not expire while the test runs.
  t.mock.method(performance,'now',()=>1_000)
  const h=await setup(t,'/build',{initial:'Kanban'}), {read}=h.host, open:string[]=[]
  Object.defineProperty(globalThis,'window',{configurable:true,value:Object.assign(new EventTarget(),{setTimeout:()=>0})})
  const tickets=()=>open.join()
  h.host.ticket=({key,signal})=>{ open.push(key.ticket); signal.addEventListener('abort',()=>open.pop(),{once:true}) }
  let pick=()=>{}
  h.host.panels={workers:view=>{
    const row=Object.values(view.board.sections).flat().find(row=>row.id==='5')!
    pick=()=>view.open('5',row.identity.generation,view.root)
  }}
  h.press('view:List')
  const retain=()=>{ h.host.retain=stamp=>({stamp,untilMs:h.host.now()+9}) }
  retain()
  h.mounted.refresh()
  pick()
  return {...h,tickets,retain,offline(){h.host.read=()=>null;h.mounted.refresh()},
    online(){h.host.read=read;return h.mounted.refresh()}}
}
const kanban='/build?view=kanban', list='/build?view=list'

for(const [kind,lose] of [
  ['with a snapshot',h=>h.offline()],
  ['after the snapshot was denied',h=>{ h.offline(); h.host.retain=()=>null; h.mounted.refresh() }],
  ['without a decision',h=>{ h.host.retain=undefined; h.offline() }],
] as [string,(h:Awaited<ReturnType<typeof trip>>)=>void][]) test('Back and Forward while offline decide what the next reading shows, '+kind,async t=>{
  for(const [steps,selected,here] of [[['back'],'Kanban',kanban],[['back','forward'],'List',list]] as const) {
    const h=await trip(t), at=kind+' · '+steps
    assert.equal(h.tickets(),'5',at)
    lose(h)
    for(const step of steps)h[step]()
    assert.equal(h.tickets(),'',at)
    assert(h.online(),at)
    assert.deepEqual([h.selected(),h.here(),h.tickets(),h.entries.length],[selected,here,'',2],at)
    // The chain still works in both directions.
    h.back()
    h.forward()
    assert.deepEqual([h.selected(),h.here(),h.entries.length],['List',list,2],at)
    h.back()
    h.press('view:Gantt')
    assert.deepEqual(h.entries.map(item=>item.url),[kanban,'/build?view=gantt'],at)
  }
})

test('without Back the next reading restores the same view and ticket',async t=>{
  const h=await trip(t)
  h.offline()
  assert(h.online())
  assert.deepEqual([h.selected(),h.here(),h.tickets(),h.entries.length],['List',list,'5',2])
})

test('a connection that ends anywhere during Back keeps the page that Back asked for',async t=>{
  // Fail each access check in turn, until one Back needs fewer checks.
  for(let nth=1,failed=true;failed;nth++) {
    const h=await trip(t), {current}=h.host
    let left=nth
    h.host.current=()=>--left ? current() : null
    h.back()
    failed=left<=0
    h.host.current=current
    h.mounted.refresh()
    assert.deepEqual([h.selected(),h.here(),h.tickets(),h.entries.map(item=>item.url)],['Kanban',kanban,'',[kanban,list]],'check '+nth)
    if(!failed)assert(nth>10,'Back checks access often')
  }
})

test('Back in a page of another project changes nothing here',async t=>{
  const h=await trip(t)
  h.offline()
  const other=buildLinks(h.browser), life=new AbortController(), opened:string[]=[]
  h.browser.history.replaceState({aiurBuild:'1-2-3-4',cursor:0},'',list)
  other({path:'/build',initial:'Kanban',signal:life.signal,open:view=>opened.push(view)})
  h.back()
  assert.deepEqual(opened,[])
  h.online()
  assert.deepEqual([h.selected(),h.here()],['Kanban',kanban])
})

test('after Back offline the focus lands on the tab that is selected, and a focus outside Build stays',async t=>{
  for(const [steps,where,name] of [[['back'],'tab','view:Kanban'],[['back','forward'],'tab','view:List'],
    [['back'],'card','view:Kanban'],[['back'],'outside',undefined]] as const) for(const seen of ['before','during Back']) {
    const h=await trip(t), at=steps+' · '+where+' · '+seen
    h.host.reconnect=async()=>{}
    h.mounted.refresh()
    const old=where==='card' ? h.root.all().find(item=>item.dataset.focus?.startsWith('['))! : h.button('view:List')
    assert(old,at)
    old.focus()
    const outside=document.createElement('input')
    const move=()=>{
      const control=h.button('reconnect') as {focus():void}|undefined
      // The browser moves a removed focus to the button by itself.
      if(where==='outside')outside.focus()
      else control?.focus()
    }
    if(seen==='before')h.offline()
    else h.host.read=()=>null
    if(seen==='before')move()
    for(const step of steps)h[step]()
    move()
    assert(h.online(),at)
    const focus=document.activeElement as HTMLElement
    if(where==='outside')assert.equal(focus,outside,at)
    else assert.equal(focus.dataset.focus,name,at)
    if(where!=='outside')assert.equal(h.selected(),name!.slice(5),at)
  }
})
