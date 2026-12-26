// docs/research/2026-12-15-aiur-v1-component-review/implementation/
// components/BO-75.md:55–71,122–125,136–193,205 and integration/reviews/66-78.md (V1-75).
// #9334–36. BO-15.md:124–132 requires an actor-scoped key lookup.
// components/request/request-service/respond.ts:27–52 checks retries. open.ts:94–100
// returns a visible Command only. Treat that response as unresolved until keyed read exists.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-75',
  scope: 'One editable turn and a competing authorized Command. Interrupt playback, confirm the corrected draft, lose the reply and reopen through text.',
  assumptions: [
    'The host authenticates the actor, account and project incarnation on both audio and gestures. A turn and version name one generation only within that scope. Only a user gesture can bind reviewed words and an unambiguous target.',
    'Updates serialize per turn. The submit transition persists its tuple and one unique operation key before the effect is released. BO-15 rechecks current authority at commit.',
    'The Request fixture serializes one revision of R in P1 on account one, with a user and delegated executor. A matched receipt covers the submitted key and choice. Voice binds the full draft locally. A conflict is definitive for that operation.',
  ],
  invariants: [
    'Only an exact client confirmation can submit. Discard retires the draft but cannot erase a pending decision. A stopped generation cannot resume audio.',
    'Freeze the confirmed tuple through reply loss. Only the original authorized scope may reconcile or see the receipt. No replay submits a second Command.',
    'One accepted Command per Request revision. An authorized retry retrieves the same receipt. Preserve the losing draft without claiming execution. Typed and spoken corrections share one transcript reference.',
  ],
  progress: 'Typing survives failed playback. A verified owner lookup settles uncertainty. Without evidence retain the pending intent, and after conflict request a fresh review.',
  exclusions: [
    'No real microphone, speaker, persistent host or shared Request writer. The model checks control effects and visible references, not physical silence, authentication or downstream execution.',
    'The scoped lookup is a V1 obligation. An unkeyed visible winner is insufficient. An unavailable decision service before submission leaves ordinary dictation editable.',
  ],
  tickets: {
    'V1-75-A': 'Fence interrupted drafts and require an explicit current client confirmation. Race another authorized response.',
    'V1-75-B': 'Bind the Request operation and recover only the exact owner receipt after reply loss.',
    'V1-75-C': 'Preserve corrected text and one receipt across audio loss, typed confirmation and reopening.',
  },
} as const

type Scope = { account: 'one' | 'two', actor: 'user' | 'executor', project: 'P1' | 'P2' }
type Draft = {
  turn: 'T' | 'U', version: 1 | 2 | 3, target: 'Oak' | 'Elm' | null, words: 'approve' | 'reject',
  request: 'R' | 'S', revision: 3 | 4, choice: 'yes' | 'no', evidence: 'old' | 'new',
}
type Actor = Scope & { permitted: boolean }
type Intent = Scope & { draft: Draft, key: string }
type Reply = { intent: Intent } & (
  | { kind: 'accepted', command: 'C9' | 'C8', matched: boolean }
  | { kind: 'conflict' }
)
type State = {
  owner: Scope, draft: Draft, phase: 'editing' | 'interrupted' | 'pending' | 'conflict' | 'accepted' | 'discarded',
  intent: Intent | null, receipt: 'C9' | 'C8' | null, audio: boolean,
}
type Event =
  | { kind: 'interrupt' | 'sample' | 'audioFailed', scope: Scope, turn: Draft['turn'], version: Draft['version'] }
  | { kind: 'correct', from: Draft, to: Draft, actor: Actor }
  | { kind: 'discard', draft: Draft, actor: Actor }
  | { kind: 'confirm', draft: Draft, actor: Actor, origin: 'provider' | 'client' | 'passive', service: boolean }
  | { kind: 'recover', actor: Actor, reply: Reply | null }
type Effect = 'submit' | 'stop' | 'preview' | 'denied' | 'ambiguous' | 'stale' | 'pending' | 'offline' | 'sample' | 'none'
type Result = { state: State, effect: Effect, sent?: Intent }

function sameOwner(scope: Scope, actor: Scope): boolean {
  return scope.actor === actor.actor && scope.account === actor.account && scope.project === actor.project
}
const allowed = (scope: Scope, actor: Actor) => actor.permitted && sameOwner(scope, actor)
function exact(a: Draft, b: Draft): boolean {
  return a.turn === b.turn && a.version === b.version && a.target === b.target && a.words === b.words &&
    a.request === b.request && a.revision === b.revision && a.choice === b.choice && a.evidence === b.evidence
}
function view(s: State, actor: Actor) {
  if (!allowed(s.owner, actor) || s.phase === 'discarded') return null
  return { transcript: s.draft.turn, text: s.draft.words, target: s.draft.target, phase: s.phase, command: s.receipt }
}

