export type Device = 'phone' | 'watch' | 'stranger'

export type Name = 'first' | 'second' | 'child'

export type Operation = 'one' | 'two' | 'three'

/** The watch hangs on the phone pairing that was live when it was approved. */
export type Approval = { device: Device; gateway: string; parent: number | null; expires: number; used: boolean }

export type Pairing = { number: number; device: Device; parent: number | null; live: boolean }

export type Receipt = { operation: Operation; approval: Name; pairing: number }

export type Store = {
  now: number
  approvals: Readonly<Record<Name, Approval | null>>
  pairings: readonly Pairing[]
  receipts: readonly Receipt[]
}

export type Request = { operation: Operation; approval: Name; gateway: string }

export type Outcome = { pairing: number; made: boolean } | 'mismatch' | 'expired' | 'used' | 'revoked' | 'unknown'

/** How the commit and its reply went. */
export type Course = 'answered' | 'reply lost' | 'interrupted'

/** The decisions of the store and what they write. */
export const rules = {
  enroll: (
    { now, approvals, pairings, receipts }: Store,
    peer: Device,
    { operation, approval: name, gateway }: Request
  ): Outcome => {
    const approval = approvals[name],
      receipt = receipts.find(item => item.operation === operation)
    if (!approval || approval.device !== peer || approval.gateway !== gateway) return 'mismatch'
    if (receipt)
      return receipt.approval !== name
        ? 'mismatch'
        : pairings.some(item => item.number === receipt.pairing && item.live)
          ? { pairing: receipt.pairing, made: false }
          : 'revoked'
    if (approval.used) return 'used'
    if (now >= approval.expires) return 'expired'
    // The phone was revoked or replaced after the watch was approved.
    if (approval.parent !== null && !pairings.some(item => item.number === approval.parent && item.live)) return 'revoked'
    return { pairing: pairings.length + 1, made: true }
  },
  // Which parts are written if the commit is interrupted.
  interrupted: { used: false, pairing: false, receipt: false },
  // Only an answered commit may name its pairing. Otherwise the caller asks again.
  told: (outcome: Outcome, course: Course): Outcome => (course === 'answered' ? outcome : 'unknown'),
  ends: (pairings: readonly Pairing[], number: number) =>
    pairings.filter(item => item.number === number || item.parent === number).map(item => item.number)
}

export type Rules = typeof rules

const end = (pairings: readonly Pairing[], numbers: readonly number[]) =>
  pairings.map(item => (numbers.includes(item.number) ? { ...item, live: false } : item))

/** Tries one enrollment and commits it as one change. */
export function enroll(
  store: Store,
  peer: Device,
  request: Request,
  course: Course,
  allow: Rules = rules
): { store: Store; outcome: Outcome } {
  const outcome = allow.enroll(store, peer, request)
  if (typeof outcome === 'string' || !outcome.made) return { store, outcome: allow.told(outcome, course) }
  const write = course === 'interrupted' ? allow.interrupted : { used: true, pairing: true, receipt: true },
    approval = store.approvals[request.approval]!
  // A new pairing takes the place of an older one of the same device.
  const older = store.pairings
    .filter(item => item.device === peer && item.live)
    .flatMap(item => allow.ends(store.pairings, item.number))
  return {
    outcome: allow.told(outcome, course),
    store: {
      ...store,
      approvals: write.used ? { ...store.approvals, [request.approval]: { ...approval, used: true } } : store.approvals,
      pairings: write.pairing
        ? [...end(store.pairings, older), { number: outcome.pairing, device: peer, parent: approval.parent, live: true }]
        : store.pairings,
      receipts: write.receipt
        ? [...store.receipts, { operation: request.operation, approval: request.approval, pairing: outcome.pairing }]
        : store.receipts
    }
  }
}

/** Ends one pairing and everything below it. */
export const revoke = (store: Store, number: number, allow: Rules = rules): Store => ({
  ...store,
  pairings: end(store.pairings, allow.ends(store.pairings, number))
})

export type Read = { live: boolean; online: boolean; project: 'P' | 'Q'; instance: 'I' | 'J'; granted: boolean; there: boolean }

/** Decides one read of one project on one instance. */
export function mayRead({
  live,
  online,
  project,
  instance,
  granted,
  there
}: Read): 'shown' | 'hidden' | 'denied' | 'unavailable' {
  if (!online) return 'unavailable'
  if (!live) return 'denied'
  // The grant is for project P on instance I. It never moves to another one.
  return granted && project === 'P' && instance === 'I' ? (there ? 'shown' : 'unavailable') : 'hidden'
}

/** Makes an approval that lasts until 700. */
export const approve = (device: Device, parent: number | null = null): Approval => ({
  device,
  gateway: 'g',
  parent,
  expires: 700,
  used: false
})

/** One approval for the phone, just before it expires. */
export const start: Store = {
  now: 699,
  approvals: { first: approve('phone'), second: null, child: null },
  pairings: [],
  receipts: []
}
