import { TicketDetailController, type DetailReader } from '../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../ticket-details/src/detail.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'

/** The board has already matched the full ticket incarnation to the current access scope. */
export type Selection = {
  root: HTMLElement
  key: TicketKey
  title: string
  signal: AbortSignal
  current: () => boolean
  close: () => void
}

/** Read a separately authorized, current ticket in the V0 dialog. No network fallback or writes. */
export function ticketPanel(reader: DetailReader, now: () => number) {
  return ({ root, key, title, signal, current, close }: Selection) => {
    if (signal.aborted || !current()) return
    const dialog = labelled(node('dialog', 'tk-backdrop show'), 'Ticket context')
    const pane = node('div', 'tk-modal')
    const head = node('header', 'tk-head')
    const exit = labelled(button('tk-close', '', close), 'Close ticket')
    exit.append(icon('x'))
    const body = node('div', 'tk-body')
    body.setAttribute('role', 'status')
    head.append(node('span','tk-id'), node('h2', 'tk-title', 'Ticket'), exit)
    pane.append(head, body)
    dialog.append(pane)
    dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
    dialog.addEventListener('click', event => { if (event.target === dialog) close() })
    const control = new TicketDetailController(reader, state => {
      if (signal.aborted || !current()) return
      head.children[0].textContent = ''
      head.children[1].textContent = 'Ticket'
      body.textContent = state.status === 'loading' ? 'Loading ticket…' : 'Ticket unavailable'
      if (state.status !== 'ready') return
      const detail = control.detail(now())
      if (detail?.lifecycle.status !== 'current') return
      head.children[0].textContent = /^\d+$/.test(key.ticket) ? '#' + key.ticket : key.ticket
      head.children[1].textContent = title
      body.textContent = detail.lifecycle.value.state
      if (detail.progress.status === 'current') body.append(node('p', '', detail.progress.value.text))
    })
    signal.addEventListener('abort', () => {
      control.close()
      dialog.close()
      dialog.remove()
    }, { once: true })
    root.append(dialog)
    dialog.showModal()
    if (!control.open(key)) close()
  }
}
