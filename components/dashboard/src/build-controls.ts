// Adapted from build-home/{tools,filters}.js at be8676b3. See build.css for the original licenses.
import { clippedLinks, columns, step, subset, ticketKey, type Ticket, type Board, type Column, type Display, type Density } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'

/** @internal Slot names and link IDs are public. Change only the visible label. */
export const views = [
  ['dag','DAG'], ['graph','Timeline'], ['kanban','Kanban'], ['gantt','Gantt'], ['list','List'], ['layers','Build order'],
] as const
/** @internal */
export const viewLabel = (view: View) => view === 'Build order' ? 'Stack' : view
/** @internal */
export type View = typeof views[number][1]
/** @internal */
export const spans = [1,2,3,5,7,10,14,21,30]
/** @internal */
export type Filters = Board['state']['scope']
/** @internal */
export type Controls = {
  view: View
  columns: Set<Column>
  density?: Density
  count: number
  filters: Picks
  reopen?: { label: Menu, value: string }
}

/** @internal */
export function controls(view: View): Controls {
  return { view, columns: new Set(['plan','now']), count: step, filters: new Map() }
}

type Render = {
  display: Display, state: Controls, menus: Map<Menu,Option[]>, current(): boolean
  available(view: View): boolean
  change(fn: () => void, focus?: string): void
  signal: AbortSignal
}

/** @internal V0 band-scroll.js returns to the Live band on time axes and the top on ticket boards. */
export function liveButton(viewport: HTMLElement, current: () => boolean) {
  const live = labelled(button('bd-live','Live',() => {
    if (!current()) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || viewport.closest('.bd-root.rm')
    viewport.scrollTo({ top:Number(viewport.dataset.origin ?? 0),behavior:reduced ? 'instant' : 'smooth' })
  }),'Jump to live')
  live.title = 'Jump to live'
  live.dataset.focus = 'live'
  live.prepend(node('i'))
  return live
}

/** @internal One control in one place for every view. At either end a press keeps the current level. */
export function detail(names: readonly string[], at: number, choose: (level: number, focus: string) => void) {
  const group = labelled(node('div', 'bd-seg bd-zoom bd-detail'), 'Detail', 'group')
  const step = (by: 1 | -1, text: string, title: string) => {
    const next = Math.max(0, Math.min(names.length - 1, at + by)), focus = 'detail:' + by
    const el = labelled(button(next === at ? 'end' : '', text, () => choose(next, focus)), title + ', showing ' + names[at])
    el.title = title
    el.dataset.focus = focus
    return el
  }
  group.append(step(-1, '−', 'Less detail'), node('span', 'bd-zv', names[at]), step(1, '+', 'More detail'))
  return group
}

function tabs({ state, available, change, current }: Render) {
  const list = labelled(node('div', 'bd-seg vw'), 'View', 'tablist')
  const enabled: HTMLButtonElement[] = []
  for (const [name, view] of views) {
    const selected = state.view === view, label = viewLabel(view)
    const focus = 'view:' + view
    const choose = () => change(() => { state.view = view }, focus)
    const el = labelled(button(selected ? 'on' : '', '', available(view) ? choose : undefined), label, 'tab')
    el.title = el.disabled ? label + ' unavailable' : label
    el.dataset.v = name === 'layers' ? 'build-order' : name
    el.dataset.focus = focus
    el.tabIndex = selected ? 0 : -1
    el.setAttribute('aria-selected', String(selected))
    el.append(icon(name), node('span', '', label))
    if (!el.disabled) enabled.push(el)
    list.append(el)
  }
  list.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || !current()) return
    const index = enabled.findIndex(item => item === event.target)
    if (index < 0) return
    const target = new Map([['Home', 0], ['End', enabled.length - 1],
      ['ArrowRight', (index + 1) % enabled.length], ['ArrowLeft', (index + enabled.length - 1) % enabled.length]])
    const next = target.get(event.key)
    if (next === undefined) return
    event.preventDefault()
    enabled[next].focus()
  })
  return list
}

