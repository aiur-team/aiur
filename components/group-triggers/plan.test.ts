import assert from 'node:assert/strict'
import test from 'node:test'
import { planAction, windowStart, type Period, type Signal } from './plan.ts'

const MONDAY = Date.UTC(2026, 11, 21), HOUR = 3_600_000, WEEK = 7 * 24 * HOUR
// Fixtures for one weekly checkpoint, reached by a timer and by an event.
const timer: Signal = { scope: 'garden', target: 'weekly-review', subject: 'main', revision: 'h1', enabled: true,
  rule: { name: 'A', period: 'weekly' }, windowUtcMs: MONDAY, occurredMs: MONDAY + 60_000, origin: 'host-timer', signalId: 'fire-1' }
const event: Signal = { ...timer, rule: { name: 'B', topic: 'branch.changed', period: 'weekly' }, topic: 'branch.changed',
  occurredMs: MONDAY + 50 * HOUR, origin: 'github', signalId: 'delivery-9' }

function plan(signal: Signal) {
  const result = planAction(signal)
  assert.ok(typeof result === 'object', String(result))
  return result
}
const key = (signal: Signal) => plan(signal).operationKey

test('timer A and event B in one week are two occurrences of one action', () => {
  assert.equal(new Date(timer.occurredMs).toUTCString(), 'Mon, 21 Dec 2026 00:01:00 GMT')
  assert.equal(key(timer), key(event))
  assert.notEqual(plan(timer).occurrenceId, plan(event).occurrenceId)
  assert.notEqual(key({ ...timer, scope: 'flight' }), key(timer))
  assert.notEqual(key({ ...event, subject: 'docs' }), key(event))
  // The same delivery again is the same occurrence, even if it arrives later.
  assert.deepEqual(plan({ ...event, occurredMs: event.occurredMs + 5 }), plan(event))
})

test('a ready event and a catch-up read ask for one review of H1', () => {
  const ready: Signal = { ...event, scope: 'garden/repo-7', target: 'review', subject: 'pr-12/ticket-3', revision: 'flow-2/round-1/base-b/head-h1',
    rule: { name: 'ready', topic: 'pullRequest.ready' }, topic: 'pullRequest.ready', windowUtcMs: 0 }
  const catchUp: Signal = { ...ready, rule: { name: 'sweep' }, topic: undefined, origin: 'catch-up', signalId: 'read-4' }
  assert.equal(key(ready), key(catchUp))
  assert.notEqual(plan(ready).occurrenceId, plan(catchUp).occurrenceId)
  // Another pull request on the same commit is another review.
  assert.notEqual(key({ ...ready, subject: 'pr-13/ticket-4' }), key(ready))
  assert.notEqual(key({ ...ready, revision: 'flow-2/round-1/base-b/head-h2' }), key(ready))
})

test('a disabled rule or another topic plans nothing', () => {
  assert.equal(planAction({ ...timer, enabled: false }), 'ignored')
  for (const enabled of ['false', 1, null]) assert.equal(planAction({ ...timer, enabled } as unknown as Signal), 'ignored')
  assert.equal(planAction({ ...event, topic: 'comment.added' }), 'ignored')
  assert.equal(planAction({ ...event, topic: undefined }), 'ignored')
  assert.equal(planAction({ ...timer, topic: 'branch.changed' }), 'ignored')
})

test('a signal outside its window plans nothing', () => {
  assert.equal(planAction({ ...timer, occurredMs: MONDAY + WEEK }), 'stale')
  assert.equal(typeof planAction({ ...timer, occurredMs: MONDAY + WEEK - 1 }), 'object')
  assert.equal(typeof planAction({ ...timer, occurredMs: MONDAY }), 'object')
  for (const change of [{ occurredMs: MONDAY - 1 }, { windowUtcMs: MONDAY + 1 }, { windowUtcMs: MONDAY + 24 * HOUR, occurredMs: MONDAY + 25 * HOUR },
    { windowUtcMs: NaN }, { occurredMs: Infinity }, { rule: { name: 'A', period: 'yearly' as Period } }, { rule: { name: 'A', period: 'toString' as Period } }]) {
    assert.equal(planAction({ ...timer, ...change }), 'invalidWindow', JSON.stringify(change))
  }
})

