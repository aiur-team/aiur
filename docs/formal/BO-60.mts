// Chat. components/BO-60.md#interfaces and #v1-60-a…c, BO-49.md#interfaces,
// BO-50.md#v1-50-d, integration/reviews/53-65.md and INTAKE.md#receive. V0 be8676b3
// packages/aiur-conversation/src/composer-controller.mjs compares text on
// resolution. Retyping the same words is a different draft revision.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-60',
  scope: 'Two isolated composer slots, one outstanding send per slot, two draft versions, temporary media and an optional Request control.',
  assumptions: [
    'The host issues distinct immutable draft versions. A thread binds one exact attempt. Changing text or image requires a new version. Live grants are authenticated at use.',
    'The chat owner binds a terminal receipt to the submitted payload. Only an accepted message ID proves publication. Only Delivery can attest consumption by the intended worker.',
    'If consumption arrives first, Delivery must replay its matching proof after Chat confirms publication. Without replay the read stays unconfirmed. A receipt alone never accepts a task.',
    'A recorder handle reports ready once. A slot change or edit cancels its provisional input before rebinding. The Request owner supplies the current authorized revision separately.',
  ],
  invariants: [
    'Clear only the exact confirmed draft. An unanswered submission keeps its original key and never retries automatically. Worker transfer cannot redirect it.',
    'A second draft can be edited while the first outcome is unknown. Sending explains the wait and preserves both keys.',
    'A cancelled recording adds no text. Stopping during startup cancels it and releases any late handle. Removed uploads cannot return to the message.',
    'Only the current scope may display Request metadata. Neither spoken approval, a screenshot nor a message receipt authorizes a Command. Only explicit current confirmation can reach the Request slot.',
  ],
  progress: 'An authoritative answer settles its matching submission after a reconnect. A refused draft can be edited and submitted as a fresh version. No receipt leaves the original outcome uncertain.',
  exclusions: [
    'No browser persistence, recorder API, actual permission enforcement or recipient proof. Verify callback identity, track cleanup and no upstream fetches in a packed consumer.',
    'The host owns private storage. One message ID represents a matching receipt per key. Shared Chat owns publication, Delivery owns reads across later sends, and Request owns acceptance and recovery of Commands.',
  ],
  tickets: {
    'V1-60-A': 'Keep unconfirmed drafts by scope and version. Lookup the original operation before any retry.',
    'V1-60-B': 'Bind transient media to its creator. Honor deferred mute and cancel late results.',
    'V1-60-C': 'Keep the optional Request confirmation separate from ordinary chat and reject a stale preview.',
  },
} as const

type Scope = { account: 'A' | 'B', project: 'P' | 'Q', thread: 't' | 'u', attempt: 1 | 2 }
type Key = Scope & { id: 1 | 2, version: 1 | 2, image: 'shot/1' | 'shot/2' | null }
type Draft = { key: Key, text: 'approved' | 'Why?' | 'When?' | '' }
type Slot = 'left' | 'right'
type Send = { key: Key, status: 'unknown' | 'refused' | 'accepted' | 'consumed' }
type Cell = Readonly<{ draft?: Draft, send?: Send }>
type Question = Scope & { request: 'preview' | 'other', revision: 3 | 4 }
type State = Readonly<{ active: Slot, left: Cell, right: Cell, shown?: Question }>
type Event =
  | { type: 'select', slot: Slot, question?: Question }
  | { type: 'edit', draft: Draft }
  | { type: 'send' | 'lookup', permitted: Key | null }
  | { type: 'receipt', key: Key, outcome: 'accepted' | 'unknown' | 'refused', message?: 'm' }
  | { type: 'consumed', key: Key, message: 'm' | 'other' }
  | { type: 'confirm', clicked: Question, current: Question | null }
