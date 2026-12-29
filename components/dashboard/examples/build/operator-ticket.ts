// Simulated local transport for one authorized worker. Chat messages never submit a Request.
import { ticketPanel, type TicketSlot } from '../../src/build-ticket.ts'
import { ticketChat, type TicketChatHost } from '../../src/build-ticket-chat.ts'
import { workflowReviews } from '../../src/build-workflow.ts'
import { ticketRequest } from '../../src/build-ticket-request.ts'
import type { Preview } from '../../../request/request-widget/card.ts'
import type { Entry, Notice, Snapshot } from '../../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../../ticket-details/src/detail.ts'
import type { ChatScope, DraftKey, SavedDraft, SendReply } from '../../../conversation-widget/src/bind.ts'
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
const accepted = ({draftId,version}:DraftKey,messageId:string):SendReply => ({status:'accepted',messageId,draftId,version})
const history = (entries:Entry[]) => ({entries,cursor:null,gap:false})

/** @internal Simulate delivery and decision recording within one browser session. */
export function operatorTicket(frame:()=>TicketInput, signal:AbortSignal) {
  const { assigned:pin, binding, worker }=frame()
  const subject=frame().details.find(d=>d.key.ticket===pin.ticket && d.key.generation===pin.generation)!.key
  const thread=JSON.stringify([subject.repository,pin.ticket,pin.generation,pin.run,pin.attempt])
  const published=new Map<string,Entry>()
  const drafts=new Map<string,SavedDraft>()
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
    published.clear()
    drafts.clear()
    command=undefined
  },{once:true})

  function matches(scope:ChatScope) {
    return scope.thread===thread && scope.attempt===pin.attempt &&
      scope.account===binding.account && scope.project===binding.project
  }
  const chat:TicketChatHost = {
    drafts,
    thread:target=>authorized(target)?thread:null,
    async send(target,message,request) {
      if (request.aborted || !authorized(target) || !matches(message.scope)) return {status:'denied'}
      const key=identity(message), prior=published.get(key)
      if (prior) return accepted(message,prior.id)
      const id='local-'+published.size
      published.set(key,{id,attempt:pin.attempt,atMs:now(),text:message.text})
      notify()
      return accepted(message,id)
    },
    async lookup(target,key,request) {
      if (request.aborted || !authorized(target) || !matches(key.scope)) return {status:'denied'}
      const entry=published.get(identity(key))
      if (entry) return accepted(key,entry.id)
      // Publication is the synchronous map write above. Only this session's pending key can be ruled out.
      for (const {sent} of drafts.values()) {
        if (sent?.draftId===key.draftId && sent.version===key.version) return {status:'refused'}
      }
      return {status:'uncertain'}
    },
  }

  const request = ticketRequest({
    link(target) {
      return authorized(target) ? {
        request_id:'radar-placement',revision:1,evidenceHash:'layout-v1',step:'Layout',answerAs:'Operator',
      } : null
    },
    read(target) {
      if (!authorized(target)) return 'forbidden'
      const {request_id,revision,evidenceHash}=target.link
      return {
        request_id,revision,evidenceHash,question:'Where should the radar sit?',
        responder:{user:'Operator'},blocking:true,requiredEffect:{step:'Layout',reason:'Choose a position'},
        options:['Left','Right'],recommendation:'Left',tradeoff:'Clearer view or shorter reach',
        previews:[{choice:'Left',description:'Keep the proposed layout.'},{choice:'Right',description:'Request a move to the right.'}],
        command,
      }
    },
    submit(target,answer) {
      if (!authorized(target)) return 'forbidden'
      if (command || answer.revision!==1 || answer.request_id!==target.link.request_id ||
        !['Left','Right'].includes(answer.choice)) return 'stale'
      command={choice:answer.choice,command_id:'local-choice',responder:'Operator'}
      notify()
      return {...answer,...command,receipt:'local-receipt'}
    },
  },'Radar position')

  const workflow = workflowReviews({
    link(selection) {
      return authorized(selection) ? {
        ...selection,ticket:subject.ticket,run:pin.run,definition:'design',version:command?2:1,
      } : null
    },
    async read(target) {
      if (!authorized(target)) return {target,response:new Response(null,{status:403})}
      const verdict = !command?'pending':command.choice==='Left'?'approved':'needs_changes'
      const review = {request_id:'radar-placement',revision:1,verdict}
      return {target,response:Response.json({revision:String(target.version),gates:[{step:'Layout',review}]})}
    },
  },(slot,ref)=>{
    if (!authorized(slot) || ref.request_id!=='radar-placement' || ref.revision!==1 || ref.step!=='Layout') return
    const dialog = slot.root.closest('dialog')
    const controls = dialog?.querySelectorAll<HTMLButtonElement>('.bm-tab')
    const card = dialog?.querySelector<HTMLDetailsElement>('.tk-request details')
    if (!card || !controls) return
    const conversation = [...controls].find(button=>button.getAttribute('aria-controls')===card.closest('[role=tabpanel]')?.id)
    if (!conversation) return
    conversation.click()
    card.open = true
    card.querySelector('summary')?.focus()
  })

  function activeDetail(key:TicketKey, base:Snapshot):Snapshot {
    const { progress }=frame(), attempt=pin.attempt
    const messages=[...published.values()]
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
    chat:ticketChat(chat),request,workflow,
    context(key,seen) {
      const detail=find(key)
      return detail && seen===revision ? {key,revision,description:detail.description} : null
    },
  })
  return Object.assign(mount,{ update(){revision++} })
}
