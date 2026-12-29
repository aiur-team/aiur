// Local ownership, subscriptions, authorization and transports are simulated.
import { mountBuild, type BuildHost } from '../../src/build.ts'
import { renderRequest } from '../../../request/request-widget/card.ts'
import { ticketChat } from '../../src/build-ticket-chat.ts'
import { ticketPanel } from '../../src/build-ticket.ts'
import { ticketActivity, type ActivitySnapshot } from '../../src/build-ticket-activity.ts'
import type { DetailReader, Notice, Snapshot } from '../../../ticket-details/src/controller.ts'

type Frame = { binding: BuildHost['binding'], stamp: NonNullable<ReturnType<BuildHost['current']>>,
  answers: NonNullable<ReturnType<BuildHost['read']>>[], now: number, details: Snapshot[] }

function start(frame: Frame, theme: 'dark' | 'light', activity?: ActivitySnapshot, source: 'live' | 'saved' | 'failed' = 'live') {
  const { binding } = frame
  const life = new AbortController(), clock = () => frame.now
  let emit: ((n: Notice) => void) | undefined, selected: Snapshot['key'], revision = 1, reads = 0
  let subscriptions = 0, releases = 0, activityReads = 0
  const inspected: number[] = []
  let mode = '', pending: PromiseWithResolvers<void> | undefined
  let sent = 0, lookups = 0, aborted = 0, commands = 0, version = 1, native = 0
  let reply = 'accept', delayed: PromiseWithResolvers<void> | undefined
  const reader: DetailReader = {
    async read(key, signal) {
      const { now } = frame
      selected = key
      reads++
      const held = frame.details.find(d => d.key.ticket === key.ticket)!
      if (mode === 'failure') return { status: 'unavailable' }
      if (mode === 'denied') return { status: 'denied' }
      const field = <T,>(value: T) => ({ value, key, status: 'read' as const, observedMs: now - 90000 })
      const text = ['Keep the old controls readable.', 'I’ll check the keyboard path and keep the defaults.', 'The new draft is ready to review.']
      const count = mode === 'big' ? 5000 : mode === 'added' ? 5001 :
        mode === 'another' ? 5002 : mode === 'trimmed' ? 80 : text.length
      const detail: Snapshot = { ...held, revision, history: {
        chat: { cursor:'past', gap:false, entries: Array.from({ length: count }, (_,i) => ({
          id: String(i), text: text[i] ?? 'Entry '+i, atMs: now - (count-i)*120000, attempt: i === 0 ? 'old' : 'run',
        })) },
        review: { cursor:null, gap:false, entries:[{id:'0', attempt:'old', atMs:now, text:'Check the mobile layout.'}] },
      }, sources: {
        ...held.sources, claim: field({ holder: 'Operator', acquiredMs: now-240000, expiresMs: now+60000 }),
        attempt: field({ id:'run', worker:'Robin', outcome:activity ? 'finished' : 'running' }),
        pull: field({ number:8, head:'this' }), checks: field([{ name:'Build', head:'this', result:'passed' }]),
        review: field({ head:'previous', state:'approved' }),
        holds: field([{ kind:'blocked', restricted:true, reason:'HIDDEN', id:'HIDDEN', release:'HIDDEN' }]),
      } }
      if (mode === 'stale') detail.key={...key,generation:'different'}
      if (mode === 'moved') detail.sources.attempt=field({ id:'new',worker:'Kim',outcome:'running' })
      detail.sources.replies=field([{id:'0',attempt:'old',worker:'Pat',queued:true}])
      await pending?.promise
      return detail
    },
    async earlier(key,source,asked,signal) {
      return {status:'read',key,source,asked,revision,cursor:null,gap:false,
        entries:[{id:'earlier',attempt:'old',atMs:null,text:'Earlier exchange'}]}
    },
    subscribe(_key, fn) {
      subscriptions++
      emit=fn
      return ()=>{ releases++; if (emit===fn) emit=undefined }
    },
  }
  if (source === 'saved') delete reader.subscribe
  if (source === 'failed') reader.subscribe = () => { throw Error('Subscription unavailable') }
  const ticket = ticketPanel(reader, clock, {
    activity: activity && ticketActivity({
      current(target) {
        if (mode === 'expire-on-check') mode = 'readonly'
        return target.revision === revision && target.viewer.account === binding.account && mode !== 'readonly'
      },
      read: () => { activityReads++; return activity },
      inspect(target, index) {
        if (target.revision === revision && activity.report.operations[index]?.inspect) inspected.push(index)
      },
    }),
    context(key, rev) {
      return { key:mode === 'wrong' ? {...key,generation:'old'} : key, revision:rev,
        description:'Document the default controls.',openNative:()=>{native++} }
    },
    chat:ticketChat({
      drafts:new Map(),
      thread: target=>target.viewer.account===binding.account && target.revision===revision && mode!=='readonly' ? 'common' : null,
      async send(target,message,signal) {
        if(signal.aborted||target.revision!==revision||target.attempt!==message.scope.attempt) return {status:'denied'}
        sent++
        signal.addEventListener('abort',()=>aborted++,{once:true})
        await delayed?.promise
        if (reply==='unknown') return {status:'uncertain'}
        if (reply==='refuse') return {status:'refused'}
        return { status:'accepted',draftId:message.draftId,version:message.version,messageId:'delivered' }
      },
      async lookup(_target,key) {
        lookups++
        return reply==='unknown'?{status:'uncertain'}:{status:'accepted',draftId:key.draftId,version:key.version,messageId:'saved'}
      },
    }),
    request({root,signal,current}) {
      if (mode==='readonly') return
      const details=document.createElement('details'), label=document.createElement('summary'), area=document.createElement('div')
      label.textContent='Pending Request'
      details.append(label,area)
      root.append(details)
      const mounted=renderRequest(area,'request',{
        read(id) {
          if(signal.aborted||!current())return 'forbidden'
          return {request_id:id,revision:version,evidenceHash:'review-'+version,question:'Use the revised layout?',
            responder:{user:'Operator'},blocking:true,requiredEffect:{step:'Publish',reason:'Needs approval'},
            options:['A','B'],recommendation:'A',tradeoff:'Compact or spacious',
            previews:[{choice:'A',description:'Compact'},{choice:'B',description:'Spacious'}]}
        },
        submit(answer) {
          if(signal.aborted||!current()||answer.revision!==version)return 'stale'
          commands++
          return {...answer,command_id:'decision',receipt:'command',responder:'Operator'}
        },
      })
      signal.addEventListener('abort',()=>mounted.dispose(),{once:true})
    },
  })
  const mounted = mountBuild(document.querySelector('#host')!, {
    binding, path:'/build', theme, signal:life.signal, ticket, now:clock, current:()=>frame.stamp,
    read: filter => frame.answers.find(({ result }) => result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null,
  })
  if (mounted === 'invalidRoute') throw Error('Mount failed')
  return {
    change(next:string) {
      mode = next
      revision++
      if (source === 'saved') mounted.refresh() // Retire the opening synchronously without a subscription.
      else emit?.({status:'changed',key:selected,revision})
    },
    expireOnCheck() { mode = 'expire-on-check' },
    lose(){ emit?.({status:'lost'}) },
    deny(){ if (source === 'saved') life.abort(); else emit?.({status:'denied'}) },
    revoke(){life.abort()},
    pause(){pending=Promise.withResolvers<void>()}, resume(){pending?.resolve();pending=undefined},
    reply(as:string){reply=as},
    delay(){delayed=Promise.withResolvers<void>()}, finish(){delayed?.resolve();delayed=undefined},
    revise(){version++},
    redraw() { return mounted.refresh() },
    publish(next: Frame) { frame=next; return mounted.refresh() },
    reopen() {
      const { stamp, answers } = frame
      const id = selected.ticket, generation='next'
      const item = frame.details.find(d=>d.key.ticket===id)!
      item.key.generation=generation
      for(const answer of answers) if(answer.result.kind==='ready') {
        for(const row of Object.values(answer.result.sections).flat()) if(row.id===id && row.identity.kind==='ticket') row.identity.generation=generation
      }
      stamp.generation++
      for(const answer of answers) if (answer.result.kind==='ready') answer.result={...answer.result,generation:stamp.generation}
      mounted.refresh()
    },
    status:()=>({ reads,subscriptions,releases,sent,lookups,aborted,commands,native,inspected,activityReads }),
  }
}
Object.assign(window,{ start })
