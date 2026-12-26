import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect, inspectAll, type Facts, type WeakerInspect } from './inspection.mts'

test('BO-38 bounded: every inspection of one destination', () => {
  assert.deepEqual(inspectAll(), { count: 27_648, found: [],
    results: { 'unknown-target': 13_824, 'denied': 6_912, 'unreachable': 3_456, 'wrong-target': 1_728, 'no': 1_472, 'unknown': 240, 'yes': 16 } })
  const host: Facts = { enrolled: true, access: true, answers: true, identity: true, kind: 'local', boot: 8,
    capable: true, freeSlots: 1, ageMs: 10, routes: 2, mayStart: true, providerAdmits: false, draining: false }
  assert.deepEqual([inspect(host), inspect({ ...host, freeSlots: null })], [{ fit: 'yes', spare: 1, ageMs: 10, peersAsked: 0 }, { fit: 'unknown', spare: null, ageMs: 10, peersAsked: 0 }])
})

test('BO-38 negative control: each weaker inspection breaks the promise it should keep', () => {
  const reads: Record<WeakerInspect, string> = {
    'show before the identity check': 'facts of another machine', 'show without access': 'shown without access', 'an old sample counts': 'old facts used',
    'unknown slots are free': 'invented slot',
    'a machine needs no boot': 'start on missing facts', 'an unknown tool is there': 'start on missing facts', 'reading permits a start': 'start without permission',
    'a slot for each route': 'invented slot',
    'ask the peers': 'peers asked', 'silence is an empty machine': 'silence shown as facts', 'any connection admits unseen': 'start without room',
    'a draining machine starts work': 'start on a draining machine',
  }
  for (const [weaker, fault] of Object.entries(reads)) assert.ok(inspectAll(weaker as WeakerInspect).found.includes(fault), weaker)
})
