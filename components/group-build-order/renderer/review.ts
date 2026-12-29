// Adapted from aiur-build-order/src/review.js at be8676b3. See review.css for the MIT notice.
import { diagram } from './review-graph.ts'

/** Visible members of one authorized projectScope, annotated only with matching board data. */
export type OrderReview = {
  repository: string
  revision: string
  feature: string
  complete: boolean
  /** Optional issue outcomes for this revision. Count only visible members. Never infer delivery from closure. */
  issues?: {
    title: string, repository: string, revision: string
    rows: readonly { id: string, generation: string, done: boolean }[]
  }
  tickets: readonly {
    id: string, generation: string, title: string, lane?: string, wave?: number,
    state: 'held' | 'blocked' | 'paused' | 'active' | 'queued' | 'unranked' | 'open' | 'closed' | 'not_planned'
    progress?: number
  }[]
  links: readonly { from: string, to: string, kind: 'depends_on' | 'serializes_with' }[]
}
type Ticket = OrderReview['tickets'][number]
type Open = (ticket: Ticket, origin: HTMLElement) => void

function node<K extends keyof HTMLElementTagNameMap>(tag: K, css = '', label?: string) {
  const el = document.createElement(tag)
  if (css) el.className = 'aiur-bo-' + css
  if (label !== undefined) el.textContent = label
  return el
}

function section(css: string, name: string, title?: string) {
  const el = node('section',css)
  el.dataset.section = name
  if (title) el.append(node('h3','',title))
  return el
}

type Totals = { done: number, total: number }

// Count a completion only when it belongs to this exact visible issue incarnation.
function issueProgress(order: OrderReview) {
  const facts = order.issues
  if (!facts || !Array.isArray(facts.rows) || typeof facts.title !== 'string' ||
      facts.repository !== order.repository || facts.revision !== order.revision || !order.tickets.length) return
  const members = new Map(order.tickets.map(ticket => [ticket.id,ticket]))
  if (members.size !== order.tickets.length) return
  const seen = new Set<string>()
  const lanes = new Map<string,Totals>()
  const total = { done:0, total:order.tickets.length }
  for (const fact of facts.rows) {
    if (!fact || typeof fact !== 'object') return
    const { id,generation,done } = fact
    const ticket = members.get(id)
    if (!ticket) continue
    if (seen.has(id) || generation !== ticket.generation || typeof done !== 'boolean' ||
        (done && ticket.state !== 'closed')) return
    seen.add(id)
    const lane = ticket.lane ?? 'Unsorted'
    const counts = lanes.get(lane) ?? { done:0, total:0 }
    counts.total++
    if (done) { total.done++; counts.done++ }
    lanes.set(lane,counts)
  }
  if (seen.size !== members.size) return
  const sameCollection = order.complete && facts.rows.length === seen.size
  const title = sameCollection && facts.title.trim() ? facts.title.trim() : 'Visible tickets'
  return { title, total, lanes }
}

function issueBar({ done, total }: Totals) {
  const bar = node('div','bar')
  bar.role = 'img'
  bar.setAttribute('aria-label',done+' of '+total+(total === 1 ? ' ticket' : ' tickets')+' complete')
  bar.style.setProperty('--bo-pct',100 * done / total + '%')
  bar.append(node('span'))
  return bar
}

function header(order: OrderReview, name?: string) {
  const title = name || order.tickets.find(ticket=>ticket.id===order.feature)?.title
  const head = node('header','header')
  const meta = node('p','meta')
  for (const text of [order.revision,order.repository,order.tickets.length+' tickets']) {
    meta.append(node('span','',text))
  }
  head.append(node('p','kicker','Build order review'),node('h2','title',title ?? 'Visible tickets'),meta)
  return head
}

function summary(order: OrderReview, totals?: Totals) {
  const el = section('summary','progress')
  const bar = totals ? issueBar(totals) : unknown()
  const list = node('ul','counts')
  const total = order.tickets.length
  const closed = order.tickets.filter(t=>t.state==='closed' || t.state==='not_planned').length
  const counts = totals
    ? [[String(totals.done),'complete'],[String(total-closed),'open'],[String(total),'visible']]
    : [['—','complete'],[String(closed),'closed'],[String(total-closed),'open'],
       ['—','failed'],[String(total),'visible'],['—','critical path']]
  if (totals && closed > totals.done) counts.push([String(closed - totals.done),'other closures'])
  for (const [value,name] of counts) {
    const item = node('li')
    item.append(node('b','',value),node('span','',name))
    list.append(item)
  }
  el.append(bar,list,node('p','note',totals ? 'Issue completion only. Check each change for delivery evidence.' :
    'Progress unavailable. Closure alone does not confirm a merge.'))
  return el
}

function unknown() {
  const bar = node('div','bar')
  bar.dataset.unknown = 'true'
  bar.role = 'img'
  bar.setAttribute('aria-label','Progress unknown')
  bar.append(node('span','bar-unknown'))
  return bar
}

