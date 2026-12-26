import assert from 'node:assert/strict'
import test from 'node:test'
import { read } from './fixtures.mts'
import { provider, inspect, type Event, start, rules, type Rules, step } from './rules.mts'

const events: Event[] = [
  'submit',
  'submit, reply lost',
  'two submit at once',
  'a copy arrives',
  'accepts',
  'accepts, not recorded',
  'rejects',
  'connection breaks',
  'a day passes',
  'row removed',
  'registration ends'
]

const flags = [false, true]

/** Reads receipts of every stage and age. */
export function checkLooks(rule: typeof inspect) {
  let count = 0
  const stages = ['queued', 'retry', 'delivered', 'unregistered', 'rejected', 'error'] as const
  for (const registered of flags)
    for (const now of [0, 1, 86_399, 86_400, 86_401, 200_000])
      for (const sentAt of [0, 1, 86_400])
        for (const row of [...stages.map(stage => ({ stage, sentAt })), null, 'broken'] as const) {
          let looks = 0
          const found = rule(registered, now, () => {
              looks++
              return row
            }),
            fresh = row !== null && row !== 'broken' && now >= sentAt && now < sentAt + 86_400
          if (!registered) assert.deepEqual([found, looks], ['denied', 0], 'looked without access')
          else if (row === 'broken') assert.equal(found, 'unavailable', 'read a broken store as empty')
          else if (!fresh)
            assert.deepEqual(found, { admission: 'unknown', provider: 'unknown' }, 'trusted an old or missing receipt')
          else {
            assert.ok(typeof found === 'object' && found.admission === 'accepted', 'lost an admission')
            const clear = { delivered: 'accepted', unregistered: 'gone', rejected: 'failed' }[row.stage as string] ?? 'unknown'
            assert.equal(found.provider, clear, clear === 'unknown' ? 'made up a provider answer' : 'changed a provider answer')
            assert.equal(found.hint, row.stage === 'retry' ? 'retryable' : undefined, 'wrong hint')
          }
          count++
        }
  return count
}

/** Searches every reachable state and compares it with the real provider calls. */
export function explore(allow: Rules) {
  const queue = [start],
    seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    const found = read(world, allow)
    assert.ok(world.calls <= 1, 'called the provider twice')
    if (typeof found === 'object') {
      if (found.provider === 'accepted') assert.equal(world.truth, 'accepted', 'claimed an answer that never came')
      if (found.provider === 'failed') assert.equal(world.truth, 'rejected', 'claimed an answer that never came')
      if (found.admission === 'accepted') assert.ok(world.calls === 1 && !world.old, 'claimed an admission that nobody can show')
    }
    assert.equal(found === 'denied', !world.registered, 'answered someone without a registration')
    for (const event of events) {
      const next = step(world, event, allow),
        text = JSON.stringify(next)
      if (next.calls > world.calls) {
        assert.ok(world.registered, 'sent to a device that was removed')
        assert.ok(event === 'a copy arrives' || !world.intent, 'sent again without an answer')
        assert.equal(world.calls, 0, 'called the provider twice')
        assert.ok(!world.old, 'took a copy that is too old')
      }
      if (event === 'a copy arrives' && world.inFlight && world.registered && !world.old)
        assert.equal(next.calls, 1, 'lost both copies')
      if (next.inFlight > world.inFlight) assert.ok(!world.intent, 'sent again without an answer')
      if (event.startsWith('submit') && world.registered && !world.intent)
        assert.equal(next.calls, 1, 'refused the first submission')
      if (!seen.has(text)) {
        seen.add(text)
        queue.push(next)
      }
    }
  }
  return seen.size
}

test('exhaustive: looks at receipts of every stage and age', () => assert.equal(checkLooks(inspect), 288))

test('exhaustive: one provider call for each key in every reachable state', () => assert.equal(explore(rules), 64))
