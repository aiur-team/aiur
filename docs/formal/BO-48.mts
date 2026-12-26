import assert from 'node:assert/strict'
import test from 'node:test'

// Dashboard. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-48.md, reviews V1-48-A to V1-48-D, the V1-48-C row of
// methods.json, components/dashboard/design/slots.md and integration/FRESHNESS.md.
// Domains: 262,144 six-step histories of one viewer; 59,049 five-step histories
// of two panels with reloads; 64 combinations of ticket evidence.
export const contract = {
  owner: 'BO-48',
  scope: 'What a viewer may still see and do after switching project, account or grant, how one failed panel affects the rest, and what causes a GitHub read.',
  assumptions: [
    'The host reports every change of actor, account, project or grant before showing anything for it.',
    'The owner of an action checks authority again before it writes. This model covers only what the dashboard forwards.',
    'Saved conditions come from one BO-09 revision, with the time they were checked.',
  ],
  invariants: [
    'Content on screen was requested by the current mount.',
    'An action is forwarded only from the current mount and for the design revision it shows.',
    'Returning to a scope with the same name restores no old content, action or reply.',
    'A panel that fails to load changes only itself.',
    'Opening, reloading and watching a dashboard causes no GitHub read.',
    'Every known reason that holds a ticket is shown. Missing or old evidence never makes it eligible.',
  ],
  progress: 'After a switch, one reply to the new mount is enough to show its content. A failed panel can be retried on its own.',
  exclusions: [
    'Focus, scroll, layout at 390px and matching an approved design. A person or a browser test judges those.',
    'Whether the owning component accepts the action (BO-15).',
    'Real network traffic. Counting GitHub calls for 50 viewers needs the packed dashboard.',
  ],
  tickets: {
    'V1-48-A': 'back and approve: Back returns to the saved entry, and an approval belongs to one board revision.',
    'V1-48-B': 'panels: a failure stays local and viewing starts no GitHub read.',
    'V1-48-C': 'step: a mount generation, not a project name, decides what is current.',
    'V1-48-D': 'condition: all reasons are shown together and incomplete evidence is never eligible.',
  },
} as const

export type Reply = { mount: number, project: string, secret: boolean }
export type State = {
  mount: number, project: string, full: boolean, board: number
  shown: Reply | null, waiting: Reply[], buttons: { mount: number, board: number }[]
  forwarded: { mount: number, board: number }[], history: string[]
}
export type Event = { type: 'switch', project: string, full: boolean } | { type: 'load' } | { type: 'reply', index: number }
  | { type: 'draw' } | { type: 'press', index: number } | { type: 'edit' } | { type: 'open', entry: string } | { type: 'back' }

export const start: State = { mount: 1, project: 'A', full: true, board: 6, shown: null, waiting: [], buttons: [], forwarded: [], history: ['all'] }

export function step(state: State, event: Event): State {
  switch (event.type) {
    // A grant change is a switch too, even inside one project.
    case 'switch': return { ...state, mount: state.mount + 1, project: event.project, full: event.full, shown: null, history: ['all'] }
    case 'load': return { ...state, waiting: [...state.waiting, { mount: state.mount, project: state.project, secret: state.full }] }
    case 'reply': {
      const reply = state.waiting[event.index]
      return reply?.mount === state.mount ? { ...state, shown: reply } : state
    }
    case 'draw': return { ...state, buttons: [...state.buttons, { mount: state.mount, board: state.board }] }
    case 'press': {
      const button = state.buttons[event.index]
      return button?.mount === state.mount && button.board === state.board ? { ...state, forwarded: [...state.forwarded, button] } : state
    }
    case 'edit': return { ...state, board: state.board + 1 }
    case 'open': return { ...state, history: [...state.history, event.entry] }
    case 'back': return state.history.length > 1 ? { ...state, history: state.history.slice(0, -1) } : state
  }
}

