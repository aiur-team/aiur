// A worker has prepared a clip. Wiring it needs a tested event from a peer.
// Sources under docs/research/2026-12-15-aiur-v1-component-review/implementation/
//   integration/WAIT-EVIDENCE.md#two-failures-to-keep-as-regression-cases (#2556, #8848)
//   integration/HANDOFFS.md#a-wait-that-outlives-its-caller and launch/PROGRESS.md#wait-for-a-commit
//   docs/research/2026-12-23-coordination-overhead/SYNTHESIS.md#findings-and-checks
// wait-orders.mjs compares ways to observe a change. Here the check continues
// past observation, through admission, recovery and use of the exact input.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  flow: 'Resume',
  scope: 'One private direction, one dependent step and two possible continuation hosts. The exhaustive graph fixes one producer revision. Named traces also cover a second revision and delayed reads of the first.',
  owners: {
    'V1-19-B': 'Save the step, condition, output references, deadline and original attempt before detaching.',
    'V1-20-B': 'Identify a durable observer and an authorized route to the intended producer.',
    'V1-50-C': 'Bind a read to the original direction and receiving turn. A transport receipt proves less.',
    'V1-16-C': 'Signal a gap on replay. Notifications may disappear with the host.',
    'V1-17-B': 'Provide complete, current evidence for the bound origin before advancing its checkpoint.',
    'V1-18-B': 'Coalesce requests to reconsider a saved wait. Renewal requires no model turn.',
    'V1-18-C': 'Race listeners against the same continuation, independent of their event IDs.',
    'V1-09-B': 'Recover the right generation and retain independent holds and prerequisites.',
    'V1-26-C': 'Require the exact restored clip. Never discard its only recoverable copy.',
    'V1-03-C': 'Fence the continuation and protected use at their destinations.',
    'V1-01-C': 'Recover a lost start reply on the original key. Require an independent result.',
    'V1-35-A': 'Keep one overdue incident per unresolved obligation. A deadline grants no retry.',
  },
  assumptions: [
    'The saved wait binds project, consumer generation, step, wait revision, producer generation, ref, milestone and clip digest. Its deadline does not change on restart.',
    'Only a sweep or a bound admission or result check reads an authenticated source head. Saving a condition or receiving a notification says nothing about the head. A rewrite advances the revision even if the bytes later match.',
    'Each authorized effect serializes with live authority. Dispatch.mts covers the original attempt, reservation and fencing protocol. One start here means one committed handoff to that protocol.',
    'The host authenticates receipts, consuming turns, overdue times and actual integration checks. An independent observer can reconcile prior effects without a new work grant.',
  ],
  invariants: [
    'A chat receipt, approval to send, wake, timeout or subscription cannot release a step. A new source is checked even if the prior one passed.',
    'No automatic detach without a durable path and recoverable output. A gap holds the cursor and retains the highest authenticated revision.',
    'At most one start for this wait. Only its original verified result under current authority can establish use. The clip survives a failed check.',
  ],
  progress: 'With a saved wait, an eventually complete authorized sweep, stable matching inputs, a stopped prior attempt, current grants and fair delivery of positive receipts, one continuation can verify use. Otherwise report the gap or stay parked.',
  exclusions: [
    'The independent preparation is complete. One direction and one submission. New attempts after a proven failure, cycle resolution, storage, provider ordering, deadlines and destination fencing require separate evidence.',
    'The result is historical. Replacing an input after use needs a fresh check. No publication, measured savings, timer installation, liveness under partition, ticket closure or release.',
  ],
} as const

