import { bindComposer, type ComposerOptions, type Drafts, type OutgoingMessage, type SendReply } from '../../conversation-widget/src/bind.ts'
import type { TicketSlot } from './build-ticket.ts'
import { button, labelled, node } from './build-dom.ts'

type Target = Pick<TicketSlot, 'viewer' | 'key' | 'revision'> & { attempt: string }
type Lookup = Parameters<NonNullable<ComposerOptions['lookup']>>[0]

/** The host resolves a local grant for the exact attempt and checks it again at submission. */
export type TicketChatHost = {
  drafts: Drafts
  thread(target: Target): string | null
  send(target: Target, message: OutgoingMessage, signal: AbortSignal): Promise<SendReply>
  lookup?(target: Target, key: Lookup, signal: AbortSignal): Promise<SendReply>
}

/**
 * Install the optional BO-60 text composer. A lost acknowledgement remains pending until an explicit retry.
 * The host owns private draft storage and must signal revocation, including after an account change.
 */
export function ticketChat(host: TicketChatHost) {
  return ({ root, key, revision, viewer, attempt, signal, current }: TicketSlot) => {
    if (!attempt || signal.aborted || !current()) return
    const target = Object.freeze({ key, viewer:Object.freeze(viewer), revision, attempt })
    const thread = host.thread(target)
    if (!thread?.trim() || signal.aborted || !current()) return
    const active = () => {
      try { return !signal.aborted && current() && host.thread(target) === thread && !signal.aborted }
      catch { return false }
    }
    const { actor, account, grantRevision, grant, instance } = viewer
    const scope = { account, project:key.project, thread, attempt }
    // BO-60 already scopes by account, project, thread and attempt. Prevent an opening or grant from borrowing another draft.
    const id = (inner: string) => JSON.stringify([actor,grantRevision,grant,instance,key.repository,key.ticket,key.generation,inner])
    const drafts: Drafts = {
      get(name) { return active() ? host.drafts.get(id(name)) : undefined },
      set(name,draft) { if (active()) host.drafts.set(id(name),draft) },
    }
    const form = node('div','cv-in')
    const input = labelled(node('textarea'),'Reply to agent')
    input.rows = 1
    input.placeholder = 'Message the agent…'
    const send = button('cv-send','Send',()=>void submit())
    const status = node('div','cv-feedback')
    status.setAttribute('role','status')
    const composer = bindComposer({
      input, drafts, scope,
      onSend: async message => active() ? host.send(target,message,signal) : {status:'denied'},
      lookup: async query => active() && host.lookup ? host.lookup(target,query,signal) : {status:'uncertain'},
      onState(state) {
        send.disabled = state.sending || (!state.text.trim() && !state.unsettled)
        send.textContent = state.sending ? 'Sending…' : state.unsettled ? 'Check & retry' : 'Send'
        if (!state.sending && state.unsettled) status.textContent = 'Delivery unconfirmed'
      },
    })
    async function submit() {
      if (!active() || send.disabled) return
      status.textContent = ''
      const outcome = await composer.send().catch(()=>({status:'unknown' as const}))
      if (!active()) return
      if (outcome.status === 'accepted') status.textContent = 'Sent'
      else if (outcome.status === 'refused') status.textContent = 'Not sent · Draft saved'
      else if (outcome.status !== 'missing') status.textContent = 'Delivery unconfirmed'
    }
    input.onkeydown = event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !active()) return
      event.preventDefault()
      void submit()
    }
    input.oninput = () => { if (!composer.state.unsettled) status.textContent = '' }
    signal.addEventListener('abort', () => {
      composer.dispose()
      input.value = ''
      input.onkeydown = input.oninput = null
      root.replaceChildren()
    }, {once:true})
    form.append(input,send)
    root.append(form,status)
  }
}
