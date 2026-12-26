// Coordinated dispatch. The caller is a scheduler or a peer following the same grant.
// Sources under docs/research/2026-12-15-aiur-v1-component-review/implementation/
//   launch/DISPATCH.md#automatic-pickup, integration/DESTINATIONS.md#recovery,
//   integration/COORDINATION.md#required-revisions-to-the-earlier-sketches.
// See docs/research/2026-12-25-component-proofs/README.md#findings, items 1 and 2.
import assert from 'node:assert/strict'
import { test } from 'node:test'

export const contract = {
  flow: 'Dispatch',
  scope: 'One ready ticket, two writer generations, one overlapping step, one host slot and one allowance reservation.',
  owners: {
    'V1-09-D': 'Read the current ticket, standing grant, holds and prerequisites.',
    'V1-29-B': 'Provide the committed queue revision.',
    'V1-30-D': 'Revalidate eligibility, queue revision and selected placement after preview.',
    'V1-03-A': 'Grant one exclusive writer. A repeated wake confers no authority.',
    'V1-03-B': 'Advance writer generation on transfer or replacement after expiry.',
    'V1-03-C': 'Fence protected writes and commit the receipt at the destination.',
    'V1-28-C': 'Reserve a host slot once per dispatch.',
    'V1-28-D': 'Retain the host slot until the last helper is known gone.',
    'V1-25-B': 'Reserve spend against all required windows.',
    'V1-25-D': 'Hold uncertain spend independently until settlement.',
    'V1-01-A': 'Save one scoped attempt before submission.',
    'V1-01-B': 'Check current authority at the provider effect.',
    'V1-01-C': 'Read the original receipt by bound key. Require its retry reason before replacing a non-start.',
    'V1-01-D': 'Recover after loss of the submitting host through independent authority.',
  },
  assumptions: [
    'A/1 names the first placement. B/2 names the successor. Each key binds ticket incarnation, step, route, inputs and generation.',
    'One attempt per generation. A fresh placement has its own grant and compatible route. Losing A leaves its provider reachable.',
    'Each effect serializes with its own authority changes. Authority time never retreats. No cross-service transaction is assumed.',
    'Lookup and cleanup have independent, current authority. Proven refusal excludes any late acceptance. An authenticated queued cancellation proves a retryable non-start.',
    'Fencing an unsent request proves no effect and prevents every delayed submission. Old receipts remain in history.',
  ],
  invariants: [
    'One submission per bound intent. A missing reply changes neither the admission nor its reservations.',
    'A transfer changes who can act. It cannot terminate an attempt, free a slot or settle a bill.',
    'Every reservation, launch and protected write requires current evidence at that effect.',
    'A status-only ProvenNonStart may confirm inactivity but cannot authorize a retry.',
  ],
  progress: 'After a retryable stop, a fresh grant and both resource confirmations allow an independent successor to run.',
  exclusions: [
    'One renewable hold, one other gate, no reinstatement after revocation. Only A can expire or lose its host.',
    'One retryable stop per attempt before its first protected write. No third generation, successful delivery, PR or merge.',
    'An unavailable first placement needs a fresh scheduler offer. No proof of storage, clocks, adapters, isolation, fairness or delivery.',
  ],
} as const

type Key = 'A/1' | 'B/2'
type State = Readonly<{
  writer: 'open' | Key | 'expired'
  origin: Key
  hold: 'clear' | 1 | 2 | 'released'
  gate: 'ready' | 'blocked' | 'stale' | 'revoked'
  lostA: boolean
  slot: boolean
  funds: boolean
  phase: 'offered' | 'claimed' | 'saved' | 'fenced' | 'unknown' | 'queued' | 'confirmed' | 'non-start' | 'refused' | 'denied' | 'stopped' | 'cancelled'
  // Provider state. Dispatch learns the outcome only by reading a matching receipt.
  remote: 'none' | 'in transit' | 'queued' | 'running' | 'refused' | 'denied' | 'stopped' | 'cancelled'
  cancelPending: boolean
  // Per-attempt effect counters for checking. A historical receipt never authorizes the next effect.
  sends: number
  starts: number
  writes: number
}>

