import { previewMode, type Preview } from './policy.ts'

type Mode = Preview['settings']['mode']
type Attention = NonNullable<Preview['attention']>
const attentions: readonly Attention[] = ['off', 'queued', 'immediate']

/** Change one channel’s chat mode or one run’s event attention at an expected revision. A watch can override its run. */
export type Change = { listener: string, expectedRevision: number } & (
  | { channel: string, requested: Mode, run?: undefined, watch?: undefined }
  | { run: string, watch?: string, requested: Attention, channel?: undefined })

/** Saved listener preference with its revision and any pending count-only notice. */
export type Setting = {
  mode: Mode | Attention, revision: number
  // Delivery sends this once and clears it. It says how many were held, never what.
  notice: { revision: number, held: number } | null
}

/** One listener’s current and inherited preferences, pending count and owner restrictions. */
export type Current = {
  setting?: Setting
  // The mode and revision of the run, for a watch that has no setting yet.
  inherited?: Pick<Setting, 'mode' | 'revision'>
  // Held for this channel, run or watch alone. The authority keeps the only count.
  pending: number
  // The owner's rules now. For a watch they include the rules of its run, even
  // after the watch has its own setting.
  locked: boolean
  // The highest event attention that the owner lets this agent choose.
  limit?: Attention
}

/** Authenticate the caller, read the scoped preference and commit any change in one transaction. */
export type Authority = {
  transact<T>(scope: string, apply: (current: Current, actor: { role: 'owner' | 'agent', id: string }) =>
    { result: T, save?: Setting }): T
}

type Result = 'denied' | 'unavailable' | {
  changed: boolean, requested: Setting['mode'], effective: Setting['mode'], previous: Setting['mode']
  reason: string, revision: number, pending: number, notice: Setting['notice']
}

const quiet = (mode: string) => mode === 'mute' || mode === 'async' || mode === 'off'

function chatRefusal(channel: string, listener: string, requested: Mode, mode: Mode, revision: number, locked: boolean, self: boolean) {
  // Ask the shared listener policy. No adapter is needed to check the permission.
  const preview = previewMode({ channel, listener, requested, actor: self ? 'self' : 'owner', target: 'pull',
    settings: { channel, listener, mode, locked, revision },
    adapter: { verified: false, ping: false, wake: false, queue: false, steer: false }, addressed: false, fromAgent: null })
  return preview.effective !== null && preview.effective === requested ? null : preview.reason
}

function eventRefusal(requested: Attention, mode: Attention, { locked, limit = mode }: Current, self: boolean) {
  const level = attentions.indexOf(requested)
  if (level < 0 || !attentions.includes(mode)) return 'unknown mode'
  if (!self || requested === mode) return null
  if (locked) return 'owner lock'
  // Without a stated limit the agent can only lower its attention.
  return level > attentions.indexOf(limit) ? 'above owner limit' : null
}

/**
 * Update one listener preference if the revision and owner policy permit it.
 * @returns The effective mode and any held-count notice, or a refusal for invalid, unauthorized or unavailable scope.
 */
export function changeMode(change: Change, authority: Authority) {
  // Read each value once, so the value that was checked is the value saved.
  const { listener, channel, run, watch, requested, expectedRevision } = change
  if ((channel === undefined) === (run === undefined) || (channel !== undefined && watch !== undefined)) return 'mixedScope'
  const scope = JSON.stringify(channel !== undefined ? [listener, 'channel', channel] :
    watch !== undefined ? [listener, 'watch', run, watch] : [listener, 'run', run])

  return authority.transact<Result>(scope, (current, actor) => {
    // Another agent learns nothing about this listener, not even its revision.
    const self = actor.role === 'agent'
    if (actor.role !== 'owner' && !(self && actor.id === listener)) return { result: 'denied' }
    const from = current.setting ?? (watch !== undefined ? current.inherited : undefined)
    if (!from) return { result: 'unavailable' }

    const { mode, revision } = from, { pending } = current
    const reason = expectedRevision !== revision ? 'stale revision' : channel !== undefined ?
      chatRefusal(channel, listener, requested as Mode, mode as Mode, revision, current.locked, self) :
      eventRefusal(requested as Attention, mode as Attention, current, self)
    if (reason || requested === mode) {
      return { result: { changed: false, requested, effective: mode, previous: mode, reason: reason ?? 'unchanged',
        revision, pending, notice: null } }
    }
    // Leaving a quiet mode announces the held count once and replays nothing.
    // Entering one drops an announcement that was not sent yet.
    const next = revision + 1
    const notice = quiet(requested) ? null : quiet(mode) ? { revision: next, held: pending } : current.setting?.notice ?? null
    return {
      save: { mode: requested, revision: next, notice },
      result: { changed: true, requested, effective: requested, previous: mode, reason: 'changed', revision: next, pending,
        notice: notice && { ...notice } },
    }
  })
}
