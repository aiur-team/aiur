// docs/spec/updates.md and implementation/integration/UPDATES.md · #9419 (design only)
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'Updates',
  scope: 'Coalesce two gateways, a complete source cursor and two material findings. Route each change to an existing owner or one authorized handoff.',
  assumptions: [
    'Scope includes project, audience, source, subject and channel. A finding key identifies the relevant digest and affected use within that scope.',
    'One target and ecosystem. Both gateways use one atomic Work Claims authority per lockfile, including any workspaces sharing it. Reservations and effects recheck the same eligible target.',
    'BO-03 checks the exact scoped finding, holder and generation (attempt) in the same transaction as dispatch or cancellation. No local timeout proves that an effect never started.',
    'A trusted receipt binds the scope, finding, route and attempt. Only definitive non-delivery with no effect or charge permits retry. A closed draft requires authoritative readback.',
    'One shared daily research slot is initially free. Eligibility, current relevance, native ownership, advisory evidence and ordinary repository rules come from trusted readers.',
  ],
  invariants: [
    'Partial, late and foreign observations cannot advance a cursor. Pending findings survive later quiet scans and uncertain replies.',
    'Reclaim after gateway loss requires current evidence that the matching reservation expired before dispatch. A new grant increments its generation.',
    'An unresolved dispatch cannot repeat. Disabling retires send authority while unresolved attempts keep their research slot or draft lock through reconciliation.',
    'Only novel uncertainty consumes a research slot. A native updater, unknown ownership or an unapproved scope prevents an Aiur draft.',
    'Updates can require human handling or pass through existing restrictions. It can never grant approval or merge.',
  ],
  progress: 'After a proven unissued expiry another gateway can take over. Given an eligible destination, fair retries and a matching receipt, a pending finding can reach delivery. Lost replies require readback. Missing grants can leave work pending.',
  exclusions: [
    'This model excludes real scheduling, persistence, freshness, relevance judgments, upstream compatibility, provider execution, daily rollover and host enforcement.',
    'The bounded traces exercise two attempts. They do not prove arbitrary retries or mutual exclusion across independent claims stores.',
  ],
  tickets: { '#9419': 'Retain findings while the cursor advances. Deduplicate dispatches, yield to native updaters and preserve ordinary landing policy.' },
} as const

type Scope = 'public' | 'private'
type Key = 'a' | 'b'
type Gateway = 'one' | 'two'
type Lock = 'shared' | 'separate'
type Change = { lock: Lock } | 'question' | 'choice'
type Operation = { scope: Scope, key: Key, route: Route }
type Route = 'draft' | 'research' | 'request' | 'existing' | 'report'
type Finding = { change: Change, attempt: number } & (
  | { phase: 'pending' | 'delivered' }
  | { phase: 'reserved' | 'reconciling', by: Gateway, route: Route }
  | { phase: 'issued', route: Route }
  | { phase: 'draft-open', route: 'draft' }
)
type State = {
  scope: Scope, cursor: 0 | 1 | 2, used: boolean
  findings: Partial<Record<Key, Finding>>
}
type Action =
  | { kind: 'scan', after: State['cursor'], to: 1 | 2, complete: boolean, item?: { key: Key, change: Change } }
  | { kind: 'reserve', by: Gateway, key: Key }
  | { kind: 'dispatch' | 'cancel', by: Gateway, key: Key, attempt: number }
  | { kind: 'receipt', key: Key, route: Route, attempt: number, outcome: 'unknown' | 'delivered' | 'undelivered' }
  | { kind: 'closed', key: Key, attempt: number }
type Facts = {
  scope: Scope, enabled: boolean, relevant: boolean, allowed: boolean, funding: boolean
  updater: 'native' | 'gap' | 'unknown', mode: 'observe' | 'auto', draft: boolean, existing: boolean
  // Current Work Claims proof on dispatch or cancellation for this exact operation.
  reservation: 'live' | 'expired-unissued' | 'unknown'
}
type Output = { state: State, handoff?: Route, operation?: Operation, lookup?: Operation }
const empty: State = { scope: 'private', cursor: 0, used: false, findings: {} }
const current: Facts = {
  scope: 'private', enabled: true, relevant: true, allowed: true, funding: true,
  updater: 'gap', mode: 'auto', draft: true, existing: false, reservation: 'live',
}
const observe: Action = { kind: 'scan', after: 0, to: 1, complete: true, item: { key: 'a', change: 'question' } }