type Output = {
  state: State, message?: Draft, lookup?: Key, requestSlot?: Question,
  denied?: 'missing' | 'refused', waiting?: 'awaiting first receipt'
}
const scope: Scope = { account: 'A', project: 'P', thread: 't', attempt: 1 }
const original: Key = { ...scope, id: 1, version: 1, image: 'shot/1' }
const left: Draft = { key: original, text: 'approved' }
const right: Draft = { ...left, key: { ...original, account: 'B' } }
const q3: Question = { ...scope, request: 'preview', revision: 3 }, q4: Question = { ...q3, revision: 4 }
const initial: State = { active: 'left', left: { draft: left }, right: { draft: right }, shown: q3 }
const submit = { type: 'send', permitted: original } as const
const switchTo = { type: 'select', slot: 'right' } as const
const accepted = { type: 'receipt', key: original, outcome: 'accepted', message: 'm' } as const
const lookup = { type: 'lookup', permitted: original } as const
const run = (s: State, ...events: Event[]) => events.reduce<State>((p, e) => step(p, e).state, s)

test('lost receipt, account switch, private lookup, pending worker and actual consumption', () => {
  const sent = step(initial, submit)
  assert.deepEqual(sent.message, left)
  const cold = run(sent.state, { ...accepted, outcome: 'unknown' }, switchTo)
  assert.equal(step(cold, lookup).lookup, undefined)
  const restored = step(cold, { type: 'select', slot: 'left', question: q4 })
  assert.deepEqual(Object.keys(restored), ['state'])
  assert.equal(step(restored.state, submit).message, undefined)
  const check = step(restored.state, lookup)
  assert.deepEqual(check.lookup, original)
  assert.equal(check.message, undefined)
  const received = step(check.state, accepted)
  assert.equal(received.state.left.draft, undefined)
  assert.equal(received.state.left.send?.status, 'accepted')
  assert.deepEqual(received.state.right.draft, right)
  const proof = { type: 'consumed', key: original, message: 'm' } as const
  for (const key of [right.key, { ...original, attempt: 2 }] as const)
    assert.equal(step(received.state, { ...proof, key }).state, received.state)
  assert.equal(step(received.state, { ...proof, message: 'other' }).state, received.state)
  const done = run(received.state, proof, accepted, { ...accepted, outcome: 'refused' })
  assert.equal(done.left.send?.status, 'consumed')
})

test('denied target or missing input, refusal, fresh edit and explicit send', () => {
  assert.equal(step(initial, { ...submit, permitted: { ...original, attempt: 2 } }).denied, 'refused')
  const empty: Draft = { key: { ...original, image: null }, text: '' }
  assert.equal(step({ ...initial, left: { draft: empty } }, { ...submit, permitted: empty.key }).denied, 'missing')
  const refused = run(initial, submit, { ...accepted, outcome: 'refused' })
  assert.deepEqual(refused.left.draft, left)
  assert.equal(step(refused, submit).message, undefined)
  const draft: Draft = { key: { ...original, version: 2 }, text: 'Why?' }
  const edited = run(refused, { type: 'edit', draft })
  const retry = step(edited, { type: 'send', permitted: draft.key })
  assert.deepEqual(retry.message, draft)
  assert.equal(step(retry.state, accepted).state, retry.state)
  assert.equal(step(retry.state, { ...accepted, key: draft.key }).state.left.draft, undefined)
})

test('early consumption stays pending until Chat confirms and Delivery replays the same proof', () => {
  const consumed = { type: 'consumed', key: original, message: 'm' } as const
  const pending = run(initial, submit)
  const early = step(pending, consumed)
  assert.deepEqual(early, { state: pending })
  const posted = run(structuredClone(early.state), accepted)
  assert.equal(posted.left.send?.status, 'accepted')
  assert.equal(step(posted, { ...consumed, message: 'other' }).state, posted)
  const read = step(posted, consumed)
  assert.equal(read.state.left.send?.status, 'consumed')
  assert.deepEqual(step(read.state, consumed), { state: read.state })
})

test('a second draft explains the wait and never displaces the unresolved send', () => {
  const second: Draft = { key: { ...original, id: 2 }, text: 'When?' }
  const pending = run(initial, submit, { type: 'edit', draft: second })
  const send = { type: 'send', permitted: second.key } as const
  assert.deepEqual(step(pending, send), { state: pending, waiting: 'awaiting first receipt' })
  assert.deepEqual(step(pending, { ...send, permitted: null }), { state: pending, denied: 'refused' })
  assert.equal(step(pending, { ...lookup, permitted: second.key }).lookup, undefined)
  assert.deepEqual(step(pending, lookup).lookup, original)
  for (const outcome of ['accepted', 'refused'] as const) {
    const out = step(pending, { ...accepted, outcome })
    assert.equal(out.message, undefined)
    assert.deepEqual(out.state.left.draft, second)
    assert.deepEqual(step(out.state, send).message, second)
  }
})

