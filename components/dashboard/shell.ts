/** Identity of the current viewer and authorization revision. */
export type Scope = {
  actor: string, account: string, project: string, repository: string, instance?: string, grantRevision: string
}
/** Opaque references to the selected view, its path and keyboard target. */
export type Route = { view: string, path: string[], filter: string, scrollTop: number, focus: string }
/** Read only the caller's already authorized local snapshot, including media and settings. */
export type ScopedSnapshotReader = (section: string) =>
  | { state: 'ready' | 'empty', value: unknown, validatedAtMs: number }
  | { state: 'unavailable', reason: string }
/** Private view lifetime. Register listeners with signal and return cleanup for subscriptions. */
export type SlotContext = {
  root: HTMLElement, scope: Scope, route: Route, generation: number, signal: AbortSignal,
  read: ScopedSnapshotReader, navigate: (route: Route) => void, save: (route: Route) => void
}
type Binding = { id: string, version: string, slot: 'page' | 'panel' | 'action' }
type Installed = Binding & { mount: (context: SlotContext) => (() => void) | Promise<() => void> }
/** Selected local binding. A lazy import must resolve to the same ID, slot and version. */
export type Contribution = Installed | (Binding & { load: () => Promise<Installed> })
/** One authorized selection. Supply allows for saved paths, and current only for live action grants. */
export type Selection = {
  route: Route, slots: readonly Contribution[], read?: ScopedSnapshotReader,
  allows?: (route: Route) => boolean, current?: boolean, now?: () => number
}
/** A standalone offline viewer. The optional observer receives only accepted navigation and saves. */
export type DashboardInput = Selection & {
  scope: Scope, root: HTMLElement, changed?: (route: Route, mode: 'navigate' | 'save') => void
}

const validText = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const copy = ({ view, path, filter, scrollTop, focus }: Route): Route =>
  ({ view, path: [...path], filter, scrollTop, focus })
const buildViews = ['Timeline', 'Build Order', 'List', 'Gantt', 'Kanban']

function selected(scope: Scope, selection: Selection, route: Route) {
  if (![scope.actor,scope.account,scope.project,scope.repository,scope.grantRevision].every(validText) ||
      (scope.instance !== undefined && !validText(scope.instance)) || !validText(route?.view) ||
      !Array.isArray(route.path) || ![...route.path].every(validText) ||
      typeof route.focus !== 'string' || typeof route.filter !== 'string' ||
      !Number.isFinite(route.scrollTop) || route.scrollTop < 0) return
  const pages = selection.slots.filter(slot => slot.slot === 'page')
  const result = copy(route)
  if (['/', '/build', 'Build'].includes(route.view))
    result.view = buildViews.find(view => pages.some(page => page.id === view)) ?? pages[0]?.id
  if (!pages.some(page => page.id === result.view) ||
      selection.slots.filter(slot => slot.id === result.view).length !== 1) return
  try {
    if (selection.allows ? selection.allows(copy(result)) === true : !result.path.length) return result
  } catch { /* Authorization is unknown. */ }
}

