import type { TicketActivitySlot } from './build-ticket.ts'
import { button, labelled, node } from './build-dom.ts'

/** Public ticket and grant identifiers for one opening at one revision, including a finished attempt. */
export type ActivitySelection = Readonly<Pick<TicketActivitySlot, 'key' | 'viewer' | 'revision'> & { attempt: string }>

/** Only the Analytics readout crosses the browser boundary. Keep raw snapshots and workflow IDs on the host. */
export type ActivitySnapshot = Readonly<{
  selection: ActivitySelection
  report: {
    mode: string, coverage: string, summary: string, incomplete: boolean
    acceptance: string, outcome: string, cohort: string, comparison: string, charges: string
    operations: readonly {
      when: string, key: string, route: string, result: string, detail: string, inspect: boolean
    }[]
    unseen: readonly string[]
  }
}>

/** Provide held data only. Revoke or replace the ticket selection before showing changed evidence. */
export interface ActivityHost {
  /** Check the viewer's current local grant, including every part of this snapshot. */
  current(selection: ActivitySelection): boolean
  /** Return an already authorized projection, or null for a ticket without activity. */
  read(selection: ActivitySelection): ActivitySnapshot | null
  /** Recheck permission and open this operation's linked workflow step at the pinned revision. */
  inspect?(selection: ActivitySelection, index: number): void
}

type Slot = Omit<TicketActivitySlot, 'root'>

function same(a: ActivitySelection, b: ActivitySelection | Slot) {
  const { key, viewer } = a
  return key.project === b.key.project && key.repository === b.key.repository && key.ticket === b.key.ticket &&
    key.generation === b.key.generation && a.revision === b.revision && a.attempt === b.attempt &&
    viewer.actor === b.viewer.actor && viewer.account === b.viewer.account && viewer.instance === b.viewer.instance &&
    viewer.grant === b.viewer.grant && viewer.grantRevision === b.viewer.grantRevision
}

/** Pin a synchronous local read to the selected viewer. Superseded references stay retired. */
export function selectActivity(slot: Slot, host: ActivityHost) {
  const { key, viewer, revision, attempt, signal, saved } = slot
  const fields = [key.project, key.repository, key.ticket, key.generation, viewer.actor, viewer.account, viewer.grant,
    viewer.grantRevision, ...(viewer.instance === undefined ? [] : [viewer.instance])]
  if (!attempt || !attempt.trim() || !Number.isSafeInteger(revision) || revision < 0 ||
      !fields.every(value => typeof value === 'string' && value.trim())) return
  const selection = Object.freeze({ key: Object.freeze({ ...key }), viewer: Object.freeze({ ...viewer }), revision, attempt })
  let retired = false
  const live = () => !retired && !signal.aborted && slot.saved === saved && (saved ? saved() : slot.current()) === true &&
    slot.signal === signal && !signal.aborted && same(selection, slot)
  function current() {
    try {
      if (live() && host.current(selection) === true && live()) return true
    } catch { /* A failed check retires the entire report. */ }
    retired = true
    return false
  }
  if (!current()) return
  try {
    const snapshot = host.read(selection)
    if (!snapshot || !same(selection, snapshot.selection)) return
    const report = structuredClone(snapshot.report)
    if (!Array.isArray(report?.operations) || !Array.isArray(report.unseen) || !current()) return
    for (const row of report.operations) Object.freeze(row)
    Object.freeze(report.operations)
    Object.freeze(report.unseen)
    Object.freeze(report)
    function inspect(index: number) {
      if (saved || !host.inspect || !Number.isSafeInteger(index) || report.operations[index]?.inspect !== true || !current()) return false
      host.inspect(selection, index)
      return true
    }
    return { report, current, inspect }
  } catch { return }
}

/** Install as the optional Build activity slot. Expand and inspect locally without polling or recording reads. */
export function ticketActivity(host: ActivityHost) {
  return (slot: TicketActivitySlot) => {
    const selected = selectActivity(slot, host)
    if (!selected) return
    const { root, signal } = slot
    const { report } = selected
    const details = node('details')
    const summary = node('summary')
    const status = node('span', 'ba-acceptance', 'Acceptance ' + report.acceptance)
    status.dataset.result = report.acceptance
    summary.append(node('strong', '', 'Activity'), node('span', 'ba-mode', report.mode),
      node('span', 'ba-summary', report.coverage + ' · ' + report.summary), status)
    const body = labelled(node('section', 'ba-body'), 'Operation history')
    body.tabIndex = 0
    body.append(node('p', 'ba-outcome', report.outcome),
      node('p', 'ba-counts', [report.mode, report.coverage, report.summary].join(' · ')))
    if (report.incomplete) body.append(node('p', 'ba-gap', 'Missing or incomplete observations'))
    const list = node('ol')
    const clear = () => { root.replaceChildren(); details.replaceChildren() }
    const current = () => root.contains(details) && selected.current()
    for (const [index, row] of report.operations.entries()) {
      const item = node('li')
      const step = node('div', 'ba-step')
      if (!slot.saved && row.inspect && host.inspect) {
        const open = button('ba-inspect', row.key, () => {
          if (!current()) return clear()
          try { if (!selected.inspect(index)) clear() }
          catch { clear() }
        })
        open.setAttribute('aria-label', 'Inspect workflow step for ' + row.key)
        step.append(open)
      } else step.append(node('strong', '', row.key))
      step.append(node('span', '', row.route), node('b', '', row.result))
      const time = node('time', '', row.when)
      time.dateTime = row.when
      item.append(time, step)
      if (row.detail) item.append(node('p', 'ba-detail', row.detail))
      list.append(item)
    }
    for (const key of report.unseen) list.append(node('li', 'ba-gap', key + ' · unobserved'))
    body.append(list, node('p', 'ba-charges', report.charges), node('p', '', report.cohort), node('p', '', report.comparison))
    details.append(summary, body)
    summary.addEventListener('click', event => {
      if (!current()) { event.preventDefault(); clear() }
    }, { signal })
    details.addEventListener('toggle', () => { if (!current()) clear() }, { signal })
    signal.addEventListener('abort', clear, { once: true })
    if (selected.current()) root.append(details)
  }
}
