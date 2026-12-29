// One entirely local sample. Every renderer below comes from the installed packages.
import { mountBuild, type BuildHost, type BuildStamp } from '../../src/build.ts'
import { buildLinks } from '../../src/build-links.ts'
import { buildPause } from '../../src/build-pause.ts'
import { buildList } from '../../src/build-list.ts'
import { buildTimeline } from '../../src/build-timeline.ts'
import { buildGantt } from '../../src/build-gantt.ts'
import { buildOrder, type BuildOrderRead } from '../../src/build-order.ts'
import { buildUsage, type UsageSample } from '../../src/build-usage.ts'
import { buildFleet, type FleetSample } from '../../src/build-fleet.ts'
import { operatorExecutor } from './operator-executor.ts'
import { operatorTicket, type TicketInput } from './operator-ticket.ts'

type Runs = NonNullable<BuildHost['runs']>
type Frame = TicketInput & {
  stamp: BuildStamp
  answers: NonNullable<ReturnType<BuildHost['read']>>[]
  evidence: NonNullable<ReturnType<Runs['read']>>
  fleet: FleetSample
  usage: UsageSample
  plan: BuildOrderRead
}

// Only the demo host simulates a Runtime. The installed switch never controls a real project here.
function localPause(current: () => BuildStamp) {
  const target = { host:'demo', project:current().project, instance:'studio', grantRevision:'local' }
  let paused = false, generation = 1
  const receipts = new Map<string, { key:string, generation:string, paused:boolean }>()
  return buildPause({
    target,
    read:() => ({ ...target, stamp:current(), paused, generation:String(generation), pause:true, resume:true }),
    async change(request, signal) {
      if (signal.aborted || request.project !== target.project) return 'denied'
      const prior = receipts.get(request.key)
      if (prior) return prior
      if (request.expectedGeneration !== String(generation)) return 'stale'
      paused = request.action === 'pause'
      const reply = { key:request.key, generation:String(++generation), paused }
      receipts.set(request.key,reply)
      return reply
    },
  })
}

function operator(root: HTMLElement, frames: Frame[]) {
  const life = new AbortController()
  const { signal } = life
  let frame = frames[0]
  const runs: Runs = {
    pin(identity) {
      const { assigned, binding } = frame
      return !signal.aborted && identity.id===assigned.ticket && identity.generation===assigned.generation &&
        identity.repository===binding.repository && identity.grant===binding.grant ? assigned : null
    },
    read: () => signal.aborted ? null : frame.evidence,
  }
  const panels = buildFleet(() => frame.fleet, runs)
  const ticket = operatorTicket(() => frame,signal)
  const executor = operatorExecutor(() => frame,signal,() => { if (build!=='invalidRoute') build.refresh() })
  const build = mountBuild(root,{
    path:'/build', binding:frame.binding, signal, ticket, runs, executor,
    newStarts:localPause(()=>frame.stamp),
    history:buildLinks(window),
    theme:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark',
    now:() => frame.now,
    current:() => signal.aborted ? null : frame.stamp,
    read(filter) {
      return frame.answers.find(({ result })=> {
        if(result.kind!=='ready') return false
        const scope=result.state.scope
        return Object.keys(filter).length===Object.keys(scope).length &&
          Object.entries(filter).every(([k,v])=>scope[k as keyof typeof scope]===v)
      }) ?? null
    },
    panels:{ ...panels, usage:buildUsage(() => frame.usage) },
    view:'Kanban',
    views:{ List:buildList(runs), Timeline:buildTimeline(runs), Gantt:buildGantt({runs}),
      'Build order':buildOrder({read:()=>frame.plan,runs}) },
  })
  if (build==='invalidRoute') throw Error('Build unavailable')

  const controls=document.querySelector<HTMLElement>('#demo')!
  const advance=document.querySelector<HTMLButtonElement>('#advance')!
  const menu=document.querySelector<HTMLDetailsElement>('#options')!
  const stop=document.querySelector<HTMLButtonElement>('#stop')!
  root.querySelector('.aiur-shell__topbar')!.append(controls)
  controls.hidden=false
  function close() {
    if (signal.aborted) return
    life.abort()
    frames.length=0
    const end=document.querySelector<HTMLElement>('#ended')!
    end.hidden=false
    end.focus()
  }
  advance.addEventListener('click',()=>{
    if (signal.aborted || advance.disabled) return
    frame=frames[1]
    ticket.update()
    if (!build.refresh()) return close()
    menu.open=false
    advance.disabled=true
    advance.textContent='Updated'
    menu.querySelector('summary')!.focus()
  }, {signal})
  stop.addEventListener('click',close,{signal})
  document.addEventListener('pointerdown',event=>{
    if (menu.open && !menu.contains(event.target as Node)) menu.open=false
  },{signal})
  menu.addEventListener('keydown',event=>{
    if (event.key==='Escape') {
      menu.open=false
      menu.querySelector('summary')!.focus()
    }
  },{signal})
  window.addEventListener('pagehide',close,{signal})
}

const data=document.querySelector('#frames')!
const frames=JSON.parse(data.textContent!)
data.remove()
operator(document.querySelector('#host')!,frames)