function select(change: Change, f: Facts): Route | undefined {
  if (!f.relevant || !f.allowed) return
  if (f.existing) return 'existing'
  if (change === 'question') return f.funding ? 'research' : undefined
  if (change === 'choice') return 'request'
  if (f.updater === 'native') return 'existing'
  return f.updater === 'gap' && f.mode === 'auto' && f.draft ? 'draft' : 'report'
}

// Work Claims projected onto this target. Hold through an unacknowledged effect
// and an open PR. A new scan or a change in gateway does not reset the claim.
function owns(row: Finding, lock: Lock) {
  return typeof row.change === 'object' && row.change.lock === lock &&
    'route' in row && row.route === 'draft'
}

export function step(state: State, action: Action, f: Facts): Output {
  if (f.scope !== state.scope) return { state }
  if (!f.enabled) {
    // Disable invalidates every outstanding send. Only evidence for the
    // exact attempt can release its capacity, even after re-enabling.
    const findings = { ...state.findings }
    for (const key of ['a', 'b'] as const) {
      const row = findings[key]
      if (row?.phase === 'reserved') findings[key] = { ...row, phase: 'reconciling' }
    }
    state = { ...state, findings }
    if (action.kind !== 'cancel' && action.kind !== 'receipt' && action.kind !== 'closed') return { state }
  }
  if (action.kind === 'scan') {
    if (!f.allowed || !action.complete || action.after !== state.cursor || action.to <= state.cursor) return { state }
    const findings = { ...state.findings }
    const { item } = action
    if (f.relevant && item && !findings[item.key]) findings[item.key] = { phase: 'pending', change: item.change, attempt: 0 }
    return { state: { ...state, cursor: action.to, findings } }
  }
  const row = state.findings[action.key]
  if (!row) return { state }
  const save = (next: Finding): State => ({ ...state, findings: { ...state.findings, [action.key]: next } })
  const { change, attempt } = row
  if (action.kind !== 'reserve' && action.attempt !== attempt) return { state }
  if (action.kind === 'closed') {
    return row.phase === 'draft-open' ? { state: save({ phase: 'delivered', change, attempt }) } : { state }
  }
  if (action.kind === 'receipt') {
    if ((row.phase !== 'issued' && row.phase !== 'reconciling') || action.route !== row.route) return { state }
    if (action.outcome === 'unknown') {
      if (!f.enabled || !f.allowed) return { state }
      return { state, lookup: { scope: state.scope, key: action.key, route: row.route } }
    }
    if (action.outcome === 'undelivered') {
      const pending = save({ phase: 'pending', change, attempt })
      return { state: { ...pending, used: state.used && row.route !== 'research' } }
    }
    if (row.route === 'draft') return { state: save({ phase: 'draft-open', route: row.route, change, attempt }) }
    const settled = save({ phase: 'delivered', change, attempt })
    return { state: { ...settled, used: state.used || row.route === 'research' } }
  }
  const route = select(change, f)
  if (action.kind === 'reserve' && row.phase === 'pending' && route) {
    const held = Object.values(state.findings).some(r =>
      (r.phase === 'reserved' || r.phase === 'reconciling') && r.route === 'research')
    if (route === 'research' && (state.used || held)) return { state }
    if (route === 'draft' && (typeof change !== 'object' ||
        Object.values(state.findings).some(other => owns(other, change.lock)))) return { state }
    return { state: save({ phase: 'reserved', by: action.by, route, change, attempt: attempt + 1 }) }
  }
  if (action.kind === 'reserve' || (row.phase !== 'reserved' && row.phase !== 'reconciling') ||
      row.by !== action.by) return { state }
  if (action.kind === 'cancel') {
    if (!f.allowed || f.reservation !== 'expired-unissued') return { state }
    return { state: save({ phase: 'pending', change, attempt }) }
  }
  if (row.phase !== 'reserved' || f.reservation !== 'live') return { state }
  // Release a mismatched reservation. Recompute the destination before trying again.
  if (route !== row.route) return { state: save({ phase: 'pending', change, attempt }) }
  const issued = save({ phase: 'issued', change, route, attempt })
  return {
    state: { ...issued, used: state.used || route === 'research' }, handoff: route,
    operation: { scope: state.scope, key: action.key, route },
  }
}

