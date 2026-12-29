import type { Entry, Snapshot } from '../../../ticket-details/src/controller.ts'
import type { DraftKey, OutgoingMessage, SavedDraft, SendReply } from '../../../conversation-widget/src/bind.ts'
import type { TicketKey, Reply } from '../../../ticket-details/src/detail.ts'
import type { PublicRow } from './public-ticket.ts'

const worker = 'Sample agent'
/** @internal Keep a visitor's example reply short enough for a phone. */
export const replyLimit = 600

// Fictional exchanges. Only the subject and prerequisites come from the public plan.
function script(row:PublicRow) {
  if (row.n===9061) return {
    question:'Can we reserve a worker before we actually launch it?',
    start:'I saved the request and stopped at the reservation. The launch counter is still at zero.',
    check:'Try sending that same request twice.',
    result:'Both calls returned the same attempt. Changing the payload under that key was refused.',
    next:'Can another caller pick it up if the first one disappears?',
    handoff:'I’ve saved the receipt. Try reading it from a fresh caller before allowing a launch.',
    follow:'I’ll add the launch count to the receipt check so we can catch an accidental start.',
  }
  if (row.n===9062) return {
    question:'Which role does the worker see when the session opens?',
    start:'The session starts with the assigned role. I’ve kept the review instructions in a separate example.',
    check:'Can the worker switch roles by changing the next message?',
    result:'No. The next turn still uses the original role and its allowed files.',
    next:'Check that a new session gets a fresh assignment.',
    handoff:'I’ve opened the review session separately. Compare its first turn with the original worker’s last one.',
    follow:'I’ll include both session openings in the example so the role change is easy to see.',
  }
  if (row.n===9063) return {
    question:'Where does Runner resume after the caller disconnects?',
    start:'I saved the cursor after event four and interrupted the session just before event five.',
    check:'Replay event four on reconnect. Does the caller get it twice?',
    result:'The caller skipped the duplicate. Its next event was five, from the original attempt.',
    next:'Please leave a way to check a missing cursor too.',
    handoff:'I’ve added that case beside the replay. It stops for recovery before showing any later events.',
    follow:'I’ll keep the event numbers in the handoff so the reviewer can spot a gap.',
  }
  if (row.n===9064) return {
    question:'Can a clean Node project delegate this without our checkout?',
    start:'I put the Runner package in an empty project. I’ll interrupt the caller just after it hands off the work.',
    check:'Lose the first reply, too. I want to know how many workers start.',
    result:'One. The second call found the original receipt and picked up at the saved cursor.',
    next:'Keep the live run on hold. What can the next reviewer try?',
    handoff:'Replay the disconnect in the local fixture. Watch the launch count stay at one, then compare the recovered result.',
    follow:'I’ll add the receipt and the cursor to the handoff. The live run stays on hold.',
  }
  if (row.n===9112) return {
    question:'What happens if the worker asks for a file outside its workspace?',
    start:'I set up a temporary workspace with one input inside and a second file just outside it.',
    check:'Try the same read from both places. A blanket refusal could look like isolation.',
    result:'The worker read the input. The second read stopped at the workspace boundary.',
    next:'What if we reuse the worker after the job ends?',
    handoff:'I’ll include a second run with a fresh workspace. The reviewer can check that none of the first run’s files appear.',
    follow:'I’ll keep the successful read next to the refusal so the reviewer can compare both.',
  }
  const needs = row.need.slice(0,2).map(n=>'#'+n)
  const example = row.name+' #'+row.n
  if (row.state==='waiting' || row.state==='deferred' || row.state==='paused' || row.state==='blocked') return {
    question:'What can we prepare for “'+row.title+'” while this waits?',
    start:'I’ve sketched the '+example+' example using saved inputs. It can stay offline.',
    check:needs.length ? 'Which inputs should the next reviewer compare?' : 'How do we keep the hold visible?',
    result:needs.length ? 'Start with '+needs.join(' and ')+'. I’ve left space for their results next to the expected output.'
      : 'I kept the original state on the check sheet. The example can’t release the hold.',
    next:'Can you leave a clear first step for the next person?',
    handoff:'First check the public status of #'+row.n+'. Once it’s ready, compare the real inputs with the saved example.',
    follow:'I’ll keep that note with the '+row.name+' checklist. The public plan stays as it was.',
  }
  return {
    question:'Can you walk me through “'+row.title+'” for '+row.name+'?',
    start:needs.length ? 'I’m starting with the inputs from '+needs.join(' and ')+'. I’ll keep a copy of what the caller sees.'
      : 'I’ll try the smallest example in a clean project and save what the caller sees.',
    check:'What if one input is missing? Can the caller tell where to pick up?',
    result:'I left one value out. The caller stopped before the next step and showed what it still needed.',
    next:'Please include a retry with the original inputs.',
    handoff:'I’ve put both runs side by side. The next reviewer can compare the first result with the retry for #'+row.n+'.',
    follow:'I’ll keep that note beside the two '+row.name+' examples for the reviewer.',
  }
}