type Rev = 1 | 2
type Host = 'east' | 'west'
// Each direction binds the subject, version, account and intended attempt.
// A route change does not create a second direction after an uncertain send.
type Target = 'native/7' | 'bridge/7'
type Address = Target | 'native/8' | 'public'
type Wait = 'clip/3' | 'clip/4' | 'other project'
// Work Claims admits one (wait, rev). The selected host is pinned in its receipt.
type Attempt = { wait: Wait, host: Host, rev: Rev }
type Live = Readonly<{
  wait: Wait
  read: boolean, durable: boolean, maySend: boolean, muted: boolean, destination: Address
  attention: 'off' | 'queued' | 'immediate'
  rev: Rev, complete: boolean, input: 'draft' | 'open' | 'tested' | 'merged and tested'
  clip: 'verified' | 'partial' | 'changed' | 'local only' | 'denied'
  prior: 'stopped' | 'running' | 'unknown'
  permit: boolean, held: boolean, otherNeeds: boolean, claim: boolean, budget: boolean, capacity: boolean
}>
type State = Readonly<{
  subscribed: boolean, saved: boolean, due: boolean, cursor: 0 | Rev, highest: 0 | Rev, tested: boolean
  sent?: { to: Target, status: 'unknown' | 'queued' | 'read' }
  overdue: boolean, unread: boolean
  attempt?: Attempt & { phase: 'unknown' | 'running' | 'verified' }
}>
type Action =
  | 'send' | 'watch' | 'save' | 'restart' | 'renew' | 'hook' | 'timer' | 'sweep' | 'gap'
  | 'overdue' | 'unread' | 'lookup'
  | { op: 'queued' | 'read', to: Address, late?: boolean }
  | ({ op: 'admit' | 'started' | 'fixture' | 'integrated' } & Attempt)
type Output = {
  state: State
  effect: 'none' | 'send' | 'manual' | 'incident' | 'start' | 'lookup' | 'verified'
  key?: Attempt
}

const initial: State = { subscribed: false, saved: false, due: false, cursor: 0, highest: 0, tested: false, overdue: false, unread: false }
const good: Live = {
  wait: 'clip/3', read: true, durable: true, maySend: true, muted: false, destination: 'native/7',
  attention: 'immediate', rev: 1, complete: true, input: 'tested', clip: 'verified', prior: 'stopped',
  permit: true, held: false, otherNeeds: true, claim: true, budget: true, capacity: true,
}
const east = { wait: 'clip/3', host: 'east', rev: 1 } as const
const west = { wait: 'clip/3', host: 'west', rev: 1 } as const
const admit = { op: 'admit', ...east } as const
const started = { op: 'started', ...east } as const
const proof = { op: 'integrated', ...east } as const
const run = (s: State, ...sequence: Action[]) => sequence.reduce<State>((p, a) => step(p, a, good).state, s)

test('a private instruction is not an input. Only the original receiving turn can prove a read', () => {
  const bridge = step(initial, 'send', { ...good, destination: 'bridge/7' }).state
  assert.equal(run(bridge, { op: 'read', to: 'native/7' }).sent?.status, 'unknown')
  assert.equal(run(bridge, { op: 'read', to: 'bridge/7' }).sent?.status, 'read')
  for (const drift of [{ muted: true }, { maySend: false }, { destination: 'public' }, { destination: 'native/8' }] as const)
    assert.equal(step(initial, 'send', { ...good, ...drift }).effect, 'none')
  const post = step(initial, 'send', good)
  assert.equal(post.effect, 'send')
  const disconnected = run(post.state, 'restart')
  assert.equal(step(disconnected, 'send', { ...good, destination: 'bridge/7' }).effect, 'none')
  const queued = run(disconnected, { op: 'queued', to: 'native/7' })
  assert.equal(queued.sent?.status, 'queued')
  assert.equal(run(queued, { op: 'read', to: 'native/8' }).sent?.status, 'queued')
  const lateFirst = step(queued, { op: 'read', to: 'native/7', late: true }, good)
  assert.equal(lateFirst.effect, 'incident')
  assert.equal(step(lateFirst.state, 'unread', good).effect, 'none')
  const missed = step(queued, 'unread', good)
  assert.equal(missed.effect, 'incident')
  assert.equal(step(missed.state, 'unread', good).effect, 'none')
  const late = run(missed.state, { op: 'read', to: 'native/7' }, { op: 'queued', to: 'native/7' })
  assert.deepEqual([late.sent?.status, late.unread], ['read', true])
  const blocked = step(run(late, 'save'), 'sweep', { ...good, input: 'open' }).state
  assert.equal(step(blocked, admit, good).effect, 'none')
})

