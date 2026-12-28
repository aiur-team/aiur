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

function capture(root: HTMLElement, order: boolean, focus?: string) {
  const scrolls = order ? ['.bd-vp', '.aiur-bo-graph-wrap', '.aiur-bo-table-wrap'] : ['.bd-vp', '.kb']
  const areas = scrolls.map(key => {
    const el = root.querySelector<HTMLElement>(key)
    return { key, x: el?.scrollLeft ?? 0, y: el?.scrollTop ?? 0, prior: Number(el?.dataset.origin ?? 0) }
  })
  return { areas, focus }
}

// A second refresh can interrupt the lazy import before the graph has any height.
const waiting = new WeakMap<HTMLElement, ReturnType<typeof capture>>()

/** @internal Keep the visible time relative to Live, and restore a delayed order only for the same viewport. */
export function rememberScroll(root: HTMLElement, focus?: string) {
  const last = root.querySelector<HTMLElement>('.bd-vp')
  const lastView = last?.getAttribute('aria-label')
  const order = !!last?.classList.contains('bd-bo')
  const saved = (last && waiting.get(last)) ?? capture(root, order, focus)
  const filters = root.querySelector('.bd-filters')
  const left = filters?.scrollLeft ?? 0, top = filters?.scrollTop ?? 0
  function restore() {
    for (const { key, x, y, prior } of saved.areas) {
      const el = root.querySelector<HTMLElement>(key)
      const start = Number(el?.dataset.origin ?? 0)
      el?.scrollTo(x, prior && y < prior ? y * start / prior : y + start - prior)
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
