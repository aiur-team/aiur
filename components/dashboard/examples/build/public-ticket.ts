import type { BuildHost } from '../../src/build.ts'
import { ticketPanel, type TicketSlot } from '../../src/build-ticket.ts'
import { ticketChat, type TicketChatHost } from '../../src/build-ticket-chat.ts'
import type { Notice } from '../../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../../ticket-details/src/detail.ts'
import type { ChatScope } from '../../../conversation-widget/src/bind.ts'
import { conversation, replyLimit } from './public-conversation.ts'

type Pull = { n?:number, number:number, merged:boolean, draft:boolean }
/** @internal Fields supplied by the static public plan. */
export type PublicRow = {
  n:number, name:string, title:string, state:string, alsoPaused:boolean, percent:number|null,
  need:readonly number[], prs:readonly Pull[], landed:readonly Pull[], time?:string
}

type Mount = NonNullable<BuildHost['ticket']>
type Visit = Parameters<Mount>[0]
type Sample = ReturnType<typeof conversation>
const repository = 'aiur-team/aiur'
const github = 'https://github.com/'+repository
const valid = (n:number)=>Number.isSafeInteger(n) && n>0
const labels = new Map(Object.entries({
  done:'Complete', working:'Working', review:'PR open', draft:'Draft PR', blocked:'Blocked',
  paused:'Paused', feedback:'Human review', rework:'Rework', merging:'Merging', landed:'PR merged',
  available:'Open', waiting:'Waiting', planned:'Planned', deferred:'Deferred', closed:'Closed',
}))

function status(row:PublicRow) {
  const state = labels.get(row.state) ?? 'Unknown'
  const progress = row.percent!==null && Number.isInteger(row.percent) && row.percent>=0 && row.percent<=100
    ? ' · '+row.percent+'%' : ''
  return state+(row.alsoPaused?' · Paused':'')+progress
}

function references(slot:TicketSlot,row:PublicRow) {
  const {root,signal,current} = slot
  const facts = document.createElement('div')
  facts.className = 'public-facts'
  facts.dataset.state = row.state
  const label = document.createElement('span')
  label.textContent = 'Public plan · '+status(row)
  facts.append(label)
  for (const {n,number,merged,draft} of [...row.prs,...row.landed]) {
    if (!valid(number) || n!==undefined && n!==row.n) continue
    const link = document.createElement('a')
    link.href = github+'/pull/'+number
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = (merged?'Merged':draft?'Draft':'PR')+' #'+number
    link.setAttribute('aria-label','Open '+(merged?'merged ':draft?'draft ':'')+'pull request #'+number)
    link.addEventListener('click',event=>{ if (!current()) event.preventDefault() },{signal})
    signal.addEventListener('abort',()=>link.removeAttribute('href'),{once:true})
    facts.append(link)
  }
  root.append(facts)
}

const viewerID = ({actor,account,instance,grant,grantRevision}:Visit['viewer'])=>
  JSON.stringify([actor,account,instance,grant,grantRevision])

