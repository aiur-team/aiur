import type { Preview } from './policy.ts'
import type { Current, Setting } from './settings.ts'

type Selector = { channel: string, watch?: never } | { watch: string, channel?: never }
type Scope = { project: string, actor: string | object, grant: string | object, run?: string, attempt?: string }
type Subject = Scope & { actor: string }
type Actor = { role: 'owner' | 'agent', id: string }
type Context = Pick<Preview, 'target' | 'adapter' | 'addressed' | 'fromAgent'>
type Summary = {
  requested: Setting['mode'], effective?: Setting['mode'], locked: boolean,
  revision: number, pending: number, reason: string
}
type Reply = { ok: true, value: Summary } | { ok: false, code: 'invalid' | 'denied' | 'unavailable' }

/**
 * The host selects one listener and rechecks the grant, assignment and exact route inside the read.
 * Expose live identity fields. Rotate revision on access changes. Supply only this scope's pending count.
 */
export type ListenerViewer = Subject & Selector & {
  listener: string, run: string, attempt: string, revision: string
  transact<T>(permission: 'listener:read', read: (settings: Current, actor: Actor, context: Context) => T):
    T | 'denied' | 'unavailable'
}

type Authorize = (subject: Subject, route: Selector) => ListenerViewer | undefined
const identity = { owner: 'message-delivery', operation: 'listener.show', major: 1 } as const
const text = { type: 'string' }, integer = { type: 'integer' }
const options = { watch: text, channel: text }
const example = { watch: 'w7' }

/** Select listener.show for offline discovery. No setting, account or handler is read here. */
export const listenerShow = {
  ...identity, effect: 'read',
  inputSchema: { type: 'object', properties: options, additionalProperties: false },
  resultSchema: { type: 'object', additionalProperties: false,
    properties: { requested: text, effective: text, locked: { type: 'boolean' }, revision: integer, pending: integer, reason: text },
    required: ['requested', 'locked', 'revision', 'pending', 'reason'] },
  errorCodes: ['invalid', 'denied', 'unavailable'],
  examples: [{ input: example, result: { requested: 'queued', effective: 'queued',
    locked: false, revision: 2, pending: 0, reason: 'next independent turn' } }],
  cli: { path: ['listener', 'show'], options, entryRef: 'message-delivery/listener.show',
    help: 'Inspect one watch or channel. Missing effective mode means the route is unavailable.',
    example: 'aiur listener show --watch w7 --json' },
} as const

function present(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function count(value: number) {
  return Number.isSafeInteger(value) && value >= 0
}

function parseIn(value: unknown): Selector {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1) {
    if (Object.hasOwn(value, 'watch') && 'watch' in value && present(value.watch)) return { watch: value.watch }
    if (Object.hasOwn(value, 'channel') && 'channel' in value && present(value.channel)) return { channel: value.channel }
  }
  throw TypeError('Choose one channel or watch')
}

function event(mode: Setting['mode']): mode is NonNullable<Preview['attention']> {
  return mode === 'off' || mode === 'queued' || mode === 'immediate'
}

function known(mode: Setting['mode']) {
  return event(mode) || mode === 'mute' || mode === 'async' || mode === 'sync' || mode === 'steer'
}

type Policy = typeof import('./policy.ts')
function inspect(policy: Policy, viewer: ListenerViewer, current: Current, actor: Actor, context: Context): Summary | undefined {
  const setting = current.setting ?? (viewer.watch ? current.inherited : undefined)
  const { pending, locked } = current
  if (!setting || !known(setting.mode) || !count(setting.revision) || !count(pending) || typeof locked !== 'boolean') return
  if (current.held !== undefined && (!count(current.held) || current.held < pending)) return
  const { mode: requested, revision } = setting
  const { target, adapter, addressed, fromAgent } = context
  const { listener, channel } = viewer
  const preview = event(requested)
    ? viewer.watch && policy.previewAttention(requested, target, adapter)
    : channel && policy.previewMode({ channel, listener, requested, target, adapter, addressed, fromAgent,
      actor: actor.role === 'owner' ? 'owner' : 'self',
      settings: { channel, listener, mode: requested, revision, locked } })
  if (!preview) return
  const { reason, effective } = preview
  return { requested, ...(effective && { effective }), locked, revision, pending, reason }
}

const denied = { ok: false, code: 'denied' } as const
const unavailable = { ok: false, code: 'unavailable' } as const

function read(policy: Policy, authorize: Authorize, route: Selector, scope: Scope): Reply {
  const { project, actor, grant, run, attempt } = scope
  if (!present(project) || !present(actor) || !grant || !(present(grant) || typeof grant === 'object')) return denied
  const viewer = authorize({ project, actor, grant, run, attempt }, { ...route })
  if (!viewer) return denied
  const { listener, run: assigned, attempt: target, revision } = viewer
  if (![listener, assigned, target, revision].every(present) ||
      (run !== undefined && run !== assigned) || (attempt !== undefined && attempt !== target)) return denied
  const current = () => viewer.project === project && viewer.actor === actor && viewer.grant === grant &&
    scope.project === project && scope.actor === actor && scope.grant === grant && viewer.revision === revision &&
    scope.run === run && scope.attempt === attempt &&
    viewer.listener === listener && viewer.run === assigned && viewer.attempt === target &&
    viewer.channel === route.channel && viewer.watch === route.watch
  if (!current()) return denied
  const value = viewer.transact('listener:read', (settings, as, context) => {
    if (!current() || as.id !== actor || !(as.role === 'owner' || as.role === 'agent' && listener === actor))
      return 'denied' as const
    return inspect(policy, viewer, settings, as, context)
  })
  if (!current() || value === 'denied') return denied
  if (!value || value === 'unavailable') return unavailable
  return { ok: true, value }
}

/**
 * Bind the selected BO-04 declaration to both CLI and SDK reads. Each invocation needs a fresh viewer.
 * @param authorize - Resolve only one permitted assignment. Never derive actor or run from command flags.
 * @param validateOperation - The installer's Shared Contracts validator.
 * @returns A lazy reader. An unsupported route omits effective and reports why. No read wakes a worker.
 */
export function bindListenerShow(authorize: Authorize, validateOperation: (data: unknown) => unknown) {
  function parseOut(value: unknown): Reply {
    if (!value || typeof value !== 'object' || !('ok' in value) || Object.keys(value).length !== 2)
      throw TypeError('Invalid listener reply')
    if (value.ok === false && 'code' in value &&
      (value.code === 'invalid' || value.code === 'unavailable' || value.code === 'denied')) return { ok: false, code: value.code }
    if (value.ok === true && 'value' in value) {
      const valid = validateOperation({ ...listenerShow, examples: [{ input: example, result: value.value }] })
      const reply = value.value as Summary
      if (valid && typeof valid === 'object' && 'id' in valid && valid.id === identity.operation &&
          'major' in valid && valid.major === identity.major && count(reply.pending) && count(reply.revision) &&
          known(reply.requested) && present(reply.reason) && (reply.effective === undefined || reply.effective === reply.requested ||
            (reply.requested === 'steer' && reply.effective === 'sync')))
        return { ok: true, value: reply }
    }
    throw TypeError('Invalid listener reply')
  }

  return { ...identity, async load() {
    const policy = await import('./policy.ts')
    function invoke(input: unknown, scope: Scope): Reply {
      let route: Selector
      try { route = parseIn(input) } catch { return { ok: false, code: 'invalid' } }
      try { return read(policy, authorize, route, scope) } catch { return unavailable }
    }
    return { ...identity, id: identity.operation, parseIn, parseOut, invoke }
  } }
}
