import { mountBuild, type BuildBinding, type BuildHost } from './build.ts'
import { button, labelled, node } from './build-dom.ts'
import type { Theme } from './build-shell.ts'

type Viewer = Pick<BuildBinding, 'actor' | 'account'>
type Identity = Pick<BuildBinding, 'project' | 'repository' | 'instance'>
/** One project this viewer may open. The host approves `name` and `label` for display. */
export type ProjectChoice = Identity & Pick<BuildBinding, 'grant' | 'grantRevision'> & {
  name: string
  /** Always shown after the name. Projects with the same name each need one. */
  label?: string
}
/** Every project the viewer may open now, held locally and valid until its earliest expiry. */
export type ProjectList = Viewer & { expiresAtMs: number, projects: readonly ProjectChoice[] }
/** Build host for one opening. Use the signal passed to `open` and a new epoch. Browser history and Runtime controls stay out. */
export type ProjectBuild = Omit<BuildHost, 'history' | 'newStarts' | 'theme'> & { history?: undefined, newStarts?: undefined }
/**
 * Authorized local choices for one viewer. Abort the signal when the viewer or session ends.
 * Call refresh when the list, a grant or the open project's reading changes.
 */
export type BuildProjects = {
  viewer: Viewer
  signal: AbortSignal
  now(): number
  list(): ProjectList | null
  /** Check access again and bind fresh reads. Stop any work when the signal aborts. */
  open(choice: Readonly<ProjectChoice>, signal: AbortSignal): ProjectBuild | null | Promise<ProjectBuild | null>
  /** An explicit choice made elsewhere. It opens only if exactly one project matches. */
  requested?: Identity
  theme?: Theme
}
type Offer = { choice: Readonly<ProjectChoice>, text: string, available: boolean }
type Opening = { choice: Readonly<ProjectChoice>, life: AbortController, signal: AbortSignal, build?: Exclude<ReturnType<typeof mountBuild>, string> }

const unavailable = 'Projects unavailable.', none = 'No projects are available.'
const missing = 'That project is not available. Choose another.'
const several = 'Choose a project to open Build.'
const fields = ['actor','account','project','repository','instance','grantRevision','executor','epoch','grant'] as const
const named = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const count = (value: number) => Number.isSafeInteger(value) && value >= 0
// Names that look the same must count as the same.
const folded = (text: string) => text.normalize('NFKC').replace(/\p{C}/gu,'').replace(/\s+/g,' ').trim().toLowerCase()
const sameProject = (a: Identity, b: Identity) =>
  a.project === b.project && a.repository === b.repository && a.instance === b.instance
const sameGrant = (a: ProjectChoice, b: Pick<BuildBinding, 'grant' | 'grantRevision'>) =>
  a.grant === b.grant && a.grantRevision === b.grantRevision

function offers(projects: readonly ProjectChoice[]): Offer[] {
  const choices = projects.map(({ project,repository,instance,grant,grantRevision,name,label }) =>
    Object.freeze({ project,repository,instance,grant,grantRevision,name,label }))
    .filter(row => [row.project,row.repository,row.grant,row.grantRevision].every(named) &&
      (row.instance === undefined || named(row.instance)) && named(row.name) && folded(row.name))
  const once = <T>(items: T[], test: (item: T) => boolean) => items.filter(test).length === 1
  const rows = choices.map(choice => {
    const label = named(choice.label) && folded(choice.label) ? ' · ' + choice.label.trim() : ''
    const clear = !!label || once(choices,other => folded(other.name) === folded(choice.name))
    return { choice,text:choice.name.trim() + label,clear }
  })
  return rows.map(({ choice,text,clear }) => ({ choice,text,available:clear &&
    once(rows,row => folded(row.text) === folded(text)) &&
    once(choices,other => sameProject(other,choice)) }))
}

// A getter can end the session while it returns a method. So check around every lookup and right before every call.
function guarded<T extends object>(host: T, live: () => boolean, own: Partial<T> = {}): T {
  // Build compares these values between reads, so each one keeps its identity.
  const kept = new WeakMap<object, unknown>()
  const keep = (item: object, make: () => unknown) => {
    if (!kept.has(item)) kept.set(item,make())
    return kept.get(item)
  }
  return new Proxy({} as T,{
    get(_,key) {
      if (!live()) return
      if (Object.hasOwn(own,key)) return own[key as keyof T]
      const item: unknown = Reflect.get(host,key)
      if (!live()) return
      if (typeof item === 'function') return keep(item,() => (...args: unknown[]) => {
        // A view or ticket has its own check, because only that part may have closed.
        const [view] = args as [{ current?: unknown }?]
        if (typeof view?.current === 'function' ? view.current() : live()) return Reflect.apply(item,host,args)
      })
      // Runs stay the host's own object. A view can hold the same reader, and Build shares one reading between them.
      return item && ['links','views','panels'].includes(String(key)) ? keep(item,() => guarded(item,live)) : item
    },
    ownKeys:() => Reflect.ownKeys(host),
    getOwnPropertyDescriptor(_,key) {
      const found = Reflect.getOwnPropertyDescriptor(host,key)
      return found && { ...found,configurable:true }
    },
  })
}

