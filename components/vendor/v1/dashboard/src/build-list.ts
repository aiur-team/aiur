// Port of build-home/{list,tools}.js at be8676b3. See build-list.css for the original licenses.
import type { BuildView } from './build.ts'
import type { Ticket } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import { agentTags, day, meter, reading, type RunReads } from './build-readings.ts'

type Group = 'tickets' | 'lanes' | 'features' | 'priority'
const modes = [['tickets','Tickets','ticket'],['features','Features','feature'],
  ['lanes','Lanes','layers'],['priority','Priority','list']] as const
const sections = [['now','Live'],['plan','Planned'],['nq','Not queued'],['hist','History']] as const
const columns = [['c-id','Ticket'],['c-tt','Title'],['c-ep','Lane'],['c-st','State'],
  ['c-ag','Agent'],['c-pg','Progress'],['c-dp','Deps']] as const
const muted = (value: string) => node('span','lr-mu',value)

function header(css: string, fields: readonly (readonly [string,string])[]) {
  const head = node('div','lr lr-h ' + css)
  head.role = 'row'
  for (const [key,label] of fields) {
    const cell = node('span',key,label)
    cell.role = 'columnheader'
    head.append(cell)
  }
  return head
}

function cell(css: string, ...children: (HTMLElement|string)[]) {
  const el = node('span',css)
  el.role = 'cell'
  el.append(...children)
  return el
}

function choose(row: HTMLElement, run: () => void) {
  row.tabIndex = 0
  row.addEventListener('click',run)
  row.addEventListener('keydown',event => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    run()
  })
}

function status(ticket: Ticket, agent?: string) {
  if (ticket.sec === 'hist') return ticket.status === 'not_planned' ? ['np','Not planned'] : ['closed','Closed']
  if (ticket.paused) return ['unknown','Paused']
  if (ticket.queueHeld) return ['held','Held']
  if (ticket.blocked) return ['blocked','Blocked']
  if (ticket.stalled) return ['blocked','Stalled']
  if (ticket.sec === 'now') {
    if (!agent) return ['unknown','Unknown']
    return [agent === 'Running' ? 'active' : 'waiting', agent]
  }
  if (ticket.sec === 'nq') return ['open','Not queued']
  return ['queued',ticket.qpos === null ? 'Unranked' : 'Queued']
}

function progress(view: BuildView, ticket: Ticket, runs?: RunReads) {
  if (ticket.sec === 'plan') {
    const rank = ticket.qpos === null ? 'Unranked' : 'Q' + ticket.qpos
    return muted(rank + ' · W' + (ticket.wave ?? '?') + ' · —')
  }
  if (ticket.sec === 'hist') return muted(day(ticket.end) + ' · —')
  if (ticket.sec === 'nq') return muted('— pts')
  const value = reading(view,ticket,runs)
  return value ? meter(value) : muted('—')
}

function dependencies(ticket: Ticket, below: number) {
  const above = ticket.deps.length
  const outside = ticket.dependency === 'outside' || ticket.dependency === 'incomplete'
  const label = [above && '↑' + above,below && '↓' + below,outside && '…'].filter(Boolean).join(' ')
  const info = above + ' visible dependencies · unblocks ' + below + ' visible' + (outside ? ' · incomplete' : '')
  const el = labelled(cell('c-dp',label),info)
  el.title = info
  return el
}

function entry(view: BuildView, ticket: Ticket, below: number, runs?: RunReads) {
  const mark = /^\d+$/.test(ticket.id) ? '#' + ticket.id : ticket.id
  const { Agent, Model, phase } = ticket.sec === 'now' ? agentTags(view,ticket,runs) : {}
  const [kind,text] = status(ticket,Agent)
  const model = Agent ? Model || 'Model unknown' : ''
  const agent = cell('c-ag',muted(model || '—'))
  if (model) agent.title = model
  const state = node('span','lst st-' + kind,text)
  state.prepend(node('u'))
  const worker = ticket.paused && phase ? 'Worker ' + phase : ''
  const stateCell = cell('c-st',state)
  if (worker) stateCell.append(node('span','lst-worker',worker))
  const glyph = node('span','lr-ep' + (ticket.lane ? '' : ' un'))
  glyph.append(icon(ticket.lane ? 'ticket' : 'unsorted'))
  const value = progress(view,ticket,runs)
  const label = [mark,ticket.title,text,worker,model,value.textContent].filter(Boolean).join(' · ')
  const row = labelled(node('div','lr ' + ticket.sec),label,'row')
  row.style.setProperty('--h',String(view.hue(ticket.lane)))
  row.dataset.id = ticket.id
  row.dataset.focus = JSON.stringify([ticket.id,ticket.identity.generation])
  row.append(cell('c-id',glyph,node('span','',mark)),cell('c-tt',ticket.title),
    cell('c-ep',ticket.lane ?? 'Unsorted'),stateCell,agent,
    cell('c-pg',value),dependencies(ticket,below))
  if (view.interactive) choose(row,() => view.open(ticket.id,ticket.identity.generation,row))
  return { row,text }
}

function liveSummary(counts: Map<string,number>) {
  const states = ['Running','Waiting','Paused','Held','Blocked','Stalled','Unknown']
  return states.filter(state=>state === 'Running' || counts.has(state)).map(state=>{
    const label = state === 'Unknown' ? 'state unknown' : state.toLowerCase()
    return (counts.get(state) ?? 0) + ' ' + label
  }).join(' · ')
}

