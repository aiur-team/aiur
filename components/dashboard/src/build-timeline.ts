// Port of build-home/{columns,layout,band-layout,span}.js at be8676b3. See build-timeline.css.
import type { BuildView } from './build.ts'
import { card, type Ticket } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import { layout } from './build-layout.ts'
import { duration, meter, reading, type RunReads } from './build-readings.ts'

type Layout = ReturnType<typeof layout>
type Section = 'hist' | 'plan' | 'now' | 'nq'
type Settings = { span: number, minimized: boolean }
const spans = [1,2,3,5,7,10,14,21,30]
const ranges = [[1,'Day'],[7,'Week'],[30,'Month']] as const
const px = (n: number) => n + 'px'

function tools(view: BuildView, settings: Settings) {
  const { span } = settings
  const jump = (next: number, focus: string) => view.change(() => { settings.span = next },focus)
  const near = ranges.reduce((a,b)=>Math.abs(Math.log(b[0]/span)) < Math.abs(Math.log(a[0]/span)) ? b : a)
  const range = labelled(node('div','bd-seg ic bd-cal'),'Range','group')
  for (const [days,title] of ranges) {
    const focus = 'span:' + days
    const active = near[0] === days
    const el = labelled(button(active ? 'on' : '','',() => jump(days,focus)),title)
    el.dataset.focus = focus
    el.dataset.span = String(days)
    el.title = title
    el.append(icon(days === 1 ? 'span1' : days === 7 ? 'span7' : 'span30'))
    el.setAttribute('aria-pressed',String(active))
    range.append(el)
  }
  const zoom = labelled(node('div','bd-seg bd-zoom'),'Zoom','group')
  const step = (direction: 1|-1, text: string, title: string) => {
    const next = spans[spans.indexOf(span) + direction]
    const nextFocus = 'zoom:' + (next === 1 || next === 30 ? -direction : direction)
    const control = labelled(button('',text,next ? () => jump(next,nextFocus) : undefined),title)
    control.title = title
    control.dataset.z = String(direction)
    control.dataset.focus = 'zoom:' + direction
    return control
  }
  const value = node('span','bd-zv',Math.round(100/span) + '%')
  value.title = span + (span === 1 ? ' day' : ' days') + ' of history'
  value.setAttribute('aria-live','polite')
  zoom.append(step(1,'−','Zoom out'),value,step(-1,'+','Zoom in'))
  view.toolbar?.right.append(range,zoom)
}

function lanes(view: BuildView, content: HTMLElement, grid: Layout['grid']) {
  const heads = node('div','bd-lanes'), guides = node('div','bd-guides')
  heads.append(node('span','bd-lane-g',grid.flow ? 'Colour = lane' : 'Order'))
  content.append(heads,guides)
  if (grid.flow) return
  grid.lanes.forEach((lane,index) => {
    const header = node('div','bd-lane' + (index ? '' : ' first') + (lane ? '' : ' unsorted'))
    header.style.setProperty('--h',String(view.hue(lane)))
    header.style.left = px(grid.left(index))
    header.style.width = px(grid.w)
    header.title = lane ?? 'Unsorted'
    header.append(icon(lane ? 'ticket' : 'unsorted'),node('span','',header.title),node('em','','—'))
    const guide = node('div','bd-guide')
    guide.style.left = px(grid.left(index)-grid.gap/2)
    guide.style.width = px(grid.w+grid.gap)
    heads.append(header)
    guides.append(guide)
  })
}

function liveHeader(view: BuildView, state: Settings) {
  const head = node('div','bd-now-h')
  const label = node('b','','Live')
  label.prepend(node('i'))
  const toggle = labelled(button('bd-now-min','',() => view.change(() => {
    state.minimized = !state.minimized
  },'minimize')),state.minimized ? 'Show live tickets' : 'Minimize live tickets')
  toggle.dataset.focus = 'minimize'
  toggle.setAttribute('aria-expanded',String(!state.minimized))
  toggle.append(icon('chev'))
  const clock = node('time','',new Date(view.asOfMs).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}))
  clock.title = 'Snapshot time'
  const { now,plan } = view.board.sections
  const left = now.length+plan.length
  head.append(label,clock,node('span','bd-now-st',now.length + ' active'),
    node('span','bd-now-eta',left+' to go · ETA —'),toggle)
  return head
}

function currentInfo(el: HTMLElement, view: BuildView, row: Ticket, runs?: RunReads) {
  if (row.paused) {
    const label = el.querySelector<HTMLElement>('.bd-status span')
    if (label) label.textContent = 'Paused'
    const badges = el.querySelector('.bd-cues')
    if (badges?.childElementCount === 1) badges.remove()
  }
  const value = reading(view,row,runs)
  if (!value) return
  const line = el.querySelector<HTMLElement>('.bd-status')
  const time = value.elapsed === undefined ? '—' : duration(value.elapsed)
  if (line?.lastElementChild) {
    line.lastElementChild.textContent = time
    line.lastElementChild.setAttribute('title','Time since start')
    line.before(meter(value))
  }
  const inner = el.querySelector<HTMLElement>('.bd-in')!
  inner.title = [row.title, row.paused ? 'Paused' : 'Active',value.percent+'%',time].join(' · ')
  el.setAttribute('aria-label',inner.title)
}

