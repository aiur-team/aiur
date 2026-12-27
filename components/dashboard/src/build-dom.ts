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

/** @internal Preserve filter position across tabs and the visible time relative to Live on a refresh. */
export function rememberScroll(root: HTMLElement) {
  const lastView = root.querySelector('.bd-vp')?.getAttribute('aria-label')
  const areas = ['.bd-vp', '.kb', '.bd-filters'].map(key => {
    const el = root.querySelector<HTMLElement>(key)
    return { key, x: el?.scrollLeft ?? 0, y: el?.scrollTop ?? 0, prior: Number(el?.dataset.origin ?? 0) }
  })
  return (view: string) => {
    for (const { key, x, y, prior } of areas) {
      if (key !== '.bd-filters' && view !== lastView) continue
      const el = root.querySelector<HTMLElement>(key)
      const start = Number(el?.dataset.origin ?? 0)
      el?.scrollTo(x, prior && y < prior ? y * start / prior : y + start - prior)
    }
  }
}
