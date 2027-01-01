// List, Kanban and timeline of Aiur V0, packages/aiur-build-activity at be8676b3 (MIT, Aiur contributors).
// The class names, columns, paging step and compressed idle time follow it. It reads no tracker and loads no graph.
import { projectActivity } from './selection.ts'

type Input = Parameters<typeof projectActivity>[0]
type Projection = ReturnType<typeof projectActivity>
type State = Projection['state']
type Action = NonNullable<Input['action']>

/** One visible ticket or job, as the merged selection projects it. */
export type ActivityRow = Projection['rows'][number]
/** Repository, grant, kind, ID and generation. Two equal numbers can be different work. */
export type ActivityIdentity = ActivityRow['identity']
/** The authorized local data. The host replaces it as a whole, also when access changes. */
export type ActivityInput = Pick<Input, 'access' | 'snapshots' | 'asOfMs' | 'maxAgeMs'>
/** What an optional graph gets. select and open do nothing after the reader left this graph or it was removed. */
export type GraphContext = {
  host: HTMLElement, access: ActivityInput['access'], rows: readonly ActivityRow[], selected: ActivityIdentity | null
  select(identity: ActivityIdentity): void
  open(identity: ActivityIdentity, origin: HTMLElement): void
}
/**
 * An optional view that the host adds. render is called again for each change and may keep its own nodes in host.
 * hide is called when the reader leaves the graph and when the graph or the board is removed, so it can be called twice.
 */
export type GraphView = { render(context: GraphContext): void, hide(): void }

/** Local data and optional host parts for one mounted board. */
export type ActivityOptions = ActivityInput & {
  state?: Partial<State>
  /** When the work ran. The timeline lists work without a start, and a finished ticket without an end, under its own heading. */
  times?(identity: ActivityIdentity): { startMs: number, endMs: number | null } | undefined
  /** A picture or other extra for one card, asked once for each update. Without it, or if it fails, the card is plain text. */
  media?(row: ActivityRow): HTMLElement | undefined
  onOpen?(identity: ActivityIdentity, view: State['view'], origin: HTMLElement): void
  onState?(state: State): void
}

const HOUR = 3_600_000, STEP = 40, BREAK = 30, PER_HOUR = 36, SMALLEST = 34
const columns = [['plan', 'To do'], ['nq', 'Backlog'], ['Open', 'Open'], ['Active', 'In progress'], ['Done', 'Done'], [null, 'Other work']] as const
const names = { list: 'List', kanban: 'Board', timeline: 'Timeline', graph: 'Build Order' }
const keyOf = ({ repository, grant, kind, id, generation }: ActivityIdentity) => JSON.stringify([repository, grant, kind, id, generation])
const time = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const label = ({ identity: { kind, id }, title }: ActivityRow) => (kind === 'job' ? 'Job ' : '#') + id + ' ' + title

function stateLabel({ lifecycle, end, status }: ActivityRow) {
  if (end === undefined) return lifecycle ?? 'No ticket'
  return (status === 'not_planned' ? 'Not planned' : 'Closed') + ' · ' + new Date(end).toISOString().split('T')[0]
}

/** Every reason that holds this work, in words. Unknown evidence is said and never shown as ready. */
function reasons({ lifecycle, pauses, blockers, dependency, stalled, queueHeld }: ActivityRow) {
  const said = ({ reason, step }: { reason: string, step?: string }) => step ? reason + ' (' + step + ')' : reason
  return [...queueHeld ? ['Queue hold'] : [], ...pauses.map(cause => 'Paused: ' + said(cause)), ...blockers.map(cause => 'Blocked: ' + said(cause)),
    ...dependency === 'unmet' ? ['Waits for other work'] : dependency === 'outside' ? ['Waits for work outside this view'] : [],
    ...dependency === 'incomplete' && lifecycle !== 'Done' ? ['Dependencies unknown'] : [], ...stalled ? ['No progress'] : []]
}

