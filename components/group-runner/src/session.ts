import { createHash, randomUUID } from 'node:crypto'
import { bindingFields, copyBinding, sameBinding } from './identity.ts'
import { progressPort, type Progress, type Milestone, type ProgressEvent } from './progress.ts'
import { preflight, checkReceiver, checkSession, nextLimits, readLimits, type SetupHold } from './checks.ts'

/** @internal Surface the original declarations on the public session entry. */
export type { Progress, Milestone, ProgressEvent, SetupHold }

/** Instructions paired with the SHA-256 digest of their exact text. */
export type Guide = { digest: string, body: string }
/** Provider confirmation of a guide for one session and step. Echo the opaque scope received at delivery. */
export type GuideReceipt = { session: string, step: string, digest: string, scope: string }
/** Pin the chosen route, exact model release, requested effort when required and claim generation when coordinated. */
export type Binding = {
  attempt: string, route: string, account: string, model: string, role: string, effort?: string, generation?: string
  /** Opaque reservation fingerprint supplied with the matching funded provider. */
  funding?: string
}
/**
 * One step’s inputs and limits. Set maxGuideBytes to a nonnegative safe integer for the required UTF-8 content.
 * Optional loader methods receive a fresh copy of the declared guide fields as `this` on each request.
 * Loaders must authorize their own reads, including any use of captured state. Runner checks the returned bytes.
 */
export type Run = {
  binding: Binding
  step: string
  revision: string
  // The brief and every guide this step needs. A changed brief has a new digest, so it is sent again.
  required: readonly Guide[]
  optional: readonly { id: string, digest: string, about: string, load(): Promise<string> }[]
  maxGuideBytes: number
  tools: { required: readonly string[], permitted: readonly string[] }
  limits: { turns: number, callsPerTurn: number, deadlineMs: number, spendCap: string }
  hosted: boolean
  progressIntervalMs: number
}
/** Effective settings after restriction. Omit unreported values. Null means explicitly unsupported. */
export type Effective = {
  session: string, role: string, model?: string | null, effort?: string | null, revision: string
  tools: readonly string[], callsPerTurn?: number, uploadApproved?: boolean
}
/** One prompt with absolute expiry and time left at dispatch (both ms), spend and any progress request. */
export type TurnInput = {
  prompt: string, deadlineMs: number, remainingMs: number, spendCap: string, spent: string | 'unknown', progressRequest?: string
}
/** Parts of a coordinated assignment that some receivers cannot confirm. */
export type ReceiverNeed = 'guides' | 'generation' | 'funding'
/** Adapter that enforces current permissions when opening, restricting and using a worker session. */
export interface Provider {
  /**
   * Needs that this receiver can never confirm. Runner refuses a run with one of them before any provider call or saved session.
   * Omission means unknown and an empty list is only a claim. Neither is evidence. Each receipt, owner and funding check still applies.
   * A new funded attempt with guides is refused while this is omitted. An unreadable or invalid answer stops every new attempt, resume and turn.
   * Runner reads it again right before each open, lookup, guide and turn. A session handle keeps a limit until a usable answer lifts it.
   */
  readonly unsupported?: readonly ReceiverNeed[] | undefined
  /** Optional funded route check. Required whenever the binding carries a reservation fingerprint. */
  funding?(binding: Binding): boolean
  // The adapter must enforce current authority at each effect, including opening an empty session.
  open(binding: Binding): Promise<string>
  // Find the session already created for this attempt, without creating one.
  find(attempt: string): Promise<string | null>
  /** Apply and verify the exact settings at setup and before each turn. */
  restrict(session: string, rules: { tools: readonly string[], callsPerTurn: number }, binding: Binding): Promise<Effective>
  /** Report current possession. A query cannot renew old evidence or change its scope. */
  receipts(session: string, query: { step: string, scope: string }): Promise<readonly GuideReceipt[]>
  /** Preserve the scope of this binding and revision on the worker's acknowledgment. */
  deliver(session: string, step: string, guide: Guide, scope: string): Promise<void>
  /** Enforce the binding, grant and guide residency atomically with the prompt. Keep worker callbacks local. */
  turn(session: string, input: TurnInput, worker: {
    binding: Binding
    report(reply: Progress): boolean
    milestone(update: Milestone): boolean
  }): Promise<{ output: string, spent?: string }>
}
/** Durable attempt state used to retire old handles and avoid resending a turn with an unknown outcome. */
export type Saved = {
  binding: Binding, handle?: string, retired?: boolean, session?: string, delivered: string[]
  turns: number, turnOpen: boolean, spent?: string, progress?: readonly ProgressEvent[]
  /** Original absolute expiry in ms. Older rows without one support recovery reads only. */
  deadlineMs?: number
  /** Opaque, immutable ticket attribution saved by the optional usage entry before sending. */
  usageIntent?: { key: string, ticket: string, model: string }
  /**
   * Sorted digests of the required guides checked for the last counted turn. A new opening changes `delivered` and keeps these.
   * An empty list means that the turn needed none. An absent field or another turn means unknown.
   */
  turnGuides?: { turn: number, digests: readonly string[] }
}
/** Serialize changes per attempt and commit the saved state only after the decision returns. */
export interface Store {
  /** Required for a coordinated attempt. Check live ownership inside the transaction. */
  owns?(attempt: string, generation: string): boolean
  transact<T>(attempt: string, decide: (saved: Saved | undefined) => { result: T, save?: Saved }): T
}
const sha = (body: string) => createHash('sha256').update(body).digest('hex')
const present = (value: unknown) => typeof value === 'string' && value.trim().length > 0
/** @internal A preview refuses an unnamed worker for the same reason as openSession. */
export const identified = (binding: Binding) => bindingFields.every(field => present(binding[field])) &&
  [binding.effort, binding.generation, binding.funding].every(value => value === undefined || present(value))

