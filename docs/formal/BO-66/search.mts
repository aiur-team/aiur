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
        for (const request of ['r', 'r/a'])
          for (const [rev, effect] of [
            [1, 'alert'],
            [1, 'withdraw'],
            [11, 'alert']
          ] as const)
            all.push({
              id: [project, recipient, request, device, 1, rev, effect].map(part => String(part).length + ':' + part).join(),
              key: rule(project, recipient, request, device, 1, rev, effect)
            })
  for (const one of all) for (const two of all) assert.equal(one.key === two.key, one.id === two.id, 'two alerts share a key')
  return all.length ** 2
}

/**
 * Searches every reachable state and judges it by what the relay really admitted. The first world follows one Request
 * over two revisions, devices and pairings. The second follows two Requests that both begin at revision 1.
 */
export function explore(rule: typeof preview, world: 'one Request' | 'two Requests' = 'one Request') {
  const one = world === 'one Request'
  const events: Event[] = [
    ...(
      [
        'answered',
        'status lost',
        'status read',
        'access ends',
        'phone unsubscribes',
        'receipts read',
        ...(one ? (['new revision', 'phone revoked', 'phone paired again'] as const) : (['second answered'] as const))
      ] as const
    ).map(type => ({ type }))
  ]
  for (const receipt of ['kept', 'lost'] as const)
    for (const event of ['needed', 'closed'] as const)
      events.push(
        deliver('phone', event, 1, receipt),
        ...(one
          ? [deliver('phone', event, 2, receipt), deliver('desk', event, 1, receipt)]
          : [deliver('phone', event, 1, receipt, 'r2')])
      )
  const queue = [start],
    seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    for (const event of events) {
      const next = step(world, event, rule)
      if (event.type === 'deliver') {
        const { request, device, rev } = event,
          phone = device === 'phone',
          pairing = phone ? world.phone.pairing : 1
        const added = next.sent.length > world.sent.length,
          taken = next.sent.filter((receipt, index) => receipt.withdrawn && !world.sent[index]?.withdrawn)
        const mine = world.sent.filter(
            receipt =>
              receipt.request === request && receipt.device === device && receipt.pairing === pairing && receipt.rev === rev
          ),
          current = request === 'r1' ? world.open && rev === world.current : world.secondOpen && rev === 1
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
            taken.every(
              receipt =>
                receipt.request === request && receipt.device === device && receipt.pairing === pairing && receipt.rev === rev
            ),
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
      for (const [rev, request] of [
        [1, 'r1'],
        [2, 'r1'],
        [1, 'r2']
      ] as const) {
        const notice = rule(facts(world, device, 'closed', rev, request))
        if (typeof notice === 'object')
          assert.ok(
            notice.effect === 'withdraw' &&
              notice.key !== notice.original &&
              world.sent.some(receipt => receipt.request === request && receipt.device === device && receipt.rev === rev),
            'withdrew nothing'
          )
        const pairing = device === 'phone' ? world.phone.pairing : 1
        if (typeof notice === 'object')
          assert.ok(
            !world.sent.some(
              receipt =>
                receipt.request === request &&
                receipt.device === device &&
                receipt.pairing === pairing &&
                receipt.rev === rev &&
                receipt.withdrawn
            ),
            'withdrew twice'
          )
      }
  }
  return seen.size
}

test('exhaustive: no two alerts share a key', () => assert.equal(checkKeys(keyOf), 5184))

test('exhaustive: one alert and one withdrawal for each pairing and revision', () => assert.equal(explore(preview), 12_512))

test('exhaustive: two Requests with the same revision never share an alert', () =>
  assert.equal(explore(preview, 'two Requests'), 512))
