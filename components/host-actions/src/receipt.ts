import { createHash } from 'node:crypto'
import type { ActionJob, ActionTarget } from './action.ts'

/** The target's report about the bound preview. Running jobs have no exit code. */
export type PreviewEvidence = Readonly<{
  project: string
  target: Readonly<ActionTarget>
  buildDigest: string
  jobId: string
  termination: 'running' | 'exited' | 'timeout' | 'signaled' | 'cancelled'
  exitCode: number | null
  survivingChildren: number
  cleanup: 'complete' | 'failed' | 'unknown'
  artifacts: readonly { ref: string, digest: string }[]
}>

/** The artifact owner supplies the actual bytes and provenance for this authorized project read. */
export type PreviewFile = Readonly<{
  jobId: string
  target: Readonly<ActionTarget>
  buildDigest: string
  ref: string
  bytes: Uint8Array
}>

/** Only a clean, verified preview has the public success fields. */
export type PreviewResult =
  | 'invalid' | 'pending' | 'cleanup failed' | 'failed'
  | { jobId: string, exitCode: 0, artifacts: { ref: string, digest: string }[] }

const evidenceFields = [
  'project', 'target', 'buildDigest', 'jobId', 'termination', 'exitCode', 'survivingChildren', 'cleanup', 'artifacts',
] satisfies (keyof PreviewEvidence)[]

function record(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Reflect.ownKeys(value).length !== fields.length) return false
  return fields.every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key)
    return field && 'value' in field
  })
}

function sameTarget(actual: unknown, expected: ActionTarget) {
  return record(actual, ['gateway', 'instance', 'boot']) && actual.gateway === expected.gateway &&
    actual.instance === expected.instance && actual.boot === expected.boot
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Check one original job and its preview without opening a path or rerunning the capture.
 * @param job - Approved resolveAction output.
 * @param jobId - Durable reservation identity obtained independently of the supplied receipt.
 * @param receipt - PreviewEvidence for this project, boot, job and build. Only an exited job with
 * zero surviving children, complete cleanup and exit code zero can return an artifact.
 * @param file - Independent read of the named artifact, or null if unavailable.
 * @returns A public preview result or the reason success could not be established.
 */
export function verifyPreview(job: ActionJob, jobId: string, receipt: unknown, file: PreviewFile | null): PreviewResult {
  if (typeof jobId !== 'string' || !jobId.trim() || !record(receipt, evidenceFields) ||
      receipt.jobId !== jobId || receipt.project !== job.project || receipt.buildDigest !== job.buildDigest ||
      !sameTarget(receipt.target, job.target)) return 'invalid'

  const { exitCode, termination, cleanup, survivingChildren, artifacts } = receipt
  if (cleanup === 'failed' || (count(survivingChildren) && survivingChildren > 0)) return 'cleanup failed'
  if (survivingChildren !== 0) return 'invalid'
  if (termination === 'running') return exitCode === null ? 'pending' : 'invalid'
  if (termination === 'timeout' || termination === 'signaled' || termination === 'cancelled') return 'failed'
  if (termination !== 'exited' || !count(exitCode)) return 'invalid'
  if (exitCode !== 0) return 'failed'
  if (cleanup !== 'complete' || !Array.isArray(artifacts) || artifacts.length !== 1) return 'invalid'

  const artifact: unknown = Object.getOwnPropertyDescriptor(artifacts, '0')?.value
  if (!record(artifact, ['ref', 'digest'])) return 'invalid'
  const { ref, digest } = artifact
  if (typeof ref !== 'string' || !ref.trim() || typeof digest !== 'string' ||
      !file || file.ref !== ref || file.jobId !== jobId || file.buildDigest !== job.buildDigest ||
      !sameTarget(file.target, job.target) || !(file.bytes instanceof Uint8Array)) return 'invalid'
  if ('sha256:' + createHash('sha256').update(file.bytes).digest('hex') !== digest) return 'invalid'
  return { jobId, exitCode: 0, artifacts: [{ ref, digest }] }
}
