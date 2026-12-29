// Adapted from aiur-build-order/src/graph.js at be8676b3. See review.css for the MIT notice.
import type { OrderReview } from './review.ts'

type Ticket = OrderReview['tickets'][number]
type Position = { x: number, y: number }
type Open = (ticket: Ticket, origin: HTMLElement) => void
const width = 176, height = 54, columnGap = 36, stackGap = 12, rowGap = 26, pad = 24, label = 112

function svg<K extends keyof SVGElementTagNameMap>(tag: K, css: string, attributes: Record<string,string|number> = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg',tag)
  el.setAttribute('class','aiur-bo-' + css)
  for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,String(value))
  return el
}

function text(css: string, x: number, y: number, value: string) {
  const el = svg('text',css,{ x,y })
  el.textContent = value
  return el
}

const truncate = (s: string, n: number) => s.length > n ? s.slice(0,n-1)+'…' : s

function node(ticket: Ticket, { x,y }: Position) {
  const el = svg('g','graph-node',{ transform:'translate('+x+' '+y+')' })
  el.dataset.ticket = ticket.id
  el.dataset.status = ticket.state
  const meta = (ticket.lane ?? '—') + ' · w' + (ticket.wave ?? '?')
  el.append(svg('rect','node-box',{ width,height,rx:9 }),
    text('node-id',12,19,'#'+truncate(ticket.id,16)),
    text('node-title',12,35,truncate(ticket.title,24)),
    text('node-meta',12,47,truncate(meta,16)))
  if (ticket.progress !== undefined) el.append(text('node-percent',133,47,ticket.progress+'%'))
  return el
}

function edge(a: Position, b: Position, kind: OrderReview['links'][number]['kind']) {
  const same = a.x === b.x
  const direction = b.x > a.x ? 1 : -1
  const x1 = a.x + (direction > 0 ? width : 0), y1 = a.y + height/2
  const x2 = b.x + (direction > 0 || same ? 0 : width), y2 = b.y + height/2
  const bend = Math.max(28,Math.abs(x2-x1)/2)*direction
  const path = 'M'+x1+' '+y1+' C'+(x1+bend)+' '+y1+' '+(same?x2+bend:x2-bend)+' '+y2+' '+x2+' '+y2
  const head = x2-9*(same?1:direction)
  const g = svg('g','graph-edge')
  g.dataset.edge = kind
  g.append(svg('path','edge aiur-bo-edge--'+kind,{ d:path }),
    svg('path','edge-head aiur-bo-edge--'+kind,{d:'M'+head+' '+(y2-5)+' L'+x2+' '+y2+' L'+head+' '+(y2+5)+' z'}))
  return g
}

function chart(tickets: readonly Ticket[]) {
  const waves = [...new Set(tickets.map(t=>t.wave))].sort((a,b)=>(a??Infinity)-(b??Infinity))
  const columns = new Map(waves.map((wave,i)=>[wave,pad+label+i*(width+columnGap)]))
  const rows = new Map<string|undefined,Map<number|undefined,Ticket[]>>()
  for (const ticket of tickets) {
    if (!rows.has(ticket.lane)) rows.set(ticket.lane,new Map())
    const cells = rows.get(ticket.lane)!
    if (!cells.has(ticket.wave)) cells.set(ticket.wave,[])
    cells.get(ticket.wave)!.push(ticket)
  }
  const positions = new Map<string,Position>(), labels: SVGTextElement[] = []
  for (const [wave,x] of columns) {
    labels.push(text('graph-wave-label',x,pad+10,wave===undefined?'Unscheduled':'Wave '+wave))
  }
  let y = pad+26
  for (const [lane,cells] of rows) {
    let bottom = y
    labels.push(text('graph-lane-label',pad,y+18,truncate(lane ?? 'Unsorted',13)))
    for (const [wave,stack] of cells) {
      const x = columns.get(wave)!
      stack.forEach((ticket,i)=>positions.set(ticket.id,{ x,y:y+i*(height+stackGap) }))
      bottom = Math.max(bottom,y+stack.length*(height+stackGap)-stackGap)
    }
    y = bottom+rowGap
  }
  return { positions,labels,w:pad*2+label+columns.size*(width+columnGap)-columnGap,h:y+pad-rowGap }
}

/** @internal */
export function diagram(source: OrderReview, open?: Open) {
  const { positions,labels,w,h:base } = chart(source.tickets)
  const kinds = [...new Set(source.links.filter(e=>positions.has(e.from) && positions.has(e.to)).map(e=>e.kind))]
  const h = base+24*kinds.length
  const panel = document.createElement('div')
  panel.className = 'aiur-bo-chart'
  panel.style.width = w+'px'
  panel.style.height = h+'px'
  const graph = svg('svg','graph',{ viewBox:'0 0 '+w+' '+h,width:w,height:h,role:'img',
    'aria-label':'Visible dependencies by lane and wave' })
  panel.append(graph)
  graph.append(...labels)
  for (const { from,to,kind } of source.links) {
    const a = positions.get(from), b = positions.get(to)
    if (a && b) graph.append(edge(a,b,kind))
  }
  kinds.forEach((kind,i)=>{
    const y = base+24*i
    graph.append(svg('path','edge aiur-bo-edge--'+kind,{ d:'M'+pad+' '+y+' h29' }),
      text('legend-text',pad+39,y+4,kind==='depends_on'?'Depends on':'Serializes with'))
  })
  for (const ticket of source.tickets) {
    const pos = positions.get(ticket.id)!
    graph.append(node(ticket,pos))
    if (!open) continue
    const target = document.createElement('button')
    target.type = 'button'
    target.className = 'aiur-bo-hit'
    target.title = '#' + ticket.id + ' ' + ticket.title
    target.setAttribute('aria-label',target.title)
    target.dataset.id = ticket.id
    target.dataset.focus = JSON.stringify(['graph',ticket.id,ticket.generation])
    Object.assign(target.style,{ left:pos.x+'px',top:pos.y+'px',width:width+'px',height:height+'px' })
    target.addEventListener('click',()=>open(ticket,target))
    panel.append(target)
  }
  return panel
}
