// implementation/components/BO-79.md and additions/login-profiles/CONTRACT.md
// Parked drafts within BO-24. No login, launch or transfer runs here.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-79',
  scope: 'Two local Claude profiles, one source chat and one authorized request key. Decide which local action the Model Registry may offer.',
  assumptions: [
    'Trusted local status identifies effective login, physical folder, independent alias generations and any overriding route. Unknown evidence cannot match.',
    'A durable key binds one project, operation, source, destination, generations and approved context. The launcher serializes this key and persists intent before launch.',
    'At a paused start only the serialized launcher can certify an unused key. Missing or inconclusive readback is pending. A recorded intent survives process restart.',
    'Provider evidence binds replies and inactivity to this exact target session. Only the user can authorize a source close.',
  ],
  invariants: [
    'A launch uses the verified selection and one isolated child environment. A binding change invalidates even a reply from the old account.',
    'A known reply answers a replay without launching. A timeout never starts a second target. Resume the verified source only on proof of an unused paused request or target inactivity.',
    'A chat choice grants no artifact access, claim or spend. Missing artifact support has no bearing on sign-in or chat.',
  ],
  progress: 'A verified target reply permits a keep or close decision. Confirmed inactivity permits safe source recovery. Without either, retain the source.',
  exclusions: [
    'Account status, directory and process identity checks, key persistence, native trust, provider delivery and clean consumer packaging require adapter evidence.',
  ],
  tickets: {
    'V1-79-A': 'Adopt a verified second login only after consent. Reject an overlapping root, duplicate identity or stale status.',
    'V1-79-B': 'Resolve one profile and generation at launch. Remove overrides for default and pass a named root only to its child.',
    'V1-79-C': 'Pause one source, reconcile a lost reply by key, and close only that source on a separate decision.',
    'V1-79-D': 'Keep setup and chat usable without Artifact Bridge. Route only a separately approved request through the bridge.',
  },
} as const

type Profile = 'default' | 'second'
type Selection = Profile | 'current' | 'work' | 'other'
type Binding = { profile: Profile, generation: 0 | 1 }
type Request = { source: Binding, target: Binding }
type Receipt = Request & { session: 'matching' | 'different', key: 'same' | 'other' }
type Trust = {
  identity: 'verified' | 'stale' | 'duplicate' | 'override' | 'ambiguous' | 'sign-in-required'
  root: 'private' | 'overlap' | 'unsafe'
  permitted: boolean
}
const untrusted = [
  { root: 'overlap' }, { root: 'unsafe' }, { identity: 'stale' }, { identity: 'duplicate' },
  { identity: 'override' }, { identity: 'ambiguous' }, { identity: 'sign-in-required' }, { permitted: false },
] as const
const healthy: Trust = { identity: 'verified', root: 'private', permitted: true }
type Facts = {
  current: Profile | 'unknown'
  target: 'bound' | 'absent'
  candidate: 'previewed' | 'different'
  generation: Record<Profile, 0 | 1>
  profiles: Record<Profile, Trust>
  permitted: boolean
  bridge: boolean
}
const facts: Facts = {
  current: 'default', target: 'bound', candidate: 'previewed', generation: { default: 0, second: 0 },
  profiles: { default: healthy, second: healthy },
  permitted: true, bridge: false,
}
const withProfile = (profile: Profile, change: Partial<Trust>): Facts => ({
  ...facts, profiles: { ...facts.profiles, [profile]: { ...healthy, ...change } },
})
const request: Request = { source: { profile: 'default', generation: 0 }, target: { profile: 'second', generation: 0 } }
const receipt: Receipt = { ...request, session: 'matching', key: 'same' }

type Phase = 'paused' | 'waiting' | 'answered' | 'retained' | 'closed' | 'resumed'
type Action = 'start' | 'timeout' | 'reply' | 'keep' | 'close' | 'resume'
type Evidence = {
  facts: Facts
  launchGrant: boolean
  sameIntent: boolean
  sourceLive: boolean
  context: 'native-approved' | 'summary-approved' | 'denied'
  response: 'unused' | 'pending' | Receipt
  closeConsent: boolean
  targetInactive: boolean
}
type Result = { phase: Phase, effect: 'none' | 'launch' | 'lookup' | 'close-source' | 'resume-source' }
const approved: Evidence = {
  facts, launchGrant: true, sameIntent: true, sourceLive: true, context: 'summary-approved',
  closeConsent: false, targetInactive: false, response: 'unused',
}

