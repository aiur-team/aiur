// Adapted from V0 build-home/{band,agents,tools}.js at be8676b3. See build-fleet.css.
import { card, type Ticket } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import { count, label, panel, type Reader, type Saved } from './build-panel.ts'
import { reading, meter, type RunReads } from './build-readings.ts'
import type { BuildView } from './build.ts'

type Source = { project: string, gateway: string }
type Assignment = {
  ticket: string, generation: string, work: string, attempt: string, gateway: string, run: string
}
type Row = {
  project: string, work: string, activity: { kind: 'running' | 'waiting' | 'pending' | 'complete' }
  source: { connected: boolean, fresh: boolean, observedMs: number, gateway: string }
  children: readonly { gateway: string, attempt: string, role: string, observedMs: number, stopAckMs: number | null }[]
  conflictingChildren: readonly string[]
}

/**
 * Saved visible Fleet View fields and independently pinned current assignments. Use display-safe
 * gateway and role labels. Omit claims, grant internals, account details and wait text.
 */
export type FleetSample = Saved & {
  asOfMs: number, staleMs: number, partial: boolean
  sources: readonly Source[], missing: readonly Source[], rows: readonly Row[], assignments: readonly Assignment[]
}

type State = 'running' | 'waiting' | 'paused' | 'stalled'
type Worker = { ticket: Ticket, assignment: Assignment, role: string, state: State }
const states: State[] = ['running','waiting','paused','stalled']

function inspect(view: BuildView, data: FleetSample) {
  const { project } = view.stamp
  if (!count(data.asOfMs) || data.asOfMs > view.asOfMs || !count(data.staleMs) ||
      typeof data.partial !== 'boolean' || !data.sources.length ||
      [...data.sources,...data.missing].some(s => s.project !== project || !label(s.gateway)) ||
      data.rows.some(r => r.project !== project)) throw Error('Invalid fleet scope')
  const all = new Set(data.sources.map(s => s.gateway))
  const missing = new Set(data.missing.map(s => s.gateway))
  if (all.size !== data.sources.length || [...missing].some(id => !all.has(id))) throw Error('Invalid gateway')
  const recent = (t: number) => count(t) && t <= data.asOfMs && view.stamp.expiresAtMs - 1 - t <= data.staleMs
  if (!recent(data.asOfMs)) throw Error('Outdated fleet')
  const workers: Worker[] = []
  const rows = Map.groupBy(data.rows, r => r.work)
  const byAttempt = Map.groupBy(data.assignments, a => a.attempt)
  const visible = new Map(view.board.sections.now.map(ticket => [ticket.id,ticket]))
  for (const assignment of data.assignments) {
    const { ticket:id, generation, gateway, work, attempt, run } = assignment
    const ticket = visible.get(id)
    if (!ticket || ticket.identity.generation !== generation || ![attempt,run,work].every(label) ||
        !all.has(gateway) || missing.has(gateway) || byAttempt.get(attempt)?.length !== 1) continue
    const reports = rows.get(work)
    if (reports?.length !== 1) continue
    const { activity, source, children, conflictingChildren } = reports[0]
    if (source.gateway !== gateway || source.connected !== true || source.fresh !== true ||
        !recent(source.observedMs) || conflictingChildren.includes(attempt) ||
        (activity.kind !== 'running' && activity.kind !== 'waiting')) continue
    const matches = children.filter(child => child.attempt === attempt)
    const child = matches[0]
    if (matches.length !== 1 || child.gateway !== gateway || !label(child.role) ||
        child.stopAckMs !== null || !recent(child.observedMs)) continue
    const state = ticket.paused ? 'paused' : ticket.stalled ? 'stalled' : activity.kind
    workers.push({ ticket, assignment, state, role:child.role })
  }
  return { workers, total:all.size, missing:missing.size, partial:data.partial || missing.size > 0 }
}