// Use aiur-style's shell classes and tokens. The embedded viewer never changes the host document theme.
const layout = `
.aiur-dashboard{--line:var(--aiur-color-line,#363a42);--panel:var(--aiur-color-surface,#1e2025);--soft:var(--aiur-color-muted-app,#b1b7c2);background:var(--aiur-color-bg-app,#16171a);color:var(--aiur-color-fg,#edeef0);font:14px/1.45 var(--sans,system-ui,sans-serif)}
.aiur-dashboard .aiur-shell__topbar,.aiur-dashboard .bd-toolbar,.aiur-dashboard .ad-alert{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap}
.aiur-dashboard .aiur-shell__topbar{gap:1rem;padding:.75rem 1rem;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.aiur-dashboard .aiur-shell__topbar>strong{font:900 1.1rem system-ui;letter-spacing:.05em;text-transform:uppercase}
.aiur-dashboard .aiur-shell__topbar>[role=status]{margin-left:auto;color:var(--soft)}
.aiur-dashboard .aiur-shell__body{display:grid;grid-template-columns:var(--aiur-dashboard-nav-w,188px) minmax(0,1fr);min-height:70vh}
.aiur-dashboard .aiur-shell__sidebar{display:flex;flex-direction:column;gap:.3rem;padding:.75rem;box-sizing:border-box;background:var(--panel);overflow:auto}
.aiur-dashboard .ad-control,.aiur-dashboard .ad-group>summary{font:inherit;color:inherit;cursor:pointer;background:transparent;border:1px solid transparent;border-radius:.55rem;padding:.55rem .7rem;text-align:left}
.aiur-dashboard .bd-toolbar>.ad-control{color:var(--soft);background:var(--panel)}
.aiur-dashboard .ad-control:hover,.aiur-dashboard .ad-group>summary:hover{border-color:var(--line)}
.aiur-dashboard .ad-control[aria-pressed=true],.aiur-dashboard .ad-control:focus-visible{background:var(--aiur-color-surface-3,#292d34);color:inherit;border-color:var(--aiur-color-accent,#2f86ff)}
.aiur-dashboard .aiur-page{min-width:0;overflow-wrap:anywhere;padding:clamp(.8rem,2vw,1.5rem)}
.aiur-dashboard .aiur-page>h1{margin:0 0 .8rem;text-transform:capitalize;font-size:1.45rem}
.aiur-dashboard .bd-vp{overflow:auto;max-height:72vh}
.aiur-dashboard .ad-age,.aiur-dashboard .ad-alert{display:block;color:var(--soft);margin:.7rem 0}
.aiur-dashboard .ad-alert{background:var(--panel);padding:.45rem .8rem;border-radius:.75rem}
@media(min-width:961px){
.aiur-dashboard .aiur-shell__body:has(.aiur-shell__sidebar[data-small=true]){grid-template-columns:60px minmax(0,1fr)}
.aiur-dashboard [data-small=true]{padding-inline:.4rem}
.aiur-dashboard [data-small=true] :is(.ad-control,.ad-group>summary){font-size:0;text-align:center}
.aiur-dashboard [data-small=true] [aria-label]::after{content:attr(data-short);font-size:1rem}}
@media(max-width:960px){
.aiur-dashboard .aiur-shell__body{display:flex;flex-direction:column-reverse;justify-content:space-between}
.aiur-dashboard .aiur-shell__sidebar{position:sticky;bottom:0;z-index:1;max-width:100%;flex-direction:row;justify-content:space-between;align-items:center;padding:.35rem;border-top:1px solid var(--line);font-size:12px}
.aiur-dashboard .aiur-shell__sidebar :is(.ad-control,summary){white-space:nowrap;padding:.65rem .25rem}
.aiur-dashboard .aiur-shell__topbar{gap:.4rem;font-size:13px}
.aiur-dashboard .aiur-shell__toggle{display:none}}
`

/**
 * Mount trusted, selected local views. A disconnected host supplies dated observations with current false.
 * @param input - Replace the scope and its whole selection together on any change in authority.
 * @returns An independently disposable viewer, or invalidRoute before touching the host.
 */
