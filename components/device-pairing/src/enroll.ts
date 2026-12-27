/** Independently authenticated gateway and platform device identity, never a display name. */
export type Peer = Readonly<{ gateway: string, device: string }>
type Request = Peer & { approvalRef: string, operationId: string }
type Approval = Peer & { issuedAt: number, expiresAt: number, status: 'approved' | 'used' | 'revoked' }
type Binding = { binding: string, generation: number }
type Result = Binding | 'mismatch' | 'expired' | 'used' | 'revoked' | 'unavailable'

/** One gateway's locked enrollment records. Times are integer seconds on the gateway clock. */
export type EnrollmentState = {
  /** Operator confirmations by opaque reference. Keep the used record with its receipt. */
  approvals: Map<string, Approval>
  /** Latest generation per device. Keep the generation even after revocation. */
  bindings: Map<string, Peer & Binding & { active: boolean }>
  /** Complete request and its original result by operation ID. */
  receipts: Map<string, Request & Binding>
}

/** Serialize all enrollment changes for a gateway, including changes to existing bindings. */
export interface EnrollmentStore {
  /**
   * Sample trusted time after locking. Supply a fresh opaque binding ID on demand.
   * Commit all changes together before returning. Throw on interruption or an unknown reply.
   */
  transact<T>(gateway: string, decide: (state: EnrollmentState, now: number, freshBinding: () => string) => T): T
}

const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed() && !s.includes('\0')
const seconds = (n: number) => Number.isSafeInteger(n) && n >= 0
const same = (a: Peer, b: Peer) => a.gateway === b.gateway && a.device === b.device

/**
 * Consume one operator confirmation and record its pairing and retry receipt in one transaction.
 * @param input - The requested peer, approval reference and stable operation ID. No enrollment secret.
 * @param peer - Verified by the host connection independently of the request.
 * @param store - Authoritative approvals lasting 60–600 seconds and the current binding per device.
 * @returns The original live pairing on exact retry, even after approval expiry. Grants no project access.
 */
export function enroll(input: Request, peer: Peer, store: EnrollmentStore): Result {
  if (!input || !peer) return 'mismatch'
  const { gateway, device, approvalRef, operationId } = input
  const identity = { gateway, device }
  if (![gateway, device, approvalRef, operationId].every(named) || !same(identity, peer)) return 'mismatch'
  try {
    return store.transact<Result>(gateway, ({ approvals, bindings, receipts }, now, freshBinding) => {
      const approval = approvals.get(approvalRef)
      if (!approval || !same(identity, approval)) return 'mismatch'
      const prior = receipts.get(operationId)
      if (prior && (!same(identity, prior) || prior.approvalRef !== approvalRef || prior.operationId !== operationId)) {
        return 'mismatch'
      }
      if (approval.status === 'revoked') return 'revoked'
      const current = bindings.get(device)
      if (current && (!same(identity, current) || !named(current.binding) ||
          !Number.isSafeInteger(current.generation) || current.generation < 1)) return 'unavailable'
      if (prior) {
        if (approval.status !== 'used') return 'unavailable'
        if (current?.active !== true || prior.binding !== current.binding || prior.generation !== current.generation) return 'revoked'
        return { binding: prior.binding, generation: prior.generation }
      }
      if (approval.status === 'used') return 'used'
      if (!seconds(now)) return 'unavailable'
      const { issuedAt, expiresAt } = approval
      const lifetime = expiresAt - issuedAt
      if (approval.status !== 'approved' || !seconds(issuedAt) || !seconds(expiresAt) ||
          lifetime < 60 || lifetime > 600 || now < issuedAt) return 'mismatch'
      if (now >= expiresAt) return 'expired'

      const generation = (current?.generation ?? 0) + 1
      const binding = freshBinding()
      if (!named(binding) || !Number.isSafeInteger(generation)) return 'unavailable'
      for (const active of bindings.values()) if (active.binding === binding) return 'unavailable'
      for (const saved of receipts.values()) if (saved.binding === binding) return 'unavailable'
      approvals.set(approvalRef, { ...approval, status: 'used' })
      bindings.set(device, { ...identity, binding, generation, active: true })
      receipts.set(operationId, { ...identity, approvalRef, operationId, binding, generation })
      return { binding, generation }
    })
  } catch {
    return 'unavailable'
  }
}
