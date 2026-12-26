import assert from 'node:assert/strict'
import test from 'node:test'
import { deliver } from './fixtures.mts'
import { keyOf, key, preview, type Event, start, facts, step } from './rules.mts'

/** Compares all pairs of keys. */
export function checkKeys(rule: typeof keyOf) {
  const parts = ['a', 'a/b', 'b', 'a","b'],
    all: { id: string; key: string }[] = []
  for (const project of ['p', 'p/a'])
    for (const recipient of ['a', 'a/a'])
      for (const device of parts.slice(0, 3))
        for (const pairing of [1])
          for (const [rev, effect] of [
            [1, 'alert'],
            [1, 'withdraw'],
            [11, 'alert']
          ] as const)
            all.push({
              id: [project, recipient, device, pairing, rev, effect].map(part => String(part).length + ':' + part).join(),
              key: rule(project, recipient, device, pairing, rev, effect)
            })
  for (const one of all) for (const two of all) assert.equal(one.key === two.key, one.id === two.id, 'two alerts share a key')
  return all.length ** 2
}

/** Searches every reachable state and judges it by what the relay really admitted. */
export function explore(rule: typeof preview) {
  const events: Event[] = [
    ...(
      [
        'answered',
        'new revision',
        'status lost',
        'status read',
        'access ends',
        'phone revoked',
        'phone paired again',
        'phone unsubscribes',
        'receipts read'
      ] as const
    ).map(type => ({ type }))
  ]
  for (const receipt of ['kept', 'lost'] as const)
    for (const event of ['needed', 'closed'] as const)
      events.push(deliver('phone', event, 1, receipt), deliver('phone', event, 2, receipt), deliver('desk', event, 1, receipt))
  const queue = [start],
    seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    for (const event of events) {
      const next = step(world, event, rule)
      if (event.type === 'deliver') {
        const { device, rev } = event,
          phone = device === 'phone',
          pairing = phone ? world.phone.pairing : 1
        const added = next.sent.length > world.sent.length,
          taken = next.sent.filter((receipt, index) => receipt.withdrawn && !world.sent[index]?.withdrawn)
        const mine = world.sent.filter(
            receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev
          ),
          current = world.open && rev === world.current
        if (added || taken.length) {
          assert.ok(world.access && (!phone || world.phone.paired), 'sent to a device without access')
          assert.ok(world.known && world.complete, 'sent without knowing enough')
        }
        if (added) {
          assert.ok(current, 'alerted for something settled')
          assert.ok(!phone || world.phone.subscribed, 'alerted without a subscription')
          assert.equal(mine.length, 0, 'alerted twice')
        }
        if (taken.length) assert.ok(!current, 'withdrew an alert that is still needed')
        assert.ok(
          taken.length <= 1 &&
            taken.every(receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev),
          'withdrew the alert of someone else'
        )
        // Whoever may be told is told, and nothing stays that should go.
        if (world.access && world.known && world.complete && (!phone || world.phone.paired)) {
          if (event.event === 'needed' && current && !mine.length && (!phone || world.phone.subscribed))
            assert.ok(added, 'missed an alert')
          if (event.event === 'closed' && !current && mine.some(receipt => !receipt.withdrawn))
            assert.equal(taken.length, 1, 'missed a withdrawal')
        }
      }
      const text = JSON.stringify(next)
      if (!seen.has(text)) {
        seen.add(text)
        queue.push(next)
      }
    }
    // A withdrawal has to name an alert, and never the same key.
    for (const device of ['phone', 'desk'] as const)
      for (const rev of [1, 2]) {
        const notice = rule(facts(world, device, 'closed', rev))
        if (typeof notice === 'object')
          assert.ok(
            notice.effect === 'withdraw' &&
              notice.key !== notice.original &&
              world.sent.some(receipt => receipt.device === device && receipt.rev === rev),
            'withdrew nothing'
          )
        const pairing = device === 'phone' ? world.phone.pairing : 1
        if (typeof notice === 'object')
          assert.ok(
            !world.sent.some(
              receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev && receipt.withdrawn
            ),
            'withdrew twice'
          )
      }
  }
  return seen.size
}

test('exhaustive: no two alerts share a key', () => assert.equal(checkKeys(keyOf), 1296))

test('exhaustive: one alert and one withdrawal for each pairing and revision', () => assert.equal(explore(preview), 12_512))