test('the editor can send approval text but only a distinct current confirmation reaches Request', () => {
  const ordinary = step(initial, submit)
  assert.equal(ordinary.message?.text, 'approved')
  assert.equal(ordinary.requestSlot, undefined)
  const reconnected = run(ordinary.state, { type: 'select', slot: 'left', question: q4 })
  const confirm = { type: 'confirm', clicked: q3, current: q4 } as const
  assert.equal(step(reconnected, confirm).requestSlot, undefined)
  assert.equal(step(initial, confirm).requestSlot, undefined)
  assert.equal(step(initial, { ...confirm, current: null }).requestSlot, undefined)
  assert.equal(step(initial, { ...confirm, current: { ...q3, account: 'B' } }).requestSlot, undefined)
  assert.equal(step(initial, { ...confirm, current: { ...q3, request: 'other' } }).requestSlot, undefined)
  const mismatched = run(initial, { type: 'select', slot: 'right', question: q4 })
  assert.equal(mismatched.shown, undefined, 'a prior account cannot leave private preview metadata on screen')
  assert.equal(step(mismatched, { ...confirm, clicked: q4 }).requestSlot, undefined)
  const explicit = step(reconnected, { ...confirm, clicked: q4 })
  assert.deepEqual(explicit.requestSlot, q4)
  assert.equal(explicit.message, undefined)
  const chatOnly = run(initial, { type: 'select', slot: 'left' })
  assert.equal(step(chatOnly, { ...confirm, current: q3 }).requestSlot, undefined)
  assert.equal(step(chatOnly, submit).message?.text, 'approved')
})

const sameScope = (x: Scope, y: Scope) =>
  x.account === y.account && x.project === y.project && x.thread === y.thread && x.attempt === y.attempt
const matches = (x: Key, y: Key) =>
  sameScope(x, y) && x.id === y.id && x.version === y.version && x.image === y.image

export function step(s: State, e: Event): Output {
  const same = { state: s }
  const update = (slot: Slot, patch: Partial<Cell>): Output =>
    ({ state: { ...s, [slot]: { ...s[slot], ...patch } } })
  if (e.type === 'receipt' || e.type === 'consumed') {
    for (const slot of ['left', 'right'] as const) {
      const { draft, send } = s[slot]
      if (!send || !matches(send.key, e.key)) continue
      if (e.type === 'consumed') return send.status === 'accepted' && e.message === 'm'
        ? update(slot, { send: { ...send, status: 'consumed' } }) : same
      if (send.status !== 'unknown' || e.outcome === 'unknown') return same
      if (e.outcome === 'refused') return update(slot, { send: { ...send, status: 'refused' } })
      if (!e.message) return same
      return update(slot, { send: { ...send, status: 'accepted' },
        draft: draft && matches(draft.key, send.key) ? undefined : draft })
    }
    return same
  }
  if (e.type === 'select') {
    const target = s[e.slot]
    const binding = target.draft?.key ?? target.send?.key
    const shown = e.question && binding && sameScope(e.question, binding) ? e.question : undefined
    return { state: { ...s, active: e.slot, shown } }
  }
  const { draft, send } = s[s.active]
  const latest = draft?.key ?? send?.key
  if (e.type === 'confirm') {
    const q = s.shown
    if (!latest || !q || !e.current || !sameScope(latest, q) || !sameScope(e.clicked, q) || !sameScope(e.current, q)
        || q.request !== e.clicked.request || q.request !== e.current.request
        || q.revision !== e.clicked.revision || q.revision !== e.current.revision) return same
    return { state: s, requestSlot: q }
  }
  if (e.type === 'edit') {
    const next = e.draft.key
    if (!latest || !sameScope(latest, next) || next.id < latest.id
        || next.id === latest.id && next.version <= latest.version) return same
    return update(s.active, { draft: e.draft })
  }
  if (e.type === 'lookup') return send?.status === 'unknown' && e.permitted && matches(send.key, e.permitted)
    ? { state: s, lookup: send.key } : same
  if (!draft || !draft.text && !draft.key.image) return { ...same, denied: 'missing' }
  if (!e.permitted || !matches(draft.key, e.permitted)) return { ...same, denied: 'refused' }
  if (send?.status === 'unknown') return { ...same, waiting: 'awaiting first receipt' }
  if (send && matches(send.key, draft.key)) return same
  return { ...update(s.active, { send: { key: draft.key, status: 'unknown' } }), message: draft }
}

