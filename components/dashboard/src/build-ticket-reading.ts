// Aiur V0 be8676b3, build-home/modal/live.js. Keep the first visible message unless following the tail.
import type { Entry } from '../../ticket-details/src/controller.ts'
import { button, labelled, node } from './build-dom.ts'

type Point = Pick<Entry, 'id'|'attempt'>
type Mark = Point & { offset:number, within:number, tail:Point, unseen:boolean, gone?:boolean }
/** @internal One authorized opening. No transcript, draft, permission or element survives a redraw. */
export type Reading = { scope?:string, tab?:string, mark?:Mark }

/** @internal */
export const pageSize = 60

function same(a:Point | undefined,b:Point) {
  return a?.id === b.id && a.attempt === b.attempt
}

/** @internal Select the window using message identity. Older pages require an explicit reader action. */
export function windowFor(entries: readonly Entry[], mark?:Mark) {
  const size = entries.length
  if (!mark) return { end:size }
  const index = mark.gone ? -1 : entries.findIndex(entry=>same(entry,mark))
  if (index < 0) return { end:size, missing:true }
  const end = Math.min(size,Math.max(0,index-mark.within)+pageSize)
  const unseen = mark.unseen || !same(entries.at(-1),mark.tail)
  return { end, anchor:index-Math.max(0,end-pageSize), offset:mark.offset, unseen }
}