const identical = (a: Binding, b: Binding) => a.profile === b.profile && a.generation === b.generation
function usable(f: Facts, profile: Profile) {
  const trust = f.profiles[profile]
  return f.permitted && trust.permitted && trust.root === 'private' && trust.identity === 'verified'
}
const live = (f: Facts, b: Binding) =>
  usable(f, b.profile) && (b.profile === 'default' || f.target === 'bound') && f.generation[b.profile] === b.generation

export function step(phase: Phase, intent: Request, action: Action, e: Evidence): Result {
  const stop: Result = { phase, effect: 'none' }
  const { facts: f, response: r } = e
  if (!e.sameIntent || !e.sourceLive || f.current !== intent.source.profile ||
      !live(f, intent.source) || intent.source.profile === intent.target.profile) return stop
  // Recovery depends on the source and the exact original operation. A failed
  // destination login says nothing about whether a worker is still running.
  if (action === 'resume') {
    const safe = phase === 'paused' ? r === 'unused'
      : (phase === 'waiting' || phase === 'answered' || phase === 'retained') && e.targetInactive
    return safe ? { phase: 'resumed', effect: 'resume-source' } : stop
  }
  if (!live(f, intent.target) || e.context === 'denied') return stop
  const answered = typeof r === 'object' && r.session === 'matching' && r.key === 'same' &&
    identical(r.source, intent.source) && identical(r.target, intent.target) && !e.targetInactive
  if (action === 'start' && (phase === 'paused' || phase === 'waiting')) {
    if (answered) return { phase: 'answered', effect: 'none' }
    if (phase === 'paused' && r === 'unused' && !e.targetInactive)
      return e.launchGrant ? { phase: 'waiting', effect: 'launch' } : stop
    return { phase: 'waiting', effect: 'lookup' }
  }
  if (phase === 'waiting' && action === 'timeout') return { phase, effect: 'lookup' }
  if (!answered) return stop
  if (phase === 'waiting' && action === 'reply') return { phase: 'answered', effect: 'none' }
  if (phase === 'answered' && action === 'keep') return { phase: 'retained', effect: 'none' }
  if (phase === 'answered' && action === 'close' && e.closeConsent) return { phase: 'closed', effect: 'close-source' }
  return stop
}

test('BO-79 · recover a lost reply by key before offering a separate close', () => {
  const start = step('paused', request, 'start', approved)
  assert.deepEqual(start, { phase: 'waiting', effect: 'launch' })
  const lost = step(start.phase, request, 'timeout', approved)
  assert.deepEqual(lost, { phase: 'waiting', effect: 'lookup' })
  const confirmed = { ...approved, response: receipt }
  const recovered = step(lost.phase, request, 'reply', confirmed)
  assert.deepEqual(recovered, { phase: 'answered', effect: 'none' })
  assert.equal(step(recovered.phase, request, 'close', confirmed).effect, 'none')
  assert.deepEqual(step(recovered.phase, request, 'close', { ...confirmed, closeConsent: true }),
    { phase: 'closed', effect: 'close-source' })
})

// The candidate binds this host, physical root and verified identity. An absent
// slot keeps its last generation so forgetting and re-adding invalidate previews.
type Setup = Pick<Facts, 'target' | 'candidate'> & { generation: 0 | 1 }
type Local =
  | { op: 'setup', approved?: Setup, unchanged: boolean }
  | { op: 'open', select: Selection, expected: Binding }
  | { op: 'sync', pair: Request, transferGrant: boolean }