export const initial: State = {
  writer: 'open', origin: 'A/1', hold: 'clear', gate: 'ready', lostA: false,
  slot: false, funds: false, phase: 'offered', remote: 'none', cancelPending: false, sends: 0, starts: 0, writes: 0,
}

const controls = [
  'hold', 'renew hold', 'release 1', 'release 2', 'block', 'invalidate', 'refresh', 'revoke', 'host lost',
] as const
const actions = [
  'claim', 'reserve slot', 'reserve funds', 'save', 'submit', 'queue', 'start', 'commit',
  'throttle', 'deny', 'exit', 'lookup', 'bare non-start', 'empty lookup', 'cancel requested', 'cancel confirmed',
  'expire', 'transfer', 'reclaim', 'replace', 'fence unsent', 'tree empty', 'usage final',
  ...controls,
] as const
type Action = typeof actions[number]

function run(...events: Action[]) {
  return events.reduce<State>((s, event) => step(s, event), initial)
}

const prepare = ['claim', 'reserve slot', 'reserve funds', 'save'] as const
const submitted = [...prepare, 'submit'] as const

test('both reservations require a present writer, a usable host and a fresh grant at the effect', () => {
  for (const change of ['hold', 'block', 'invalidate', 'revoke', 'expire', 'transfer', 'host lost'] as const) {
    const noSlot = run('claim', change)
    assert.equal(step(noSlot, 'reserve slot'), noSlot, change)
    const withSlot = run('claim', 'reserve slot', change)
    assert.equal(withSlot.slot, true)
    assert.equal(step(withSlot, 'reserve funds'), withSlot, change)
  }
  const released = run('claim', 'hold', 'reserve slot', 'release 1', 'reserve slot', 'reserve funds')
  assert.ok(released.slot && released.funds)
})

test('a live writer transfers once. Only expiry permits reclaim after host loss', () => {
  const active = run(...prepare)
  const lost = step(active, 'host lost')
  const next = step(active, 'transfer')
  assert.equal(next.writer, 'B/2')
  assert.equal(step(next, 'transfer'), next)
  assert.equal(step(lost, 'transfer'), lost)
  assert.equal(step(lost, 'reclaim'), lost)
  assert.equal(step(active, 'reclaim'), active)
  assert.equal(step(step(lost, 'expire'), 'reclaim').writer, 'B/2')
})

test('recheck current authority at submission, start and protected write', () => {
  for (const change of ['hold', 'block', 'invalidate', 'revoke', 'expire', 'transfer'] as const) {
    const saved = run(...prepare, change)
    assert.equal(step(saved, 'submit').remote, 'none', change)
    const queued = run(...submitted, 'queue', 'lookup', change)
    assert.equal(step(queued, 'start').remote, 'queued', change)
    const active = run(...submitted, 'start', 'lookup', change)
    assert.equal(step(active, 'commit').writes, 0, change)
  }
  assert.equal(run('hold', 'claim').writer, 'open')
  assert.equal(run(...submitted, 'claim', 'submit').sends, 1)
  assert.equal(run(...prepare, 'hold', 'renew hold', 'release 1', 'submit').sends, 0)
  assert.equal(run(...prepare, 'hold', 'block', 'release 1', 'submit').sends, 0)
  assert.equal(run(...prepare, 'invalidate', 'refresh', 'submit').remote, 'in transit')
})

test('refresh cannot undo revocation and a release must match the active hold', () => {
  for (const change of ['block', 'invalidate'] as const) {
    const revoked = run(...prepare, 'revoke', change, 'refresh', 'submit')
    assert.deepEqual([revoked.gate, revoked.sends], ['revoked', 0], 'lost revocation')
    assert.equal(run(...prepare, change, 'refresh', 'submit').sends, 1)
  }
  for (const early of ['release 1', 'release 2'] as const) {
    const later = run(...prepare, early, 'hold', 'submit')
    assert.deepEqual([later.hold, later.sends], [1, 0], 'early release suppressed the next hold')
  }
  const held = run(...prepare, 'hold', 'release 2', 'submit')
  assert.deepEqual([held.hold, held.sends], [1, 0], 'wrong hold released')
  assert.equal(step(step(held, 'release 1'), 'submit').sends, 1)
  assert.equal(run(...prepare, 'hold', 'renew hold', 'release 2', 'submit').sends, 1)
})

