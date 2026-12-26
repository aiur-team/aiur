import { button, element, renderReport } from './view.ts'

/** The viewer, workspace and grant revision for one mounted page. */
export type Scope = {
  actor: string, account: string, project: string, repository: string, instance?: string, grantRevision: string,
}
/** Restorable rule selection, comparison path, focus and scroll position. */
export type Route = { view: string, path: string[], filter: string, scrollTop: number, focus: string }
type Context = {
  root: HTMLElement, scope: Scope, signal: AbortSignal, route: Route,
  read(section: string): { state: 'ready'|'empty', value: unknown, validatedAtMs: number } | { state: 'unavailable', reason: string },
  save(route: Route): void,
}
const methods = {
  typescript: ['bounded','TypeScript'], rust: ['bounded','Rust'], kani: ['bounded','Rust · Kani'],
  model: ['model','Model'], theorem: ['theorem','Theorem'], bash: ['fixture','Bash'],
} as const
type Path = [action: string, result: string, explanation: string]
/** A redacted result for one rule, with the exact limits of the claim. */
export type Proof = {
  id: string, subject: string, rule: string, method: keyof typeof methods, checker: string,
  view: 'history'|'pr', change?: { previous: string, current: string, summary: string },
  warning?: string, advisory?: string,
  digest: string, kind: string, status: 'passed'|'failed'|'unverified', reason: string,
  assumptions: string, bounds: string, outside: string, checked?: number,
  failure?: { input: string, expected: string, actual: string },
  trace?: { start: string, decision: string, checked: Path, challenge: Path },
}
const text = (s: unknown) => typeof s === 'string' && s.trim() !== ''
const path = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every(text)
const record = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object'

/** Return a detached set of matching results, or null on invalid scope or evidence. */
export function readProofs(scope: Scope, value: unknown): Proof[] | null {
  if (!record(value) || !record(value.scope) || !Array.isArray(value.proofs)) return null
  for (const key of ['actor','account','project','repository','instance','grantRevision'] as const) {
    if (scope[key] !== value.scope[key] || (!(key === 'instance' && scope[key] === undefined) && !text(scope[key]))) return null
  }
  const ids = new Set<string>()
  const proofs = structuredClone(value.proofs)
  for (const p of proofs) {
    if (!record(p) || typeof p.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(p.id) || ids.has(p.id) ||
        (p.view !== 'history' && p.view !== 'pr') || (p.view === 'pr' && p.change === undefined) ||
        (p.advisory !== undefined && !text(p.advisory)) ||
        (p.warning !== undefined && (!text(p.warning) || p.status === 'passed')) ||
        ![p.subject,p.rule,p.checker,p.digest,p.reason,p.assumptions,p.bounds,p.outside].every(text) ||
        typeof p.method !== 'string' || !Object.hasOwn(methods, p.method) ||
        methods[p.method as keyof typeof methods][0] !== p.kind ||
        !['passed','failed','unverified'].some(status => status === p.status) ||
        (p.checked !== undefined && (!Number.isSafeInteger(p.checked) || Number(p.checked) < 1))) return null
    const change = p.change
    if (change !== undefined && (!record(change) || !text(change.summary) ||
      ![change.previous,change.current].every(sha => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha)))) return null
    const failure = p.failure
    if (failure !== undefined && (p.status !== 'failed' || !record(failure) ||
        ![failure.input, failure.expected, failure.actual].every(text) || failure.actual === failure.expected)) return null
    const trace = p.trace
    if (trace !== undefined && (!record(trace) || !text(trace.start) || !text(trace.decision) ||
        !path(trace.checked) || !path(trace.challenge))) return null
    ids.add(p.id)
  }
  return proofs
}

function surface(root: HTMLElement, state: Route, proofs: Proof[], repository: string, signal: AbortSignal, save: Context['save']) {
  const chooser = element('div', 'av-options'), main = element('div', 'av-main')
  chooser.setAttribute('role', 'group')
  chooser.setAttribute('aria-label', 'Rules')
  const current = { ...state }
  let drawing = new AbortController()
  signal.addEventListener('abort', () => {
    drawing.abort()
    chooser.replaceChildren()
    main.replaceChildren()
  }, { once: true })
  const selected = proofs.find(p => p.id === state.path[0])
  let missing = state.path.length > 0 && !selected
  if (missing) Object.assign(current, { filter: '', focus: '', scrollTop: 0 })
  let selection = selected ?? proofs[0]
  function store(focus: string) {
    current.path = [selection.id]
    current.focus = focus
    current.scrollTop = root.scrollTop
    save({ ...current, path: [...current.path] })
  }
  const options = proofs.map(p => {
    const pick = button('av-option', p.subject, !missing && p === selection)
    pick.addEventListener('click', () => {
      if (!missing && p === selection) return
      missing = false
      selection = p
      current.filter = ''
      draw()
      store(p.id)
    }, { signal })
    chooser.append(pick)
    return pick
  })
  function draw() {
    drawing.abort()
    drawing = new AbortController()
    options.forEach((el, i) => el.setAttribute('aria-pressed', String(proofs[i] === selection)))
    renderReport(main, selection, methods[selection.method][1], repository, current, store, drawing.signal)
  }
  if (missing) main.append(element('p', 'av-note', 'This rule is unavailable. Choose another rule.'))
  else draw()
  root.append(chooser, main)
  root.scrollTop = current.scrollTop
  const focus = options.find((_, i) => proofs[i].id === current.focus) ??
    (['checked','challenge'].includes(current.focus) && main.querySelectorAll<HTMLButtonElement>('.av-path')[current.focus === 'challenge' ? 1 : 0])
  if (focus) focus.focus({ preventScroll: true })
  root.addEventListener('scroll', () => {
    if (!missing && current.scrollTop !== root.scrollTop) store(current.focus)
  }, { signal, passive: true })
  root.addEventListener('focusin', e => {
    const i = options.findIndex(option => option === e.target)
    const j = Array.from(main.querySelectorAll('.av-path')).findIndex(lane => lane === e.target)
    const key = i >= 0 ? proofs[i].id : ['checked','challenge'][j]
    if (!missing && key && key !== current.focus) store(key)
  }, { signal })
}

function mount({ root, scope, read, signal, route, save }: Context) {
  const page = element('section','aiur-verify')
  const lifetime = new AbortController()
  const dispose = () => {
    signal.removeEventListener('abort', dispose)
    lifetime.abort()
    page.replaceChildren()
    page.remove()
  }
  if (signal.aborted) return dispose
  signal.addEventListener('abort', dispose, { once: true })
  let entries: Proof[] | null = null
  try {
    const response = read('verify')
    if (response.state !== 'unavailable' && Number.isSafeInteger(response.validatedAtMs) && response.validatedAtMs >= 0) {
      entries = response.state === 'empty' ? [] : readProofs(scope, response.value)
    }
  } catch { /* Avoid disclosing private errors in another slot. */ }
  if (signal.aborted) return dispose
  root.replaceChildren(page)
  if (entries?.length) surface(page, route, entries, scope.repository, lifetime.signal, next => {
    if (page.parentElement === root && !lifetime.signal.aborted && !signal.aborted) save(next)
  })
  else page.append(element('p','av-note', entries ? 'No checks recorded yet.' : 'Verification results unavailable.'))
  return dispose
}
/** Mount saved results without loading a checker. Dispose the view on a scope change. */
export const verifyPage = { id: 'verify', version: '1', slot: 'page' as const, mount }
