import type { DatabaseSync } from 'node:sqlite'
import type { Fact, Stored } from './topics.ts'

type Scope = { project: string, actor: string | object, grant: string | object, run?: string, attempt?: string }
type Input = Pick<Fact, 'topic' | 'digest' | 'ref'> & { key: string }
type Reply = { ok: true, value: Stored }
  | { ok: false, code: 'invalid' | 'denied' | 'conflict' | 'liveOnly' | 'unavailable' }
  | { ok: false, code: 'uncertain', key: string }

/**
 * A retained project fact approved independently of stdin. Bind the key to one immutable intent
 * and event ID for this publisher. Rotate revision on access changes. Use lookup for possible replays.
 */
export type ProjectPublication = Scope & Fact & {
  key: string, revision: string, mode: 'first' | 'lookup'
}

type Host<S> = {
  journal: DatabaseSync | 'liveOnly' | undefined
  keep: number
  authorize(caller: S, key: string): ProjectPublication | 'unknown' | undefined
}

const identity = { owner: 'event-journal', operation: 'event.publish', major: 1 } as const
const text = { type: 'string' }
const options = { topic: text, key: text }
const fields = (properties: Record<string, object>) =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })

/** Select the retained publisher without loading a database or registering listeners. */
export const eventPublish = {
  ...identity, effect: 'change',
  inputSchema: fields({ ...options, digest: text, ref: text }),
  resultSchema: fields({ streamGeneration: text, sequence: { type: 'integer' }, duplicate: { type: 'boolean' } }),
  errorCodes: ['invalid', 'denied', 'conflict', 'liveOnly', 'unavailable', 'uncertain'],
  examples: [{
    input: { topic: 'build.ready', key: 'e7', digest: 'sha256:X', ref: 'build/7' },
    result: { streamGeneration: 'g', sequence: 1, duplicate: false },
  }],
  cli: {
    path: ['event', 'emit'], options, sources: ['stdin'], entryRef: 'events/publish',
    help: 'Save an approved project fact. Supply digest and ref as one JSON object on stdin.',
    example: 'aiur event emit --topic build.ready --key e7 --stdin',
  },
} as const

function named(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && !!value.trim() && !value.includes('\0')
}

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Reflect.ownKeys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k))
}

function parseIn(value: unknown): Input {
  if (exact(value, ['topic', 'key', 'digest', 'ref'])) {
    const { topic, key, digest, ref } = value
    if (named(topic) && named(key) && named(digest) && named(ref)) {
      const input = { topic, key, digest, ref }
      if (Buffer.byteLength(JSON.stringify(input)) <= 4096) return input
    }
  }
  throw TypeError('Invalid project event')
}

function parseOut(reply: unknown): Reply {
  if (exact(reply, ['ok', 'value']) && reply.ok === true &&
      exact(reply.value, ['streamGeneration', 'sequence', 'duplicate'])) {
    const { streamGeneration, sequence, duplicate } = reply.value
    if (named(streamGeneration) && typeof sequence === 'number' && Number.isSafeInteger(sequence) &&
        sequence > 0 && typeof duplicate === 'boolean') return { ok: true, value: { streamGeneration, sequence, duplicate } }
  }
  if (exact(reply, ['ok', 'code']) && reply.ok === false) {
    const { code } = reply
    if (code === 'invalid' || code === 'denied' || code === 'conflict' || code === 'liveOnly' || code === 'unavailable')
      return { ok: false, code }
  }
  if (exact(reply, ['ok', 'code', 'key']) && reply.ok === false && reply.code === 'uncertain' && named(reply.key))
    return { ok: false, code: 'uncertain', key: reply.key }
  throw TypeError('Invalid publication receipt')
}

const denied = { ok: false, code: 'denied' } as const
const unavailable = { ok: false, code: 'unavailable' } as const
const identified = (value: unknown) => named(value) || (!!value && typeof value === 'object')

/**
 * Bind a scoped publisher. Only the journal writes. No live callback, wakeup or command follows a fact.
 * @param scope - Use this same authenticated scope for the CLI or SDK.
 * @param host - Recheck the approved project source and content by key synchronously through commit.
 * Return undefined to deny or unknown when the key is unresolved. Authorize first only for a known
 * fresh intent. On recovery use lookup, even after eviction. Bound raw stdin in the CLI host.
 * @returns A lazy publisher. Reconcile an uncertain result by its original key. Never mint a replacement.
 */
export function bindEventPublish<S extends Scope>(scope: S, host: Host<S>) {
  const { project, actor, grant, run, attempt } = scope
  const { journal, keep } = host
  const matches = (other: Scope) => project === other.project && actor === other.actor && grant === other.grant &&
    run === other.run && attempt === other.attempt
  const bound = (caller: S) => caller === scope && matches(caller) && journal === host.journal && keep === host.keep

  function resolve(caller: S, key: string) {
    if (!bound(caller)) return
    const permit = host.authorize(caller, key)
    if (permit instanceof Promise) {
      void permit.catch(() => {})
      return
    }
    if (!permit || permit === 'unknown') return permit
    const snapshot = { ...permit }
    return bound(caller) && matches(snapshot) && snapshot.key === key ? snapshot : undefined
  }

  return { ...identity, async load() {
    const { appendFact } = await import('./retained.ts')

    function emit(input: Input, caller: S): Reply {
      const { topic, key } = input
      const uncertain = { ok: false, code: 'uncertain', key } as const
      if (!named(project) || !identified(actor) || !identified(grant) ||
          ((run !== undefined || attempt !== undefined) && !(named(run) && named(attempt)))) return denied
      if (topic !== 'build.ready' && !/^project\.[a-z][a-z0-9.-]*$/.test(topic)) return denied
      const permit = resolve(caller, key)
      if (permit === 'unknown') return uncertain
      if (!permit || permit.topic !== topic) return denied
      const { origin, eventId, ref, digest, revision, mode } = permit
      if (!named(origin) || !/^project:[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(origin) ||
          !named(eventId) || !named(revision) || !named(ref) || !named(digest)) return denied
      if (mode !== 'first' && mode !== 'lookup') return uncertain
      if (ref !== input.ref || digest !== input.digest) return { ok: false, code: 'conflict' }
      if (journal === 'liveOnly') return { ok: false, code: 'liveOnly' }
      if (!journal || !Number.isSafeInteger(keep) || keep < 1) return mode === 'lookup' ? uncertain : unavailable

      function current() {
        try {
          const now = resolve(caller, key)
          return !!now && now !== 'unknown' && now.topic === topic && now.mode === mode && now.revision === revision &&
            now.origin === origin && now.eventId === eventId && now.digest === digest && now.ref === ref
        } catch { return false }
      }

      let refused = false
      try {
        const result = appendFact({ project, origin, topic, eventId, digest, ref }, journal, keep, {
          mode, current() {
            if (current()) return true
            refused = true
            return false
          },
        })
        if (refused) return denied
        if (!current()) return typeof result === 'object' && !result.duplicate ? uncertain : denied
        if (result === 'unavailable') return mode === 'lookup' ? uncertain : unavailable
        if (result === 'conflict') return { ok: false, code: 'conflict' }
        return { ok: true, value: result }
      } catch { return uncertain }
    }

    function invoke(value: unknown, caller: S): Reply {
      let input: Input
      try { input = parseIn(value) } catch { return { ok: false, code: 'invalid' } }
      try { return emit(input, caller) } catch { return unavailable }
    }
    return { ...identity, id: identity.operation, parseIn, parseOut, invoke }
  } }
}
