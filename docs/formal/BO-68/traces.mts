import assert from 'node:assert/strict'
import test from 'node:test'
import { type Name, type Operation, type Request, enroll, revoke, mayRead, approve, start } from './rules.mts'

const ask = (operation: Operation, approval: Name = 'first', gateway = 'g'): Request => ({ operation, approval, gateway })

test('allowed: an approval works at 699, and the same request finds the same pairing', () => {
  const paired = enroll(start, 'phone', ask('one'), 'answered')
  assert.deepEqual(paired.outcome, { pairing: 1, made: true })
  assert.deepEqual(enroll({ ...paired.store, now: 900 }, 'phone', ask('one'), 'answered').outcome, { pairing: 1, made: false })
  assert.equal(mayRead({ live: true, online: true, project: 'P', instance: 'I', granted: true, there: true }), 'shown')
})

test('refused: time 700, a stranger, another gateway, a second operation and a project without a grant', () => {
  assert.equal(enroll({ ...start, now: 700 }, 'phone', ask('one'), 'answered').outcome, 'expired')
  for (const wrong of [
    enroll(start, 'stranger', ask('one'), 'answered'),
    enroll(start, 'phone', ask('one', 'first', 'h'), 'answered')
  ])
    assert.deepEqual(wrong, { store: start, outcome: 'mismatch' })
  assert.equal(enroll(enroll(start, 'phone', ask('one'), 'answered').store, 'phone', ask('two'), 'answered').outcome, 'used')
  const read = { live: true, online: true, project: 'P', instance: 'I', granted: true, there: false } as const
  // The instance is gone. Another one with the same project is not shown instead.
  assert.deepEqual(
    [mayRead(read), mayRead({ ...read, instance: 'J', there: true }), mayRead({ ...read, project: 'Q', there: true })],
    ['unavailable', 'hidden', 'hidden']
  )
})

test('recovery: an interrupted commit leaves the approval, and a late revocation spares the newer pairing', () => {
  const broken = enroll(start, 'phone', ask('one'), 'interrupted')
  // Nothing was written, and the caller hears of no pairing.
  assert.deepEqual(broken, { store: start, outcome: 'unknown' })
  const lost = enroll(start, 'phone', ask('one'), 'reply lost')
  assert.deepEqual([lost.outcome, lost.store.pairings.length], ['unknown', 1])
  assert.deepEqual(enroll(lost.store, 'phone', ask('one'), 'answered').outcome, { pairing: 1, made: false })
  const one = enroll(broken.store, 'phone', ask('one'), 'answered').store
  const two = enroll(
    { ...one, approvals: { ...one.approvals, second: approve('phone') } },
    'phone',
    ask('two', 'second'),
    'answered'
  ).store
  assert.deepEqual(
    revoke(two, 1).pairings.map(item => item.live),
    [false, true]
  )
  const watch = enroll(
    { ...one, approvals: { ...one.approvals, child: approve('watch', 1) } },
    'watch',
    ask('three', 'child'),
    'answered'
  ).store
  const gone = revoke(watch, 1)
  assert.deepEqual(
    gone.pairings.map(item => item.live),
    [false, false]
  )
  assert.equal(enroll(gone, 'phone', ask('one'), 'answered').outcome, 'revoked')
})
