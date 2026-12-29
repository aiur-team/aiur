// Two synthetic projects with the same ticket number. The existing operatorTicket owns the drafts, publication and recovery.
// The installed panel and composer reach it over a simulated wire, which can delay, count and mix up projects as a control.
import type { ProjectChoice } from '../../src/build-projects.ts'
import { ticketChat as chatPanel, type TicketChatHost } from '../../src/build-ticket-chat.ts'
import { ticketPanel as detailPanel, type TicketOptions } from '../../src/build-ticket.ts'
import type { DetailReader } from '../../../ticket-details/src/controller.ts'
import type { DraftKey } from '../../../conversation-widget/src/bind.ts'
import { operatorTicket, type TicketInput } from './operator-ticket.ts'
import { projectHost, type Frame } from './project-host.ts'

type Step = 'read' | 'send' | 'receipt' | 'lookup'
type Owner = { id: number, project: string, grant: string, life: AbortController, signal: AbortSignal, keys: string[], reader?: DetailReader, chat?: TicketChatHost }
/**
 * What crossed the wire, in numbers only. owner counts the grants in the order that they opened.
 * Equal keys of one owner are the same version of a draft. No name, identity or word belongs here.
 */
type Call = { step: Step, owner: number, key?: number, status?: string, done: boolean }

const data = document.querySelector('#chat')!
const { frames,offered,mixed }: { frames: (Frame & TicketInput)[], offered: string[], mixed: boolean } = JSON.parse(data.textContent!)
data.remove()
const owners: Owner[] = [], calls: Call[] = [], gates = new Map<string,PromiseWithResolvers<void> & { waiting: number }>()

// The first project is 0 and the second is 1.
function pass(step: Step, project: string) {
  const gate = gates.get(step + frames.findIndex(frame => frame.binding.repository === project))
  if (gate) gate.waiting++
  return gate?.promise
}
// Control only. A host that looks up a conversation by its ticket number reaches the first project.
const wrong = (project: string) => mixed ? owners[0].project : project
const rename = <T,>(value: T, from: string, to: string): T => from === to ? value : JSON.parse(JSON.stringify(value).replaceAll(from,to))

async function record<T extends object | false>(call: Omit<Call,'done'>, answer: (call: Call) => Promise<T>) {
  const entry: Call = { ...call,done:false }
  calls.push(entry)
  try { return await answer(entry) } finally { entry.done = true }
}

/** operatorTicket mounts these two in place of the installed ones, which they pass through. */
export function ticketChat(own: TicketChatHost) {
  const { id:owner,signal:life,keys } = Object.assign(owners.at(-1)!,{ chat:own }), at = () => mixed ? owners[0].chat! : own
  // Compare keys without showing them. The raw ones go away with the grant.
  function token({ draftId,version }: DraftKey) {
    const key = draftId + '@' + version
    if (life.aborted) return
    if (!keys.includes(key)) keys.push(key)
    return keys.indexOf(key) + 1
  }
  return chatPanel({
    drafts:own.drafts,
    thread(target) {
      const { repository } = target.key
      return at().thread(rename(target,repository,wrong(repository)))
    },
    send(target,message,signal) {
      const { repository:project } = target.key
      return record({ step:'send',owner,key:token(message) },async call => {
        await pass('send',project)
        const reply = await at().send(rename(target,project,wrong(project)),rename(message,project,wrong(project)),signal)
        call.status = reply ? reply.status : 'none'
        await pass('receipt',project)
        return reply
      })
    },
    lookup(target,query,signal) {
      const { repository:project } = target.key
      return record({ step:'lookup',owner,key:token(query) },async call => {
        const reply = await at().lookup!(rename(target,project,wrong(project)),rename(query,project,wrong(project)),signal)
        call.status = reply ? reply.status : 'none'
        await pass('lookup',project)
        return reply
      })
    },
  })
}
export function ticketPanel(own: DetailReader, now: () => number, options: TicketOptions) {
  const { id:owner } = Object.assign(owners.at(-1)!,{ reader:own })
  return detailPanel({
    ...own,
    read(key,signal) {
      const project = key.repository
      return record({ step:'read',owner },async () => {
        const answer = await (mixed ? owners[0].reader! : own).read(rename(key,project,wrong(project)),signal)
        await pass('read',project)
        return rename(answer,wrong(project),project)
      })
    },
  },now,options)
}

const mounts = new Map<string,ReturnType<typeof operatorTicket>>()
const grantOf = ({ project,repository,instance,grant,grantRevision }: ProjectChoice) =>
  JSON.stringify([project,repository,instance,grant,grantRevision])
const sample = projectHost(frames,{
  offered,
  // One owner per project and grant. It outlives a switch, so the viewer finds unsent words again.
  ticket(frame,target,session) {
    const grant = grantOf(target), saved = mounts.get(grant)
    if (saved) return saved
    const life = new AbortController(), signal = AbortSignal.any([session,life.signal])
    const owner: Owner = { id:owners.length + 1,project:target.repository,grant,life,signal,keys:[] }
    signal.addEventListener('abort',() => { owner.keys.length = 0 },{ once:true })
    owners.push(owner)
    const input = { ...frame as Frame & TicketInput }
    input.binding = { ...input.binding,grant:target.grant,grantRevision:target.grantRevision }
    const mount = operatorTicket(() => input,signal)
    mounts.set(grant,mount)
    return mount
  },
  granted(held) {
    for (const { grant,life } of owners) if (!held.some(row => grantOf(row) === grant)) {
      life.abort()
      mounts.delete(grant)
    }
  },
})

Object.assign(window,{ sample:{
  ...sample, calls,
  hold(step: Step, project: number) { gates.set(step + project,{ ...Promise.withResolvers<void>(),waiting:0 }) },
  waiting:(step: Step, project: number) => gates.get(step + project)!.waiting,
  free(step: Step, project: number) { gates.get(step + project)!.resolve(); gates.delete(step + project) },
  // How many drafts and keys each owner still keeps, also after its access ended.
  kept:() => owners.map(({ chat,keys }) => (chat!.drafts as Map<string,unknown>).size + keys.length),
} })
