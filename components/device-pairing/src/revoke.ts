import type { EnrollmentState, EnrollmentStore, Peer } from './enroll.ts'

/** Exact identity of one device pairing. Keep the generation when storing a reconnect handle. */
export type DeviceBinding = Peer & Readonly<{ binding: string, generation: number }>

type Approval = NonNullable<ReturnType<EnrollmentState['approvals']['get']>> & { parent?: DeviceBinding }
type Records = Omit<EnrollmentState, 'approvals'> & { approvals: Map<string, Approval> }

const named = (s: string) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed() && !s.includes('\0')

function same(a: DeviceBinding, b: DeviceBinding | undefined) {
  return b && a.gateway === b.gateway && a.device === b.device &&
    a.binding === b.binding && a.generation === b.generation
}

// Follow trusted approvals through their receipts. Device names alone cannot identify an ancestor.
function retire(state: Records, gateway: string) {
  const receipts = new Map([...state.receipts.values()].map(row => [row.binding, row]))
  function confirmed(target: DeviceBinding) {
    const current = state.bindings.get(target.device)
    const receipt = receipts.get(target.binding)
    if (target.gateway !== gateway || current?.active !== true || !same(target, current) ||
        !receipt || !same(target, receipt)) return
    const approval = state.approvals.get(receipt.approvalRef)
    if (approval?.status === 'used' && approval.device === target.device && approval.gateway === gateway) return approval
  }

  function validChain(approval: Approval) {
    const seen = new Set([approval.device])
    let parent = approval.parent
    while (parent !== undefined) {
      if (!parent || seen.has(parent.device)) return false
      seen.add(parent.device)
      const linked = confirmed(parent)
      if (!linked) return false
      parent = linked.parent
    }
    return true
  }

  for (const [ref, approval] of state.approvals) {
    if (approval.status !== 'revoked' && !validChain(approval)) {
      state.approvals.set(ref, { ...approval, status: 'revoked' })
    }
  }
  for (const current of state.bindings.values()) {
    if (current.active && !confirmed(current)) current.active = false
  }
}

/** Use for all approvals and enrollments at this gateway, including root replacements.
 * Only the operator sets an approval's parent, using the exact existing binding.
 */
export function withDependents(store: EnrollmentStore) {
  return {
    transact<T>(gateway: string, decide: (state: Records, now: number, fresh: () => string) => T) {
      return store.transact(gateway, (state, now, fresh) => {
        retire(state, gateway)
        const result = decide(state, now, fresh)
        retire(state, gateway)
        return result
      })
    },
  }
}

type Status = 'live' | 'revoked' | 'mismatch' | 'unavailable'

function check(input: DeviceBinding, peer: Peer, store: EnrollmentStore, revoke: boolean): Status {
  if (!input || !peer) return 'mismatch'
  const { gateway, device, binding, generation } = input
  if (gateway !== peer.gateway || device !== peer.device || ![gateway, device, binding].every(named) ||
      !Number.isSafeInteger(generation) || generation < 1) return 'mismatch'
  try {
    const target = { gateway, device, binding, generation }
    return store.transact<Status>(gateway, state => {
      const current = state.bindings.get(device)
      if (!current || !same(target, current)) {
        return [...state.receipts.values()].some(row => same(target, row)) ? 'revoked' : 'mismatch'
      }
      if (revoke) current.active = false
      retire(state, gateway)
      return current.active === true ? 'live' : 'revoked'
    })
  } catch {
    return 'unavailable'
  }
}

/** Check once per reconnect. This scans the gateway history under the writer lock. A live binding grants no project access. */
export function liveBinding(input: DeviceBinding, peer: Peer, store: EnrollmentStore) {
  return check(input, peer, store, false)
}

/** Withdraw one generation and its dependents after the host authorizes the device owner. */
export function revokeBinding(input: DeviceBinding, peer: Peer, store: EnrollmentStore) {
  return check(input, peer, store, true)
}
