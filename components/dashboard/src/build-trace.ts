// V0 build-home/{chains,edges,trees}.js at be8676b3. See build-timeline.css for the original licenses.
import type { BuildView } from './build.ts'
import { clippedLinks } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'

type Link = { id:string, deps:readonly string[] }

/** @internal Walk in each direction independently. A shared dependency does not make siblings related. */
export function traceLinks(rows: readonly Link[]) {
  const graph = new Map(rows.map(row=>[row.id,{up:new Set<string>(),down:new Set<string>()}]))
  for (const { id,deps } of rows) {
    const target = graph.get(id)!
    for (const dependency of deps) {
      const source = graph.get(dependency)
      if (!source || dependency === id) continue
      source.down.add(id)
      target.up.add(dependency)
    }
  }
  function walk(id:string, direction:'up'|'down') {
    const seen = new Set([id])
    for (const key of seen) for (const next of graph.get(key)![direction]) seen.add(next)
    seen.delete(id)
    return seen
  }
  return (id:string) => {
    const up = walk(id,'up'), down = walk(id,'down')
    const members = new Set([id,...up,...down])
    const edges: [string,string][] = []
    for (const to of members) {
      for (const from of graph.get(to)!.up) if (members.has(from)) edges.push([from,to])
    }
    return { up,down,members,edges }
  }
}

type Box = { left:number, top:number, width:number, height:number, live:boolean }
type Edge = [Box,Box]

