type Theme = 'dark' | 'light' | 'inherit'
type Panel = {
  readonly nodeType?: number
  readonly ownerDocument?: { documentElement: unknown, body?: unknown, head?: unknown } | null
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  readonly style: {
    readonly length?: number
    item?(index: number): string
    getPropertyValue(name: string): string
    getPropertyPriority(name: string): string
    setProperty(name: string, value: string, priority?: string): void
    removeProperty(name: string): void
  }
}
type Controls = {
  /** Change only this panel's theme. Repeated choices and calls after disposal have no effect. */
  setTheme(value: Theme): void
  /** Restore the settings this scope still owns. Leave later host edits untouched. */
  dispose(): void
}
type Inline = { value: string | null, priority: string }
type Tokens = Readonly<Record<string, string>>

const marker = 'data-aiur-controls'
const themeAttribute = 'data-theme'
const scopes = new WeakMap<Panel, ReturnType<typeof mount>>()

function local(root: Panel | null): root is Panel {
  if (!root || (root.nodeType !== undefined && root.nodeType !== 1)) return false
  const document = root.ownerDocument
  if (root === document?.documentElement || root === document?.body || root === document?.head) return false
  const { style } = root
  return typeof root.getAttribute === 'function' && typeof root.setAttribute === 'function' &&
    typeof root.removeAttribute === 'function' && typeof style?.getPropertyValue === 'function' &&
    typeof style.getPropertyPriority === 'function' && typeof style.setProperty === 'function' &&
    typeof style.removeProperty === 'function'
}

function validTheme(value: Theme) {
  return value === 'dark' || value === 'light' || value === 'inherit'
}

function overrides(tokens: Tokens) {
  if (Object.prototype.toString.call(tokens) !== '[object Object]') return
  for (const name in tokens) if (!Object.hasOwn(tokens, name)) return
  const entries = new Map<string, string>()
  for (const name of Reflect.ownKeys(tokens)) {
    if (name !== '--aiur-color-accent' && name !== '--aiur-color-focus') return
    const value = tokens[name]
    if (typeof value !== 'string' || !value.trim()) return
    entries.set(name, value.trim())
  }
  return entries
}

function same(a: Inline, b: Inline) {
  return a.value === b.value && a.priority === b.priority
}

function mount(root: Panel) {
  const { style } = root
  const addedMarker = root.getAttribute(marker) === null
  const hadStyle = root.getAttribute('style') !== null
  const changes = new Map<string, { before: Inline, applied: Inline }>()
  let theme: { before: string | null, applied: Theme } | undefined
  let disposed = false
  if (addedMarker) root.setAttribute(marker, '')

  function setTheme(value: Theme) {
    if (disposed || !validTheme(value)) return
    const current = root.getAttribute(themeAttribute)
    if (current === value) return
    const before = theme?.applied === current ? theme.before : current
    root.setAttribute(themeAttribute, value)
    theme = { before, applied: value }
  }

  function inline(name: string): Inline {
    const value = style.getPropertyValue(name)
    const priority = style.getPropertyPriority(name)
    if (value || priority) return { value, priority }
    // CSSOM returns '' for both an absent property and an explicit empty override.
    for (let index = 0; index < (style.length ?? 0); index++) {
      if (style.item?.(index) === name) return { value, priority }
    }
    return { value: null, priority }
  }

  function apply(value: Theme, tokens: ReadonlyMap<string, string>) {
    setTheme(value)
    for (const [name, color] of tokens) {
      const current = inline(name)
      if (current.value === color) continue
      const previous = changes.get(name)
      const before = previous && same(current, previous.applied) ? previous.before : current
      style.setProperty(name, color, current.priority)
      changes.set(name, { before, applied: inline(name) })
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    scopes.delete(root)
    if (theme && root.getAttribute(themeAttribute) === theme.applied && theme.before !== theme.applied) {
      if (theme.before === null) root.removeAttribute(themeAttribute)
      else root.setAttribute(themeAttribute, theme.before)
    }
    let removed = false
    for (const [name, { before, applied }] of changes) {
      if (!same(inline(name), applied) || same(before, applied)) continue
      if (before.value === null) {
        style.removeProperty(name)
        removed = true
      } else {
        // setProperty(name, '') removes the declaration. A space preserves an empty value.
        style.setProperty(name, before.value || ' ', before.priority)
      }
    }
    if (removed && !hadStyle && root.getAttribute('style') === '') root.removeAttribute('style')
    if (addedMarker && root.getAttribute(marker) === '') root.removeAttribute(marker)
  }

  return { controls: { setTheme, dispose }, apply }
}

/**
 * Scope the aiur-style palette to one embedded panel. Reapplying patches the same live scope.
 * @param input - A local element, its theme, and optional host-supplied CSS colors for
 * --aiur-color-accent and --aiur-color-focus. Omitted tokens keep their current values.
 * @returns A controller for data-aiur-controls and data-theme, or invalidRoot or invalidToken
 * before any change. Disposing the controller ends the scope for this panel.
 */
export function scopeControls(input: { root: Panel | null, theme: Theme, tokens?: Tokens }): Controls | 'invalidRoot' | 'invalidToken' {
  const { root, theme, tokens = {} } = input
  if (!local(root)) return 'invalidRoot'
  const values = overrides(tokens)
  if (!validTheme(theme) || !values) return 'invalidToken'
  const scope = scopes.get(root) ?? mount(root)
  scopes.set(root, scope)
  scope.apply(theme, values)
  return scope.controls
}