// A decision precedes any child or bridge request. The bridge owns artifact checks.
export function decide(action: Local, f: Facts) {
  if (action.op === 'setup') {
    if (!usable(f, 'default') || !usable(f, 'second')) return 'refuse'
    const preview = action.approved
    if (!preview || preview.target !== f.target || preview.candidate !== f.candidate ||
        preview.generation !== f.generation.second) return 'refuse'
    return action.unchanged ? 'unchanged' : 'bind-second'
  }
  if (action.op === 'sync') {
    const { source, target } = action.pair
    return f.bridge && action.transferGrant && source.profile !== target.profile &&
      live(f, source) && live(f, target) ? 'route-to-bridge' : 'refuse'
  }
  const other = { default: 'second', second: 'default', unknown: 'unknown' } as const
  const choices = {
    current: f.current, default: 'default', second: 'second', work: 'second', other: other[f.current],
  } as const
  const chosen = choices[action.select]
  if (action.select === 'other' && (f.current === 'unknown' || !usable(f, f.current) || f.target === 'absent'))
    return 'refuse'
  if (chosen !== action.expected.profile || !live(f, action.expected)) return 'refuse'
  return chosen === 'default' ? 'child-without-override' : 'child-with-verified-root'
}

test('BO-79 · setup is idempotent, the selected child is isolated and artifact authority stays separate', () => {
  const setup = {
    op: 'setup', approved: { generation: 0, target: 'bound', candidate: 'previewed' }, unchanged: false,
  } as const
  assert.equal(decide(setup, facts), 'bind-second')
  assert.equal(decide({ ...setup, unchanged: true }, facts), 'unchanged')
  assert.equal(decide({ op: 'setup', unchanged: false }, facts), 'refuse')
  const open = { op: 'open', select: 'other', expected: request.target } as const
  const sync = { op: 'sync', pair: request, transferGrant: true } as const
  assert.equal(decide(open, facts), 'child-with-verified-root')
  assert.equal(decide({ ...open, select: 'work' }, facts), 'child-with-verified-root')
  assert.equal(decide({ ...open, select: 'current', expected: request.source }, facts), 'child-without-override')
  assert.equal(decide(open, { ...facts, current: 'unknown' }), 'refuse')
  const fromSecond = { ...open, expected: request.source }
  assert.equal(decide(fromSecond, { ...facts, current: 'second' }), 'child-without-override')
  assert.equal(decide(fromSecond, { ...facts, current: 'second', target: 'absent' }), 'refuse')
  assert.equal(decide(sync, facts), 'refuse')
  const connected = { ...facts, bridge: true }
  assert.equal(decide(sync, connected), 'route-to-bridge')
  assert.equal(decide({ ...sync, transferGrant: false }, connected), 'refuse')
  assert.equal(decide({ ...sync, pair: { ...request, target: request.source } }, connected), 'refuse')
  for (const change of untrusted) {
    for (const profile of ['default', 'second'] as const) {
      const unsafe = { ...withProfile(profile, change), bridge: true }
      for (const action of [setup, open, sync]) assert.equal(decide(action, unsafe), 'refuse')
    }
    const defaultOnly = { ...open, select: 'default', expected: request.source } as const
    assert.equal(decide(defaultOnly, withProfile('second', change)), 'child-without-override')
  }
})