// V0 build-home/modal/live.js. The map knows only the rendered page, never the history or its cursor.
function conversationMap(log:HTMLElement, save:()=>void) {
  const view = node('div','cv-page')
  const map = labelled(node('div','cv-map'),'Conversation map')
  const marks = node('div','mm'), viewport = node('div','mm-vw'), tip = node('span','mm-tip')
  log.id = 'transcript-'+crypto.randomUUID()
  tip.hidden = true
  map.append(marks,viewport,tip)
  view.append(log,map)
  let ticks:HTMLElement[] = [], bottoms:number[] = [], scale=0, range=0, dragging:number|undefined

  function label(index:number) {
    const tick = ticks[index]
    const speaker = tick.classList.contains('k-op') ? 'Operator' : tick.classList.contains('k-activity') ? 'Activity' : 'Agent'
    return speaker+' · '+(index+1)+' of '+ticks.length
  }

  function hint(index:number) {
    const tick = ticks[index]
    tip.hidden = !tick
    if (!tick) { tip.textContent = ''; return }
    tip.textContent = label(index)
    tip.style.top = tick.style.top
  }

  function sync() {
    if (!scale) return
    const top = Math.min(range,Math.max(0,log.scrollTop))
    const height = Math.min(map.clientHeight,Math.max(8,log.clientHeight*scale))
    viewport.style.height = height+'px'
    viewport.style.top = Math.min(top*scale,map.clientHeight-height)+'px'
    if (!range) return
    const index = bottoms.findIndex(bottom=>bottom>top)
    map.setAttribute('aria-valuenow',String(Math.round(top)))
    if (index>=0) map.setAttribute('aria-valuetext',label(index))
    else map.removeAttribute('aria-valuetext')
    if (document.activeElement===map) hint(index)
  }

  function layout(rows:HTMLElement[]) {
    scale = range = 0
    if (!log.isConnected || !map.clientHeight || !log.clientHeight || !rows.length) return stop()
    hint(-1)
    scale = Math.min(.14,map.clientHeight/log.scrollHeight)
    range = Math.max(0,log.scrollHeight-log.clientHeight)
    map.setAttribute('role',range ? 'scrollbar' : 'img')
    if (range) {
      map.tabIndex = 0
      map.setAttribute('aria-controls',log.id)
      map.setAttribute('aria-valuemax',String(range))
    } else {
      stop()
      for (const key of ['tabindex','aria-controls','aria-valuemax','aria-valuenow','aria-valuetext']) map.removeAttribute(key)
    }
    // The log is the offset parent, even during the ticket's opening animation.
    const sizes = rows.map(row=>({top:row.offsetTop,height:row.offsetHeight}))
    bottoms = sizes.map(({top,height})=>top+height)
    sizes.forEach(({top,height},index)=>{
      const style = ticks[index].style
      style.top = top*scale+'px'
      style.height = Math.max(1.5,height*scale-1.5)+'px'
    })
    sync()
  }

  function move(top:number) {
    log.scrollTop = Math.max(0,Math.min(range,top))
    save()
    sync()
  }
  function point(event:PointerEvent) {
    move((event.clientY-map.getBoundingClientRect().top)/scale-log.clientHeight/2)
  }
  function stop() {
    if (dragging!==undefined && map.hasPointerCapture(dragging)) map.releasePointerCapture(dragging)
    dragging = undefined
    hint(-1)
  }

  return {
    view, sync, layout,
    draw(rows:HTMLElement[]) {
      stop()
      map.hidden = !rows.length
      ticks = rows.map((row,index)=>{
        if (row.classList.contains('cv-op')) return node('i','mm-b k-op')
        if (row.classList.contains('cv-activity')) return node('i','mm-b k-activity')
        const tick = node('i','mm-b k-say')
        // V0 varied the widths by row number without using the message text.
        tick.style.width = 62+(index*37%30)+'%'
        return tick
      })
      marks.replaceChildren(...ticks)
      layout(rows)
    },
    observe(signal:AbortSignal) {
      map.addEventListener('focus',sync,{signal})
      map.addEventListener('blur',()=>hint(-1),{signal})
      map.addEventListener('keydown',event=>{
        if (!range || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const { scrollTop:top,clientHeight:page } = log
        const next = new Map([['Home',0],['End',range],['PageUp',top-page],['PageDown',top+page],
          ['ArrowUp',top-40],['ArrowDown',top+40]]).get(event.key)
        if (next===undefined) return
        event.preventDefault()
        move(next)
      },{signal})
      map.addEventListener('pointerdown',event=>{
        if (!range || event.button!==0 || !event.isPrimary) return
        event.preventDefault()
        dragging = event.pointerId
        map.setPointerCapture(dragging)
        point(event)
      },{signal})
      map.addEventListener('pointermove',event=>{
        if (dragging===undefined) hint(ticks.indexOf(event.target as HTMLElement))
        else if (dragging===event.pointerId && range) point(event)
      },{signal})
      map.addEventListener('pointerleave',()=>hint(-1),{signal})
      for (const name of ['pointerup','pointercancel','lostpointercapture'] as const)
        map.addEventListener(name,event=>{ if (event.pointerId===dragging) stop() },{signal})
      signal.addEventListener('abort',()=>{
        stop()
        ticks = []
        bottoms = []
        marks.replaceChildren()
        map.remove()
      },{once:true})
    },
  }
}

/** @internal The log owns one bounded window. Recheck that it is visible before saving geometry. */
export function trackReading(log:HTMLElement, reading:Reading, entries:readonly Entry[],
  latest:()=>void, initial:ReturnType<typeof windowFor>) {
  let rows: HTMLElement[] = [], start=0, end=0
  let away = !!initial.unseen, pending = true
  // A hidden log keeps only the notice. The same ID can come back before the reader sees it.
  // No entries can also mean that the history is absent.
  if (initial.missing && entries.length && reading.mark) reading.mark.gone = true
  // The separate Executor footer shares the log, but has no ticket scope.
  const map = reading.scope ? conversationMap(log,save) : undefined
  let observer: ResizeObserver | undefined
  const jump = button('cv-jump','New messages',()=>{
    if (!log.isConnected) return
    latest()
    log.scrollTop = log.scrollHeight
    log.focus({preventScroll:true})
    follow()
  })
  jump.hidden = !away

  function follow() {
    delete reading.mark
    jump.hidden = true
    away = false
  }

  function save() {
    if (pending || !log.isConnected || !log.clientHeight || !entries.length) return
    if (end === entries.length && log.scrollHeight-log.scrollTop-log.clientHeight<60) return follow()
    const top = log.getBoundingClientRect().top
    const within = rows.findIndex(row=>row.getBoundingClientRect().bottom>top)
    if (within < 0) return
    const {id,attempt} = entries[start+within], tail=entries.at(-1)!
    const offset = rows[within].getBoundingClientRect().top-top
    reading.mark = {id,attempt,within,offset,tail:{id:tail.id,attempt:tail.attempt},unseen:away}
  }
  function watch() {
    observer?.disconnect()
    observer?.observe(log)
    if (map) for (const row of rows) observer?.observe(row)
  }

  function restore(row:HTMLElement,offset:number) {
    log.scrollTop += row.getBoundingClientRect().top-log.getBoundingClientRect().top-offset
  }

  return {
    jump, view:map?.view ?? log,
    observe(signal:AbortSignal) {
      if (signal.aborted) return
      map?.observe(signal)
      log.addEventListener('scroll',()=>{ save(); map?.sync() },{passive:true,signal})
      if (typeof ResizeObserver === 'undefined') return
      observer = new ResizeObserver(()=>{
        if (signal.aborted || pending || !log.isConnected) return
        if (log.clientHeight) {
          const mark = reading.mark
          if (map && mark && rows[mark.within] && same(entries[start+mark.within],mark)) restore(rows[mark.within],mark.offset)
          else if (!reading.mark && !initial.missing && end===entries.length) log.scrollTop=log.scrollHeight
        }
        map?.layout(rows)
      })
      watch()
      signal.addEventListener('abort',()=>{ observer?.disconnect(); observer=undefined },{once:true})
    },
    draw(items: readonly Entry[], first:number, through:number) {
      entries=items
      start=first
      end=through
      rows=Array.from(log.querySelectorAll<HTMLElement>('.cv-say,.cv-op'))
      map?.draw(rows)
      watch()
      save()
    },
    reveal() {
      if (!pending || !log.clientHeight) return
      pending=false
      if (initial.anchor !== undefined) {
        restore(rows[initial.anchor],initial.offset!)
        save()
      } else if (initial.missing) {
        delete reading.mark
        log.scrollTop=0
      } else log.scrollTop=log.scrollHeight
      map?.layout(rows)
    },
  }
}