function boundDeadline(saved: Saved | undefined, requested: number) {
  if (!saved) return requested
  const prior = saved.deadlineMs
  return prior !== undefined && Number.isSafeInteger(prior) ? Math.min(prior, requested) : 0
}

/** @internal A trusted caller rejecting a refresh can retire only its exact binding. Active turns settle normally. */
export function retireSession(binding: Binding, store: Store): void {
  if (!identified(binding)) return
  store.transact(binding.attempt, saved => {
    const result = undefined
    if (!saved || !sameBinding(saved.binding, binding)) return { result }
    return { result, save: { ...saved, retired: true } }
  })
}

/**
 * Open or resume a worker and verify its permissions and required instructions before accepting prompts.
 * A matching refresh retires the previous handle even if local validation fails. A pending turn can still settle its cost.
 * A refresh may shorten this handle's time but cannot extend the attempt's original deadline.
 * Retiring a handle does not cancel its attempt. To block further turns, keep refusing access or, for coordinated work, end its ownership.
 * @param input - Settings for this handle, captured at entry. The provider still checks live authority at each effect.
 * @param clock - Current time in milliseconds on the same clock as the deadline.
 * @param canUse - A synchronous veto from the caller. Check all required grants and the optional ID, if given.
 * @returns A ready handle or refusal. Route each distinct setup key to one decision for its affected step.
 * No refusal, including `unsupported` with `permissions`, shows that no session was opened. Never close a spending hold as zero because of one.
 * The local handle accepts voluntary milestones and requested replies. Retain its journal for recovery.
 */
