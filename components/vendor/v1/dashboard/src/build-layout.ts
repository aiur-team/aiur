// Port of build-home/{state,columns,band-layout,layout}.js at be8676b3. See build-timeline.css.
import type { Board, Ticket } from './build-board.ts'

type Mode = 'full' | 'line' | 'mini' | 'bar'
type Row = {
  ticket: Ticket, col: number, y: number
  time?: { height: number, caption: string, unknown?: boolean, lane?: number, columns?: number }
}
type Label = { y: number, title: string, sub: string, rule: boolean }
type Section = {
  items: Row[], labels: Label[], height: number
  breaks?: { y:number, height:number, label:string }[]
}
const full = 9.4 * 13
const empty = (): Section => ({ items: [], labels: [], height: 0 })
const date = (ms?: number) => {
  if (ms === undefined) return
  const d = new Date(ms)
  return d.setHours(0,0,0,0)
}

/** @internal */
export function columns(board: Board, width: number) {
  const gutter = width < 640 ? 46 : 84
  const avail = Math.max(1,width - gutter - 14)
  const lanes = [...new Set(Object.values(board.sections).flat().map(t=>t.lane))]
  const count = Math.max(1,lanes.length)
  const flow = avail / Math.max(4,count) < 62 || (avail - 16*(count-1)) / count < 62
  const n = flow ? Math.max(1,Math.floor(avail / 140)) : count
  const gap = flow ? 10 : 16
  const w = Math.min(flow ? Infinity : 520,(avail-gap*(n-1))/n)
  const left = (index: number) => gutter + index*(w + gap)
  const index = new Map(lanes.map((lane,i)=>[lane,i]))
  return { gutter, avail, lanes, flow, n, gap, w, left, index }
}

function pack(tickets: Ticket[], grid: ReturnType<typeof columns>) {
  const items: Row[] = []
  const used = new Set<number>()
  let y = 0
  for (const ticket of tickets) {
    const lane = grid.index.get(ticket.lane)!
    if (grid.flow ? used.size === grid.n : used.has(lane)) {
      used.clear()
      y++
    }
    const col = grid.flow ? used.size : lane
    used.add(col)
    items.push({ ticket, col, y })
  }
  return { items, rows: items.length ? y+1 : 0 }
}

function scale(hist: Ticket[], grid: ReturnType<typeof columns>, span: number, height: number) {
  let ch = full, gap = 14
  if (span > 1) {
    const days = [...new Set(hist.flatMap(t=>date(t.end) ?? []))]
    const start = days.at(-Math.min(days.length,span)) ?? 0
    const recent = hist.filter(t=>t.end !== undefined && t.end >= start)
    const target = Math.max(300,height-86) / Math.max(1,pack(recent,grid).rows)
    gap = Math.max(2,Math.min(14,target*.18))
    ch = Math.min(full,Math.max(5,target-gap))
  }
  const mode: Mode = ch >= full ? 'full' : ch >= 32.5 ? 'line' : ch >= 22 ? 'mini' : 'bar'
  return { mode,ch,gap,pitch:ch+gap }
}

function layoutRows(tickets: Ticket[], grid: ReturnType<typeof columns>, pitch: number, y = 40) {
  const { items,rows } = pack(tickets,grid)
  for (const row of items) row.y = y + pitch*row.y
  return { items,bottom:y + pitch*rows }
}

function history(hist: Ticket[], grid: ReturnType<typeof columns>, spacing: ReturnType<typeof scale>): Section {
  const { items,bottom } = layoutRows(hist,grid,spacing.pitch)
  const labels: Label[] = []
  let prior: number | undefined
  for (const { ticket,y } of items) {
    const at = date(ticket.end)
    if (at === prior || y < (labels.at(-1)?.y ?? -40) + 32) continue
    const d = new Date(at!)
    labels.push({ y,title:d.toLocaleDateString(undefined,{ month:'short',day:'numeric' }),
      sub:d.toLocaleDateString(undefined,{ weekday:'short' }),rule:labels.length > 0 })
    prior = at
  }
  return { items,labels,height:items.length ? bottom + spacing.gap : 140 }
}

function planned(plan: Ticket[], grid: ReturnType<typeof columns>, spacing: ReturnType<typeof scale>) {
  const group = new Map<number,Ticket[]>()
  for (const ticket of plan) {
    const key = ticket.wave ?? Infinity
    if (!group.has(key)) group.set(key,[])
    group.get(key)!.push(ticket)
  }
  const output = empty()
  let y = 40
  for (const [wave,rows] of [...group].sort(([a],[b])=>a-b)) {
    y += spacing.gap * .6
    const known = Number.isFinite(wave)
    output.labels.push({ y, title:known ? 'W'+wave : 'W?', sub:String(rows.length),rule:!known || wave>1 })
    const { items,bottom } = layoutRows(rows,grid,spacing.pitch,y)
    for (const row of items) output.items.push(row)
    y = Math.max(bottom,y+31)
  }
  output.height = output.items.length ? y+spacing.gap : 140
  return output
}

function live(rows: Ticket[], grid: ReturnType<typeof columns>, spacing: ReturnType<typeof scale>, minimized: boolean) {
  const output = empty()
  const cols = Math.max(1,Math.min(rows.length,Math.floor((grid.avail+grid.gap)/(grid.w+grid.gap))))
  if (!minimized) rows.forEach((ticket,i) => {
    output.items.push({ ticket,col:i%cols,y:42+Math.floor(i/cols)*spacing.pitch })
  })
  output.height = minimized ? 38 : rows.length ? output.items.at(-1)!.y + spacing.ch + 12 : 86
  return output
}

/** @internal */
export function layout(board: Board, width: number, height: number, span: number, minimized: boolean) {
  const grid = columns(board,width)
  const { hist, plan, nq, now } = board.sections
  const chronological = [...hist].reverse()
  const spacing = scale(chronological,grid,span,height)
  const backlog = layoutRows(nq,grid,spacing.pitch)
  return {
    timeAxis:false,grid,spacing,
    hist:history(chronological,grid,spacing),
    now:live(now,grid,spacing,minimized),
    plan:planned(plan,grid,spacing),
    nq:{ items:backlog.items,labels:[],height:nq.length ? backlog.bottom + spacing.gap : 0 } as Section,
  }
}
