// Time geometry and independent lane packing from build-home/gantt.js at be8676b3. See build-gantt.css.
import { axisView, type Layout, type Settings } from './build-axis.ts'
import type { BuildStamp, BuildView } from './build.ts'
import type { Ticket } from './build-board.ts'
import { columns } from './build-layout.ts'
import { day, duration, reading, type RunReads } from './build-readings.ts'

type Item = Layout['hist']['items'][number]
type Section = Layout['hist']
type Interval = { start:number, end:number }
type Segment = Interval & { y:number, height:number, idle:boolean }
type Time = {
  stamp: BuildStamp, ticket: string, generation: string, expiresAtMs: number,
  startedAtMs?: number, closedAtMs?: number, estimateMs?: number
}

/**
 * The same held scope as the board. Accept the timing owner's recorded start and closure
 * or its current estimate. No estimate is derived from points or queue position.
 */
export type GanttReads = {
  runs?: RunReads
  times?(key: Readonly<Ticket['identity']>): Time | null
}
const hour = 3_600_000, line = 32.5
const section = (): Section => ({ height:0,labels:[],items:[] })
const time = (n?:number): n is number => n !== undefined && Number.isSafeInteger(n) && n>=0

function clock(view: BuildView, ticket: Ticket, reads: GanttReads) {
  if (!view.current()) return
  try {
    const value = reads.times?.({ ...ticket.identity })
    if (!value || !view.accepts(value.stamp) || value.ticket !== ticket.id ||
        value.generation !== ticket.identity.generation || !time(value.expiresAtMs) ||
        value.expiresAtMs < view.stamp.expiresAtMs) return
    if (ticket.sec === 'hist') {
      if (!time(value.startedAtMs) || !time(value.closedAtMs) ||
          value.closedAtMs !== ticket.end || value.startedAtMs > value.closedAtMs) return
      return { start:value.startedAtMs }
    }
    if (time(value.estimateMs) && value.estimateMs>0) return { estimate:value.estimateMs }
  } catch { return }
}

function segments(times: Interval[], now: number, pph: number, span: number, padding: number) {
  const merged: Interval[] = []
  for (const {start,end} of times.sort((a,b)=>a.start-b.start)) {
    const last = merged.at(-1)
    if (last && start<=last.end) last.end = Math.max(end,last.end)
    else merged.push({ start,end })
  }
  const scale: Segment[] = []
  let y = 48 + padding, start = merged[0]?.start ?? now
  function add(end:number, space=false) {
    if (end<=start) return
    const idle = space && end-start>3*hour
    const height = idle ? Math.max(4,Math.round(30/Math.sqrt(span))) : (end-start)*pph/hour
    scale.push({ start,end,y,height,idle })
    y += height
    start = end
  }
  for (const range of merged) {
    add(range.start,true)
    add(range.end)
  }
  add(now,true)
  function position(ms:number) {
    let lo = 0, hi = scale.length-1
    while (lo<hi) {
      const mid = Math.floor((lo+hi+1)/2)
      if (scale[mid].start<=ms) lo=mid
      else hi=mid-1
    }
    const s = scale[lo]
    return s ? s.y + Math.min(1,Math.max(0,(ms-s.start)/(s.end-s.start)))*s.height : y
  }
  return { scale,position,height:y+10 }
}

function split(items: Item[]) {
  const groups = new Map<number,Item[]>()
  for (const item of items) {
    if (!groups.has(item.col)) groups.set(item.col,[])
    groups.get(item.col)!.push(item)
  }
  for (const group of groups.values()) {
    let cluster:Item[] = [], ends:number[] = [], last = -1
    const finish = () => { for (const item of cluster) item.time!.columns=ends.length }
    for (const item of group.sort((a,b)=>a.y-b.y)) {
      if (item.y>=last) { finish(); cluster=[]; ends=[] }
      const available = ends.findIndex(end=>end<=item.y), index = available<0 ? ends.length : available
      ends[index] = item.y+item.time!.height+2
      item.time!.lane=index
      last = Math.max(last,ends[index])
      cluster.push(item)
    }
    finish()
  }
}

function* localTicks({ start,end }: Interval, step: number) {
  const at = new Date(start)
  at.setMinutes(0,0,0)
  for (let n=0; n<400 && at.getTime()<=end; n++) {
    const offset = at.getHours()%step
    if (!offset && at.getTime()>=start) yield at.getTime()
    at.setHours(at.getHours()+step-offset)
  }
}