export async function openSession(input: Run, provider: Provider, store: Store, clock: () => number,
  canUse?: (optionalId?: string) => boolean) {
  const unsupported = (unmet: string[], setup?: SetupHold) => ({ kind: 'unsupported', unmet, ...(setup && { setup }) }) as const
  const uncertain = { kind: 'uncertain' } as const
  let binding: Binding
  try {
    binding = copyBinding(input.binding)
  } catch {
    return unsupported(['binding'])
  }
  if (!identified(binding)) return unsupported(['binding'])
  let settings: ReturnType<typeof preflight>
  try {
    settings = preflight(input, binding, clock())
  } catch {
    retireSession(binding, store)
    return unsupported(['instructions'])
  }
  const { run, invalid, guides } = settings
  const { step, limits } = run, { attempt, generation } = binding

  // Reading can run adapter code. Do it outside the store, except before a new row, and last before an effect.
  let answer: ReturnType<typeof readLimits>, silent = false
  function ask() {
    // Adapter code can use this handle meanwhile. Combine with what it learned.
    const now = readLimits(provider)
    silent = now === undefined
    answer = now ?? answer
  }
  function unmet(fresh = false, needed = guides.size) {
    // Silence after an answer stops only a job that the limits could touch.
    const limited = needed > 0 || generation !== undefined || binding.funding !== undefined
    return checkReceiver(silent && limited ? nextLimits(answer, undefined) : answer, binding, needed, fresh)
  }
  function denied(needed?: number) {
    ask()
    return unmet(false, needed).length > 0
  }

  if (invalid.length) {
    retireSession(binding, store)
    // The access check can run host code. Never ask for a hold that this receiver could not use.
    if (settings.setup) ask()
    const allowed = settings.setup && store.transact(attempt, saved => ({
      result: (!saved || sameBinding(saved.binding, binding)) &&
        !unmet(!saved).length &&
        typeof admittedAt(undefined, boundDeadline(saved, limits.deadlineMs)) === 'number',
    }))
    return unsupported(invalid, allowed ? settings.setup : undefined)
  }

  // Store access and receipt checks may outlast a grant or deadline.
  function currentTime(deadlineMs = limits.deadlineMs) {
    try {
      const now = clock()
      return Number.isFinite(now) && now >= 0 && now < deadlineMs ? now : 'deadline'
    } catch {
      return 'deadline'
    }
  }

  function admittedAt(id?: string, deadlineMs = limits.deadlineMs): number | 'permissions' | 'deadline' {
    try {
      if (generation && store.owns?.(attempt, generation) !== true) return 'permissions'
      if (canUse && canUse(id) !== true) return 'permissions'
      if ((binding.funding !== undefined || provider.funding !== undefined) &&
          provider.funding?.(copyBinding(binding)) !== true) return 'permissions'
      return currentTime(deadlineMs)
    } catch {
      return 'permissions'
    }
  }

  // A resume retires the previous handle before any asynchronous permission check.
  const handle = randomUUID()
  ask()
  type Opening = { kind: 'opening', isNew: boolean, session?: string, deadlineMs: number }
    | { kind: 'conflict', original: Binding } | typeof uncertain | ReturnType<typeof unsupported>
  const start = store.transact<Opening>(attempt, saved => {
    if (saved && !sameBinding(saved.binding, binding))
      return { result: { kind: 'conflict', original: copyBinding(saved.binding) } }
    // The outstanding turn may finish accounting. No further prompts may follow on that handle.
    if (saved?.turnOpen) return { result: uncertain, save: { ...saved, retired: true } }
    // A host may reserve its thread on the first funding or open call. Refuse before both.
    const refuse = () => unmet(!saved).length
      ? { result: unsupported(unmet(!saved)), save: saved && { ...saved, retired: true } } : undefined
    const refused = refuse()
    if (refused) return refused
    const deadlineMs = boundDeadline(saved, limits.deadlineMs)
    const start = admittedAt(undefined, deadlineMs)
    if (typeof start === 'string') return { result: unsupported([start]), save: saved && { ...saved, retired: true } }
    // The host checks can change the answer. Refuse a new attempt while nothing is saved.
    if (!saved) ask()
    const changed = refuse()
    if (changed) return changed
    const prior = saved ?? { binding, deadlineMs, turns: 0, turnOpen: false }
    return { result: { kind: 'opening', isNew: !saved, session: saved?.session, deadlineMs },
      save: { ...prior, handle, retired: false, delivered: [] } }
  })
  if (start.kind !== 'opening') return start
  const { isNew } = start
  limits.deadlineMs = start.deadlineMs
  if (currentTime() === 'deadline') return unsupported(['deadline'])
  // Refuse on this handle only, without another host check.
  function refuseHandle() {
    store.transact(attempt, saved => ({
      result: undefined, ...(saved?.handle === handle && { save: { ...saved, retired: true } }),
    }))
    return unsupported(unmet())
  }
  // A new row is already saved. Only its owner can say that nothing opened, so a later start may look it up but never opens again.
  if (denied()) return start.isNew ? uncertain : refuseHandle()
  const session = start.session ??
    await (isNew ? provider.open(copyBinding(binding)) : provider.find(attempt)).catch(() => null)
  // Session identity survives a late reply. Only the current owner can use it.
  type SetupCheck = number | ReturnType<typeof unsupported> | typeof uncertain
  function checkpoint(change?: Partial<Saved>) {
    const checked = store.transact<SetupCheck>(attempt, saved => {
      if (saved?.handle !== handle || saved.retired || (saved.session ?? session) !== session) {
        // The original opener can still name its session. It regains no handle and replaces no other identity.
        const late = change && present(change.session) && isNew && saved && saved.session === undefined &&
          sameBinding(saved.binding, binding)
        return { result: uncertain, ...(late && { save: { ...saved, session: change.session } }) }
      }
      const now = admittedAt()
      if (typeof now === 'string') return {
        result: unsupported([now]), save: { ...saved, ...(session && { session }), retired: true },
      }
      return { result: now, ...(change && { save: { ...saved, ...change } }) }
    })
    if (typeof checked !== 'number') return checked
    const now = currentTime()
    return now === 'deadline' ? unsupported([now]) : now
  }
  if (!session) return uncertain
  const opened = checkpoint({ session })
  if (typeof opened !== 'number') return opened
  const accepted = await checkSession(run, provider, session)
  const restricted = checkpoint(accepted.unmet.length ? { retired: true } : undefined)
  if (typeof restricted !== 'number') return restricted
  if (accepted.unmet.length) return unsupported(accepted.unmet, accepted.setup)

  // A provider can reuse a session ID across attempts and checkouts.
  const identity = binding.effort || generation || binding.funding ? [binding] : bindingFields.map(field => binding[field])
  const scope = sha(JSON.stringify([...identity, run.revision]))
  async function confirmed() {
    if (!guides.size) return new Set<string>()
    const rows = await provider.receipts(session!, { step, scope }).catch(() => [])
    return new Set(rows.filter(row => row.session === session && row.step === step && row.scope === scope).map(row => row.digest))
  }
  const before = await confirmed()
  for (const guide of guides.values()) if (!before.has(guide.digest)) {
    const delivery = checkpoint()
    if (typeof delivery !== 'number') return delivery
    if (denied()) return refuseHandle()
    await provider.deliver(session, step, { ...guide }, scope).catch(() => {})
  }
  const sent = checkpoint()
  if (typeof sent !== 'number') return sent
  const after = await confirmed(), missing = [...guides.keys()].filter(digest => !after.has(digest))
  const ready = checkpoint(missing.length ? undefined : { delivered: [...guides.keys()] })
  if (typeof ready !== 'number') return ready
  if (missing.length) return { kind: 'pending', session, missing } as const

  let checking = false, delivering = false
  const canLoad = (id: string) => !checking && !delivering && store.transact(attempt, saved => ({
    result: saved?.handle === handle && !saved.retired && !saved.turnOpen && typeof admittedAt(id) === 'number',
  })) && currentTime() !== 'deadline'

  // A receipt read can cross a refresh. Count a turn only after the final check.
  function claimTurn(reserve: boolean) {
    type Admission = Saved | 'busy' | 'turns' | 'stale' | 'permissions' | 'deadline' | 'receiver'
    const refused = denied()
    const claim = store.transact<Admission>(attempt, saved => {
      if (saved?.handle !== handle || saved.retired) return { result: 'stale' }
      if (saved.turnOpen) return { result: 'busy' as const }
      if (refused) return { result: 'receiver' }
      const now = admittedAt()
      if (typeof now === 'string') return { result: now }
      if (saved.turns >= limits.turns) return { result: 'turns' }
      if (!reserve) return { result: saved }
      const turn = saved.turns + 1
      return { result: saved, save: { ...saved, turns: turn, turnOpen: true, turnGuides: { turn, digests: [...guides.keys()].sort() } } }
    })
    if (!reserve && typeof claim !== 'string' && currentTime() === 'deadline') return 'deadline'
    return claim
  }

  const optional = run.optional.filter(({ digest }) => !guides.has(digest))
  let nextRequestMs = ready + run.progressIntervalMs, request: string | undefined
  const updates = progressPort(store, binding, handle, admittedAt, () => request)
  return {
    kind: 'ready', session,
    optional: optional.map(({ id, about }) => ({ id, about })),
    /** False also means a check, delivery or turn is in progress. Optional reads may be retried. */
    async loadOptional(id: string) {
      // The optional guide is itself a need, even in a run without required ones.
      if (!canLoad(id) || denied(guides.size + 1)) return false
      const guide = optional.find(row => row.id === id), body = await guide?.load().catch(() => undefined)
      if (!guide || body === undefined || sha(body) !== guide.digest) return false
      if (!canLoad(id)) return false
      // Block turns first. The last reading can run adapter code.
      delivering = true
      try {
        if (denied(guides.size + 1)) return false
        await provider.deliver(session, step, { digest: guide.digest, body }, scope)
        return true
      } catch {
        return false
      } finally {
        delivering = false
      }
    },
    async turn(prompt: string) {
      if (checking || delivering) return { kind: 'stopped', reason: 'busy' } as const
      const blocked = claimTurn(false)
      if (typeof blocked === 'string') return { kind: 'stopped', reason: blocked } as const
      checking = true
      try {
        if (guides.size) {
          const receipts = await confirmed()
          for (const digest of guides.keys()) if (!receipts.has(digest))
            return { kind: 'stopped', reason: 'instructions' } as const
          const after = claimTurn(false)
          if (typeof after === 'string') return { kind: 'stopped', reason: after } as const
        }
        const check = await checkSession(run, provider, session)
        if (check.unmet.length) {
          if (typeof checkpoint({ retired: true }) !== 'number') return { kind: 'stopped', reason: 'stale' } as const
          return { ...check, kind: 'stopped', reason: 'permissions' } as const
        }
      } finally {
        checking = false
      }
      const claim = claimTurn(true)
      if (typeof claim === 'string') return { kind: 'stopped', reason: claim } as const
      // An undone turn leaves the count and the guides of the turn before it.
      const undone = ({ turnGuides, ...saved }: Saved): Saved =>
        ({ ...saved, turns: claim.turns, turnOpen: false, ...(claim.turnGuides && { turnGuides: claim.turnGuides }) })
      const now = currentTime()
      if (now === 'deadline') {
        // The reservation committed but the prompt has not left this process.
        return store.transact(attempt, saved => {
          const result = { kind: 'stopped', reason: 'deadline' } as const
          if (saved?.handle !== handle || !saved.turnOpen || saved.turns !== claim.turns + 1) return { result }
          return { result, save: { ...undone(saved), retired: true } }
        })
      }
      if (denied()) {
        // Nothing left this process either. Undo exactly this turn and keep a retirement that arrived meanwhile.
        return store.transact<typeof uncertain | { kind: 'stopped', reason: 'receiver' }>(attempt, saved =>
          saved?.handle !== handle || !saved.turnOpen || saved.turns !== claim.turns + 1 ? { result: uncertain }
            : { result: { kind: 'stopped', reason: 'receiver' }, save: undone(saved) })
      }
      // Missed intervals leave one request, carried by a turn that was happening anyway.
      request = undefined
      if (run.progressIntervalMs > 0 && now >= nextRequestMs) {
        request = attempt + '/' + (claim.turns + 1)
        nextRequestMs = now + run.progressIntervalMs
      }
      const input = { prompt, deadlineMs: limits.deadlineMs, remainingMs: limits.deadlineMs - now,
        spendCap: limits.spendCap, spent: claim.spent ?? 'unknown', ...(request && { progressRequest: request }) }
      const requested = request
      const report = (reply: Progress) => requested !== undefined && requested === request && updates.report(reply)
      const worker = { binding: copyBinding(binding), report, milestone: updates.milestone }
      const reply = await provider.turn(session, input, worker).catch(() => null)
      // The turn may have run. Leave it open so nobody sends it again.
      if (!reply) return uncertain
      type Done = { kind: 'done', retired: true } | { kind: 'done', output: string }
      return store.transact<typeof uncertain | Done>(attempt, saved => {
        if (saved?.handle !== handle || !saved.turnOpen || saved.turns !== claim.turns + 1) return { result: uncertain }
        // A confirmed turn must not look retryable. A retired caller recovers the output with fresh access.
        const retired = saved.retired === true || typeof admittedAt() !== 'number'
        const result: Done = retired ? { kind: 'done', retired } : { kind: 'done', output: reply.output }
        return { result, save: { ...saved, retired, turnOpen: false, spent: reply.spent } }
      })
    },
    ...updates,
  } as const
}
