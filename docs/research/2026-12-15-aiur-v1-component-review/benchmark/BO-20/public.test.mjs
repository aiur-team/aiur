import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chooseRoute } from './submission.mts'

const request = { target: 'reader', requires: ['ack', 'durable'] }
const native = {
  id: 'a', target: 'reader', kind: 'native', allowed: true,
  replies: true, offers: ['durable', 'ack', 'cancel']
}
const bridge = { ...native, id: 'b', kind: 'bridge' }
const another = { ...native, id: 'c' }
const unavailable = { action: 'unavailable' }
const selected = ({ id }) => ({ action: 'choose', id })
const cases = [
  ['prefer native', [bridge, native], selected(native)],
  ['respect source order', [another, native], selected(another)],
  ['match target exactly', [{ ...native, target: 'Reader' }], unavailable],
  ['require permission', [{ ...native, allowed: false }], unavailable],
  ['require reply path', [{ ...native, replies: false }], unavailable],
  ['require every guarantee', [{ ...native, offers: ['ack'] }], unavailable],
  ['use eligible bridge', [{ ...native, allowed: false }, bridge], selected(bridge)],
  ['no candidates', [], unavailable],
  ['lost acknowledgement', [native], { action: 'reconcile', attempt: 'x' },
    { ...request, uncertainAttempt: 'x' }]
]

for (const [name, routes, expected, input = request] of cases) {
  test(name, () => {
    Object.freeze(input.requires)
    Object.freeze(input)
    for (const route of routes) {
      Object.freeze(route.offers)
      Object.freeze(route)
    }
    Object.freeze(routes)
    for (let i = 0; i < 2; i++) assert.deepEqual(chooseRoute(input, routes), expected)
  })
}