export function step(s: State, e: Event): Result {
  const keep = (effect: Effect): Result => ({ state: s, effect })
  if ('turn' in e) {
    if (!sameOwner(s.owner, e.scope) || e.turn !== s.draft.turn || e.version !== s.draft.version) return keep('stale')
    if (e.kind === 'sample') return keep(s.audio ? 'sample' : 'stale')
    if (e.kind === 'audioFailed') return { state: { ...s, audio: false }, effect: 'none' }
    return {
      state: { ...s, audio: false, phase: s.phase === 'editing' ? 'interrupted' : s.phase },
      effect: s.audio ? 'stop' : 'none',
    }
  }
  if (!allowed(s.owner, e.actor)) return keep('denied')
  if (e.kind === 'recover') {
    const r = e.reply
    if (s.phase !== 'pending' || !s.intent) return keep('none')
    if (!r || !allowed(r.intent, e.actor) || r.intent.key !== s.intent.key || !exact(r.intent.draft, s.intent.draft)) return keep('pending')
    if (r.kind === 'conflict') return { state: { ...s, phase: 'conflict' }, effect: 'none' }
    if (!r.matched) return keep('pending')
    return { state: { ...s, phase: 'accepted', receipt: r.command }, effect: 'none' }
  }
  if (s.phase === 'pending' || s.phase === 'accepted' || s.phase === 'discarded') return keep('stale')
  if (e.kind === 'correct') {
    if (!exact(e.from, s.draft) || e.to.turn !== s.draft.turn || e.to.version !== s.draft.version + 1) return keep('stale')
    return { state: { ...s, draft: { ...e.to }, intent: null, phase: 'editing', audio: false }, effect: s.audio ? 'stop' : 'preview' }
  }
  if (!exact(s.draft, e.draft)) return keep('stale')
  if (e.kind === 'discard') return { state: { ...s, phase: 'discarded', audio: false }, effect: s.audio ? 'stop' : 'none' }
  if (e.origin !== 'client') return keep('denied')
  if (s.phase !== 'editing') return keep('stale')
  if (e.draft.target === null) return keep('ambiguous')
  if (!e.service) return keep('offline')
  const key = [s.owner.project, s.owner.account, s.owner.actor, s.draft.turn, s.draft.version].join('/')
  const intent = { ...s.owner, draft: { ...s.draft }, key }
  // Private handoff to the host. BO-15 receives only request ID, revision,
  // choice and key. The host cannot edit the owner's saved confirmation.
  const sent = { ...intent, draft: { ...intent.draft } }
  return { state: { ...s, phase: 'pending', intent }, effect: 'submit', sent }
}

const scope: Scope = { project: 'P1', actor: 'user', account: 'one' }
const user: Actor = { ...scope, permitted: true }
const a: Draft = { turn: 'T', version: 1, target: 'Oak', words: 'approve', request: 'R', revision: 3, choice: 'yes', evidence: 'old' }
const b: Draft = { ...a, version: 2, target: 'Elm', evidence: 'new' }
const first: State = { owner: scope, draft: a, phase: 'editing', intent: null, receipt: null, audio: true }
const stopped = step(first, { kind: 'interrupt', scope, turn: 'T', version: 1 })
const current = step(stopped.state, { kind: 'correct', actor: user, from: a, to: b }).state
const confirm = { actor: user, kind: 'confirm', draft: b, origin: 'client', service: true } as const
const attempt = step(current, confirm)
const accepted: Reply = { intent: attempt.sent!, kind: 'accepted', command: 'C9', matched: true }
const read = (reply: Reply | null, actor: Actor = user) => ({ kind: 'recover', actor, reply } as const)

function* candidates(): Generator<Draft> {
  for (const turn of ['T', 'U'] as const) for (const version of [1, 2] as const) for (const target of [null, 'Oak', 'Elm'] as const)
    for (const words of ['approve', 'reject'] as const) for (const request of ['R', 'S'] as const)
      for (const revision of [3, 4] as const) for (const choice of ['yes', 'no'] as const) for (const evidence of ['old', 'new'] as const)
        yield { turn, version, target, words, request, revision, choice, evidence }
}
function* readers(): Generator<Actor> {
  for (const project of ['P1', 'P2'] as const) for (const account of ['one', 'two'] as const)
    for (const actor of ['user', 'executor'] as const) for (const permitted of [false, true]) yield { project, account, actor, permitted }
}

