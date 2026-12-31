// The whole plan in one view. Layout follows website/src/build-order/graph.ts on main.
import type { BuildView } from './build.ts'
import { card, ticketKey, type Ticket } from './build-board.ts'
import { detail } from './build-controls.ts'
import { button, labelled, node } from './build-dom.ts'

const levels = ['Map', 'IDs', 'Cards'] as const
const px = (n: number) => n + 'px'
const markOf = ({ id }: { id: string }) => /^\d+$/.test(id) ? '#' + id : id
const nameOf = (wave?: number) => wave === undefined ? '—' : 'W' + wave
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString() + ' ' + (n === 1 ? one : many)

type Row = Pick<Ticket, 'id' | 'deps' | 'lane' | 'wave'>
type Place<T> = { row: T, x: number, y: number }
type Settings = { level?: number, picked?: string, query: string, entered?: boolean, follow?: boolean }

/** Closed never means merged or released. The board does not supply that evidence. */
const states = {
  blocked: 'Blocked', stalled: 'Stalled', paused: 'Paused', held: 'Held', active: 'In progress',
  queued: 'Queued', unranked: 'Unranked', open: 'Not queued', closed: 'Closed', dropped: 'Not planned',
}
function stateOf(row: Ticket): keyof typeof states {
  if (row.sec === 'hist') return row.status === 'not_planned' ? 'dropped' : 'closed'
  if (row.paused) return 'paused'
  if (row.queueHeld) return 'held'
  if (row.blocked) return 'blocked'
  if (row.stalled) return 'stalled'
  if (row.sec === 'now') return 'active'
  if (row.sec === 'nq') return 'open'
  return row.qpos === null ? 'unranked' : 'queued'
}

function bands<T extends Row>(rows: readonly T[]) {
  const waves = new Map<number | undefined, T[]>()
  for (const row of rows) {
    if (!waves.has(row.wave)) waves.set(row.wave, [])
    waves.get(row.wave)!.push(row)
  }
  return [...waves].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
}

// Keep a sparse wave near its prerequisites without letting two tickets touch.
function spread(wanted: number[], cell: number, width: number) {
  let edge = -cell / 2
  const xs = wanted.map(x => edge = Math.max(x, edge + cell))
  edge = width + cell / 2
  for (let i = xs.length - 1; i >= 0; i--) edge = xs[i] = Math.min(xs[i], edge - cell)
  return xs
}

/** The space that the text needs, in pixels. These values fit the default text size. */
const roomy = { id: 62, line: 30, card: 190, tall: 48, band: 30 }

/**
 * Place every ticket in its wave. Each wave wraps into as many lines as the width needs, so nothing scrolls sideways.
 * Without a level, choose the most detail that fits the height. The Map shrinks its marks to fit.
 * @internal
 */
