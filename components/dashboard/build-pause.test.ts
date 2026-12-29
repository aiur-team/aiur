import assert from 'node:assert/strict'
import test, {type TestContext} from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { projectAction, type ProjectRegistry } from '../project-runtime/src/context.ts'
import { bindAttempt, type Launch, type LaunchPorts } from '../project-runtime/src/launch.ts'
import type { GenerationState, GenerationStore } from '../project-runtime/src/generation.ts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { snapshot } from './examples/build/owner.mts'
import { runtimePause } from './examples/build/pause-owner.mts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'
import { buildPause, type PauseClient, type PauseRequest } from './src/build-pause.ts'

function runtime(stamp: BuildStamp, current: () => BuildStamp | null) {
  const target = {host:'local',project:stamp.project,instance:'X',grantRevision:'runtime-1'}
  const row: GenerationState = { ...target,generation:'g3',paused:false,applied:'r1',pending:'r2',receipts:new Map() }
  const other = {...row,instance:'Y',receipts:new Map()}
  const rows = [row,other]
  const access = {actor:stamp.actor,revision:target.grantRevision,instance:'X',control:true,read:true,
    lost:false,inside:()=>{},next:()=>{},now:stamp.expiresAtMs-1}
  let generation = 3
  const released:string[] = []
  const registry:ProjectRegistry = (host,action) => host==='local' && access.read && (action==='inspect' || access.control)
    ? {grantRevision:access.revision,projects:[stamp.project],entries:rows,bound:access.instance} : undefined
  const store:GenerationStore = {
    transact(host,decide){
      assert.equal(host,target.host)
      access.inside()
      const result=decide({
        actor:access.actor, registry, read:s=>rows.find(item=>item.instance===s.instance),
        validate:()=>assert.fail('No reload'),
        nextGeneration(){access.next();return 'g'+(++generation)},
        releaseUnused(old){released.push(old.instance+old.generation)},
      })
      if(access.lost)throw Error('Lost after commit')
      return result
    },
  }
  const owner={target,registry,store,now:()=>access.now,current,
    inspect:()=>rows.find(item=>item.instance===access.instance)}
  return {owner,client:runtimePause(owner),row,other,access,released}
}

async function display(t:TestContext,bind:(client:PauseClient)=>PauseClient|null=client=>client,early?:()=>void) {
  const root=simulatedDOM(t)
  const frame=await snapshot({planningInput,projectPlanning})
  let grant:BuildStamp|null=frame.stamp
  const service=runtime(frame.stamp,()=>grant)
  const client=bind(service.client)
  const life=new AbortController()
  // Registered before Build, so it runs before Build can dispose.
  if(early)life.signal.addEventListener('abort',early,{once:true})
  const host:BuildHost={
    path:'/build',binding:frame.binding,signal:life.signal,now:()=>frame.now,current:()=>grant,read:()=>frame.answers[0],
    newStarts:client?buildPause(client):undefined,
  }
  const mounted=mountBuild(root as unknown as HTMLElement,host)
  if(mounted==='invalidRoute')assert.fail('Invalid mount')
  t.after(mounted.dispose)
  const find=(name:string)=>root.all().find(item=>item.className.split(' ').includes(name))
  const button=()=>find('ax-pause')!
  const label=()=>find('ax-start-action')?.textContent
  const notice=()=>find('ax-paused')?.textContent
  const click=()=>button().dispatchEvent(new Event('click'))
  return {...service,button,label,notice,click,host,mounted,lose(){grant=null},revoke(){life.abort()}}
}

test('only a selected writable instance can pause, and an uncertain retry keeps the original key',async t=>{
  const attempts:PauseRequest[]=[]
  const blocked=Promise.withResolvers<void>()
  const h=await display(t,client=>({...client, async change(input,signal){
    attempts.push(input)
    await blocked.promise
    return client.change!(input,signal)
  }}))
  assert.equal(h.label(),'Pause new starts')
  assert.equal(h.button().attrs.get('aria-checked'),'false')
  assert.notEqual(h.owner.target.instance,h.host.binding.instance)
  h.access.lost=true
  h.click()
  assert.equal(h.button().disabled,true)
  assert.match(h.notice()!,/Pausing/)
  assert(h.mounted.refresh())
  h.click()
  assert.equal(attempts.length,1)
  blocked.resolve()
  await setImmediate()
  assert(h.row.paused)
  assert.equal(h.other.paused,false)
  assert.match(h.notice()!,/unconfirmed/)
  assert.equal(h.label(),'Retry pause')
  h.access.lost=false
  h.click()
  await setImmediate()
  assert.deepEqual(attempts[0],attempts[1])
  assert.deepEqual(h.released,['Xg3'])
  assert.equal(h.label(),'Resume new starts')
  assert.equal(h.notice(),'New starts paused')
  h.click()
  await setImmediate()
  assert.equal(h.row.paused,false)
  assert.notEqual(attempts[1].key,attempts[2].key)
  assert.deepEqual(h.released,['Xg3','Xg4'])
  assert.equal(h.row.pending,'r2')
  assert.equal(h.row.applied,'r1')
})