test('an independent reader recovers by the original key after host loss', () => {
  const unavailable = run('host lost', ...submitted, 'start', 'lookup', 'commit')
  assert.deepEqual([unavailable.writer, unavailable.starts, unavailable.writes], ['open', 0, 0])
  const lost = run(...submitted, 'queue', 'host lost', 'empty lookup', 'cancel requested')
  assert.equal(lost.phase, 'unknown')
  const queued = step(lost, 'lookup')
  assert.equal(queued.phase, 'queued')
  assert.equal(step(queued, 'submit'), queued)
  const started = step(step(queued, 'start'), 'lookup')
  assert.equal(started.phase, 'confirmed')
  assert.equal(started.origin, 'A/1')
  assert.equal(step(started, 'lookup', 'B/2'), started)
  assert.equal(run(...submitted, 'start', 'lookup', 'commit', 'commit').writes, 1)
})

test('ticket controls still apply to a successor reconciling a different attempt', () => {
  const transferred = run(...prepare, 'transfer')
  assert.deepEqual([transferred.writer, transferred.origin], ['B/2', 'A/1'])
  for (const control of ['revoke', 'hold', 'block', 'invalidate'] as const) {
    const restricted = step(transferred, control, 'B/2')
    const late = (['fence unsent', 'tree empty', 'usage final', 'replace', ...prepare.slice(1),
      'submit', 'start', 'lookup', 'commit'] as const)
      .reduce<State>((s, action) => step(s, action), restricted)
    assert.deepEqual([late.origin, late.starts, late.writes], ['A/1', 0, 0])
  }
})

test('the new writer must still reconcile the old launch and both holds', () => {
  const successor = run(...submitted, 'start', 'host lost', 'expire', 'reclaim')
  assert.equal(successor.writer, 'B/2')
  assert.equal(successor.origin, 'A/1')
  assert.equal(successor.phase, 'unknown')
  for (const event of ['submit', 'replace', 'tree empty', 'usage final', 'fence unsent'] as const) {
    assert.equal(step(successor, event), successor, event)
  }
  assert.equal(step(step(successor, 'lookup'), 'commit').writes, 0)
  const stopped = step(step(successor, 'exit'), 'lookup')
  assert.equal(stopped.phase, 'stopped')
  assert.equal(stopped.slot && stopped.funds, true)
  for (const [first, last] of [['tree empty', 'usage final'], ['usage final', 'tree empty']] as const) {
    const partial = step(stopped, first)
    assert.equal(step(partial, 'replace'), partial)
    const fresh = step(step(partial, last), 'replace')
    assert.equal(fresh.origin, 'B/2')
    const resumed = (['reserve slot', 'reserve funds', 'save', 'submit', 'start', 'lookup'] as const)
      .reduce<State>((s, action) => step(s, action), fresh)
    assert.equal(step(resumed, 'tree empty', 'A/1'), resumed)
    assert.equal(step(resumed, 'commit', 'A/1'), resumed)
    assert.equal(step(resumed, 'commit', 'B/2').writes, 1)
  }
})

test('cancelling an accepted job needs confirmation, reconciliation and both releases', () => {
  const queued = run(...submitted, 'queue', 'lookup', 'transfer')
  assert.equal(step(queued, 'throttle'), queued, 'already accepted')
  const pending = step(queued, 'cancel requested')
  for (const open of [queued, pending, step(pending, 'cancel confirmed')]) {
    assert.equal(open.phase, 'queued')
    for (const event of ['usage final', 'tree empty', 'replace'] as const) assert.equal(step(open, event), open)
  }
  assert.equal(step(pending, 'cancel confirmed', 'B/2'), pending)
  const cancelled = step(step(pending, 'cancel confirmed'), 'lookup')
  assert.equal(cancelled.phase, 'cancelled')
  assert.equal(cancelled.starts, 0)
  const empty = step(cancelled, 'tree empty')
  assert.equal(step(empty, 'replace'), empty)
  const fresh = step(step(empty, 'usage final'), 'replace')
  assert.equal(fresh.origin, 'B/2')
  assert.equal(step(fresh, 'cancel confirmed', 'A/1'), fresh)
  const race = run(...submitted, 'queue', 'cancel requested', 'start', 'cancel confirmed', 'lookup')
  assert.equal(race.phase, 'confirmed', 'a stale queued cancellation cannot settle a running job')
})

