// docs/spec/volunteer-agents.md § First release, Staged allowance and Sharing and review
// docs/research/2026-12-17-volunteer-agents/PLAN.md · #9400
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'Donate',
  scope: 'One local contribution or review fix under standing consent. Check two allowance windows, work expiry and return through a donor-owned fork.',
  assumptions: [
    'The client supplies validated whole-point readings for every pool, exact UTC seconds and valid donor-selected schedules. Outstanding charges are reconciled.',
    'The trusted stamp binds donor, grant, policy, payer, GitHub owner and fork, project, base, offer, permitted files, provider session, model and any PR and review revision.',
    'Offer evidence covers live priority, holds, prerequisites and overlaps. The client persists a distinct send number before each write to the approved fork, branch, PR, head and base.',
    'A trusted publication receipt binds the exact send. Fenced absence means the write never landed and cannot still land. An empty search result cannot certify that.',
  ],
  invariants: [
    'Both windows must have spare allowance at the designated stage. An earlier short reset can only tighten time. No paid fallback.',
    'A reminder, reviewer comment or new billing cycle cannot grant work. Recheck scope and authority before each effect. Later readings cannot extend the original deadline or lower either protected balance.',
    'Only the verified donor fork can receive a scoped draft or follow-up. Require a usage observation after the latest edit. An uncertain send forbids another write until reconciled. The human owner decides on the exact revision.',
  ],
  progress: 'Fresh eligible readings can admit another session under the same grant. A matching publication receipt settles that attempt without another push.',
  exclusions: [
    'The #9400 helper compares against session start. This model also remembers the last edit. Validation against the intermediate reading and proof of delivery need independent client evidence.',
    'Advisory checkpoints cannot meter in-flight calls, prove provider identity or enforce a hard cost floor. Unattended reservation, shared leases, real GitHub actions and host verification need separate evidence.',
  ],
  tickets: { '#9400': 'Recheck a recurring contribution at start, during work and before sharing. Keep allowance private. Recover the exact draft without replaying it.' },
} as const

type Pool = { reset: number, remaining: number, donated: number }
type Policy = { stages: readonly [number, number][], reserve: number, maximum: number }
type Reading = {
  now: number, observedAt: number, paid: boolean | 'unknown', complete: boolean
  week: Pool, short: Pool, policy: Policy
}
type Limit = Pool & { floor: number }
type Session = { week: Limit, short: Limit, end: number }
const initial: Reading = {
  now: 0, observedAt: 0, paid: false, complete: true,
  week: { reset: 48 * 3600, remaining: 50, donated: 20 },
  short: { reset: 3600, remaining: 60, donated: 5 },
  policy: { stages: [[72, 80], [48, 40], [24, 20]], reserve: 0, maximum: 30 },
}

export function decide(r: Reading, prior?: Session): Session | undefined {
  if (!r.complete || r.paid !== false || r.now < r.observedAt || r.now - r.observedAt > 300) return
  const end = Math.min(prior?.end ?? r.now + 900, r.week.reset - 600, r.short.reset - 600)
  if (end <= r.now) return
  const stage = r.policy.stages.findLast(([hours]) => r.week.reset - r.now <= hours * 3600)
  if (!stage) return
  const minimum = Math.max(r.policy.reserve, stage[1])
  function protect(pool: Pool, old?: Limit): Limit | undefined {
    if (old && (old.reset !== pool.reset || old.remaining < pool.remaining || old.donated > pool.donated)) return
    const capFloor = pool.remaining - (r.policy.maximum - pool.donated)
    const floor = Math.max(old?.floor ?? 0, minimum, capFloor)
    if (pool.remaining > floor) return { ...pool, floor }
  }
  const week = protect(r.week, prior?.week)
  const short = protect(r.short, prior?.short)
  if (week && short) return { week, short, end }
}

test('Donate · a short window can stop work even though ten weekly points remain', () => {
  assert.equal(decide(initial)?.end, 900)
  assert.equal(decide({ ...initial, short: { ...initial.short, remaining: 40 } }), undefined)
  assert.equal(decide({ ...initial, short: { ...initial.short, reset: 601 } })?.end, 1)
  assert.equal(decide({ ...initial, short: { ...initial.short, reset: 600 } }), undefined)
})

