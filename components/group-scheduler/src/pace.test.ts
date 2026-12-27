import assert from 'node:assert/strict'
import test from 'node:test'
import { paceStart, type StartPreview } from './pace.ts'

const minute = 60_000, atMs = 360 * minute
const target = { target: 'app/repo/main', revision: 'settings-1', atMs }
const intake = {
  ...target, window: 13, sampleMs: 15 * minute, horizonMs: 360 * minute, mode: 'finish' as const,
  gap: false, severeSinceMs: null,
}
const keys = (n: number) => Array.from({ length: n }, (_, i) => String(i))
const history = { ...target, fromMs: 0, complete: true, effects: [] }
const spent = { key: 'g1', kind: 'credit' as const, atMs: 0, window: 13 }
const used = { ...history, effects: [spent] }
const pending: StartPreview = {
  ...target, intake, nearReady: keys(20), policy: 'pace', baseIncident: false, eligible: true, history: used,
}
function advice(patch: Partial<StartPreview>) {
  return paceStart({ ...pending, ...patch }).advice
}

test('observe by default, opt into pacing, retain mandatory holds and never offer a place on a stop', () => {
  const stop = { ...pending, intake: { ...intake, mode: 'stop' as const }, history, urgent: true, independent: true }
  assert.equal(advice(stop), 'wait')
  assert.equal(paceStart(stop).hold, true)
  for (const policy of ['observe', undefined] as const) {
    const forecast = { ...stop, policy }
    assert.equal(advice(forecast), 'wait')
    assert.equal(paceStart(forecast).hold, false)
    assert.equal(paceStart({ ...forecast, eligible: false }).hold, true)
  }
  assert.equal(advice({ eligible: false, history, urgent: true }), 'wait')
  assert.equal(advice({ intake: { ...intake, mode: 'normal' }, history: undefined }), 'free')
  for (const window of [null, 0, -1, 1.1]) {
    assert.equal(advice({ intake: { ...intake, mode: 'normal', window } }), 'wait')
  }
})

test('use unique near-ready places, with a tighter limit in an incident or severe backlog', () => {
  assert.equal(advice({ nearReady: [...keys(19), '1'] }), 'free')
  assert.equal(advice({}), 'wait')
  assert.equal(advice({ nearReady: keys(13), baseIncident: true }), 'wait')
  assert.equal(advice({ nearReady: keys(12), baseIncident: true }), 'free')
  assert.equal(advice({ nearReady: keys(13), intake: { ...intake, severeSinceMs: 0 } }), 'wait')
  assert.equal(advice({ nearReady: keys(20), limits: { nearRatio: 2 } }), 'free')
  assert.equal(advice({ limits: { nearRatio: .5 }, history }), 'wait')
})

test('only the original confirmed grant spends credit, repeated landings never refill it twice', () => {
  const earned = { kind: 'landed' as const, atMs: 1, key: 'pr-1', window: 13 }
  const consumed = { ...spent, atMs: 2, key: 'g2' }
  const first = { ...pending, history }
  assert.equal(advice(first), 'credit')
  assert.equal(advice(first), 'credit')
  assert.equal(advice({ history: used }), 'wait')
  assert.equal(advice({ history: { ...used, effects: [spent, spent, earned] } }), 'credit')
  const effects = [spent, earned, consumed, earned]
  assert.equal(advice({ history: { ...used, effects } }), 'wait')
  for (const extra of [{ ...earned, atMs: 3 }, { ...consumed, kind: 'free' as const }, { ...consumed, key: 'g3' }]) {
    assert.equal(advice({ history: { ...used, effects: [...effects, extra] }, urgent: true }), 'wait')
  }
})

