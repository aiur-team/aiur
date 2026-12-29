import { buildGantt } from '../../src/build-gantt.ts'
import { buildOrder,type BuildOrderRead } from '../../src/build-order.ts'
import { buildList } from '../../src/build-list.ts'
import { buildTimeline } from '../../src/build-timeline.ts'
import { mountBuild, type BuildHost, type BuildStamp } from '../../src/build.ts'
import { buildRevision } from '../../src/build-revision.ts'
import { mountActivityViews, type ActivityInput } from '../../../build-activity-board/src/views.ts'
import { ticketPanel } from '../../src/build-ticket.ts'
import type { Snapshot } from '../../../ticket-details/src/controller.ts'
type Answer = NonNullable<ReturnType<BuildHost['read']>>
type Runs = NonNullable<Parameters<typeof buildList>[0]>
type Views = boolean | 'filters' | 'layers' | 'only-kanban' | 'only-list' | 'only-graph' | 'no-runs' | 'dense' | 'all' | 'only-order' | 'only-gantt' | 'deferred' | 'fail' | 'complete' | 'timing' | 'estimates'
type Frame = { plan:BuildOrderRead,assigned:NonNullable<ReturnType<Runs['pin']>>,evidence:NonNullable<ReturnType<Runs['read']>>,activity:ActivityInput, binding:BuildHost['binding'],stamp:BuildStamp,answers:Answer[],details:Snapshot[],now:number }
const data:Frame[] = []
// The owners resolve these. The dashboard computes none of them.
const planned:Record<string,Pick<NonNullable<ReturnType<NonNullable<BuildHost['times']>>>,'complexity'|'points'|'estimateMs'|'overridden'>> = {
  1:{complexity:1,points:2.5}, 2:{complexity:5,points:8,estimateMs:10_800_000},
  3:{complexity:3,points:0,estimateMs:5_400_000,overridden:true}, 5:{complexity:4,points:3}, 6:{complexity:2,points:1}, 7:{points:5},
}
function attach(root: HTMLElement, theme: 'dark'|'light', extra:Views = false) {
  let frame=structuredClone(data[extra==='filters'?4:extra==='dense'?2:extra==='complete'?3:0]), grant:BuildStamp|null = {...frame.stamp}
  let queued:PromiseWithResolvers<void>|undefined
  let subscribed=0, stopped=0, count=0, aborted=0, nextKey='', changes=0, gone=0
  let imports=Promise.withResolvers<void>()
  let timing='valid'
  let loads=0,orderReads=0,samples=0
  const now=()=>frame.now
  const life=new AbortController()
  const ticket=ticketPanel({
    async read(key,signal) {
      count++
      signal.addEventListener('abort',()=>aborted++,{once:true})
      const answer=frame.details.find(item=>item.key.ticket===key.ticket)
      if (!answer) return {status:'missing'}
      await queued?.promise
      return answer
    },
    async earlier(){return {status:'unavailable'}},
    subscribe(key) {
      nextKey=key.ticket
      subscribed++
      return ()=>{stopped++}
    },
  }, now)
  const host:BuildHost={
    path:location.pathname==='/'?'/':'/build',theme,now,ticket,
    binding:frame.binding,
    signal:life.signal,
    current:()=>grant,
    read(filter) {
      return frame.answers.find(({result})=>result.kind==='ready' &&
        Object.keys(result.state.scope).length===Object.keys(filter).length &&
        Object.entries(filter).every(([k,v])=>result.state.scope[k as keyof typeof filter]===v))??null
    },
  }
  if(typeof extra==='string') {
    const runs:Runs|undefined=extra==='no-runs'?undefined:extra==='filters'?{
      pin(identity){
        if(identity.id==='5') return frame.assigned
        if(!['1','7'].includes(identity.id)) return null
        return {...frame.assigned,ticket:identity.id,generation:identity.generation,attempt:'test-'+identity.id}
      },
      read(key){
        samples++
        const proof=frame.evidence
        if(frame.stamp.generation!==1) return proof
        if(key.ticket==='5') return {...proof,model:'Aurora'}
        const running=key.ticket==='7'
        return {...proof,key:{...key},model:running?'Sol':'Aurora',
          source:{...proof.source,phase:running?'running':'waiting'}}
      },
    }:{
      pin:identity=>identity.id===frame.assigned.ticket?frame.assigned:null,
      read:()=>frame.evidence,
    }
    host.runs=runs
    const order=buildOrder({
      read(){orderReads++;return frame.plan},
      runs,
      async load(){
        loads++
        if(extra==='fail')throw Error('missing renderer')
        if(extra==='deferred')await imports.promise
        return import('../../../group-build-order/renderer/review.ts')
      },
    })
    const times:BuildHost['times']=extra==='timing'||extra==='estimates'?key=>{
      const {result}=frame.answers[0]
      if(result.kind!=='ready') return null
      const end=result.sections.hist.find(t=>t.id===key.id)?.end
      const stamp=timing==='other'?{...frame.stamp,executor:'other'}:frame.stamp
      const ticket=timing==='wrong'?'another':key.id
      const generation=timing==='old'?'retired':key.generation
      const expiresAtMs=stamp.expiresAtMs-(timing==='short'?1:0)
      return {stamp,ticket,generation,expiresAtMs,
        ...(extra==='estimates'?timing==='long'?{complexity:5,...(key.id==='4'?{points:13,estimateMs:44_100_000}:{points:125.25,estimateMs:443_700_000})}:planned[key.id]:{}),
        ...(end===undefined?extra==='estimates'&&timing!=='invalid'?{}:{estimateMs:timing==='invalid'?-1:10_800_000}:
          {closedAtMs:end-(timing==='invalid'?1:0),startedAtMs:end-1_800_000})}
    }:undefined
    const gantt=buildGantt({runs,times})
    if(extra==='estimates')host.times=times
    if(extra==='only-kanban')host.view='Kanban'
    else if(extra==='only-list') {
      host.view='List'
      host.views={ List:buildList(runs) }
    }else if(extra==='only-graph')host.views={ Timeline:buildTimeline(runs) }
    else if(extra==='only-order') {
      host.view='Build order'
      host.views={'Build order':order}
    }else if(extra==='only-gantt') {
      host.view='Gantt'
      host.views={Gantt:gantt}
    }else {
      host.view='Kanban'
      host.views={ List:buildList(runs),Timeline:buildTimeline(runs),Gantt:gantt,'Build order':order }
    }
  } else if(extra) {
    host.views={ List({root,board,signal,open}){
      changes++
      signal.addEventListener('abort',()=>gone++)
      const view=mountActivityViews(root,{ ...frame.activity, state:{...board.state,view:'list'},
        onOpen(identity,_type,origin){open(identity.id,identity.generation,origin)} })
      if(view==='invalid_snapshot')throw Error('bad activity input')
      signal.addEventListener('abort',()=>view.dispose(),{once:true})
    }}
  }
  const mounted=mountBuild(root,host)
  if(mounted==='invalidRoute')throw Error('invalidRoute')
  return {
    status:()=>({loads,orderReads,samples,count,nextKey,subscribed,stopped,aborted,changes,gone}),
    dispose:mounted.dispose, refresh:mounted.refresh,
    revision(mode:'behind'|'diverged'|'unknown'|'other') {
      const {stamp}=frame
      const target={host:'private-host',project:stamp.project,instance:'sample',generation:'run-1'}
      const value={
        target:mode==='other'?{...target,project:'other'}:target,
        revision:'a'.repeat(40),ageMs:90_000,branch:'main',tip:mode==='unknown'?null:'b'.repeat(40),
        status:mode==='other'?'behind' as const:mode,
        ahead:mode==='unknown'?null:mode==='diverged'?2:0,behind:mode==='unknown'?null:18,
      }
      host.panels={revision:buildRevision(target,{stamp,expiresAtMs:stamp.expiresAtMs,value})}
      return mounted.refresh()
    },
    panels(mode:'fail'|'stop'|'clock'|'change') {
      const calls:string[]=[]
      host.panels={
        usage(){
          calls.push('usage')
          if (mode==='fail') throw Error('No reading')
          if (mode==='stop') life.abort()
          if (mode==='clock') host.now=()=>{life.abort();return frame.now}
          if (mode==='change') grant=null
        },
        workers(){calls.push('workers')},
        status(){calls.push('status')},
      }
      return {ready:mounted.refresh(),calls}
    },
    readOnly(){delete host.ticket;return mounted.refresh()},
    revokeOnClose() {
      host.ticket=({signal})=>{
        count++
        signal.addEventListener('abort',()=>life.abort(),{once:true})
      }
    },
    delayOrder(){imports=Promise.withResolvers<void>()},
    allow(){imports.resolve()},
    timing(key:string){timing=key;return mounted.refresh()},
    corruptPlan(key:string) {
      frame=structuredClone(data[0])
      const plan=frame.plan
      if(key==='revision')plan.order={...plan.order,revision:'foreign'}
      if(key==='authority')plan.stamp={...plan.stamp,activityRevision:'old'}
      if(key==='executor')plan.stamp={...plan.stamp,executor:'other'}
      if(key==='generation')plan.bindings={...plan}.bindings.map(b=>({...b,generation:'old'}))
      if(key==='duplicate')plan.bindings=[...plan.bindings,plan.bindings[0]]
      if(key==='invisible')plan.order={...plan.order,tickets:[...plan.order.tickets,
        {id:'private-fake',title:'must stay unknown',url:'https://example.invalid',external:true}]}
      return mounted.refresh()
    },
    update(n=1) {frame=structuredClone(data[n]);grant={...frame.stamp};return mounted.refresh()},
    delay(){queued=Promise.withResolvers<void>()},
    release(){ queued?.resolve();queued=undefined },
    revoke(){life.abort()},
    lose(){grant=null},
    mutate(key:keyof BuildStamp, value:unknown) {
      grant={...frame.stamp,[key]:value}
      return mounted.refresh()
    },
    alter(name:string) {
      frame=structuredClone(data[name==='incomplete-roster'?4:0])
      const proof=frame.evidence
      if(name==='untimed')delete proof.startedAtMs
      if(name==='wrong-repo')proof.stamp={...proof.stamp,repository:'foreign'}
      if(name==='wrong-executor')proof.stamp={...proof.stamp,executor:'other'}
      if(name==='incomplete-roster'||name==='wrong-attempt')proof.key.attempt='other'
      if(name==='wrong-generation')proof.key.generation='other'
      if(name==='wrong-ticket')proof.key.ticket='999'
      if(name==='wrong-grant')proof.stamp={...proof.stamp,grant:'different'}
      if(name==='wrong-epoch')proof.stamp={...proof.stamp,epoch:'retired'}
      if(name==='wrong-position')proof.source.position++
      if(name==='short')proof.expiresAtMs--
      if(name==='partial')proof.source.coverage='partial'
      if(name==='stale')proof.source.freshness='stale'
      if(name==='future')proof.source.progress!.observedMs=frame.now+100
      if(name==='negative')proof.source.progress!.percent=-1
      if(name==='too-high')proof.source.progress!.percent=101
      if(name==='zero')proof.source.progress!.percent=0
      if(name==='missing')proof.source.progress=null
      if(name==='old')proof.source.progress!.freshness='stale'
      if(name==='finished')proof.source.exit=0
      return mounted.refresh()
    },
    wrongDetails() {
      for (const d of frame.details) d.key.repository='other/repository'
    },
    generationChange(){
      frame=structuredClone(data[1]);grant={...frame.stamp}
      for(const reading of frame.answers)if(reading.result.kind==='ready'){
        const {sections}=reading.result
        for (const row of Object.values(sections).flat())if(row.id==='2')row.identity.generation='new'
      }
      return mounted.refresh()
    },
    forged(){
      const result=frame.answers[0].result
      if(result.kind==='ready')result.sections.plan[0].identity.grant='foreign'
      return mounted.refresh()
    },
    missing(){frame.answers=[];return mounted.refresh()},
    expire(){frame.now=frame.stamp.expiresAtMs},
    evil() {
      const {result}=frame.answers[0]
      if(result.kind==='ready')result.sections.plan[0].title='<img src=x onerror=alert(1)>'
      mounted.refresh()
    },
  }
}
Object.assign(window,{start:(items:Frame[],theme:'light'|'dark',extra:Views=false)=>{
  data.push(...items)
  const root=document.querySelector<HTMLElement>('#host')!
  const view=attach(root,theme,extra)
  Object.assign(window,{view,second:()=>Object.assign(window,{other:attach(document.querySelector<HTMLElement>('#other')!,theme)})})
}})