test('Updates · a late page, partial read or quiet scan cannot lose a finding', () => {
  assert.deepEqual(step(empty, observe, { ...current, scope: 'public' }), { state: empty })
  const saved = step(empty, observe, current).state
  const quiet = { kind: 'scan', after: 1, to: 2, complete: true } as const
  assert.equal(saved.findings.a?.phase, 'pending')
  assert.deepEqual(step(saved, { ...quiet, complete: false }, current), { state: saved })
  const advanced = step(saved, quiet, current).state
  assert.deepEqual(advanced, { ...saved, cursor: 2 })
  assert.deepEqual(step(advanced, observe, current), { state: advanced })
})

const claim = (by: Gateway, key: Key = 'a'): Action => ({ kind: 'reserve', by, key })
const send = (by: Gateway, key: Key = 'a', attempt = 1): Action => ({ kind: 'dispatch', by, key, attempt })
const acknowledge: Action = { kind: 'receipt', key: 'a', route: 'research', attempt: 1, outcome: 'delivered' }

test('Updates · one funding slot for two changes and two gateways, even after lost acknowledgement', () => {
  const first = step(empty, observe, current).state
  const next: Action = { kind: 'scan', after: 1, to: 2, complete: true, item: { key: 'b', change: 'question' } }
  const both = step(first, next, current).state
  const held = step(both, claim('one'), current).state
  assert.deepEqual(step(held, claim('two', 'b'), current), { state: held })
  assert.equal(step(held, send('two'), current).handoff, undefined)
  const sent = step(held, send('one'), current)
  assert.equal(sent.handoff, 'research')
  assert.equal(sent.state.used, true)
  for (const event of [send('one'), claim('two'), claim('two', 'b'), observe]) {
    assert.deepEqual(step(sent.state, event, current), { state: sent.state })
  }
  assert.deepEqual(step(sent.state, { ...acknowledge, route: 'draft' }, current), { state: sent.state })
  const readback = step(sent.state, acknowledge, current).state
  assert.equal(readback.findings.a?.phase, 'delivered')
  assert.equal(readback.findings.b?.phase, 'pending')
  assert.deepEqual(step(readback, acknowledge, current), { state: readback })
})

test('Updates · exhaust reachable interleavings of two gateways, one finding and one later quiet scan', () => {
  const quiet: Action = { kind: 'scan', after: 1, to: 2, complete: true }
  const events = [observe, quiet, claim('one'), claim('two'), send('one'), send('two'), acknowledge]
  const seen = new Set<string>()
  const queue = [{ state: empty, calls: 0, acknowledged: false }]
  let checks = 0
  for (const { state, calls, acknowledged } of queue) {
    const key = JSON.stringify([state, calls, acknowledged])
    if (seen.has(key)) continue
    seen.add(key)
    for (const event of events) {
      const next = step(state, event, current)
      const count = calls + Number(next.handoff !== undefined)
      const received = acknowledged || (event.kind === 'receipt' && calls === 1)
      const row = next.state.findings.a
      assert.ok(count <= 1)
      assert.equal(next.state.used, count === 1)
      assert.ok(next.state.cursor >= state.cursor)
      assert.equal(Boolean(row), next.state.cursor > 0)
      assert.equal(row?.phase === 'delivered', received)
      assert.equal(row?.phase === 'issued', count === 1 && !received)
      queue.push({ state: next.state, calls: count, acknowledged: received })
      checks++
    }
  }
  // Empty, then every combination of two cursor positions and five states
  // (pending, reserved by one or two, issued, delivered).
  assert.equal(seen.size, 11)
  assert.equal(checks, 77)
})

