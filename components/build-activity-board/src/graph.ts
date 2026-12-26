// The renderer stays optional, unlike in Aiur V0 (packages/aiur-build-activity at be8676b3), which registered it for every installation.
import type { ActivityBoard, ActivityInput, GraphContext } from './views.ts'

/** The part that the graph needs of one feature, as `projectScope` of Build Order returns it for the current reader. */
export type BuildOrder = {
  revision: string, feature: string, complete: boolean
  tickets: readonly { id: string, title: string, url: string, wave?: number, external: boolean }[]
  links: readonly { kind: string, from: string, to: string }[]
  /** restricted says that something hidden holds the ticket. It never says what. */
  holds: readonly ({ ticket: string, on: string, kind: string } | { ticket: string, restricted: true })[]
}
/** One order with the repository, grant and revision of the board data that it belongs to. null when nobody has it. */
export type OrderSource = ActivityInput['access'][number] & { order: BuildOrder | null }

/** What the renderer shows. onBoard lists the tickets that can be selected in the current filter. keepZoom saves a zoom for this order only. */
export type GraphState = { order: BuildOrder, selected: string | null, zoom: number, onBoard: ReadonlySet<string>, keepZoom(value: number): void }
/** What the renderer reports. select and open return false when the ticket is not on the board. After dispose they do nothing. */
export type GraphEvents = { select(id: string): boolean, open(id: string, origin: HTMLElement): boolean }
/** Any graph library, wrapped by the host. */
export type GraphRenderer = (host: HTMLElement, events: GraphEvents) => { update(state: GraphState): void, dispose(): void }

/**
 * Add the Build Order view to a mounted board. load runs at the first visit of the graph, so a visit of the list loads nothing.
 * Nothing here reads a tracker or asks for a missing order. Holds are also written as text, which stays when the renderer fails.
 * Zoom is kept while the order has the same revision. The renderer stays mounted for a new revision under the same grant.
 */
export function attachBuildOrder(board: Pick<ActivityBoard, 'attachGraph'>, { source, load }: { source: OrderSource | null, load(): Promise<GraphRenderer> }) {
  type Visit = { host: HTMLElement, context: GraphContext, canvas: HTMLElement, text: HTMLElement, failed?: boolean, view?: ReturnType<GraphRenderer> }
  let current = source, visit: Visit | undefined, renderer: GraphRenderer | undefined, loading: Promise<void> | undefined, zoom = { key: '', value: 1 }

  /** The order, only if the board still shows the same access and data. */
  function readable({ access }: GraphContext) {
    const frames = access.filter(({ repository }) => repository === current?.repository)
    return frames.length && frames.every(({ grant, revision }) => grant === current!.grant && revision === current!.revision) ? current!.order : null
  }
  /** The board or the order has a newer revision under the same grant. The host gives the other one in the same turn. */
  const halfway = ({ access }: GraphContext) => {
    const frames = access.filter(({ repository }) => repository === current?.repository)
    return !!current?.order && frames.length > 0 && frames.every(({ grant }) => grant === current!.grant)
  }
  const ticketOf = ({ rows }: GraphContext, id: string) => {
    const found = rows.filter(({ identity }) => identity.kind === 'ticket' && identity.repository === current?.repository && identity.id === id)
    // Two generations of one number are different work, and the order cannot tell which one it means.
    return found.length === 1 ? found[0].identity : undefined
  }
  const keyOf = ({ revision, feature }: BuildOrder) => JSON.stringify([current?.repository, current?.grant, feature, revision])

  function close(mine: Visit) {
    const { view } = mine
    mine.view = undefined
    try { view?.dispose() } catch { /* The board goes on without it. */ }
    mine.canvas.replaceChildren()
  }
  function draw(mine: Visit, late = false) {
    if (visit !== mine) return
    const { context, text } = mine, order = readable(context), doc = text.ownerDocument
    const say = (words: string) => { const line = doc.createElement('p'); line.textContent = words; return line }
    if (!order) {
      // Until the end of the turn select and open are refused. Then the old order goes away.
      if (!late && mine.view && halfway(context)) return void Promise.resolve().then(() => { if (!readable(mine.context)) draw(mine, true) })
      close(mine)
      return text.replaceChildren(say('Build order unavailable'))
    }
    const key = keyOf(order)
    if (zoom.key !== key) zoom = { key, value: 1 }
    const kept = zoom
    const names = new Map(order.tickets.map(({ id, title }) => [id, '#' + id + ' ' + title])), name = (id: string) => names.get(id) ?? '#' + id
    const holds = order.holds.map(hold => say('on' in hold ? name(hold.ticket) + ' waits for ' + (hold.kind === 'gate' ? 'gate ' + hold.on : name(hold.on)) : name(hold.ticket) + ' waits for something you cannot see'))
    text.replaceChildren(...mine.failed ? [say('The graph could not be shown')] : [], ...order.complete ? [] : [say('Some related work is not shown')], ...holds)
    if (!renderer || mine.failed) return
    const onBoard = new Set(order.tickets.map(({ id }) => id).filter(id => ticketOf(context, id)))
    const chosen = context.rows.find(row => row.selected)?.identity, selected = chosen && onBoard.has(chosen.id) && ticketOf(context, chosen.id) === chosen ? chosen.id : null
    try {
      mine.view ??= mount(mine, renderer)
      mine.view.update({ order, selected, zoom: kept.value, onBoard,
        keepZoom(value) { if (visit === mine && mine.view && zoom === kept && Number.isFinite(value) && value > 0) kept.value = value } })
    } catch {
      mine.failed = true
      close(mine)
      draw(mine)
    }
  }
  function mount(mine: Visit, create: GraphRenderer) {
    let view: ReturnType<GraphRenderer> | undefined
    const live = () => visit === mine && !!view && mine.view === view
    const use = (id: string, act: (identity: NonNullable<ReturnType<typeof ticketOf>>) => void) => {
      const order = live() && readable(mine.context), identity = order && order.tickets.some(ticket => ticket.id === id) && ticketOf(mine.context, id)
      if (identity) act(identity)
      return !!identity
    }
    view = create(mine.canvas, {
      select: id => use(id, identity => mine.context.select(identity)),
      open: (id, origin) => use(id, identity => mine.context.open(identity, origin)),
    })
    return view
  }

  const detach = board.attachGraph({
    render(context) {
      if (visit?.host === context.host) { visit.context = context; return draw(visit) }
      const doc = context.host.ownerDocument, canvas = doc.createElement('div'), text = doc.createElement('div')
      context.host.replaceChildren(canvas, text)
      const mine: Visit = visit = { host: context.host, context, canvas, text }
      draw(mine)
      // A failed load is tried again at the next visit only.
      loading ??= Promise.resolve().then(load).then(loaded => { renderer = loaded }, () => { loading = undefined })
      if (!renderer) void loading.then(() => { mine.failed ||= !renderer; draw(mine) })
    },
    hide() {
      const mine = visit
      visit = undefined
      if (mine) close(mine)
    },
  })
  return {
    /** Replace the order, for example after new board data. An order of other data is not shown. */
    update(next: OrderSource | null) { current = next; if (visit) draw(visit) },
    /** Remove the graph. The board shows the list with the same selection. */
    detach,
  }
}