test('retry a proven throttle and respect a policy denial', () => {
  for (const response of ['throttle', 'deny'] as const) {
    const retry = run(...submitted, response, 'lookup', 'transfer', 'usage final', 'tree empty', 'replace')
    assert.equal(retry.origin, response === 'throttle' ? 'B/2' : 'A/1')
    assert.equal(retry.slot || retry.funds, false)
  }
  const abandoned = run(...prepare, 'transfer', 'fence unsent', 'tree empty', 'usage final', 'replace')
  assert.equal(abandoned.origin, 'B/2')
  assert.equal(step(abandoned, 'submit', 'A/1'), abandoned)
})

test('a status-only non-start never authorizes replacement, even after both releases', () => {
  for (const response of [['deny'], ['throttle'], ['queue', 'cancel requested', 'cancel confirmed']] as const) {
    const status = run(...submitted, ...response, 'bare non-start')
    assert.equal(status.slot && status.funds, true)
    const cold = structuredClone(run(...submitted, ...response, 'bare non-start', 'transfer', 'tree empty', 'usage final'))
    assert.equal(cold.slot || cold.funds, false)
    assert.equal(step(cold, 'replace').origin, 'A/1', 'missing retry reason')
    assert.equal(cold.phase, 'non-start')
    assert.equal(step(cold, 'lookup', 'B/2'), cold)
    const qualified = step(cold, 'lookup')
    assert.equal(step(qualified, 'bare non-start'), qualified, 'retain the qualified receipt')
    assert.equal(step(qualified, 'replace').origin, response[0] === 'deny' ? 'A/1' : 'B/2')
    assert.equal(violation(cold, step({ ...cold, phase: 'refused', remote: 'refused' }, 'replace')), 'no retry authority')
  }
})

/**
 * Apply one authenticated fact. Refresh clears non-hold constraints for this exact
 * intent under a fresh decision. A revoked grant needs new authorization outside this run.
 */