function curve(a:Box, b:Box, ay:number, by:number) {
  const from = a.left+a.width/2, to = b.left+b.width/2
  if (ay+a.height <= by+4 || by+b.height <= ay+4) {
    const direction = ay < by ? 1 : -1
    const y1 = direction===1 ? ay+a.height : ay
    const y2 = direction===1 ? by-2 : by+b.height+2
    const mid = (y1+y2)/2
    return `M${from} ${y1}C${from} ${mid} ${to} ${mid} ${to} ${y2}m-3 ${-4*direction}l3 ${4*direction} 3 ${-4*direction}`
  }
  const right = from < to
  const x1 = right ? a.left+a.width : a.left, x2 = right ? b.left-2 : b.left+b.width+2
  const y1 = ay+a.height/2, y2 = by+b.height/2, mid = (x1+x2)/2
  const dx = right ? -4 : 4
  return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}m${dx} -3l${-dx} 3 ${dx} 3`
}

function layer(parent:HTMLElement, name:string) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns,'svg')
  const path = document.createElementNS(ns,'path')
  svg.classList.add(name)
  svg.setAttribute('aria-hidden','true')
  svg.append(path)
  parent.prepend(svg)
  return path
}

function connectors(view: BuildView, content: HTMLElement, cards: Map<string,HTMLElement>) {
  const band = content.querySelector<HTMLElement>('.bd-now')!
  const path = layer(content,'bd-edges'), live = layer(band,'bd-now-e')
  const boxes = new Map<string,Box>()
  let edges: Edge[] = []
  let frame = 0
  function draw() {
    frame = 0
    if (!edges.length || !view.current()) return
    const top = view.root.scrollTop, bottom = top+view.root.clientHeight, offset = band.offsetTop
    // Offscreen work in a lane shares a continuation until it approaches the viewport.
    const endpoint = (y:number,height:number) => Math.max(top-height-80,Math.min(y,bottom+80))
    const all = new Set<string>(), active = new Set<string>()
    for (const [a,b] of edges) {
      const ay = a.top+(a.live ? offset : 0), by = b.top+(b.live ? offset : 0)
      if ((ay+a.height < top || ay > bottom) && (by+b.height < top || by > bottom)) continue
      const d = curve(a,b,endpoint(ay,a.height),endpoint(by,b.height))
      all.add(d)
      if (a.live || b.live) active.add(d)
    }
    path.setAttribute('d',[...all].join(''))
    live.setAttribute('d',[...active].join(''))
    live.setAttribute('transform','translate(0 '+(-offset)+')')
  }
  const { signal } = view
  view.root.addEventListener('scroll',()=>{
    if (edges.length && !frame) frame=requestAnimationFrame(draw)
  },{passive:true,signal})
  signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true})

  return (links: [string,string][]) => {
    function measure(id:string) {
      const known = boxes.get(id)
      if (known) return known
      const card = cards.get(id)!, section = card.closest<HTMLElement>('[data-sec]')!
      const live = section===band
      const top = card.offsetTop+(live ? 0 : section.offsetTop)
      const box = { live,top,left:card.offsetLeft,width:card.offsetWidth,height:card.offsetHeight }
      boxes.set(id,box)
      return box
    }
    cancelAnimationFrame(frame)
    frame = 0
    edges = links.map(([from,to])=>[measure(from),measure(to)])
    if (edges.length) draw()
    else { path.removeAttribute('d'); live.removeAttribute('d') }
  }
}

// A redraw restores focus and can move content under a pointer at rest. Neither undoes a dismissal.
// The ticket is the focus key of one opening. Any other focus is a new choice.
const dismissals = new WeakMap<object,{ ticket?:string, still:boolean, restoring?:string }>()

/** @internal Scope highlighting, keyboard and touch locks to this authorized paint of the two time views. */
export function traceAxis(view:BuildView, content:HTMLElement, state:{trace?:boolean}) {
  const { toolbar,signal } = view
  if (!toolbar || !view.interactive) return
  const rows = Object.values(view.board.sections).flat()
  const summary = node('output','bd-trace-summary')
  const toggle = labelled(button('bd-fg bd-trace','Trace',()=>{
    if (!view.current()) return
    state.trace = !state.trace
    dismissals.delete(state)
    view.presentation?.save(state)
    reset()
  }),'Trace dependencies')
  toggle.dataset.focus = 'trace'
  toolbar.left.append(toggle)
  const heads = content.querySelector<HTMLElement>('.bd-lanes')!
  heads.append(summary)
  function prepare() {
    const nodes = content.querySelectorAll<HTMLElement>('.bd-card[data-id]')
    const cards = new Map(Array.from(nodes,card=>[card.dataset.id!,card]))
    const visible = rows.filter(row=>cards.has(row.id))
    const outside = new Set(visible.filter(row=>row.dependency==='outside').map(row=>row.id))
    const folded = visible.length===rows.length ? undefined : clippedLinks(rows,visible)
    const cut = (id:string,direction:'up'|'down') =>
      folded?.[direction].has(id) || view.board.clipped?.[direction].has(id)
    return { cards,outside,cut,select:traceLinks(visible),lines:connectors(view,content,cards) }
  }
  let graph: ReturnType<typeof prepare> | undefined
  let shown:string|undefined, pinned:string|undefined, focused:string|undefined
  let selected = new Set<string>()
  function highlight(id?:string) {
    if (shown===id || !view.current()) return
    graph ??= prepare()
    const { cards,outside,cut,select,lines } = graph
    const trace = id && cards.has(id) ? select(id) : undefined
    shown = trace ? id : undefined
    lines(trace?.edges ?? [])
    for (const key of selected) if (!trace?.members.has(key)) delete cards.get(key)!.dataset.chain
    selected = trace?.members ?? new Set()
    content.classList.toggle('bd-tracing',!!trace)
    if (!trace) {
      summary.title = summary.textContent = ''
      summary.removeAttribute('aria-label')
      return
    }
    const { up,down } = trace
    let partial = false
    for (const key of selected) {
      if (outside.has(key)) partial = true
      if ((key===id || up.has(key)) && cut(key,'up')) partial = true
      if ((key===id || down.has(key)) && cut(key,'down')) partial = true
      const card = cards.get(key)!
      const mark = key===id ? 'root' : up.has(key) ? 'up' : 'down'
      if (card.dataset.chain!==mark) card.dataset.chain=mark
    }
    summary.title = up.size+' upstream · '+down.size+' downstream · visible tickets only'
    if (partial) summary.title += ' · This chain continues outside this view'
    summary.setAttribute('aria-label',summary.title)
    const show = (n:number) => n<1000 ? n : Math.floor(n/1000)+'k+'
    summary.replaceChildren(node('span','','↑ '+show(up.size)),node('span','','↓ '+show(down.size)))
    if (partial) summary.append(node('sup','','*'))
  }
  function reset() {
    pinned = focused = undefined
    toggle.removeAttribute('data-lock')
    toggle.classList.toggle('has',!!state.trace)
    toggle.setAttribute('aria-pressed',String(!!state.trace))
    toggle.title = 'Trace dependencies · Tap or press Space to pin · Enter or tap again to open'
    highlight()
  }
  function dismiss(ticket?:string) {
    reset()
    dismissals.set(state,{ ticket,still:true })
  }
  function pin(id:string) {
    if (!view.current()) return
    pinned = id
    toggle.setAttribute('data-lock','')
    toggle.title = 'Pinned · Escape clears the trace'
    highlight(id)
  }
  function card(event:Event) {
    return event.target instanceof Element ? event.target.closest<HTMLElement>('.bd-card')?.dataset : undefined
  }
  const ticket = (event:Event) => card(event)?.id
  function active(key?:string) {
    const element = document.activeElement
    return element instanceof HTMLElement && content.contains(element) && element.dataset.focus===key
  }
  reset()
  // Build restores focus before this paint returns. Focus on the same ticket after that is a new choice.
  // In a background tab only the active element changes now. The browser reports focusin on return.
  const prior = dismissals.get(state)
  // Keep the key while redraws follow each other. Only the check of the latest one may use or clear it.
  const restoring = prior?.ticket ?? prior?.restoring
  if (prior) Object.assign(prior,{ ticket:undefined,restoring })
  queueMicrotask(()=>{
    if (!prior || !restoring || signal.aborted) return
    prior.restoring = undefined
    if (active(restoring)) prior.ticket = restoring
  })
  // Focus that moves in a background tab reports nothing to the element it leaves. The window hears of the return first.
  document.defaultView?.addEventListener('focus',()=>{
    const dismissed = dismissals.get(state)
    if (dismissed && !active(dismissed.ticket)) dismissed.ticket = undefined
  },{signal})
  function hover(event:PointerEvent) {
    if (state.trace && !pinned && event.pointerType!=='touch') highlight(ticket(event) ?? focused)
  }
  // The focused ticket keeps its trace until the pointer moves.
  content.addEventListener('pointerover',event=>{ if (!focused && !dismissals.get(state)?.still) hover(event) },{signal})
  content.addEventListener('pointermove',event=>{
    const dismissed = dismissals.get(state)
    if (dismissed) dismissed.still = false
    hover(event)
  },{signal})
  content.addEventListener('pointerleave',()=>{ if (!pinned) highlight(focused) },{signal})
  content.addEventListener('focusin',event=>{
    if (!state.trace || pinned) return
    const id = ticket(event)
    const key = card(event)?.focus, dismissed = dismissals.get(state)
    if (dismissed && key && (key===dismissed.restoring || key===dismissed.ticket)) {
      dismissed.ticket = key
      dismissed.restoring = undefined
      return
    }
    if (id) dismissals.delete(state)
    highlight(focused = id)
  },{signal})
  content.addEventListener('focusout',event=>{
    const dismissed = dismissals.get(state)
    // Removing rows for a redraw also reports focusout. So does leaving the window, which keeps the active element.
    if (dismissed && view.current() && document.activeElement!==event.target) dismissed.ticket = undefined
    if (!pinned && (!(event.relatedTarget instanceof Node) || !content.contains(event.relatedTarget))) highlight(focused = undefined)
  },{signal})
  content.addEventListener('click',event=>{
    if (!state.trace) return
    const id = ticket(event)
    if (!id) return reset()
    if (pinned===id) return
    event.stopPropagation()
    pin(id)
  },{capture:true,signal})
  content.addEventListener('keydown',event=>{
    if (!state.trace || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
    const id = ticket(event)
    if (event.key==='Escape') return dismiss(card(event)?.focus)
    if (id && event.key===' ') {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) pinned ? dismiss(card(event)?.focus) : pin(id)
    }
  },{capture:true,signal})
}