test('Updates · a writer appearing after reservation wins. Unknown coverage stays read-only.', () => {
  const scan: Action = { ...observe, kind: 'scan', item: { key: 'a', change: { lock: 'shared' } } }
  const saved = step(empty, scan, current).state
  const held = step(saved, claim('one'), current).state
  const native = { ...current, updater: 'native' } as const
  const conflict = step(held, send('one'), native)
  assert.equal(conflict.handoff, undefined)
  assert.equal(conflict.state.findings.a?.phase, 'pending')
  const disabled = step(held, send('one'), { ...current, enabled: false })
  assert.equal(step(disabled.state, send('one'), current).handoff, undefined)
  for (const updater of ['gap', 'unknown', 'native'] as const)
    for (const mode of ['observe', 'auto'] as const)
      for (const draft of [true, false]) for (const existing of [true, false]) {
        const f = { ...current, updater, mode, draft, existing }
        const plan = step(saved, claim('two'), f)
        const output = step(plan.state, send('two'), f)
        const expected = existing || updater === 'native' ? 'existing'
          : updater === 'gap' && mode === 'auto' && draft ? 'draft' : 'report'
        assert.equal(output.handoff, expected)
        assert.equal(output.state.used, false)
      }
})

test('Updates · a license choice reaches Request. A denied research budget leaves an unresolved question visible.', () => {
  const choice: Action = { ...observe, kind: 'scan', item: { key: 'a', change: 'choice' } }
  const saved = step(empty, choice, current).state
  const held = step(saved, claim('one'), current).state
  assert.equal(step(held, send('one'), current).handoff, 'request')
  assert.equal(step(held, send('one'), { ...current, relevant: false }).handoff, undefined)
  const unknown = step(empty, observe, current).state
  assert.deepEqual(step(unknown, claim('one'), { ...current, funding: false }), { state: unknown })
})

type Policy = 'human' | 'after-approval' | 'automatic'
type Restriction = 'human' | 'inherit' | 'unknown'

// Only a ceiling for the ordinary Review and Merge path. No enqueue operation.
export function decide(repository: Policy, restriction: Restriction, currentEvidence: boolean) {
  if (!currentEvidence || restriction === 'unknown') return 'hold'
  return restriction === 'human' ? 'human' : repository
}

test('Updates · all 18 policy combinations retain or narrow trusted authority', () => {
  const table = {
    human: ['human', 'human', 'hold'],
    'after-approval': ['human', 'after-approval', 'hold'],
    automatic: ['human', 'automatic', 'hold'],
  }
  const rules = ['human', 'inherit', 'unknown'] as const
  for (const repository of ['human', 'after-approval', 'automatic'] as const) {
    for (const [index, rule] of rules.entries()) {
      assert.equal(decide(repository, rule, true), table[repository][index])
      assert.equal(decide(repository, rule, false), 'hold')
    }
  }
})

test('Updates · negative control: treating security inheritance as authorization bypasses a human-only repository', () => {
  const check = (choose: typeof decide) =>
    assert.equal(choose('human', 'inherit', true), 'human', 'Preserve the human-only ceiling')
  check(decide)
  const overrule: typeof decide = (policy, rule, fresh) =>
    rule === 'inherit' ? 'automatic' : decide(policy, rule, fresh)
  assert.throws(() => check(overrule), { code: 'ERR_ASSERTION', message: /human-only ceiling/ })
})

test('Updates · an irrelevant scan and repeat digest cost zero new investigations', () => {
  assert.deepEqual(step(empty, observe, { ...current, relevant: false }), { state: { ...empty, cursor: 1 } })
  const observed = step(empty, observe, current).state
  const reserved = step(observed, claim('one'), current).state
  const sent = step(reserved, send('one'), current).state
  const done = step(sent, acknowledge, current).state
  const repeat: Action = { ...observe, kind: 'scan', after: 1, to: 2 }
  assert.deepEqual(step(done, repeat, current), { state: { ...done, cursor: 2 } })
})

