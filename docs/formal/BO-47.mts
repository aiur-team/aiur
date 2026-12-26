// UI Kit. BO-47#interfaces, integration/reviews/40-52.md V1-47-A…D and
// integration/METHODS.md V1-47-C. The V0 document setter changes the whole page
// even with persistence off (be8676b3 packages/aiur-style/src/js/theme.ts).
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-47',
  scope: 'Keep style changes and keyboard decisions local to the supplied panel and confirmation instance.',
  assumptions: [
    'The host owns document preferences and the rail. It supplies valid token values and a stable, focusable local fallback.',
    'A native modal traps keyboard focus. Each input belongs to its original dialog, including delayed callbacks.',
    'Disposal removes only the dialog. A separately removed trigger changes where focus returns. It leaves an open request valid until the host replaces or disposes it.',
    'One dialog per request in this model. Replacement uses a distinct instance, even in the same panel.',
  ],
  invariants: [
    'Invalid settings change nothing. Disposal restores previous inline values. The sibling, document and storage stay untouched.',
    'Only explicit confirmation can return confirmed. Each instance resolves at most once and emits no domain action.',
    'Escape leaves the enclosing drawer open. Focus returns to a surviving trigger or the local fallback. Trigger loss never overrides explicit Confirm.',
  ],
  progress: 'A live dialog resolves on a choice, Escape, disposal or replacement. A new instance can still answer.',
  exclusions: [
    'Two roots, two successive instances, two tokens and a two-button dialog inside one drawer.',
    'A mounted fallback must survive removal of the control subtree. The host manages focus if it removes the whole panel.',
    'Validate actual browser focus, labels, reduced motion, token contrast, packed CSS and 390px fit in the consumer.',
  ],
  tickets: {
    'V1-47-A': 'Validate and scope token changes. Reapplying is inert. Restore prior inline values on disposal.',
    'V1-47-B': 'Resolve local theme and motion preferences without changing host layout or document preferences.',
    'V1-47-C': 'Open on Cancel, return one answer and restore focus in the same panel.',
    'V1-47-D': 'Keep two panels independent across teardown, resizing and delayed keyboard events.',
  },
} as const

type Panel = 'editor' | 'dashboard'
type Palette = 'light' | 'dark'
type Color = 'blue' | 'red' | 'green'
type Theme = Palette | 'inherit'
type Style = Readonly<{ theme?: Theme, accent?: Color, focus?: Color }>
type Patch = { theme: Theme, tokens: Readonly<Record<string, Color>> }
type Host = Readonly<{
  document: Palette, stored: Palette, rail: 60 | 188, width: 390 | 1440, reduced: boolean
  ancestor?: Partial<Record<Panel, Palette>>
  original: Readonly<Record<Panel, Style>>
  roots: Readonly<Record<Panel, Style>>
}>
const original = { dashboard: { theme: 'dark', accent: 'blue' }, editor: { focus: 'green' } } as const
const host: Host = { document: 'light', stored: 'light', rail: 188, width: 1440, reduced: false, original, roots: original }
const accent = '--aiur-color-accent', focus = '--aiur-color-focus'

test('a local assignment is idempotent and disposal preserves the missing theme attribute', () => {
  const patch: Patch = { theme: 'light', tokens: { [accent]: 'red' } }
  const invalid = scope(host, 'editor', { ...patch, tokens: { [accent]: 'red', unknown: 'blue' } })
  assert.deepEqual(invalid, { status: 'invalidToken', host })
  assert.deepEqual(scope(host, null, patch), { status: 'invalidRoot', host })
  const assigned = scope(host, 'editor', patch)
  assert.equal(assigned.status, 'applied')
  assert.equal(scope(assigned.host, 'editor', patch).status, 'unchanged')
  assert.deepEqual(assigned.host.roots.editor, { theme: 'light', accent: 'red', focus: 'green' })
  assert.deepEqual(scope(assigned.host, 'editor', 'dispose').host, host)
})