/** @internal Fictional entries for one opening. Times are relative to its first local visit. */
export function conversation(row:PublicRow, start:number) {
  const story = script(row)
  const attempt = 'sample-'+row.n
  const entry = (id:string,text:string,minutes:number):Entry=>({id,text,atMs:start-minutes*60_000,attempt})
  const chat:Entry[] = [
    {id:'boundary',attempt:null,atMs:null,text:'Sample conversation · Start of excerpt'},
    entry('question',story.question,18),entry('start',story.start,16),
    entry('check',story.check,12),entry('result',story.result,7),
    entry('next',story.next,4),entry('handoff',story.handoff,1),
  ]
  const replies:Reply[] = [['question','start'],['check','result'],['next','handoff']].map(([id,turn])=>({
    id,attempt,worker,queued:true,receipt:{message:id,attempt,turn},
  }))
  const drafts = new Map<string,SavedDraft>()
  const messages = new Map<string,{note:Entry,answer:Entry}>()
  const identity = ({draftId,version}:DraftKey)=>JSON.stringify([draftId,version])
  let revision = 1
  let gap = false

  function lookup(key:DraftKey):SendReply {
    const saved = messages.get(identity(key))
    if (saved) return {status:'accepted',draftId:key.draftId,version:key.version,messageId:saved.note.id}
    return {status:'uncertain'}
  }

  function publish(message:OutgoingMessage,atMs:number):SendReply {
    const id = identity(message)
    if (messages.has(id)) return lookup(message)
    if (!message.text.trim() || message.text.length>replyLimit) return {status:'refused'}
    if (messages.size===8) {
      messages.delete(messages.keys().next().value!)
      gap = true
    }
    const note = {id:'local-'+(++revision),attempt,atMs,text:message.text}
    const text = revision===2 ? story.follow : message.text.endsWith('?') ? story.handoff :
      'I’ve kept your note with the local handoff for #'+row.n+'.'
    messages.set(id,{note,answer:{id:'reply-'+note.id,attempt,atMs,text}})
    return lookup(message)
  }

  function clear() {
    drafts.clear()
    messages.clear()
    gap = false
  }

  function percent(fleet?:number) {
    return fleet ?? (messages.size ? 100 : 85)
  }

  function timeline(fleet:number|undefined,last?:Entry) {
    const mark = fleet ?? 85
    const step = (value:number)=>'Sample · '+Math.floor(value*mark/85)+'% · '
    const events = [
      entry('setup',step(20)+'Set up the '+row.name+' example',16),
      entry('compare',step(65)+'Checked the failure case',7),
      entry('review',step(85)+'Preparing the review handoff',1),
    ]
    if (last) events.push({id:'reviewed',attempt,atMs:last.atMs,text:'Sample · '+percent(fleet)+'% · Review note added'})
    return events
  }

  function read(key:TicketKey,fleet?:number):Snapshot {
    const state = row.state==='done' || row.state==='closed' ? 'Done' : row.state==='working' ? 'Active' : 'Open'
    const local = [...messages.values()]
    const last = local.at(-1)?.note
    const field = <T>(value:T)=>({key,status:'read' as const,observedMs:last?.atMs ?? start,value})
    const events = timeline(fleet,last)
    const progress = events.at(-1)!
    const responses = local.map(({note,answer})=>({
      id:note.id,attempt,worker,queued:true,receipt:{message:note.id,attempt,turn:answer.id},
    }))
    const entries = [...chat,...local.flatMap(({note,answer})=>[note,answer])]
    return {status:'read',key,revision,sources:{
      lifecycle:{key,status:'read',observedMs:null,value:{state,revision:key.generation}},
      attempt:field({id:attempt,worker,outcome:'running'}),
      progress:field({attempt,turn:progress.id,text:progress.text}),
      replies:field([...replies,...responses]),
    },history:{chat:{entries,cursor:null,gap},timeline:{entries:events,cursor:null,gap:false}}}
  }
  return {read,attempt,drafts,lookup,publish,clear,percent,get revision(){return revision}}
}