export type Panel = 'loading' | 'ready' | 'failed'
export type PanelEvent = { type: 'loaded' | 'broke' | 'retry', panel: number } | { type: 'watch' } | { type: 'reload' } | { type: 'fetch from GitHub' }
export type Shell = { panels: Panel[], reads: number }
export function panels(shell: Shell, event: PanelEvent): Shell {
  // Only a person who explicitly asks for new upstream data reaches GitHub.
  if (event.type === 'fetch from GitHub') return { ...shell, reads: shell.reads + 1 }
  if (event.type === 'watch') return shell
  // A page reload mounts every panel again, from saved data only.
  if (event.type === 'reload') return { ...shell, panels: shell.panels.map(() => 'loading') }
  const next = { loaded: 'ready', broke: 'failed', retry: 'loading' } as const
  return { ...shell, panels: shell.panels.map((panel, index) => {
    if (index !== event.panel) return panel
    return (event.type === 'retry') === (panel === 'failed') && panel !== 'ready' ? next[event.type] : panel
  }) }
}

export type Evidence = { paused: boolean, blocked: boolean, unmet: boolean, request: boolean, complete: boolean, fresh: boolean }
export function condition(evidence: Evidence) {
  const reasons = (['paused', 'blocked', 'unmet', 'request'] as const).filter(key => evidence[key])
  return { reasons, eligible: reasons.length ? false : evidence.complete && evidence.fresh ? true : null }
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const run = (events: Event[], next = step) => events.reduce(next, start)
const to = (project: string, full = true): Event => ({ type: 'switch', project, full })

test('allowed: Back returns to the feature, and a current approval is forwarded once', () => {
  const path = run([{ type: 'open', entry: 'E' }, { type: 'open', entry: 'F' }, { type: 'open', entry: 'blocker' }, { type: 'back' }])
  assert.deepEqual(path.history, ['all', 'E', 'F'])
  assert.deepEqual(run([{ type: 'draw' }, { type: 'press', index: 0 }]).forwarded, [{ mount: 1, board: 6 }])
})

test('refused: a late reply, an old button and an approval of another revision', () => {
  const old: Event[] = [{ type: 'open', entry: 'restricted title' }, { type: 'load' }, { type: 'draw' }]
  // A to B, then back to A with a smaller grant.
  const again = run([...old, to('B'), to('A', false), { type: 'reply', index: 0 }, { type: 'press', index: 0 }])
  assert.deepEqual([again.project, again.shown, again.forwarded, again.history], ['A', null, [], ['all']])
  assert.deepEqual(run([{ type: 'draw' }, { type: 'edit' }, { type: 'press', index: 0 }]).forwarded, [])
})

test('recovery: the new mount shows its own reply, and a failed panel is retried alone', () => {
  const later = run([{ type: 'load' }, to('B'), { type: 'load' }, { type: 'reply', index: 0 }, { type: 'reply', index: 1 }])
  assert.deepEqual(later.shown, { mount: 2, project: 'B', secret: true })
  const shell = ([{ type: 'loaded', panel: 0 }, { type: 'broke', panel: 1 }, { type: 'retry', panel: 1 }, { type: 'loaded', panel: 1 }] as PanelEvent[])
    .reduce(panels, { panels: ['loading', 'loading'], reads: 0 })
  assert.deepEqual(shell, { panels: ['ready', 'ready'], reads: 0 })
})

// The expected view is worked out from the history alone, without mount numbers.
function checkHistories(next: typeof step) {
  const events: Event[] = [to('A', false), to('B'), { type: 'load' }, { type: 'draw' }, { type: 'edit' },
    { type: 'reply', index: 0 }, { type: 'reply', index: 1 }, { type: 'press', index: 0 }]
  let histories = 0
  for (const history of choices(events, 6)) {
    let state = start
    for (const [at, event] of history.entries()) {
      const before = state
      state = next(state, event)
      const since = (type: Event['type'], from: number) => history.slice(from, at + 1).some(item => item.type === type)
      const nth = (type: Event['type'], index: number) => history.flatMap((item, place) => item.type === type && place <= at ? [place] : [])[index]
      if (event.type === 'switch') assert.equal(state.shown, null)
      if (event.type === 'reply') {
        const asked = nth('load', event.index), current = asked !== undefined && !since('switch', asked)
        if (current) assert.deepEqual([state.shown?.project, state.shown?.secret], [state.project, state.full])
        else assert.deepEqual(state.shown, before.shown)
      }
      if (event.type === 'press') {
        const drawn = nth('draw', event.index), current = drawn !== undefined && !since('switch', drawn) && !since('edit', drawn)
        assert.equal(state.forwarded.length - before.forwarded.length, Number(current))
      } else assert.equal(state.forwarded.length, before.forwarded.length)
      // A smaller grant never shows what only the larger one may see.
      assert.ok(!state.shown?.secret || state.full)
    }
    histories++
  }
  return histories
}

test('exhaustive: all 262,144 six-step histories of switching, loading and pressing', () => {
  assert.equal(checkHistories(step), 8 ** 6)
})

function checkPanels(next: typeof panels) {
  const events: PanelEvent[] = [0, 1].flatMap(panel => (['loaded', 'broke', 'retry'] as const).map(type => ({ type, panel })))
  events.push({ type: 'watch' }, { type: 'reload' }, { type: 'fetch from GitHub' })
  let histories = 0
  for (const history of choices(events, 5)) {
    const shell = history.reduce(next, { panels: ['loading', 'loading'], reads: 0 })
    assert.equal(shell.reads, history.filter(({ type }) => type === 'fetch from GitHub').length)
    if (history.at(-1)!.type === 'reload') assert.deepEqual(shell.panels, ['loading', 'loading'])
    // Each panel ends as if the other one did not exist.
    for (const panel of [0, 1]) {
      const alone = history.filter(event => event.type === 'reload' || ('panel' in event && event.panel === panel)).reduce(next, { panels: ['loading', 'loading'], reads: 0 })
      assert.equal(shell.panels[panel], alone.panels[panel])
      assert.equal(alone.panels[1 - panel], 'loading')
    }
    histories++
  }
  return histories
}

test('exhaustive: all 59,049 five-step histories of two panels and reloads', () => {
  assert.equal(checkPanels(panels), 9 ** 5)
})

function checkConditions(decide: typeof condition) {
  const keys = ['paused', 'blocked', 'unmet', 'request', 'complete', 'fresh'] as const
  let cases = 0
  for (const values of choices([false, true], keys.length)) {
    const evidence = Object.fromEntries(keys.map((key, index) => [key, values[index]])) as Evidence, { reasons, eligible } = decide(evidence)
    for (const key of keys.slice(0, 4)) assert.equal(reasons.some(reason => reason === key), evidence[key])
    assert.equal(eligible === true, values.join() === 'false,false,false,false,true,true')
    // Lifting only the pause leaves every other reason in place.
    assert.deepEqual(decide({ ...evidence, paused: false }).reasons, reasons.filter(reason => reason !== 'paused'))
    cases++
  }
  return cases
}

test('exhaustive: all 64 combinations of ticket evidence', () => {
  assert.equal(checkConditions(condition), 2 ** 6)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Accepting a reply because the project has the same name.
  caught(() => checkHistories((state, event) => {
    const reply = event.type === 'reply' ? state.waiting[event.index] : undefined
    return reply?.project === state.project ? { ...state, shown: reply } : step(state, event)
  }))
  // Checking the mount but not the design revision.
  caught(() => checkHistories((state, event) => {
    const button = event.type === 'press' ? state.buttons[event.index] : undefined
    return button?.mount === state.mount ? { ...state, forwarded: [...state.forwarded, button] } : step(state, event)
  }))
  // One failure closes everything, and each viewer polls.
  caught(() => checkPanels((shell, event) => event.type === 'broke' ? { ...shell, panels: ['failed', 'failed'] } : panels(shell, event)))
  caught(() => checkPanels((shell, event) => event.type === 'reload' ? { ...panels(shell, event), reads: shell.reads + 1 } : panels(shell, event)))
  caught(() => checkPanels((shell, event) => event.type === 'watch' ? { ...shell, reads: shell.reads + 1 } : panels(shell, event)))
  // Showing only the first reason, and trusting old evidence.
  caught(() => checkConditions(evidence => { const { reasons, eligible } = condition(evidence); return { reasons: reasons.slice(0, 1), eligible } }))
  caught(() => checkConditions(evidence => condition({ ...evidence, fresh: true })))
})
