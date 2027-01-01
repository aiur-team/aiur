// The same hosts go through the BO-30 model and through the real place and rankHosts. Offline: all offers, measurements and times are made up, and nothing starts.
// Bounds: one task, two or three fresh, funded, unpinned CPU hosts, checked at 5 in [0,10). Priority unset, 0 or 1, one or two slots, and a saving of 0 ms, 5 ms or missing.
// No approved gateway and no shared limit. The model knows only whether a host saves time, so two different savings above 0 are outside.
import assert from 'node:assert/strict'
import test from 'node:test'
import { rankHosts as reference, type Weaker } from '../../../docs/formal/BO-30/hosts.mts'
import { place, type Host } from '../src/place.ts'
import { rankHosts, type Handoff } from '../src/targets.ts'

type Kind = { priority?: number, slots: number, savedMs?: number }
type Named = Kind & { gateway: string }
const kinds: Kind[] = [undefined, 0, 1].flatMap(priority => [1, 2].flatMap(slots => [0, 5, undefined].map(savedMs => ({ priority, slots, savedMs }))))
const named = (...hosts: Kind[]): Named[] => hosts.map((host, i) => ({ ...host, gateway: 'ABC'[i] }))

function model(hosts: readonly Named[], weaker?: Weaker) {
  const offers = hosts.map(({ gateway, priority, slots, savedMs }) =>
    ({ gateway, instance: 'i', fresh: true, priority, slots, has: ['cpu'], near: savedMs === undefined ? undefined : savedMs > 0 }))
  return reference({ needs: ['cpu'], funded: { A: true, B: true, C: true } }, { offers, limits: {} }, weaker).usable[0].gateway
}

function real(hosts: readonly Named[]) {
  const time = { observedMs: 0, validUntilMs: 10 }, target = (gateway: string) => ({ gateway, binding: { host: 'machine ' + gateway, instance: 'i', boot: '1' }, optionId: 'worker' })
  const offers = hosts.map(({ gateway, priority, slots }): Host =>
    ({ ...target(gateway), ...time, budget: 'budget ' + gateway, sampleId: 's1', slots, capabilities: ['cpu'], ...(priority !== undefined && { priority }) }))
  const handoffs = hosts.flatMap(({ gateway, savedMs }): Handoff[] => savedMs === undefined ? [] : [{ ...target(gateway), ...time, work: 'w', savedMs }])
  const answer = place({ revision: 'q1', atMs: 5, offers, rankWork: ([task]) => task, rankHosts: (task, matching) => rankHosts(task, matching, { atMs: 5, handoffs }),
    tasks: [{ work: 'w', initiative: 'a', urgency: 1, order: 1, eligible: true, requires: ['cpu'], routes: hosts.map(({ gateway }) => ({ ...target(gateway), funded: true, fit: 'yes' })) }] })
  assert('gateway' in answer, answer.hold)
  assert.deepEqual(answer.excluded, [])
  return answer.gateway
}

/** How many choices there are and in how many the two disagree. */
function compare(size: 2 | 3, turn: (hosts: Named[]) => Named[], weaker?: Weaker) {
  let count = 0, different = 0
  for (const a of kinds) for (const b of kinds) for (const c of size === 3 ? kinds : [undefined]) {
    const hosts = turn(named(a, b, ...c ? [c] : []))
    count++
    if (model(hosts, weaker) !== real(hosts)) different++
  }
  return [count, different]
}
const given = (hosts: Named[]) => hosts, reversed = (hosts: Named[]) => hosts.toReversed()
const old = 'every usable host needs a measurement'

test('a smaller host without a measurement leaves the saving of the tied hosts in place', () => {
  const [a, b, c] = named({ priority: 1, slots: 1 }, { priority: 1, slots: 2, savedMs: 0 }, { priority: 1, slots: 2, savedMs: 5 })
  for (const turn of [given, reversed]) for (const [hosts, answer] of [[[a, b, c], 'C'], [[b, c], 'C'], [[{ ...a, slots: 2 }, b, c], 'A']] as const) {
    assert.equal(real(turn([...hosts])), answer)
    assert.equal(model(turn([...hosts])), answer)
  }
  assert.equal(model([a, b, c], old), 'B')
})

test('place and the model choose the same host in every pair and every triple', () => {
  assert.deepEqual([compare(2, given), compare(3, given)], [[324, 0], [5832, 0]])
})

test('the same holds for the reversed input', () => {
  assert.deepEqual([compare(2, reversed), compare(3, reversed)], [[324, 0], [5832, 0]])
})

test('negative control: the earlier rule of the model passes every pair and fails 45 triples', () => {
  for (const turn of [given, reversed]) assert.deepEqual([compare(2, turn, old), compare(3, turn, old)], [[324, 0], [5832, 45]])
})