test('Updates · one writer per lockfile survives an uncertain draft and a second finding', () => {
  const scan = (key: Key, lock: 'shared' | 'separate'): Action => ({
    kind: 'scan', after: key === 'a' ? 0 : 1, to: key === 'a' ? 1 : 2, complete: true,
    item: { key, change: { lock } },
  })
  const one = step(empty, scan('a', 'shared'), current).state
  const both = step(one, scan('b', 'shared'), current).state
  const held = step(both, claim('one'), current).state
  assert.deepEqual(step(held, claim('two', 'b'), current), { state: held })
  const issued = step(held, send('one'), current)
  assert.equal(issued.handoff, 'draft')
  const receipt = { kind: 'receipt', key: 'a', attempt: 1, route: 'draft' } as const
  const uncertain = step(issued.state, { ...receipt, outcome: 'unknown' }, current)
  assert.deepEqual(uncertain.lookup, issued.operation)
  assert.equal(uncertain.handoff, undefined)
  assert.deepEqual(step(uncertain.state, claim('two', 'b'), current), { state: issued.state })
  const open = step(issued.state, { ...receipt, outcome: 'delivered' }, current).state
  assert.deepEqual(step(open, claim('two', 'b'), current), { state: open })
  const resolved = step(open, { kind: 'closed', key: 'a', attempt: 1 }, current).state
  assert.equal(step(resolved, claim('two', 'b'), current).state.findings.b?.phase, 'reserved')
  const disjoint = step(one, scan('b', 'separate'), current).state
  const first = step(disjoint, claim('one'), current).state
  assert.equal(step(first, claim('two', 'b'), current).state.findings.b?.phase, 'reserved')
})

test('Updates · a failed notification retries after a quiet scan with the same key and a fresh attempt', () => {
  const scan = { ...observe, kind: 'scan', item: { key: 'a', change: 'choice' } } as const
  const saved = step(empty, scan, current).state
  const first = step(step(saved, claim('one'), current).state, send('one'), current)
  assert.equal(first.handoff, 'request')
  const quiet = step(first.state, { kind: 'scan', after: 1, to: 2, complete: true }, current).state
  const receipt = { kind: 'receipt', key: 'a', route: 'request', attempt: 1 } as const
  const lost = step(quiet, { ...receipt, outcome: 'unknown' }, current)
  assert.deepEqual(lost, { state: quiet, lookup: first.operation })
  assert.deepEqual(step(quiet, claim('two'), current), { state: quiet })
  const failure = { ...receipt, outcome: 'undelivered' } as const
  const ready = step(quiet, failure, current).state
  const held = step(ready, claim('two'), current).state
  assert.deepEqual(step(held, send('two'), current), { state: held })
  const retry = step(held, send('two', 'a', 2), current)
  assert.equal(retry.handoff, 'request')
  assert.deepEqual(retry.operation, first.operation)
  assert.deepEqual(step(retry.state, failure, current), { state: retry.state })
  const done = step(retry.state, { ...receipt, attempt: 2, outcome: 'delivered' }, current).state
  assert.equal(done.findings.a?.phase, 'delivered')
  assert.deepEqual(step(done, claim('one'), current), { state: done })
})

test('Updates · exhaust two writers through first reservation, dispatch, readback and closure', () => {
  // The oracle counts effects independently of how claims are represented.
  // One reservation attempt per finding. Both are eligible, with no visible PRs.
  for (const lock of ['shared', 'separate'] as const) {
    const init: State = { ...empty, cursor: 2, findings: {
      a: { change: { lock: 'shared' }, phase: 'pending', attempt: 0 },
      b: { change: { lock }, phase: 'pending', attempt: 0 },
    } }
    const seen = new Set<string>()
    const queue = [{ state: init, active: new Set<Key>() }]
    let peak = 0
    for (const { state, active } of queue) {
      const id = JSON.stringify([state, [...active].sort()])
      if (seen.has(id)) continue
      seen.add(id)
      peak = Math.max(peak, active.size)
      for (const key of ['a', 'b'] as const) {
        const by = key === 'a' ? 'one' : 'two'
        const actions: Action[] = [send(by, key), { kind: 'closed', key, attempt: 1 }]
        if (state.findings[key]?.attempt === 0) actions.push(claim(by, key))
        for (const outcome of ['unknown', 'undelivered', 'delivered'] as const)
          actions.push({ kind: 'receipt', route: 'draft', key, attempt: 1, outcome })
        for (const event of actions) {
          const next = step(state, event, current)
          const pending = new Set(active)
          if (next.handoff) {
            assert.equal(next.handoff, 'draft')
            assert.equal(active.has(key), false)
            pending.add(key)
          }
          if (event.kind === 'receipt' && event.outcome === 'undelivered' && state.findings[key]?.phase === 'issued')
            pending.delete(key)
          if (event.kind === 'closed' && state.findings[key]?.phase === 'draft-open') pending.delete(key)
          assert.equal(pending.has(key), ['issued', 'draft-open'].includes(next.state.findings[key]!.phase))
          if (lock === 'shared') assert.ok(pending.size <= 1)
          queue.push({ state: next.state, active: pending })
        }
      }
    }
    assert.equal(peak, lock === 'shared' ? 1 : 2)
    // Six states per finding. Shared scopes exclude all 3×3 pairs of active claims.
    assert.equal(seen.size, lock === 'shared' ? 27 : 36)
  }
})