test('event before save, lost host, incomplete page, silent producer and two replacement observers', () => {
  const watching = run(initial, 'watch')
  assert.equal(step(watching, 'save', { ...good, durable: false }).effect, 'manual')
  const cold = run(watching, 'hook', 'save', 'restart', 'renew', 'timer')
  assert.deepEqual([cold.subscribed, cold.saved, cold.due], [false, true, true])
  assert.equal(step(cold, 'timer', { ...good, durable: false }).effect, 'manual')
  const quiet = { ...good, muted: true, attention: 'off', input: 'merged and tested' } as const
  const gap = step(cold, 'sweep', { ...quiet, complete: false }).state
  assert.equal(gap.cursor, 0)
  assert.equal(step(gap, admit, quiet).effect, 'none')
  const eligible = step(gap, 'sweep', quiet).state
  assert.equal(step(eligible, admit, { ...quiet, prior: 'unknown' }).effect, 'none')
  const issued = step(eligible, admit, quiet)
  assert.equal(issued.effect, 'start')
  const again = run(issued.state, 'restart', 'timer', 'hook', 'renew')
  assert.equal(step(again, { op: 'admit', ...west }, quiet).effect, 'none')
  assert.deepEqual(step(again, 'lookup', quiet).key, east)
  const foreign = step(again, { op: 'started', ...west }, quiet)
  assert.equal(foreign.state.attempt?.phase, 'unknown')
  const active = step(again, started, quiet).state
  assert.equal(active.attempt?.phase, 'running')
  assert.equal(step(active, { op: 'fixture', ...east }, quiet).effect, 'none')
  assert.equal(step(active, proof, quiet).effect, 'none') // A lost host needs a new complete read.
  const fresh = step(active, 'sweep', quiet).state
  for (const wait of ['clip/4', 'other project'] as const)
    assert.equal(step(fresh, { ...proof, wait }, quiet).effect, 'none')
  assert.equal(step(fresh, { op: 'fixture', ...east }, quiet).effect, 'none')
  const used = step(fresh, proof, quiet)
  assert.equal(used.effect, 'verified')
  assert.equal(step(used.state, proof, quiet).effect, 'none')
})