function tile(view: BuildView, worker: Worker, runs?: RunReads) {
  const { ticket, assignment, role, state } = worker
  const open = view.interactive ? (row: Ticket, origin: HTMLElement) => {
    if (view.current()) view.open(row.id,row.identity.generation,origin)
  } : undefined
  const el = card(ticket,'full',open)
  el.dataset.state = state
  el.dataset.focus = 'worker:' + ticket.id
  el.classList.add(state === 'running' ? 'ag-active' : state === 'stalled' ? 'ag-stuck' : 'ag-idle')
  el.style.setProperty('--h', String(view.hue(ticket.lane)))
  const heading = el.querySelector('.bd-top')!
  heading.querySelector('.bd-cx')?.remove()
  heading.append(node('span','bd-operator',role+' · '+assignment.gateway))
  const progress = reading(view,ticket,runs && {
    pin(identity) {
      const current = runs.pin(identity)
      return current?.attempt === assignment.attempt && current.run === assignment.run ? current : null
    },
    read: key => runs.read(key),
  })
  const badges = el.querySelector('.bd-cues')
  if (badges?.textContent?.toLowerCase() === state) badges.remove()
  const status = el.querySelector('.bd-status')!
  status.replaceChildren(node('span','',state))
  if (progress) status.append(meter(progress))
  const title = [role,assignment.gateway,'#'+ticket.id,ticket.title,state,progress && progress.percent+'%'].filter(Boolean)
  el.title = title.join(' · ')
  el.querySelector('.bd-in')?.removeAttribute('title')
  if (open) labelled(el,el.title)
  return el
}

function fallback() {
  const area = labelled(node('section','bd-fleet'),'Live agents')
  area.append(node('span','bd-now-empty','Agent states unavailable'))
  return area
}

function strip(view: BuildView, data: FleetSample, runs: RunReads | undefined, settings: { minimized: boolean }) {
  const { workers, partial } = inspect(view,data)
  const area = labelled(node('section','bd-fleet'),'Live agents')
  const head = node('div','bd-now-h'), title = node('b','','Live agents')
  const clock = node('time','',new Date(data.asOfMs).toLocaleTimeString(undefined,{ hour:'2-digit',minute:'2-digit' }))
  clock.title = 'Fleet snapshot time'
  const list = node('div','bd-workers')
  const tiles = workers.map(worker => tile(view,worker,runs))
  list.append(...tiles)
  if (!tiles.length) list.append(node('div','bd-now-empty',
    partial || view.board.sections.now.length ? 'Agent states unavailable' : 'No visible agents'))
  const counts = node('span','bd-now-st')
  let filter: State | undefined
  const buttons = new Map<State,HTMLButtonElement>()
  function update() {
    list.hidden = settings.minimized
    toggle.setAttribute('aria-expanded',String(!settings.minimized))
    toggle.title = settings.minimized ? 'Show live agents' : 'Minimize live agents'
    labelled(toggle,toggle.title)
    for (const [value,control] of buttons) control.setAttribute('aria-pressed',String(value === filter))
    for (const el of tiles) el.hidden = !!filter && filter !== el.dataset.state
  }
  for (const state of states) {
    const n = workers.filter(worker => worker.state === state).length
    if (!n) continue
    const control = button(state,n+' '+state,() => {
      if (!view.current()) return
      filter = filter === state ? undefined : state
      settings.minimized = false
      update()
    })
    control.prepend(node('i'))
    buttons.set(state,control)
    counts.append(control)
  }
  const toggle = button('bd-now-min','',() => {
    if (!view.current()) return
    settings.minimized = !settings.minimized
    update()
  })
  toggle.append(icon('chev'))
  head.append(title,clock,counts,toggle)
  area.append(head,list)
  update()
  return area
}

function status(view: BuildView, data: FleetSample) {
  const { total, missing, partial } = inspect(view,data)
  const area = node('div','bd-gateways'+(partial?' off':''))
  area.setAttribute('role','status')
  const label = total + (total===1?' gateway':' gateways')
  const warning = missing ? ' · '+missing+' unavailable' : partial ? ' · partial report' : ''
  area.append(node('i'),node('span','',label+warning))
  return area
}

/** The workers and gateway status slots share one scoped Fleet View read per Build render. Neither starts a run. */
export function buildFleet(read: Reader<FleetSample | 'unavailable' | 'invalid-scope' | 'denied'>, runs?: RunReads) {
  const slot = panel(read)
  const settings = new WeakMap<AbortSignal,{ minimized: boolean }>()
  return {
    workers: slot((view, data) => {
      const state = settings.get(view.lifetime) ?? { minimized:false }
      settings.set(view.lifetime,state)
      return strip(view, data, runs, state)
    },fallback),
    status: slot(status, () => node('div','bd-gateways off','Gateway status unavailable')),
  }
}