test('Updates · a lost gateway releases only a proven unissued attempt, excluding stale sends', () => {
  const expired = { ...current, reservation: 'expired-unissued' } as const
  const cancel = { kind: 'cancel', by: 'one', key: 'a', attempt: 1 } as const
  for (const change of ['question', { lock: 'shared' }] as const) {
    const first: State = step(empty, { ...observe, kind: 'scan', item: { key: 'a', change } }, current).state
    const both: State = step(first, { kind: 'scan', after: 1, to: 2, complete: true, item: { key: 'b', change } }, current).state
    const held: State = step(both, claim('one'), current).state
    assert.deepEqual(step(held, claim('two', 'b'), current), { state: held })
    assert.deepEqual(step(held, send('one'), expired), { state: held })
    assert.deepEqual(step(held, send('one'), { ...current, reservation: 'unknown' }), { state: held })
    const released = step(held, cancel, expired).state
    assert.equal(released.findings.a?.phase, 'pending')
    assert.equal(released.used, false)
    // Either the same finding or a different one sharing the resource can now run.
    assert.equal(step(released, claim('two', 'b'), current).state.findings.b?.phase, 'reserved')
    const replacement = step(released, claim('two'), current).state
    assert.equal(replacement.findings.a?.attempt, 2)
    assert.deepEqual(step(replacement, send('one'), current), { state: replacement })
    assert.deepEqual(step(replacement, cancel, expired), { state: replacement })
    const dispatched = step(replacement, send('two', 'a', 2), current)
    assert.equal(dispatched.handoff, change === 'question' ? 'research' : 'draft')
    const lost = step(dispatched.state, {
      kind: 'receipt', route: dispatched.handoff!, key: 'a', attempt: 2, outcome: 'unknown',
    }, current)
    assert.deepEqual(lost.lookup, dispatched.operation)
    assert.deepEqual(step(lost.state, { ...cancel, by: 'two', attempt: 2 }, expired), { state: lost.state })
    assert.deepEqual(step(lost.state, claim('one', 'b'), current), { state: lost.state })
  }
})

test('Updates · exhaust all 192 ways to request release across the dispatch boundary', () => {
  const pending = step(empty, observe, current).state
  const held = step(pending, claim('one'), current).state
  const issued = step(held, send('one'), current).state
  let freed = 0
  for (const state of [held, issued]) for (const reservation of ['expired-unissued', 'live', 'unknown'] as const) {
    for (let drift = 0; drift < 32; drift++) {
      const next = step(state, {
        kind: 'cancel', key: drift & 1 ? 'b' : 'a', by: drift & 2 ? 'two' : 'one', attempt: drift & 4 ? 2 : 1,
      }, { ...current, reservation, scope: drift & 8 ? 'public' : 'private', allowed: !(drift & 16) })
      if (state === held && reservation === 'expired-unissued' && drift === 0) {
        assert.equal(next.state.findings.a?.phase, 'pending')
        freed++
      } else assert.deepEqual(next, { state })
    }
  }
  assert.equal(freed, 1)
})

