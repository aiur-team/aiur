import type { Preview } from './policy.ts'
import type { Change, ModeJournal, ModeReceipt } from './settings.ts'

type Selector = { watch: string, channel?: never } | { channel: string, watch?: never }
type Scope = { project: string, actor: string | object, grant: string | object, run?: string, attempt?: string }
type Subject = Scope & { actor: string }
type Mode = Preview['settings']['mode']
type Attention = NonNullable<Preview['attention']>
type Input = { key: string, 'expected-revision': number } & (
  | { watch: string, attention: Attention }
  | { channel: string, mode: Mode })
type Edit = Pick<ModeReceipt, 'mode' | 'revision' | 'changed'>
type Reply = { ok: true, value: Edit }
  | { ok: false, code: 'invalid' | 'denied' | 'stale' | 'conflict' | 'unavailable' }
  | { ok: false, code: 'uncertain', key: string }

type Journal = ModeJournal['transact']

/**
 * One live assignment. Rotate revision when access changes. Recheck this assignment and the
 * exact permission through commit. Serialize keys across routes for this caller and preserve
 * the original project and attempt on replay. See ModeJournal for atomic receipt storage.
 */
export type ListenerEditor = Subject & Selector & {
  listener: string, run: string, attempt: string, revision: string, role: ModeReceipt['role']
  transact(permission: 'listener:write', ...args: Parameters<Journal>): ReturnType<Journal>
}

type Authorize = (subject: Subject, route: Selector) => ListenerEditor | undefined
type ChangeOnce = typeof import('./settings.ts').changeModeOnce
const identity = { owner: 'message-delivery', operation: 'listener.set', major: 1 } as const
const text = { type: 'string' }, integer = { type: 'integer' }
const options = { watch: text, attention: text, channel: text, mode: text, 'expected-revision': integer, key: text }
const example = { watch: 'w7', attention: 'immediate', 'expected-revision': 4, key: 'l7' }

/** Select the optional listener.set operation without loading the settings authority. */
export const listenerSet = {
  ...identity, effect: 'change',
  inputSchema: { type: 'object', properties: options, required: ['expected-revision', 'key'], additionalProperties: false },
  resultSchema: { type: 'object', additionalProperties: false, required: ['mode', 'revision', 'changed'],
    properties: { mode: text, revision: integer, changed: { type: 'boolean' } } },
  errorCodes: ['invalid', 'denied', 'stale', 'conflict', 'unavailable', 'uncertain'],
  examples: [{ input: example, result: { mode: 'immediate', revision: 5, changed: true } }],
  cli: { path: ['listener', 'set'], options, entryRef: 'message-delivery/listener.set',
    help: 'Set watch attention or channel mode. Returns the original edit receipt. Use listener show for current settings.',
    example: 'aiur listener set --watch w7 --attention immediate --expected-revision 4 --key l7 --json' },
} as const

function named(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function mode(value: unknown): value is Mode {
  return value === 'mute' || value === 'async' || value === 'sync' || value === 'steer'
}

function attention(value: unknown): value is Attention {
  return value === 'off' || value === 'queued' || value === 'immediate'
}

function parseIn(value: unknown): Input {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const fields = Object.keys(value)
    const { key, 'expected-revision': revision, watch, attention: level, channel, mode: chat } = value as Record<string, unknown>
    if (fields.length === 4 && fields.includes('key') && fields.includes('expected-revision') && named(key) && count(revision)) {
      if (fields.includes('watch') && fields.includes('attention') && named(watch) && attention(level))
        return { key, 'expected-revision': revision, watch, attention: level }
      if (fields.includes('channel') && fields.includes('mode') && named(channel) && mode(chat))
        return { key, 'expected-revision': revision, channel, mode: chat }
    }
  }
  throw TypeError('Choose a watch and attention or a channel and mode, plus revision and key')
}

const denied = { ok: false, code: 'denied' } as const
const unavailable = { ok: false, code: 'unavailable' } as const