test('no installed control leaves Settings unchanged',async t=>{
  const h=await display(t,()=>null)
  assert.equal(h.button(),undefined)
  assert.equal(h.notice(),undefined)
})

test('a scoped observation alone grants no write',async t=>{
  const h=await display(t,client=>({...client,change:undefined}))
  assert(h.button().disabled)
  h.click()
  assert(!h.row.paused)
  h.access.read=false
  assert(h.mounted.refresh())
  assert(h.button().disabled)
  assert.match(h.label()!,/unknown/)
})

test('an old control cannot resume after a generation, instance or viewer change',async t=>{
  const h=await display(t)
  h.click()
  await setImmediate()
  const resume=h.button()
  h.row.generation='replacement'
  h.click()
  assert(h.row.paused)
  h.access.instance='Y'
  h.click()
  assert(h.row.paused)
  assert(h.button().disabled)
  h.access.instance='X'
  assert(h.mounted.refresh())
  resume.dispatchEvent(new Event('click'))
  assert(h.row.paused)
  h.lose()
  h.click()
  assert.equal(h.button(),undefined)
  assert.deepEqual(h.released,['Xg3'])
})

test('Runtime fences grants at admission and again after the transaction starts',async t=>{
  const h=await display(t)
  h.access.inside=()=>{h.access.actor='someone else'}
  h.click()
  await setImmediate()
  assert(!h.row.paused)
  h.access.actor='operator'
  h.access.inside=()=>{}
  h.access.next=()=>{h.access.revision='retired'}
  assert(h.mounted.refresh())
  h.click()
  await setImmediate()
  assert(!h.row.paused)
  assert.deepEqual(h.released,[])
  assert.equal(h.row.receipts.size,0)
})

test('a late response cannot restore controls after revocation',async t=>{
  const release=Promise.withResolvers<void>()
  const h=await display(t,client=>({...client,async change(input,signal){
    await release.promise
    return client.change!(input,signal)
  }}))
  h.click()
  h.revoke()
  release.resolve()
  await setImmediate()
  assert(!h.row.paused)
  assert.equal(h.button(),undefined)
  assert.equal(h.notice(),undefined)
})

test('a click reaches Runtime only while its parent session is current',async t=>{
  let sent=0
  const decline=(client:PauseClient):PauseClient=>({...client,async change(){sent++;return 'denied'}})
  const valid=await display(t,decline)
  valid.click()
  await setImmediate()
  assert.equal(sent,1)
  assert(!valid.button().disabled)

  let early=()=>{}
  const ending=await display(t,decline,()=>early())
  early=ending.click
  ending.revoke()
  await setImmediate()
  assert.equal(sent,1)

  // Replace the parent before the click, then in each access read of it.
  for(let nth=0,more=true;more;nth++){
    assert(nth<40,'the reads are bounded')
    const h=await display(t,decline)
    const {current}=h.host
    let reads=0,before:number=sent
    const replace=()=>{before=sent;h.host.signal=new AbortController().signal}
    if(!nth)replace()
    h.host.current=()=>{if(++reads===nth)replace();return current()}
    h.click()
    await setImmediate()
    more=!nth||reads>=nth
    if(!more){h.mounted.dispose();break}
    assert.equal(sent,before,'read '+nth)
    assert.equal(h.button(),undefined,'read '+nth)
  }
})