export function scope(h: Host, panel: Panel | null, patch: Patch | 'dispose') {
  if (!panel) return { status: 'invalidRoot', host: h }
  if (patch !== 'dispose' && Object.keys(patch.tokens).some(key => key !== accent && key !== focus)) {
    return { status: 'invalidToken', host: h }
  }
  const prior = h.roots[panel]
  const style: Style = patch === 'dispose' ? h.original[panel] : {
    ...prior, theme: patch.theme,
    ...(Object.hasOwn(patch.tokens, accent) && { accent: patch.tokens[accent] }),
    ...(Object.hasOwn(patch.tokens, focus) && { focus: patch.tokens[focus] }),
  }
  if (style.theme === prior.theme && style.accent === prior.accent && style.focus === prior.focus) {
    return { status: 'unchanged', host: h }
  }
  return { status: 'applied', host: { ...h, roots: { ...h.roots, [panel]: style } } }
}

// Intent for a local renderer. The actual computed CSS remains a browser check.
function appearance(h: Host, panel: Panel) {
  const { theme, accent, focus } = h.roots[panel]
  const inherited = h.ancestor?.[panel] ?? h.document
  return { palette: !theme || theme === 'inherit' ? inherited : theme, accent, focus, motion: !h.reduced }
}

test('an inherited palette follows the nearest host while an override stays local', () => {
  const dark: Host = { ...host, ancestor: { editor: 'dark' } }
  const inherited = scope(dark, 'editor', { theme: 'inherit', tokens: {} }).host
  assert.equal(appearance(inherited, 'editor').palette, 'dark')
  const override = scope(inherited, 'editor', { theme: 'light', tokens: {} }).host
  assert.equal(appearance(override, 'editor').palette, 'light')
  assert.equal(appearance(override, 'dashboard').palette, 'dark')
})

function panels(apply: typeof scope) {
  let cases = 0
  for (const document of ['light', 'dark'] as const) for (const theme of ['inherit', 'dark', 'light'] as const)
    for (const reduced of [false, true]) for (const width of [390, 1440] as const)
      for (const rail of [188, 60] as const) for (const target of ['editor', 'dashboard'] as const) {
        const input = { ...host, document, reduced, width, rail }
        const patch: Patch = { theme, tokens: { [accent]: 'red', [focus]: 'blue' } }
        const output = apply(input, target, patch).host
        // Mask the sole permitted write to check every other observable.
        const restored = { ...output, roots: { ...output.roots, [target]: input.roots[target] } }
        assert.deepEqual(restored, input, 'changed outside panel')
        const local = appearance(output, target)
        assert.equal(local.palette, theme === 'inherit' ? document : theme)
        assert.deepEqual([local.accent, local.focus, local.motion], ['red', 'blue', !reduced])
        assert.deepEqual(apply(output, target, 'dispose').host, input)
        cases++
      }
  return cases
}

test('two panels, two document palettes, three choices, two motion modes, two widths and two rail states', () => {
  assert.equal(panels(scope), 96)
  assert.throws(() => panels((h, panel, patch) => {
    const result = scope(h, panel, patch)
    return { ...result, host: { ...result.host, document: 'dark' } }
  }), /changed outside panel/)
})

// A focus-only change must not be swallowed by equality on theme and accent.
// The initial theme and accent already match both assignments on this panel.
function focusChanges(apply: typeof scope) {
  const paint = (focusColor: Color): Patch => ({ theme: 'dark', tokens: { [focus]: focusColor } })
  const changed = apply(host, 'dashboard', paint('red'))
  assert.equal(changed.status, 'applied', 'ignored focus')
  assert.deepEqual(changed.host.roots.dashboard, { ...original.dashboard, focus: 'red' })
  const duplicate = apply(changed.host, 'dashboard', paint('red'))
  assert.equal(duplicate.status, 'unchanged', 'duplicate focus')
  assert.equal(duplicate.host, changed.host)
  const next = apply(duplicate.host, 'dashboard', paint('green'))
  assert.equal(next.status, 'applied', 'ignored focus')
  assert.equal(next.host.roots.dashboard.focus, 'green')
  const cleared = apply(next.host, 'dashboard', 'dispose')
  assert.equal(cleared.status, 'applied', 'stranded focus')
  assert.deepEqual(cleared.host, host)
  assert.equal(apply(cleared.host, 'dashboard', 'dispose').status, 'unchanged')
}

test('repaint just the focus ring, repeat and restore its prior absence', () => {
  focusChanges(scope)
  for (const mode of ['apply', 'dispose'] as const) {
    assert.throws(() => focusChanges((h, panel, patch) =>
      (patch === 'dispose') === (mode === 'dispose') ? { status: 'unchanged', host: h } : scope(h, panel, patch)),
    mode === 'apply' ? /ignored focus/ : /stranded focus/)
  }
})