test('a Request projection follows its account, project, thread and worker across switches', () => {
  const acceptedLeft = run(initial, submit, accepted)
  for (const slot of ['left', 'right'] as const) for (let bits = 0; bits < 16; bits++) {
    const question: Question = { ...q4, account: bits & 1 ? 'B' : 'A', project: bits & 2 ? 'Q' : 'P',
      thread: bits & 4 ? 'u' : 't', attempt: bits & 8 ? 2 : 1 }
    const valid = bits === (slot === 'left' ? 0 : 1)
    for (const from of [initial, acceptedLeft]) {
      const viewed = run(from, { type: 'select', slot, question })
      assert.equal(viewed.shown, valid ? question : undefined)
      const action = step(viewed, { type: 'confirm', clicked: question, current: question })
      assert.equal(action.requestSlot, valid ? question : undefined)
    }
  }
})

function checkConfirmation(reduce: typeof step) {
  const explicit = { type: 'confirm', clicked: q3, current: q3 } as const
  assert.deepEqual(reduce(initial, explicit).requestSlot, q3)
  for (const field of ['clicked', 'current'] as const)
    for (const changed of [{ account: 'B' }, { project: 'Q' }, { thread: 'u' }, { attempt: 2 },
      { request: 'other' }, { revision: 4 }] as const) {
      const event = { ...explicit, [field]: { ...q3, ...changed } }
      assert.deepEqual(reduce(initial, event), { state: initial }, 'wrong ' + field)
    }
}

test('check the clicked preview and current Request scope independently', () => {
  checkConfirmation(step)
  for (const field of ['clicked', 'current'] as const) {
    assert.throws(() => checkConfirmation((s, e) => step(s, e.type === 'confirm'
      ? { ...e, [field]: q3 } : e)), new RegExp('wrong ' + field))
  }
})

function checkEditing(reduce: typeof step) {
  const edit = (key: Key) => ({ type: 'edit', draft: { key, text: 'Why?' } } as const)
  const revised = { ...original, version: 2 } as const
  const next = { ...original, id: 2 } as const
  const later = reduce(initial, edit(revised)).state
  assert.deepEqual(later.left.draft?.key, revised)
  const newDraft = reduce(later, edit(next)).state
  assert.deepEqual(newDraft.left.draft?.key, next)
  for (const from of [{ ...revised, thread: 'u' }, { ...revised, account: 'B' },
    { ...revised, project: 'Q' }, { ...revised, attempt: 2 }] as const)
    assert.deepEqual(reduce(initial, edit(from)), { state: initial }, 'cross-scope edit')
  assert.deepEqual(reduce(newDraft, edit(revised)), { state: newDraft }, 'older draft')
  assert.deepEqual(reduce(later, edit(original)), { state: later }, 'older version')
  assert.deepEqual(reduce(initial, edit(original)), { state: initial }, 'same version')
}

test('only a fresh draft or version in the active thread can replace text', () => {
  checkEditing(step)
  assert.throws(() => checkEditing((s, e) => step(s, e.type === 'edit'
    ? { ...e, draft: { ...e.draft, key: { ...e.draft.key, thread: 't' } } } : e)), /cross-scope edit/)
})