type Stamp = 0 | 1
type Head = 'A' | 'B'
type Evidence = {
  stamp: Stamp, reading: Reading
  grant: 'preview' | 'remind' | 'contribute' | 'revoked'
  offer: 'eligible' | 'held' | 'incomplete' | 'overlap'
  model: 'latest' | 'old' | 'unknown'
  purpose: 'new' | 'follow-up'
  review: 'unapproved' | 'approved' | 'incomplete'
  destination: 'own-fork' | 'other', fork: 'enrolled' | 'other', branch: 'approved' | 'other'
  receipt?: { attempt: number, outcome: 'published' | 'fenced-absent' | 'absent' | 'unavailable' }
  donorVerified: boolean, noticeAllowed: boolean, noticed: boolean
  sharingAllowed: boolean, exactCommit: boolean, head: Head
}
type Work = { stamp: Stamp, session: Session, purpose: Evidence['purpose'], lastEdit?: number }
type State =
  | { phase: 'idle' | 'stopped' | 'published' }
  | (Work & { phase: 'active' })
  | (Work & { phase: 'uncertain' | 'retryable', head: Head, attempt: number })
type Action = 'begin' | 'edit' | 'share' | 'confirm'
type Effect = 'none' | 'model-note' | 'edit' | 'draft' | 'update-same-pr'
const good: Evidence = {
  stamp: 0, reading: initial, grant: 'contribute', offer: 'eligible', model: 'latest',
  purpose: 'new', review: 'unapproved', destination: 'own-fork', fork: 'enrolled', branch: 'approved', donorVerified: true,
  noticeAllowed: false, noticed: false, sharingAllowed: true, exactCommit: true, head: 'A',
}

export function step(state: State, action: Action, e: Evidence): { state: State, effect: Effect } {
  const own = e.donorVerified && e.destination === 'own-fork' && e.fork === 'enrolled' && e.branch === 'approved'
  if (state.phase === 'uncertain' || state.phase === 'retryable') {
    const wait = { state, effect: 'none' } as const
    if (!own || e.stamp !== state.stamp || e.purpose !== state.purpose || e.head !== state.head) return wait
    if (state.phase === 'uncertain') {
      if (action !== 'confirm' || e.receipt?.attempt !== state.attempt) return wait
      if (e.receipt.outcome === 'published') return { state: { phase: 'published' }, effect: 'none' }
      if (e.receipt.outcome === 'fenced-absent') return { state: { ...state, phase: 'retryable' }, effect: 'none' }
      return wait
    }
    // Reconciliation does not send. Only an explicit share can retry the original write.
    if (action !== 'share') return wait
  }
  if (state.phase !== 'idle' && state.phase !== 'active' && state.phase !== 'retryable') return { state, effect: 'none' }
  const stop = { state: { phase: 'stopped' }, effect: 'none' } as const
  if (!own || e.grant !== 'contribute' || e.offer !== 'eligible' || e.model !== 'latest' ||
      (e.purpose === 'follow-up' && e.review !== 'unapproved')) return stop
  const prior = 'session' in state ? state : undefined
  if (prior && (prior.stamp !== e.stamp || prior.purpose !== e.purpose)) return stop
  const session = decide(e.reading, prior?.session)
  if (!session) return stop
  const lastEdit = prior?.lastEdit
  if (lastEdit !== undefined && e.reading.now < lastEdit) return stop
  const active = { phase: 'active', stamp: e.stamp, session, purpose: e.purpose, lastEdit } as const
  if (state.phase === 'idle') {
    if (action !== 'begin') return stop
    const announce = e.purpose === 'new' && e.noticeAllowed && !e.noticed
    return { state: active, effect: announce ? 'model-note' : 'none' }
  }
  if (action === 'edit') return { state: { ...active, lastEdit: e.reading.now }, effect: 'edit' }
  if (action !== 'share') return { state: active, effect: 'none' }
  if (!e.sharingAllowed || !e.exactCommit || (lastEdit !== undefined && e.reading.observedAt <= lastEdit)) return stop
  const attempt = state.phase === 'retryable' ? state.attempt + 1 : 1
  return {
    state: { ...active, phase: 'uncertain', head: e.head, attempt },
    effect: e.purpose === 'new' ? 'draft' : 'update-same-pr',
  }
}

