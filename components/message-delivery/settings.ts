import { previewMode, type Preview } from './policy.ts'

type Mode = Preview['settings']['mode']
type Attention = NonNullable<Preview['attention']>
const attentions: readonly Attention[] = ['off', 'queued', 'immediate']

/** Change one channel’s chat mode or one run’s event attention at an expected revision. A watch can override its run. */
export type Change = { listener: string, expectedRevision: number } & (
  | { channel: string, requested: Mode, run?: undefined, watch?: undefined }
  | { run: string, watch?: string, requested: Attention, channel?: undefined })

/**
 * A notice is unclaimed. Claim its scope and notice revision in the authority transaction before any send.
 * Move it to the durable dispatch record and clear notice, keeping announced even after an uncertain outcome.
 * A returned copy is a preview. It cannot authorize dispatch after a mode change.
 */
export type Setting = {
  mode: Mode | Attention, revision: number
  announced?: number
  notice: { revision: number, held: number } | null
}

/**
 * Read the owner's current permissions and counters for this listener scope in one transaction.
 * Use selfMinimum for chat and limit for events. Keep held cumulative and pending equal to its unread suffix.
 * On upgrade seed announced from receipts and remove sent or uncertain notices. Never reset held on read.
 */
export type Current = {
  setting?: Setting
  // The mode and revision of the run, for a watch that has no setting yet.
  inherited?: Pick<Setting, 'mode' | 'revision'>
  // The unread suffix of this scope's held items and its cumulative unique holds.
  pending: number
  held?: number
  // The owner's rules now. For a watch they include the rules of its run, even
  // after the watch has its own setting.
  locked: boolean
  // Owner opt-ins are independent. Chat has a floor. Events have a ceiling.
  selfMinimum?: Mode
  limit?: Attention
}

type Actor = { role: 'owner' | 'agent', id: string }
type Decision<T> = { result: T, save?: Setting }

/**
 * Authenticate the caller and apply once in a synchronous transaction.
 * Keep the previous setting on a failed write. Return the decision's result only after commit.
 */
export type Authority = {
  transact<T>(scope: string, apply: (current: Current, actor: Actor) => Decision<T>): T
}

type Result = 'denied' | 'unavailable' | {
  changed: boolean, requested: Setting['mode'], effective: Setting['mode'], previous: Setting['mode']
  reason: string, revision: number, pending: number, notice: Setting['notice']
}

const quiet = (mode: string) => mode === 'mute' || mode === 'async' || mode === 'off'

function chatRefusal(channel: string, listener: string, requested: Mode, mode: Mode, revision: number,
  { locked, selfMinimum }: Current, self: boolean) {
  // Ask the shared listener policy. No adapter is needed to check the permission.
  const preview = previewMode({ channel, listener, requested, actor: self ? 'self' : 'owner', target: 'pull',
    settings: { channel, listener, mode, locked, revision, selfMinimum },
    adapter: { verified: false, ping: false, wake: false, queue: false, steer: false }, addressed: false, fromAgent: null })
  return preview.effective !== null && preview.effective === requested ? null : preview.reason
}

function eventRefusal(requested: Attention, mode: Attention, { locked, limit }: Current, self: boolean) {
  const level = attentions.indexOf(requested)
  if (level < 0 || !attentions.includes(mode)) return 'unknown mode'
  if (!self || requested === mode) return null
  if (locked !== false) return 'owner lock'
  if (!limit || !attentions.includes(limit)) return 'self adjustment disabled'
  return level > attentions.indexOf(limit) ? 'above owner limit' : null
}

function updated(current: Current, previous: Setting['mode'], mode: Setting['mode'], revision: number): Setting | undefined {
  const { setting, pending, held } = current
  const position = setting?.announced ?? setting?.notice?.held
  const next: Setting = { mode, revision, notice: null }
  if (position !== undefined) next.announced = position
  if (quiet(mode)) {
    // Only a still-unclaimed notice can be cancelled. Legacy notices need reconciliation first.
    if (setting?.notice && setting.announced !== undefined) {
      const count = setting.notice.held
      if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(setting.announced) ||
          count > setting.announced) return
      const before = setting.announced - count
      if (before > 0 || held !== undefined) next.announced = before
      else delete next.announced
    }
    return next
  }
  if (!quiet(previous)) return { ...next, notice: setting?.notice ?? null }

  // A legacy pending-only read supports one initial notice. It cannot prove a later arrival.
  const prior = position ?? 0
  const through = held === undefined ? position ?? pending : held
  if (![pending, prior, through].every(n => Number.isSafeInteger(n) && n >= 0) ||
      through < prior || (held !== undefined && through < pending)) return
  const fresh = Math.min(pending, through - prior)
  if (held !== undefined || through > 0) next.announced = through
  if (fresh > 0) next.notice = { revision, held: fresh }
  return next
}

type Apply<T> = (current: Current, actor: Actor, prior?: ModeReceipt | null) => Decision<T> & { receipt?: ModeReceipt }

// A late callback must not publish a setting after its caller already returned unavailable.
function commit<T>(transact: (apply: Apply<boolean>) => unknown, decide: Apply<T>): T | 'denied' | 'unavailable' {
  let open = true, answer: T | 'unavailable' = 'unavailable'
  try {
    const confirmed = transact((current, actor, prior) => {
      if (!open) return { result: false }
      open = false
      const { result, ...update } = decide(current, actor, prior)
      answer = result
      return { result: true, ...update }
    })
    if (confirmed instanceof Promise) void confirmed.catch(() => {})
    if (confirmed === 'denied') return 'denied'
    return confirmed === true ? answer : 'unavailable'
  } catch {
    return 'unavailable'
  } finally {
    open = false
  }
}