/** Vertical time as in V0. An idle stretch of more than three hours becomes a short break. */
function scale(spans: readonly { startMs: number, endMs: number }[]) {
  const parts: { from: number, to: number, top: number, bottom: number }[] = []
  let top = 0, now = -Infinity
  for (const { startMs, endMs } of [...spans].sort((a, b) => a.startMs - b.startMs)) {
    if (now > -Infinity && startMs > now) {
      const height = startMs - now > 3 * HOUR ? BREAK : (startMs - now) / HOUR * PER_HOUR
      parts.push({ from: now, to: startMs, top, bottom: top += height })
    }
    const from = Math.max(now, startMs)
    if (endMs > from) parts.push({ from, to: endMs, top, bottom: top += (endMs - from) / HOUR * PER_HOUR })
    now = Math.max(from, endMs)
  }
  return (at: number) => {
    const part = parts.findLast(({ from }) => from <= at)
    return part ? part.top + Math.min(1, (at - part.from) / (part.to - part.from)) * (part.bottom - part.top) : 0
  }
}

const styles = `
.aiur-build-activity{--fg:var(--aiur-activity-text,CanvasText);--surface-2:var(--aiur-activity-surface,Canvas);--line:var(--aiur-activity-line,color-mix(in srgb,CanvasText 24%,Canvas));--accent:var(--aiur-activity-accent,Highlight);--muted:color-mix(in srgb,var(--fg) 70%,var(--surface-2));min-width:0;color:var(--fg);font:13px/1.45 var(--sans,system-ui,sans-serif)}
.aiur-build-activity .activity-viewport{overflow:auto;max-height:var(--aiur-activity-viewport-height,72vh);container-type:inline-size}
.aiur-build-activity :is(h3,p){margin:0}
.aiur-build-activity :is(.lr,.bd-card){cursor:pointer;overflow-wrap:anywhere;box-sizing:border-box}
.aiur-build-activity :is(.lr,.bd-card,.activity-viewport):focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.aiur-build-activity [aria-current=true]{box-shadow:inset 3px 0 0 var(--accent)}
.aiur-build-activity .lr{display:grid;grid-template-columns:7rem minmax(0,1.6fr) minmax(0,.8fr) minmax(0,1.4fr);gap:.2rem .8rem;padding:.5rem 1rem;border-bottom:1px solid var(--line)}
.aiur-build-activity .lr-h{cursor:default;font-weight:700}
.aiur-build-activity :is(.lr-mu,.activity-status){color:var(--muted)}
.aiur-build-activity .kb{display:flex;align-items:flex-start;gap:12px;padding:16px;width:max-content;min-width:100%;box-sizing:border-box}
.aiur-build-activity .kb-col{flex:none;width:clamp(148px,calc((100cqi - 56px)/2.5),340px);display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line);box-sizing:border-box}
.aiur-build-activity .kb-h{display:flex;padding:2px 4px 4px;font-size:.75rem;letter-spacing:.06em;text-transform:uppercase}
.aiur-build-activity .kb-h em{margin-left:auto;font-style:normal;color:var(--muted)}
.aiur-build-activity .bd-card{border:1px solid var(--line);border-radius:.65rem;background:var(--surface-2);padding:.45rem .6rem}
.aiur-build-activity .bd-title{font-weight:600}
.aiur-build-activity .bd-media :is(img,video){display:block;max-width:100%;height:auto;border-radius:.4rem}
.aiur-build-activity .kb-empty{padding:14px 6px;text-align:center;color:var(--muted);border:1px dashed var(--line);border-radius:9px}
.aiur-build-activity .activity-timeline{display:flex;gap:8px;padding:12px;min-width:max-content}
.aiur-build-activity .activity-lane{position:relative;min-width:165px;max-width:340px;flex:1}
.aiur-build-activity .activity-lane .bd-card{position:absolute;overflow:hidden;padding:.3rem .5rem}
.aiur-build-activity .activity-unplaced{display:grid;gap:6px;padding:12px;max-width:340px}
.aiur-build-activity .activity-status{padding:.6rem 1rem}
@container (max-width:520px){.aiur-build-activity .lr{grid-template-columns:minmax(0,1fr)}.aiur-build-activity .lr-h{display:none}}
`

