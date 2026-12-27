import { buildList } from '../../src/build-list.ts'
import { buildTimeline } from '../../src/build-timeline.ts'
import { mountBuild, type BuildHost, type BuildStamp } from '../../src/build.ts'
import { mountActivityViews, type ActivityInput } from '../../../build-activity-board/src/views.ts'
import { ticketPanel } from '../../src/build-ticket.ts'
import type { Snapshot } from '../../../ticket-details/src/controller.ts'
type Answer = NonNullable<ReturnType<BuildHost['read']>>
type Runs = NonNullable<Parameters<typeof buildList>[0]>
type Views = boolean | 'layers' | 'only-list' | 'only-graph' | 'no-runs' | 'dense'
type Frame = { assigned:NonNullable<ReturnType<Runs['pin']>>,evidence:NonNullable<ReturnType<Runs['read']>>,activity:ActivityInput, binding:BuildHost['binding'],stamp:BuildStamp,answers:Answer[],details:Snapshot[],now:number }
const data:Frame[] = []
function attach(root: HTMLElement, theme: 'dark'|'light', extra:Views = false) {
  let frame=structuredClone(data[extra==='dense'?2:0]), grant:BuildStamp|null = {...frame.stamp}
  let queued:PromiseWithResolvers<void>|undefined
  let subscribed=0, stopped=0, count=0, aborted=0, nextKey='', changes=0, gone=0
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
    const runs:Runs|undefined=extra==='no-runs'?undefined:{
      pin:identity=>identity.id===frame.assigned.ticket?frame.assigned:null,
      read:()=>frame.evidence,
    }
    if(extra==='only-list') {
      host.view='List'
      host.views={ List:buildList(runs) }
    }else if(extra==='only-graph')host.views={ Timeline:buildTimeline(runs) }
    else {
      host.view='Kanban'
      host.views={ List:buildList(runs),Timeline:buildTimeline(runs) }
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
    status:()=>({count,nextKey,subscribed,stopped,aborted,changes,gone}),
    dispose:mounted.dispose, refresh:mounted.refresh,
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
    revokeOnClose() {
      host.ticket=({signal})=>{
        count++
        signal.addEventListener('abort',()=>life.abort(),{once:true})
      }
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
      frame=structuredClone(data[0])
      const proof=frame.evidence
      if(name==='untimed')delete proof.startedAtMs
      if(name==='wrong-repo')proof.stamp={...proof.stamp,repository:'foreign'}
      if(name==='wrong-executor')proof.stamp={...proof.stamp,executor:'other'}
      if(name==='wrong-attempt')proof.key.attempt='other'
      if(name==='wrong-generation')proof.key.generation='other'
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
