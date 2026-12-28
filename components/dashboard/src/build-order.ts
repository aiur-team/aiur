// Adapted from build-home/build-order.js at be8676b3. The owner supplies a held, authorized projection.
import { attachBuildOrder, type BuildOrder, type GraphRenderer } from '../../build-activity-board/src/graph.ts'
import type { OrderReview } from '../../group-build-order/renderer/review.ts'
import type { BuildStamp, BuildView } from './build.ts'
import type { Ticket } from './build-board.ts'
import { node, orderReady } from './build-dom.ts'
import { reading, type RunReads } from './build-readings.ts'

/** Use the exact scoped order and ticket generations that fed projectPlanning. No tracker reads on tab change. */
export type BuildOrderRead = {
  stamp: BuildStamp
  feature: string
  order: BuildOrder
  bindings: readonly { id: string, generation: string }[]
}

/** A locally installed renderer can be loaded on the first visit. The text holds survive a failed load. */
export type OrderViewer = {
  read(): BuildOrderRead | null
  load?(): Promise<Pick<typeof import('../../group-build-order/renderer/review.ts'),'reviewOrder'>>
  runs?: RunReads
}

function visible(view: BuildView, source: BuildOrderRead | null) {
  if (!source || !view.accepts(source.stamp)) return
  const { order, bindings, feature } = source
  if (order.revision !== view.stamp.orderRevision || order.complete !== view.board.orderComplete ||
      !feature.trim() || order.feature !== feature || !view.stamp.activityRevision?.trim()) return
  const pins = new Map(bindings.map(b=>[b.id,b.generation]))
  const members = new Map(order.tickets.map(t=>[t.id,t]))
  const rows = Object.values(view.board.sections).flat()
  const visible = new Map(rows.map(row=>[row.id,row]))
  if (pins.size !== bindings.length || members.size !== order.tickets.length || rows.length !== visible.size) return
  for (const row of rows) {
    const subject = members.get(row.id)
    if (!subject || subject.external || row.identity.generation !== pins.get(row.id) ||
        (order.complete && subject.wave !== row.wave) || (row.feature && row.feature !== feature)) return
  }
  const tickets = rows.map(({ id,title,wave }) => ({ id,title,wave,external:false,url:'' }))
  const links = order.links.filter(edge => visible.has(edge.from) && visible.has(edge.to))
  const holds: BuildOrder['holds'][number][] = []
  const hidden = new Set<string>()
  for (const hold of order.holds) {
    if (!visible.has(hold.ticket)) continue
    if ('restricted' in hold || hold.kind !== 'gate' && !visible.has(hold.on)) {
      hidden.add(hold.ticket)
    } else holds.push(hold)
  }
  for (const ticket of hidden) holds.push({ ticket,restricted:true })
  const complete = order.complete && tickets.length === members.size && !hidden.size
  const access = { repository:view.stamp.repository, grant:view.stamp.grant, revision:view.stamp.activityRevision }
  return { rows,visible,access,order:{ revision:order.revision,feature,tickets,links,holds,complete } }
}

function state(row: Ticket): OrderReview['tickets'][number]['state'] {
  if (row.sec === 'hist') return row.status === 'not_planned' ? 'not_planned' : 'closed'
  if (row.paused) return 'paused'
  if (row.queueHeld) return 'held'
  if (row.blocked) return 'blocked'
  if (row.sec === 'now') return 'active'
  if (row.sec === 'plan' && row.qpos === null) return 'unranked'
  return row.qpos === null ? 'open' : 'queued'
}

function render(view: BuildView, source: OrderViewer, board: NonNullable<ReturnType<typeof visible>>) {
  const { order,visible,rows,access } = board
  async function load(): Promise<GraphRenderer> {
    if (!view.current()) throw Error('Stale view')
    const { reviewOrder } = await (source.load?.() ?? import('../../group-build-order/renderer/review.ts'))
    return (root,events) => ({
      update({ order,onBoard }) {
        if (!view.current()) return
        const tickets = order.tickets.map(({ id,title,wave }) => {
          const row = visible.get(id)!
          const progress = reading(view,row,source.runs)?.percent
          return { id,title,wave,progress,generation:row.identity.generation,lane:row.lane,state:state(row) }
        })
        const links: OrderReview['links'][number][] = []
        for (const { from,to,kind } of order.links) {
          if (kind === 'depends_on' || kind === 'serializes_with') links.push({ from,to,kind })
        }
        if (!view.current()) return
        const review = { ...order,repository:access.repository,tickets,links }
        const open = (row: { id:string }, origin: HTMLElement) => {
          if (view.current() && onBoard.has(row.id)) events.open(row.id,origin)
        }
        reviewOrder(root,review,view.interactive ? open : undefined)
        view.root.dispatchEvent(new Event(orderReady))
      },
      dispose() { root.replaceChildren() },
    })
  }
  const mounted = attachBuildOrder({
    attachGraph(graph) {
      graph.render({
        host:view.root,access:[access],rows,selected:null,select(){},
        open(key,origin) { if (view.current()) view.open(key.id,key.generation,origin) },
      })
      return () => graph.hide()
    },
  },{source:{...access,order},load})
  if (view.signal.aborted) mounted.detach()
  else view.signal.addEventListener('abort',mounted.detach,{once:true})
}

/** Connect a cached projectScope to Activity's graph hook and the optional Build Order web renderer. */
export function buildOrder(source: OrderViewer) {
  return (view: BuildView) => {
    if (!view.current()) return
    const board = visible(view,source.read())
    if (!view.current()) return
    view.root.classList.add('bd-bo')
    if (!board) return view.root.append(node('p','kb-unavailable','Build order unavailable'))
    if (!board.rows.length) return view.root.append(node('p','kb-unavailable','No matching tickets'))
    render(view,source,board)
  }
}
