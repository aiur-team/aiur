import type { TicketSlot } from './build-ticket.ts'
import { ticketWorkflow, type TicketWorkflowHost, type WorkflowGate, type WorkflowReference } from './build-ticket-workflow.ts'
import { button, labelled, node } from './build-dom.ts'

const labels = { pending: 'Pending', approved: 'Approved', needs_changes: 'Needs changes', unavailable: 'Unavailable' }

function row(gate: WorkflowGate, open?: () => void) {
  const { step, review } = gate
  const verdict = review === 'unavailable' ? 'unavailable' : review.verdict
  const item = node('li')
  const control = open ? labelled(button('bm-verdict', '', open), 'Open review for ' + step) : node('div', 'bm-verdict')
  control.dataset.verdict = verdict
  if (open) control.setAttribute('aria-description', labels[verdict])
  control.append(node('span', '', step), node('strong', '', labels[verdict]))
  if (open) control.append(node('span', 'bm-open', '›'))
  item.append(control)
  return item
}

/**
 * Supply as the ticket panel's optional workflow slot. The Review tab requests a snapshot on selection.
 * @param host - Bind the current ticket, viewer and workflow version. Retire the slot on access loss.
 * @param inspect - Reauthorize this exact Request before opening it. Omit for a read-only list.
 */
export function workflowReviews(host: TicketWorkflowHost, inspect?: (slot: TicketSlot, ref: WorkflowReference) => void) {
  return (slot: TicketSlot) => {
    const client = ticketWorkflow(host, slot)
    if (!client) return
    const { root, signal } = slot
    const status = labelled(node('section', 'bm-reviews'), 'Workflow reviews')
    const title = node('h3', '', 'Workflow reviews')
    const content = node('div')
    content.setAttribute('aria-live', 'polite')
    status.append(title, content)
    root.append(status)
    const clear = () => { status.remove(); content.replaceChildren() }
    signal.addEventListener('abort', clear, { once:true })
    let sequence = 0

    return async () => {
      if (!client.current()) return clear()
      const turn = ++sequence
      content.textContent = 'Loading reviews…'
      const view = await client.read()
      if (sequence !== turn || signal.aborted) return
      if (view === 'forbidden' || !client.current()) return clear()
      if (typeof view === 'string') {
        content.textContent = 'Reviews unavailable. Refresh the ticket.'
        return
      }
      if (!view.gates.length) {
        content.textContent = 'No review gates'
        return
      }
      const list = node('ul')
      for (const gate of view.gates) {
        const open = gate.review === 'unavailable' || !inspect ? undefined : () => {
          if (sequence !== turn || !status.contains(list)) return
          const ref = client.reference(gate.step, view)
          if (!ref) return clear()
          try { inspect(slot, ref) }
          catch { content.textContent = 'Review unavailable. Refresh the ticket.' }
        }
        list.append(row(gate, open))
      }
      content.replaceChildren(list)
    }
  }
}