function history(view: BuildView, reads: GanttReads, grid: Layout['grid'], span: number, pph: number) {
  const min = span<=2 ? 2.3*13 : 4
  const sectionData = section()
  const records = view.board.sections.hist.flatMap(ticket=>{
    if (ticket.end === undefined) return []
    const start = clock(view,ticket,reads)?.start
    return [{ ticket,end:ticket.end,start:start ?? ticket.end,unknown:start===undefined }]
  })
  if (!records.length) return { ...sectionData,height:140 }
  const intervals:Interval[] = [...records]
  for (const row of view.board.sections.now) {
    const elapsed = reading(view,row,reads.runs)?.elapsed
    if (elapsed!==undefined) intervals.push({start:view.asOfMs-elapsed,end:view.asOfMs})
  }
  const { scale,position,height } = segments(intervals,view.asOfMs,pph,span,min)
  for (const { ticket,start,end,unknown } of records.reverse()) {
    const close = position(end)
    const h = Math.max(close-position(start)-1,min)
    const y = close-h
    const caption = day(end)+' · '+(unknown?'Start unknown':duration(end-start))
    sectionData.items.push({ ticket,y,col:grid.flow?0:grid.index.get(ticket.lane)!,time:{height:h,unknown,caption} })
  }
  split(sectionData.items)
  sectionData.breaks = []
  const step = [1,2,3,6,12,24].find(n=>n*pph>=30) ?? 24
  const format = new Intl.DateTimeFormat(undefined,{ hour:'2-digit',minute:'2-digit',hourCycle:'h23' })
  let prior = '', nextLabel = 0
  for (const part of scale) {
    if (part.idle) {
      const ms = part.end-part.start
      const label = ms>=20*hour ? 'Gap · '+duration(ms) : ''
      sectionData.breaks.push({y:part.y,height:part.height,label})
      continue
    }
    for (const t of localTicks(part,step)) {
      const y = position(t)
      // Adjacent segments share an endpoint. A compressed gap can also crowd two distinct ticks.
      if (y < nextLabel) continue
      const date = day(t), title = prior===date ? '' : date
      sectionData.labels.push({ y,title,sub:format.format(t),rule:!!prior && prior!==date })
      nextLabel = y + (title ? 32 : 16)
      prior = date
    }
  }
  sectionData.height = Math.max(height,nextLabel)
  return sectionData
}

function forward(view: BuildView, reads: GanttReads, grid: Layout['grid'], span:number, pph:number) {
  const plan = section(), backlog = section()
  const waves = new Map<number,Ticket[]>()
  for (const ticket of view.board.sections.plan) {
    const id = ticket.wave ?? Infinity
    if (!waves.has(id)) waves.set(id,[])
    waves.get(id)!.push(ticket)
  }
  let y = 40
  for (const [wave,tickets] of [...waves].sort(([a],[b])=>a-b)) {
    y+=8.4
    plan.labels.push({ y,title:Number.isFinite(wave)?'W'+wave:'W?',sub:String(tickets.length),rule:true })
    const slots = Array<number>(grid.n).fill(y)
    let bottom = y+31
    for (const ticket of tickets) {
      const col = grid.flow ? slots.indexOf(Math.min(...slots)) : grid.index.get(ticket.lane)!
      const est = clock(view,ticket,reads)?.estimate
      const height = Math.max(Math.min((est??0)/hour,24*30)*pph,span>2?4:line)
      const caption = est===undefined ? 'Estimate unknown' : '≈ '+duration(est)
      plan.items.push({ ticket,y:slots[col],col,time:{ height,caption,unknown:est===undefined } })
      slots[col] += height+7
      bottom = Math.max(bottom,slots[col])
    }
    y = bottom+7
  }
  plan.height = plan.items.length ? y+14 : 140
  const slots = Array<number>(grid.n).fill(40)
  for (const ticket of view.board.sections.nq) {
    const col = grid.flow ? slots.indexOf(Math.min(...slots)) : grid.index.get(ticket.lane)!
    backlog.items.push({ ticket,col,y:slots[col] })
    slots[col]+=136.2
    backlog.height = Math.max(backlog.height,slots[col]+14)
  }
  return { plan,nq:backlog }
}

function gantt(view: BuildView, {span,minimized}: Settings, reads: GanttReads): Layout {
  const { root,board } = view, grid = columns(board,root.clientWidth)
  const pph = span<=1 ? 18 : Math.max(.45,Math.max(300,root.clientHeight-86)/(span*11))
  const now = section(), slots = Array<number>(grid.n).fill(42)
  if (!minimized) board.sections.now.forEach((ticket,i)=>{
    const est = clock(view,ticket,reads)?.estimate, col = i%grid.n
    const height = est ? Math.max(Math.min(14*pph,est*pph/hour),line+Math.min(48,est*3.2/hour)) : line
    const caption = est ? '≈ '+duration(est) : 'Estimate unknown'
    now.items.push({ticket,col,y:slots[col],time:{height,caption,unknown:!est}})
    slots[col]+=height+14
    now.height=Math.max(now.height,slots[col]-2)
  })
  if (!now.items.length) now.height = minimized ? 38 : 86
  const spacing:Layout['spacing'] = { ch:122.2,gap:14,pitch:136.2,mode:'full' }
  return { timeAxis:true,grid,spacing,now,hist:history(view,reads,grid,span,pph),...forward(view,reads,grid,span,pph) }
}

/** Render timing evidence in the installed Build shell, with V0 gap compression and split overlap lanes. */
export function buildGantt(reads: GanttReads = {}) {
  return axisView((view,settings)=>gantt(view,settings,reads),reads.runs)
}