test('Donate · an authorized note is optional, a lost draft response requires exact readback and a fix stays on that PR', () => {
  const begin = step({ phase: 'idle' }, 'begin', { ...good, noticeAllowed: true })
  assert.equal(begin.effect, 'model-note')
  assert.equal(step(begin.state, 'begin', { ...good, noticeAllowed: true }).effect, 'none')
  const edit = step(begin.state, 'edit', good)
  assert.equal(edit.effect, 'edit')
  const fresh = { ...good, reading: { ...initial, now: 1, observedAt: 1 } }
  const draft = step(edit.state, 'share', fresh)
  const published = { ...fresh, receipt: { attempt: 1, outcome: 'published' } } as const
  assert.equal(draft.effect, 'draft')
  assert.equal(step(draft.state, 'share', good).effect, 'none')
  assert.equal(step(draft.state, 'confirm', { ...published, head: 'B' }).state.phase, 'uncertain')
  assert.equal(step(draft.state, 'confirm', { ...published, stamp: 1 }).state.phase, 'uncertain')
  assert.equal(step(draft.state, 'confirm', published).state.phase, 'published')
  const correction = { ...good, stamp: 1, head: 'B', purpose: 'follow-up', noticeAllowed: true } as const
  const next = step({ phase: 'idle' }, 'begin', correction)
  assert.equal(next.effect, 'none')
  assert.equal(step(next.state, 'share', correction).effect, 'update-same-pr')
  for (const review of ['approved', 'incomplete'] as const) {
    assert.equal(step(next.state, 'share', { ...correction, review }).state.phase, 'stopped')
  }
})

test('Donate · exhaust 101 × 101 whole-point balances at four boundaries in each pool', () => {
  let n = 0
  for (const [seconds, floor] of [[72 * 3600 + 1, 100], [72 * 3600, 80], [48 * 3600, 40], [24 * 3600, 20]]) {
    const base = {
      ...initial, week: { reset: seconds, remaining: 100, donated: 0 },
      short: { reset: 3600, remaining: 100, donated: 0 },
    }
    for (const key of ['week', 'short'] as const) {
      for (let remaining = 0; remaining <= 100; remaining++) for (let donated = 0; donated <= 100; donated++) {
        const session = decide({ ...base, [key]: { ...base[key], remaining, donated } })
        // Count feasible positive debits, independently of the planner's floor arithmetic.
        let units = 0
        for (let spent = 1; spent <= 30; spent++) {
          if (remaining - spent >= floor && donated + spent <= 30) units++
        }
        assert.equal(session ? remaining - session[key].floor : 0, units)
        n++
      }
    }
  }
  assert.equal(n, 81_608)
})

test('Donate · exhaust eight independent publication gates after initial eligibility', () => {
  const active = step({ phase: 'idle' }, 'begin', good).state
  for (let mask = 0; mask < 256; mask++) {
    const evidence: Evidence = {
      ...good, grant: mask & 1 ? 'revoked' : 'contribute', offer: mask & 2 ? 'held' : 'eligible',
      stamp: mask & 4 ? 1 : 0, model: mask & 8 ? 'old' : 'latest', destination: mask & 16 ? 'other' : 'own-fork',
      sharingAllowed: !(mask & 32), exactCommit: !(mask & 64), donorVerified: !(mask & 128),
    }
    assert.equal(step(active, 'share', evidence).effect, mask === 0 ? 'draft' : 'none')
  }
  for (const grant of ['preview', 'remind', 'revoked'] as const) {
    assert.equal(step({ phase: 'idle' }, 'begin', { ...good, grant, noticeAllowed: true }).effect, 'none')
  }
  for (const changed of [{ paid: true }, { paid: 'unknown' }, { complete: false }, { observedAt: -301 }, { observedAt: 1 }] as const) {
    assert.equal(step(active, 'share', { ...good, reading: { ...initial, ...changed } }).state.phase, 'stopped')
  }
})

test('Donate · negative control: a new stage can admit fresh work but cannot expand an existing session', () => {
  const week = { reset: 48 * 3600 + 1, remaining: 81, donated: 0 }
  const short = { ...initial.short, remaining: 100 }
  const started = decide({ ...initial, week, short })
  assert.ok(started)
  const later = { ...initial, week: { ...week, remaining: 80, donated: 1 }, short, now: 1, observedAt: 1 }
  const check = (measure: typeof decide) => {
    assert.ok(measure(later))
    assert.equal(measure(later, started), undefined, 'Keep the prior reserve across a stage change')
  }
  check(decide)
  const resetFloor: typeof decide = reading => decide(reading)
  assert.throws(() => check(resetFloor), { code: 'ERR_ASSERTION', message: /prior reserve/ })
  assert.equal(decide({ ...later, week }, started)?.end, 900)
  assert.equal(decide({ ...later, week, now: 900, observedAt: 900 }, started), undefined)
})

