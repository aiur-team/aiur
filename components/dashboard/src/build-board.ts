// Port of build-home/{kanban,cards}.js at be8676b3. See build.css for the original licenses.
import type { projectPlanning } from '../../build-activity-board/src/planning.ts'
import { button, labelled, node } from './build-dom.ts'
import { duration, meter, type reading } from './build-readings.ts'
import { icon } from './build-icons.ts'

/** @internal */
export type Projection = ReturnType<typeof projectPlanning>
/** @internal */
export type Board = Extract<Projection, { kind: 'ready' }> & {
  clipped?: { up: ReadonlySet<string>, down: ReadonlySet<string> }
}
/** @internal */
export type Ticket = Board['sections']['plan'][number]
/** @internal */
export type Open = (row: Ticket, origin: HTMLElement) => void
/** @internal */
export type Column = keyof Board['sections']
/** @internal */
export type Density = 'line' | 'full'
/** @internal */
export type Display = { columns: Set<Column>, density: Density, count: number }

/** @internal */
export const columns = [['nq','Backlog'], ['plan','To do'], ['now','In progress'], ['hist','Done']] as const
/** @internal */
export const step = 40

type Reading = ReturnType<typeof reading>
const date = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
/** @internal */
export const ticketKey = (row: Ticket) => JSON.stringify([row.id, row.identity.generation])

type LinkRow = Pick<Ticket,'id'|'deps'> & { identity: Pick<Ticket['identity'],'generation'> }

/** @internal Mark visible endpoints only. A hidden link does not change the owner's hold state. */
export function clippedLinks(rows: readonly LinkRow[], displayed: readonly LinkRow[]) {
  const generations = new Map(displayed.map(row=>[row.id,row.identity.generation]))
  const ids = new Set(rows.filter(row=>generations.get(row.id)===row.identity.generation).map(row=>row.id))
  const up = new Set<string>(), down = new Set<string>()
  for (const row of rows) {
    if (ids.has(row.id)) {
      if (row.deps.some(id=>!ids.has(id))) up.add(row.id)
    } else {
      for (const id of row.deps) if (ids.has(id)) down.add(id)
    }
  }
  return { up,down }
}

/** @internal Keep owner order and queue rank. Count dependencies only among the displayed tickets. */
export function subset(board: Board, groups: Set<string>[]) {
  const keep = (row: Ticket) => groups.every(group=>group.has(ticketKey(row)))
  const ids = new Set(Object.values(board.sections).flat().filter(keep).map(row=>row.id))
  const visible = (rows: Ticket[]) => rows.filter(keep).map(row=>({
    ...row, deps:row.deps.filter(id=>ids.has(id)),
  }))
  const { plan, nq, now, hist } = board.sections
  return { ...board, sections:{ plan:visible(plan), nq:visible(nq), now:visible(now), hist:visible(hist) } }
}

type Neighbor = LinkRow & Pick<Ticket,'title'|'lane'>

/** @internal Direct links use the filtered board. A number shared by two openings is ambiguous. */
export function ticketNeighbors(rows: readonly Neighbor[], selected: LinkRow, hue: (lane?:string)=>number,
  open: (id:string,generation:string)=>void) {
  const visible = new Map<string,Neighbor | undefined>()
  for (const row of rows) visible.set(row.id,visible.has(row.id) ? undefined : row)
  const source = visible.get(selected.id)
  if (!source || source.identity.generation !== selected.identity.generation) return { dependsOn:[], unblocks:[] }

  const link = ({ id, title, lane, identity:{generation} }: Neighbor) =>
    ({ id, title, hue:hue(lane), open:()=>open(id,generation) })
  const dependsOn = [], unblocks = []
  for (const id of new Set(source.deps)) {
    const other = visible.get(id)
    if (other && other !== source) dependsOn.push(link(other))
  }
  for (const other of visible.values()) {
    if (other && other !== source && other.deps.includes(source.id)) unblocks.push(link(other))
  }
  return { dependsOn, unblocks }
}

/** @internal Copy only visible causes for this ticket. The age belongs to the planning read. */
export function ticketPlan(ticket: Ticket, ageMs: number) {
  const rows: [string, string][] = []
  const add = (label: string, causes: Ticket['pauses']) => {
    const values = causes.map(({ reason, step }) => step ? reason + ' (' + step + ')' : reason)
    if (values.length) rows.push([label, values.join(' · ')])
  }
  add('Paused', ticket.pauses)
  add('Blocked', ticket.blockers)
  if (ticket.queueHeld) rows.push(['Queue','On hold'])
  if (ticket.dependency === 'outside') rows.push(['Dependency','Outside this view'])
  if (ticket.dependency === 'unmet') rows.push(['Dependency','Waiting for other work'])
  if (ticket.dependency === 'incomplete') rows.push(['Dependency','Unknown'])
  if (ticket.stalled) rows.push(['Progress','Stalled'])
  const snapshot = rows.length ? { ageMs, rows } : undefined
  return { qpos: ticket.qpos, wave: ticket.wave, snapshot }
}

