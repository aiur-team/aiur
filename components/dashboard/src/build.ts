import type { Scope } from '../shell.ts'
import type { BuildHistory, BuildPresentation, TicketKey } from './build-links.ts'
import { columns, kanban, step, ticketPlan, ticketNeighbors, type Board, type Projection, type Ticket } from './build-board.ts'
import { controls, filterBoard, liveButton, toolbar, viewLabel, type Filters, type View } from './build-controls.ts'
import { agentTags, hasGeneration, reading, timing, type RunReads, type TimingRead } from './build-readings.ts'
import { node, rememberScroll, restoreFocus } from './build-dom.ts'
import { recoveryNotice, retention, type Clock, type Frozen } from './build-recovery.ts'
import { shell, usageUnavailable, type Page, type Theme } from './build-shell.ts'

/** Full viewer identity plus non-secret planning identifiers. Rotate epoch on each mount or executor change. */
export type BuildBinding = Scope & { executor: string, epoch: string, grant: string }
/** Host pins the generation and revisions independently and caps expiry to the oldest accepted read. */
export type BuildStamp = BuildBinding & {
  activityRevision?: string
  generation: number, queueRevision: string, orderRevision: string, expiresAtMs: number
}
type Context = { root: HTMLElement, signal: AbortSignal, current(): boolean }
type TicketContext = Context & {
  continuity: object
  opener: HTMLElement
  viewer: Pick<BuildBinding, 'actor' | 'account' | 'grantRevision' | 'grant' | 'instance'>
  plan: ReturnType<typeof ticketPlan>
  neighbors: ReturnType<typeof ticketNeighbors>
  key: { project: string, repository: string, ticket: string, generation: string }, title: string, close(): void
}
/** The mounted view can add scoped controls and request a fresh, authorized render. */
export type BuildView = Context & {
  board: Board
  stamp: Readonly<BuildStamp>
  lifetime: AbortSignal
  interactive: boolean
  presentation?: BuildPresentation
  hue(lane?: string): number
  accepts(stamp: BuildStamp): boolean
  asOfMs: number
  toolbar?: { left: HTMLElement, right: HTMLElement }
  change(mutate: () => void, focus?: string): void
  filter(key: 'feature' | 'lane', value: string): void
  open(id: string, generation: string, origin: HTMLElement): void
}
type Slot = (context: BuildView) => void
/** One authorized redraw for a contribution that stays mounted next to the board. */
export type ExecutorView = Pick<BuildView,'stamp'|'current'|'accepts'|'asOfMs'>
/** Call check after any host code that ran during an update. Build then asks the panel that is shown now to update again. */
type ExecutorSlot = (context: Pick<Context,'root'|'signal'> & { check: () => void }) => (view: ExecutorView) => void
type Selection = { id: string, generation: string, opener?: string }
type Restore = ReturnType<typeof rememberScroll>
type Held = { life: AbortController, check?: () => number, wait?: (left: number) => void, stop?: () => void, restore?: Restore, focus?: string }
type Render = { stamp: BuildStamp, all: Board, generations: Map<string,string> }

/**
 * Bind local reads already authorized for this viewer. Do not pass credentials or raw tracker records.
 * Call refresh when the pinned generation changes. Abort on revocation, even for a later return to this account.
 */
