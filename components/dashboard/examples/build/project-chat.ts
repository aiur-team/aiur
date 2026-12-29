// Two synthetic projects with the same ticket number. The existing operatorTicket owns the drafts, publication and recovery.
// The installed panel and composer reach it over a simulated wire, which can delay, count and mix up projects as a control.
import { ticketChat as chatPanel, type TicketChatHost } from '../../src/build-ticket-chat.ts'
import { ticketPanel as detailPanel, type TicketOptions } from '../../src/build-ticket.ts'
import type { DetailReader } from '../../../ticket-details/src/controller.ts'
import { operatorTicket, type TicketInput } from './operator-ticket.ts'
import { projectHost, type Frame } from './project-host.ts'

type Step = 'read' | 'send' | 'receipt' | 'lookup'
type Owner = { project: string, grant: string, life: AbortController, reader: DetailReader, chat: TicketChatHost }
/** What crossed the wire. It never holds the words of a message. */
type Call = { step: Step, project: string, key?: string, status?: string }

const data = document.querySelector('#chat')!
const { frames,offered,mixed }: { frames: (Frame & TicketInput)[], offered: string[], mixed: boolean } = JSON.parse(data.textContent!)
data.remove()
const owners: Owner[] = [], calls: Call[] = [], gates = new Map<string,PromiseWithResolvers<void>>()
let chat: TicketChatHost, reader: DetailReader

const pass = (step: Step, project: string) => gates.get(step + ' ' + project)?.promise
// Control only. A host that looks up a conversation by its ticket number reaches the first project.
const wrong = (project: string) => mixed ? owners[0].project : project
const rename = <T,>(value: T, from: string, to: string): T => from === to ? value : JSON.parse(JSON.stringify(value).replaceAll(from,to))

/** operatorTicket mounts these two in place of the installed ones, which they pass through. */
export function ticketChat(owner: TicketChatHost) {
  chat = owner
  const at = (project: string) => mixed ? owners[0].chat : owner
  return chatPanel({
    drafts:owner.drafts,
    thread(target) {
      const { repository } = target.key
      return at(repository).thread(rename(target,repository,wrong(repository)))
    },
    async send(target,message,signal) {
      const { repository:project } = target.key, key = message.draftId + '@' + message.version
      const call: Call = { step:'send',project,key }
      calls.push(call)
      await pass('send',project)
      const reply = await at(project).send(rename(target,project,wrong(project)),rename(message,project,wrong(project)),signal)
      call.status = reply ? reply.status : 'none'
      await pass('receipt',project)
      return reply
    },
    async lookup(target,query,signal) {
      const { repository:project } = target.key
      const call: Call = { step:'lookup',project,key:query.draftId + '@' + query.version }
      calls.push(call)
      const reply = await at(project).lookup!(rename(target,project,wrong(project)),rename(query,project,wrong(project)),signal)
      call.status = reply ? reply.status : 'none'
      await pass('lookup',project)
      return reply
    },
  })
}
export function ticketPanel(owner: DetailReader, now: () => number, options: TicketOptions) {
  reader = owner
  return detailPanel({
    ...owner,
    async read(key,signal) {
      const project = key.repository
      calls.push({ step:'read',project })
      const from = mixed ? owners[0].reader : owner
      const answer = await from.read(rename(key,project,wrong(project)),signal)
      await pass('read',project)
      return rename(answer,wrong(project),project)
    },
  },now,options)
}

const mounts = new Map<string,ReturnType<typeof operatorTicket>>()
const grantOf = (row: { repository: string, grantRevision: string }) => row.repository + ' ' + row.grantRevision
const sample = projectHost(frames,{
  offered,
  // One owner per project and grant. It outlives a switch, so the viewer finds unsent words again.
  ticket(frame,target,session) {
    const grant = grantOf(target), saved = mounts.get(grant)
    if (saved) return saved
    const life = new AbortController(), input = { ...frame as Frame & TicketInput }
    input.binding = { ...input.binding,grant:target.grant,grantRevision:target.grantRevision }
    const mount = operatorTicket(() => input,AbortSignal.any([session,life.signal]))
    owners.push({ project:target.repository,grant,life,reader,chat })
    mounts.set(grant,mount)
    return mount
  },
  // The grant ends here first. The page may hear about it later.
  granted(held) {
    for (const { grant,life } of owners) if (!held.some(row => grantOf(row) === grant)) {
      life.abort()
      mounts.delete(grant)
    }
  },
})

Object.assign(window,{ sample:{
  ...sample, calls,
  hold(step: Step, project: string) { gates.set(step + ' ' + project,Promise.withResolvers()) },
  free(step: Step, project: string) { gates.get(step + ' ' + project)!.resolve(); gates.delete(step + ' ' + project) },
  // How many drafts each owner still keeps, including the owners whose access ended.
  drafts:() => owners.map(({ project,chat }) => [project,(chat.drafts as Map<string,unknown>).size]),
} })