function labels(row: Ticket) {
  const cues: string[] = []
  if (row.queueHeld) cues.push('Held')
  if (row.paused) cues.push('Paused')
  if (row.blocked) cues.push('Blocked')
  if (row.stalled) cues.push('Stalled')
  if (row.sec === 'plan' && row.qpos === null) cues.push('Unranked')
  return cues
}

function cue(label: string) {
  const el = node('span', 'bd-q', label)
  if (label === 'Held' || label === 'Paused') el.classList.add('held')
  if (label === 'Held') el.prepend(icon('lock'))
  if (label === 'Blocked') el.prepend(icon('hourglass'))
  return el
}

function status(row: Ticket, value?: Reading) {
  const line = node('div', 'bd-status')
  const append = (state: string, detail = '') => line.append(node('span', '', state), node('span', '', detail))
  if (row.sec === 'hist') {
    append(row.status === 'not_planned' ? 'Not planned' : 'Closed', row.end === undefined ? '' : date(row.end))
  } else if (row.sec === 'now') {
    const state = row.paused ? 'Paused' : 'Active'
    if (value) append(state,value.elapsed === undefined ? '' : duration(value.elapsed))
    else append(state,row.stalled ? 'No progress' : 'Progress unknown')
    if (value?.elapsed !== undefined) line.lastElementChild?.setAttribute('title','Time since start')
  } else if (row.sec === 'nq') append('Open · not queued')
  else {
    const order = row.qpos === null ? 'To do' : 'Q' + row.qpos
    const state = row.queueHeld ? 'held' : row.blocked ? 'blocked' : row.qpos === null ? 'unranked' : 'queued'
    append(order + ' · ' + state, row.dependency === 'outside' ? 'Outside this view' : '')
  }
  return line
}

/** @internal */
export function card(row: Ticket, density: Density, open?: Open, value?: Reading,
  compactProgress: 'meter' | 'label' = 'meter') {
  const el = node('div', 'bd-card ' + density + ' ' + row.sec)
  el.dataset.id = row.id
  el.dataset.focus = ticketKey(row)
  const mark = /^\d+$/.test(row.id) ? '#' + row.id : row.id
  const id = node('span', 'bd-id', mark)
  const inner = node('div', 'bd-in')
  const title = node('div', 'bd-title', row.title)
  const badges = labels(row)
  const line = status(row,value)
  const details = Array.from(line.children, child => child.textContent)
  const extra = badges.filter(badge => !details.includes(badge))
  const description = [mark, row.title, ...extra, ...details]
  if (value) description.push(value.percent+'%')
  inner.title = description.filter(Boolean).join(' · ')
  if (density === 'line') {
    inner.append(node('span', 'bd-dot'), id, title)
    if (badges.length) inner.append(cue(badges[0] + (badges.length > 1 ? ' +' + (badges.length - 1) : '')))
    if (value && compactProgress === 'meter') inner.append(meter(value))
  } else {
    const top = node('div', 'bd-top')
    const glyph = node('span', 'bd-ic')
    glyph.append(icon('ticket'))
    const points = node('span', 'bd-cx unk', '—')
    points.title = 'Complexity unknown'
    top.append(glyph, id, points)
    inner.append(top, title)
    if (extra.length) {
      const cues = node('div', 'bd-cues')
      cues.append(...extra.map(cue))
      inner.append(cues)
    }
    if (value) inner.append(meter(value))
    inner.append(line)
  }
  el.append(inner)
  if (open) {
    labelled(el, inner.title, 'button')
    el.tabIndex = 0
    el.addEventListener('click', () => open(row, el))
    el.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      open(row, el)
    })
  }
  return el
}

/** Keep BO-40's unfiltered queue rank. BO-58 supplies both the section and order. */
/** @internal */
export function kanban(board: Board, display: Display, more: () => void, open?: Open, read?: (row: Ticket) => Reading) {
  const grid = labelled(node('div', 'kb'), 'Kanban board', 'region')
  for (const [key, label] of columns) {
    if (!display.columns.has(key)) continue
    const all = board.sections[key], count = all.length
    const shown = key === 'hist' ? all.slice(0, display.count) : all
    const section = labelled(node('section', 'kb-col'), label + ', ' + count + (count === 1 ? ' ticket' : ' tickets'))
    section.dataset.col = key
    const heading = node('h3', 'kb-h', label)
    heading.append(node('em', '', count.toLocaleString()))
    section.append(heading)
    for (const row of shown) section.append(card(row,display.density,open,key === 'now' ? read?.(row) : undefined))
    if (!count) section.append(node('div', 'kb-empty', 'No tickets'))
    if (count > shown.length) {
      const next = button('lr-more kb-more', 'Show ' + Math.min(step, count - shown.length) + ' more', more)
      next.dataset.focus = 'more'
      section.append(next)
    }
    grid.append(section)
  }
  return grid
}
