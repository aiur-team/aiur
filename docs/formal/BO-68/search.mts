import assert from 'node:assert/strict'
import test from 'node:test'
import { type Store, rules, type Rules, enroll, revoke, mayRead, approve, start } from './rules.mts'

const flags = [false, true]

/** Tries every read of a project. */
export function checkReads(rule: typeof mayRead) {
  let reads = 0
  for (const live of flags)
    for (const online of flags)
      for (const project of ['P', 'Q'] as const)
        for (const instance of ['I', 'J'] as const)
          for (const granted of flags)
            for (const there of flags) {
              const found = rule({ live, online, project, instance, granted, there }),
                mine = project + instance === 'PI' && granted
              if (online && !live) assert.equal(found, 'denied', 'told a revoked device something')
              else if (online && !mine) assert.equal(found, 'hidden', 'spoke about a project without its grant')
              if (found === 'shown') assert.ok(online && there, 'showed something that is not there')
              assert.equal(
                found,
                !online ? 'unavailable' : !live ? 'denied' : !mine ? 'hidden' : there ? 'shown' : 'unavailable',
                'wrong reason'
              )
              reads++
            }
  return reads
}

/** Searches every reachable state of the store. */
export function explore(allow: Rules) {
  const queue = [start],
    seen = new Set([JSON.stringify(start)])
  let recovered = 0
  for (const store of queue) {
    const { approvals, pairings, receipts, now } = store,
      next: Store[] = [{ ...store, now: 700 }]
    // The parts of a finished pairing belong together.
    for (const name of ['first', 'second', 'child'] as const)
      assert.equal(
        receipts.filter(item => item.approval === name).length,
        Number(approvals[name]?.used ?? false),
        'the parts were not written together'
      )
    assert.equal(pairings.length, receipts.length, 'the parts were not written together')
    for (const item of pairings)
      if (item.live && item.parent !== null)
        assert.ok(
          pairings.some(other => other.number === item.parent && other.live),
          'a dependent device outlived its pairing'
        )
    assert.ok(pairings.filter(item => item.live && item.device === 'phone').length <= 1, 'two live pairings for one device')
    if (!approvals.second) next.push({ ...store, approvals: { ...approvals, second: { ...approve('phone'), expires: 900 } } })
    const phone = pairings.find(item => item.live && item.device === 'phone')
    if (!approvals.child && phone)
      next.push({ ...store, approvals: { ...approvals, child: { ...approve('watch', phone.number), expires: 900 } } })
    for (const { number } of pairings) {
      const after = revoke(store, number, allow)
      for (const [index, item] of pairings.entries())
        assert.equal(
          after.pairings[index].live,
          item.live && item.number !== number && item.parent !== number,
          'ended the wrong pairing, or not enough'
        )
      next.push(after)
    }
    for (const peer of ['phone', 'watch', 'stranger'] as const)
      for (const operation of ['one', 'two', 'three'] as const)
        for (const name of ['first', 'second', 'child'] as const)
          for (const gateway of ['g', 'h'])
            for (const course of ['answered', 'reply lost', 'interrupted'] as const) {
              const request = { operation, approval: name, gateway },
                { store: after, outcome: told } = enroll(store, peer, request, course, allow),
                // What the store decided, whatever the caller learned.
                outcome = allow.enroll(store, peer, request),
                approval = approvals[name]

              if (course === 'answered') assert.deepEqual(told, outcome, 'hid an answer')
              const right = approval && approval.device === peer && gateway === 'g',
                own = receipts.find(item => item.operation === operation)
              if (!right) assert.deepEqual([after, outcome], [store, 'mismatch'], 'a wrong device or gateway got somewhere')
              if (typeof outcome === 'object' && outcome.made) {
                assert.ok(right && !approval.used, 'used an approval twice')
                assert.ok(now < approval.expires, 'used an expired approval')
                assert.ok(!own, 'one operation made two pairings')
                assert.ok(
                  approval.parent === null || pairings.some(item => item.number === approval.parent && item.live),
                  'paired below a revoked device'
                )
              } else assert.equal(after, store, 'changed something while refusing')
              if (typeof outcome === 'object' && !outcome.made) {
                assert.ok(own?.approval === name && own.pairing === outcome.pairing, 'returned the pairing of another request')
                assert.ok(
                  pairings.some(item => item.number === outcome.pairing && item.live),
                  'an old receipt revived a pairing'
                )
                recovered++
              }
              if (right && own?.approval === name && pairings.some(item => item.number === own.pairing && item.live))
                assert.ok(typeof outcome === 'object', 'hid the original pairing')
              if (typeof told === 'object')
                assert.ok(
                  after.pairings.some(item => item.number === told.pairing && item.live),
                  'promised a pairing that does not exist'
                )
              next.push(after)
              // The same request again, after an interruption or a lost reply.
              if (typeof outcome === 'object')
                assert.ok(
                  typeof enroll(after, peer, request, 'answered', allow).outcome === 'object',
                  'stuck after an interruption'
                )
            }
    for (const item of next) {
      const text = JSON.stringify(item)
      if (!seen.has(text)) {
        seen.add(text)
        queue.push(item)
      }
    }
  }
  assert.ok(recovered > 0, 'nobody can recover')
  return seen.size
}

test('exhaustive: 64 reads show only the granted project on its own instance', () => assert.equal(checkReads(mayRead), 64))

test('exhaustive: one approval, one pairing, and nothing survives its parent', () => assert.equal(explore(rules), 448))
