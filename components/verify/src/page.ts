// Browser-only Dashboard contribution. The host authenticates and redacts the
// snapshot. Never import a verifier, follow links or evaluate report contents.
export type Scope = {
  actor: string, account: string, project: string, repository: string, instance?: string, grantRevision: string,
}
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

function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', label = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = label
  return el
}

function button(cls: string, label: string, active: boolean) {
  const el = element('button', cls, label)
  el.type = 'button'
  el.setAttribute('aria-pressed', String(active))
  return el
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
    const { rule, kind, checker, status, trace, checked, bounds, assumptions, outside, reason, digest } = selection
    const head = element('div', 'av-head'), intro = element('div')
    const verdict = status === 'unverified' ? 'Unverified' : status === 'failed' ? 'Failed' :
      kind === 'theorem' ? 'Theorem proved' : kind === 'model' ? 'Model checked' :
      kind === 'fixture' ? 'Fixture passed' : 'Bounded check passed'
    const label = element('span', 'av-status av-' + status, verdict)
    label.append(element('span','av-qualifier', selection.view === 'history' ? '· Saved result' : '· PR review'))
    intro.append(label, element('h2', '', rule))
    const count = element('div', 'av-count')
    count.append(element('strong', '', checked ? checked.toLocaleString('en-US') : methods[selection.method][1]),
      element('span', '', checked ? (kind === 'model' ? 'states explored' : 'cases checked') : checker))
    head.append(intro, count)
    main.replaceChildren(head)
    if (selection.change) {
      const {previous,current,summary} = selection.change
      const delta = element('p', 'av-delta')
      delta.append(element('strong','','What changed'), summary)
      if (/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(repository)) {
        const link = element('a','', 'Compare revisions')
        link.href = 'https://github.com/' + repository + '/compare/' + previous + '...' + current
        link.rel = 'noopener noreferrer'
        link.target = '_blank'
        delta.append(' ', link)
      }
      main.append(delta)
    }
    if (selection.advisory) main.append(element('p','av-delta',selection.advisory))
    if (selection.warning) main.append(element('p','av-delta av-failed',selection.warning))
    // The second lane is the independently challenged variant. Never paint a
    // missing result or an actual failing candidate as a passing comparison.
    if (trace && status === 'passed') {
      const chart = element('div', 'av-chart')
      const entry = element('div', 'av-entry'), paths = element('div', 'av-paths')
      entry.append(element('span', 'av-start'), element('div', 'av-node', trace.start),
        element('span','av-edge'), element('div','av-decision', trace.decision))
      const note = element('p', 'av-note')
      note.setAttribute('aria-live', 'polite')
      const lanes = [trace.checked, trace.challenge].map(([action, outcome], index) => {
        const lane = button('av-path', '', false)
        const result = element('span', 'av-end', outcome)
        const title = element('span', 'av-lane-label', index ? 'Broken variant' : 'Checked path')
        if (index) lane.setAttribute('aria-description', 'Deliberately weaker rule. This is not a failure of the checked path.')
        const step = element('span','av-action')
        step.append(title, element('span', '', action))
        lane.append(step, element('span','av-edge'), result)
        paths.append(lane)
        lane.addEventListener('click', () => {
          current.filter = index ? 'challenge' : ''
          highlight()
          store(index ? 'challenge' : 'checked')
        }, { signal: drawing.signal })
        return lane
      })
      function highlight() {
        const active = current.filter === 'challenge' ? 1 : 0
        lanes.forEach((lane, i) => lane.setAttribute('aria-pressed', String(i === active)))
        chart.classList.toggle('av-show-failure', !!active)
        note.textContent = [trace!.checked,trace!.challenge][active][2]
      }
      highlight()
      chart.append(entry,paths,note)
      chart.setAttribute('role', 'group')
      chart.setAttribute('aria-label', 'Illustrated comparison')
      main.append(element('span', 'av-status', 'Illustrated comparison'), chart)
    } else if (selection.failure) {
      const { input, expected, actual } = selection.failure
      const failure = element('div','av-chart av-show-failure av-failure')
      const lane = element('div','av-entry')
      lane.append(element('span','av-start'), element('div','av-node',input),
        element('span','av-edge'), element('div','av-node',actual))
      failure.append(lane, element('p','av-note','Expected ' + expected + '. Observed ' + actual + '.'))
      main.append(element('span', 'av-status', 'Recorded counterexample'), failure)
    } else main.append(element('p', 'av-note', reason))
    const meta = element('dl','av-meta')
    for (const [key, val] of [['Scope', bounds],['Assumptions', assumptions],['Outside the check', outside]]) {
      const item = element('div')
      item.append(element('dt','',key), element('dd','',val))
      meta.append(item)
    }
    const source = element('div','av-source')
    source.append(element('span', '', checker), element('code', '', digest))
    main.append(meta, source)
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
export const verifyPage = { id: 'verify', version: '1', slot: 'page' as const, mount }