test('BO-79 · exhaust six phases, six actions, seven authority bits and four receipt states', () => {
  const phases = ['paused', 'waiting', 'answered', 'retained', 'closed', 'resumed'] as const
  const actions = ['start', 'timeout', 'reply', 'keep', 'close', 'resume'] as const
  // Bits low to high: changed key, lost source, rebound source, rebound target,
  // no context approval, no close consent, inactive target.
  const responses = ['unused', 'pending', { ...receipt, key: 'other' }, receipt] as const
  const transitions: [Phase, Action, number, Phase, Result['effect']][] = [
    ['waiting', 'timeout', 0b0011111, 'waiting', 'lookup'],
    ['waiting', 'reply', 0b1011111, 'answered', 'none'],
    ['answered', 'keep', 0b1011111, 'retained', 'none'],
    ['answered', 'close', 0b1111111, 'closed', 'close-source'],
  ]
  let n = 0
  for (let mask = 0; mask < 128; mask++) for (const [index, response] of responses.entries()) {
    const e: Evidence = {
      ...approved,
      sameIntent: !(mask & 1),
      sourceLive: !(mask & 2),
      facts: { ...facts, generation: { default: mask & 4 ? 1 : 0, second: mask & 8 ? 1 : 0 } },
      context: mask & 16 ? 'denied' : 'native-approved',
      response, closeConsent: !(mask & 32), targetInactive: Boolean(mask & 64),
    }
    for (const phase of phases) for (const action of actions) {
      const rule = transitions.find(([from, on, forbidden]) => from === phase && on === action &&
        !(mask & forbidden) && (on === 'timeout' || index === 3))
      const pausedUnused = phase === 'paused' && index === 0
      const retired = ['waiting', 'answered', 'retained'].includes(phase) && (mask & 64)
      const resume = action === 'resume' && !(mask & 7) && (pausedUnused || retired)
      let expected: Result = resume ? { phase: 'resumed', effect: 'resume-source' }
        : rule ? { phase: rule[3], effect: rule[4] } : { phase, effect: 'none' }
      if (action === 'start' && ['paused', 'waiting'].includes(phase) && !(mask & 0b0011111)) {
        // Absent authority evidence after a recorded intent never permits relaunch.
        const lookup = { phase: 'waiting', effect: 'lookup' } as const
        const outcomes: Result[] = [
          phase === 'paused' ? { phase: 'waiting', effect: 'launch' } : lookup,
          lookup, lookup, { phase: 'answered', effect: 'none' },
        ]
        expected = mask & 64 ? lookup : outcomes[index]
      }
      assert.deepEqual(step(phase, request, action, e), expected)
      n++
    }
  }
  assert.equal(n, 18_432)
})

test('BO-79 · negative control: alias matching accepts a reply after the destination was rebound', () => {
  const changed: Facts = { ...facts, bridge: true, generation: { default: 0, second: 1 } }
  const stale = { ...approved, facts: changed, response: receipt, closeConsent: true }
  const checkReply = (advance: typeof step) =>
    assert.equal(advance('waiting', request, 'reply', stale).phase, 'waiting', 'Rebound reply must be ignored')
  checkReply(step)
  const aliasOnly: typeof step = (phase, intent, action, e) =>
    step(phase, intent, action, { ...e, facts: { ...e.facts, generation: facts.generation } })
  assert.throws(() => checkReply(aliasOnly), { code: 'ERR_ASSERTION', message: /Rebound reply/ })
  assert.equal(step('answered', request, 'close', stale).effect, 'none')
  const checkOpen = (choose: typeof decide) =>
    assert.equal(choose({ op: 'open', select: 'work', expected: request.target }, changed), 'refuse', 'Pin the selected generation')
  checkOpen(decide)
  const ignoreChange: typeof decide = (action, f) => decide(action, { ...f, generation: facts.generation })
  assert.throws(() => checkOpen(ignoreChange), { code: 'ERR_ASSERTION', message: /Pin the selected generation/ })
  assert.equal(decide({ op: 'sync', pair: request, transferGrant: true }, changed), 'refuse')
  assert.equal(step('waiting', request, 'resume', stale).effect, 'none')
  assert.equal(step('waiting', request, 'resume', { ...stale, targetInactive: true }).effect, 'resume-source')
})

test('BO-79 · a reply for another source, session or target generation cannot acknowledge this work', () => {
  const valid = { ...approved, closeConsent: true }
  for (const response of [
    { ...receipt, source: request.target },
    { ...receipt, session: 'different' },
    { ...receipt, target: { ...request.target, generation: 1 } },
  ] as const) {
    assert.equal(step('waiting', request, 'reply', { ...valid, response }).phase, 'waiting')
    assert.equal(step('answered', request, 'close', { ...valid, response }).effect, 'none')
  }
  assert.equal(step('waiting', request, 'reply', valid).phase, 'waiting')
  assert.equal(step('paused', request, 'start', { ...approved, context: 'denied' }).effect, 'none')
})

test('BO-79 · an accepted preview cannot overwrite a rebound or retired alias', () => {
  const adoption = {
    op: 'setup', approved: { generation: 0, target: 'bound', candidate: 'previewed' }, unchanged: false,
  } as const
  const rebound: Facts = { ...facts, generation: { default: 0, second: 1 } }
  const forgotten = { ...rebound, target: 'absent' } as const
  assert.equal(decide(adoption, facts), 'bind-second')
  assert.equal(decide(adoption, rebound), 'refuse')
  assert.equal(decide(adoption, { ...facts, candidate: 'different' }), 'refuse')
  assert.equal(decide(adoption, forgotten), 'refuse')
  const add = { ...adoption, approved: { ...adoption.approved, target: 'absent' } } as const
  assert.equal(decide(add, { ...facts, target: 'absent' }), 'bind-second')
  assert.equal(decide(add, facts), 'refuse')
  assert.equal(decide(add, forgotten), 'refuse')
  assert.equal(decide({ ...add, approved: { ...add.approved, generation: 1 } }, forgotten), 'bind-second')
})

