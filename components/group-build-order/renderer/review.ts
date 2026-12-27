// Adapted from aiur-build-order/src/review.js at be8676b3. See review.css for the MIT notice.
import { diagram } from './review-graph.ts'

/** Visible members of one authorized projectScope, annotated only with matching board data. */
export type OrderReview = {
  repository: string
  revision: string
  feature: string
  complete: boolean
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

function header(order: OrderReview) {
  const title = order.tickets.find(ticket=>ticket.id===order.feature)?.title
  const head = node('header','header')
  const meta = node('p','meta')
  for (const text of [order.revision,order.repository,order.tickets.length+' tickets']) {
    meta.append(node('span','',text))
  }
  head.append(node('p','kicker','Build order review'),node('h2','title',title ?? 'Visible tickets'),meta)
  return head
}

function summary(order: OrderReview) {
  const el = section('summary','progress')
  const bar = unknown()
  const list = node('ul','counts')
  const total = order.tickets.length
  const closed = order.tickets.filter(t=>t.state==='closed' || t.state==='not_planned').length
  for (const [value,name] of [['—','complete'],[String(closed),'closed'],[String(total-closed),'open'],
      ['—','failed'],[String(total),'visible'],['—','critical path']]) {
    const item = node('li')
    item.append(node('b','',value),node('span','',name))
    list.append(item)
  }
  el.append(bar,list,node('p','note','Progress unavailable. Closure alone does not confirm a merge.'))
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

function lanes(order: OrderReview) {
  const el = section('cards','lanes','Lanes')
  const list = node('ul','card-list')
  const groups = new Map<string,number>()
  for (const row of order.tickets) {
    const lane = row.lane ?? 'Unsorted'
    groups.set(lane,(groups.get(lane) ?? 0)+1)
  }
  for (const [name,count] of groups) {
    const item = node('li','card')
    item.append(node('span','card-label',name),unknown(),
      node('span','card-count',count+(count===1?' ticket':' tickets')))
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
  review.append(header(order))
  if (!order.complete) {
    const notice = node('div','banner','Showing only visible tickets. Some related work is outside this view.')
    notice.role = 'status'
    review.append(notice)
  }
  review.append(summary(order),lanes(order),waves(order))
  const critical = section('critical','critical-path','Critical path')
  critical.append(node('p','note','Timing unavailable.'))
  review.append(critical,table(order,open))
  const graph = node('div','graph-wrap')
  if (order.tickets.length) graph.append(diagram(order,open))
  root.replaceChildren(review,graph)
}
