import { mountDashboard, type Contribution, type Route, type Scope, type Selection, type SlotContext } from './shell.ts'

type Snapshot = { scope: Scope, designRevision: string }
/** A pre-bound owner operation. The owner rechecks permission and revision at its effect boundary. */
export type DashboardAction = Snapshot & {
  owner: string, id: string, revision: string, allowed: (route: Route) => boolean, invoke: () => void
}
/** Forward a scoped observation or a confirmed owner action only while this contribution is mounted. */
export type NavigationContext = SlotContext & {
  present: (snapshot: Snapshot, draw: (root: HTMLElement) => void) => boolean
  act: (id: string, revision: string) => boolean
}
type Installed = Extract<Contribution, { mount: unknown }>
type Page = Omit<Installed, 'mount'> & { mount: (context: NavigationContext) => ReturnType<Installed['mount']> }
/** Authorized routes, local bindings and grants for a single design revision. */
export type NavigationSelection = Omit<Selection, 'slots'> & {
  designRevision: string, actions?: readonly DashboardAction[],
  slots: readonly (Page | (Omit<Installed, 'mount'> & { load: () => Promise<Page> }))[]
}
type Input = NavigationSelection & { root: HTMLElement, scope: Scope, browser?: Window }

const copy = ({ view, path, filter, scrollTop, focus }: Route): Route => ({ view, path: [...path], filter, scrollTop, focus })
const keys = ['actor','account','project','repository','instance','grantRevision'] as const

function matches(expected: Snapshot, value: Snapshot) {
  return value?.designRevision === expected.designRevision &&
    keys.every(key => value.scope?.[key] === expected.scope[key])
}

function missingFocus(host: HTMLElement, container: HTMLElement) {
  const heading = host.querySelector('h1')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll:true })
  }
  const message = host.ownerDocument.createElement('p')
  message.setAttribute('role','status')
  message.textContent = 'The previous selection is unavailable.'
  container.append(message)
}

function focusPage(host: HTMLElement, { root, route, signal }: SlotContext) {
  if (signal.aborted) return
  root.scrollTop = route.scrollTop
  if (!route.focus || root.contains(host.ownerDocument.activeElement)) return
  const target = Array.from(root.querySelectorAll<HTMLElement>('[id],[data-focus]'))
    .find(el => el.id === route.focus || el.getAttribute('data-focus') === route.focus)
  if (target) target.focus({ preventScroll:true })
  else missingFocus(host, root)
}

/**
 * Bind the shell to one history per authorization lifetime. A supplied browser must dedicate its history to this viewer.
 * @param input - Use only local snapshots. Replace the selection on every scope, grant or design change.
 * @returns Navigation controls, or invalidRoute before opening any view.
 */
export function bindNavigation(input: Input) {
  const { root } = input
  let browser = input.browser
  const history: Route[] = []
  let cursor = 0, restoring: number | undefined
  const freshKey = () => crypto.getRandomValues(new Uint32Array(4)).join('-')
  let key = freshKey(), disposed = false

  function record(method: 'pushState' | 'replaceState') {
    try { browser?.history[method]({ key, cursor }, '') }
    catch { browser = undefined }
  }

  function changed(route: Route, mode: 'navigate' | 'save') {
    const push = mode === 'navigate' && restoring === undefined
    if (push) history.length = ++cursor
    else if (restoring !== undefined) cursor = restoring
    history[cursor] = copy(route)
    if (push) record('pushState')
  }

  function bind(scope: Scope, options: NavigationSelection): Selection {
    const { designRevision, current, allows } = options
    const actions = options.actions?.map(action => ({ ...action, scope: { ...action.scope } })) ?? []
    const expected = { scope: { ...scope }, designRevision }
    const lifetime = key
    history[0] = copy(options.route)
    const wrap = ({ id: owner, slot, version, mount: open }: Page): Installed => ({
      id: owner, slot, version,
      mount(context) {
        // Build aliases resolve inside the shell before the first contribution receives the route.
        history[cursor] = copy(context.route)
        const active = () => !disposed && lifetime === key && !context.signal.aborted
        const allowed = () => {
          if (!active()) return false
          try { return (!allows || allows(copy(history[cursor])) === true) && active() }
          catch { return false }
        }
        const result = open({
          ...context,
          present(snapshot, draw) {
            if (!matches(expected, snapshot) || !allowed()) return false
            draw(context.root)
            return true
          },
          act(id, revision) {
            if (current !== true || !id.trim() || !revision.trim() || !allowed()) return false
            const targets = actions.filter(action => action.owner === owner && action.id === id &&
              action.revision === revision && matches(expected, action))
            if (targets.length !== 1) return false
            const [target] = targets
            try { if (target.allowed(copy(history[cursor])) !== true || !active()) return false }
            catch { return false }
            target.invoke()
            return true
          },
        })
        function restore(release: () => void) {
          if (active() && slot === 'page') focusPage(root, context)
          return release
        }
        return typeof result === 'function' ? restore(result) : result.then(restore)
      },
    })
    const slots = options.slots.map(slot => 'mount' in slot ? wrap(slot)
      : { ...slot, load: async () => wrap(await slot.load()) })
    return { ...options, slots }
  }

  if (!input.designRevision?.trim() || !Array.isArray(input.route?.path)) return 'invalidRoute' as const
  const viewer = mountDashboard({ root, scope: input.scope, ...bind(input.scope, input), changed })
  if (viewer === 'invalidRoute') return viewer
  const { navigate } = viewer
  function restore(index: number) {
    if (!Number.isSafeInteger(index) || !history[index] || disposed) return false
    const saved = history[index]
    restoring = index
    try {
      if (navigate(saved)) return true
      const parent = { view: saved.view, path: [], filter: saved.filter, focus: '', scrollTop: 0 }
      if (!navigate(parent) && !navigate({ ...parent, filter: '' })) return false
      missingFocus(root, root)
      return true
    } finally { restoring = undefined }
  }
  const pop = (event: PopStateEvent) => {
    if (browser && event.state?.key === key) restore(event.state.cursor)
  }
  record('replaceState')
  browser?.addEventListener('popstate', pop)
  return {
    navigate,
    hide: viewer.hide,
    /** Revalidate the previous route and restore it without adding another entry. */
    back() {
      if (disposed || !cursor) return false
      if (!browser) return restore(cursor - 1)
      try { browser.history.back() }
      catch { browser = undefined; return restore(cursor - 1) }
      return true
    },
    /** Retire all history, late results and actions, including for a design change on the same ticket. */
    replaceScope(scope: Scope, next?: NavigationSelection) {
      if (disposed) return false
      key = freshKey()
      history.length = 0
      cursor = 0
      const selection = next?.designRevision?.trim() && Array.isArray(next.route?.path) ? bind(scope, next) : undefined
      const opened = viewer.replaceScope(scope, selection)
      record('replaceState')
      return opened
    },
    /** Release the mounted views and any browser history listener. */
    dispose() {
      disposed = true
      history.length = 0
      input.browser?.removeEventListener('popstate', pop)
      viewer.dispose()
    },
  }
}