test('Updates · disable, reconcile, re-enable and refuse a delayed dispatch from the same gateway', () => {
  const disabled = { ...current, enabled: false, reservation: 'unknown' } as const
  const cancel = { kind: 'cancel', by: 'one', key: 'a', attempt: 1 } as const
  const check = (advance: typeof step) => {
    for (const change of ['question', { lock: 'shared' }] as const) {
      const route = change === 'question' ? 'research' : 'draft'
      const item = { key: 'a', change } as const
      const saved = advance(empty, { ...observe, kind: 'scan', item }, current).state
      const both = advance(saved, { kind: 'scan', after: 1, to: 2, complete: true, item: { ...item, key: 'b' } }, current).state
      const held = advance(both, claim('one'), current).state
      const paused = advance(held, send('one'), disabled)
      assert.equal(paused.handoff, undefined)
      assert.equal(paused.state.findings.a?.phase, 'reconciling', 'Disable cannot discard an unknown outcome')
      for (const event of [send('one'), cancel, claim('one'), claim('two', 'b')])
        assert.deepEqual(advance(paused.state, event, current), { state: paused.state })
      const lost: Action = { kind: 'receipt', key: 'a', route, attempt: 1, outcome: 'unknown' }
      assert.deepEqual(advance(paused.state, lost, disabled), { state: paused.state })
      assert.equal(advance(paused.state, lost, current).lookup?.route, route)
      const delivered = advance(paused.state, { ...lost, outcome: 'delivered' }, current).state
      assert.equal(delivered.findings.a?.phase, route === 'draft' ? 'draft-open' : 'delivered')
      assert.equal(delivered.used, route === 'research')
      assert.deepEqual(advance(delivered, claim('two', 'b'), current), { state: delivered })
      const free = advance(paused.state, cancel, { ...disabled, reservation: 'expired-unissued' }).state
      assert.equal(free.findings.a?.phase, 'pending')
      const replacement = advance(free, claim('one'), current).state
      assert.equal(replacement.findings.a?.attempt, 2)
      assert.deepEqual(advance(replacement, send('one'), current), { state: replacement })
      assert.deepEqual(advance(replacement, { ...lost, outcome: 'delivered' }, current), { state: replacement })
      assert.equal(advance(replacement, send('one', 'a', 2), current).handoff, route)
    }
  }
  check(step)
  const forget: typeof step = (state, event, f) => {
    const out = step(state, event, f)
    const a = out.state.findings.a
    if (!f.enabled && a?.phase === 'reconciling') out.state.findings.a = { ...a, phase: 'pending' }
    return out
  }
  assert.throws(() => check(forget), { code: 'ERR_ASSERTION', message: /Disable cannot discard/ })
})

test('Updates · proof that one send never left cannot release another disabled reservation', () => {
  const first = step(empty, observe, current).state
  const a = step(first, claim('one'), current).state
  const scan: Action = {
    kind: 'scan', after: 1, to: 2, complete: true, item: { key: 'b', change: { lock: 'shared' } },
  }
  const both = step(step(a, scan, current).state, claim('two', 'b'), current).state
  const release = { kind: 'cancel', by: 'one', key: 'a', attempt: 1 } as const
  const off = { ...current, enabled: false, reservation: 'expired-unissued' } as const
  const stopped = step(both, release, off).state
  assert.equal(stopped.findings.a?.phase, 'pending')
  assert.equal(stopped.findings.b?.phase, 'reconciling')
  assert.deepEqual(step(stopped, send('two', 'b'), current), { state: stopped })
  assert.deepEqual(step(stopped, { ...release, key: 'b' }, off), { state: stopped })
  const evidence = { kind: 'receipt', key: 'b', route: 'draft', attempt: 1, outcome: 'undelivered' } as const
  assert.deepEqual(step(stopped, { ...evidence, route: 'research' }, off), { state: stopped })
  const cleared = step(stopped, evidence, off)
  assert.equal(cleared.handoff, undefined)
  assert.equal(cleared.state.findings.b?.phase, 'pending')
  assert.deepEqual(step(cleared.state, claim('two', 'b'), off), cleared)
  const restored = step(cleared.state, claim('two', 'b'), current).state
  assert.equal(restored.findings.b?.attempt, 2)
  assert.equal(step(restored, send('two', 'b'), current).handoff, undefined)
  assert.equal(step(restored, send('two', 'b', 2), current).handoff, 'draft')
})
