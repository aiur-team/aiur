import assert from 'node:assert/strict'
import test from 'node:test'

// Device Pairing. A model of its decisions, not a check of shipped code.
// Sources: components/BO-68.md, reviews V1-68-A to V1-68-D and the V1-68-B row
// of methods.json.
// Domains: 64 reads of a project; all 448 reachable states of one gateway with two
// approvals for a phone and one for a watch that depends on it, where three
// operations race, commits are interrupted, replies are lost, approvals expire
// and pairings are revoked, also late.
export const contract = {
  owner: 'BO-68',
  scope: 'When an approval becomes a pairing, what a repeated or interrupted attempt gets, and what a revocation ends.',
  assumptions: [
    'The connection proves which device is speaking. The operator confirmed that device and this gateway.',
    'The store commits all parts of one change or none, and lets competing changes run one after another.',
    'The gateway clock decides expiry.',
  ],
  invariants: [
    'One approval makes at most one pairing, only for its own device, only on its own gateway and only before it expires.',
    'The used mark, the pairing and the receipt exist together or not at all.',
    'The same request from the same device gets its original pairing back, also after expiry. Anything else under that operation is refused.',
    'A wrong device or a wrong request does not use up the approval.',
    'A revoked pairing never works again. Its old receipt grants nothing.',
    'Revoking or replacing a pairing ends everything that depends on it, and nothing else.',
    'A pairing alone shows no project. Each project and instance needs its own current grant.',
  ],
  progress: 'With a live approval, its device can pair, and after a lost reply or an interrupted commit the same request succeeds.',
  exclusions: [
    'Whether the operator recognized the right device. A person does that.',
    'Which projects a device should see (BO-38), and push registration (BO-69).',
    'A real database, a real clock and secrets.',
  ],
  tickets: {
    'V1-68-A': 'enroll: the exact device and gateway, and 700 is already too late.',
    'V1-68-B': 'step: one commit for all parts, one winner for each approval, and the same pairing on a repeat.',
    'V1-68-C': 'step: dependents end with their pairing, and a late revocation leaves the newer one alone.',
    'V1-68-D': 'mayRead: a live pairing and a grant for this project and instance, checked for every read.',
  },
} as const

export type Device = 'phone' | 'watch' | 'stranger'
export type Name = 'first' | 'second' | 'child'
export type Operation = 'one' | 'two' | 'three'
// The watch hangs on the phone pairing that was live when it was approved.
export type Approval = { device: Device, gateway: string, parent: number | null, expires: number, used: boolean }
export type Pairing = { number: number, device: Device, parent: number | null, live: boolean }
export type Receipt = { operation: Operation, approval: Name, pairing: number }
export type Store = { now: number, approvals: Readonly<Record<Name, Approval | null>>, pairings: readonly Pairing[], receipts: readonly Receipt[] }
export type Request = { operation: Operation, approval: Name, gateway: string }
export type Outcome = { pairing: number, made: boolean } | 'mismatch' | 'expired' | 'used' | 'revoked'

