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
/** Build host for one opening. Use the signal passed to `open` and a new epoch. Browser history stays out. */
export type ProjectBuild = Omit<BuildHost, 'history' | 'theme'> & { history?: undefined }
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
type Opening = { choice: Readonly<ProjectChoice>, life: AbortController, build?: Exclude<ReturnType<typeof mountBuild>, string> }

const unavailable = 'Projects unavailable.', none = 'No projects are available.'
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

/**
 * Let one viewer choose which authorized project Build shows. Each choice gets its own Build mount.
 * The old view ends before the next project is asked for. Lost access returns to the list, never to another project.
 */
export function mountBuildProjects(root: HTMLElement, host: BuildProjects) {
  const source = host.signal, viewer = { ...host.viewer }, requested = host.requested && { ...host.requested }
  if (source.aborted || !named(viewer.actor) || !named(viewer.account)) return 'invalidRoute' as const
  const life = new AbortController(), { signal } = life, epochs = new Set<string>()
  let held: Offer[] | undefined, active: Opening | undefined, timer: number | undefined
  // The host may name a project or offer a single one at the start. After that only the operator chooses.
  let untouched = true, turn = 0, reading = 0, notice = '', drawn = ''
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
    if (host.signal === source && !source.aborted) return true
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
    const mine = ++reading
    let next: Offer[] | undefined
    clearTimeout(timer)
    try {
      const value = host.list(), now = host.now()
      if (mine !== reading || !alive()) return false
      if (value && value.actor === viewer.actor && value.account === viewer.account &&
          count(now) && count(value.expiresAtMs) && now < value.expiresAtMs) {
        next = offers(value.projects)
        timer = window.setTimeout(refresh,Math.min(2_147_483_647,value.expiresAtMs-now))
      }
    } catch { /* An unreadable list grants nothing. */ }
    if (mine !== reading || !alive()) return false
    held = next
    return true
  }
  const find = (choice: Identity) => held?.find(row => row.available && sameProject(row.choice,choice))?.choice

  async function start(choice: Readonly<ProjectChoice>) {
    const mine = ++turn, inside = frame.contains(document.activeElement)
    untouched = false
    retire()
    if (mine !== turn || !alive()) return
    const opening: Opening = active = { choice, life:new AbortController() }
    const current = () => active === opening && alive()
    notice = 'Opening…'
    draw(inside)
    try {
      const build = await host.open(choice,opening.life.signal)
      if (!current() || !read() || !current()) return
      // The answer can be late. Only the grant it was opened with may show it.
      const latest = find(choice)
      if (!latest || !sameGrant(latest,choice)) return settle()
      if (build && valid(build,opening)) {
        epochs.add(build.binding.epoch)
        const area = node('div','bp-build')
        view.append(area)
        const mounted = mountBuild(area,Object.assign(build,{ theme }))
        if (mounted !== 'invalidRoute') {
          if (!current()) return mounted.dispose()
          opening.build = mounted
          notice = ''
          return draw()
        }
      }
    } catch { /* Report the failure without its private reason. */ }
    if (current()) close('That project could not open. Try again or choose another.')
  }

  function valid(build: ProjectBuild, { choice,life }: Opening) {
    const { binding } = build
    return build.signal === life.signal && !build.history && !epochs.has(binding.epoch) &&
      binding.actor === viewer.actor && binding.account === viewer.account &&
      sameProject(binding,choice) && sameGrant(choice,binding)
  }

  function choose(choice: Identity) {
    if (!read()) return
    const latest = find(choice)
    if (!latest) {
      if (!held || active && !find(active.choice)) return settle()
      notice = 'That project is not available. Choose another.'
      return draw()
    }
    if (active && sameProject(active.choice,latest) && sameGrant(active.choice,latest)) {
      expand(false)
      toggle.focus({ preventScroll:true })
    } else void start(latest)
  }

  // Compare the open project with the list that was just read.
  function settle() {
    if (!held) return close(unavailable)
    if (active) {
      const latest = find(active.choice)
      if (!latest) return close(!held.length ? none : held.some(row => sameProject(row.choice,active!.choice))
        ? 'Choose a project with a unique label.' : 'Access to that project ended. Choose another.')
      if (!sameGrant(latest,active.choice)) return void start(latest)
      active.build?.refresh()
      return draw()
    }
    const sole = held.length === 1 ? held[0].choice : undefined
    const matches = held.filter(({ choice }) => requested && choice.project === requested.project &&
      choice.repository === requested.repository && (requested.instance === undefined || choice.instance === requested.instance))
    const first = requested ? matches.length === 1 && matches[0].available ? matches[0].choice : undefined : sole
    if (untouched && first) return void start(first)
    if (!held.length) notice = none
    else if (untouched && requested) notice = 'That project is not available. Choose another.'
    else if (untouched || notice === unavailable || notice === none) notice = 'Choose a project to open Build.'
    if (requested || held.length) untouched = false
    draw()
  }

  function refresh() {
    if (!alive() || !read()) return false
    settle()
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