test('a landing with zero capacity empties the bank without invalidating future credits', () => {
  const empty = { kind: 'landed' as const, key: 'checked', atMs: 1, window: 0 }
  const earned = { ...empty, key: 'later', atMs: 2, window: 13 }
  const read = (...effects: NonNullable<StartPreview['history']>['effects']) =>
    paceStart({ ...pending, history: { ...history, effects } })
  assert.equal(read(empty).reason, 'await a landing')
  assert.equal(read(spent, empty, earned, empty).advice, 'credit')
  assert.equal(read(spent, empty, earned, { ...spent, key: 'next', atMs: 3 }).reason, 'await a landing')
  assert.equal(read(empty, { ...empty, window: 1 }, earned).reason, 'incomplete grant history')
  for (const kind of ['free', 'credit', 'urgent', 'independent'] as const) {
    assert.equal(read({ ...empty, kind }, earned).reason, 'incomplete grant history')
  }
  for (const window of [-1, .5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(read({ ...empty, window }, earned).reason, 'incomplete grant history')
  }
})

test('only a confirmed landing may explicitly lack a capacity reading', () => {
  const noReading = { key: 'checked', atMs: 1, kind: 'landed' as const, window: null }
  const earned = { ...noReading, key: 'new', atMs: 2, window: 13 }
  const ledger = { ...history, effects: [noReading, earned, noReading] }
  assert.equal(advice({ history: { ...history, effects: [noReading] } }), 'wait')
  assert.equal(advice({ history: ledger }), 'credit')
  assert.equal(advice({ history: { ...ledger, complete: false } }), 'wait')
  assert.equal(advice({ history: ledger, intake: { ...intake, window: null } }), 'wait')
  const malformed = (event: unknown) =>
    advice({ history: { ...history, effects: [noReading, event as typeof noReading, earned] }, urgent: true })
  assert.equal(malformed({ ...noReading, window: 0 }), 'wait')
  assert.equal(malformed({ ...noReading, key: 'grant', kind: 'free' }), 'wait')
  assert.equal(malformed({ key: 'missing', atMs: 1, kind: 'landed' }), 'wait')
})

test('bank at most half a window rounded up, including across a change in capacity', () => {
  const landed = keys(15).map(key => ({ kind: 'landed' as const, key, atMs: 1, window: 13 }))
  const charged = keys(7).map(key => ({ kind: 'credit' as const, key, atMs: 2, window: 13 }))
  const bank = (n: number) => ({ ...history, effects: [...landed, ...charged.slice(0, n)] })
  assert.equal(advice({ history: bank(6) }), 'credit')
  assert.equal(advice({ history: bank(7) }), 'wait')
  const small = landed.map(entry => ({ ...entry, window: 2 }))
  assert.equal(advice({ history: { ...history, effects: [...small, charged[0]] } }), 'wait')
})

test('exceptions obey their own clocks and never override current evidence or hard limits', () => {
  const old = { ...spent, key: 'urgent', kind: 'urgent' as const, atMs: atMs / 2 }
  const last = (age: number) => ({ ...history, effects: [spent, { ...old, atMs: atMs - age }] })
  assert.equal(advice({ history, urgent: true }), 'credit')
  assert.equal(advice({ history: last(180 * minute - 1), urgent: true }), 'wait')
  assert.equal(advice({ history: last(180 * minute), urgent: true }), 'urgent')
  assert.equal(advice({ history: last(90 * minute), urgent: true, limits: { urgentFraction: .25 } }), 'urgent')
  const delay = Math.ceil(2 * intake.horizonMs / intake.window)
  assert.equal(advice({ history: last(delay - 1), independent: true }), 'wait')
  assert.equal(advice({ history: last(delay), independent: true }), 'independent')
  assert.equal(advice({ history: last(delay), independent: true, limits: { independentIntervals: 3 } }), 'wait')
  assert.equal(advice({ history: last(delay), independent: true, eligible: false }), 'wait')
})

test('unknown, expired, mismatched or impossible inputs cannot unlock an exception', () => {
  for (const change of [{ gap: true }, { target: 'other' }, { revision: 'old' }, { atMs: atMs + 1 },
    { atMs: atMs - intake.sampleMs }, { sampleMs: 0 }, { horizonMs: 0 }, { severeSinceMs: atMs + 1 }]) {
    assert.equal(advice({ intake: { ...intake, ...change }, urgent: true, history }), 'wait')
  }
  assert.equal(advice({ history: undefined, urgent: true }), 'wait')
  for (const change of [{ complete: false }, { target: 'other' }, { revision: 'old' },
    { atMs: atMs - 1 }, { fromMs: 1 }, { effects: [{ ...spent, atMs: atMs + 1 }] },
    { effects: [{ ...spent, atMs: 2 }, { ...spent, kind: 'landed' as const, atMs: 1 }] }]) {
    assert.equal(advice({ history: { ...used, ...change }, urgent: true }), 'wait')
  }
  assert.equal(advice({ history: { ...history, complete: 'unknown' as unknown as boolean } }), 'wait')
  assert.equal(advice({ history, intake: { ...intake, mode: 'normal' }, baseIncident: true }), 'wait')
  assert.equal(advice({ history, intake: { ...intake, mode: 'normal', severeSinceMs: 0 } }), 'wait')
  assert.equal(advice({ nearReady: Array(5) }), 'wait')
})

// A two-place bank at W=3. Exhaust every sequence through six events using an independent table.
function replay(renameDuplicate: boolean) {
  let checked = 0
  const action = ['landing', 'grant', 'preview', 'duplicate', 'zero', 'unknown'] as const
  const plus = [1, 2, 2], minus = [-1, 0, 1]
  const snapshot = { ...intake, window: 3 }
  for (let length = 1; length <= 6; length++) {
    for (let code = 0; code < action.length ** length; code++) {
      let expected = 1
      const effects: NonNullable<StartPreview['history']>['effects'][number][] = []
      const trace: string[] = []
      for (let i = 0; i < length; i++) {
        const event = action[Math.floor(code / action.length ** i) % action.length]
        trace.push(event)
        const prior = effects.at(-1)
        if (event === 'duplicate' && prior) {
          effects.push(renameDuplicate ? { ...prior, key: 'copy' + i } : prior)
        }
        if (event === 'zero' || event === 'unknown') {
          effects.push({ key: 'e' + i, atMs: i, kind: 'landed', window: event === 'zero' ? 0 : null })
          if (expected >= 0) expected = 0
        }
        if (event === 'landing' || event === 'grant') {
          effects.push({ key: 'e' + i, atMs: i, kind: event === 'grant' ? 'credit' : 'landed', window: 3 })
          if (expected >= 0) expected = (event === 'grant' ? minus : plus)[expected]
        }
      }
      const actual = advice({ intake: snapshot, history: { ...history, effects } })
      if (actual !== (expected > 0 ? 'credit' : 'wait')) return { trace, expected, actual }
      checked++
    }
  }
  return { checked }
}

test('bounded grant histories distinguish previews, confirmed starts and repeated notifications', () => {
  assert.deepEqual(replay(false), { checked: 55986 })
  const negative = replay(true)
  assert.ok(negative.trace?.includes('duplicate'))
})