export type BuildHost = {
  path: '/' | '/build'
  binding: BuildBinding
  signal: AbortSignal
  now(): number
  current(): BuildStamp | null
  read(filter: Filters): { stamp: BuildStamp, result: Projection } | null
  theme?: Theme
  /** Resolve this viewer's desktop rail choice locally at mount. The host owns storage and scope. */
  rail?: (viewer: Readonly<BuildBinding>) => { collapsed?: boolean, save(collapsed: boolean): void } | undefined
  /** Dedicated browser host only. Omit when another shell owns navigation. */
  history?: BuildHistory
  view?: View
  views?: Partial<Record<Exclude<View, 'Kanban'>, Slot>>
  panels?: Partial<Record<'usage' | 'workers' | 'status' | 'revision', Slot>>
  runs?: RunReads
  /** Complexity, points and estimates for Kanban. Without it the cards leave them out. */
  times?: TimingRead
  /** Optional Settings control for one independently authorized Project Runtime instance. */
  newStarts?: (view: Pick<BuildView,'stamp'|'signal'|'lifetime'|'current'|'accepts'> &
    { menu: HTMLElement, heading: HTMLElement }) => void
  /** Owner-projected Requests addressed to this user. Requires a separately authorized Commands route. */
  commands?: { stamp: BuildStamp, recipient: string, complete: boolean, count: number } | null
  ticket?: (context: TicketContext) => void
  /** Optional panel below every view. Its signal ends with this access or when the host removes the panel. */
  executor?: ExecutorSlot
  links?: Partial<Record<Page, () => void>>
  /**
   * After a lost reading, decide independently whether this viewer may still see this exact snapshot, read-only.
   * Build asks again while it is shown. `untilMs` is an absolute time on `now()`. A later answer can only shorten it.
   * Return null when access is unknown, changed or revoked. Without this function Build clears at once.
   */
  retain?: (stamp: Readonly<BuildStamp>) => { stamp: BuildStamp, untilMs: number } | null
  /** Get a new local reading for Build's Reconnect button. Build reads it afterwards. Stop on abort. */
  reconnect?: (signal: AbortSignal) => Promise<unknown>
}
const fields = ['actor','account','project','repository','grantRevision','executor','epoch','grant'] as const
const revisions = ['generation','activityRevision','expiresAtMs','orderRevision','queueRevision'] as const
const named = (s: unknown) => typeof s === 'string' && !!s.trim()
const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const validBinding = (value: Partial<BuildBinding>): value is BuildBinding =>
  fields.every(k => named(value[k])) && (value.instance === undefined || named(value.instance))
const same = (a: BuildBinding, b: BuildBinding, live?: () => boolean) =>
  fields.every(k => (!live || live()) && a[k] === b[k]) && (!live || live()) && a.instance === b.instance
const matches = (a: BuildStamp, b: BuildStamp | null, live?: () => boolean) =>
  b && same(a,b,live) && revisions.every(k => (!live || live()) && a[k] === b[k])

function initialBinding(host: BuildHost, active: () => boolean) {
  try {
    const value = host.binding
    const binding: Partial<BuildBinding> = {}
    for (const field of fields) {
      if (!active()) return
      binding[field] = value[field]
    }
    if (!active()) return
    binding.instance = value.instance
    if (active() && validBinding(binding)) return binding
  } catch { /* An unreadable binding cannot authorize a mount. */ }
}

function railPreference(host: BuildHost, binding: BuildBinding, active: () => boolean, current: () => boolean) {
  try {
    if (!active()) return
    const resolve = host.rail
    const live = () => active() && host.rail === resolve && active()
    if (!resolve || !live()) return
    const pin = host.current()
    if (!live() || !pin || !same(binding,pin,active) || !active()) return
    const { expiresAtMs } = pin
    if (!live() || !count(expiresAtMs)) return
    const now = host.now()
    if (!live() || !count(now) || now >= expiresAtMs) return
    const choice = resolve(Object.freeze({ ...binding }))
    if (!choice || !live()) return
    return {
      collapsed: choice.collapsed === true,
      save(collapsed: boolean) {
        try {
          // The host may abort before the mount's dispose listener runs, even during current().
          if (live() && current() && live()) choice.save(collapsed)
        } catch { /* Keep the local choice if the host cannot save it. */ }
      },
    }
  } catch { /* Preferences are optional. Start expanded. */ }
}

function requestCount(host: BuildHost, stamp: BuildStamp) {
  try {
    const notice = host.commands
    if (notice?.complete === true && notice.recipient === stamp.actor && count(notice.count) &&
        matches(stamp,notice.stamp)) return notice.count
  } catch { /* An unavailable Commands contribution must not retire Build. */ }
}

function read(host: BuildHost, stamp: BuildStamp, filter: Filters, generations?: Map<string,string>) {
  const value = host.read({ ...filter })
  if (!value || !matches(stamp, value.stamp)) return
  const board = value.result
  if (board.kind !== 'ready' || stamp.epoch !== board.epoch || stamp.generation !== board.generation ||
      board.orderRevision !== stamp.orderRevision || board.queueRevision !== stamp.queueRevision) return
  if (Object.keys(board.state.scope).length !== Object.keys(filter).length ||
      !Object.entries(filter).every(([key, item]) => board.state.scope[key as keyof Filters] === item)) return
  for (const row of Object.values(board.sections).flat()) {
    const id = row.identity, ticket = row.id
    if (id.kind !== 'ticket' || id.repository !== stamp.repository || id.grant !== stamp.grant ||
        id.id !== ticket) return
    const generation = id.generation
    if (!named(generation)) return
    generations?.set(ticket,generation)
  }
  return board
}

