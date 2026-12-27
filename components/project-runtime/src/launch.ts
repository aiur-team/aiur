import type { ProjectContext, ProjectInstance } from './context.ts'

type Dispatch = {
  key: string
  work: string
  intentDigest: string
  /** Exact child claim reference, or null for independently authorized, tracker-free work. */
  claim: string | null
  /** Existing head to preserve. Without this, prepare a new checkout at the current target. */
  resume?: string
}
type Intent = Readonly<{ key: string, intentDigest: string }>
type Job = ProjectInstance & Readonly<Dispatch & { intent: Intent, history: string }>
type Reserved = Job & { readonly attempt: string }
type Preparation = Reserved & Readonly<{ grant: string, revision: string, snapshot: string }>
type Checkout = Readonly<{ attempt: string, grant: string, path: string, head: string }>
type Isolation = Readonly<{ attempt: string, grant: string, binding: string }>

/** Original admitted scope and immutable inputs for one worker. Retain these across reloads. */
export type Launch = Preparation & Checkout & Isolation

type Live = ProjectInstance & {
  /** Current permission for this exact project, dispatch and route, independent of inspection. */
  allowed: boolean
  paused: boolean
  holdsClear: boolean
  /** Only a verified, unexpired child grant can match tracked work. Null explicitly permits direct work. */
  claim: string | null
  revision: string
  /** Change on each relevant producer or scope change. */
  snapshot: string
  attempt?: string
  grant?: string
  binding?: string
}
type Report = { attempt: string, grant: string, status: 'running' | 'stopped' }

/** Current owners of admission, workspace, isolation, capacity and the durable attempt. */
export interface LaunchPorts {
  /**
   * Serialize each synchronous decision once against project changes, claims, holds and grants.
   * Supply current facts, including the approved parallel work snapshot. At launch also recheck
   * the exact attempt, live capacity grant and isolation binding against the prepared workspace.
   */
  gate<T>(job: Job | Launch, decide: (live: Live | undefined) => T): T
  grant: {
    /**
     * Acquire a fresh grant, or return undefined while busy or uncertain. On retry the grant owner
     * may retire an earlier preparation only under the gate after proving its exact holder and helpers
     * stopped and Runner never admitted it. Never reuse that preparation's grant or binding.
     */
    acquire(job: Reserved): string | undefined
    /** Idempotently free only this attempt's exact grant after non-start or confirmed stop. */
    release(job: Preparation): void
  }
  /**
   * Prepare a private path per attempt and grant. Fence writes on the current grant. A delayed callback
   * must never modify a replacement checkout. For resume preserve existing edits and reconcile with revision.
   */
  workspace(job: Preparation): Promise<Checkout | undefined>
  /** Bind only this grant and private checkout. Fence preparation as above. Start nothing. */
  isolation(job: Preparation & Checkout): Promise<Isolation | undefined>
  runner: {
    /** Look up the saved intent by scoped key. Only proven absence returns undefined. */
    find(intent: Intent): Launch | undefined
    /** Reserve by semantic intent before preparation. A changed intent under the same key conflicts. */
    reserve(intent: Intent): { attempt: string } | 'denied' | 'conflict'
    /** True saves a new intent durably. False is already used. Only denied proves this grant unused. */
    admit(launch: Launch): boolean | 'denied'
    /** Submit once under the admission lock, then report asynchronously. */
    start(launch: Launch): Promise<Report | undefined>
    /** Query the original worker, even after pause or reload. Silence never proves an exit. */
    lookup(launch: Launch): Promise<Report | undefined>
  }
}

type Refusal = 'conflict' | 'denied' | 'held' | 'stale' | 'wait' | 'unavailable'
type Status = { kind: 'running' | 'stopped' | 'unknown', attempt: string, history: string }

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function blocked(job: Job, live: Live): Refusal | undefined {
  if (live.paused !== false || live.holdsClear !== true) return 'held'
  if (live.claim !== job.claim || !named(live.revision) || !named(live.snapshot)) return 'stale'
}

function authorized<T>(
  scope: ProjectContext, job: Job | Launch, ports: LaunchPorts, decide: (live: Live) => T,
): T | Refusal {
  return ports.gate(job, live => {
    if (!live || live.allowed !== true) return 'denied'
    let result: T | Refusal = 'stale'
    scope.receive(live, () => { result = decide(live) })
    return result
  })
}

type Reservation = Preparation | { prior: Launch } | Refusal