/** Apply one signal to the durable wait using the authority and source evidence visible at that boundary. */
export function step(s: State, action: Action, f: Live): Output {
  const same: Output = { state: s, effect: 'none' }
  const keep = (delta: Partial<State>): Output => ({ state: { ...s, ...delta }, effect: 'none' })
  const prior = s.attempt
  if (action === 'restart') return keep({ subscribed: false, due: s.saved && prior?.phase !== 'verified' })
  if (f.wait !== 'clip/3' || !f.read) return same

  // Reconcile independently of mute or loss of permission to start new work.
  if (typeof action === 'object' && 'to' in action) {
    const sent = s.sent
    if (!sent || sent.to !== action.to || sent.status === 'read') return same
    if (action.op === 'read' && action.late && !s.unread)
      return { state: { ...s, sent: { ...sent, status: 'read' }, unread: true }, effect: 'incident' }
    return keep({ sent: { ...sent, status: action.op } })
  }
  if (action === 'unread') return s.sent && s.sent.status !== 'read' && !s.unread
    ? { state: { ...s, unread: true }, effect: 'incident' } : same
  if (action === 'send') {
    if (s.saved || s.sent || !f.maySend || f.muted ||
        f.destination === 'public' || f.destination === 'native/8') return same
    return { state: { ...s, sent: { to: f.destination, status: 'unknown' } }, effect: 'send' }
  }
  if (prior?.phase === 'verified') return same
  if (action === 'watch') return keep({ subscribed: true })
  const recoverable = f.durable && f.clip === 'verified'
  if (action === 'save') {
    if (s.saved) return same
    if (!recoverable) return { ...same, effect: 'manual' }
    return keep({ saved: true, due: true })
  }
  if (!s.saved || action === 'renew') return same
  if (action === 'overdue') return s.overdue ? same : { state: { ...s, overdue: true }, effect: 'incident' }
  if (action === 'hook') return s.subscribed ? keep({ due: true }) : same
  if (action === 'timer' && !recoverable) return { state: { ...s, due: true }, effect: 'manual' }
  if (action === 'timer' || action === 'gap') return keep({ due: true })
  // A trusted new head may arrive before the rest of the page. Remember
  // the floor privately, without acknowledging the incomplete checkpoint.
  const pending: State = { ...s, due: true, highest: f.rev > s.highest ? f.rev : s.highest }
  if (action === 'sweep') {
    if (f.rev < s.highest) return same
    if (!recoverable) return { state: pending, effect: 'manual' }
    if (!f.complete) return { state: pending, effect: 'none' }
    const tested = f.input === 'tested' || f.input === 'merged and tested'
    return keep({ cursor: f.rev, highest: f.rev, due: false, tested })
  }
  if (action === 'lookup') return prior?.phase === 'unknown'
    ? { state: s, effect: 'lookup', key: { wait: prior.wait, host: prior.host, rev: prior.rev } } : same

  if (action.wait !== f.wait) return same
  const bound = prior && prior.host === action.host && prior.rev === action.rev
  if (action.op === 'started') return bound && prior.phase === 'unknown'
    ? keep({ attempt: { ...prior, phase: 'running' } }) : same

  // The cursor alone is insufficient. Read the actual input and recheck grants
  // both when committing the handoff and when accepting the integrated result.
  if (action.op === 'admit' ? !!prior : action.op !== 'integrated' || !bound || prior.phase !== 'running') return same
  if (!recoverable) return { state: pending, effect: 'manual' }
  if (f.rev > s.highest || !f.complete) return { state: pending, effect: 'none' }
  if (f.rev !== action.rev || s.cursor !== f.rev || s.due || !s.tested ||
      (f.input !== 'tested' && f.input !== 'merged and tested') ||
      f.prior !== 'stopped' || !f.permit || f.held || !f.otherNeeds || !f.claim || !f.budget || !f.capacity) return same
  if (action.op === 'admit') {
    const key = { wait: action.wait, host: action.host, rev: action.rev }
    return { state: { ...s, attempt: { ...key, phase: 'unknown' } }, effect: 'start', key }
  }
  return { state: { ...s, attempt: { wait: action.wait, host: action.host, rev: action.rev, phase: 'verified' } }, effect: 'verified' }
}

test('a forced replacement keeps preparation but invalidates the old handoff', () => {
  const ready = run(initial, 'save', 'sweep')
  const active = run(ready, admit, started)
  const next = { ...good, rev: 2 } as const
  const now = { ...admit, rev: 2 } as const
  const partial = step(ready, 'sweep', { ...next, complete: false }).state
  assert.equal(partial.cursor, 1)
  assert.equal(step(partial, admit, good).effect, 'none')
  const delayed = run(partial, 'restart', 'sweep')
  assert.equal(delayed.due, true, 'a delayed page cannot cover the newer gap')
  assert.equal(step(delayed, admit, good).effect, 'none')
  const missing = step(partial, 'sweep', { ...next, input: 'draft' }).state
  assert.equal(missing.cursor, 2)
  assert.equal(step(missing, 'sweep', good).state, missing)
  assert.equal(step(missing, now, next).effect, 'none')
  const current = step(missing, 'sweep', next).state
  assert.equal(step(current, admit, next).effect, 'none')
  assert.equal(step(current, now, next).effect, 'start')
  // After a submission the old attempt remains accountable even when the
  // branch changes. Neither the new check nor the old result can wire it.
  const moved = step(active, 'sweep', next).state
  assert.equal(step(moved, now, next).effect, 'none')
  assert.equal(step(moved, proof, next).effect, 'none')
  assert.equal(step(moved, { ...proof, rev: 2 }, next).effect, 'none')
})

