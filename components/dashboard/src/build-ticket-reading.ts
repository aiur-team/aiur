// Aiur V0 be8676b3, build-home/modal/live.js. Keep the first visible message unless following the tail.
import type { Entry } from '../../ticket-details/src/controller.ts'
import { button } from './build-dom.ts'

type Point = Pick<Entry, 'id'|'attempt'>
type Mark = Point & { offset:number, within:number, tail:Point, unseen:boolean }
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
  const index = entries.findIndex(entry=>same(entry,mark))
  if (index < 0) return { end:size, missing:true }
  const end = Math.min(size,Math.max(0,index-mark.within)+pageSize)
  const unseen = mark.unseen || !same(entries.at(-1),mark.tail)
  return { end, anchor:index-Math.max(0,end-pageSize), offset:mark.offset, unseen }
}

/** @internal The log owns one bounded window. Recheck that it is visible before saving geometry. */
export function trackReading(log:HTMLElement, reading:Reading, entries:readonly Entry[],
  latest:()=>void, initial:ReturnType<typeof windowFor>) {
  let rows: HTMLElement[] = [], start=0, end=0
  let away = !!initial.unseen, pending = true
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
  log.addEventListener('scroll',save,{passive:true})

  return {
    jump,
    observe(signal:AbortSignal) {
      if (signal.aborted || typeof ResizeObserver === 'undefined') return
      const observer = new ResizeObserver(()=>{
        if (!pending && !reading.mark && !initial.missing && end===entries.length && log.clientHeight)
          log.scrollTop=log.scrollHeight
      })
      observer.observe(log)
      signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
    },
    draw(items: readonly Entry[], first:number, through:number) {
      entries=items
      start=first
      end=through
      rows=Array.from(log.querySelectorAll('article'))
      save()
    },
    reveal() {
      if (!pending || !log.clientHeight) return
      pending=false
      if (initial.anchor !== undefined) {
        const top=rows[initial.anchor].getBoundingClientRect().top-log.getBoundingClientRect().top
        log.scrollTop += top-initial.offset!
        save()
      } else if (initial.missing) {
        delete reading.mark
        log.scrollTop=0
      } else log.scrollTop=log.scrollHeight
    },
  }
}