export function arrange<T extends Row>(rows: readonly T[], width: number, height: number, chosen?: number, room = roomy) {
  const groups = bands(rows)
  // Keep half a cell free on the Map. Its lines shift sideways, so a link passes between the marks below.
  const measure = (w: number, h: number, free = 0) => {
    const columns = Math.max(1, Math.floor((width - free) / w))
    const heights = groups.map(([, items]) => Math.max(room.band, Math.ceil(items.length / columns) * h + 14))
    return { w: columns === 1 ? width : w, h, columns, heights, total: heights.reduce((a, b) => a + b, 0) }
  }
  const sizes = [
    () => {
      let size = 24
      while (size > 12 && measure(size, size, size / 2).total > height) size--
      return measure(size, size, size / 2)
    },
    () => measure(room.id, room.line),
    () => measure(width / Math.max(1, Math.floor(width / room.card)), room.tall),
  ]
  const level = chosen ?? (sizes[2]().total <= height ? 2 : sizes[1]().total <= height ? 1 : 0)
  const { w, h, columns, heights, total } = sizes[level]()
  const slack = groups.length ? Math.min(80, Math.max(0, height - total) / groups.length) : 0
  const at = new Map<string, number>(), places: Place<T>[] = []
  const compare = new Intl.Collator('en', { numeric: true }).compare
  let top = 0
  const waves = groups.map(([wave, items], index) => {
    const lines = Math.ceil(items.length / columns), size = heights[index] + slack
    const ranked = items.map(row => {
      const xs = row.deps.flatMap(id => at.get(id) ?? [])
      return { row, x: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : index ? width / 2 : 0 }
    }).sort((a, b) => a.x - b.x || compare(a.row.lane ?? '\uffff', b.row.lane ?? '\uffff') || compare(a.row.id, b.row.id))
    // The first wave has no prerequisites. Space it evenly, grouped by lane.
    const across = Math.ceil(items.length / lines), shifted = !level && lines > 1
    const pitch = shifted ? Math.max(w, (width - w) / (across - 1 / lines)) : width / across
    const shift = shifted ? (width - w - (across - 1) * pitch) / (lines - 1) : 0
    const start = shifted ? w / 2 : pitch / 2
    const xs = lines === 1 && index ? spread(ranked.map(item => item.x), w, width) :
      ranked.map((_, i) => start + Math.floor(i / lines) * pitch + i % lines * shift)
    ranked.forEach(({ row }, i) => {
      at.set(row.id, xs[i])
      places.push({ row, x: xs[i], y: top + size / 2 + (i % lines - (lines - 1) / 2) * h })
    })
    const band = { wave, count: items.length, top, height: size }
    top += size
    return band
  })
  places.sort((a, b) => a.y - b.y || a.x - b.x)
  return { level, w, h, waves, places, height: top }
}

/** @internal Everything a ticket waits for and everything that waits for it, through visible links only. */
export function pathOf(rows: readonly Pick<Row, 'id' | 'deps'>[], id: string) {
  const up = new Map(rows.map(row => [row.id, row.deps])), down = new Map<string, string[]>()
  for (const row of rows) for (const dep of row.deps) down.set(dep, [...down.get(dep) ?? [], row.id])
  const path = new Set([id])
  for (const links of [up, down]) {
    const queue = [id], seen = new Set(queue)
    for (const next of queue) for (const other of links.get(next) ?? []) {
      if (seen.has(other)) continue
      seen.add(other)
      path.add(other)
      queue.push(other)
    }
  }
  return path
}

function lines(model: ReturnType<typeof arrange<Ticket>>) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'dag-links')
  svg.setAttribute('aria-hidden', 'true')
  const half = model.level ? model.h / 2 - 4 : model.h * .38
  const places = new Map(model.places.map(place => [place.row.id, place]))
  const paths: { el: SVGPathElement, from: string, to: string }[] = []
  for (const { row, x, y } of model.places) {
    for (const id of row.deps) {
      const from = places.get(id)
      if (!from) continue
      const start = from.y + half, end = y - half, middle = (start + end) / 2
      const el = document.createElementNS(ns, 'path')
      el.setAttribute('d', `M${from.x},${start}C${from.x},${middle} ${x},${middle} ${x},${end}`)
      if (stateOf(from.row) !== 'closed') el.setAttribute('class', 'waits')
      svg.append(el)
      paths.push({ el, from: id, to: row.id })
    }
  }
  return { svg, paths }
}

function legend(rows: readonly Ticket[]) {
  const list = node('div', 'dag-key')
  const counts = Map.groupBy(rows, stateOf)
  for (const [key, name] of Object.entries(states)) {
    const count = counts.get(key as keyof typeof states)?.length
    if (!count) continue
    const item = node('span', 'st-' + key)
    item.append(node('i'), node('span', '', name + ' ' + count))
    list.append(item)
  }
  return list
}

function describe(row: Ticket, unblocks: number) {
  const words = [row.wave === undefined ? 'Wave unknown' : 'Wave ' + row.wave]
  if (row.dependency === 'incomplete') words.push('Dependencies unknown')
  else words.push('Needs ' + row.deps.length)
  if (row.dependency === 'outside') words.push('Waits for work outside this view')
  words.push('Unblocks ' + unblocks)
  return words
}