function reserve(job: Job, ports: LaunchPorts, live: Live): Reservation {
  const { intent, host, project, instance } = job
  const prior = ports.runner.find(intent)
  if (prior) {
    if (prior.intent.key !== intent.key || prior.intent.intentDigest !== intent.intentDigest ||
        prior.host !== host || prior.project !== project || prior.instance !== instance) return 'conflict'
    return { prior }
  }
  const reason = blocked(job, live)
  if (reason) return reason
  const reservation = ports.runner.reserve(intent)
  if (typeof reservation === 'string') return reservation
  if (!named(reservation.attempt)) return 'denied'
  const reserved = Object.freeze({ ...job, attempt: reservation.attempt })
  const grant = ports.grant.acquire(reserved)
  if (!grant || !named(grant)) return 'wait'
  return Object.freeze({ ...reserved, grant, revision: live.revision, snapshot: live.snapshot })
}

function unknown({ attempt, history }: Launch): Status {
  return { kind: 'unknown', attempt, history }
}

async function observe(job: Launch, ports: LaunchPorts, action: 'start' | 'lookup'): Promise<Status> {
  const { attempt, grant, history } = job
  try {
    const report = await ports.runner[action](job)
    if (report?.attempt !== attempt || report.grant !== grant) return unknown(job)
    if (report.status === 'running') return { kind: 'running', attempt, history }
    if (report.status === 'stopped') {
      ports.grant.release(job)
      return { kind: 'stopped', attempt, history }
    }
  } catch {
    // The worker might have started even if its reply never arrived.
  }
  return unknown(job)
}

/**
 * Admit one scoped dispatch or reconcile its original intent without another launch.
 * @param scope - Context from projectAction. Inspection alone never grants permission to start.
 * @param dispatch - Stable key and intent, including any child claim or existing checkout head.
 * @param ports - Trusted owners with a common admission lock and recoverable runner records.
 * @returns A refusal or the authorized observation. Lost access can hide an admitted start. Retry only by key.
 */
export async function bindAttempt(
  scope: ProjectContext, dispatch: Dispatch, ports: LaunchPorts,
): Promise<Status | Refusal> {
  const { host, project, instance, generation } = scope
  const { key, work, intentDigest, claim, resume } = dispatch
  if (![key, work, intentDigest].every(named) || (claim !== null && !named(claim)) ||
      (resume !== undefined && !named(resume))) return 'denied'
  // Generation belongs in the history and saved launch, never in the recovery key.
  const intent = Object.freeze({
    key: JSON.stringify([host, project, instance, key]),
    intentDigest: JSON.stringify([work, intentDigest, claim, resume]),
  })
  const job = Object.freeze({
    host, project, instance, generation, key, work, intentDigest, claim, resume, intent, history: scope.storageKey(work),
  })
  // An asynchronous answer can outlive the grant that requested it.
  function disclose(status: Status) {
    try {
      return authorized(scope, job, ports, () => status)
    } catch {
      return 'unavailable' as const
    }
  }

  let prepared: Reservation
  try {
    prepared = authorized(scope, job, ports, live => reserve(job, ports, live))
  } catch {
    return 'unavailable'
  }
  if (typeof prepared === 'string') return prepared
  if ('prior' in prepared) return disclose(await observe(prepared.prior, ports, 'lookup'))

  const { attempt, revision, snapshot, grant } = prepared
  let spent: Launch | undefined
  try {
    const checkout = await ports.workspace(prepared)
    if (checkout?.attempt !== attempt || checkout.grant !== grant || checkout.head !== (resume ?? revision) || !named(checkout.path)) return 'stale'
    const checked = Object.freeze({ ...prepared, head: checkout.head, path: checkout.path })
    const isolation = await ports.isolation(checked)
    if (isolation?.attempt !== attempt || isolation.grant !== grant || !named(isolation.binding)) return 'stale'
    const launch = Object.freeze({ ...checked, binding: isolation.binding })
    const outcome = await authorized(scope, launch, ports, live => {
      const reason = blocked(job, live)
      if (reason) return reason
      if (live.revision !== revision || live.snapshot !== snapshot || live.attempt !== attempt ||
          live.grant !== grant || live.binding !== launch.binding) return 'stale'
      spent = launch
      const admitted = ports.runner.admit(launch)
      if (admitted === 'denied') {
        spent = undefined
        return 'denied'
      }
      if (admitted !== true) return unknown(launch)
      return observe(launch, ports, 'start')
    })
    return typeof outcome === 'string' ? outcome : disclose(outcome)
  } catch {
    return spent ? disclose(unknown(spent)) : 'unavailable'
  } finally {
    if (!spent) {
      try {
        ports.grant.release(prepared)
      } catch {
        return 'unavailable'
      }
    }
  }
}