export function mountDashboard(input: DashboardInput) {
  const { root, changed } = input
  const doc = root.ownerDocument
  const first = selected(input.scope, input, input.route)
  if (!first) return 'invalidRoute' as const
  let scope = { ...input.scope }, selection: Selection = { ...input }, route = first
  let generation = 0, disposed = false
  let frame = new AbortController()
  const mounts = new Map<string, () => void>()
  function node(tag: string, text = '', className = '') {
    const el = doc.createElement(tag)
    el.className = className
    el.textContent = text
    return el
  }
  function button(text: string, run: () => void, signal = frame.signal) {
    const el = doc.createElement('button')
    el.type = 'button'
    el.className = 'ad-control'
    el.setAttribute('aria-label', text)
    el.setAttribute('data-short', text[0])
    el.title = text
    el.textContent = text
    el.addEventListener('click', run, { signal })
    return el
  }
  function retire() {
    frame.abort()
    for (const stop of mounts.values()) stop()
    root.replaceChildren()
  }
  function visit(next: Route, mode: 'navigate' | 'save') {
    if (disposed || frame.signal.aborted) return false
    const allowed = selected(scope, selection, next)
    if (!allowed || (mode === 'save' && allowed.view !== route.view)) return false
    route = allowed
    changed?.(copy(route), mode)
    if (mode === 'navigate') draw()
    return true
  }

  function attach(slot: Contribution, container: HTMLElement, opener?: HTMLElement) {
    const { id } = slot
    const owner = frame.signal
    if (owner.aborted || mounts.has(id)) return
    const local = new AbortController()
    // A reload must invalidate every sibling before the first abort listener can run.
    const signal = AbortSignal.any([owner, local.signal])
    const number = ++generation
    const group = node('section'), pane = node('div', '', 'bd-vp'), status = node('small', '', 'ad-age')
    group.setAttribute('aria-label', id)
    group.append(status, pane)
    container.append(group)
    let cleanup: (() => void) | undefined
    function stop() {
      if (local.signal.aborted) return
      mounts.delete(id)
      local.abort()
      group.remove()
      try { cleanup?.() } catch { /* Other views still need their cleanup. */ }
    }
    mounts.set(id, stop)
    const alive = () => !signal.aborted
    if (opener) {
      const close = () => { stop(); opener.focus({ preventScroll: true }) }
      group.append(button('Close ' + id, close, signal))
      group.addEventListener('keydown', event => { if (event.key === 'Escape') close() }, { signal })
    }
    const dates = new Map<string, string>(), times = new Map<string, number>()
    const readable = () => alive() && selected(scope, selection, route) && alive()
    const read: ScopedSnapshotReader = section => {
      const missing = { state: 'unavailable', reason: 'Not in snapshot' } as const
      if (!readable()) return missing
      let result: ReturnType<ScopedSnapshotReader> = missing
      try { result = selection.read?.(section) ?? missing } catch { /* No upstream fallback. */ }
      if (!readable()) return missing
      const now = selection.now?.() ?? Date.now()
      if (result.state !== 'unavailable' && (!Number.isSafeInteger(result.validatedAtMs) ||
          result.validatedAtMs < 0 || result.validatedAtMs > now)) result = missing
      if (result.state === 'unavailable') times.delete(section)
      else times.set(section, result.validatedAtMs)
      status.title = [...times].map(([name, time]) => name + ' · ' + new Date(time).toUTCString()).join('\n')
      const label = result.state === 'unavailable' ? 'Unknown · ' + result.reason
        : (result.state === 'empty' ? 'Empty · ' : '') + Math.floor((now - result.validatedAtMs) / 1000) + 's old at load'
      dates.set(section, section + ' · ' + label)
      status.textContent = [...dates.values()].join('  ·  ')
      return result
    }
    async function start() {
      if (slot.version !== '1' || selection.slots.filter(candidate => candidate.id === id).length !== 1)
        throw Error('incompatible or ambiguous binding')
      const loaded = 'mount' in slot ? slot : await slot.load()
      if (!alive()) return
      if (loaded.id !== id || loaded.version !== slot.version || loaded.slot !== slot.slot)
        throw Error('binding changed')
      const result = loaded.mount({
        root: pane, scope: { ...scope }, route: copy(route), generation: number, signal, read,
        navigate: next => { if (alive()) visit(next, 'navigate') },
        save: next => { if (alive()) visit(next, 'save') },
      })
      const release = typeof result === 'function' ? result : await result
      if (!alive()) release()
      else cleanup = release
    }
    void start().catch(() => {
      if (!alive()) return
      stop()
      if (owner.aborted || mounts.has(id)) return
      const failure = node('section', '', 'ad-alert')
      const failed = new AbortController()
      const clear = () => { mounts.delete(id); failed.abort(); failure.remove() }
      mounts.set(id, clear)
      failure.append(node('span', id + ' unavailable'), button('Retry ' + id, () => {
        clear()
        attach(slot, container, opener)
      }, failed.signal))
      container.append(failure)
    })
  }

  function draw() {
    retire()
    frame = new AbortController()
    const shell = node('div', '', 'aiur-shell aiur-shell--dashboard aiur-dashboard')
    const header = node('header', '', 'aiur-shell__topbar')
    const settings = node('details', '', 'ad-group')
    const home = () => visit({ view: '/build', path: [], filter: '', scrollTop: 0, focus: '' }, 'navigate')
    const reload = () => {
      if (selected(scope, selection, route)) return draw()
      retire()
      const message = node('p', 'This view is no longer available.')
      message.setAttribute('role', 'status')
      root.append(message)
    }
    settings.append(node('summary', 'Settings'), button('Home', home), button('Reload', reload))
    const health = node('span', selection.current ? 'Current' : 'Saved · read only')
    health.setAttribute('role', 'status')
    header.append(node('strong', 'Aiur', 'aiur-shell__wordmark'), node('span', scope.project + ' · ' + scope.repository),
      health, settings)
    const body = node('div', '', 'aiur-shell__body')
    const rail = node('nav', '', 'aiur-shell__sidebar')
    const resize = button('«', () => {
      const small = resize.textContent === '«'
      rail.setAttribute('data-small', String(small))
      resize.textContent = small ? '»' : '«'
      resize.setAttribute('aria-expanded', String(!small))
    })
    resize.className += ' aiur-shell__toggle'
    resize.setAttribute('aria-label', 'Toggle navigation')
    resize.setAttribute('aria-expanded', 'true')
    rail.append(resize, button('Build', home))
    const main = node('main', '', 'aiur-page')
    const toolbar = node('div', '', 'bd-toolbar'), pages = node('div'), panels = node('aside')
    const usage = node('div', '', 'bd-usage')
    usage.setAttribute('aria-label', 'Usage')
    main.append(node('h1', route.view), usage, toolbar, pages, panels)
    body.append(rail, main)
    shell.append(node('style', layout), header, body)
    root.append(shell)
    const ordered = [...selection.slots].sort((a, b) =>
      Number(b.id === 'Timeline') - Number(a.id === 'Timeline'))
    for (const slot of ordered) {
      const { id } = slot
      if (slot.slot !== 'page') continue
      const control = button(id, () => visit({ view: id, path: [], filter: route.filter, scrollTop: 0, focus: '' }, 'navigate'))
      control.setAttribute('aria-pressed', String(id === route.view))
      if (['Gateways','Workflows'].includes(id)) {
        const collapsed = node('details', '', 'ad-group')
        const summary = node('summary', id)
        summary.setAttribute('aria-label', id)
        summary.setAttribute('data-short', id[0])
        collapsed.append(summary, control)
        rail.append(collapsed)
      } else (['Projects','Features'].includes(id) ? rail : toolbar).append(control)
    }
    const owner = frame.signal
    for (const slot of ordered) {
      if (owner.aborted) return
      if (slot.slot === 'page') {
        if (slot.id === route.view) attach(slot, pages)
      } else if (slot.slot === 'panel') {
        const area = slot.id === 'Usage' ? usage : panels
        const opener = button(slot.id, () => attach(slot, area, opener))
        toolbar.append(opener)
        attach(slot, area, opener)
      } else if (slot.slot === 'action' && selection.current === true) attach(slot, toolbar)
    }
  }
  draw()
  return {
    /** Open a verified route or leave the current page intact. */
    navigate(next: Route) { return visit(next, 'navigate') },
    /** Drop a panel without remounting its neighbors. */
    hide(id: string) { if (id !== route.view) mounts.get(id)?.() },
    /** Revoke old bindings first. A missing replacement leaves the view empty. */
    replaceScope(next: Scope, replacement?: Selection) {
      if (disposed) return false
      retire()
      const start = replacement && selected(next, replacement, replacement.route)
      if (!start || !replacement) return false
      scope = { ...next }
      selection = { ...replacement }
      route = start
      draw()
      return true
    },
    /** Cancel all view lifetimes. */
    dispose() {
      if (disposed) return
      disposed = true
      retire()
    },
  }
}
