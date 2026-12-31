/** All content supplied by owner components goes through textContent. */
/** @internal */
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, css = '', text?: string) {
  const el = document.createElement(tag)
  if (css) el.className = css
  if (text !== undefined) el.textContent = text
  return el
}

/** @internal */
export function button(css: string, label: string, run?: () => void) {
  const control = node('button', css, label)
  control.type = 'button'
  control.disabled = !run
  if (run) control.addEventListener('click', run)
  return control
}

/** @internal */
export function labelled<T extends HTMLElement>(el: T, name: string, role?: string) {
  el.setAttribute('aria-label', name)
  if (role) el.setAttribute('role', role)
  return el
}

/** @internal Build Order mounts its table and graph after the shell is painted. */
export const orderReady = 'aiur:order-ready'

const ticketRows = '.bd-list .lr[data-id][data-focus]:not(.now)'

// V0 list.js keeps the visible row through live updates. Prefer the ticket that will receive focus on Escape.
function listAnchor(viewport: HTMLElement, focus?: string) {
  if (!viewport.scrollTop && !focus) return
  const rows = Array.from(viewport.querySelectorAll<HTMLElement>(ticketRows))
  if (!rows.length) return
  const { top, bottom } = viewport.getBoundingClientRect()
  const pinned = viewport.querySelector('.lr-live') ?? viewport.querySelector('.lr-h')
  const start = pinned?.getBoundingClientRect().bottom ?? top
  const visible = (row: HTMLElement) => {
    const y = row.getBoundingClientRect().top
    return y >= start && y < bottom
  }
  const focused = focus && rows.find(row => row.dataset.focus === focus)
  const anchor = focused && visible(focused) ? focused : viewport.scrollTop ? rows.find(visible) : undefined
  if (anchor) return { key: anchor.dataset.focus, offset: anchor.getBoundingClientRect().top - top }
}

function capture(root: HTMLElement, order: boolean, focus?: string) {
  const scrolls = order ? ['.bd-vp', '.aiur-bo-graph-wrap', '.aiur-bo-table-wrap'] : ['.bd-vp', '.kb', '.dag-foot p']
  const areas = scrolls.map(key => {
    const el = root.querySelector<HTMLElement>(key)
    return { key, x: el?.scrollLeft ?? 0, y: el?.scrollTop ?? 0, prior: Number(el?.dataset.origin ?? 0), ticket: el?.dataset.ticket }
  })
  return { areas, focus }
}

// A second refresh can interrupt the lazy import before the graph has any height.
const waiting = new WeakMap<HTMLElement, ReturnType<typeof capture>>()

// Counts the paints that follow lost access. A place in ticket text from before never returns.
const losses = new WeakMap<HTMLElement, number>()

/** @internal Keep the visible time relative to Live, and restore a delayed order only for the same viewport. */
export function rememberScroll(root: HTMLElement, focus?: string) {
  const last = root.querySelector<HTMLElement>('.bd-vp')
  const lastView = last?.dataset.view
  if (!last) losses.set(root, (losses.get(root) ?? 0) + 1)
  const loss = losses.get(root)
  const order = !!last?.classList.contains('bd-bo')
  const saved = (last && waiting.get(last)) ?? capture(root, order, focus)
  const anchor = last && lastView === 'List' ? listAnchor(last,focus) : undefined
  const filters = root.querySelector('.bd-filters')
  const left = filters?.scrollLeft ?? 0, top = filters?.scrollTop ?? 0
  function restore() {
    for (const { key, x, y, prior, ticket } of saved.areas) {
      const el = root.querySelector<HTMLElement>(key)
      // History keeps places for each entry, but the selected ticket can be another one by now.
      if (ticket !== el?.dataset.ticket || ticket && loss !== losses.get(root)) continue
      const start = Number(el?.dataset.origin ?? 0)
      let offset = prior && y < prior ? y * start / prior : y + start - prior
      if (anchor && el && key === '.bd-vp') {
        const row = Array.from(el.querySelectorAll<HTMLElement>(ticketRows)).find(item => item.dataset.focus === anchor.key)
        if (row) offset = el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset
      }
      el?.scrollTo(x, offset)
    }
  }
  return (view: string, signal: AbortSignal, current: () => boolean, fallback: HTMLElement) => {
    root.querySelector('.bd-filters')?.scrollTo(left, top)
    if (view !== lastView) return
    const pending = order && root.querySelector<HTMLElement>('.bd-vp.bd-bo')
    if (!pending) return restore()
    waiting.set(pending, saved)
    pending.addEventListener(orderReady, () => {
      waiting.delete(pending)
      if (!current()) return
      restore()
      if (document.activeElement === fallback) restoreFocus(pending, saved.focus)
    }, { once:true, signal })
  }
}

/** @internal */
export function restoreFocus(root: HTMLElement, key?: string) {
  const target = key && Array.from(root.querySelectorAll<HTMLElement>('[data-focus]')).find(el => el.dataset.focus === key)
  if (target) target.focus({ preventScroll: true })
  return !!target
}

function readingOrder(root: HTMLElement) {
  const cards: { el: HTMLElement, y: number, x: number }[] = []
  let top = 0
  for (const section of root.querySelectorAll<HTMLElement>('[data-sec]')) {
    for (const el of section.querySelectorAll<HTMLElement>('.bd-card[role=button]')) {
      cards.push({ el,y:top+el.offsetTop,x:el.offsetLeft })
    }
    // The sticky Live band's on-screen position changes while scrolling.
    top += section.offsetHeight
  }
  return cards.sort((a,b)=>a.y-b.y || a.x-b.x)
}

/** @internal Keep one Tab stop in visual order across History, Live and upcoming work. */
export function bindAxisKeys(root: HTMLElement, signal: AbortSignal, current: () => boolean) {
  const cards = readingOrder(root)
  if (!cards.length) return
  for (const { el } of cards) el.tabIndex = -1
  let at = -1
  function select(index: number) {
    if (index < 0 || index === at) return
    if (at >= 0) cards[at].el.tabIndex = -1
    at = index
    cards[at].el.tabIndex = 0
  }
  function visible() {
    if (cards[at]?.el === document.activeElement) return
    const top = root.scrollTop
    select(Math.max(0,cards.findIndex(card=>card.y>=top)))
  }
  visible()
  root.addEventListener('scroll',visible,{ passive:true,signal })
  root.addEventListener('focusin',event => {
    select(cards.findIndex(card=>card.el===event.target))
  },{ signal })
  root.addEventListener('keydown',event => {
    if (event.target !== cards[at].el || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const last = cards.length-1
    const move = new Map([['Home',0],['End',last],['ArrowRight',at+1],['ArrowDown',at+1],
      ['ArrowLeft',at-1],['ArrowUp',at-1]])
    const index = move.get(event.key)
    if (index === undefined) return
    event.preventDefault()
    if (!current()) return
    const target = cards[Math.max(0,Math.min(index,last))].el
    target.focus({ preventScroll:true })
    if (!signal.aborted) target.scrollIntoView({ block:'nearest',inline:'nearest' })
  },{ signal })
}