test('V1-75-A · all gestures for the edited turn, with authorization, provenance and service availability', () => {
  let checks = 0, sent = 0
  for (const draft of candidates()) for (const actor of readers()) for (const origin of ['client', 'passive', 'provider'] as const)
    for (const service of [false, true]) {
      const out = step(current, { kind: 'confirm', draft, actor, origin, service })
      if (out.effect === 'submit') {
        sent++
        assert.deepEqual({ draft, actor, origin, service }, { draft: b, actor: user, origin: 'client', service: true })
        assert.deepEqual(out.state.intent, out.sent)
        assert.equal(step(out.state, confirm).effect, 'stale')
      } else assert.equal(out.sent, undefined)
      checks++
    }
  assert.deepEqual([checks, sent], [36864, 1])
})

test('V1-75-A/C · interruption retires old audio and confirmation, missing ports preserve typed input', () => {
  assert.equal(stopped.effect, 'stop')
  assert.equal(step(stopped.state, { ...confirm, draft: a }).effect, 'stale')
  assert.equal(step(current, { ...confirm, draft: a }).effect, 'stale')
  assert.equal(step(current, { ...confirm, origin: 'provider' }).effect, 'denied')
  assert.equal(step(current, { scope, turn: 'T', version: 1, kind: 'sample' }).effect, 'stale')
  const ambiguous = { ...b, target: null }
  assert.equal(step({ ...current, draft: ambiguous }, { ...confirm, draft: ambiguous }).effect, 'ambiguous')
  const silent = step(current, { scope, turn: 'T', version: 2, kind: 'audioFailed' }).state
  const offline = step(silent, { ...confirm, service: false })
  assert.deepEqual([offline.effect, offline.state.phase], ['offline', 'editing'])
  const typed = step(offline.state, confirm)
  assert.deepEqual(typed.sent, attempt.sent)
  const recovered = step(typed.state, read(accepted))
  const reopened = step(recovered.state, read(accepted))
  assert.deepEqual(view(reopened.state, user), { transcript: 'T', text: 'approve', target: 'Elm', phase: 'accepted', command: 'C9' })
  assert.equal(step(reopened.state, confirm).sent, undefined)
  assert.equal(step(reopened.state, { scope, turn: 'T', version: 1, kind: 'sample' }).effect, 'stale')
})

test('V1-75-B · a timeout freezes the draft. No cross-account read, changed payload or visible winner may settle it', () => {
  const lost = step(attempt.state, read(null))
  assert.equal(lost.effect, 'pending')
  assert.equal(step(lost.state, confirm).effect, 'stale')
  assert.equal(step(lost.state, { kind: 'correct', actor: user, from: b, to: { ...b, version: 3 } }).effect, 'stale')
  const other = { ...user, account: 'two' } as const
  assert.equal(view(step(lost.state, read(accepted, other)).state, other), null)
  const visible = { ...accepted, matched: false } as const
  const weakMatch = visible.intent.draft.request === b.request && visible.intent.draft.revision === b.revision
  assert.equal(weakMatch, true)
  assert.equal(step(lost.state, read(visible)).state.receipt, null)
  assert.equal(view(step(lost.state, read(accepted)).state, other), null)
  let checks = 0, matched = 0
  const keys: readonly string[] = [accepted.intent.key, 'another']
  const owners = [...readers()].filter(reader => reader.permitted)
  for (const actor of readers()) for (const author of owners) for (const key of keys)
    for (const draft of candidates()) {
      const intent: Intent = { account: author.account, actor: author.actor, project: author.project, key, draft }
      const result = step(lost.state, read({ ...accepted, intent }, actor))
      assert.equal(result.sent, undefined)
      if (result.state.receipt) {
        matched++
        assert.deepEqual(actor, user)
        assert.deepEqual(intent, accepted.intent)
      }
      checks++
    }
  assert.deepEqual([checks, matched], [98304, 1])
})

