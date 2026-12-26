import assert from 'node:assert/strict'
import test from 'node:test'
import { deliver } from './fixtures.mts'
import { preview, type World, type Event, start, facts, step } from './rules.mts'

const run = (events: readonly Event[]) => events.reduce((world, event) => step(world, event), start)

test('allowed: each subscribed device gets one alert, and the answer withdraws it once', () => {
  const both = run([deliver('phone', 'needed'), deliver('desk', 'needed'), deliver('phone', 'needed')])
  assert.equal(both.sent.length, 2)
  const closed = [
    { type: 'answered' } as const,
    deliver('phone', 'closed'),
    deliver('phone', 'closed'),
    deliver('phone', 'needed')
  ].reduce((world: World, event: Event) => step(world, event), both)
  assert.deepEqual(
    closed.sent.map(receipt => receipt.withdrawn),
    [true, false]
  )
})

test('refused: an answered Request, an old revision, a device without subscription, and a withdrawal without an alert', () => {
  for (const before of [
    [{ type: 'answered' }],
    [{ type: 'new revision' }],
    [{ type: 'phone unsubscribes' }],
    [{ type: 'access ends' }],
    [{ type: 'phone revoked' }]
  ] as const) {
    assert.deepEqual(run([...before, deliver('phone', 'needed')]).sent, [])
  }
  assert.deepEqual(run([deliver('desk', 'needed'), { type: 'answered' }, deliver('phone', 'closed')]).sent, [
    { request: 'r1', device: 'desk', pairing: 1, rev: 1, withdrawn: false }
  ])
  assert.equal(preview(facts(run([{ type: 'status lost' }]), 'phone', 'needed', 1)), 'refresh')
})

test('recovery: a lost receipt holds until it is read, and a second pairing gets no old withdrawal', () => {
  const lost = run([deliver('phone', 'needed', 1, 'lost')])
  assert.equal(step(lost, deliver('phone', 'needed')), lost)
  const read = step(lost, { type: 'receipts read' })
  assert.equal(step(read, deliver('phone', 'needed')), read)
  const again = run([deliver('phone', 'needed'), { type: 'phone revoked' }, { type: 'phone paired again' }])
  const old = preview(facts(run([deliver('phone', 'needed')]), 'desk', 'needed', 1)),
    fresh = preview(facts(again, 'phone', 'needed', 1))
  assert.ok(typeof old === 'object' && typeof fresh === 'object' && old.key !== fresh.key)
  assert.equal(step(again, { type: 'answered' }).sent.length, 1)
  assert.deepEqual(step(step(again, { type: 'answered' }), deliver('phone', 'closed')).sent, again.sent)
})

test('recovery: withdrawing one of two Requests leaves the other alert, also after the phone unsubscribed', () => {
  const both = run([deliver('phone', 'needed'), deliver('phone', 'needed', 1, 'kept', 'r2')])
  assert.deepEqual(
    both.sent.map(receipt => receipt.request),
    ['r1', 'r2']
  )
  const after: Event[] = [{ type: 'phone unsubscribes' }, { type: 'answered' }]
  const quiet = after.reduce((world, event) => step(world, event), both),
    one = step(quiet, deliver('phone', 'closed'))
  assert.deepEqual(
    one.sent.map(receipt => receipt.withdrawn),
    [true, false]
  )
  assert.equal(step(one, deliver('phone', 'closed', 1, 'kept', 'r2')), one)
})