test('BO-79 · replay from a paused source must settle the original operation before any launch', () => {
  assert.deepEqual(step('paused', request, 'start', { ...approved, response: receipt }), {
    phase: 'answered', effect: 'none',
  })
  for (const response of ['pending', { ...receipt, key: 'other' }, { ...receipt, session: 'different' }] as const) {
    const recovered = step('paused', request, 'start', { ...approved, response })
    assert.deepEqual(recovered, { phase: 'waiting', effect: 'lookup' })
    assert.deepEqual(step(recovered.phase, request, 'reply', { ...approved, response: receipt }), {
      phase: 'answered', effect: 'none',
    })
  }
  const retired = step('paused', request, 'start', { ...approved, targetInactive: true, response: receipt })
  assert.equal(retired.effect, 'lookup')
  assert.equal(step('paused', request, 'start', { ...approved, sameIntent: false, response: receipt }).effect, 'none')
})

test('BO-79 · a healthy source can resume after refusal or failed target sign-in, never after an uncertain launch', () => {
  const denied = { ...approved, context: 'denied' } as const
  const failed = { ...approved, facts: withProfile('second', { identity: 'sign-in-required' }) }
  const check = (advance: typeof step) => {
    for (const e of [denied, failed, { ...approved, launchGrant: false }]) {
      assert.equal(advance('paused', request, 'start', e).effect, 'none')
      assert.equal(advance('paused', request, 'resume', e).effect, 'resume-source')
      for (const response of ['pending', receipt] as const)
        assert.equal(advance('paused', request, 'resume', { ...e, response }).effect, 'none')
      const pending = { ...e, response: 'pending' } as const
      assert.equal(advance('waiting', request, 'resume', pending).effect, 'none', 'Lost receipt cannot authorize resume')
      assert.equal(advance('waiting', request, 'resume', { ...pending, targetInactive: true }).effect, 'resume-source')
    }
  }
  check(step)
  const assumeDead: typeof step = (phase, intent, action, e) => step(phase, intent, action,
    action === 'resume' && e.response === 'pending' ? { ...e, targetInactive: true } : e)
  assert.throws(() => check(assumeDead), { code: 'ERR_ASSERTION', message: /Lost receipt/ })
})

test('BO-79 · start, close and source recovery independently require the live source and its authority', () => {
  const closing: Evidence = { ...approved, closeConsent: true, response: receipt }
  const resume = { ...approved, targetInactive: true }
  const all = (facts: Facts, intent = request, change: Partial<Evidence> = {}) => {
    assert.equal(step('paused', intent, 'start', { ...approved, facts, ...change }).effect, 'none')
    assert.equal(step('answered', intent, 'close', { ...closing, facts, ...change }).effect, 'none')
    assert.equal(step('waiting', intent, 'resume', { ...resume, facts, ...change }).effect, 'none')
  }
  for (const change of untrusted) {
    all(withProfile('default', change))
    const unfitTarget = withProfile('second', change)
    assert.equal(step('paused', request, 'start', { ...approved, facts: unfitTarget }).effect, 'none')
    assert.equal(step('answered', request, 'close', { ...closing, facts: unfitTarget }).effect, 'none')
    assert.equal(step('waiting', request, 'resume', { ...resume, facts: unfitTarget }).effect, 'resume-source')
  }
  for (const current of ['unknown', 'second'] as const) all({ ...facts, current })
  all(facts, { ...request, target: request.source })
  all(facts, request, { sameIntent: false })
  all(facts, request, { sourceLive: false })
  all({ ...facts, permitted: false })
  assert.equal(step('answered', request, 'close', { ...closing, closeConsent: false }).effect, 'none')
})