function recoverClip(transition: typeof step) {
  const ready = run(initial, 'save', 'sweep')
  const active = run(ready, admit, started)
  for (const clip of ['partial', 'changed', 'local only', 'denied'] as const) {
    const lost = { ...good, clip }
    const refused = transition(initial, 'save', lost)
    assert.equal(refused.effect, 'manual', 'unsafe automatic park')
    assert.equal(refused.state.saved, false)
    for (const [s, event] of [[ready, 'timer'], [ready, 'sweep'], [ready, admit], [active, proof]] as const) {
      const manual = transition(s, event, lost)
      assert.equal(manual.effect, 'manual', 'unobservable missing clip')
      assert.deepEqual([manual.state.saved, manual.state.due, manual.state.attempt], [true, true, s.attempt])
      const action = s.attempt ? proof : admit
      assert.equal(transition(manual.state, action, good).effect, 'none')
      const restored = transition(manual.state, 'sweep', good).state
      assert.equal(transition(restored, action, good).effect, s.attempt ? 'verified' : 'start')
    }
  }
}

test('an inaccessible output needs explicit recovery, even if the wait survived', () => {
  recoverClip(step)
  assert.throws(() => recoverClip((s, a, f) => step(s, a, a === 'save' ? { ...f, clip: 'verified' } : f)),
    /unsafe automatic park/)
  assert.throws(() => recoverClip((s, a, f) => step(s, a, a === admit ? { ...f, clip: 'verified' } : f)),
    /unobservable missing clip/)
})

function gates(transition: typeof step) {
  const ready = run(initial, 'save', 'sweep')
  const active = run(ready, admit, started)
  // Each bit introduces an independently disqualifying change after preview.
  // No held or changed input may be rescued by a second, unrelated change.
  for (let mask = 0; mask < 16_384; mask++) {
    const live: Live = {
      ...good, wait: mask & 1 ? 'clip/4' : 'clip/3', read: !(mask & 2), durable: !(mask & 4),
      rev: mask & 8 ? 2 : 1, complete: !(mask & 16), input: mask & 32 ? 'open' : 'tested',
      clip: mask & 64 ? 'partial' : 'verified', prior: mask & 128 ? 'unknown' : 'stopped',
      permit: !(mask & 256), held: !!(mask & 512), otherNeeds: !(mask & 1024),
      claim: !(mask & 2048), budget: !(mask & 4096), capacity: !(mask & 8192),
    }
    const refused = !(mask & 3) && (mask & 68) ? 'manual' : 'none'
    assert.equal(transition(ready, admit, live).effect, mask ? refused : 'start', 'stale admission ' + mask)
    assert.equal(transition(active, proof, live).effect, mask ? refused : 'verified', 'stale result ' + mask)
  }
}

test('both boundaries reject stale authority, independent of chat and event attention', () => {
  gates(step)
  assert.throws(() => gates((s, a, f) => step(s, a, { ...f, held: false })), /stale admission 512/)
  assert.throws(() => gates((s, a, f) =>
    step(s, a, a === proof ? { ...f, permit: true } : f)), /stale result 256/)
  const parked = run(initial, 'watch', 'save')
  for (const attention of ['off', 'queued', 'immediate'] as const) for (const muted of [true, false]) {
    const f = { ...good, attention, muted }
    const signal = step(parked, 'hook', f)
    assert.equal(signal.effect, 'none')
    const ready = step(signal.state, 'sweep', f).state
    assert.equal(step(ready, admit, f).effect, 'start')
    assert.equal(step(ready, admit, { ...f, held: true }).effect, 'none')
  }
  const pending = run(parked, 'sweep', admit)
  const revoked = { ...good, permit: false }
  assert.equal(step(pending, 'lookup', revoked).effect, 'lookup')
  assert.equal(step(pending, 'lookup', { ...revoked, read: false }).effect, 'none')
  assert.equal(step(pending, 'lookup', { ...good, wait: 'other project' }).effect, 'none')
  assert.equal(step(step(pending, started, revoked).state, proof, revoked).effect, 'none')
})

