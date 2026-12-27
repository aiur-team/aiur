import { Buffer } from 'node:buffer'
import type { ArtifactTarget } from './plan.ts'

type Address = Omit<ArtifactTarget, 'digest'>
type ReadError = 'timeout' | 'denied' | 'unavailable' | 'malformed'

/** Exact version metadata from a trusted client. Only an authoritative negative lookup proves absence. */
export type RegistryRead = Address & (
  | { kind: 'crate', checksum: string }
  | { kind: 'npm', dist: { integrity: string } }
  | { kind: 'absent', authoritative: true }
  | { kind: 'error', error: ReadError }
)

/** One observation for one planned target. A read never authorizes an upload. */
export type RegistryObservation =
  | { target: ArtifactTarget, kind: 'verified' | 'conflict', digest: string }
  | { target: ArtifactTarget, kind: 'absent' }
  | { target: ArtifactTarget, kind: 'uncertain', error: ReadError | 'identity' | 'algorithm' }

function checksum(reply: RegistryRead): string | undefined {
  if (reply.kind === 'crate' && reply.registry !== 'npm') {
    if (typeof reply.checksum !== 'string' || !/^[a-fA-F0-9]{64}$/.test(reply.checksum)) return
    return 'sha256:' + reply.checksum.toLowerCase()
  }
  if (reply.kind !== 'npm' || reply.registry === 'crates.io') return
  const value = reply.dist?.integrity
  if (typeof value !== 'string') return
  const match = /^(sha256|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match) return
  const [, algorithm, encoded] = match
  const bytes = Buffer.from(encoded, 'base64')
  // Node's base64 reader tolerates malformed padding and non-canonical encodings.
  if (bytes.length !== (algorithm === 'sha256' ? 32 : 64) || bytes.toString('base64') !== encoded) return
  return algorithm + ':' + bytes.toString('hex')
}

function classify(target: ArtifactTarget, reply: RegistryRead): RegistryObservation {
  const malformed = { target, kind: 'uncertain', error: 'malformed' } as const
  if (!reply || typeof reply !== 'object') return malformed
  if (reply.registry !== target.registry || reply.name !== target.name || reply.version !== target.version ||
      reply.platform !== target.platform) return { target, kind: 'uncertain', error: 'identity' }
  if (reply.kind === 'error') {
    if (!['denied', 'timeout', 'unavailable', 'malformed'].includes(reply.error)) return malformed
    return { target, kind: 'uncertain', error: reply.error }
  }
  if ('error' in reply) return malformed
  if (reply.kind === 'absent') {
    if (reply.authoritative !== true || 'dist' in reply || 'checksum' in reply) return malformed
    return { target, kind: 'absent' }
  }
  const digest = checksum(reply)
  if (!digest) return malformed
  if (digest.split(':')[0] !== target.digest.split(':')[0]) return { target, kind: 'uncertain', error: 'algorithm' }
  return { target, kind: digest === target.digest ? 'verified' : 'conflict', digest }
}

/**
 * Compare native registry checksums with the planner's digest of the same packed bytes.
 * @param targets - Immutable targets from planArtifacts, one row per exact registry coordinate.
 * @param read - Read only the requested version, enforce the transport timeout and report its actual identity.
 * @param concurrency - Maximum number of simultaneous reads.
 * @returns Results in plan order. Failures are local to their target and contain no raw client messages.
 */
export async function observeTarget(
  targets: readonly ArtifactTarget[], read: (address: Address) => Promise<RegistryRead>, concurrency = 4,
): Promise<RegistryObservation[]> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid registry concurrency')
  const pending = targets.map(({ registry, name, version, platform, digest }) => {
    const address = Object.freeze({ registry, name, version, ...(platform === undefined ? {} : { platform }) })
    return { address, target: Object.freeze({ ...address, digest }) }
  })
  const results: RegistryObservation[] = []
  let next = 0
  async function worker() {
    while (next < pending.length) {
      const i = next++
      const { target, address } = pending[i]
      try {
        results[i] = classify(target, await read(address))
      } catch (cause) {
        const timeout = cause instanceof Error &&
          (cause.name === 'TimeoutError' || ('code' in cause && cause.code === 'ETIMEDOUT'))
        results[i] = { target, kind: 'uncertain', error: timeout ? 'timeout' : 'unavailable' }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker))
  return results
}