function tickets(view: BuildView, all: Ticket[], runs?: RunReads) {
  const children = new Map<string,number>()
  for (const row of all) for (const id of row.deps) children.set(id,(children.get(id) ?? 0)+1)
  const table = labelled(node('div','bd-list'),'Tickets','table')
  table.append(header('',columns))
  for (const [key,title] of sections) {
    const rows = view.board.sections[key]
    if (!rows.length) continue
    const section = node('div',key === 'now' ? 'lr-live' : '')
    section.role = 'rowgroup'
    const h = node('div','lh')
    h.dataset.sec = key
    h.role = 'row'
    const label = node('b','',title)
    if (key === 'now') label.prepend(node('i','lh-live'))
    section.append(h)
    const counts = new Map<string,number>()
    for (const ticket of rows) {
      const {row,text} = entry(view,ticket,children.get(ticket.id) ?? 0,runs)
      section.append(row)
      if (key === 'now') counts.set(text,(counts.get(text) ?? 0)+1)
    }
    const notes = { plan:'to do · unranked last', nq:'open', hist:'loaded · newest first' }
    const summary = key === 'now' ? liveSummary(counts) : rows.length + ' ' + notes[key]
    h.append(label,node('em','',summary))
    if (key === 'now') h.title = summary
    table.append(section)
  }
  return table
}

function groups(view: BuildView, all: Ticket[], mode: 'lanes' | 'features', back: () => void) {
  const lane = mode === 'lanes', key = lane ? 'lane' : 'feature'
  const grid = lane ? 'ln-grid' : 'fp-grid'
  const table = labelled(node('div','bd-list ' + (lane ? 'epic-list' : 'feature-list')),
    lane ? 'Visible lanes' : 'Visible features','table')
  table.append(header(grid,lane
    ? [['ep-name','Lane'],['ep-meter','Progress'],['ep-left','Remaining'],['ep-count','Closed']]
    : [['fp-name','Feature'],['fp-pg','Progress'],['fp-count','Closed'],['fp-left','Remaining']]))
  const counts = new Map<string,{ closed: number, total: number }>()
  for (const ticket of all) {
    const name = ticket[key]
    if (!name) continue
    const count = counts.get(name) ?? { closed:0,total:0 }
    count.total++
    if (ticket.sec === 'hist') count.closed++
    counts.set(name,count)
  }
  const list = [...counts].sort((a,b) => b[1].total-b[1].closed-(a[1].total-a[1].closed) || a[0].localeCompare(b[0]))
  for (const [name,{ closed,total }] of list) {
    const label = lane ? name : '#' + name
    const info = closed + ' of ' + total + ' closed'
    const row = labelled(node('div','lr ' + grid + (lane ? ' ep-row' : ' fp-row fp-go')),label + ', ' + info,'row')
    row.dataset[key] = name
    row.dataset.focus = JSON.stringify([mode,name])
    const bar = labelled(node('span','fp-bar' + (closed === total ? ' done' : '')),info,'img')
    const fill = node('i')
    fill.style.width = 100 * closed / total + '%'
    bar.append(fill)
    const left = String(total-closed), ratio = closed + ' / ' + total
    if (lane) row.append(cell('ep-name',node('b','',label)),cell('ep-meter',bar),
      cell('ep-left',left),cell('ep-count',ratio + ' · ' + Math.floor(100*closed/total) + '%'))
    else row.append(cell('fp-name',label),cell('fp-pg',bar),cell('fp-count',ratio),cell('fp-left',left))
    choose(row,() => {
      if (!view.current()) return
      back()
      view.filter(key,name)
    })
    table.append(row)
  }
  const caption = node('div','lr-cap')
  caption.role = 'row'
  caption.append(cell('',list.length ? 'Visible tickets · includes closures without a merge' : 'No matching groups'))
  table.append(caption)
  return table
}

function choices(view: BuildView, mode: Group, select: (next: Group) => void, priority: boolean) {
  const wrap = node('span','bd-list-group')
  const group = labelled(node('div','bd-seg bd-list-shows'),'List shows','group')
  wrap.append(node('span','bd-list-label','List shows'),group)
  for (const [id,label,name] of modes) {
    const run = id === 'priority' && !priority ? undefined : () => view.change(() => select(id),'list:' + id)
    const el = labelled(button(mode === id ? 'on' : '','',run),label)
    el.title = run ? label : 'Build queue unavailable'
    el.dataset.list = id
    el.dataset.focus = 'list:' + id
    el.setAttribute('aria-pressed',String(id === mode))
    el.append(icon(name),node('span','',label))
    group.append(el)
  }
  view.toolbar?.left.append(wrap)
}

/** Install the grouped list. Pass buildPriority as the optional second slot for queue reads and authorized moves. */
export function buildList(runs?: RunReads, priority?: (view: BuildView) => void) {
  const selected = new WeakMap<AbortSignal,Group>()
  return (view: BuildView) => {
    if (!view.current()) return
    const restore = view.presentation?.restore
    if (restore) {
      const mode = modes.find(([id])=>id===restore.list && (id!=='priority' || priority))
      selected.set(view.lifetime,mode?.[0] ?? 'tickets')
    }
    const mode = selected.get(view.lifetime) ?? 'tickets'
    view.presentation?.save({list:mode})
    const select = (next: Group) => selected.set(view.lifetime,next)
    const all = Object.values(view.board.sections).flat()
    choices(view,mode,select,!!priority)
    if (mode === 'priority') return priority?.(view)
    const content = mode === 'tickets' ? tickets(view,all,runs) : groups(view,all,mode,() => select('tickets'))
    if (!view.current()) return
    view.root.append(all.length ? content : node('p','kb-unavailable','No matching tickets'))
  }
}