function drawTicket(view: BuildView, item: Layout['hist']['items'][number], model: Layout, runs?: RunReads) {
  const { grid,spacing:{mode,ch} } = model
  const { ticket } = item
  const open = (row: Ticket, target: HTMLElement) => view.open(row.id,row.identity.generation,target)
  const el = card(ticket,mode === 'full' ? 'full' : 'line',view.interactive ? open : undefined)
  if (mode === 'bar' || mode === 'mini') {
    el.classList.replace('line',mode)
    el.querySelectorAll('.bd-title,.bd-q').forEach(label=>label.remove())
  }
  if (!ticket.lane) el.classList.add('unsorted')
  else el.style.setProperty('--h',String(view.hue(ticket.lane)))
  el.style.left = px(grid.left(item.col))
  el.style.top = px(item.y)
  el.style.height = px(ch)
  el.style.width = px(!grid.flow && (mode === 'bar' || mode === 'mini') ? Math.min(70,grid.w) : grid.w)
  if (ticket.sec === 'now') currentInfo(el,view,ticket,runs)
  return el
}

function labels(layer: HTMLElement, model: Layout, section: Section) {
  for (const { title,sub,rule,y } of model[section].labels) {
    const el = node('div','bd-lbl' + (section === 'plan' ? ' wave' : ''))
    el.style.top = px(y)
    el.style.maxWidth = px(model.grid.gutter-2)
    el.title = title + ' · ' + sub
    el.append(node('b','',title),node('span','',sub))
    layer.append(el)
    if (rule) {
      const line = node('div','bd-dl')
      line.style.top = px(y-6)
      layer.append(line)
    }
  }
}

function segment(view: BuildView, key: Section, model: Layout, state: Settings, runs?: RunReads) {
  const { items,height } = model[key]
  const band = key === 'now'
  const labelsBySection = { hist:'History', plan:'Planned', nq:'Not queued', now:'Live' }
  const title = labelsBySection[key]
  const el = labelled(node('section',band ? 'bd-now' : 'bd-sec'),title)
  el.dataset.sec = key
  el.style.height = px(height)
  if (band) {
    if (state.minimized) el.classList.add('min')
    if (height > view.root.clientHeight/2) el.classList.add('tall')
    el.append(liveHeader(view,state))
  } else {
    const info = key === 'hist' ? 'all ' + items.length :
      items.length + (key === 'plan' ? ' to do · unranked last' : ' open · not in the queue')
    const heading = node('div','bd-sech',title)
    heading.append(node('em','',info))
    el.append(heading)
  }
  const layer = node('div','bd-layer')
  labels(layer,model,key)
  for (const item of items) layer.append(drawTicket(view,item,model,runs))
  if (!items.length && !(band && state.minimized)) {
    layer.append(node('div','bd-now-empty',band ? 'No active tickets' : 'No matching tickets'))
  }
  el.append(layer)
  return el
}

/** Add the lane-based Timeline to one or more authorized Build mounts. State expires with each mount. */
export function buildTimeline(runs?: RunReads) {
  const values = new WeakMap<AbortSignal,Settings>()
  return (view: BuildView) => {
    if (!view.current()) return
    const vp = view.root
    const state = values.get(view.lifetime) ?? { span:1,minimized:false }
    values.set(view.lifetime,state)
    tools(view,state)
    const { span,minimized } = state
    vp.style.scrollbarGutter = 'stable'
    vp.style.setProperty('--dot',px(Math.max(14,30-16*Math.log(span)/Math.log(3))))
    const width = vp.clientWidth, height = vp.clientHeight
    const model = layout(view.board,width,height,span,minimized)
    const content = node('div',model.grid.flow ? 'bd-content flow' : 'bd-content')
    const pinned = model.now.height > height/2 ? 0 : model.now.height
    content.style.setProperty('--pinned',px(pinned+48))
    lanes(view,content,model.grid)
    for (const key of ['hist','now','plan','nq'] as const) {
      if (model[key].height) content.append(segment(view,key,model,state,runs))
    }
    if (!view.current()) return
    vp.append(content)
    vp.dataset.origin = String(Math.min(model.hist.height,vp.scrollHeight-vp.clientHeight))
    vp.scrollTop = model.hist.height
    const resize = new ResizeObserver(() => {
      if (view.current() && (width !== vp.clientWidth || height !== vp.clientHeight)) view.change(()=>{})
    })
    resize.observe(vp)
    view.signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
  }
}