function choices(model: Render) {
  const right = node('div', 'bd-bar-r')
  if (model.state.view !== 'Kanban') return right
  const cols = labelled(node('div', 'bd-seg kb-cols'), 'Columns', 'group')
  const { columns: visible, density } = model.display
  for (const [key, label] of columns) {
    const active = visible.has(key)
    const focus = 'column:' + key
    const el = button(active ? 'on' : '', label, () => {
      if (active && visible.size === 1) return
      model.change(() => active ? visible.delete(key) : visible.add(key), focus)
    })
    el.title = (active ? 'Hide ' : 'Show ') + label
    el.setAttribute('aria-pressed', String(active))
    if (active && visible.size === 1) el.setAttribute('aria-disabled', 'true')
    el.dataset.kcol = key
    el.dataset.focus = focus
    cols.append(el)
  }
  const sizes = ['line', 'full'] as const
  const size = detail(['Small', 'Medium'], sizes.indexOf(density), (level, focus) =>
    model.change(() => { model.state.density = sizes[level] }, focus))
  for (const [i, key] of [[0,'line'],[2,'full']] as const) {
    const el = size.children[i] as HTMLElement
    el.dataset.ksize = key
    el.setAttribute('aria-pressed', String(density === key))
  }
  right.append(cols, size)
  return right
}

type Menu = 'Lane' | 'Feature' | 'Model' | 'Ticket' | 'Agent'
type Picks = Map<Menu,Set<string>>
type Option = { value: string, title: string, scope?: Filters, matches?: (row: Ticket) => boolean }
type Tags = Partial<Record<'Model' | 'Agent',string>>

// V0 match.js leaves a plan with no queue evidence unclassified. BO-58 also distinguishes unknown blockers.
function queued(row: Ticket) {
  return row.sec === 'plan' && row.qpos !== null && row.blocked === false &&
    row.cue?.held === null && row.cue.waitAny === false
}

function options(all: Board, tags: Tags[]) {
  const rows = Object.values(all.sections).flat()
  const names = (name: 'feature' | 'lane'): Option[] => [...new Set(rows.map(row => row[name]))]
    .flatMap(value => value ? [{ value, title: name === 'feature' ? '#' + value : value, scope:{ [name]:value } }] : [])
  const values = (name:'Model' | 'Agent') => [...new Set(tags.flatMap(tag=>tag[name] ? [tag[name]] : []))]
    .sort().map(value=>({value,title:value}))
  const ticket: Option[] = [
    { value:'inProgress', title:'In progress', matches:row=>row.sec==='now' },
    { value:'queued', title:'Queued', matches:queued },
    { value:'queueHeld', title:'Held', scope:{queueHeld:true} }, { value:'paused', title:'Paused', scope:{paused:true} },
    { value:'blocked', title:'Blocked', scope:{blocked:true} }, { value:'stalled', title:'Stalled', scope:{stalled:true} },
    { value:'notQueued', title:'Not queued', matches:row=>row.sec==='nq' },
  ]
  return new Map<Menu, Option[]>([['Lane', names('lane')], ['Feature', names('feature')],
    ['Model', values('Model')], ['Ticket', ticket], ['Agent', values('Agent')]])
}

/** @internal Union choices within a menu, then intersect menus on the same authorized ticket generations. */
export function filterBoard(all: Board, picks: Picks, read: (scope: Filters) => Board | undefined, tagsFor: (row: Ticket) => Tags) {
  const tags = new Map(all.sections.now.map(row => [ticketKey(row),tagsFor(row)]))
  const samples = [...tags.values()]
  const menus = options(all,samples)
  const running = samples.every(tag=>tag.Agent) ? samples.filter(tag=>tag.Agent==='Running').length : undefined
  const required: Filters = {}
  const groups: Option[][] = []
  for (const [menu, selected] of picks) {
    const available = menus.get(menu)!
    for (const value of selected) if (!available.some(item=>item.value===value)) selected.delete(value)
    if (!selected.size) { picks.delete(menu); continue }
    const choices = available.filter(option=>selected.has(option.value) && (option.scope || option.matches))
    if (choices.length === 1 && choices[0].scope) Object.assign(required,choices[0].scope)
    else if (choices.length) groups.push(choices)
  }
  const board = Object.keys(required).length ? read(required) : all
  if (!board) return
  const matches: Set<string>[] = []
  for (const choices of groups) {
    const either = new Set<string>()
    for (const {scope,matches:accepts} of choices) {
      const source = scope ? read(scope) : all
      if (!source) return
      for (const row of Object.values(source.sections).flat()) {
        if (!accepts || accepts(row)) either.add(ticketKey(row))
      }
    }
    matches.push(either)
  }
  for (const name of ['Model','Agent'] as const) {
    const selected = picks.get(name)
    if (selected) matches.push(new Set([...tags].flatMap(([key,tag])=>selected.has(tag[name] ?? '') ? [key] : [])))
  }
  const selected = matches.length ? subset(board,matches) : board
  if (selected===all) return { menus, running, board:all }
  const clipped = clippedLinks(Object.values(all.sections).flat(),Object.values(selected.sections).flat())
  return { menus, running, board:{ ...selected,clipped } }
}