// Size the view to the space left on screen. A touch layout already does this.
function fit(vp: HTMLElement) {
  const root = vp.closest('[data-node="build-root"]')
  const top = root ? Math.round(vp.getBoundingClientRect().top - root.getBoundingClientRect().top) : 0
  vp.style.setProperty('--dag-top', px(top))
  return top
}

// Measure the real labels at the reader's text size. A longer ID or larger text gets a wider cell.
function measureText(vp: HTMLElement, rows: readonly Ticket[]) {
  const probe = node('div', 'dag-map dag-probe l1'), area = node('div', 'dag-area')
  const longest = (words: string[]) => words.reduce((a, b) => b.length > a.length ? b : a)
  const waves = bands(rows), wave = node('div', 'dag-wave'), mark = node('div', 'dag-n'), ids = node('span', '', rows.map(markOf).join('\n'))
  wave.append(node('b', '', longest(waves.map(([n]) => nameOf(n)))), node('span', '', longest(waves.map(([, items]) => String(items.length)))))
  mark.append(node('i'), ids)
  area.append(mark)
  probe.append(wave, area)
  vp.append(probe)
  const box = (el: Element) => el.getBoundingClientRect(), high = (el: Element) => Math.ceil(box(el).height)
  // Two lines of large text would make every wave taller. Put the count beside the name where there is room.
  const beside = vp.clientWidth >= 520 && high(wave) > 1.5 * roomy.band
  probe.classList.toggle('beside', beside)
  const scale = Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1)
  const gutter = Math.max(vp.clientWidth < 520 ? 34 : 52, Math.ceil(box(wave).width) + 6)
  const width = Math.max(60, vp.clientWidth - gutter - 16), wide = roomy.card * scale
  // The state decides how many lines a card needs, so one card for each state is enough.
  const cards = [...Map.groupBy(rows, stateOf).values()].map(([row]) => card(row, 'line', undefined))
  for (const el of cards) {
    el.style.width = px(width / Math.max(1, Math.floor(width / wide)))
    el.style.height = px(roomy.tall * scale)
  }
  area.append(...cards)
  // A card centres its lines, so text that is too tall leaves it at the top and at the bottom.
  const over = Math.max(0, ...cards.flatMap(el => [...el.querySelectorAll('*')].flatMap(part =>
    box(part).height ? [box(el).top - box(part).top, box(part).bottom - box(el).bottom] : [])))
  const room = {
    id: Math.max(roomy.id, Math.ceil(box(mark).width) + 4), line: Math.max(roomy.line, Math.ceil(high(ids) / rows.length) + 10),
    card: wide, tall: Math.ceil(roomy.tall * scale + 2 * over), band: Math.max(roomy.band, high(wave)),
  }
  probe.remove()
  return { room, gutter, width, beside }
}