// Any getter can end the refresh. Reuse the owned binding once it matches and read each remaining field once.
function currentStamp(binding: BuildBinding, pin: BuildStamp | null, live: () => boolean) {
  if (!pin || !same(binding,pin,live) || !live()) return
  const generation = pin.generation
  if (!count(generation) || !live()) return
  const activityRevision = pin.activityRevision
  if (!live()) return
  const queueRevision = pin.queueRevision
  if (!named(queueRevision) || !live()) return
  const orderRevision = pin.orderRevision
  if (!named(orderRevision) || !live()) return
  const expiresAtMs = pin.expiresAtMs
  if (!count(expiresAtMs) || !live()) return
  return { ...binding, generation, activityRevision, queueRevision, orderRevision, expiresAtMs }
}

// The time of one reading, from when Build first saw its stamp. It never moves back or falls behind the browser's
// steady timer, so an expiry is final. Time without a readable clock counts too. Only a newer generation gets another clock.
function lifetime(host: BuildHost, seen: { now?: number, at: number }): Clock {
  return {
    /** The latest time without asking the host again. */
    last: () => Math.floor(seen.now ?? NaN),
    now() {
      const value = host.now(), at = performance.now()
      if (!count(value)) return NaN
      const now = Math.max(value,(seen.now ?? value) + at - seen.at)
      seen = { now, at }
      return Math.floor(now)
    },
  }
}

function snapshot(host: BuildHost, binding: BuildBinding, last: BuildStamp | undefined, live: () => boolean,
  clock: Clock, seen: (stamp: BuildStamp, clock: Clock) => void) {
  const stamp = currentStamp(binding,host.current(),live)
  if (!stamp) return
  if (last && (stamp.generation < last.generation || stamp.generation === last.generation && !matches(last, stamp))) return
  // Its lifetime starts here, even if its time or data fails or it had already ended.
  if (last?.generation !== stamp.generation) seen(stamp,clock = lifetime(host,{ at:performance.now() }))
  const now = clock.now()
  if (!live() || !count(now) || now >= stamp.expiresAtMs) return
  const generations = new Map<string,string>()
  const all = read(host, stamp, {}, generations)
  if (all && live() && matches(stamp, host.current(), live)) return { stamp, all, generations }
}

function find(board: Board, target: Selection) {
  return Object.values(board.sections).flat().find(row =>
    row.id === target.id && row.identity.generation === target.generation)
}

/**
 * Install Build at an authorized root. No fetch, global routing, worker start or permission inference.
 * One mount owns its DOM, observer, expiry timer, panel callbacks and current ticket.
 */
