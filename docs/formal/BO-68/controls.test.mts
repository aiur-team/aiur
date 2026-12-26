import assert from 'node:assert/strict'
import test from 'node:test'
import { type Device, type Name, type Approval, type Store, type Request, rules, type Rules, enroll, mayRead } from './rules.mts'
import { checkReads, explore } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkReads(read => mayRead({ ...read, live: true })), /told a revoked device something/)
  fails(() => checkReads(read => mayRead({ ...read, granted: true })), /spoke about a project without its grant/)
  // Moving to another instance of the same project, or trusting the pairing alone.
  fails(() => checkReads(read => mayRead({ ...read, instance: 'I' })), /spoke about a project without its grant/)
  fails(() => checkReads(read => mayRead({ ...read, project: 'P' })), /spoke about a project without its grant/)
  fails(() => checkReads(read => mayRead({ ...read, there: true })), /showed something that is not there/)
  const change = (part: (store: Store, peer: Device, request: Request) => [Store, Device, Request]): Partial<Rules> => ({
    enroll: (store, peer, request) => rules.enroll(...part(store, peer, request))
  })
  const fresh = (store: Store, name: Name, part: Partial<Approval>): Store => ({
    ...store,
    approvals: { ...store.approvals, [name]: store.approvals[name] && { ...store.approvals[name], ...part } }
  })
  const weaker: [Partial<Rules>, RegExp][] = [
    // Writing the parts one after another.
    [
      { interrupted: { used: true, pairing: false, receipt: false } },
      /stuck after an interruption|the parts were not written together/
    ],
    [
      { interrupted: { used: false, pairing: true, receipt: false } },
      /stuck after an interruption|the parts were not written together/
    ],
    [
      { interrupted: { used: true, pairing: true, receipt: false } },
      /stuck after an interruption|the parts were not written together/
    ],
    // Naming a pairing although the commit was interrupted.
    [{ told: outcome => outcome }, /promised a pairing that does not exist/],
    [{ told: () => 'unknown' }, /hid an answer/],
    // Forgetting one check of the approval.
    [
      change((store, peer, request) => [store, store.approvals[request.approval]?.device ?? peer, request]),
      /a wrong device or gateway got somewhere/
    ],
    [change((store, peer, request) => [store, peer, { ...request, gateway: 'g' }]), /a wrong device or gateway got somewhere/],
    [
      change((store, peer, request) => [fresh(store, request.approval, { used: false }), peer, request]),
      /used an approval twice/
    ],
    [change((store, peer, request) => [{ ...store, now: 0 }, peer, request]), /used an expired approval/],
    [change((store, peer, request) => [{ ...store, now: store.now - 1 }, peer, request]), /used an expired approval/],
    [
      change((store, peer, request) => [fresh(store, request.approval, { parent: null }), peer, request]),
      /paired below a revoked device/
    ],
    // Returning a receipt without looking at the pairing, or at the request.
    [
      change((store, peer, request) => [
        { ...store, pairings: store.pairings.map(item => ({ ...item, live: true })) },
        peer,
        request
      ]),
      /an old receipt revived a pairing|paired below a revoked device/
    ],
    [
      change((store, peer, request) => [
        { ...store, receipts: store.receipts.map(item => ({ ...item, approval: request.approval })) },
        peer,
        request
      ]),
      /returned the pairing of another request/
    ],
    // Checking expiry before the receipt.
    [
      {
        enroll: (store, peer, request) =>
          store.now >= (store.approvals[request.approval]?.expires ?? 0) &&
          store.approvals[request.approval]?.device === peer &&
          request.gateway === 'g'
            ? 'expired'
            : rules.enroll(store, peer, request)
      },
      /hid the original pairing/
    ],
    [{ ends: (_pairings, number) => [number] }, /ended the wrong pairing, or not enough/],
    [
      {
        ends: (pairings, number) => pairings.filter(item => item.device === pairings[number - 1].device).map(item => item.number)
      },
      /ended the wrong pairing, or not enough/
    ]
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(
    checkReads(read => mayRead({ ...read })),
    64
  )
  assert.equal(
    explore({
      interrupted: { ...rules.interrupted },
      told: (outcome, course) => rules.told(outcome, course),
      ends: (pairings, number) => rules.ends([...pairings], number),
      enroll: (store, peer, request) => rules.enroll({ ...store }, peer, { ...request })
    }),
    448
  )
})