function draw(view: BuildView, state: Settings) {
  const vp = view.root, rows = Object.values(view.board.sections).flat()
  vp.classList.add('bd-dag')
  if (!rows.length) return vp.append(node('p', 'kb-unavailable', 'No matching tickets'))
  const choose = (next: number, focus: string) => view.change(() => { state.level = next; state.follow = true }, focus)
  // The toolbar can wrap. Give the control its place before measuring the space below.
  const control = node('div')
  control.style.display = 'contents'
  control.append(detail(levels, state.level ?? 0, choose))
  view.toolbar?.right.append(control)
  const top = fit(vp)
  const head = node('div', 'dag-head'), foot = node('div', 'dag-foot'), canvas = node('div', 'dag-map')
  const total = node('p', 'dag-total'), links = rows.reduce((sum, row) => sum + row.deps.length, 0)
  total.append(node('b', '', plural(rows.length, 'ticket')), node('span', '', ' / ' + plural(links, 'dependency', 'dependencies')))
  const { clipped, orderComplete } = view.board
  const missing = [orderComplete ? '' : 'Some related work is not shown. Waves are unknown.',
    clipped?.up.size || clipped?.down.size ? 'Filters hide some links.' : ''].filter(Boolean)
  if (missing.length) total.append(node('span', 'dag-part', ' ' + missing.join(' ')))
  const find = labelled(node('input', 'dag-find'), 'Find a ticket in this view')
  find.type = 'search'
  find.placeholder = 'Find a ticket'
  find.value = state.query
  find.dataset.focus = 'dag:find'
  const matched = node('span', 'dag-matches')
  matched.setAttribute('role', 'status')
  const key = legend(rows)
  head.append(total, key, matched, find)
  vp.append(head, canvas, foot)

  const { room, gutter, width, beside } = measureText(vp, rows), across = vp.clientWidth, height = vp.clientHeight
  // Large text on a small screen needs most of the view. Then the heading scrolls away and the key follows the map.
  const loose = head.offsetHeight + foot.offsetHeight > .4 * height
  vp.classList.toggle('dag-loose', loose)
  if (loose) canvas.after(key)
  const above = () => loose ? 0 : head.offsetHeight
  const model = arrange(rows, width, height - above() - foot.offsetHeight - 1, state.level, room)
  const { level, places } = model
  canvas.classList.add('l' + level)
  canvas.classList.toggle('beside', beside)
  labelled(canvas, 'Dependency map, ' + plural(model.waves.length, 'wave') + ' from top to bottom', 'group')
  canvas.style.height = px(model.height)
  canvas.style.setProperty('--gutter', px(gutter))
  for (const { wave, count, top, height } of model.waves) {
    const band = node('div', 'dag-wave')
    band.style.top = px(top)
    band.style.height = px(height)
    band.append(node('b', '', nameOf(wave)), node('span', '', String(count)))
    band.title = (wave === undefined ? 'Wave unknown' : 'Wave ' + wave) + ', ' + plural(count, 'ticket')
    canvas.append(band)
  }
  const area = node('div', 'dag-area'), { svg, paths } = lines(model)
  area.append(svg)
  canvas.append(area)

  const unblocks = new Map<string, number>()
  for (const row of rows) for (const id of row.deps) unblocks.set(id, (unblocks.get(id) ?? 0) + 1)
  const open = (row: Ticket, origin: HTMLElement) => view.open(row.id, row.identity.generation, origin)
  const marks = places.map(({ row, x, y }) => {
    const key = stateOf(row), mark = markOf(row)
    const label = [mark + ' ' + row.title, states[key], ...describe(row, unblocks.get(row.id) ?? 0)].join(' · ')
    let el: HTMLElement
    if (level === 2) {
      el = card(row, 'line', view.interactive ? open : undefined)
      if (row.lane) el.style.setProperty('--h', String(view.hue(row.lane)))
    } else {
      el = button('dag-n', '', () => {})
      el.dataset.id = row.id
      el.dataset.focus = ticketKey(row)
      el.append(node('i'))
      if (level) el.append(node('span', '', mark))
    }
    labelled(el, label, 'button')
    el.title = label
    el.classList.add('st-' + key)
    el.tabIndex = -1
    el.style.left = px(x - model.w / 2)
    el.style.top = px(y - model.h / 2)
    el.style.width = px(model.w - (level === 1 ? 4 : 0))
    el.style.height = px(model.h - (level === 1 ? 6 : 0))
    area.append(el)
    return { row, x, y, el, key: ticketKey(row), text: ('#' + row.id + ' ' + row.title).toLowerCase() }
  })
  type Mark = typeof marks[number]
  let stop = marks[0]

  function light(mark?: Mark) {
    if (!view.current()) return
    const path = mark && pathOf(rows, mark.row.id)
    canvas.classList.toggle('lit', !!path)
    for (const { el, row } of marks) el.classList.toggle('on', !!path?.has(row.id))
    for (const { el, from, to } of paths) el.classList.toggle('on', !!path?.has(from) && path.has(to))
  }
  function pick(mark?: Mark) {
    if (!view.current()) return
    for (const { el } of marks) el.classList.toggle('picked', el === mark?.el)
    state.picked = mark?.key
    light(mark)
    // Focus that returns to the shown ticket keeps the place in its text. Each draw has a new, empty footer.
    if (mark && foot.querySelector('p')?.dataset.ticket === mark.key) return
    foot.replaceChildren()
    if (!mark) return foot.append(node('p', '', 'Select a ticket to see what it needs and what it unblocks.'))
    stop.el.tabIndex = -1
    stop = mark
    stop.el.tabIndex = 0
    const { row, el } = mark, key = stateOf(row)
    const words = node('p', 'st-' + key)
    words.dataset.ticket = mark.key
    // A long ID can differ from another only at its end. Show all of it, and let the text scroll in the same space.
    const name = markOf(row), title = name.length > 12 ? [node('b', 'dag-id', name), node('b', '', row.title)] : [node('b', '', name + ' ' + row.title)]
    words.append(node('i'), ...title,
      node('span', '', [states[key], ...describe(row, unblocks.get(row.id) ?? 0)].join(' · ')))
    foot.append(words)
    if (view.interactive) {
      const more = labelled(button('dag-open', 'Open', () => open(row, el)), 'Open ' + name)
      more.dataset.focus = 'dag:open'
      foot.append(more)
    }
    // Measure last. The button takes room from the text.
    if (words.scrollHeight > words.clientHeight + 1) {
      labelled(words, 'Selected ticket', 'group').tabIndex = 0
      words.dataset.focus = 'dag:words'
    }
  }
  function search(value: string) {
    const typed = value.trim(), query = typed.toLowerCase()
    // Other text starts a new search. An update keeps the place in this one.
    if (value !== state.query) state.entered = false
    state.query = value
    canvas.classList.toggle('searching', !!query)
    const found = query ? marks.filter(mark => mark.text.includes(query)) : []
    // The complete ID comes first, then the same ID in other letters, then a longer one.
    const id = typed.replace(/^#/, '')
    const rank = ({ row }: Mark) => row.id === id ? 0 : row.id.toLowerCase() === id.toLowerCase() ? 1 : 2
    found.sort((a, b) => rank(a) - rank(b))
    for (const mark of marks) mark.el.classList.toggle('found', found.includes(mark))
    matched.textContent = query ? plural(found.length, 'match', 'matches') : ''
    vp.style.setProperty('--dag-above', px(above()))
    vp.style.setProperty('--dag-below', px(foot.offsetHeight))
    return found
  }
  function reveal({ el }: Mark) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // The page has bars of its own that can still cover the ticket.
    const { x, width, top, bottom } = el.getBoundingClientRect()
    if ([top + 1, bottom - 1].some(y => !canvas.contains(document.elementFromPoint(x + width / 2, y)))) el.scrollIntoView({ block: 'center' })
  }
  function move(mark: Mark | undefined) {
    if (!mark) return
    mark.el.focus({ preventScroll: true })
    reveal(mark)
  }

  const signal = view.signal, of = (target: EventTarget | null) => marks.find(mark => mark.el === target)
  // The nearest ticket receives a tap, so a small mark is never the only target.
  function nearest({ clientX, clientY }: MouseEvent) {
    const box = area.getBoundingClientRect()
    const away = ({ x, y }: Mark) => Math.hypot(x - clientX + box.left, y - clientY + box.top)
    const best = marks.reduce((a, b) => away(b) < away(a) ? b : a)
    return away(best) <= 28 ? best : undefined
  }
  let before: string | undefined
  area.addEventListener('pointerdown', () => { before = state.picked }, { signal })
  area.addEventListener('focusin', event => pick(of(event.target)), { signal })
  area.addEventListener('click', event => {
    if (level === 2 || !view.current()) return
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.dag-n') : null
    const mark = level || !event.detail ? of(target) : nearest(event)
    if (!mark) return pick()
    // On the Map the first tap names the ticket. The next one opens it. A key press on a named ticket opens it at once.
    const named = level > 0 || !event.detail || before === mark.key
    if (document.activeElement === mark.el) pick(mark)
    else mark.el.focus({ preventScroll: true })
    if (named && view.interactive) open(mark.row, mark.el)
  }, { signal })
  area.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return
    const mark = of(event.target.closest('[data-id]'))
    if (mark) light(mark)
  }, { signal })
  area.addEventListener('pointerleave', () => light(marks.find(mark => mark.key === state.picked)), { signal })
  area.addEventListener('keydown', event => {
    const at = marks.findIndex(mark => mark.el === event.target)
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const { x, y } = marks[at]
    const beside = (way: 1 | -1) => {
      const rest = marks.filter(mark => (mark.y - y) * way > 1)
      const line = way > 0 ? rest[0]?.y : rest.at(-1)?.y
      return rest.filter(mark => mark.y === line).reduce<Mark | undefined>((a, b) =>
        a && Math.abs(a.x - x) <= Math.abs(b.x - x) ? a : b, undefined)
    }
    const moves: Record<string, () => Mark | undefined> = {
      ArrowLeft: () => marks[at - 1], ArrowRight: () => marks[at + 1], Home: () => marks[0], End: () => marks.at(-1),
      ArrowUp: () => beside(-1), ArrowDown: () => beside(1),
    }
    if (!Object.hasOwn(moves, event.key)) return
    event.preventDefault()
    if (view.current()) move(moves[event.key]())
  }, { signal })
  area.addEventListener('keyup', event => {
    const mark = event.key === 'Tab' && of(event.target)
    if (mark && view.current()) reveal(mark)
  }, { signal })
  find.addEventListener('input', () => { if (view.current()) search(find.value) }, { signal })
  find.addEventListener('keydown', event => {
    // While a person composes text, every key belongs to that text. Safari marks the last one only by its code.
    if (event.isComposing || event.keyCode === 229) return event.stopPropagation()
    // The first Escape clears the search. The next one belongs to the page.
    if (event.key === 'Escape' && find.value && view.current()) {
      event.preventDefault()
      find.value = ''
      search('')
      return
    }
    if (event.key !== 'Enter' || !view.current()) return
    event.preventDefault()
    const found = search(find.value)
    if (!found.length) return
    // A new search starts at its first match. Enter again goes on from the selected one.
    const at = state.entered ? found.findIndex(item => item.key === state.picked) : -1
    state.entered = true
    const mark = found[(at + 1) % found.length]
    pick(mark)
    reveal(mark)
  }, { signal })

  control.replaceChildren(detail(levels, level, choose))
  stop.el.tabIndex = 0
  const picked = marks.find(mark => mark.key === state.picked)
  pick(picked)
  search(state.query)
  // Build restores the old scroll position after this draw. A new level then moves to the selected ticket.
  if (state.follow && picked) queueMicrotask(() => {
    if (view.current()) vp.scrollTop = head.offsetHeight + picked.y - above() - (height - above() - foot.offsetHeight) / 2
  })
  delete state.follow
  const resize = new ResizeObserver(() => {
    if (view.current() && (vp.clientWidth !== across || vp.clientHeight !== height || fit(vp) !== top)) view.change(() => {})
  })
  resize.observe(vp)
  const page = vp.closest('[data-node="build-root"]')
  if (page) resize.observe(page)
  signal.addEventListener('abort', () => resize.disconnect(), { once: true })
}

/**
 * Show every authorized ticket of the plan in dependency waves. It reads only the board that Build already holds.
 * Level, selection and search stay with the mount and never enter a link.
 */
export function buildDag() {
  const values = new WeakMap<AbortSignal, Settings>()
  return (view: BuildView) => {
    if (!view.current()) return
    const state = values.get(view.lifetime) ?? { query: '' }
    values.set(view.lifetime, state)
    draw(view, state)
  }
}