function filters({ menus, current, state, change, signal }: Render) {
  const bar = node('div', 'bd-filters')
  const { filters, reopen } = state
  delete state.reopen
  let popup: HTMLElement | undefined, trigger: HTMLButtonElement | undefined
  function close() {
    trigger?.setAttribute('aria-expanded', 'false')
    trigger?.classList.remove('open')
    popup?.remove()
    popup = trigger = undefined
  }
  function open(el: HTMLButtonElement, label: Menu, options: Option[], index = 0) {
    if (!current()) return
    const collapse = el === trigger
    close()
    if (collapse) return
    trigger = el
    trigger.setAttribute('aria-expanded', 'true')
    trigger.classList.add('open')
    popup = labelled(node('div', 'bd-pop'), label, 'group')
    for (const { title, value } of options) {
      const selected = filters.get(label) ?? new Set<string>()
      const active = selected.has(value)
      const choice = button(active ? 'bd-opt on' : 'bd-opt', title, () => change(() => {
        if (label === 'Feature') selected.clear()
        else state.reopen = {label,value}
        if (active) selected.delete(value)
        else selected.add(value)
        if (selected.size) filters.set(label,selected)
        else filters.delete(label)
        state.count = step
      }, el.dataset.focus))
      choice.setAttribute('aria-pressed', String(active))
      popup.append(choice)
    }
    bar.append(popup)
    const left = Math.min(el.offsetLeft, Math.max(0, bar.clientWidth - popup.offsetWidth))
    popup.style.left = left + 'px'
    const item = popup.querySelectorAll('button')[index]
    item?.focus({ preventScroll: true })
    if (item && item.offsetTop + item.offsetHeight > popup.clientHeight) popup.scrollTop = item.offsetTop
  }
  bar.append(icon('filter'))
  for (const [label, entries] of menus) {
    const count = filters.get(label)?.size
    const el: HTMLButtonElement = button(count ? 'bd-fg has' : 'bd-fg', label,
      entries.length ? () => open(el, label, entries) : undefined)
    el.dataset.focus = 'filter:' + label
    el.dataset.g = label.toLowerCase()
    if (entries.length) el.setAttribute('aria-expanded', 'false')
    else el.title = label + ' filter unavailable'
    if (reopen?.label === label) {
      const index = entries.findIndex(entry=>entry.value===reopen.value)
      if (index >= 0) el.addEventListener('focus',()=>open(el,label,entries,index),{once:true,signal})
    }
    if (count) el.append(node('b','',String(count)))
    el.append(icon('chev'))
    bar.append(el)
  }
  if (filters.size) bar.append(button('bd-fclear', 'Clear', () =>
    change(() => { filters.clear(); state.count = step }, 'filter:Lane')))
  bar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && trigger) { trigger.focus(); close() }
  })
  document.addEventListener('pointerdown', event => {
    if (!bar.contains(event.target as Node)) close()
  }, { signal })
  bar.addEventListener('focusout', event => {
    if (event.relatedTarget && !bar.contains(event.relatedTarget as Node)) close()
  })
  return bar
}

/** @internal */
export function toolbar(model: Render) {
  const bar = node('div', 'bd-toolbar')
  const left = node('div', 'bd-bar-l')
  left.append(tabs(model))
  const right = choices(model)
  bar.append(left, filters(model), right)
  return { root: bar, left, right }
}