export const rules = {
  enroll: ({ now, approvals, pairings, receipts }: Store, peer: Device, { operation, approval: name, gateway }: Request): Outcome => {
    const approval = approvals[name], receipt = receipts.find(item => item.operation === operation)
    if (!approval || approval.device !== peer || approval.gateway !== gateway) return 'mismatch'
    if (receipt) return receipt.approval !== name ? 'mismatch' : pairings.some(item => item.number === receipt.pairing && item.live) ? { pairing: receipt.pairing, made: false } : 'revoked'
    if (approval.used) return 'used'
    if (now >= approval.expires) return 'expired'
    // The phone was revoked or replaced after the watch was approved.
    if (approval.parent !== null && !pairings.some(item => item.number === approval.parent && item.live)) return 'revoked'
    return { pairing: pairings.length + 1, made: true }
  },
  // Which parts are written if the commit is interrupted.
  interrupted: { used: false, pairing: false, receipt: false },
  ends: (pairings: readonly Pairing[], number: number) => pairings.filter(item => item.number === number || item.parent === number).map(item => item.number),
}
export type Rules = typeof rules
const end = (pairings: readonly Pairing[], numbers: readonly number[]) => pairings.map(item => numbers.includes(item.number) ? { ...item, live: false } : item)
export function enroll(store: Store, peer: Device, request: Request, interrupted: boolean, allow: Rules = rules): { store: Store, outcome: Outcome } {
  const outcome = allow.enroll(store, peer, request)
  if (typeof outcome === 'string' || !outcome.made) return { store, outcome }
  const write = interrupted ? allow.interrupted : { used: true, pairing: true, receipt: true }, approval = store.approvals[request.approval]!
  // A new pairing takes the place of an older one of the same device.
  const older = store.pairings.filter(item => item.device === peer && item.live).flatMap(item => allow.ends(store.pairings, item.number))
  return { outcome, store: { ...store,
    approvals: write.used ? { ...store.approvals, [request.approval]: { ...approval, used: true } } : store.approvals,
    pairings: write.pairing ? [...end(store.pairings, older), { number: outcome.pairing, device: peer, parent: approval.parent, live: true }] : store.pairings,
    receipts: write.receipt ? [...store.receipts, { operation: request.operation, approval: request.approval, pairing: outcome.pairing }] : store.receipts } }
}
export const revoke = (store: Store, number: number, allow: Rules = rules): Store => ({ ...store, pairings: end(store.pairings, allow.ends(store.pairings, number)) })

export type Read = { live: boolean, online: boolean, project: 'P' | 'Q', instance: 'I' | 'J', granted: boolean, there: boolean }
export function mayRead({ live, online, project, instance, granted, there }: Read): 'shown' | 'hidden' | 'denied' | 'unavailable' {
  if (!online) return 'unavailable'
  if (!live) return 'denied'
  // The grant is for project P on instance I. It never moves to another one.
  return granted && project === 'P' && instance === 'I' ? there ? 'shown' : 'unavailable' : 'hidden'
}

const approve = (device: Device, parent: number | null = null): Approval => ({ device, gateway: 'g', parent, expires: 700, used: false })
export const start: Store = { now: 699, approvals: { first: approve('phone'), second: null, child: null }, pairings: [], receipts: [] }
const ask = (operation: Operation, approval: Name = 'first', gateway = 'g'): Request => ({ operation, approval, gateway })

test('allowed: an approval works at 699, and the same request finds the same pairing', () => {
  const paired = enroll(start, 'phone', ask('one'), false)
  assert.deepEqual(paired.outcome, { pairing: 1, made: true })
  assert.deepEqual(enroll({ ...paired.store, now: 900 }, 'phone', ask('one'), false).outcome, { pairing: 1, made: false })
  assert.equal(mayRead({ live: true, online: true, project: 'P', instance: 'I', granted: true, there: true }), 'shown')
})

test('refused: time 700, a stranger, another gateway, a second operation and a project without a grant', () => {
  assert.equal(enroll({ ...start, now: 700 }, 'phone', ask('one'), false).outcome, 'expired')
  for (const wrong of [enroll(start, 'stranger', ask('one'), false), enroll(start, 'phone', ask('one', 'first', 'h'), false)]) assert.deepEqual(wrong, { store: start, outcome: 'mismatch' })
  assert.equal(enroll(enroll(start, 'phone', ask('one'), false).store, 'phone', ask('two'), false).outcome, 'used')
  const read = { live: true, online: true, project: 'P', instance: 'I', granted: true, there: false } as const
  // The instance is gone. Another one with the same project is not shown instead.
  assert.deepEqual([mayRead(read), mayRead({ ...read, instance: 'J', there: true }), mayRead({ ...read, project: 'Q', there: true })], ['unavailable', 'hidden', 'hidden'])
})

test('recovery: an interrupted commit leaves the approval, and a late revocation spares the newer pairing', () => {
  const broken = enroll(start, 'phone', ask('one'), true).store
  assert.deepEqual(broken, start)
  const one = enroll(broken, 'phone', ask('one'), false).store
  const two = enroll({ ...one, approvals: { ...one.approvals, second: approve('phone') } }, 'phone', ask('two', 'second'), false).store
  assert.deepEqual(revoke(two, 1).pairings.map(item => item.live), [false, true])
  const watch = enroll({ ...one, approvals: { ...one.approvals, child: approve('watch', 1) } }, 'watch', ask('three', 'child'), false).store
  const gone = revoke(watch, 1)
  assert.deepEqual(gone.pairings.map(item => item.live), [false, false])
  assert.equal(enroll(gone, 'phone', ask('one'), false).outcome, 'revoked')
})