// One BO-15 writer for R. Each call rechecks the independent grant, including
// retries. Voice checks the private frozen draft against the returned tuple.
type Submission = { intent: Intent, grant: Actor }
const executor: Actor = { ...user, actor: 'executor' }
function arbitrate(calls: readonly Submission[], revision: 3 | 4) {
  let winner: Extract<Reply, { kind: 'accepted' }> | undefined
  let writes = 0
  const results = calls.map(({ intent, grant }): Reply | null => {
    if (!allowed(intent, grant) || grant.project !== 'P1' || grant.account !== 'one' ||
        intent.draft.request !== 'R') return null
    if (intent.draft.revision !== revision) return { kind: 'conflict', intent }
    if (winner) {
      if (sameOwner(intent, winner.intent) && intent.key === winner.intent.key &&
          intent.draft.choice === winner.intent.draft.choice) return winner
      return { kind: 'conflict', intent }
    }
    writes++
    winner = { kind: 'accepted', intent, matched: true, command: intent.actor === 'user' ? 'C9' : 'C8' }
    return winner
  })
  return { results, writes }
}

test('V1-75-A/B · authorized competitor before or after voice, and a newer Request before commit', () => {
  const ours = attempt.sent!
  const rival: Intent = { ...ours, actor: 'executor', key: 'rival', draft: { ...b, choice: 'no', words: 'reject' } }
  for (const order of [[ours, rival], [rival, ours]]) {
    const calls = order.map(intent => ({ intent, grant: intent === ours ? user : executor }))
    const { results, writes } = arbitrate(calls, 3)
    assert.equal(writes, 1)
    assert.equal(results.filter(r => r?.kind === 'accepted').length, 1)
    assert.equal(step(attempt.state, read(results[order.indexOf(rival)])).state.receipt, null)
    const outcome = step(attempt.state, read(results[order.indexOf(ours)])).state
    assert.equal(outcome.phase, order[0] === ours ? 'accepted' : 'conflict')
    assert.deepEqual(outcome.intent?.draft, b)
  }
  const conflict = step(attempt.state, read(arbitrate([{ intent: ours, grant: user }], 4).results[0])).state
  assert.equal(conflict.phase, 'conflict')
  assert.equal(step(conflict, confirm).sent, undefined)
  const revised = { ...b, revision: 4, version: 3 } as const
  const reviewed = step(conflict, { actor: user, kind: 'correct', from: b, to: revised }).state
  const fresh = step(reviewed, { ...confirm, draft: revised })
  assert.equal(fresh.effect, 'submit')
  assert.notEqual(fresh.sent!.key, ours.key)
})

function audioOracle(reduce: typeof step) {
  let count = 0
  for (const { permitted, ...origin } of readers()) {
    if (!permitted) continue
    for (const kind of ['sample', 'interrupt', 'audioFailed'] as const)
      for (const turn of ['T', 'U'] as const) for (const version of [1, 2, 3] as const) {
        const event = { kind, turn, version, scope: origin }
        const out = reduce(first, event)
        const ours = origin.project === 'P1' && origin.actor === 'user' && origin.account === 'one' && turn === 'T' && version === 1
        if (!ours) assert.deepEqual(out, { state: first, effect: 'stale' }, 'foreign callback changed a turn')
        else {
          assert.equal(out.effect, kind === 'interrupt' ? 'stop' : kind === 'sample' ? 'sample' : 'none')
          assert.equal(out.state.audio, kind === 'sample')
        }
        count++
      }
  }
  assert.equal(count, 144)
}

test('V1-75-A/C · audio events carry session scope even when two accounts reuse a turn and version', () => {
  audioOracle(step)
  const turnOnly: typeof step = (s, e) => step(s, 'turn' in e ? { ...e, scope: s.owner } : e)
  assert.throws(() => audioOracle(turnOnly), /foreign callback changed a turn/)
})

function retryOracle(resolve: typeof arbitrate) {
  const ours = attempt.sent!
  const submit = { intent: ours, grant: user }
  const retry = { intent: { ...ours, draft: { ...b } }, grant: { ...user } }
  const replay = resolve([submit, retry], 3)
  assert.deepEqual(replay.results, [accepted, accepted], 'lost keyed receipt')
  assert.equal(replay.writes, 1, 'duplicate Command')
  for (const intent of [
    { ...ours, key: 'other' },
    { ...ours, draft: { ...b, choice: 'no' } as const },
    { ...ours, actor: 'executor' } as const,
  ]) {
    const submission = { intent, grant: intent.actor === 'user' ? user : executor }
    const race = resolve([submit, submission, retry], 3)
    assert.deepEqual(race.results, [accepted, { kind: 'conflict', intent }, accepted], 'a different operation recovered C9')
    assert.equal(race.writes, 1)
  }
  for (const foreign of [
    { intent: { ...ours, draft: { ...b, request: 'S' } as const }, grant: user },
    { intent: { ...ours, project: 'P2' } as const, grant: { ...user, project: 'P2' } as const },
    { intent: { ...ours, account: 'two' } as const, grant: { ...user, account: 'two' } as const },
    { intent: ours, grant: executor },
    { intent: ours, grant: { ...user, permitted: false } },
  ]) {
    const scoped = resolve([foreign, submit, foreign, retry], 3)
    assert.deepEqual(scoped.results, [null, accepted, null, accepted], 'foreign operation acquired the owner receipt')
    assert.equal(scoped.writes, 1)
  }
}

