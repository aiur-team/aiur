import assert from 'node:assert/strict'
import test from 'node:test'
import { type Facts, type Notice, keyOf, preview } from './rules.mts'
import { checkKeys, explore } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkKeys((...parts) => parts.join('/')), /two alerts share a key/)
  fails(
    () =>
      checkKeys((project, recipient, request, device, pairing, rev) =>
        keyOf(project, recipient, request, device, pairing, rev, 'alert')
      ),
    /two alerts share a key/
  )
  const weaker: [(seen: Facts) => Notice, RegExp][] = [
    // Trusting the event, not the state at the moment of sending.
    [
      seen => preview({ ...seen, status: seen.event === 'needed' && seen.status === 'closed' ? 'open' : seen.status }),
      /alerted for something settled/
    ],
    [seen => preview({ ...seen, current: seen.event === 'needed' ? seen.rev : seen.current }), /alerted for something settled/],
    [seen => preview({ ...seen, status: seen.status === 'unknown' ? 'open' : seen.status }), /sent without knowing enough/],
    // Reading a gap as "nothing was sent".
    [seen => preview({ ...seen, receipts: seen.receipts === 'incomplete' ? [] : seen.receipts }), /sent without knowing enough/],
    [seen => preview({ ...seen, access: true }), /sent to a device without access/],
    [seen => preview({ ...seen, paired: true }), /sent to a device without access/],
    [seen => preview({ ...seen, subscribed: true }), /alerted without a subscription/],
    [
      seen => preview({ ...seen, receipts: seen.event === 'needed' && seen.receipts !== 'incomplete' ? [] : seen.receipts }),
      /alerted twice/
    ],
    // Taking any pairing, or any device, as this one.
    [
      seen =>
        preview({
          ...seen,
          receipts:
            seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, pairing: seen.pairing }))
        }),
      /missed an alert|withdrew nothing/
    ],
    [
      seen =>
        preview({
          ...seen,
          receipts:
            seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, device: seen.device }))
        }),
      /missed an alert|withdrew nothing/
    ],
    [
      seen =>
        seen.event === 'closed' ? preview({ ...seen, status: seen.status === 'open' ? 'closed' : seen.status }) : preview(seen),
      /withdrew an alert that is still needed/
    ],
    [
      seen =>
        preview({
          ...seen,
          receipts:
            seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, withdrawn: false }))
        }),
      /withdrew twice/
    ],
    [seen => (seen.event === 'closed' ? 'skip' : preview(seen)), /missed a withdrawal/]
  ]
  for (const [rule, reason] of weaker) fails(() => explore(rule), reason)
  // Matching a receipt, or building a key, without the Request.
  const sameRequest = (seen: Facts): Facts['receipts'] =>
    seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, request: seen.request }))
  fails(
    () => explore(seen => preview({ ...seen, receipts: sameRequest(seen) }), 'two Requests'),
    /missed an alert|withdrew nothing/
  )
  fails(
    () => checkKeys((project, recipient, _request, ...rest) => keyOf(project, recipient, 'r', ...rest)),
    /two alerts share a key/
  )
  assert.equal(
    explore(seen => preview({ ...seen }), 'two Requests'),
    512
  )
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(
    checkKeys((...parts) => keyOf(...parts)),
    5184
  )
  assert.equal(
    explore(seen => preview({ ...seen })),
    12_512
  )
})