/**
 * Let one viewer choose which authorized project Build shows. Each choice gets its own Build mount.
 * The old view ends before the next project is asked for. Lost access returns to the list, never to another project.
 */
export function mountBuildProjects(root: HTMLElement, host: BuildProjects) {
  // Name each field. A spread drops getters on a class and hidden fields, and a lost instance would match another one.
  const source = host.signal, { actor,account } = host.viewer, viewer = { actor,account }, request = host.requested
  const requested = request && { project:request.project,repository:request.repository,instance:request.instance }
  if (source.aborted || !named(viewer.actor) || !named(viewer.account)) return 'invalidRoute' as const
  const life = new AbortController(), { signal } = life, epochs = new Set<string>()
  let held: Offer[] | undefined, active: Opening | undefined, timer: number | undefined
  // The host may name a project or offer a single one at the start. After that only the operator chooses.
  let untouched = true, turn = 0, clicks = 0, reading = 0, notice = '', drawn = ''
  let theme: Theme = host.theme ?? 'dark'

  const frame = node('div','aiur-projects')
  frame.dataset.theme = theme
  const bar = node('header','bp-bar'), name = node('h2','bp-name'), note = node('p','bp-note')
  const menu = labelled(node('nav','bp-menu'),'Projects'), view = node('div','bp-view')
  const toggle = button('bp-switch','Switch project',() => { if (alive()) expand(menu.hidden) })
  name.tabIndex = -1
  note.setAttribute('role','status')
  bar.append(name,note,toggle)
  frame.append(bar,menu,view)

  // Host code can end or replace the session before dispose runs.
  function alive() {
    if (signal.aborted) return false
    const parent = host.signal
    // That read runs host code too, and it can dispose this picker.
    if (signal.aborted) return false
    if (parent === source && !source.aborted) return true
    dispose()
    return false
  }

  function expand(open: boolean) {
    menu.hidden = !open
    toggle.setAttribute('aria-expanded',String(open))
  }

  // Redraw only a real change, so an open menu survives live updates.
  function draw(inside = frame.contains(document.activeElement)) {
    const shown = active && held?.find(row => sameProject(row.choice,active!.choice))
    const next = JSON.stringify([notice,held?.indexOf(shown!),held?.map(({ choice,text,available }) =>
      [choice.project,choice.repository,choice.instance,text,available])])
    if (next === drawn) return
    drawn = next
    const at = document.activeElement, chosen = menu.contains(at)
    name.textContent = shown?.text ?? 'Projects'
    note.textContent = notice
    toggle.hidden = !shown || (held?.length ?? 0) < 2
    frame.dataset.open = String(!!shown)
    const list = node('ul')
    for (const row of held ?? []) {
      const item = node('li'), pick = button('bp-choice',row.text,row.available ? () => choose(row.choice) : undefined)
      if (row === shown) pick.setAttribute('aria-current','true')
      item.append(pick)
      if (!row.available) item.append(node('small','','Unavailable. Another project looks the same.'))
      list.append(item)
    }
    menu.replaceChildren(list)
    expand(!shown)
    if (inside && (chosen || toggle.hidden && at === toggle || !frame.contains(document.activeElement))) name.focus({ preventScroll:true })
  }

  // Remove the old view before any host code runs. Its theme is the viewer's choice, so keep that.
  function retire() {
    const old = active
    active = undefined
    const last = view.querySelector<HTMLElement>('.aiur-build')?.dataset.theme
    if (last === 'light' || last === 'dark') frame.dataset.theme = theme = last
    view.replaceChildren()
    old?.life.abort()
  }

  function close(message: string) {
    const inside = frame.contains(document.activeElement), mine = ++turn
    notice = message
    retire()
    if (mine === turn && alive()) draw(inside)
  }

  function read() {
    if (!alive()) return false
    // Host code can refresh while it is read. Then the newer list already holds, so use that one.
    const mine = ++reading, live = () => mine === reading && alive() && mine === reading
    let next: Offer[] | undefined
    clearTimeout(timer)
    try {
      const { list } = host
      if (!live()) return alive()
      const value = list.call(host)
      if (!live()) return alive()
      const clock = host.now
      if (!live()) return alive()
      const now = clock.call(host)
      if (!live()) return alive()
      if (value && value.actor === viewer.actor && value.account === viewer.account) {
        const { expiresAtMs } = value, rows = offers(value.projects)
        if (!live()) return alive()
        if (count(now) && count(expiresAtMs) && now < expiresAtMs) {
          timer = window.setTimeout(refresh,Math.min(2_147_483_647,expiresAtMs-now))
          next = rows
        }
      }
    } catch { /* An unreadable list, or one without a deadline, grants nothing. */ }
    if (!live()) return alive()
    held = next
    return true
  }
  const find = (choice: Identity) => held?.find(row => row.available && sameProject(row.choice,choice))?.choice

  // Why the list no longer offers this choice.
  function reason(choice: Identity, gone: string) {
    if (!held) return unavailable
    if (!held.length) return none
    return held.some(row => sameProject(row.choice,choice)) ? 'Choose a project with a unique label.' : gone
  }

  // The single project that may open without a click.
  function automatic() {
    if (!requested) return held?.length === 1 ? held[0].choice : undefined
    const matches = held?.filter(({ choice }) => choice.project === requested.project &&
      choice.repository === requested.repository && (requested.instance === undefined || choice.instance === requested.instance))
    return matches?.length === 1 && matches[0].available ? matches[0].choice : undefined
  }

  async function start(target: Identity, clicked = true) {
    const mine = ++turn, click = clicks, inside = frame.contains(document.activeElement)
    untouched = false
    retire()
    // Ending the old project ran host code. Ask only for what the list still offers.
    // A newer click counts even if its project is gone, because it already told the operator so.
    if (mine !== turn || !read() || mine !== turn || click !== clicks) return
    const choice = find(target)
    if (!choice || !clicked && !automatic()) {
      notice = !choice ? reason(target,missing) : requested ? missing : several
      return draw(inside)
    }
    // One signal for both ends, so an older abort listener cannot reach Build after the session ended.
    const life = new AbortController()
    const opening: Opening = active = { choice, life, signal:AbortSignal.any([source,life.signal]) }
    const current = () => active === opening && alive() && active === opening
    // Access can change whenever host code runs. Only the grant that was asked for may show an answer.
    const still = () => {
      if (!current() || !read() || !current()) return false
      const latest = find(choice)
      if (latest && sameGrant(latest,choice)) return true
      settle()
      return false
    }
    notice = 'Opening…'
    draw(inside)
    // Moving the focus can run host code too.
    if (!current()) return
    // Report a failure without its private reason.
    let build: ProjectBuild | null = null
    try {
      const { open } = host
      if (!current()) return
      build = await open.call(host,choice,opening.signal)
    } catch { /* Shown below. */ }
    if (!still()) return
    try {
      const bound = build && bind(build,opening,current)
      if (bound) {
        epochs.add(bound.binding.epoch)
        const area = node('div','bp-build')
        view.append(area)
        const mounted = mountBuild(area,bound)
        if (mounted !== 'invalidRoute') {
          if (!still()) return mounted.dispose()
          opening.build = mounted
          notice = ''
          return draw()
        }
      }
    } catch { /* Shown below. */ }
    if (still()) close('That project could not open. Try again or choose another.')
  }

  // Read each checked field once and mount that value. Build reaches everything else through the guard.
  function bind(build: ProjectBuild, { choice,signal }: Opening, live: () => boolean): BuildHost | undefined {
    const from = build.binding, binding = {} as BuildBinding
    for (const field of fields) {
      if (!live()) return
      Object.assign(binding,{ [field]:from[field] })
    }
    if (!live() || build.signal !== signal || !live() || build.history || epochs.has(binding.epoch) || binding.actor !== viewer.actor ||
        binding.account !== viewer.account || !sameProject(binding,choice) || !sameGrant(choice,binding)) return
    return guarded<BuildHost>(build,live,{ binding,theme,signal,history:undefined,newStarts:undefined })
  }

  function choose(choice: Identity) {
    const mine = ++clicks
    // The operator can choose again while the list is read. The newest choice wins.
    if (!read() || mine !== clicks) return
    const latest = find(choice), before = active, same = before && sameProject(before.choice,choice)
    if (latest && !same) return void start(latest)
    // The new list also applies to the project that is open.
    settle()
    if (!alive() || active !== before) return
    if (!latest) {
      notice = reason(choice,missing)
      draw()
    } else {
      expand(false)
      if (!toggle.hidden) toggle.focus({ preventScroll:true })
    }
  }

  // Compare the open project with the list that was just read.
  function settle() {
    if (!held) return close(unavailable)
    if (active) {
      const latest = find(active.choice)
      if (!latest) return close(reason(active.choice,'Access to that project ended. Choose another.'))
      if (!sameGrant(latest,active.choice)) return void start(latest)
      return draw()
    }
    const first = untouched && automatic()
    if (first) return void start(first,false)
    if (!held.length) notice = none
    else if (untouched && requested) notice = missing
    else if (untouched || notice === unavailable || notice === none) notice = several
    if (requested || held.length) untouched = false
    draw()
  }

  function refresh() {
    if (!read()) return false
    const before = active
    settle()
    if (active === before) active?.build?.refresh()
    return !!held && alive()
  }

  function dispose() {
    if (signal.aborted) return
    turn++
    clearTimeout(timer)
    held = undefined
    life.abort()
    frame.remove()
    retire()
    source.removeEventListener('abort',dispose)
  }
  source.addEventListener('abort',dispose,{ once:true })
  frame.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || menu.hidden || !active) return
    expand(false)
    toggle.focus({ preventScroll:true })
  },{ signal })
  const outside = (event: Event) => {
    const at = event.target as Node
    if (active && !menu.hidden && !menu.contains(at) && !toggle.contains(at)) expand(false)
  }
  document.addEventListener('pointerdown',outside,{ signal })
  document.addEventListener('focusin',outside,{ signal })
  root.replaceChildren(frame)
  refresh()
  return { refresh,dispose }
}
