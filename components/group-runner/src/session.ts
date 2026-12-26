import { createHash, randomUUID } from 'node:crypto'
import { bindingFields, sameBinding } from './identity.ts'

/** Instructions paired with the SHA-256 digest of their exact text. */
export type Guide = { digest: string, body: string }
/** Provider confirmation of a guide for one session and step. Echo the opaque scope received at delivery. */
export type GuideReceipt = { session: string, step: string, digest: string, scope: string }
/** The route, account, model and role fixed when the attempt was admitted. */
export type Binding = { attempt: string, route: string, account: string, model: string, role: string }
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
/** Restrictions and checkout reported by the provider after it limits the session. */
export type Effective = {
  session: string, role: string, model: string, revision: string
  tools: readonly string[], callsPerTurn?: number, uploadApproved?: boolean
}
/** One prompt with the remaining time, spending context and any due progress request. */
export type TurnInput = {
  prompt: string, remainingMs: number, spendCap: string, spent: string | 'unknown', progressRequest?: string
}
/** Adapter that enforces current permissions when opening, restricting and using a worker session. */
export interface Provider {
  // The adapter must enforce current authority at each effect, including opening an empty session.
  open(binding: Binding): Promise<string>
  // Find the session already created for this attempt, without creating one.
  find(attempt: string): Promise<string | null>
  restrict(session: string, rules: { tools: readonly string[], callsPerTurn: number }): Promise<Effective>
  /** Report current possession. A query cannot renew old evidence or change its scope. */
  receipts(session: string, query: { step: string, scope: string }): Promise<readonly GuideReceipt[]>
  /** Preserve the scope of this binding and revision on the worker's acknowledgment. */
  deliver(session: string, step: string, guide: Guide, scope: string): Promise<void>
  /** Enforce the current grant and instruction residency atomically with the prompt. */
  turn(session: string, input: TurnInput): Promise<{ output: string, spent?: string }>
}
/** Durable attempt state used to retire old handles and avoid resending a turn with an unknown outcome. */
export type Saved = { binding: Binding, handle?: string, retired?: boolean, session?: string, delivered: string[], turns: number, turnOpen: boolean, spent?: string }
/** Serialize changes per attempt and commit the saved state only after the decision returns. */
export interface Store {
  transact<T>(attempt: string, decide: (saved: Saved | undefined) => { result: T, save?: Saved }): T
}
/** Estimate for one progress request. A null percentage means the worker cannot yet estimate completion. */
export type Progress = { attempt: string, request: string, percent: number | null, step: string }

const sha = (body: string) => createHash('sha256').update(body).digest('hex')
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const present = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const identified = (binding: Binding) => bindingFields.every(field => present(binding[field]))

/** @internal A trusted caller rejecting a refresh can retire only its exact binding. Active turns settle normally. */
export function retireSession(binding: Binding, store: Store): void {
  if (!identified(binding)) return
  store.transact(binding.attempt, saved => {
    const result = undefined
    if (!saved || !sameBinding(saved.binding, binding)) return { result }
    return { result, save: { ...saved, retired: true } }
  })
}

function copyBinding({ attempt, route, account, model, role }: Binding): Binding {
  return { attempt, route, account, model, role }
}

function snapshotRun(input: Run, binding: Binding): Run {
  const { step, revision, required, optional, maxGuideBytes, tools, limits, hosted, progressIntervalMs } = input
  const { turns, callsPerTurn, deadlineMs, spendCap } = limits
  return {
    binding, step, revision, maxGuideBytes, hosted, progressIntervalMs,
    limits: { turns, callsPerTurn, deadlineMs, spendCap },
    tools: { required: [...tools.required], permitted: [...tools.permitted] },
    required: [...required].map(({ digest, body }) => ({ digest, body })),
    optional: [...optional].map(({ id, digest, about, load }) => ({
      id, digest, about, load: async () => load.call({ id, digest, about, load }),
    })),
  }
}

function preflight(run: Run, now: number) {
  const { step, limits, tools, maxGuideBytes } = run
  const guides = new Map<string, Guide>()
  const invalid: string[] = []
  if (![step, run.revision, limits.spendCap].every(present)) invalid.push('binding')
  if (!count(limits.turns) || !count(limits.callsPerTurn) || !count(limits.deadlineMs) || !count(run.progressIntervalMs)) invalid.push('limits')
  if (limits.deadlineMs <= now) invalid.push('deadline')
  for (const guide of run.required) {
    if (sha(guide.body) !== guide.digest) invalid.push('guide ' + guide.digest)
    guides.set(guide.digest, guide)
  }
  const preloadBytes = [...guides.values()].reduce((bytes, { body }) => bytes + Buffer.byteLength(body), 0)
  if (!count(maxGuideBytes) || preloadBytes > maxGuideBytes) invalid.push('guide size')
  for (const tool of tools.required) if (!tools.permitted.includes(tool)) invalid.push('tool ' + tool)
  return { run, guides, invalid }
}