export function mountBuild(root: HTMLElement, host: BuildHost) {
  const source = host.signal
  // Even the signal getter can abort the source.
  const attached = () => !source.aborted && host.signal === source && !source.aborted
  if (source.aborted || !['/', '/build'].includes(host.path) || !attached()) return 'invalidRoute' as const
  const initialAccess = initialBinding(host,attached)
  if (!initialAccess) return 'invalidRoute' as const
  const binding = initialAccess, life = new AbortController()
  const available = (name: View) => name === 'Kanban' || typeof host.views?.[name] === 'function'
  const initial = host.view ?? (available('DAG') ? 'DAG' : available('Timeline') ? 'Timeline' : 'Kanban')
  if (!available(initial)) return 'invalidRoute' as const
  const state = controls(initial)
  let navigation: ReturnType<BuildHistory>
  let last: BuildStamp | undefined, active: AbortController | undefined, timer: number | undefined
  let selected: (Selection & { continuity: object, close(): void }) | undefined, panel: AbortController | undefined
  let footer: { slot: ExecutorSlot, life: AbortController, update?: ReturnType<ExecutorSlot>, show?: () => void } | undefined
  const links: Partial<Record<Page, () => void>> = {}
  for (const [name, run] of Object.entries(host.links ?? {})) {
    if (name !== 'Commands' && typeof run === 'function') links[name as Page] = () => { if (active && current(active)) run() }
  }
  const rail = railPreference(host, binding, attached, () => !!active && current(active))
  if (!attached()) return 'invalidRoute' as const
  const frame = shell(host.theme ?? 'dark', links, life.signal, rail)
  root.replaceChildren(frame.root)
  let small = frame.build.clientWidth < 700

  let revision = 0, attempts = 0
  let clock = lifetime(host,{ now:0, at:0 })
  // When the current reading was made, by Build's clock. Drawing it again does not make it newer.
  let madeMs = Infinity
  const seen = (stamp: BuildStamp, next: Clock) => { last = stamp; clock = next; madeMs = Infinity }
  let shown: Frozen | undefined
  let held: Held | undefined
  const ending = new Set<AbortController>()
  function retire() {
    // This can refresh Build while the notice still has its focus and reading place. Then the newer view stays.
    const notice = held
    notice?.life.abort()
    if (held !== notice) return
    clearTimeout(timer)
    const old = active, dialog = panel
    active = panel = held = undefined
    frame.build.replaceChildren()
    // End the ticket first. A board that ends can draw the next one, which opens the ticket again.
    if (dialog) {
      ending.add(dialog)
      dialog.abort()
      ending.delete(dialog)
    }
    old?.abort()
  }

  // An optional callback that cannot be read must not stop Build from clearing the page.
  function offers(name: 'retain' | 'reconnect') {
    try { return typeof host[name] === 'function' } catch { return false }
  }

  // The host's own answer for the frozen stamp. A grant that Build can see was replaced needs no question.
  function decide({ stamp }: Frozen, live: () => boolean) {
    let pin: BuildStamp | null = null
    try { pin = host.current() } catch { /* The connection can be gone. */ }
    if (!live() || pin && !same(binding,pin,live) || !live()) return
    const ask = host.retain
    if (!live()) return
    const answer = ask?.call(host,Object.freeze({ ...stamp }))
    if (answer && live() && matches(stamp,answer.stamp,live)) return answer.untilMs
  }

  // Only another grant is a refusal. A missing one can also mean a lost connection.
  function replaced() {
    try {
      const pin = host.current()
      return !!pin && alive() && !same(binding,pin,alive)
    } catch { return false }
  }

  function unavailable(restore?: Restore, focus?: string, before = document.activeElement) {
    const turn = ++revision, frozen = shown
    const live = () => turn === revision && alive()
    shown = undefined
    restore ??= rememberScroll(frame.build,selected?.opener)
    if (!focus && before instanceof HTMLElement && frame.build.contains(before)) focus = before.dataset.focus
    // Closing the view runs host code that can draw a newer board. That board must not get what this loss can end.
    const kept = { selected, reopen:state.reopen, filters:[...state.filters] }, executor = footer
    selected = footer = undefined
    state.filters.clear()
    delete state.reopen
    // End the live view first. A panel that asks for access while it closes then gets no, without a second loss.
    retire()
    if (executor) {
      executor.life.abort()
      checkFooter()
    }
    if (!live()) return false
    let check: (() => number) | undefined
    if (frozen && offers('retain')) {
      check = retention(() => decide(frozen,live),frozen.clock.now)
      if (!check()) check = undefined
      if (!live()) return false
    }
    if (check) {
      selected = kept.selected
      if (kept.reopen) state.reopen = kept.reopen
      for (const [key,value] of kept.filters) state.filters.set(key,value)
    }
    frame.linkCommands()
    frame.status.textContent = check ? 'Offline snapshot' : 'Unavailable'
    frame.build.classList.toggle('list-view',false)
    frame.build.classList.toggle('kanban-view',true)
    const life = new AbortController(), notice: Held = held = { life, restore: check && restore, focus: check && focus, check: check && (() => {
      if (held !== notice || !live()) return 0
      const left = check()
      // The decision ended. Clear the copy, the selection and the draft's place at once.
      if (!left && held === notice && live()) {
        // First the address. Clearing the view runs host code that can draw a newer board with its own ticket.
        navigation?.drop?.()
        unavailable()
      }
      if (held !== notice) return 0
      // This answer can end the snapshot before its next check.
      if (left) notice.wait?.(left)
      return left
    }) }
    const refused = navigation && (frozen && !check && offers('retain') || replaced())
    const offer = offers('reconnect'), holds = () => held === notice && live()
    if (!holds()) return false
    if (refused) navigation?.drop?.()
    const control = recoveryNotice({ root:frame.build, signal:life.signal, check:notice.check, frozen:check && frozen, onCheck:wait => { notice.wait = wait }, onTry:stop => { notice.stop = stop },
      live:holds, refresh, reconnect:offer ? signal => {
        const run = host.reconnect
        // Reading the callback can end this session.
        if (holds()) return run?.call(host,signal)
      } : undefined })
    if (control) {
      // The old key can name a ticket or a group, so it stays out of the page.
      control.dataset.focus = 'reconnect'
      // Move only a focus that this loss removed.
      if (live() && before !== document.activeElement && document.activeElement === document.body) control.focus({ preventScroll:true })
    }
    return false
  }

  // Host code can end or replace its session before dispose runs. Close the old view at once, for every action.
  function alive() {
    if (life.signal.aborted) return false
    if (attached()) return true
    dispose()
    return false
  }
  const owns = (owner: AbortController) => active === owner && !owner.signal.aborted && alive()
  function current(owner: AbortController) {
    if (!owns(owner)) return false
    try {
      const now = clock.now()
      if (!owns(owner)) return false
      if (last && count(now) && now < last.expiresAtMs && matches(last, host.current(), () => owns(owner))) return owns(owner)
    } catch { /* The host can revoke a grant between input and paint. */ }
    return owns(owner) ? unavailable() : false
  }

  function closeFooter() {
    const old = footer
    footer = undefined
    if (!old) return
    old.life.abort()
    checkFooter()
  }

  // Host code can refresh Build, replace the panel and then end access in one call. So only Build decides,
  // for the panel shown now. Every update runs here and none runs inside another. A host that never settles gets no panel until the next refresh.
  let checking = false, again = false
  function checkFooter() {
    again = true
    if (checking) return
    checking = true
    for (let left = 4; again && left; left--) {
      again = false
      if (!active || !current(active)) continue
      if (footer?.slot !== host.executor) closeFooter()
      else footer?.show?.()
    }
    if (again) closeFooter()
    checking = false
  }

  // The panel keeps its own elements, so typing and reading continue while the board is replaced.
  function showFooter(gate: Pick<ExecutorView,'stamp'|'current'|'accepts'>) {
    const slot = host.executor
    if (footer?.slot !== slot) closeFooter()
    if (!slot || !gate.current()) return
    const mounted = footer ??= { slot, life: new AbortController() }
    const bound = () => footer === mounted && host.executor === slot
    const live = () => bound() && gate.current() && bound()
    try {
      if (!mounted.update) {
        const area = node('div'), { signal } = mounted.life
        area.style.display = 'contents'
        signal.addEventListener('abort',()=>area.remove(),{once:true})
        frame.body.append(area)
        mounted.update = slot({ root:area, signal, check:checkFooter })
      }
      const { update } = mounted
      mounted.show = () => {
        try {
          const asOfMs = host.now()
          if (!live()) return checkFooter()
          update({ stamp:{...gate.stamp}, asOfMs, current:live, accepts:sample=>gate.accepts(sample) && live() })
        } catch { if (footer === mounted) closeFooter() }
      }
      checkFooter()
    } catch { if (footer === mounted) closeFooter() }
  }

  const keyOf = (row: Ticket): TicketKey =>
    ({ project: binding.project, repository: binding.repository, ticket: row.id, generation: row.identity.generation })

  function show(row: Ticket, origin: HTMLElement | undefined, owner: AbortController,
    view: Pick<BuildView,'board'|'hue'>, opener = origin?.dataset.focus, continuity = Object.freeze({})) {
    if (!host.ticket || !current(owner)) return
    panel?.abort()
    if (!current(owner)) return
    const opening = panel = new AbortController()
    const key = keyOf(row)
    const valid = () => !opening.signal.aborted && current(owner)
    const close = () => {
      // Closing needs no access, and the check below can be what finds the loss. A panel that Build ends was not closed.
      if (selected?.continuity === continuity && !ending.has(opening)) {
        // A reader can refresh Build while it stops. That refresh opened this ticket again.
        if (selected !== choice) return selected.close()
        selected = undefined
        navigation?.point?.()
      }
      if (!valid()) return
      opening.abort()
      // The end of the panel can draw a newer board. The focus still goes back to this ticket's card there.
      if (selected || !active || !current(active)) return
      if (origin && frame.build.contains(origin)) origin.focus({ preventScroll: true })
      else if (!restoreFocus(frame.build, opener)) frame.label.focus({ preventScroll: true })
    }
    const choice = selected = { id: row.id, generation: row.identity.generation, opener, continuity, close }
    // The host's table can refresh or end Build.
    navigation?.point?.(key)
    if (!valid()) return
    const area = node('div')
    frame.main.append(area)
    opening.signal.addEventListener('abort', () => area.remove(), { once: true })
    const { actor, account, grantRevision, grant, instance } = binding
    const viewer = { actor, account, grantRevision, grant, instance }
    const plan = ticketPlan(row,view.board.ageMs)
    const neighbors = ticketNeighbors(Object.values(view.board.sections).flat(),row,view.hue,(id,generation)=>{
      if (!valid()) return
      const other = find(view.board,{ id, generation })
      if (other) show(other,origin,owner,view,opener)
    })
    try { host.ticket({ root: area, continuity, opener: origin ?? frame.label, key, viewer, plan, neighbors, title: row.title, close, current: valid, signal: opening.signal }) }
    catch { close() }
  }

  function paint(data: Render, owner: AbortController, focus?: string) {
    const { all, stamp, generations } = data, { signal } = owner
    const gate = {
      stamp, signal, current:()=>current(owner),
      accepts:(sample: BuildStamp) => !!matches(stamp,sample) && current(owner),
      [hasGeneration]:(id: string, generation: string) => generations.get(id) === generation,
    }
    let runs: RunReads | undefined
    try { runs = host.runs }
    catch { /* The board remains useful without run details. */ }
    if (!current(owner)) return
    const openCommands = host.links?.Commands
    const requests = typeof openCommands === 'function' ? requestCount(host,stamp) : undefined
    const selectedRows = filterBoard(all,state.filters,filter=>gate.current() ? read(host,stamp,filter) : undefined,
      row=>agentTags(gate,row,runs))
    if (!current(owner)) return
    if (!selectedRows) return unavailable()
    const { board, menus, running } = selectedRows
    if (runs && running !== undefined) frame.showCount('Build',running,signal)
    frame.linkCommands(typeof openCommands === 'function' ? () => {
      if (current(owner) && host.links?.Commands === openCommands) openCommands()
    } : undefined)
    if (requests !== undefined) frame.showCount('Commands',requests,signal)
    try {
      const slot = host.newStarts
      slot?.({ ...gate, stamp:{...stamp}, lifetime:life.signal, menu:frame.menu, heading:frame.heading,
        current:()=>current(owner) && host.newStarts === slot })
    } catch { /* A missing Runtime control does not disable the board. */ }
    showFooter(gate)
    if (!current(owner)) return
    const visit = navigation?.begin(state.view,gate.current)
    const display = { ...state, density: state.density ?? (small ? 'line' as const : 'full' as const) }
    const change = (mutate: () => void, key?: string) => {
      if (!current(owner)) return
      mutate()
      refresh(key)
    }
    const open = (id: string, generation: string, origin: HTMLElement) => {
      const row = find(board,{ id, generation })
      if (row && frame.build.contains(origin)) show(row, origin, owner, {board,hue})
    }
    const laneIds = new Map<string|undefined,number>()
    for (const row of Object.values(all.sections).flat().sort((a,b) => a.id.localeCompare(b.id))) {
      if (!laneIds.has(row.lane)) laneIds.set(row.lane,laneIds.size)
    }
    const hue = (lane?: string) => (176+137.5*(laneIds.get(lane) ?? 0))%360
    // The snapshot always uses columns. Another view may have shown tickets that Kanban hides.
    // The board still belongs to the host, which can edit it later. Keep a copy of what this paint shows.
    let copy: Frozen | undefined
    try {
      if (typeof host.retain === 'function') copy = { stamp, board:structuredClone(board), hue, clock, madeMs, display:{ ...display,
        columns:new Set(state.view === 'Kanban' ? display.columns : columns.map(([key]) => key)) } }
    } catch { /* A board that cannot be copied leaves no snapshot. */ }
    // Host code in the lines above can draw a newer board. Its copy stays.
    if (!owns(owner)) return
    shown = copy
    if (!current(owner)) return
    function draw(area: HTMLElement, slot: Slot, toolbar?: BuildView['toolbar']) {
      const filter = (key: 'feature' | 'lane', value: string) => change(() => {
        state.filters.set(key === 'lane' ? 'Lane' : 'Feature', new Set([value]))
        state.count = step
      }, key === 'lane' ? 'filter:Lane' : 'filter:Feature')
      if (!current(owner)) return
      try {
        const asOfMs = host.now()
        if (!current(owner)) return
        slot({ ...gate, root: area, board, open, lifetime: life.signal, hue, asOfMs,
          presentation: toolbar ? visit : undefined, stamp: { ...stamp }, interactive: !!host.ticket, toolbar, change, filter })
      }
      catch { area.replaceChildren(node('p', 'kb-unavailable', 'View unavailable')) }
    }
    const usage = node('div'), workers = node('div'), status = node('div')
    if (host.panels?.usage) draw(usage,host.panels.usage)
    else usage.append(usageUnavailable())
    if (host.panels?.workers) draw(workers,host.panels.workers)
    if (host.panels?.status) draw(status,host.panels.status)
    else status.hidden = true
    if (!current(owner)) return
    const content = node('div','bd-board'), outer = node('div','bd-vpw'), vp = node('div','bd-vp')
    vp.dataset.node = 'bd-vp'
    vp.setAttribute('role','tabpanel')
    vp.dataset.view = state.view
    vp.setAttribute('aria-label', viewLabel(state.view))
    outer.append(vp)
    const bar = toolbar({ display, state, menus, current:gate.current, available, change, signal })
    content.append(bar.root,outer)
    frame.build.classList.toggle('list-view', state.view === 'List' || state.view === 'Build order')
    frame.build.classList.toggle('kanban-view', state.view === 'Kanban')
    if (!current(owner)) return
    frame.build.append(usage, workers, status, content)
    frame.placeUsage(usage, signal)
    if (host.panels?.revision) {
      const area = node('div','ax-loaded')
      draw(area,host.panels.revision)
      if (!current(owner)) return
      if (area.children.length) frame.placeRevision(area,signal)
    }
    if (state.view === 'Kanban') {
      const openCard = host.ticket ? (row: Ticket, origin: HTMLElement) => show(row, origin, owner, {board,hue}) : undefined
      draw(vp,view => {
        const more = () => change(() => { state.count += step },'more')
        const grid = kanban(board,display,more,openCard,{ hue, read:row => reading(view,row,runs), tags:row => agentTags(view,row,runs),
          values:row => timing(view,row,host) })
        if (view.current()) vp.append(grid)
      })
    } else {
      const slot = host.views?.[state.view]
      if (slot) draw(vp,slot,bar)
      else vp.append(node('p','kb-unavailable','View unavailable'))
    }
    if (!current(owner)) return
    const liveRows = state.view === 'Kanban' ? display.columns.has('now') : state.view === 'List' && vp.querySelector('.lr-live')
    if (board.sections.now.length && liveRows) bar.right.append(liveButton(vp,gate.current))
    // An address only asks. The ticket must be on the board that this paint was allowed to show.
    const asked = visit?.ticket?.()
    if (!current(owner)) return
    if (asked !== undefined) {
      const { project, repository, ticket:id, generation } = asked ?? {}
      selected = id && generation && project === binding.project && repository === binding.repository
        ? { id, generation, opener:JSON.stringify([id,generation]), continuity:Object.freeze({}), close() {} } : undefined
    }
    const row = host.ticket && selected && find(board,selected)
    // A history that cannot name a ticket never learns which one is open.
    if (visit?.ticket) visit.finish(row && keyOf(row))
    else visit?.finish()
    // A newer paint inside that write has its own ticket.
    if (!owns(owner)) return
    if (asked !== undefined && !row) {
      // One text for every reason, so that it tells nothing about the ticket.
      const note = node('p','','This ticket link cannot be opened here.')
      note.setAttribute('role','status')
      frame.build.prepend(note)
    }
    if (selected) {
      if (row) return show(row,undefined,owner,{board,hue},selected.opener,selected.continuity)
      selected = undefined
    }
    if (focus && !restoreFocus(frame.build, focus)) frame.label.focus({ preventScroll:true })
  }

  function refresh(focus?: string) {
    // Any newer call makes this one obsolete, also when the newer one drew nothing.
    const attempt = ++attempts
    if (!alive()) return false
    let checked: ReturnType<typeof snapshot>
    if (held) {
      // Keep the notice, its snapshot and its focus in place until a new reading is there.
      const notice = held, turn = revision
      const live = () => attempt === attempts && turn === revision && held === notice && alive()
      try { checked = snapshot(host,binding,last,live,clock,seen) } catch { /* Still offline. */ }
      // End a pending try first. Its host can refresh Build, and this notice must still be there for that.
      if (checked) notice.stop?.()
      if (!live()) return false
      // A notice without a snapshot has no check of its own that would see this.
      if (!checked && navigation && replaced() && live()) navigation.drop?.()
      // Only a snapshot that is still allowed may pass on its filters, ticket and place. An ended one clears them here.
      if (notice.check && !notice.check()) notice.restore = notice.focus = undefined
      if (!checked || attempt !== attempts) return false
    }
    const restored = held?.restore
    const activeNode = document.activeElement
    if (!focus && activeNode instanceof HTMLElement && frame.build.contains(activeNode)) {
      focus = activeNode.dataset.focus
      if (focus === 'reconnect') focus = held?.focus ?? focus
    }
    const restoreScroll = restored ?? rememberScroll(frame.build, selected?.opener ?? focus)
    const turn = ++revision
    const live = () => turn === revision && alive()
    retire()
    if (!live()) return false
    try {
      // Paint the reading that was just checked. A second one could be older.
      const data = checked ?? snapshot(host,binding,last,live,clock,seen)
      if (!live()) return false
      if (!data) return unavailable(restoreScroll,focus,activeNode)
      const owner = active = new AbortController()
      last = data.stamp
      // A newer plan replaces the older copy, even if its own paint then fails.
      if (shown && !matches(shown.stamp,last)) shown = undefined
      madeMs = Math.min(madeMs,clock.last() - data.all.ageMs)
      frame.status.textContent = 'Snapshot'
      paint(data,owner,focus)
      if (!current(owner)) return false
      const restore = navigation?.scroll(restoreScroll) ?? restoreScroll
      restore(state.view, owner.signal, () => current(owner), frame.label)
      const expire = () => {
        if (!current(owner)) return
        // Use the time that was just checked. Another read could fail and leave no timer.
        const delay = data.stamp.expiresAtMs - clock.last()
        timer = window.setTimeout(expire, Math.min(2_147_483_647, delay))
      }
      expire()
      return owns(owner)
    } catch { return live() ? unavailable(restoreScroll,focus,activeNode) : false }
  }

  const observer = new ResizeObserver(() => {
    if (state.density || small === (frame.build.clientWidth < 700)) return
    small = !small
    refresh()
  })
  observer.observe(frame.build)
  function dispose() {
    if (life.signal.aborted) return
    life.abort()
    observer.disconnect()
    closeFooter()
    retire()
    frame.root.remove()
    source.removeEventListener('abort',dispose)
  }
  source.addEventListener('abort',dispose,{ once: true })
  try {
    navigation = host.history?.({ path:host.path, initial, signal:life.signal, open(view) {
      // Without a board now, the next authorized paint follows this address.
      selected = undefined
      state.view = available(view) ? view : available(initial) ? initial : 'Kanban'
      if (!active || !current(active)) {
        if (replaced()) navigation?.drop?.()
        if (held) held.focus = 'view:' + state.view
        return
      }
      if (refresh('view:' + state.view) && view !== state.view) {
        const note = node('p','','Previous view unavailable. Showing ' + viewLabel(state.view) + '.')
        note.setAttribute('role','status')
        frame.build.prepend(note)
        frame.label.focus({preventScroll:true})
      }
    } })
    if (navigation && available(navigation.requested)) state.view = navigation.requested
  } catch { /* Browser history is optional. */ }
  refresh()
  return { refresh: () => refresh(), dispose }
}
