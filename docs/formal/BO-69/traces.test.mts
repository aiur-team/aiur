import assert from 'node:assert/strict'
import test from 'node:test'
import { read } from './fixtures.mts'
import { nothing, provider, inspect, type Event, start, step } from './rules.mts'

const run = (list: readonly Event[]) => list.reduce((world, event) => step(world, event), start)

test('allowed: two submissions of one key make one call, and a recorded answer is read', () => {
  const sent = run(['submit', 'submit'])
  assert.deepEqual([sent.calls, read(sent)], [1, { admission: 'accepted', provider: 'unknown' }])
  assert.deepEqual(read(step(sent, 'accepts')), { admission: 'accepted', provider: 'accepted' })
  assert.deepEqual(read(step(sent, 'rejects')), { admission: 'accepted', provider: 'failed' })
})

test('refused: another sender looks up nothing, and an unclear error is not a failure', () => {
  let looks = 0
  assert.equal(
    inspect(false, 0, () => {
      looks++
      return null
    }),
    'denied'
  )
  assert.equal(looks, 0)
  assert.deepEqual(read(run(['submit', 'connection breaks'])), { admission: 'accepted', provider: 'unknown' })
  assert.deepEqual(
    inspect(true, 86_399, () => ({ stage: 'retry', sentAt: 0 })),
    { admission: 'accepted', provider: 'unknown', hint: 'retryable' }
  )
  assert.deepEqual(
    inspect(true, 86_400, () => ({ stage: 'delivered', sentAt: 0 })),
    nothing
  )
  assert.equal(
    inspect(true, 0, () => 'broken'),
    'unavailable'
  )
})

test('recovery: after a lost answer, a day and a removed row the alert stays unknown and is not sent again', () => {
  const lost = run(['submit, reply lost', 'accepts, not recorded', 'a day passes', 'row removed'])
  assert.deepEqual([read(lost), lost.truth], [nothing, 'accepted'])
  assert.equal(step(lost, 'submit'), lost)
})

test('recovery: two copies are in flight, and only one reaches the provider', () => {
  const both = run(['two submit at once', 'a copy arrives', 'a copy arrives'])
  assert.deepEqual([both.calls, both.inFlight, read(both)], [1, 0, { admission: 'accepted', provider: 'unknown' }])
  // The row is gone after a day. The second copy still comes, and is refused for its age.
  const late = run([
    'two submit at once',
    'a copy arrives',
    'accepts, not recorded',
    'a day passes',
    'row removed',
    'a copy arrives'
  ])
  assert.deepEqual([late.calls, late.row, read(late)], [1, null, nothing])
})