type Instance = 3 | 4
type Decision = { instance: Instance, answer: 'confirmed' | 'cancelled' }
type Dialog = Readonly<{
  instance: Instance
  phase: 'idle' | 'open' | 'resolved' | 'disposed'
  trigger: boolean
  focus: 'trigger' | 'fallback' | 'cancel' | 'confirm'
  drawerOpen: boolean
  replies: readonly Decision[]
}>
const initial: Dialog = { instance: 3, phase: 'idle', trigger: true, focus: 'trigger', drawerOpen: true, replies: [] }
const inputs = ['open', 'unlabeled', 'tab', 'enter', 'activate', 'escape', 'remove trigger', 'dispose', 'replace'] as const
type Input = typeof inputs[number]
const run = (...events: Input[]) => events.reduce<Dialog>((s, event) => step(s, event), initial)

test('safe initial focus, one choice, one local return', () => {
  assert.equal(run('unlabeled').phase, 'idle')
  assert.equal(run('open').focus, 'cancel')
  assert.deepEqual(run('open', 'enter').replies, [{ instance: 3, answer: 'cancelled' }])
  const chosen = run('open', 'tab', 'enter', 'activate')
  assert.deepEqual(chosen.replies, [{ instance: 3, answer: 'confirmed' }])
  assert.equal(chosen.focus, 'trigger')
  const detached = run('open', 'tab', 'remove trigger')
  assert.deepEqual([detached.trigger, detached.phase], [false, 'open'])
  const removed = step(detached, 'escape')
  const accepted = step(detached, 'enter')
  assert.deepEqual([accepted.focus, accepted.replies[0]?.answer], ['fallback', 'confirmed'])
  assert.deepEqual(removed, run('open', 'remove trigger', 'escape'))
  assert.equal(removed.focus, 'fallback')
  assert.equal(removed.drawerOpen, true)
  assert.deepEqual(removed.replies, [{ instance: 3, answer: 'cancelled' }])
})

test('disposing only the dialog leaves the trigger live outside the removed subtree', () => {
  const live = run('open', 'tab', 'dispose')
  assert.deepEqual([live.focus, live.phase, live.replies[0]?.answer], ['trigger', 'disposed', 'cancelled'])
  assert.equal(run('open', 'remove trigger', 'dispose').focus, 'fallback')
  assert.deepEqual(step(live, 'activate'), live)
})

test('a delayed Enter cannot answer a replacement request', () => {
  const current = run('open', 'dispose', 'replace', 'open', 'tab')
  assert.deepEqual(current.replies, [{ instance: 3, answer: 'cancelled' }])
  assert.deepEqual(step(current, 'enter', 3), current)
  assert.deepEqual(step(current, 'enter', 4).replies[1], { instance: 4, answer: 'confirmed' })
})

export function step(s: Dialog, input: Input, instance: Instance = s.instance): Dialog {
  if (s.instance !== instance) return s
  const open = s.phase === 'open'
  if (input === 'remove trigger') return { ...s, trigger: false, focus: open ? s.focus : 'fallback' }
  const focus = s.trigger ? 'trigger' : 'fallback'
  const accept = input === 'activate' || input === 'enter' && s.focus === 'confirm'
  const answer = accept ? 'confirmed' : 'cancelled'
  const replies: readonly Decision[] = open ? [...s.replies, { instance, answer }] : s.replies
  if (input === 'replace') return instance === 3 ? { ...initial, instance: 4, replies } : s
  if (s.phase === 'disposed' || input === 'unlabeled') return s
  if (input === 'open') return s.phase === 'idle' && s.trigger ? { ...s, phase: 'open', focus: 'cancel' } : s
  if (input === 'tab') return open ? { ...s, focus: s.focus === 'cancel' ? 'confirm' : 'cancel' } : s
  if (input === 'dispose') return { ...s, phase: 'disposed', replies, focus }
  return open ? { ...s, phase: 'resolved', replies, focus } : s
}