const events: readonly Action[] = [
  'watch', 'save', 'restart', 'renew', 'hook', 'timer', 'sweep', 'gap', 'overdue', 'lookup',
  'send', 'unread', { op: 'queued', to: 'native/7' }, { op: 'read', to: 'native/7' },
  { op: 'read', to: 'native/8' }, admit, started, proof, { op: 'fixture', ...east },
  { op: 'admit', ...west }, { op: 'started', ...west }, { op: 'integrated', ...west },
]

// Exhaust interleavings for one stable producer. Track externally observed
// actions independently of the private fields used to suppress duplicates.
function explore(transition: typeof step) {
  const first = { s: initial, sends: 0, starts: 0, results: 0, incidents: 0 }
  const visited = new Map([[JSON.stringify(first), first]])
  let recoveries = 0
  for (const node of visited.values()) {
    const { s } = node
    // Existence of a fair continuation after losing all volatile state.
    if (s.saved && !node.results) {
      const target = s.attempt?.host === 'west' ? west : east
      const schedule: Action[] = ['restart', 'timer', 'sweep', { op: 'admit', ...target },
        'lookup', { op: 'started', ...target }, { op: 'integrated', ...target }]
      let state = s
      let starts = node.starts, uses = 0
      for (const event of schedule) {
        const out = transition(state, event, good)
        state = out.state
        starts += Number(out.effect === 'start')
        uses += Number(out.effect === 'verified')
      }
      assert.equal(starts, 1, 'restart repeated a submission')
      assert.equal(uses, 1, 'stranded in a stable environment')
      recoveries++
    }
    for (const event of events) {
      const { state, effect } = transition(s, event, good)
      const item = {
        s: state, sends: node.sends + Number(effect === 'send'), starts: node.starts + Number(effect === 'start'),
        results: node.results + Number(effect === 'verified'), incidents: node.incidents + Number(effect === 'incident'),
      }
      assert.equal(item.starts, Number(Boolean(state.attempt)), 'duplicate or lost intent')
      assert.equal(item.results, Number(state.attempt?.phase === 'verified'), 'false result')
      assert.equal(item.sends, Number(Boolean(state.sent)), 'duplicate instruction')
      assert.equal(item.incidents, Number(state.overdue) + Number(state.unread), 'repeated alarm')
      assert.equal(state.saved, s.saved || event === 'save', 'wait lost')
      if (event === 'renew') assert.equal(effect, 'none')
      if (event === 'gap' && s.saved && !node.results) assert.equal(state.due, true, 'ignored gap')
      if (effect === 'start') {
        assert.ok(typeof event === 'object' && event.op === 'admit' && s.saved && !s.due &&
          s.cursor === 1 && state.attempt?.host === event.host, 'wake authorized a start')
      }
      if (effect === 'verified') assert.ok(typeof event === 'object' && event.op === 'integrated' &&
        !s.due && s.attempt?.phase === 'running' && s.attempt.host === event.host, 'wrong result')
      if (state.sent?.status === 'read' && s.sent?.status !== 'read')
        assert.ok(typeof event === 'object' && event.op === 'read' && event.to === 'native/7', 'false read')
      const key = JSON.stringify(item)
      if (!visited.has(key)) visited.set(key, item)
    }
  }
  return { states: visited.size, recoveries }
}

test('every reachable stable wait has a continuation after restart', t => {
  const result = explore(step)
  t.diagnostic(`${result.states} states × ${events.length} events, ${result.recoveries} recovery paths`)
  assert.deepEqual(result, { states: 406, recoveries: 336 })
  assert.equal(events.length, 22)
  assert.throws(() => explore((s, a, f) => a === 'gap' ? { state: s, effect: 'none' } : step(s, a, f)), /ignored gap/)
  assert.throws(() => explore((s, a, f) => {
    const out = step(s, a, f)
    if (a === 'restart' && s.attempt?.phase === 'unknown') return { ...out, state: { ...out.state, attempt: undefined } }
    return out
  }), /lost intent|repeated a submission/)
  assert.throws(() => explore((s, a, f) =>
    step(s, typeof a === 'object' && a.op === 'queued' ? { ...a, op: 'read' } : a, f)), /false read/)
})
