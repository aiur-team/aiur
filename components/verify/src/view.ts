import type { Proof, Route } from './page.ts'

/** @internal Build a text-only node for trusted display classes. */
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', label = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = label
  return el
}

/** @internal Create one selectable option in a rule or path list. */
export function button(cls: string, label: string, active: boolean) {
  const el = element('button', cls, label)
  el.type = 'button'
  el.setAttribute('aria-pressed', String(active))
  return el
}

function heading(selection: Proof, labelText: string) {
  const { rule, kind, checker, status, checked } = selection
  const head = element('div', 'av-head'), intro = element('div')
  const verdict = status === 'unverified' ? 'Unverified' : status === 'failed' ? 'Failed' :
    kind === 'theorem' ? 'Theorem proved' : kind === 'model' ? 'Model checked' :
    kind === 'fixture' ? 'Fixture passed' : 'Bounded check passed'
  const label = element('span', 'av-status av-' + status, verdict)
  label.append(element('span','av-qualifier', selection.view === 'history' ? '· Saved result' : '· PR review'))
  intro.append(label, element('h2', '', rule))
  const count = element('div', 'av-count')
  count.append(element('strong', '', checked ? checked.toLocaleString('en-US') : labelText),
    element('span', '', checked ? (kind === 'model' ? 'states explored' : 'cases checked') : checker))
  head.append(intro, count)
  return head
}

function changes(main: HTMLElement, selection: Proof, repository: string) {
  if (selection.change) {
    const {previous,current,summary} = selection.change
    const delta = element('p', 'av-delta')
    delta.append(element('strong','','What changed'), summary)
    if (/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(repository)) {
      const link = element('a','', 'Compare revisions')
      // Three dots would start at the common ancestor after a branch rewrite.
      link.href = 'https://github.com/' + repository + '/compare/' + previous + '..' + current
      link.rel = 'noopener noreferrer'
      link.target = '_blank'
      delta.append(' ', link)
    }
    main.append(delta)
  }
  if (selection.advisory) main.append(element('p','av-delta',selection.advisory))
  if (selection.warning) main.append(element('p','av-delta av-failed',selection.warning))
}

function comparison(
  main: HTMLElement, trace: NonNullable<Proof['trace']>, current: Route,
  store: (focus: string) => void, signal: AbortSignal,
) {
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
    if (index) lane.setAttribute('aria-description', 'This path illustrates the deliberately weaker rule.')
    const step = element('span','av-action')
    step.append(title, element('span', '', action))
    lane.append(step, element('span','av-edge'), result)
    paths.append(lane)
    lane.addEventListener('click', () => {
      current.filter = index ? 'challenge' : ''
      highlight()
      store(index ? 'challenge' : 'checked')
    }, { signal })
    return lane
  })
  function highlight() {
    const active = current.filter === 'challenge' ? 1 : 0
    lanes.forEach((lane, i) => lane.setAttribute('aria-pressed', String(i === active)))
    chart.classList.toggle('av-show-failure', !!active)
    note.textContent = [trace.checked,trace.challenge][active][2]
  }
  highlight()
  chart.append(entry,paths,note)
  chart.setAttribute('role', 'group')
  chart.setAttribute('aria-label', 'Illustrated comparison')
  main.append(element('span', 'av-status', 'Illustrated comparison'), chart)
}

function counterexample(main: HTMLElement, failureDetails: NonNullable<Proof['failure']>) {
  const { input, expected, actual } = failureDetails
  const failure = element('div','av-chart av-show-failure av-failure')
  const lane = element('div','av-entry')
  lane.append(element('span','av-start'), element('div','av-node',input),
    element('span','av-edge'), element('div','av-node',actual))
  failure.append(lane, element('p','av-note','Expected ' + expected + '. Observed ' + actual + '.'))
  main.append(element('span', 'av-status', 'Recorded counterexample'), failure)
}

function limits(main: HTMLElement, { bounds, assumptions, outside, checker, digest }: Proof) {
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

/** @internal Keep a challenge to a broken variant distinct from a recorded failure. */
export function renderReport(
  main: HTMLElement, proof: Proof, method: string, repository: string,
  route: Route, store: (focus: string) => void, signal: AbortSignal,
) {
  main.replaceChildren(heading(proof, method))
  changes(main, proof, repository)
  if (proof.trace && proof.status === 'passed') comparison(main, proof.trace, route, store, signal)
  else if (proof.failure) counterexample(main, proof.failure)
  else main.append(element('p', 'av-note', proof.reason))
  limits(main, proof)
}