// Perturb each binding independently. The two drafts deliberately have
// identical text. A resolved promise without a message ID proves nothing.
function challenge(reduce: typeof step) {
  let count = 0
  for (let mask = 0; mask < 128; mask++) {
    const key: Key = { account: mask & 1 ? 'B' : 'A', project: mask & 2 ? 'Q' : 'P',
      thread: mask & 4 ? 'u' : 't', attempt: mask & 8 ? 2 : 1,
      id: mask & 16 ? 2 : 1, version: mask & 32 ? 2 : 1, image: mask & 64 ? 'shot/2' : 'shot/1' }
    const proposed = reduce(initial, { ...submit, permitted: key })
    assert.equal(!!proposed.message, mask === 0, 'wrong destination')
    for (const edited of [false, true]) for (const switched of [false, true]) {
      const newer: Draft = { ...left, key: { ...original, version: 2 } }
      const pending = run(initial, submit)
      const prior = edited ? run(pending, { type: 'edit', draft: newer }) : pending
      const at = switched ? run(prior, switchTo) : prior
      for (const reply of [accepted, { ...accepted, message: undefined },
        { ...accepted, outcome: 'refused' }, { ...accepted, outcome: 'unknown' }] as const) {
        const out = reduce(at, { ...reply, key })
        const clear = !mask && !edited && reply.outcome === 'accepted' && reply.message === 'm'
        assert.equal(out.state.left.draft, clear ? undefined : at.left.draft, 'wrong draft')
        assert.equal(out.state.right, at.right, 'wrong account')
        assert.deepEqual(Object.keys(out), ['state'], 'receipt caused an action')
        if (mask) assert.equal(out.state, at, 'unrelated receipt changed the submission')
        count++
      }
    }
  }
  return count
}

test('all scoped receipt substitutions across edits, switches and four results', () => {
  assert.equal(challenge(step), 2048)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'receipt' ? { ...e, message: 'm' } : e)), /wrong draft/)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'send' ? submit : e)), /wrong destination/)
  assert.throws(() => challenge((s, e) => {
    const out = step(s, e)
    return e.type === 'receipt' && e.outcome === 'accepted' && e.message
      ? { state: { ...out.state, left: { ...out.state.left, draft: undefined } } } : out
  }), /wrong draft/)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'receipt' && e.key.image
    ? { ...e, key: { ...e.key, image: 'shot/1' } } : e)), /wrong draft/)
})

type Media = Readonly<{
  handle: 1 | 2, mounted: boolean, mic: 'starting' | 'recording' | 'cancelled' | 'ended'
  muted: boolean, partial: boolean, text: Draft['text'], file: 'pending' | 'ready' | 'removed'
}>
const opening: Media = { handle: 1, mounted: true, mic: 'starting', muted: false,
  partial: false, text: 'When?', file: 'pending' }
const races = ['mute', 'ready', 'remove', 'uploaded', 'cancel', 'finish', 'unmount'] as const
type Input = typeof races[number] | 'partial'

test('stop during microphone startup releases the late handle and preserves the draft', () => {
  const stopped = media(opening, 'finish')
  assert.equal(stopped.state.mic, 'cancelled')
  assert.equal(stopped.release, undefined)
  const late = media(stopped.state, 'ready')
  assert.deepEqual(late, { state: stopped.state, release: 1 })
  for (const input of ['partial', 'finish', 'cancel'] as const)
    assert.deepEqual(media(late.state, input), { state: late.state })
  assert.deepEqual(compose(media(late.state, 'uploaded').state), { key: original, text: 'When?' })
})

test('old recording and removed upload cannot reach a new version', () => {
  const old = media(opening, 'ready').state
  const partial = media(old, 'partial').state
  assert.equal(partial.partial, true)
  const cancelled = media(partial, 'cancel')
  assert.equal(cancelled.release, 1)
  assert.deepEqual([cancelled.state.text, cancelled.state.partial], ['When?', false])
  const current = { ...opening, handle: 2 } as const
  assert.equal(media(current, 'ready', 1).release, 1)
  for (const stale of ['partial', 'finish', 'uploaded'] as const) assert.equal(media(current, stale, 1).state, current)
  const ready = media(current, 'ready').state
  const finished = media(ready, 'finish').state
  assert.equal(compose(finished), null)
  const removed = media(finished, 'remove').state
  assert.equal(compose(media(removed, 'uploaded').state)?.key.image, null)
  const voice = compose(media(finished, 'uploaded').state)!
  const out = step({ ...initial, left: { draft: voice } }, { type: 'send', permitted: voice.key })
  assert.equal(out.message?.text, 'approved')
  assert.equal(out.message?.key.image, 'shot/2')
  assert.equal(out.requestSlot, undefined)
})