export function step(s: State, action: Action, key: Key = s.origin): State {
  // Ticket authority and host observations are independent of the attempt
  // whose receipt happens to be open. The key scopes only the operations below.
  switch (action) {
    case 'hold': return s.hold === 'clear' ? { ...s, hold: 1 } : s
    case 'renew hold': return s.hold === 1 ? { ...s, hold: 2 } : s
    case 'release 1': return s.hold === 1 ? { ...s, hold: 'released' } : s
    case 'release 2': return s.hold === 2 ? { ...s, hold: 'released' } : s
    case 'block': case 'invalidate':
      if (s.gate !== 'ready') return s
      return { ...s, gate: action === 'block' ? 'blocked' : 'stale' }
    case 'refresh': return s.gate === 'revoked' ? s : { ...s, gate: 'ready' }
    case 'revoke': return { ...s, gate: 'revoked' }
    case 'host lost': return { ...s, lostA: true }
  }
  if (key !== s.origin) return s
  const eligible = s.gate === 'ready' && (s.hold === 'clear' || s.hold === 'released')
  const allowed = s.writer === key && eligible
  const online = key !== 'A/1' || !s.lostA
  const waiting = s.remote === 'in transit' || s.remote === 'queued'
  const retryable = s.phase === 'fenced' || s.phase === 'refused' || s.phase === 'stopped' || s.phase === 'cancelled'
  const settled = retryable || s.phase === 'denied' || s.phase === 'non-start'
  switch (action) {
    case 'claim':
      return s.writer === 'open' && eligible && online ? { ...s, writer: key, phase: 'claimed' } : s
    case 'expire': return s.writer === 'A/1' ? { ...s, writer: 'expired' } : s
    case 'transfer': case 'reclaim':
      if (action === 'transfer' ? s.writer !== 'A/1' || s.lostA : s.writer !== 'expired') return s
      return eligible ? { ...s, writer: 'B/2' } : s
    case 'reserve slot': return allowed && online && s.phase === 'claimed' ? { ...s, slot: true } : s
    case 'reserve funds': return allowed && online && s.phase === 'claimed' && s.slot ? { ...s, funds: true } : s
    case 'save': return allowed && online && s.phase === 'claimed' && s.slot && s.funds ? { ...s, phase: 'saved' } : s
    case 'fence unsent':
      return s.phase === 'claimed' || s.phase === 'saved' ? { ...s, phase: 'fenced' } : s
    case 'submit':
      return allowed && online && s.phase === 'saved' ?
        { ...s, sends: s.sends + 1, remote: 'in transit', phase: 'unknown' } : s
    case 'queue': return s.remote === 'in transit' ? { ...s, remote: 'queued' } : s
    case 'start': return allowed && waiting ? { ...s, starts: s.starts + 1, remote: 'running', cancelPending: false } : s
    case 'throttle': return s.remote === 'in transit' ? { ...s, remote: 'refused', cancelPending: false } : s
    case 'deny': return waiting ? { ...s, remote: 'denied', cancelPending: false } : s
    case 'exit':
      return s.remote === 'running' && !s.writes ? { ...s, remote: 'stopped' } : s
    case 'empty lookup': return s
    case 'bare non-start':
      // BO-01 recoverAttempt strips nonStart when either access check permits status only.
      return !settled && ['refused', 'denied', 'cancelled'].includes(s.remote) ? { ...s, phase: 'non-start' } : s
    case 'cancel requested': return waiting ? { ...s, cancelPending: true } : s
    case 'cancel confirmed': return s.cancelPending && s.remote === 'queued'
      ? { ...s, remote: 'cancelled', cancelPending: false } : s
    case 'lookup':
      switch (s.remote) {
        case 'none': case 'in transit': return s
        case 'queued': return { ...s, phase: 'queued' }
        case 'running': return { ...s, phase: 'confirmed' }
        case 'denied': case 'refused': case 'cancelled': case 'stopped': return { ...s, phase: s.remote }
      }
    case 'tree empty': return settled ? { ...s, slot: false } : s
    case 'usage final': return settled ? { ...s, funds: false } : s
    case 'replace':
      if (s.writer !== 'B/2' || key !== 'A/1' || !eligible || s.slot || s.funds) return s
      if (!retryable || s.remote !== (s.phase === 'fenced' ? 'none' : s.phase)) return s
      return { ...s, origin: 'B/2', phase: 'claimed', remote: 'none', sends: 0, starts: 0 }
    case 'commit':
      // The live worker produces this write. Destination authority controls commit.
      return allowed && online && s.phase === 'confirmed' && s.remote === 'running' && !s.writes ?
        { ...s, writes: s.writes + 1 } : s
  }
}