function show(visit:Visit,row:PublicRow,sample:Sample,now:()=>number,fleet?:number) {
  const {key,signal,current,viewer} = visit
  const issue = github+'/issues/'+key.ticket
  const matches = (asked:TicketKey)=>asked.project===key.project && asked.repository===key.repository &&
    asked.ticket===key.ticket && asked.generation===key.generation && current()
  let notify:((event:Notice)=>void)|undefined
  let timer:number|undefined
  let shown = sample.revision
  const chat:TicketChatHost = {
    drafts:sample.drafts,
    thread(target) {
      return matches(target.key) && shown===target.revision && target.attempt===sample.attempt &&
        viewerID(viewer)===viewerID(target.viewer) ? sample.attempt : null
    },
    async send(target,message,request) {
      const at = now()
      if (!allowed(target,message.scope,request)) return {status:'denied'}
      const answer = sample.publish(message,at)
      // Let the real composer reconcile this draft version before its panel is redrawn.
      clearTimeout(timer)
      timer = window.setTimeout(()=>{
        if (current()) notify?.({status:'changed',key,revision:sample.revision})
      },0)
      return answer
    },
    async lookup(target,query,request) {
      return allowed(target,query.scope,request) ? sample.lookup(query) : {status:'denied'}
    },
  }
  function allowed(target:Parameters<TicketChatHost['thread']>[0],scope:ChatScope,request:AbortSignal) {
    return chat.thread(target)===scope.thread && scope.account===viewer.account && scope.project===key.project &&
      scope.attempt===sample.attempt && !request.aborted && !signal.aborted
  }
  const compose = ticketChat(chat)
  ticketPanel({
    async read(asked,request) {
      if (!matches(asked) || request.aborted) return {status:'denied'}
      shown = sample.revision
      return sample.read(asked,fleet)
    },
    async earlier() { return {status:'unavailable'} },
    subscribe(asked,listener) {
      if (matches(asked)) notify = listener
      return ()=>{ clearTimeout(timer); notify = undefined }
    },
  },now,{
    context(asked,revision) {
      if (!matches(asked) || revision!==shown) return null
      const time = row.time && Number.isFinite(Date.parse(row.time)) ? '\n\nIssue updated '+row.time.slice(0,10) : ''
      return {key,revision,description:row.name+' · '+status(row)+'\n'+row.title+time,
        openNative() {
          if (current() && shown===revision) window.open(issue,'_blank','noopener,noreferrer')
        },
      }
    },
    request(slot) { references(slot,row) },
    chat(slot) {
      compose(slot)
      const input = slot.root.querySelector('textarea')
      if (!input) return
      const note = document.createElement('div')
      note.id = crypto.randomUUID()
      note.className = 'public-notice'
      note.textContent = 'Sample conversation · Replies stay in this tab'
      const progress = document.createElement('progress')
      progress.setAttribute('aria-label','Sample progress')
      progress.max = 100
      progress.value = sample.percent(fleet)
      const meter = document.createElement('span')
      meter.append(progress,progress.value+'%')
      note.append(meter)
      slot.root.prepend(note)
      input.placeholder = 'Try a sample reply…'
      input.maxLength = replyLimit
      input.setAttribute('aria-describedby',note.id)
    },
  })(visit)
}

/**
 * Mount the public plan in the installed Build ticket. Use a new signal for each viewer.
 * @param samplePercent - Optional Fleet sample from 0 to 100, held for this visit only.
 * @internal
 */
export function publicTicket(rows:readonly PublicRow[],now:()=>number,signal:AbortSignal,
  samplePercent?:(ticket:number)=>number|undefined):Mount {
  const sessions = new Map<number,{generation:string,sample:Sample}>()
  let owner:string|undefined
  function clear() {
    for (const {sample} of sessions.values()) sample.clear()
    sessions.clear()
  }
  signal.addEventListener('abort',clear,{once:true})
  return selection=>{
    const {key,viewer} = selection
    const access = AbortSignal.any([signal,selection.signal])
    const current = ()=>!access.aborted && selection.current() && !access.aborted
    if (!current() || key.project!=='Aiur V1' || key.repository!==repository || !key.generation.trim()) return
    const row = rows.find(r=>valid(r.n) && String(r.n)===key.ticket)
    if (!row) return
    const id = viewerID(viewer)
    if (id!==owner) { clear(); owner = id }
    let session = sessions.get(row.n)
    if (!session || session.generation!==key.generation) {
      session?.sample.clear()
      session = {generation:key.generation,sample:conversation(row,now())}
      if (!current()) return
      sessions.set(row.n,session)
    }
    const value = samplePercent?.(row.n)
    const fleet = value!==undefined && Number.isInteger(value) && value>=0 && value<=100 ? value : undefined
    if (current()) show({...selection,signal:access,current},row,session.sample,now,fleet)
  }
}