const flags = [false, true]
function checkReads(rule: typeof mayRead) {
  let reads = 0
  for (const live of flags) for (const online of flags) for (const project of ['P', 'Q'] as const) for (const instance of ['I', 'J'] as const) for (const granted of flags) for (const there of flags) {
    const found = rule({ live, online, project, instance, granted, there }), mine = project + instance === 'PI' && granted
    if (online && !live) assert.equal(found, 'denied', 'told a revoked device something')
    else if (online && !mine) assert.equal(found, 'hidden', 'spoke about a project without its grant')
    if (found === 'shown') assert.ok(online && there, 'showed something that is not there')
    assert.equal(found, !online ? 'unavailable' : !live ? 'denied' : !mine ? 'hidden' : there ? 'shown' : 'unavailable', 'wrong reason')
    reads++
  }
  return reads
}

function explore(allow: Rules) {
  const queue = [start], seen = new Set([JSON.stringify(start)])
  let recovered = 0
  for (const store of queue) {
    const { approvals, pairings, receipts, now } = store, next: Store[] = [{ ...store, now: 700 }]
    // The parts of a finished pairing belong together.
    for (const name of ['first', 'second', 'child'] as const) assert.equal(receipts.filter(item => item.approval === name).length, Number(approvals[name]?.used ?? false), 'the parts were not written together')
    assert.equal(pairings.length, receipts.length, 'the parts were not written together')
    for (const item of pairings) if (item.live && item.parent !== null) assert.ok(pairings.some(other => other.number === item.parent && other.live), 'a dependent device outlived its pairing')
    assert.ok(pairings.filter(item => item.live && item.device === 'phone').length <= 1, 'two live pairings for one device')
    if (!approvals.second) next.push({ ...store, approvals: { ...approvals, second: { ...approve('phone'), expires: 900 } } })
    const phone = pairings.find(item => item.live && item.device === 'phone')
    if (!approvals.child && phone) next.push({ ...store, approvals: { ...approvals, child: { ...approve('watch', phone.number), expires: 900 } } })
    for (const { number } of pairings) {
      const after = revoke(store, number, allow)
      for (const [index, item] of pairings.entries()) assert.equal(after.pairings[index].live, item.live && item.number !== number && item.parent !== number, 'ended the wrong pairing, or not enough')
      next.push(after)
    }
    for (const peer of ['phone', 'watch', 'stranger'] as const) for (const operation of ['one', 'two', 'three'] as const) for (const name of ['first', 'second', 'child'] as const) for (const gateway of ['g', 'h']) for (const interrupted of flags) {
      const { store: after, outcome } = enroll(store, peer, { operation, approval: name, gateway }, interrupted, allow), approval = approvals[name]
      const right = approval && approval.device === peer && gateway === 'g', own = receipts.find(item => item.operation === operation)
      if (!right) assert.deepEqual([after, outcome], [store, 'mismatch'], 'a wrong device or gateway got somewhere')
      if (typeof outcome === 'object' && outcome.made) {
        assert.ok(right && !approval.used, 'used an approval twice')
        assert.ok(now < approval.expires, 'used an expired approval')
        assert.ok(!own, 'one operation made two pairings')
        assert.ok(approval.parent === null || pairings.some(item => item.number === approval.parent && item.live), 'paired below a revoked device')
      } else assert.equal(after, store, 'changed something while refusing')
      if (typeof outcome === 'object' && !outcome.made) {
        assert.ok(own?.approval === name && own.pairing === outcome.pairing, 'returned the pairing of another request')
        assert.ok(pairings.some(item => item.number === outcome.pairing && item.live), 'an old receipt revived a pairing')
        recovered++
      }
      if (right && own?.approval === name && pairings.some(item => item.number === own.pairing && item.live)) assert.ok(typeof outcome === 'object', 'hid the original pairing')
      next.push(after)
      // The same request again, after an interruption or a lost reply.
      if (typeof outcome === 'object') assert.ok(typeof enroll(after, peer, { operation, approval: name, gateway }, false, allow).outcome === 'object', 'stuck after an interruption')
    }
    for (const item of next) {
      const text = JSON.stringify(item)
      if (!seen.has(text)) { seen.add(text); queue.push(item) }
    }
  }
  assert.ok(recovered > 0, 'nobody can recover')
  return seen.size
}