function lanes(order: OrderReview, totals?: Map<string,Totals>) {
  const el = section('cards','lanes','Lanes')
  const list = node('ul','card-list')
  const groups = new Map<string,number>()
  for (const row of order.tickets) {
    const lane = row.lane ?? 'Unsorted'
    groups.set(lane,(groups.get(lane) ?? 0)+1)
  }
  for (const [name,count] of groups) {
    const item = node('li','card')
    const outcome = totals?.get(name)
    const caption = outcome ? outcome.done+' / '+count : count+(count===1?' ticket':' tickets')
    item.append(node('span','card-label',name),outcome ? issueBar(outcome) : unknown(),
      node('span','card-count',caption))
    list.append(item)
  }
  el.append(list)
  return el
}

function waves(order: OrderReview) {
  const el = section('waves','waves','Waves')
  const group = new Map<number,Ticket[]>()
  for (const ticket of order.tickets) {
    const wave = ticket.wave
    if (wave === undefined) continue
    if (!group.has(wave)) group.set(wave,[])
    group.get(wave)!.push(ticket)
  }
  if (!group.size) el.append(node('p','note','Waves unavailable for this scope.'))
  const list = node('ol','wave-list')
  for (const [key,items] of [...group].sort(([a],[b])=>a-b)) {
    const row = node('li','wave')
    const heading = node('h4')
    heading.append(node('span','wave-title','Wave '+key),node('span','count',String(items.length)))
    const tickets = node('ul')
    for (const ticket of items) tickets.append(node('li','','#'+ticket.id+' '+ticket.title))
    row.append(heading,tickets)
    row.dataset.wave = String(key)
    list.append(row)
  }
  el.append(list)
  return el
}

function headline(ticket: Ticket, open?: Open) {
  const cell = node('td')
  if (!open) cell.textContent = ticket.title
  else {
    const action = node('button','open',ticket.title)
    action.type = 'button'
    action.dataset.id = ticket.id
    action.dataset.focus = JSON.stringify([ticket.id,ticket.generation])
    action.addEventListener('click',()=>open(ticket,action))
    cell.append(action)
  }
  return cell
}

function table(order: OrderReview, open?: Open) {
  const el = section('tickets','tickets','Tickets')
  const wrap = node('div','table-wrap'), grid = node('table','table')
  const head = node('thead'), labels = node('tr'), body = node('tbody')
  for (const name of ['Ticket','Title','Lane','Wave','Status','Progress','Relations']) {
    labels.append(node('th','',name))
  }
  head.append(labels)
  grid.append(head,body)
  const related = new Map<string,string[]>()
  const ids = new Set(order.tickets.map(t=>t.id))
  for (const { from,to,kind } of order.links) {
    if (!ids.has(from) || !ids.has(to)) continue
    if (!related.has(from)) related.set(from,[])
    related.get(from)!.push((kind==='depends_on'?'Depends on #':'Serializes with #')+to)
  }
  for (const ticket of order.tickets) {
    const row = node('tr')
    row.dataset.ticket = ticket.id
    const state = node('td')
    state.append(node('span','state',ticket.state.replaceAll('_',' ')))
    row.append(node('td','','#'+ticket.id),headline(ticket,open),node('td','',ticket.lane ?? '—'),
      node('td','',String(ticket.wave ?? '—')),state,node('td','',ticket.progress===undefined?'—':ticket.progress+'%'),
      node('td','',related.get(ticket.id)?.join(' · ') ?? '—'))
    body.append(row)
  }
  wrap.role = 'region'
  wrap.setAttribute('aria-label','Visible tickets')
  wrap.append(grid)
  el.append(wrap)
  return el
}

/** Render a held order without fetching its catalog, resolving URLs or calculating permission to start work. */
export function reviewOrder(root: HTMLElement, order: OrderReview, open?: Open) {
  const review = node('article')
  review.className = 'aiur-bo aiur-bo--review'
  review.dataset.status = order.complete ? 'known' : 'unknown'
  const progress = issueProgress(order)
  review.append(header(order,progress?.title))
  if (!order.complete) {
    const notice = node('div','banner','Showing only visible tickets. Some related work is outside this view.')
    notice.role = 'status'
    review.append(notice)
  }
  const graph = node('div','graph-wrap')
  if (order.tickets.length) graph.append(diagram(order,open))
  review.append(summary(order,progress?.total))
  if (progress) {
    graph.setAttribute('aria-label','Ticket dependencies')
    graph.role = 'region'
    review.append(graph,lanes(order,progress.lanes))
  } else {
    review.append(lanes(order),waves(order))
    const critical = section('critical','critical-path','Critical path')
    critical.append(node('p','note','Timing unavailable.'))
    review.append(critical)
  }
  review.append(table(order,open))
  if (progress) root.replaceChildren(review)
  else root.replaceChildren(review,graph)
}