function media(s: Media, input: Input, handle = s.handle): { state: Media, release?: 1 | 2 } {
  if (s.handle !== handle || !s.mounted)
    return input === 'ready' ? { state: s, release: handle } : { state: s }
  const active = s.mic === 'recording'
  if (input === 'ready') return s.mic === 'starting'
    ? { state: { ...s, mic: 'recording' } } : { state: s, release: handle }
  if (input === 'cancel' || input === 'unmount' || (input === 'finish' && s.mic === 'starting')) {
    const state: Media = { ...s, mic: s.mic === 'ended' ? 'ended' : 'cancelled', partial: false,
      mounted: input !== 'unmount', file: input === 'unmount' ? 'removed' : s.file }
    return active ? { state, release: handle } : { state }
  }
  if (input === 'mute' && (active || s.mic === 'starting')) return { state: { ...s, muted: true } }
  if (active && input === 'partial' && !s.muted) return { state: { ...s, partial: true } }
  if (active && input === 'finish') return { state: { ...s, mic: 'ended', partial: false,
    text: s.muted ? s.text : 'approved' }, release: handle }
  if (input === 'remove') return { state: { ...s, file: 'removed' } }
  if (input === 'uploaded' && s.file === 'pending') return { state: { ...s, file: 'ready' } }
  return { state: s }
}

// One local handle per version here. Until submission this is an isolated
// preview. A later correction needs a fresh version from the host.
function compose(s: Media): Draft | null {
  if (!s.mounted || s.file === 'pending' || s.mic === 'starting' || s.mic === 'recording') return null
  const image = s.file !== 'ready' ? null : s.handle === 1 ? 'shot/1' : 'shot/2'
  return { text: s.text, key: { ...original, version: s.handle, image } }
}

function permutations(transition: typeof media) {
  let cases = 0
  function visit(prefix: Input[]) {
    if (prefix.length !== races.length) {
      for (const next of races) if (!prefix.includes(next)) visit([...prefix, next])
      return
    }
    let state = opening, released = 0, dictated = false
    const seen = new Set<Input>()
    for (const input of prefix) {
      const out = transition(state, input)
      state = out.state
      released += Number(out.release === 1)
      if (input === 'finish') dictated = seen.has('ready') && !seen.has('mute') && !seen.has('cancel') && !seen.has('unmount')
      seen.add(input)
      const stopped = seen.has('cancel') || seen.has('unmount') || seen.has('finish')
      if (stopped) assert.ok(state.mic === 'ended' || state.mic === 'cancelled', 'mic still active')
      assert.equal(released, Number(seen.has('ready') && stopped), 'leaked track')
      if (seen.has('ready') && !stopped) assert.equal(state.muted, seen.has('mute'), 'lost mute')
      if (stopped) assert.equal(transition(state, 'partial').state.partial, false, 'late audio')
      if (seen.has('remove') || seen.has('unmount')) assert.equal(state.file, 'removed', 'resurrected upload')
      assert.equal(state.text, dictated ? 'approved' : 'When?')
    }
    assert.equal(compose(state), null)
    cases++
  }
  visit([])
  return cases
}

test('every ordering of mute, startup, attachment removal, upload, cancel, finish and teardown', () => {
  assert.equal(permutations(media), 5040)
  assert.throws(() => permutations((s, input) =>
    input === 'finish' && s.mic === 'starting' ? { state: s } : media(s, input)), /mic still active/)
  assert.throws(() => permutations((s, input) =>
    !s.mounted ? { state: s } : media(s, input)), /leaked track/)
  assert.throws(() => permutations((s, input) =>
    input === 'mute' && s.mic === 'starting' ? { state: s } : media(s, input)), /lost mute/)
  assert.throws(() => permutations((s, input) =>
    input === 'uploaded' && s.mounted ? { state: { ...s, file: 'ready' } } : media(s, input)), /resurrected upload/)
})