test('exhaustive: 64 reads show only the granted project on its own instance', () => assert.equal(checkReads(mayRead), 64))
test('exhaustive: one approval, one pairing, and nothing survives its parent', () => assert.equal(explore(rules), 448))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkReads(read => mayRead({ ...read, live: true })), /told a revoked device something/)
  fails(() => checkReads(read => mayRead({ ...read, granted: true })), /spoke about a project without its grant/)
  // Moving to another instance of the same project, or trusting the pairing alone.
  fails(() => checkReads(read => mayRead({ ...read, instance: 'I' })), /spoke about a project without its grant/)
  fails(() => checkReads(read => mayRead({ ...read, project: 'P' })), /spoke about a project without its grant/)
  fails(() => checkReads(read => mayRead({ ...read, there: true })), /showed something that is not there/)
  const change = (part: (store: Store, peer: Device, request: Request) => [Store, Device, Request]): Partial<Rules> => ({ enroll: (store, peer, request) => rules.enroll(...part(store, peer, request)) })
  const fresh = (store: Store, name: Name, part: Partial<Approval>): Store => ({ ...store, approvals: { ...store.approvals, [name]: store.approvals[name] && { ...store.approvals[name], ...part } } })
  const weaker: [Partial<Rules>, RegExp][] = [
    // Writing the parts one after another.
    [{ interrupted: { used: true, pairing: false, receipt: false } }, /stuck after an interruption|the parts were not written together/],
    [{ interrupted: { used: false, pairing: true, receipt: false } }, /stuck after an interruption|the parts were not written together/],
    [{ interrupted: { used: true, pairing: true, receipt: false } }, /stuck after an interruption|the parts were not written together/],
    // Forgetting one check of the approval.
    [change((store, peer, request) => [store, store.approvals[request.approval]?.device ?? peer, request]), /a wrong device or gateway got somewhere/],
    [change((store, peer, request) => [store, peer, { ...request, gateway: 'g' }]), /a wrong device or gateway got somewhere/],
    [change((store, peer, request) => [fresh(store, request.approval, { used: false }), peer, request]), /used an approval twice/],
    [change((store, peer, request) => [{ ...store, now: 0 }, peer, request]), /used an expired approval/],
    [change((store, peer, request) => [{ ...store, now: store.now - 1 }, peer, request]), /used an expired approval/],
    [change((store, peer, request) => [fresh(store, request.approval, { parent: null }), peer, request]), /paired below a revoked device/],
    // Returning a receipt without looking at the pairing, or at the request.
    [change((store, peer, request) => [{ ...store, pairings: store.pairings.map(item => ({ ...item, live: true })) }, peer, request]), /an old receipt revived a pairing|paired below a revoked device/],
    [change((store, peer, request) => [{ ...store, receipts: store.receipts.map(item => ({ ...item, approval: request.approval })) }, peer, request]), /returned the pairing of another request/],
    // Checking expiry before the receipt.
    [{ enroll: (store, peer, request) => store.now >= (store.approvals[request.approval]?.expires ?? 0) && store.approvals[request.approval]?.device === peer && request.gateway === 'g' ? 'expired' : rules.enroll(store, peer, request) }, /hid the original pairing/],
    [{ ends: (_pairings, number) => [number] }, /ended the wrong pairing, or not enough/],
    [{ ends: (pairings, number) => pairings.filter(item => item.device === pairings[number - 1].device).map(item => item.number) }, /ended the wrong pairing, or not enough/],
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkReads(read => mayRead({ ...read })), 64)
  assert.equal(explore({ interrupted: { ...rules.interrupted }, ends: (pairings, number) => rules.ends([...pairings], number), enroll: (store, peer, request) => rules.enroll({ ...store }, peer, { ...request }) }), 448)
})
