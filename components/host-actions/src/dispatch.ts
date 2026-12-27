import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { previewCapture, resolveAction, type ActionHost, type ActionJob } from './action.ts'

/** The original resolved intent. Keep its key, claim generation and absolute target deadline in milliseconds on retry. */
export type DispatchRequest = Readonly<{
  job: ActionJob
  key: string
  expectedGeneration: string
  deadlineMs: number
  lookupOnly?: boolean
  knownJobId?: string
}>

/** Durable reservation from the target. A null receipt means still pending. A job name alone is insufficient. */
export type JobRecord = Readonly<{ scope: string, digest: string, jobId: string, receipt: unknown }>

/** Recorded evidence still needs artifact verification. An uncertain outcome permits reconciliation only. */
export type DispatchResult =
  | 'denied' | 'invalid' | 'conflict' | 'stale' | 'uncertain' | 'expired'
  | { status: 'pending', jobId: string, digest: string }
  | { status: 'recorded', jobId: string, digest: string, receipt: unknown }

/** Read these facts inside the target transaction. Use null for generation when the target cannot fence a claim. */
export interface ReservationSlot {
  host: ActionHost
  generation: string | null
  nowMs: number
  /** Null certifies no prior effect. Mark lost or expired evidence uncertain. */
  original: JobRecord | null | 'uncertain'
  /** Reserve this exact job and digest under the supplied scope. Start work only after durable commit. */
  reserve(job: ActionJob, digest: string): string
}

/** Trusted execution target. Each client uses its own authenticated grant for this project and machine. */
export interface ActionStore {
  /** Reread authority before disclosing any result, including a replay. */
  current(): ActionHost
  /** Run decide once with grant, boot, generation, clock and reservation under the same transaction. */
  reserveOrRead(scope: string, decide: (slot: ReservationSlot) => DispatchResult): Promise<DispatchResult>
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function permitted(host: ActionHost, job: ActionJob) {
  const { gateway, instance, boot } = host.target
  return gateway === job.target.gateway && instance === job.target.instance && text(boot) &&
    host.grants.some(grant => grant.project === job.project && grant.action === job.action &&
      grant.target.gateway === gateway && grant.target.instance === instance && grant.target.boot === boot)
}

const fields = ['job', 'key', 'deadlineMs', 'expectedGeneration', 'lookupOnly', 'knownJobId']

// Clone only data fields. A hidden instruction must not disappear when cloning the request.
function data(value: object) {
  return Reflect.ownKeys(value).every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key)
    return typeof key === 'string' && field?.enumerable && 'value' in field
  })
}

// Fixed order, including nested fields. The boot belongs to the body so a restart can still find the key.
function prepare(input: DispatchRequest) {
  if (!data(input) || Object.keys(input).some(key => !fields.includes(key)) || !data(input.job) ||
      ![input.job.target, input.job.inputs, input.job.limits].every(data)) return
  const { key, expectedGeneration, deadlineMs, knownJobId, lookupOnly, job } = structuredClone(input)
  if (!text(key) || !text(expectedGeneration) || !Number.isSafeInteger(deadlineMs) || deadlineMs < 0 ||
      (knownJobId !== undefined && !text(knownJobId)) ||
      (lookupOnly !== undefined && typeof lookupOnly !== 'boolean')) return
  const { project, action, major, recipeRevision, buildDigest } = job
  if (action !== previewCapture.operation || major !== previewCapture.major) return
  const { gateway, instance, boot } = job.target
  const { width, height } = job.inputs
  const { cpuMillis, memoryBytes, diskBytes, pids, seconds } = job.limits
  const body = {
    project, target: { gateway, instance, boot }, action, major, recipeRevision, buildDigest,
    inputs: { width, height }, limits: { cpuMillis, memoryBytes, diskBytes, pids, seconds },
  }
  if (!isDeepStrictEqual(body, job) || ![project, gateway, instance, boot].every(text)) return
  const scope = JSON.stringify([project, gateway, instance, key])
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify([scope, body, deadlineMs, expectedGeneration])).digest('hex')
  return { scope, digest, job: body, expectedGeneration, deadlineMs, knownJobId, lookupOnly }
}

type Intent = NonNullable<ReturnType<typeof prepare>>

function recover(row: JobRecord, intent: Intent): DispatchResult {
  const { scope, digest, jobId, receipt } = row
  if (scope !== intent.scope || !text(jobId) || !text(digest) || !/^sha256:[0-9a-f]{64}$/.test(digest)) return 'uncertain'
  if (intent.knownJobId !== undefined && jobId !== intent.knownJobId) return 'uncertain'
  if (digest !== intent.digest) return 'conflict'
  if (receipt === null) return { status: 'pending', jobId, digest }
  const copy = structuredClone(receipt)
  if (!copy || typeof copy !== 'object' || !('jobId' in copy) || copy.jobId !== jobId) return 'uncertain'
  return { status: 'recorded', jobId, digest, receipt: copy }
}

function decide(slot: ReservationSlot, intent: Intent): DispatchResult {
  const { host, original, generation, nowMs } = slot
  const { job, digest, expectedGeneration, deadlineMs } = intent
  if (!permitted(host, job)) return 'denied'
  if (original === 'uncertain') return 'uncertain'
  if (original !== null) return recover(original, intent)
  if (intent.lookupOnly || intent.knownJobId || host.target.boot !== job.target.boot) return 'uncertain'
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) return 'uncertain'
  if (nowMs >= deadlineMs) return 'expired'
  if (!text(generation)) return 'denied'
  if (generation !== expectedGeneration) return 'stale'

  const { project, target, action, recipeRevision, buildDigest, inputs } = job
  const approved = resolveAction({ project, target, action, recipeRevision, buildDigest, inputs }, host)
  if (approved === 'denied') return 'denied'
  if ('invalid' in approved || !isDeepStrictEqual(approved, job)) return 'invalid'
  const jobId = slot.reserve(approved, digest)
  return text(jobId) ? { status: 'pending', jobId, digest } : 'uncertain'
}

/**
 * Reserve one approved preview or reconcile the original record. Never invent a new key after reply loss.
 * @param input - Use resolveAction's job. Set lookupOnly or supply knownJobId if the action may already have run.
 * @param store - Authenticated target that serializes the decision with its durable reservation.
 * @returns The original job identity, unverified completion evidence or a refusal. No retry or execution here.
 */
export async function dispatchAction(input: DispatchRequest, store: ActionStore): Promise<DispatchResult> {
  let intent
  try {
    intent = prepare(input)
  } catch {
    return 'invalid'
  }
  if (!intent) return 'invalid'
  let result: DispatchResult
  try {
    result = await store.reserveOrRead(intent.scope, slot => decide(slot, intent))
  } catch {
    result = 'uncertain'
  }
  try {
    return permitted(store.current(), intent.job) ? result : 'denied'
  } catch {
    return 'denied'
  }
}
