import { renderRequest, type Preview, type RequestClient } from '../../request/request-widget/card.ts'
import type { TicketSlot } from './build-ticket.ts'

type Selection = Pick<TicketSlot,'key'|'viewer'|'revision'|'attempt'>
type Answer = Parameters<NonNullable<RequestClient['submit']>>[0]
type Check = Readonly<Pick<Answer,'choice'|'key'>>
type Reply = Awaited<ReturnType<NonNullable<RequestClient['submit']>>>
type Link = {
  request_id: string, revision: number, evidenceHash: string, step?: string, answerAs?: string
}
type Target = Readonly<Selection & {link:Readonly<Link>}>
type Read = 'forbidden' | 'unavailable' | Preview & {
  submission?: 'matched'|'unknown', command?: Preview['command'] & {receipt?:string}
}

/** Resolve a local link for this ticket incarnation, active viewer and optional attempt. */
export type TicketRequestHost = {
  /** Omit answerAs for a read-only preview. Omit step for a nonblocking decision. */
  link(selection:Selection): Link | null
  /** Read the current preview. For a lost response, check the original choice and submission key at its exact revision. */
  read(target:Target, signal:AbortSignal, check?:Check): Read | Promise<Read>
  /** Recheck the complete link, access and current responder in the same transaction as the Command. */
  submit?(target:Target, answer:Readonly<Answer>, signal:AbortSignal): Reply | Promise<Reply>
}

const text = (s?:string) => typeof s === 'string' && !!s.trim()

function matches(a:Link, b:Link | null) {
  return b && a.request_id===b.request_id && a.revision===b.revision && a.evidenceHash===b.evidenceHash &&
    a.step===b.step && a.answerAs===b.answerAs
}

function bound(link:Link, read:Read): read is Exclude<Read,string> {
  return !!read && typeof read==='object' && read.request_id===link.request_id && read.revision===link.revision &&
    read.evidenceHash===link.evidenceHash && read.requiredEffect?.step===link.step &&
    read.blocking===(link.step!==undefined) &&
    (!link.answerAs || [read.responder.user,read.responder.executor].includes(link.answerAs))
}

/**
 * Show one authorized Request in the Build ticket. Closing the ticket retires pending callbacks.
 * Supply an invalidation signal when the viewer, ticket, attempt or Request link changes.
 * After a lost response, read the original receipt once. Never submit automatically on retry.
 */
export function ticketRequest(host:TicketRequestHost, label='Request') {
  return ({root, key, viewer, attempt, revision, signal, current}:TicketSlot) => {
    if (signal.aborted || !current()) return
    const selected = Object.freeze({ key:Object.freeze({...key}), viewer:Object.freeze({...viewer}), attempt, revision })
    const ref = host.link(selected)
    if (!ref || !text(ref.request_id) || !Number.isSafeInteger(ref.revision) || ref.revision<1 ||
      !text(ref.evidenceHash) || (ref.step!==undefined && !text(ref.step)) ||
      (ref.answerAs!==undefined && !text(ref.answerAs)) || signal.aborted || !current()) return
    const link = Object.freeze({...ref})
    const target = Object.freeze({...selected,link})
    const doc = root.ownerDocument, box = doc.createElement('details')
    const summary = doc.createElement('summary'), area = doc.createElement('div')
    box.append(summary,area)
    summary.textContent = label
    root.replaceChildren(box)

    function retire() {
      area.replaceChildren()
      if (root.contains(box)) root.replaceChildren()
      signal.removeEventListener('abort', retire)
    }
    function active() {
      try {
        if (!signal.aborted && root.contains(box) && current() && matches(link,host.link(selected)) &&
          !signal.aborted && current() && root.contains(box)) return true
      } catch { /* An unavailable grant cannot keep the card visible. */ }
      retire()
      return false
    }
    signal.addEventListener('abort',retire,{once:true})

    async function read(check?:Check):Promise<Read> {
      if (!active()) return 'forbidden'
      try {
        const result = await host.read(target,signal,check)
        if (!active()) return 'forbidden'
        if (result==='forbidden') { retire(); return result }
        if (bound(link,result)) return result
      } catch { /* A missing read cannot establish a choice. */ }
      return active() ? 'unavailable' : 'forbidden'
    }

    async function submit(answer:Answer):Promise<Reply> {
      if (!active() || !host.submit || !link.answerAs) return 'forbidden'
      if (answer.request_id!==link.request_id || answer.revision!==link.revision) return 'stale'
      const sent = Object.freeze({...answer})
      let reply:Reply
      try { reply = await host.submit(target,sent,signal) }
      catch { reply = 'unavailable' }
      if (!active()) return 'forbidden'
      if (reply==='unavailable') {
        const result = await read(Object.freeze({choice:sent.choice,key:sent.key}))
        if (!active()) return 'forbidden'
        if (typeof result==='string') return result
        const command = result.command
        if (result.submission!=='matched' || !command?.receipt || command.choice!==sent.choice) return 'unavailable'
        reply = {...command,receipt:command.receipt,request_id:link.request_id,revision:link.revision}
      }
      if (reply==='forbidden') retire()
      if (typeof reply==='string') return reply
      if (!reply || reply.responder!==link.answerAs || reply.request_id!==sent.request_id ||
        reply.revision!==sent.revision || reply.choice!==sent.choice || !text(reply.receipt) ||
        !text(reply.command_id)) return 'unavailable'
      summary.textContent = label+' · '+reply.choice
      return reply
    }

    return renderRequest(area,link.request_id,{
      async read() {
        const result = await read()
        if (!active()) return 'forbidden'
        if (typeof result!=='string' && result.command && text(result.command.command_id) &&
          text(result.command.responder) && [result.responder.user,result.responder.executor].includes(result.command.responder) &&
          result.options.includes(result.command.choice)) {
          summary.textContent = label+' · '+result.command.choice
        }
        return result
      },
      submit: link.answerAs && host.submit ? submit : undefined,
    })
  }
}