test('a missing identity never becomes a shared key', () => {
  for (const field of ['scope', 'target', 'subject', 'revision', 'origin', 'signalId']) {
    for (const value of ['', ' ', undefined, null, 7]) assert.equal(planAction({ ...timer, [field]: value } as Signal), 'missingIdentity', field)
  }
  for (const name of ['', ' ', '\ud800']) assert.equal(planAction({ ...timer, rule: { name, period: 'weekly' } }), 'missingIdentity')
  assert.equal(planAction({ ...timer, signalId: 'x\udfff' }), 'missingIdentity')
  // Text that contains the separator cannot move into the next field.
  assert.notEqual(key({ ...timer, scope: 'a', target: 'b","c' }), key({ ...timer, scope: 'a","b', target: 'c' }))
})

test('a value that changes between two reads is read once', () => {
  for (const field of ['scope', 'origin', 'signalId'] as const) {
    let reads = 0
    const signal = { ...timer }
    Object.defineProperty(signal, field, { enumerable: true, get: () => reads++ ? timer[field] : '' })
    assert.deepEqual([planAction(signal), reads], ['missingIdentity', 1], field)
  }
})

test('an exclusive target keeps one scope across weeks', () => {
  const next = { windowUtcMs: MONDAY + WEEK, occurredMs: MONDAY + WEEK + 1 }
  const first = plan({ ...timer, exclusive: true }), second = plan({ ...timer, ...next, exclusive: true })
  assert.notEqual(first.operationKey, second.operationKey)
  assert.equal(first.exclusiveScope, second.exclusiveScope)
  assert.notEqual(plan({ ...timer, exclusive: true, scope: 'flight' }).exclusiveScope, first.exclusiveScope)
  assert.equal('exclusiveScope' in plan(timer), false)
})

test('a window start matches the UTC calendar', () => {
  for (const at of [0, MONDAY - 1, MONDAY, Date.UTC(2028, 1, 29, 23, 59), Date.UTC(1969, 11, 31, 5)]) {
    const day = new Date(at), midnight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())
    assert.equal(windowStart('daily', at), midnight)
    assert.equal(windowStart('hourly', at), midnight + day.getUTCHours() * HOUR)
    assert.equal(windowStart('weekly', at), midnight - (day.getUTCDay() + 6) % 7 * 24 * HOUR)
  }
})

test('bounded: two signals share an action or an occurrence exactly when the named parts agree', () => {
  // Two values for each of nine parts, and every pair of the 512 signals.
  const signals = Array.from({ length: 512 }, (_, n) => {
    const at = (bit: number) => (n >> bit) & 1, pick = (bit: number) => 'xy'[at(bit)]
    const windowUtcMs = at(5) ? MONDAY + WEEK : MONDAY
    const parts = { scope: pick(0), target: pick(1), subject: pick(2), revision: pick(3), period: at(4) ? 'hourly' as const : 'weekly' as const,
      windowUtcMs, name: pick(6), origin: pick(7), signalId: pick(8) }
    const { name, period, ...rest } = parts
    return { parts, result: plan({ ...rest, rule: { name, period }, enabled: true, occurredMs: windowUtcMs + 1 }) }
  })
  let pairs = 0
  const agree = (a: object, b: object, fields: string[]) => fields.every(field => a[field as keyof object] === b[field as keyof object])
  for (const a of signals) for (const b of signals) {
    pairs++
    if ((a.result.operationKey === b.result.operationKey) !== agree(a.parts, b.parts, ['scope', 'target', 'subject', 'revision', 'period', 'windowUtcMs']) ||
        (a.result.occurrenceId === b.result.occurrenceId) !== agree(a.parts, b.parts, ['scope', 'name', 'origin', 'signalId'])) assert.fail(JSON.stringify([a, b]))
  }
  assert.equal(pairs, 262_144)
})