// An edge checker uses the pre-effect facts and independent observations of
// calls and releases. No decision uses these assertions as an input.
function violation(before: State, next: State, action?: Action) {
  if (next.writes > next.starts || next.starts > next.sends || next.sends > 1) return 'duplicate or out of order'
  const gated = before.gate !== 'ready' || typeof before.hold === 'number'
  const lostWriter = before.writer !== before.origin || gated
  const offline = before.lostA && before.origin === 'A/1'
  if (action === 'transfer' && (before.writer !== 'A/1' || before.lostA || gated)) return 'unauthorized transfer'
  if (action === 'reclaim' && (before.writer !== 'expired' || gated)) return 'premature reclaim'
  if (next.slot && !before.slot || next.funds && !before.funds) {
    if (lostWriter || offline) return 'unauthorized reservation'
    if (before.phase !== 'claimed' || next.funds && !before.slot) return 'out of order reservation'
  }
  const changed = next.sends > before.sends || next.starts > before.starts || next.writes > before.writes
  if (changed && lostWriter) return 'lost authority'
  if (changed && (!before.slot || !before.funds)) return 'unfunded effect'
  if (next.sends > before.sends && (before.phase !== 'saved' || offline))
    return 'no live sender with saved intent'
  if (next.writes > before.writes && before.phase !== 'confirmed') return 'unconfirmed start'
  if (next.writes > before.writes && (before.remote !== 'running' || offline))
    return 'no live worker'
  if (next.remote === 'cancelled' && before.remote !== 'cancelled' &&
      (!before.cancelPending || before.remote !== 'queued')) return 'unconfirmed cancellation'
  // A remote exit may follow a correct confirmation. Check the observation
  // when it is first recorded, before any release can erase the old evidence.
  if (next.phase !== before.phase) {
    if (next.phase === 'confirmed' && (before.remote !== 'running' || next.starts !== 1)) return 'false confirmation'
    if (next.phase === 'fenced' && (before.remote !== 'none' || before.sends ||
        !['claimed', 'saved'].includes(before.phase))) return 'not an unsent intent'
    if (next.phase === 'non-start' && !['denied', 'refused', 'cancelled'].includes(before.remote))
      return 'unknown non-start'
    if (['queued', 'cancelled', 'stopped', 'refused', 'denied'].includes(next.phase) && before.remote !== next.phase)
      return 'wrong ' + next.phase + ' receipt'
  }

  if (before.origin !== next.origin) {
    if (before.writer !== next.origin || before.origin !== 'A/1' || gated || before.slot || before.funds)
      return 'invalid transfer'
    if (!['stopped', 'refused', 'cancelled', 'fenced'].includes(before.phase)) return 'no retry authority'
    if (before.remote !== (before.phase === 'fenced' ? 'none' : before.phase)) return 'missing retry evidence'
  }
  if (before.writer !== next.writer && before.writer !== 'open' &&
      (before.origin !== next.origin || before.slot !== next.slot || before.funds !== next.funds ||
       before.phase !== next.phase || before.remote !== next.remote)) return 'transfer changed execution'
  // Even positive remote knowledge outside a matching receipt is insufficient.
  if (['unknown', 'queued', 'confirmed'].includes(before.phase) &&
      (!next.funds || !next.slot || before.origin !== next.origin)) return 'premature release'
}

function explore(transition: typeof step) {
  const paths = new Map([[JSON.stringify(initial), { state: initial, via: [] as Action[] }]])
  const changed = new Set<Action>()
  let recoverable = 0
  for (const [id, { state, via }] of paths) {
    if (state.origin === 'A/1' && state.writer === 'B/2' && state.gate === 'ready' &&
        typeof state.hold === 'string' && ['refused', 'stopped', 'cancelled', 'fenced'].includes(state.phase)) {
      // Test existence of a recovery path, never a deadline or inevitable progress.
      const done = (['tree empty', 'usage final', 'replace', ...prepare.slice(1), 'submit', 'start', 'lookup', 'commit'] as const)
        .reduce<State>((s, action) => transition(s, action), state)
      assert.equal(done.origin, 'B/2')
      assert.equal(done.writes, 1)
      recoverable++
    }
    for (const event of actions) {
      const next = transition(state, event)
      const alternate = transition(state, event, state.origin === 'A/1' ? 'B/2' : 'A/1')
      if (controls.some(name => name === event)) assert.deepEqual(alternate, next)
      else assert.equal(alternate, state)
      if (next === state) continue
      const error = violation(state, next, event)
      if (error) assert.fail([...via, event, error].join(' → '))
      const key = JSON.stringify(next)
      if (id !== key) changed.add(event)
      if (!paths.has(key)) paths.set(key, { state: next, via: [...via, event] })
    }
  }
  // A permanently inert step or a missing recovery transition should fail too.
  assert.deepEqual(actions.filter(action => !changed.has(action)), ['empty lookup'])
  assert.ok(recoverable > 0)
  return { states: paths.size, recoverable }
}

test('all reachable states preserve authority and permit recovery under the stated conditions', t => {
  const { states, recoverable } = explore(step)
  t.diagnostic(`${states} states × ${actions.length} actions × 2 keys, ${recoverable} recoverable handoffs`)
})

// Use the real graph, alternate-key probes and recovery checks for every
// weaker rule. An unrelated rejection is not a successful negative control.
function detect(event: Action, reason: string, weaken: (s: State) => State | undefined) {
  assert.throws(() => explore((s, a, key = s.origin) => {
    const broken = a === event && key === s.origin ? weaken(s) : undefined
    return broken ?? step(s, a, key)
  }), (error: unknown) => error instanceof assert.AssertionError && error.message.endsWith(' → ' + reason), reason)
}