test('Donate · custom early window, permanent floor and cap survive a pool reset', () => {
  const early = { ...initial, week: { reset: 168 * 3600, remaining: 100, donated: 0 } }
  assert.equal(decide(early), undefined)
  const granted: Reading = {
    ...early, policy: { stages: [[168, 25]], reserve: 45, maximum: 20 },
    short: { ...initial.short, remaining: 50, donated: 6 },
  }
  const active = decide(granted)
  assert.ok(active)
  assert.equal(active.week.floor, 80)
  assert.equal(active.short.floor, 45)
  const refill = { ...granted, short: { remaining: 100, donated: 0, reset: 7200 } }
  assert.equal(decide(refill, active), undefined)
  assert.equal(decide({ ...refill, week: { ...refill.week, donated: 20 } }), undefined)
})

test('Donate · a public write cannot follow a balance regression since the previous edit', () => {
  const start = step({ phase: 'idle' }, 'begin', good)
  const sample = (remaining: number, donated: number, now = 1) => ({
    ...good, reading: { ...initial, now, observedAt: now, week: { ...initial.week, remaining, donated } },
  })
  const edit = step(start.state, 'edit', sample(45, 25, 0))
  assert.equal(edit.effect, 'edit')
  const regressed = sample(46, 24)
  assert.equal(step(edit.state, 'share', regressed).state.phase, 'stopped')
  assert.equal(step(edit.state, 'share', sample(44, 26)).effect, 'draft')
  // A caller comparing only to the initial 50/20 checkpoint would miss this rollback.
  assert.equal(step(start.state, 'share', regressed).effect, 'draft')
})

test('Donate · only an exact, final nonpublication receipt permits a retry of that same delivery', () => {
  const check = (advance: typeof step) => {
    const started = advance({ phase: 'idle' }, 'begin', good)
    const draft = advance(started.state, 'share', good)
    const fence = { ...good, receipt: { attempt: 1, outcome: 'fenced-absent' } } as const
    const changes = [
      { stamp: 1 }, { purpose: 'follow-up' }, { head: 'B' }, { branch: 'other' },
      { fork: 'other' }, { destination: 'other' }, { donorVerified: false },
    ] as const
    for (const patch of [...changes, { receipt: undefined },
      { receipt: { attempt: 1, outcome: 'unavailable' } }, { receipt: { attempt: 1, outcome: 'absent' } },
      { receipt: { attempt: 2, outcome: 'fenced-absent' } }] as const) {
      assert.deepEqual(advance(draft.state, 'confirm', { ...fence, ...patch }), { state: draft.state, effect: 'none' },
        'Only a matching terminal receipt resolves ambiguity')
    }
    const retry = advance(draft.state, 'confirm', fence)
    assert.equal(retry.effect, 'none')
    assert.equal(retry.state.phase, 'retryable')
    for (const patch of [...changes, { grant: 'revoked' }, { exactCommit: false }, { sharingAllowed: false },
      { reading: { ...initial, now: 900, observedAt: 900 } }] as const)
      assert.equal(advance(retry.state, 'share', { ...good, ...patch }).effect, 'none')
    const second = advance(retry.state, 'share', good)
    assert.equal(second.effect, 'draft')
    assert.deepEqual(advance(second.state, 'confirm', fence), { state: second.state, effect: 'none' })
    assert.equal(advance(second.state, 'share', good).effect, 'none')
    const done = advance(second.state, 'confirm', { ...good, receipt: { attempt: 2, outcome: 'published' } })
    assert.equal(done.state.phase, 'published')
    assert.equal(advance(done.state, 'share', good).effect, 'none')
  }
  check(step)
  const absenceIsFinal: typeof step = (state, action, e) => step(state, action, e.receipt?.outcome === 'absent'
    ? { ...e, receipt: { ...e.receipt, outcome: 'fenced-absent' } } : e)
  assert.throws(() => check(absenceIsFinal), { code: 'ERR_ASSERTION', message: /matching terminal receipt/ })
})

test('Donate · a recent pre-edit balance cannot stand in for an observation after the latest edit', () => {
  const started = step({ phase: 'idle' }, 'begin', good)
  const first = step(started.state, 'edit', { ...good, reading: { ...initial, now: 1, observedAt: 1 } })
  const edit = step(first.state, 'edit', { ...good, reading: { ...initial, now: 10, observedAt: 2 } })
  assert.equal(edit.effect, 'edit')
  assert.equal(step(edit.state, 'edit', { ...good, reading: { ...initial, now: 9, observedAt: 8 } }).effect, 'none')
  for (const observedAt of [1, 9, 10, 11]) {
    const ready = step(edit.state, 'share', { ...good, reading: { ...initial, now: 12, observedAt } })
    assert.equal(ready.effect, observedAt > 10 ? 'draft' : 'none')
  }
})