/**
 * Update one listener preference if the revision and owner policy permit it.
 * A change returns 'unavailable' unless the current revision and its successor are nonnegative safe integers.
 * A lost reply also returns 'unavailable'. Retry with the original revision to avoid a second notice.
 * @returns The effective mode and any new notice or a refusal. A pending count alone supports only the first notice.
 */
export function changeMode(change: Change, authority: Authority) {
  const plan = prepare(change)
  return plan ? commit(apply => authority.transact(plan.scope, apply), plan.decide) : 'mixedScope' as const
}

function prepare(change: Change) {
  // Capture each field once so the receipt describes the exact decision.
  const { listener, channel, run, watch, requested, expectedRevision } = change
  if ((channel === undefined) === (run === undefined) || (channel !== undefined && watch !== undefined)) return
  const route = channel !== undefined ? [listener, 'channel', channel] :
    watch !== undefined ? [listener, 'watch', run, watch] : [listener, 'run', run]
  return { scope: JSON.stringify(route), listener, requested, expectedRevision, route, decide }

  function decide(current: Current, actor: Actor): Decision<Result> {
    // Another agent learns nothing about this listener, not even its revision.
    const self = actor.role === 'agent'
    if (actor.role !== 'owner' && !(self && actor.id === listener)) return { result: 'denied' }
    const from = current.setting ?? (watch !== undefined ? current.inherited : undefined)
    if (!from) return { result: 'unavailable' }

    const { mode, revision } = from, { pending } = current
    const reason = expectedRevision !== revision ? 'stale revision' : channel !== undefined ?
      chatRefusal(channel, listener, requested as Mode, mode as Mode, revision, current, self) :
      eventRefusal(requested as Attention, mode as Attention, current, self)
    if (reason || requested === mode) {
      return { result: { changed: false, requested, effective: mode, previous: mode, reason: reason ?? 'unchanged',
        revision, pending, notice: null } }
    }
    if (!Number.isSafeInteger(revision) || revision < 0 || revision === Number.MAX_SAFE_INTEGER) {
      return { result: 'unavailable' }
    }
    const save = updated(current, mode, requested, revision + 1)
    if (!save) return { result: 'unavailable' }
    return {
      save,
      result: { changed: true, requested, effective: requested, previous: mode, reason: 'changed', revision: save.revision,
        pending, notice: save.notice?.revision === save.revision ? { ...save.notice } : null },
    }
  }
}

/** Store the exact caller and edit beside the setting. A receipt is historical, never a dispatch token. */
export type ModeReceipt = {
  key: string, scope: string, role: Actor['role'], actor: string, expectedRevision: number,
  mode: Setting['mode'], revision: number, changed: boolean
}

type Edit = Pick<ModeReceipt, 'mode' | 'revision' | 'changed'>
type Outcome = Edit | 'invalid' | 'denied' | 'unavailable' | 'stale' | 'conflict'

/**
 * Recheck access to this project and attempt, then serialize by actor and key across all routes.
 * Pass null only for a confirmed first use. Persist the receipt and optional setting together.
 * Return the callback result only after commit. A failed lookup cannot authorize an edit.
 */
export interface ModeJournal {
  transact(scope: string, key: string, apply: (current: Current, actor: Actor, prior: ModeReceipt | null | undefined) =>
    { result: boolean, receipt?: ModeReceipt, save?: Setting }): boolean | 'denied' | 'unavailable'
}

const named = (s: unknown): s is string => typeof s === 'string' && !!s.trim()

/**
 * Apply one authorized change or recover its original revision. Reuse the same key and payload
 * after an interrupted reply. Read the listener separately to find its current mode.
 */
export function changeModeOnce(change: Change, key: string, journal: ModeJournal): Outcome {
  const plan = prepare(change)
  if (!plan || !named(key)) return 'invalid'
  const { scope, listener, requested, expectedRevision } = plan
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !named(listener) || !named(requested) ||
      !plan.route.every(named)) return 'invalid'

  return commit<Outcome>(apply => journal.transact(scope, key, apply), (current, actor, prior) => {
    const { role, id } = actor
    if (!named(id) || !(role === 'owner' || role === 'agent' && id === listener)) return { result: 'denied' }
    if (prior === undefined) return { result: 'unavailable' }
    if (prior !== null) {
      if (prior.role !== role || prior.actor !== id) return { result: 'denied' }
      if (prior.key !== key || prior.scope !== scope || prior.expectedRevision !== expectedRevision ||
          prior.mode !== requested) return { result: 'conflict' }
      const { changed, revision } = prior
      if (typeof changed !== 'boolean' || !Number.isSafeInteger(revision) ||
          revision !== expectedRevision + Number(changed)) return { result: 'unavailable' }
      return { result: { mode: requested, revision, changed } }
    }
    const { result, save } = plan.decide(current, actor)
    if (typeof result === 'string') return { result }
    if (!result.changed && result.reason !== 'unchanged')
      return { result: result.reason === 'stale revision' ? 'stale' : 'denied' }
    const edit = { mode: requested, revision: result.revision, changed: result.changed }
    const receipt = { ...edit, scope, key, expectedRevision, role, actor: id }
    return { result: edit, receipt, ...(save && { save }) }
  })
}
