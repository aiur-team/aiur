// Simulated local transport for one authorized worker. Chat messages never submit a Request.
import { ticketPanel, type TicketSlot } from '../../src/build-ticket.ts'
import { ticketChat, type TicketChatHost } from '../../src/build-ticket-chat.ts'
import { renderRequest, type Preview } from '../../../request/request-widget/card.ts'
import type { Entry, Notice, Snapshot } from '../../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../../ticket-details/src/detail.ts'
import type { DraftKey, SavedDraft, SendReply } from '../../../conversation-widget/src/bind.ts'
import type { BuildHost } from '../../src/build.ts'

type Runs = NonNullable<BuildHost['runs']>
/** @internal One visible ticket sample, bound to the current run. */
export type TicketInput = {
  details: (Snapshot & {description:string})[]
  binding: BuildHost['binding']
  assigned: NonNullable<ReturnType<Runs['pin']>>
  worker: string
  progress: number
  now: number
}

const same = (a:TicketKey, b:TicketKey) => a.project===b.project && a.repository===b.repository &&
  a.generation===b.generation && a.ticket===b.ticket
const identity = ({draftId,version}:DraftKey) => JSON.stringify([draftId,version])
const history = (entries:Entry[]) => ({entries,cursor:null,gap:false})

/** @internal Simulate delivery and decision recording within one browser session. */
export function operatorTicket(frame:()=>TicketInput, signal:AbortSignal) {
  const { assigned:pin, binding, worker }=frame()
  const subject=frame().details.find(d=>d.key.ticket===pin.ticket && d.key.generation===pin.generation)!.key
  const thread=JSON.stringify([subject.repository,pin.ticket,pin.generation,pin.run,pin.attempt])
  const receipts=new Map<string,SendReply>()
  const drafts=new Map<string,SavedDraft>()
  const messages:Entry[]=[]
  const listeners=new Set<(event:Notice)=>void>()
  let command:Preview['command']
  let revision=1
  let pending=0
  const now=()=>frame().now
  function find(key:TicketKey) {
    return signal.aborted ? undefined : frame().details.find(detail=>same(detail.key,key))
  }
  function authorized({key,viewer,attempt,revision:seen}:Pick<TicketSlot,'key'|'viewer'|'attempt'|'revision'>) {
    const {assigned}=frame()
    return !signal.aborted && revision===seen && same(key,subject) && find(key) &&
      attempt===pin.attempt && assigned.run===pin.run && assigned.attempt===pin.attempt &&
      viewer.actor===binding.actor && viewer.account===binding.account && viewer.instance===binding.instance &&
      viewer.grant===binding.grant && viewer.grantRevision===binding.grantRevision
  }
  function notify() {
    // Deliver the saved transcript after the composer reconciles its receipt.
    clearTimeout(pending)
    pending=window.setTimeout(()=>{
      if (signal.aborted) return
      revision++
      for (const listener of listeners) listener({status:'changed',key:subject,revision})
    },0)
  }
  signal.addEventListener('abort',()=>{
    clearTimeout(pending)
    listeners.clear()
    receipts.clear()
    drafts.clear()
    messages.length=0
    command=undefined
  },{once:true})

  const chat:TicketChatHost = {
    drafts,
    thread:target=>authorized(target)?thread:null,
    async send(target,message,request) {
      const {scope,draftId,version}=message
      if (request.aborted || !authorized(target) || scope.thread!==thread || scope.attempt!==pin.attempt ||
        scope.account!==binding.account || scope.project!==binding.project) return {status:'denied'}
      const prior=receipts.get(identity(message))
      if (prior) return prior
      const id='local-'+messages.length
      messages.push({id,attempt:pin.attempt,atMs:now(),text:message.text})
      const reply={status:'accepted' as const,messageId:id,draftId,version}
      receipts.set(identity(message),reply)
      notify()
      return reply
    },
    async lookup(target,key,request) {
      if (request.aborted || !authorized(target) || key.scope.thread!==thread) return {status:'denied'}
      return receipts.get(identity(key)) ?? {status:'uncertain'}
    },
  }

  function request(slot:TicketSlot) {
    const valid=()=>slot.current() && !slot.signal.aborted && authorized(slot)
    if (!valid()) return
    const box=document.createElement('details'), title=document.createElement('summary'), area=document.createElement('div')
    title.textContent=command?'Radar position · '+command.choice:'Choose a radar position'
    box.append(title,area)
    slot.root.append(box)
    const id='radar-placement'
    const mounted=renderRequest(area,id,{
      read:()=>valid()?{
        request_id:id,revision:1,evidenceHash:'layout-v1',question:'Where should the radar sit?',
        responder:{user:'Operator'},blocking:true,requiredEffect:{step:'Layout',reason:'Choose a position'},
        options:['Left','Right'],recommendation:'Left',tradeoff:'Clearer view or shorter reach',
        previews:[{choice:'Left',description:'Leaves the action buttons clear.'},{choice:'Right',description:'Keeps the radar near the controls.'}],
        command,
      }:'forbidden',
      submit(answer) {
        if (!valid()) return 'forbidden'
        if (command || answer.revision!==1 || answer.request_id!==id || !['Left','Right'].includes(answer.choice)) return 'stale'
        command={choice:answer.choice,command_id:'local-choice',responder:'Operator'}
        title.textContent='Radar position · '+command.choice
        return {...answer,...command,receipt:'local-receipt'}
      },
    })
    slot.signal.addEventListener('abort',()=>mounted.dispose(),{once:true})
  }

  function activeDetail(key:TicketKey, base:Snapshot):Snapshot {
    const { progress }=frame(), attempt=pin.attempt
    const field=<T>(value:T)=>({status:'read' as const,key,observedMs:now(),value})
    const entry=(id:string,text:string,offset:number,agent:string|null=attempt)=>({id,text,attempt:agent,atMs:now()-offset})
    const update=progress+'% · Radar layout paused for review'
    return { ...base,revision,history:{
      timeline:history([entry('start',worker+' started',4000,null),entry('update',update,0,null)]),
      review:history([entry('review','Check visibility on a narrow display before signing off.',1000)]),
      chat:history([entry('intro','I tried two radar positions on the phone layout.',3000),
        entry('operator','Keep the action buttons clear.',2000),
        entry('reply','The left side leaves more space. Which one should we use?',1000),...messages]),
    }, sources:{
      ...base.sources,attempt:field({id:attempt,worker,outcome:'running'}),
      progress:field({attempt,turn:'layout',text:update}),
      holds:field([{kind:'paused',id:'preview',reason:'Layout review',release:'Resume the design run'}]),
      replies:field([{id:'operator',worker,attempt,queued:true,receipt:{attempt,message:'operator',turn:'layout'}},
        ...messages.map(({id})=>({id,worker,attempt,queued:true}))]),
    } }
  }
  const mount=ticketPanel({
    async read(key,request) {
      const base=find(key)
      if (!base || request.aborted) return {status:'denied'}
      return same(key,subject) ? activeDetail(key,base) : {...base,revision}
    },
    async earlier(){return {status:'unavailable'}},
    subscribe(key,listener) {
      if (same(key,subject)) listeners.add(listener)
      return ()=>listeners.delete(listener)
    },
  },now,{
    chat:ticketChat(chat),request,
    context(key,seen) {
      const detail=find(key)
      return detail && seen===revision ? {key,revision,description:detail.description} : null
    },
  })
  return Object.assign(mount,{ update(){revision++} })
}