/**
 * Open or resume a worker and verify its permissions and required instructions before accepting prompts.
 * A matching refresh retires the previous handle even if local validation fails. A pending turn can still settle its cost.
 * @param input - Settings for this handle, captured at entry. The provider still checks live authority at each effect.
 * @param clock - Current time in milliseconds on the same clock as the deadline.
 * @param canUse - A synchronous veto from the caller. Check all required grants and the optional ID, if given.
 * @returns A session handle when ready, or a pending, unsupported, conflicting or uncertain result.
 */
export async function openSession(input: Run, provider: Provider, store: Store, clock: () => number,
  canUse?: (optionalId?: string) => boolean) {
  const unsupported = (unmet: string[]) => ({ kind: 'unsupported', unmet }) as const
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
    settings = preflight(snapshotRun(input, binding), clock())
  } catch {
    retireSession(binding, store)
    return unsupported(['instructions'])
  }
  const { run, invalid, guides } = settings
  const { step, tools, limits } = run, { attempt } = binding

  if (invalid.length) {
    retireSession(binding, store)
    return unsupported(invalid)
  }

  // Store access and receipt checks may outlast a grant or deadline.
  function admittedAt(id?: string): number | 'permissions' | 'deadline' {
    try {
      if (canUse && canUse(id) !== true) return 'permissions'
      const now = clock()
      return Number.isFinite(now) && now < limits.deadlineMs ? now : 'deadline'
    } catch {
      return 'permissions'
    }
  }

  // A resume retires the previous handle before any asynchronous permission check.
  const handle = randomUUID()
  type Opening = { kind: 'opening', isNew: boolean, session?: string }
    | { kind: 'conflict', original: Binding } | typeof uncertain | ReturnType<typeof unsupported>
  const start = store.transact<Opening>(attempt, saved => {
    if (saved && !sameBinding(saved.binding, binding))
      return { result: { kind: 'conflict', original: copyBinding(saved.binding) } }
    // The outstanding turn may finish accounting. No further prompts may follow on that handle.
    if (saved?.turnOpen) return { result: uncertain, save: { ...saved, retired: true } }
    const start = admittedAt()
    if (typeof start === 'string') return { result: unsupported([start]), save: saved && { ...saved, retired: true } }
    const prior = saved ?? { binding, delivered: [], turns: 0, turnOpen: false }
    return { result: { kind: 'opening', isNew: !saved, session: saved?.session }, save: { ...prior, handle, retired: false, delivered: [] } }
  })
  if (start.kind !== 'opening') return start
  const session = start.session ??
    await (start.isNew ? provider.open(copyBinding(binding)) : provider.find(attempt)).catch(() => null)
  const current = (change?: Partial<Saved>) => store.transact(attempt, saved => {
    if (saved?.handle !== handle || saved.retired) return { result: false }
    return change ? { result: true, save: { ...saved, ...change } } : { result: true }
  })
  if (!session || !current({ session })) return uncertain

  // Prove the session is limited before it sees the brief, on every open and resume.
  const effective = await provider.restrict(session, { tools: [...tools.permitted], callsPerTurn: limits.callsPerTurn }).catch(() => null)
  if (!effective || effective.session !== session) return unsupported(['permissions'])
  const granted = [...effective.tools], { callsPerTurn } = effective
  const unmet = [
    ...tools.required.filter(tool => !granted.includes(tool)).map(tool => 'missing tool ' + tool),
    ...granted.filter(tool => !tools.permitted.includes(tool)).map(tool => 'extra tool ' + tool),
  ]
  if (!count(callsPerTurn) || callsPerTurn > limits.callsPerTurn) unmet.push('call limit')
  for (const field of ['role', 'model'] as const) if (effective[field] !== binding[field]) unmet.push(field)
  if (effective.revision !== run.revision) unmet.push('checkout')
  if (run.hosted && effective.uploadApproved !== true) unmet.push('upload')
  if (unmet.length) return unsupported(unmet)

  // A provider can reuse a session ID across attempts and checkouts.
  const scope = sha(JSON.stringify([...bindingFields.map(field => binding[field]), run.revision]))
  async function confirmed() {
    if (!guides.size) return new Set<string>()
    const rows = await provider.receipts(session!, { step, scope }).catch(() => [])
    return new Set(rows.filter(row => row.session === session && row.step === step && row.scope === scope).map(row => row.digest))
  }
  const before = await confirmed()
  for (const guide of guides.values()) if (!before.has(guide.digest)) {
    if (!current()) return uncertain
    const delivery = admittedAt()
    if (typeof delivery === 'string') return unsupported([delivery])
    await provider.deliver(session, step, { ...guide }, scope).catch(() => {})
  }
  const after = await confirmed(), missing = [...guides.keys()].filter(digest => !after.has(digest))
  if (missing.length) return { kind: 'pending', session, missing } as const
  const ready = admittedAt()
  if (typeof ready === 'string') return unsupported([ready])
  if (!current({ delivered: [...guides.keys()] })) return uncertain

  let checking = false, delivering = false
  const canLoad = (id: string) => !checking && !delivering && store.transact(attempt, saved => ({
    result: saved?.handle === handle && !saved.retired && !saved.turnOpen && typeof admittedAt(id) === 'number',
  }))

  // A receipt read can cross a refresh. Count a turn only after the final check.
  function claimTurn(reserve: boolean) {
    type Admission = { claim: Saved, now: number } | 'busy' | 'turns' | 'stale' | 'permissions' | 'deadline'
    return store.transact<Admission>(attempt, saved => {
      if (saved?.handle !== handle || saved.retired) return { result: 'stale' }
      if (saved.turnOpen) return { result: 'busy' as const }
      const now = admittedAt()
      if (typeof now === 'string') return { result: now }
      if (saved.turns >= limits.turns) return { result: 'turns' }
      const result = { claim: saved, now }
      return reserve ? { result, save: { ...saved, turns: saved.turns + 1, turnOpen: true } } : { result }
    })
  }

  const optional = run.optional.filter(({ digest }) => !guides.has(digest))
  let nextRequestMs = ready + run.progressIntervalMs, request: string | undefined, estimate: (Progress & { atMs: number }) | undefined
  return {
    kind: 'ready', session,
    optional: optional.map(({ id, about }) => ({ id, about })),
    /** False also means a check, delivery or turn is in progress. Optional reads may be retried. */
    async loadOptional(id: string) {
      if (!canLoad(id)) return false
      const guide = optional.find(row => row.id === id), body = await guide?.load().catch(() => undefined)
      if (!guide || body === undefined || sha(body) !== guide.digest) return false
      if (!canLoad(id)) return false
      delivering = true
      try {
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
      if (guides.size) {
        const blocked = claimTurn(false)
        if (typeof blocked === 'string') return { kind: 'stopped', reason: blocked } as const
        checking = true
        try {
          const receipts = await confirmed()
          for (const digest of guides.keys()) if (!receipts.has(digest))
            return { kind: 'stopped', reason: 'instructions' } as const
        } finally {
          checking = false
        }
      }
      const admission = claimTurn(true)
      if (typeof admission === 'string') return { kind: 'stopped', reason: admission } as const
      const { claim, now } = admission
      // Missed intervals leave one request, carried by a turn that was happening anyway.
      request = undefined
      if (run.progressIntervalMs > 0 && now >= nextRequestMs) {
        request = attempt + '/' + (claim.turns + 1)
        nextRequestMs = now + run.progressIntervalMs
      }
      const input = { prompt, remainingMs: limits.deadlineMs - now, spendCap: limits.spendCap, spent: claim.spent ?? 'unknown', ...(request && { progressRequest: request }) }
      const reply = await provider.turn(session, input).catch(() => null)
      // The turn may have run. Leave it open so nobody sends it again.
      if (!reply) return uncertain
      type Done = { kind: 'done', retired: true } | { kind: 'done', output: string }
      return store.transact<typeof uncertain | Done>(attempt, saved => {
        if (saved?.handle !== handle || !saved.turnOpen || saved.turns !== claim.turns + 1) return { result: uncertain }
        // A confirmed turn must not look retryable. A retired caller recovers the output with fresh access.
        const result: Done = saved.retired ? { kind: 'done', retired: true } : { kind: 'done', output: reply.output }
        return { result, save: { ...saved, turnOpen: false, spent: reply.spent } }
      })
    },
    // An estimate is display only. It never adds time, turns or money.
    report(progress: Progress) {
      const { percent } = progress
      if (!current() || progress.attempt !== attempt || !request || progress.request !== request || !progress.step.trim() ||
          (percent !== null && !(count(percent) && percent <= 100))) return false
      if (estimate?.request === request) return estimate.percent === percent && estimate.step === progress.step
      estimate = { ...progress, atMs: clock() }
      return true
    },
    progress: () => estimate,
  } as const
}
