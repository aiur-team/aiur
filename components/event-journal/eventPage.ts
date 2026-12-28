import { read } from './cursor.ts'
import type { Fact, Filter } from './topics.ts'

type Input = { topic: string, after?: string, limit: number }
type Reply = { ok: true, value: { events: Fact[], next: string } }
  | { ok: false, code: 'gap', oldest: number, afterRefresh: string }
  | { ok: false, code: 'invalid' | 'denied' | 'unavailable' | 'liveOnly' | 'corrupt' }
type Check<S> = (caller: S, stream: Filter) => boolean

const named = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Reflect.ownKeys(value).length === names.length && names.every(name => Object.hasOwn(value, name))
}

// A decimal position comes first so the opaque generation can itself contain dots.
function position(token: string) {
  const split = token.indexOf('.'), head = token.slice(0, split), streamGeneration = token.slice(split + 1)
  const sequence = Number(head)
  if (split < 1 || !Number.isSafeInteger(sequence) || sequence < 0 || String(sequence) !== head || !named(streamGeneration)) {
    throw new TypeError('Invalid event cursor')
  }
  return { streamGeneration, sequence }
}

function parseIn(input: unknown): Input {
  if (fields(input, ['topic', 'limit']) || fields(input, ['topic', 'limit', 'after'])) {
    const { topic, limit, after } = input
    if (named(topic) && typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0) {
      if (!Object.hasOwn(input, 'after')) return { topic, limit }
      if (typeof after === 'string') {
        position(after)
        return { topic, limit, after }
      }
    }
  }
  throw new TypeError('Invalid event request')
}

const factFields = ['project', 'origin', 'topic', 'eventId', 'digest', 'ref']

function validRows(rows: unknown, project: string, origin: string, through: number): rows is Fact[] {
  if (!Array.isArray(rows) || rows.length > through) return false
  for (const event of rows) {
    if (!fields(event, factFields) || !factFields.every(key => named(event[key])) ||
        event.project !== project || event.origin !== origin || event.topic !== rows[0].topic) return false
  }
  return true
}

function parseReply(reply: unknown, project: string, origin: string): Reply {
  if (fields(reply, ['ok', 'value']) && reply.ok === true && fields(reply.value, ['events', 'next'])) {
    const { events, next } = reply.value
    if (typeof next === 'string' && validRows(events, project, origin, position(next).sequence)) {
      return { ok: true, value: { events, next } }
    }
  }
  if (fields(reply, ['ok', 'code', 'oldest', 'afterRefresh']) && reply.ok === false && reply.code === 'gap') {
    const { oldest, afterRefresh } = reply
    if (typeof oldest === 'number' && Number.isSafeInteger(oldest) &&
        typeof afterRefresh === 'string' && oldest === position(afterRefresh).sequence + 1) {
      return { ok: false, code: 'gap', oldest, afterRefresh }
    }
  }
  if (fields(reply, ['ok', 'code']) && reply.ok === false) {
    const { code } = reply
    if (code === 'invalid' || code === 'unavailable' || code === 'denied' || code === 'liveOnly' || code === 'corrupt') {
      return { ok: false, code }
    }
  }
  throw new TypeError('Invalid journal page')
}

/** @internal Read through the same permission checks and limits as a direct subscriber. */
export function reader<S>(project: string, origin: string, journal: Parameters<typeof read>[1] | 'liveOnly', allowed: Check<S>) {
  function invoke(input: unknown, caller: S): Reply {
    let query: Input
    try { query = parseIn(input) } catch { return { ok: false, code: 'invalid' } }
    const { topic, limit } = query
    const after = query.after === undefined ? null : position(query.after)
    let denied = false
    function authorize(stream: Filter) {
      try { if (allowed(caller, stream)) return true } catch { /* A failed grant check gives no access. */ }
      denied = true
      return false
    }
    try {
      const result = read({ project, origin, topic, limit, after }, journal === 'liveOnly' ? undefined : journal, authorize)
      if (typeof result === 'string') return { ok: false, code: journal === undefined ? 'unavailable' : result }
      if ('gap' in result) {
        const { oldest, streamGeneration } = result.gap
        return { ok: false, code: 'gap', oldest, afterRefresh: (oldest - 1) + '.' + streamGeneration }
      }
      return { ok: true, value: { events: result.events, next: result.through + '.' + result.streamGeneration } }
    } catch {
      return { ok: false, code: denied ? 'denied' : 'unavailable' }
    }
  }
  return { parseIn, parseOut: (reply: unknown) => parseReply(reply, project, origin), invoke }
}