test('graph controls reject reservations and takeover without current authority', () => {
  for (const event of ['reserve slot', 'reserve funds'] as const) {
    detect(event, 'unauthorized reservation', s => {
      if (s.phase !== 'claimed' || event === 'reserve funds' && !s.slot) return
      return event === 'reserve slot' ? { ...s, slot: true } : { ...s, funds: true }
    })
  }
  detect('reserve funds', 'out of order reservation', s => s.phase === 'claimed' ? { ...s, funds: true } : undefined)
  detect('transfer', 'unauthorized transfer', s => s.writer === 'A/1' && s.lostA ? { ...s, writer: 'B/2' } : undefined)
  detect('transfer', 'unauthorized transfer', s => s.writer === 'B/2' ? { ...s, writer: 'B/2' } : undefined)
  detect('reclaim', 'premature reclaim', s => s.writer === 'A/1' ? { ...s, writer: 'B/2' } : undefined)
  detect('transfer', 'transfer changed execution', s => s.writer === 'A/1'
    ? { ...s, writer: 'B/2', phase: 'saved' } : undefined)
  detect('replace', 'invalid transfer', s => s.writer === 'B/2' && s.slot
    ? { ...s, origin: 'B/2', phase: 'claimed' } : undefined)
})

test('graph controls reject invented receipts, unfunded effects and early writes', () => {
  for (const receipt of ['refused', 'denied', 'stopped', 'cancelled', 'queued'] as const) {
    detect('lookup', 'wrong ' + receipt + ' receipt', s => s.remote === 'in transit'
      ? { ...s, phase: receipt } : undefined)
  }
  detect('lookup', 'false confirmation', s => s.remote === 'in transit' ? { ...s, phase: 'confirmed' } : undefined)
  detect('fence unsent', 'not an unsent intent', s => s.remote === 'in transit' ? { ...s, phase: 'fenced' } : undefined)
  detect('bare non-start', 'unknown non-start', s => s.remote === 'in transit' ? { ...s, phase: 'non-start' } : undefined)
  detect('cancel confirmed', 'unconfirmed cancellation', s => s.remote === 'queued'
    ? { ...s, remote: 'cancelled' } : undefined)
  for (const funded of [false, true]) {
    detect('submit', funded ? 'no live sender with saved intent' : 'unfunded effect', s =>
      s.phase === 'claimed' && s.funds === funded ? { ...s, phase: 'unknown', remote: 'in transit', sends: 1 } : undefined)
  }
  detect('commit', 'unconfirmed start', s => s.remote === 'running' ? { ...s, writes: 1 } : undefined)
})

test('weaker callers expose concrete violations under the same checker', () => {
  const checked = run(...prepare)
  const stale = step(checked, 'revoke')
  assert.equal(violation(stale, step(checked, 'submit')), 'lost authority')

  const ambiguous = run(...submitted, 'empty lookup')
  // Treating absence as a new admission permits the first request to arrive late.
  assert.equal(violation(ambiguous, step({ ...ambiguous, phase: 'saved' }, 'submit')), 'duplicate or out of order')
  assert.equal(violation(ambiguous, { ...ambiguous, slot: false }), 'premature release')
  const unreconciled = { ...ambiguous, phase: 'refused', writer: 'B/2', funds: false, slot: false } as const
  assert.equal(step(unreconciled, 'replace'), unreconciled)
  assert.equal(violation(unreconciled, step({ ...unreconciled, remote: 'refused' }, 'replace')), 'missing retry evidence')

  const original = run(...submitted, 'start', 'lookup')
  assert.equal(violation(step(original, 'transfer'), step(original, 'commit')), 'lost authority')
  for (const loss of ['exit', 'host lost'] as const) {
    const gone = step(original, loss)
    assert.equal(step(gone, 'commit'), gone)
    assert.equal(violation(gone, step(original, 'commit')), 'no live worker')
  }

  const denied = run(...submitted, 'deny', 'lookup', 'tree empty', 'usage final', 'transfer')
  assert.equal(violation(denied, step({ ...denied, phase: 'refused', remote: 'refused' }, 'replace')), 'no retry authority')
})
