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