test('removing the light overlay during a resize preserves the other controls', () => {
  const overlay = scope({ ...host, document: 'dark', reduced: true }, 'editor', { theme: 'light', tokens: { [accent]: 'green' } }).host
  const dialog = run('open')
  const resized = { ...overlay, width: 390 as const }
  assert.equal(appearance(resized, 'editor').palette, 'light')
  assert.equal(appearance(resized, 'dashboard').palette, 'dark')
  const removed = step(step(dialog, 'remove trigger'), 'dispose')
  assert.deepEqual([removed.focus, removed.phase, removed.replies[0]?.answer], ['fallback', 'disposed', 'cancelled'])
  const restored = scope(resized, 'editor', 'dispose').host
  const changed = scope(restored, 'dashboard', { theme: 'light', tokens: {} })
  assert.equal(changed.status, 'applied')
  assert.deepEqual(changed.host.roots.editor, original.editor)
})

// An independent keyboard table. Each cell gives the next focus or a result
// for an open dialog. A replacement answers the old instance before remounting.
const expected = {
  // Input order matches inputs above.
  cancel:  ['cancel', 'cancel', 'confirm', 'cancelled', 'confirmed', 'cancelled', 'cancel', 'cancelled', 'cancelled'],
  confirm: ['confirm', 'confirm', 'cancel', 'confirmed', 'confirmed', 'cancelled', 'confirm', 'cancelled', 'cancelled'],
} as const

function explore(transition: typeof step) {
  const states = new Map([[JSON.stringify(initial), initial]])
  for (const s of states.values()) for (const instance of [3, 4] as const) for (const [index, event] of inputs.entries()) {
    const after = transition(s, event, instance)
    if (instance !== s.instance) {
      assert.deepEqual(after, s, 'stale event reached replacement')
      continue
    }
    const opened = s.phase === 'open'
    const replacing = instance === 3 && event === 'replace'
    const cell = opened && (s.focus === 'cancel' || s.focus === 'confirm') ? expected[s.focus][index] : null
    const result = cell === 'cancelled' || cell === 'confirmed' ? cell : null
    const decision = event === 'replace' && instance === 4 ? null : result
    assert.deepEqual(after.replies, decision ? [...s.replies, { instance, answer: decision }] : s.replies, 'wrong reply')
    assert.equal(after.instance, replacing ? 4 : instance)
    assert.equal(new Set(after.replies.map(choice => choice.instance)).size, after.replies.length)
    assert.equal(after.drawerOpen, true, 'escaped outer drawer')

    const trigger = replacing || s.trigger && event !== 'remove trigger'
    assert.equal(after.trigger, trigger, 'wrong trigger')
    const remainsOpen = opened && !decision
    const opening = s.phase === 'idle' && s.trigger && event === 'open'
    const phase = replacing ? 'idle' : event === 'dispose' ? 'disposed'
      : opening ? 'open' : decision ? 'resolved' : s.phase
    assert.equal(after.phase, phase, 'wrong dialog lifetime')
    if (opening) assert.equal(after.focus, 'cancel')
    else if (remainsOpen) assert.equal(after.focus, result ? s.focus : cell)
    else assert.equal(after.focus, trigger ? 'trigger' : 'fallback', 'wrong focus return')
    states.set(JSON.stringify(after), after)
  }
  return states.size
}

test('all reachable dialog states, nine inputs and both instance identities', t => {
  const states = explore(step)
  assert.equal(states, 64)
  assert.equal(explore((s, input, id) => ({ ...step(s, input, id) })), states)
  t.diagnostic(`${states} states × ${inputs.length} inputs × 2 instances`)
  assert.throws(() => explore((s, event, id) => step(s, event, event === 'activate' ? s.instance : id)), /stale event/)
  assert.throws(() => explore((s, event, id) => {
    const result = step(s, event, id)
    return s.phase === 'open' && event === 'escape' && id === s.instance ? { ...result, drawerOpen: false } : result
  }), /escaped outer drawer/)
  assert.throws(() => explore((s, event, id) => {
    const result = step(s, event, id)
    return s.phase === 'resolved' && event === 'activate' && id === s.instance
      ? { ...result, replies: [...result.replies, { instance: id, answer: 'confirmed' }] } : result
  }), /wrong reply/)
  assert.throws(() => explore((s, event, id) => {
    const result = step(s, event, id)
    return s.phase === 'open' && event === 'dispose' && id === s.instance ? { ...result, focus: 'fallback' } : result
  }), /wrong focus return/)
  assert.throws(() => explore((s, event, id) =>
    step(s, !s.trigger && event === 'activate' ? 'escape' : event, id)), /wrong reply/)
})
