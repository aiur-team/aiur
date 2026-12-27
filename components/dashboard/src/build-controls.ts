// Adapted from build-home/{tools,filters}.js at be8676b3. See build.css for the original licenses.
import { columns, step, type Board, type Column, type Display, type Density } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'

/** @internal */
export const views = [
  ['graph','Timeline'], ['kanban','Kanban'], ['gantt','Gantt'], ['list','List'], ['layers','Build order'],
] as const
/** @internal */
export type View = typeof views[number][1]
/** @internal */
export type Filters = Board['state']['scope']
/** @internal */
export type Controls = {
  view: View
  columns: Set<Column>
  density?: Density
  count: number
  filters: Filters
}

/** @internal */
export function controls(view: View): Controls {
  return { view, columns: new Set(['plan','now']), count: step, filters: {} }
}

type Render = {
  display: Display, state: Controls, all: Board
  available(view: View): boolean
  change(fn: () => void, focus?: string): void
  signal: AbortSignal
}

function tabs({ state, available, change }: Render) {
  const list = labelled(node('div', 'bd-seg vw'), 'View', 'tablist')
  const enabled: HTMLButtonElement[] = []
  for (const [name, label] of views) {
    const selected = state.view === label
    const focus = 'view:' + label
    const choose = () => change(() => { state.view = label }, focus)
    const el = labelled(button(selected ? 'on' : '', '', available(label) ? choose : undefined), label, 'tab')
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
  const size = labelled(node('div', 'bd-seg'), 'Card size', 'group')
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
  for (const [key, label, title] of [['line','S','Small cards'],['full','M','Medium cards']] as const) {
    const focus = 'size:' + key
    const el = labelled(button(density === key ? 'on' : '', label, () =>
      model.change(() => { model.state.density = key }, focus)), title)
    el.title = title
    el.setAttribute('aria-pressed', String(density === key))
    el.dataset.ksize = key
    el.dataset.focus = focus
    size.append(el)
  }
  right.append(cols, size)
  return right
}

type Option = { title: string, name: keyof Filters, value: string | true }

function options(all: Board) {
  const rows = Object.values(all.sections).flat()
  const names = (name: 'feature' | 'lane'): Option[] => [...new Set(rows.map(row => row[name]))]
    .flatMap(value => value ? [{ name, value, title: name === 'feature' ? '#' + value : value }] : [])
  const ticket: Option[] = [
    { name: 'queueHeld', title: 'Held', value: true }, { name: 'paused', title: 'Paused', value: true },
    { name: 'blocked', title: 'Blocked', value: true }, { name: 'stalled', title: 'Stalled', value: true },
  ]
  return new Map<string, Option[]>([['Lane', names('lane')], ['Feature', names('feature')],
    ['Model', []], ['Ticket', ticket], ['Agent', []]])
}

function filters({ all, state, change, signal }: Render) {
  const bar = node('div', 'bd-filters')
  const { filters } = state
  let popup: HTMLElement | undefined, trigger: HTMLButtonElement | undefined
  function close() {
    trigger?.setAttribute('aria-expanded', 'false')
    trigger?.classList.remove('open')
    popup?.remove()
    popup = trigger = undefined
  }
  function open(el: HTMLButtonElement, label: string, options: Option[]) {
    const collapse = el === trigger
    close()
    if (collapse) return
    trigger = el
    trigger.setAttribute('aria-expanded', 'true')
    trigger.classList.add('open')
    popup = labelled(node('div', 'bd-pop'), label, 'group')
    for (const { title, name, value } of options) {
      const active = filters[name] === value
      const choice = button(active ? 'bd-opt on' : 'bd-opt', title, () => change(() => {
        if (active) delete filters[name]
        else Object.assign(filters, { [name]: value })
        state.count = step
      }, el.dataset.focus))
      choice.setAttribute('aria-pressed', String(active))
      popup.append(choice)
    }
    bar.append(popup)
    const left = Math.min(el.offsetLeft, Math.max(0, bar.clientWidth - popup.offsetWidth))
    popup.style.left = left + 'px'
    popup.querySelector('button')?.focus({ preventScroll: true })
  }
  bar.append(icon('filter'))
  for (const [label, entries] of options(all)) {
    const count = entries.filter(o => filters[o.name] === o.value).length
    const el: HTMLButtonElement = button(count ? 'bd-fg has' : 'bd-fg', label,
      entries.length ? () => open(el, label, entries) : undefined)
    el.dataset.focus = 'filter:' + label
    el.dataset.g = label.toLowerCase()
    if (entries.length) el.setAttribute('aria-expanded', 'false')
    else el.title = label + ' filter unavailable'
    if (count) el.append(node('b','',String(count)))
    el.append(icon('chev'))
    bar.append(el)
  }
  if (Object.keys(filters).length) bar.append(button('bd-fclear', 'Clear', () =>
    change(() => { state.filters = {} }, 'filter:Lane')))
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
