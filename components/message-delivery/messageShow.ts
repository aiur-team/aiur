import type { Direction, ReceiptSnapshot, readReceipt } from './receipts.ts'

type Scope = { project: string, actor: string | object, grant: string | object, run?: string, attempt?: string }
type Subject = Scope & { actor: string }
type Input = { key: string }
type Summary = Exclude<ReturnType<typeof readReceipt>, string>
type Reply = { ok: true, value: Summary } | { ok: false, code: 'invalid' | 'denied' | 'unavailable' | 'conflict' }

/**
 * The host binds one opaque handle to its original recipient. Run and attempt belong to the
 * caller. The recipient attempt is in direction. Rotate revision on any access change.
 */
export type MessageViewer = Subject & {
  key: string, direction: Direction, revision: string
  /** Recheck the viewer and exact direction under a synchronous read grant. Return the callback result. */
  transact(permission: 'message:read', read: (snapshot: ReceiptSnapshot, actor: string) => boolean):
    boolean | 'denied' | 'unavailable'
}

type Authorize = (subject: Subject, key: string) => MessageViewer | undefined
const identity = { owner: 'message-delivery', operation: 'message.show', major: 1 } as const
const text = { type: 'string' }, options = { key: text }

/** Select message.show without loading delivery code or reading a journal. */
export const messageShow = {
  ...identity, effect: 'read',
  inputSchema: { type: 'object', properties: options, required: ['key'], additionalProperties: false },
  resultSchema: { type: 'object', properties: { receipt: text, missed: { type: 'boolean' } },
    required: ['receipt', 'missed'], additionalProperties: false },
  errorCodes: ['invalid', 'denied', 'unavailable', 'conflict'],
  examples: [{ input: { key: 'm7' }, result: { receipt: 'delivered', missed: false } }],
  cli: { path: ['message', 'show'], options, entryRef: 'message-delivery/message.show',
    help: 'Check the original message without resending. Only a worker turn confirms consumption.',
    example: 'aiur message show --key m7 --json' },
} as const

function named(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function parseIn(value: unknown): Input {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'key' in value &&
      Object.keys(value).length === 1 && Object.hasOwn(value, 'key')) {
    const { key } = value
    if (named(key)) return { key }
  }
  throw TypeError('Choose one message key')
}

function parseOut(reply: unknown): Reply {
  if (!reply || typeof reply !== 'object' || !('ok' in reply) || Object.keys(reply).length !== 2)
    throw TypeError('Invalid receipt reply')
  if (reply.ok === false && 'code' in reply) {
    const { code } = reply
    if (code === 'invalid' || code === 'denied' || code === 'unavailable' || code === 'conflict') return { ok: false, code }
  }
  if (reply.ok === true && 'value' in reply && reply.value && typeof reply.value === 'object' &&
      'receipt' in reply.value && 'missed' in reply.value && Object.keys(reply.value).length === 2) {
    const { receipt, missed } = reply.value
    if (typeof missed === 'boolean' && (receipt === 'held' || receipt === 'unknown' || receipt === 'queued' ||
        receipt === 'delivered' || receipt === 'consumed' || receipt === 'failed' || receipt === 'superseded'))
      return { ok: true, value: { receipt, missed } }
  }
  throw TypeError('Invalid receipt reply')
}

const unavailable = { ok: false, code: 'unavailable' } as const
const denied = { ok: false, code: 'denied' } as const

/**
 * Bind a CLI or SDK read to a current viewer. No delivery or storage effect is available to this command.
 * @param authorize - Resolve a message handle for the authenticated caller without borrowing a sibling's grant.
 * @returns A lazy reader exposing only receipt stage and missed read deadline.
 */
export function bindMessageShow(authorize: Authorize) {
  return { ...identity, async load() {
    const { readReceipt } = await import('./receipts.ts')
    const { isDeepStrictEqual } = await import('node:util')

    function inspect({ key }: Input, scope: Scope): Reply {
      const { project, actor, grant, run, attempt } = scope
      if (!named(project) || !named(actor) || !grant || !(named(grant) || typeof grant === 'object')) return denied
      if ((run !== undefined || attempt !== undefined) && (!named(run) || !named(attempt))) return denied
      const viewer = authorize({ project, actor, grant, run, attempt }, key)
      if (!viewer || !named(viewer.revision)) return denied
      const { revision } = viewer
      const direction = structuredClone(viewer.direction)
      const current = () => scope.project === project && scope.actor === actor && scope.grant === grant &&
        scope.run === run && scope.attempt === attempt && viewer.actor === actor && viewer.grant === grant &&
        viewer.project === project && viewer.run === run && viewer.attempt === attempt && viewer.key === key &&
        viewer.revision === revision && isDeepStrictEqual(viewer.direction, direction)
      if (!current()) return denied
      let open = true, answer: Reply = unavailable
      try {
        const confirmed: unknown = viewer.transact('message:read', (snapshot, principal) => {
          if (!open) return false
          open = false
          if (!current() || principal !== actor) {
            answer = denied
            return false
          }
          const result = readReceipt(direction, snapshot)
          answer = typeof result === 'object' ? { ok: true, value: result } :
            result === 'locked' ? denied : { ok: false, code: result }
          return true
        })
        if (confirmed instanceof Promise) void confirmed.catch(() => {})
        if (!current() || confirmed === 'denied' || answer === denied) return denied
        return confirmed === true ? answer : unavailable
      } finally { open = false }
    }

    function invoke(value: unknown, scope: Scope): Reply {
      let query: Input
      try { query = parseIn(value) } catch { return { ok: false, code: 'invalid' } }
      try { return inspect(query, scope) } catch { return unavailable }
    }
    return { ...identity, id: identity.operation, parseIn, parseOut, invoke }
  } }
}