/**
 * Show one local projection as list, board or timeline in a host element. Changing the view reads nothing.
 * Selection and keyboard focus follow the same ticket through a new view, order or snapshot.
 * @returns A handle for the host, or `invalid_snapshot` before anything was mounted.
 */
export function mountActivityViews(root: HTMLElement, options: ActivityOptions) {
  const { times, media, onOpen, onState } = options, doc = root.ownerDocument
  const input = ({ access, snapshots, asOfMs, maxAgeMs }: ActivityInput): ActivityInput => ({ access, snapshots, asOfMs, maxAgeMs })
  function project(data: ActivityInput, state?: Partial<State>, action?: Action) {
    try { return projectActivity({ ...data, state, action }) } catch { return undefined }
  }
  // A graph is added later, so a saved graph view starts as the list. So does a view that nobody knows.
  const wanted = options.state?.view, first = project(input(options), { ...options.state, view: wanted === 'kanban' || wanted === 'timeline' ? wanted : 'list' })
  if (!first) return 'invalid_snapshot' as const

  let data = input(options), shown: Projection | undefined = first, graph: GraphView | undefined, done = STEP
  const element = (tag: string, className = '', text = '') => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text) node.textContent = text
    return node
  }
  const region = element('section', 'bd-root aiur-build-activity'), viewport = element('div', 'activity-viewport'), status = element('p', 'activity-status')
  region.setAttribute('aria-label', 'Build activity')
  status.setAttribute('role', 'status')
  // Focus has a place to go when its ticket disappears.
  viewport.setAttribute('tabindex', '-1')
  region.append(element('style', '', styles), viewport, status)
  root.append(region)

  const lifetime = new AbortController(), signal = lifetime.signal
  const extras = new Map<string, HTMLElement | undefined>(), nodes = new Map<string, HTMLElement>(), rows = new WeakMap<object, ActivityRow>(), scrolls = new Map<string, [number, number]>()
  let painted: State['view'] | undefined

  /** The ticket that a node inside the board belongs to. */
  function owner(target: EventTarget | Element | null) {
    let row: ActivityRow | undefined, inside = false
    for (let node = target as HTMLElement | null; node; node = node.parentElement) {
      row ??= rows.get(node)
      if (node === viewport) inside = true
    }
    return { inside, row }
  }
  function mark(node: HTMLElement, row: ActivityRow) {
    const why = reasons(row)
    node.setAttribute('tabindex', '0')
    node.setAttribute('aria-label', [label(row), stateLabel(row), ...why].join(', '))
    if (row.selected) node.setAttribute('aria-current', 'true')
    rows.set(node, row)
    nodes.set(keyOf(row.identity), node)
    return why
  }
  function card(row: ActivityRow) {
    const style = row.status === 'not_planned' ? ' np' : row.lifecycle === 'Done' && !row.status ? ' completed' : ''
    const node = element('div', 'bd-card' + style), why = mark(node, row)
    node.setAttribute('role', 'button')
    // Ask the host once for each update, so a new view or order loads no picture again.
    const key = keyOf(row.identity)
    let extra = extras.get(key)
    if (!extras.has(key)) {
      try { extra = media?.(row) } catch { /* The text is enough. */ }
      extras.set(key, extra)
      // A picture that cannot be loaded leaves the text card, also when it fails while another view is shown.
      const mine = extra
      mine?.addEventListener('error', () => {
        if (extras.get(key) === mine) extras.set(key, undefined)
        mine.parentElement?.remove()
      }, { signal, capture: true })
    }
    if (extra) { const slot = element('div', 'bd-media'); slot.append(extra); node.append(slot) }
    node.append(element('div', 'bd-title', label(row)))
    if (row.end !== undefined) node.append(element('div', 'lr-mu', stateLabel(row)))
    for (const text of [...why, ...row.impact === undefined ? [] : [row.impact + ' waiting for this']]) node.append(element('div', 'lr-mu', text))
    return node
  }

  function list(all: readonly ActivityRow[]) {
    const table = element('div', 'bd-list')
    table.setAttribute('role', 'table')
    table.setAttribute('aria-label', 'Work')
    const line = (cells: string[], role: string, className: string) => {
      const node = element('div', className)
      node.setAttribute('role', 'row')
      for (const text of cells) { const cell = element('span', '', text); cell.setAttribute('role', role); node.append(cell) }
      return node
    }
    table.append(line(['Work', 'Title', 'State', 'Waits for'], 'columnheader', 'lr lr-h'))
    for (const row of all) {
      const { identity: { kind, id, repository }, title } = row
      const node = line([(kind === 'job' ? 'Job ' : '#') + id, title + ' · ' + repository, stateLabel(row), reasons(row).join(' · ')], 'cell', 'lr')
      mark(node, row)
      table.append(node)
    }
    return table
  }

  function kanban(all: readonly ActivityRow[], held: string) {
    const board = element('div', 'kb')
    // The focused and the selected ticket stay on the board, however old they are.
    const history = all.filter(row => row.lifecycle === 'Done').sort((a, b) => (b.end ?? -1) - (a.end ?? -1))
    const last = history.findLastIndex(row => row.selected || keyOf(row.identity) === held)
    done = Math.max(done, Math.ceil((last + 1) / STEP) * STEP)
    for (const [lifecycle, name] of columns) {
      const mine = lifecycle === 'Done' ? history : all.filter(row => (row.planning?.section ?? row.lifecycle) === lifecycle)
      if (!mine.length && (lifecycle === null || lifecycle === 'nq' || lifecycle === 'Open' ||
          (lifecycle === 'plan' && all.some(row => row.lifecycle === 'Open' && !row.planning)))) continue
      if (lifecycle === 'plan') mine.sort((a, b) => (a.planning?.position ?? Infinity) - (b.planning?.position ?? Infinity))
      const visible = lifecycle === 'Done' ? mine.slice(0, done) : mine
      const column = element('section', 'kb-col'), heading = element('h3', 'kb-h', name)
      column.setAttribute('aria-label', name + ', ' + mine.length + (mine.length === 1 ? ' item' : ' items'))
      heading.append(element('em', '', String(mine.length)))
      column.append(heading, ...visible.map(card))
      if (!mine.length) column.append(element('div', 'kb-empty', 'Nothing here'))
      if (visible.length < mine.length) {
        const more = element('button', 'lr-more kb-more', 'Show ' + Math.min(STEP, mine.length - visible.length) + ' more')
        more.setAttribute('type', 'button')
        more.addEventListener('click', () => { done += STEP; paint(); nodes.get(keyOf(mine[visible.length].identity))?.focus() }, { signal })
        nodes.set('more', more)
        column.append(more)
      }
      board.append(column)
    }
    return board
  }

  function timeline(all: readonly ActivityRow[]) {
    const placed: { row: ActivityRow, startMs: number, endMs: number }[] = [], unplaced: ActivityRow[] = []
    for (const row of all) {
      let span: ReturnType<NonNullable<typeof times>>
      try { span = times?.({ ...row.identity }) } catch { /* It is listed without a time. */ }
      const startMs = span?.startMs, endMs = span?.endMs ?? (row.lifecycle === 'Done' ? undefined : data.asOfMs)
      if (time(startMs) && time(endMs) && startMs <= endMs) placed.push({ row, startMs, endMs })
      else unplaced.push(row)
    }
    const view = element('div'), lanes = element('div', 'activity-timeline'), at = scale(placed)
    for (const lane of new Set(placed.map(({ row }) => row.lane))) {
      const column = element('section', 'activity-lane'), heading = element('h3', '', lane ?? 'Unsorted')
      column.setAttribute('aria-label', lane ?? 'Unsorted')
      column.append(heading)
      // Work that overlaps shares the width of its lane.
      const mine = placed.filter(({ row }) => row.lane === lane).sort((a, b) => a.startMs - b.startMs), ends: number[] = [], tracks: number[] = []
      const boxes = mine.map(({ row, startMs, endMs }) => ({ row, top: at(startMs), height: Math.max(SMALLEST, at(endMs) - at(startMs)) }))
      for (const { top, height } of boxes) {
        const free = ends.findIndex(end => end <= top), track = free < 0 ? ends.length : free
        ends[track] = top + height
        tracks.push(track)
      }
      for (const [i, { row, top, height }] of boxes.entries()) {
        const node = card(row), width = 100 / ends.length
        for (const [name, value] of [['top', 28 + top + 'px'], ['height', height - 2 + 'px'], ['left', tracks[i] * width + '%'], ['width', 'calc(' + width + '% - 4px)']]) node.style.setProperty(name, value)
        column.append(node)
      }
      column.style.setProperty('height', 28 + Math.max(...ends) + 'px')
      lanes.append(column)
    }
    if (placed.length) view.append(lanes)
    if (unplaced.length) {
      const rest = element('section', 'activity-unplaced')
      rest.setAttribute('aria-label', 'Time unavailable')
      rest.append(element('h3', '', 'Time unavailable'), ...unplaced.map(card))
      view.append(rest)
    }
    return view
  }

  function paint() {
    const active = (root.getRootNode() as Document).activeElement, { inside, row: focusedRow } = owner(active), state = shown?.state
    const held = focusedRow ? keyOf(focusedRow.identity) : active && active === nodes.get('more') ? 'more' : ''
    if (painted) scrolls.set(painted, [viewport.scrollLeft, viewport.scrollTop])
    nodes.clear()
    if (!shown || !state) viewport.replaceChildren(element('p', 'activity-status', 'Build activity is unavailable'))
    else {
      region.setAttribute('data-view', state.view)
      viewport.setAttribute('aria-label', names[state.view])
      if (state.view === 'graph' && graph) {
        if (painted !== 'graph') viewport.replaceChildren(element('div', 'activity-graph'))
        const host = viewport.children[0] as HTMLElement, here = () => !signal.aborted && host.parentElement === viewport
        graph.render({ host, access: data.access, rows: shown.rows, selected: state.selected,
          select: identity => { if (here()) act({ type: 'select', identity }) }, open: (identity, origin) => { if (here()) open(identity, origin) } })
      } else if (!shown.rows.length) viewport.replaceChildren(element('p', 'activity-status', 'No work matches this view'))
      else viewport.replaceChildren({ list, kanban, timeline, graph: list }[state.view](shown.rows, held))
    }
    const moved = painted !== state?.view, fromGraph = painted === 'graph'
    if (fromGraph && moved) graph?.hide()
    painted = state?.view
    status.textContent = (shown?.sources ?? []).map(({ repository, ageMs, freshness, reasons }) =>
      repository + ' · ' + (ageMs === null ? 'age unknown' : Math.floor(ageMs / 1000) + 's old') + (freshness === 'fresh' ? '' : ' · ' + reasons.join(', '))).join('  ·  ')
    const [left, top] = scrolls.get(painted ?? '') ?? [0, 0]
    viewport.scrollLeft = left
    viewport.scrollTop = top
    // The new node of the same ticket gets the focus. If the ticket is gone, focus stays in the board.
    const focused = nodes.get(held), target = focused ?? (state?.selected && nodes.get(keyOf(state.selected)))
    if (inside && (painted !== 'graph' || moved)) ((fromGraph ? target : focused) || viewport).focus({ preventScroll: true })
    // Another view shows the same ticket. Only the board scrolls, not the page of the host.
    if (moved && target) {
      const box = viewport.getBoundingClientRect(), item = target.getBoundingClientRect()
      if (item.top < box.top || item.bottom > box.bottom) viewport.scrollTop += item.top - box.top
      if (item.left < box.left || item.right > box.right) viewport.scrollLeft += item.left - box.left
    }
  }

  /** Show a new projection. A failed one removes every row, because access could have been the reason. */
  function show(next: Projection | undefined) {
    if (signal.aborted) return false
    shown = next && next.state.view === 'graph' && !graph ? { ...next, state: { ...next.state, view: 'list' } } : next
    paint()
    if (shown) onState?.(structuredClone(shown.state))
    return !!next
  }
  const act = (action: Action) => !!shown && show(project(data, shown.state, action))
  function open(identity: ActivityIdentity, origin: HTMLElement) {
    const key = keyOf(identity)
    act({ type: 'select', identity })
    const chosen = shown?.state.selected
    if (chosen && keyOf(chosen) === key) onOpen?.({ ...chosen }, shown!.state.view, nodes.get(key) ?? origin)
  }

  function activate(event: Event) {
    const press = event.type === 'keydown'
    if (press && !['Enter', ' '].includes((event as KeyboardEvent).key)) return
    // A link or button of the host inside a card keeps its own action.
    for (let node = event.target as HTMLElement | null; node && node !== viewport; node = node.parentElement) if (/^(?:a|button|input|select|textarea)$/i.test(node.tagName)) return
    const { row } = owner(event.target)
    if (!row) return
    event.preventDefault()
    // A held key repeats, but it is one action.
    if (!(event as KeyboardEvent).repeat) open(row.identity, nodes.get(keyOf(row.identity))!)
  }
  viewport.addEventListener('click', activate, { signal })
  viewport.addEventListener('keydown', activate, { signal })
  show(first)

  return {
    /** Replace the authorized data. Returns false and shows no rows if it cannot be read. */
    update(next: ActivityInput) { data = input(next); extras.clear(); return show(project(data, shown?.state)) },
    /** Keep only matching work. The selection stays if it still matches. */
    setScope: (scope: State['scope']) => act({ type: 'filter', scope }),
    /** Change the view. Returns false for a graph that is not attached. */
    setView: (view: State['view']) => Object.hasOwn(names, view) && (view !== 'graph' || !!graph) && act({ type: 'view', view }),
    /** The current view, filters and selection for a link or a later visit. */
    capture: () => shown ? structuredClone(shown.state) : null,
    /** Return to a captured state under the current access. A selection that is gone changes nothing and returns false. */
    restore(saved: unknown) {
      // Without a selection of its own, the projection has one only if it accepted the saved state.
      const next = shown && project(data, { ...shown.state, selected: null }, { type: 'restore', saved })
      const wanted = saved as State | null, taken = next?.state.selected || (wanted?.selected === null && JSON.stringify(next?.state) === JSON.stringify({ view: wanted.view, scope: wanted.scope, selected: null }))
      return !!taken && show(next)
    },
    /** Add an optional graph. The returned function removes it and goes back to the list with the same selection. */
    attachGraph(view: GraphView) {
      const detach = () => {
        if (graph !== view) return
        graph = undefined
        if (shown?.state.view === 'graph') act({ type: 'view', view: 'list' })
        view.hide()
      }
      if (signal.aborted) return detach
      graph?.hide()
      graph = view
      if (shown?.state.view === 'graph') { painted = undefined; paint() }
      return detach
    },
    /** Remove the board, its listeners and its graph. Late calls do nothing. */
    dispose() {
      const last = graph
      graph = shown = undefined
      lifetime.abort()
      region.remove()
      last?.hide()
    },
  }
}

/** The handle of a mounted board. */
export type ActivityBoard = Exclude<ReturnType<typeof mountActivityViews>, string>