test('pause during preparation fences only new starts and resume respects ticket holds',async t=>{
  const h=await display(t)
  let holdsClear=true
  const saved=new Map<string,Launch>()
  const starts:string[]=[], returns:string[]=[]
  const report=({attempt,grant}:Launch)=>({attempt,grant,status:'running' as const})
  const ports:LaunchPorts={
    gate(job,decide){
      const row=job.instance==='X'?h.row:h.other
      return decide({...row,allowed:true,holdsClear,claim:null,revision:'tip',snapshot:'plan',
        attempt:'attempt' in job ? job.attempt : undefined,grant:'grant'+job.key,binding:'box'})
    },
    grant:{acquire:job=>'grant'+job.key,release:job=>{returns.push(job.key)}},
    async workspace({attempt,grant,revision}){return {attempt,grant,path:'/checkout/'+grant,head:revision}},
    async isolation({attempt,grant}){return {attempt,grant,binding:'box'}},
    runner:{
      find:intent=>saved.get(intent.key),
      reserve:intent=>({attempt:intent.key}),
      admit(job){saved.set(job.intent.key,job);return true},
      async start(job){starts.push(job.key);return report(job)},
      async lookup(job){return report(job)},
    },
  }
  function start(key:string,row=h.row) {
    const scope=projectAction({...row,action:'inspect'},(host,action)=>{
      const page=h.owner.registry(host,action)
      if(page)return {...page,bound:row.instance}
    },s=>s)
    if (typeof scope==='string') assert.fail(scope)
    return bindAttempt(scope,{key,work:key,intentDigest:'prepare',claim:null},ports)
  }
  const original=await start('running')
  assert.equal(typeof original==='string'?original:original.kind,'running')
  const preparing=start('preparing')
  h.click()
  assert.equal(await preparing,'stale')
  assert.equal(await start('new'),'held')
  assert.deepEqual(await start('running'),original)
  await start('other',h.other)
  holdsClear=false
  h.click()
  await setImmediate()
  assert(!h.row.paused)
  assert.equal(await start('new'),'held')
  assert.deepEqual(returns,['preparing'])
  assert.deepEqual(starts,['running','other'])
})

test('a delayed receipt shows the current state after a later control, never the old result',async t=>{
  const h=await display(t)
  const signal=new AbortController().signal
  const change=h.client.change!
  const request={...h.owner.target,action:'pause' as const,stamp:h.owner.current()!,expectedGeneration:'g3',key:'one'}
  assert.deepEqual(await change(request,signal),{key:'one',generation:'g4',paused:true})
  await change({...request,action:'resume',expectedGeneration:'g4',key:'two'},signal)
  assert.deepEqual(await change(request,signal),{key:'one',generation:'g5',paused:false})
  assert.deepEqual(h.released,['Xg3','Xg4'])
})

test('a changed runtime context, expired Build grant or withdrawn slot cannot authorize a change',async t=>{
  const h=await display(t)
  const stamp=h.owner.current()!
  const input={...h.owner.target,action:'pause' as const,stamp,expectedGeneration:'g3',key:'one'}
  const signal=new AbortController().signal
  for (const change of [{instance:'Y'},{host:'other'},{project:'other'},{grantRevision:'later'}]) {
    assert.equal(await h.client.change!({...input,...change},signal),'denied')
  }
  h.access.now=stamp.expiresAtMs
  assert.equal(await h.client.change!(input,signal),'denied')
  h.access.now--
  delete h.host.newStarts
  h.click()
  assert(!h.row.paused)
  assert.deepEqual(h.released,[])
  assert(h.mounted.refresh())
  assert.equal(h.button(),undefined)
})

test('a mismatched acknowledgement stays uncertain until a matching receipt arrives',async t=>{
  const attempts:PauseRequest[]=[]
  const h=await display(t,client=>({...client,async change(input,signal){
    attempts.push(input)
    const result=await client.change!(input,signal)
    return typeof result!=='string' && attempts.length===1?{...result,key:'other'}:result
  }}))
  h.click()
  await setImmediate()
  assert(h.row.paused)
  assert.equal(h.label(),'Retry pause')
  assert.equal(h.notice(),'Change unconfirmed')
  assert.equal(h.button().attrs.has('aria-checked'),false)
  h.click()
  await setImmediate()
  assert.equal(h.notice(),'New starts paused')
  assert.deepEqual(attempts[1],attempts[0])
  assert.deepEqual(h.released,['Xg3'])
})

test('a pause grant cannot stand in for a separate resume grant',async t=>{
  const h=await display(t)
  const source=h.owner.registry
  h.owner.registry=(host,action)=>action==='resume'?undefined:source(host,action)
  h.click()
  await setImmediate()
  assert(h.row.paused)
  assert(h.button().disabled)
  h.click()
  assert.deepEqual(h.released,['Xg3'])
})

test('loss of the Build grant in a delayed host call prevents the effect',async t=>{
  const release=Promise.withResolvers<void>()
  const h=await display(t,client=>({...client,async change(input,signal){
    await release.promise
    return client.change!(input,signal)
  }}))
  h.click()
  h.lose()
  release.resolve()
  await setImmediate()
  assert(!h.row.paused)
  assert.equal(h.button(),undefined)
  assert.deepEqual(h.released,[])
})