test('V1-75-B · the Request fixture returns the original receipt on an exact authorized retry', () => {
  retryOracle(arbitrate)
  const neverRetry: typeof arbitrate = (calls, revision) => arbitrate(calls.map((call, index) => ({
    ...call, intent: index ? { ...call.intent, key: 'other' } : call.intent,
  })), revision)
  const keyOnly: typeof arbitrate = (calls, revision) => arbitrate(calls.map(({ grant, intent }) =>
    ({ grant, intent: { ...intent, draft: { ...intent.draft, choice: 'yes' } } })), revision)
  const ignoreRevoke: typeof arbitrate = (calls, revision) => arbitrate(calls.map(({ grant, intent }) =>
    ({ intent, grant: { ...grant, permitted: true } })), revision)
  assert.throws(() => retryOracle(neverRetry), /lost keyed receipt/)
  assert.throws(() => retryOracle(keyOnly), /different operation recovered C9/)
  assert.throws(() => retryOracle(ignoreRevoke), /foreign operation acquired the owner receipt/)
})

function intentOracle(submit: typeof step) {
  const call = submit(current, confirm)
  assert.ok(call.sent)
  // The transport owns its argument and may mutate it after accepting it.
  call.sent.key = 'replacement'
  call.sent.account = 'two'
  call.sent.draft.target = 'Oak'
  call.sent.draft.words = 'reject'
  assert.deepEqual(call.state.intent, accepted.intent, 'transport rewrote the frozen submission')
  assert.deepEqual(view(call.state, user), { transcript: 'T', text: 'approve', target: 'Elm', phase: 'pending', command: null })
  assert.equal(step(call.state, read(accepted)).state.receipt, 'C9')
}

test('V1-75-B · a mutable transport receives no alias to the saved confirmation', () => {
  intentOracle(step)
  const shallow: typeof step = (s, e) => {
    const out = step(s, e)
    return out.sent && out.state.intent ? { ...out, sent: { ...out.state.intent } } : out
  }
  assert.throws(() => intentOracle(shallow), /transport rewrote the frozen submission/)
})

function discardOracle(reduce: typeof step) {
  for (const original of [first, stopped.state, current]) {
    const discard = { kind: 'discard', actor: user, draft: original.draft } as const
    assert.equal(reduce(original, { ...discard, actor: { ...user, permitted: false } }).state, original)
    const out = reduce(original, discard)
    assert.equal(out.effect, original.audio ? 'stop' : 'none')
    assert.equal(view(out.state, user), null, 'discard left a readable turn')
    assert.equal(out.state.audio, false)
    for (const service of [true, false]) for (const draft of [original.draft, original.draft === a ? b : a]) {
      const late = reduce(out.state, { ...confirm, service, draft })
      assert.deepEqual(late, { state: out.state, effect: 'stale' }, 'a delayed confirmation revived a discarded turn')
    }
    assert.equal(reduce(out.state, { kind: 'correct', from: a, to: b, actor: user }).effect, 'stale')
  }
  const pending = reduce(current, confirm).state
  const late = reduce(pending, { kind: 'discard', actor: user, draft: b })
  assert.deepEqual(late, { state: pending, effect: 'stale' }, 'discard erased an outstanding submission')
  assert.equal(reduce(late.state, read(accepted)).state.receipt, 'C9')
}

test('V1-75-A/B/C · discard retires unsubmitted edits. A sent decision still needs its own receipt.', () => {
  discardOracle(step)
  const revive: typeof step = (s, e) =>
    step(s.phase === 'discarded' && e.kind === 'confirm' ? { ...s, phase: 'editing' } : s, e)
  const forgetSubmission: typeof step = (s, e) =>
    step(s.phase === 'pending' && e.kind === 'discard' ? { ...s, phase: 'editing' } : s, e)
  assert.throws(() => discardOracle(revive), /a delayed confirmation revived/)
  assert.throws(() => discardOracle(forgetSubmission), /discard erased an outstanding submission/)
})
