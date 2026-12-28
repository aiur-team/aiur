// Port of build-home/{columns,layout,band-layout,span}.js at be8676b3. See build-timeline.css.
import type { BuildView } from './build.ts'
import { card, type Ticket } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import type { layout } from './build-layout.ts'
import { duration, meter, reading, type RunReads } from './build-readings.ts'

/** @internal */
export type Layout = ReturnType<typeof layout>
type Section = 'hist' | 'plan' | 'now' | 'nq'
/** @internal */
export type Settings = { span: number, minimized: boolean }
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
  const live = labelled(button('bd-live','Live',() => {
    if (!view.current()) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || view.root.closest('.bd-root.rm')
    view.root.scrollTo({ top:Number(view.root.dataset.origin),behavior:reduced ? 'instant' : 'smooth' })
  }),'Jump to live')
  live.title = 'Jump to live'
  live.dataset.focus = 'live'
  live.prepend(node('i'))
  view.toolbar?.right.append(range,zoom,live)
  return live
}

function trackLive(view: BuildView, live: HTMLButtonElement, model: Layout) {
  const vp = view.root
  const lanes = vp.querySelector<HTMLElement>('.bd-lanes')!
  const room = vp.clientHeight - lanes.offsetHeight - model.now.height
  const sync = () => {
    const offset = model.hist.height - vp.scrollTop
    vp.classList.toggle('live-top',offset < 6)
    live.classList.toggle('at',offset > 30 && offset < room-30)
  }
  sync()
  vp.addEventListener('scroll',sync,{ passive:true,signal:view.signal })
}

function lanes(view: BuildView, content: HTMLElement, grid: Layout['grid'], time: boolean) {
  const heads = node('div','bd-lanes'), guides = node('div','bd-guides')
  heads.append(node('span','bd-lane-g',grid.flow ? 'Colour = lane' : time ? 'Time' : 'Order'))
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
  return value.percent+'% · '+time
}

function drawTicket(view: BuildView, item: Layout['hist']['items'][number], model: Layout, runs?: RunReads) {
  const { grid,spacing } = model
  const ch = item.time?.height ?? spacing.ch
  const mode = item.time ? (ch>=122 ? 'full' : ch>=32 ? 'line' : ch>=22 ? 'mini' : 'bar') : spacing.mode
  const { ticket } = item
  const open = (row: Ticket, target: HTMLElement) => view.open(row.id,row.identity.generation,target)
  const el = card(ticket,mode === 'full' ? 'full' : 'line',view.interactive ? open : undefined)
  if (mode === 'bar' || mode === 'mini') {
    el.classList.replace('line',mode)
    el.querySelectorAll('.bd-title,.bd-q').forEach(label=>label.remove())
  }
  if (!ticket.lane) el.classList.add('unsorted')
  else el.style.setProperty('--h',String(view.hue(ticket.lane)))
  const split = item.time?.columns ?? 1, width = grid.w/split
  el.style.left = px(grid.left(item.col)+(item.time?.lane ?? 0)*width)
  el.style.top = px(item.y)
  el.style.height = px(ch)
  const compact = !item.time && !grid.flow && (mode === 'bar' || mode === 'mini')
  el.style.width = px(compact ? Math.min(70,grid.w) : Math.max(1,width-(split>1 ? 2 : 0)))
  const progress = ticket.sec === 'now' ? currentInfo(el,view,ticket,runs) : undefined
  if (item.time) {
    el.classList.add('g'+ticket.sec)
    el.classList.toggle('unknown-time',!!item.time.unknown)
    const inside = el.querySelector<HTMLElement>('.bd-in')!
    inside.title += ' · ' + item.time.caption
    if (mode === 'line') inside.append(node('span',progress ? 'bd-time live-read' : 'bd-time',progress ?? item.time.caption))
    if (view.interactive) el.setAttribute('aria-label',inside.title)
  }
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
  for (const brk of model[key].breaks ?? []) {
    const line = node('div','bd-mk brk')
    Object.assign(line.style,{ left:px(model.grid.gutter),right:'12px',top:px(brk.y),height:px(brk.height) })
    if (brk.label) line.append(node('span','',brk.label))
    layer.append(line)
  }
  for (const item of items) layer.append(drawTicket(view,item,model,runs))
  if (!items.length && !(band && state.minimized)) {
    layer.append(node('div','bd-now-empty',band ? 'No active tickets' : 'No matching tickets'))
  }
  el.append(layer)
  return el
}

function gestures(view: BuildView, settings: Settings) {
  const vp = view.root
  const points = (touches: TouchList) => ({
    d:Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY),
    x:(touches[0].clientX+touches[1].clientX)/2, y:(touches[0].clientY+touches[1].clientY)/2,
  })
  let start: ReturnType<typeof points> | undefined, top = 0, left = 0, wanted = settings.span
  const options = { passive:false, signal:view.signal }
  vp.addEventListener('touchstart',event => {
    start = event.touches.length === 2 ? points(event.touches) : undefined
    if (!start) return
    if (event.cancelable) event.preventDefault()
    top = vp.scrollTop
    left = vp.scrollLeft
    wanted = settings.span
  },options)
  vp.addEventListener('touchmove',event => {
    if (!start || event.touches.length !== 2 || !view.current()) return
    if (event.cancelable) event.preventDefault()
    const next = points(event.touches)
    vp.scrollTo(left+start.x-next.x,top+start.y-next.y)
    const target = settings.span*Math.max(1,start.d)/Math.max(1,next.d)
    wanted = spans.reduce((a,b)=>Math.abs(Math.log(b/target))<Math.abs(Math.log(a/target))?b:a)
  },options)
  vp.addEventListener('touchcancel',()=>{ start=undefined },options)
  vp.addEventListener('touchend',()=>{
    if (start && wanted!==settings.span) view.change(()=>{settings.span=wanted})
    start=undefined
  },options)
}

/** @internal */
export function axisView(draw: (view: BuildView, state: Settings) => Layout, runs?: RunReads) {
  const values = new WeakMap<AbortSignal,Settings>()
  return (view: BuildView) => {
    if (!view.current()) return
    const vp = view.root
    const state = values.get(view.lifetime) ?? { span:1,minimized:false }
    values.set(view.lifetime,state)
    const live = tools(view,state)
    const { span } = state
    vp.style.scrollbarGutter = 'stable'
    vp.style.setProperty('--dot',px(Math.max(14,30-16*Math.log(span)/Math.log(3))))
    const width = vp.clientWidth, height = vp.clientHeight
    gestures(view,state)
    const model = draw(view,state)
    const content = node('div',model.grid.flow ? 'bd-content flow' : 'bd-content')
    const pinned = model.now.height > height/2 ? 0 : model.now.height
    content.style.setProperty('--pinned',px(pinned+48))
    lanes(view,content,model.grid,!!model.timeAxis)
    for (const key of ['hist','now','plan','nq'] as const) {
      if (model[key].height) content.append(segment(view,key,model,state,runs))
    }
    if (!view.current()) return
    vp.append(content)
    vp.dataset.origin = String(Math.min(model.hist.height,vp.scrollHeight-vp.clientHeight))
    vp.scrollTop = model.hist.height
    trackLive(view,live,model)
    const resize = new ResizeObserver(() => {
      if (view.current() && (width !== vp.clientWidth || height !== vp.clientHeight)) view.change(()=>{})
    })
    resize.observe(vp)
    view.signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
  }
}