function write(changeModeOnce: ChangeOnce, authorize: Authorize, input: Input, scope: Scope): Reply {
  const { project, actor, grant, run, attempt } = scope
  if (!named(project) || !named(actor) || !grant || !(named(grant) || typeof grant === 'object')) return denied
  const route: Selector = 'watch' in input ? { watch: input.watch } : { channel: input.channel }
  const editor = authorize({ project, actor, grant, run, attempt }, { ...route })
  if (!editor) return denied
  const { listener, role, revision, run: assigned, attempt: target } = editor
  if (![listener, assigned, target, revision].every(named) || !(role === 'owner' || role === 'agent' && actor === listener) ||
      (run !== undefined && run !== assigned) || (attempt !== undefined && attempt !== target)) return denied
  const active = () => {
    try {
      return scope.project === project && scope.actor === actor && scope.grant === grant &&
        scope.run === run && scope.attempt === attempt && editor.project === project && editor.grant === grant &&
        editor.actor === actor && editor.role === role && editor.revision === revision && editor.listener === listener &&
        editor.run === assigned && editor.attempt === target && editor.channel === route.channel && editor.watch === route.watch
    } catch {
      return false // A revoked grant can become unreadable even after a commit.
    }
  }
  if (!active()) return denied

  const { key, 'expected-revision': expectedRevision } = input
  const edit: Change = 'watch' in input
    ? { listener, expectedRevision, run: assigned, watch: input.watch, requested: input.attention }
    : { listener, expectedRevision, channel: input.channel, requested: input.mode }
  const uncertain = { ok: false, code: 'uncertain', key } as const
  let refused = false, offered = false
  const result = changeModeOnce(edit, key, {
    transact(address, id, apply) {
      return editor.transact('listener:write', address, id, (current, as, prior) => {
        const allowed = () => !refused && as.id === actor && as.role === role && active()
        const reject = () => { refused = true; return { result: false } }
        if (!allowed()) return reject()
        const decision = apply(current, { id: actor, role }, prior)
        if (!allowed()) return reject()
        if (decision.receipt) offered = true
        return decision
      })
    },
  })
  if (refused || !active()) return offered ? uncertain : denied
  if (result === 'unavailable') return uncertain
  return typeof result === 'string' ? { ok: false, code: result } : { ok: true, value: result }
}

/**
 * Bind a selected command or SDK operation to the installed settings owner.
 * @param authorize - Resolve the current authenticated editor. A missing editor denies the operation.
 * @param validateOperation - Shared Contracts validator supplied by the installer.
 * @returns A lazy writer. Reconcile uncertainty with the identical key and input on the original assignment.
 * A successful receipt identifies that edit only. Use listener.show to inspect current settings.
 */
export function bindListenerSet(authorize: Authorize, validateOperation: (data: unknown) => unknown) {
  function parseOut(reply: unknown): Reply {
    if (!reply || typeof reply !== 'object' || !('ok' in reply)) throw TypeError('Invalid listener reply')
    const size = Object.keys(reply).length
    if (reply.ok === false && 'code' in reply) {
      const { code } = reply
      if (code === 'uncertain' && size === 3 && 'key' in reply && named(reply.key)) return { ok: false, code, key: reply.key }
      if (size === 2 && (code === 'denied' || code === 'invalid' || code === 'stale' || code === 'conflict' || code === 'unavailable'))
        return { ok: false, code }
    }
    if (reply.ok === true && size === 2 && 'value' in reply) {
      const valid = validateOperation({ ...listenerSet, examples: [{ input: example, result: reply.value }] })
      if (valid && typeof valid === 'object' && 'id' in valid && valid.id === identity.operation &&
          'major' in valid && valid.major === identity.major) {
        const value = reply.value as Edit
        if ((mode(value.mode) || attention(value.mode)) && count(value.revision)) return { ok: true, value }
      }
    }
    throw TypeError('Invalid listener reply')
  }

  return { ...identity, async load() {
    const { changeModeOnce } = await import('./settings.ts')
    function invoke(value: unknown, scope: Scope): Reply {
      let input: Input
      try { input = parseIn(value) } catch { return { ok: false, code: 'invalid' } }
      try { return write(changeModeOnce, authorize, input, scope) } catch { return unavailable }
    }
    return { ...identity, id: identity.operation, parseIn, parseOut, invoke }
  } }
}
