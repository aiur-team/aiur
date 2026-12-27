import type { HttpRoute, HttpScope } from './routes.ts'

type Grant = HttpScope & { readonly query: string }
type Position = { streamGeneration: string, sequence: number }
type Cursor = Readonly<Grant & Position>
type Frame = Position & { project: string, query: string, eventId: string, fields: Record<string, unknown> }
type Producer = { next(): Promise<Frame | 'gap' | null>, close(): void }
type Feed = {
  request: Request
  scope: HttpScope
  route: HttpRoute
  project: string
  query: string
  current(): Grant | null
  revoked: AbortSignal
  window: { streamGeneration: string, oldest: number, last: number }
  maxFrameBytes?: number
  cursor(token: string | null): Cursor | null
  issue(cursor: Cursor): string
  subscribe(grant: Grant, after: Cursor, signal: AbortSignal): Producer
}

const headers = { 'cache-control': 'no-store' }
const refuse = (status: number) => new Response(null, { status, headers })
const encoder = new TextEncoder()
const resync = encoder.encode('{"error":"resync"}\n')
const replayPage = 1000 // One full BO-16 page of duplicates per pull.
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function same(grant: Grant, value: Grant | null) {
  return !!value && Object.entries(grant).every(([name, expected]) =>
    Object.getOwnPropertyDescriptor(value, name)?.value === expected)
}

function resume(input: Feed, grant: Grant): Cursor | Response {
  const tokens = new URL(input.request.url).searchParams.getAll('cursor')
  if (tokens.length > 1 || tokens.length === 1 && !text(tokens[0])) return refuse(400)
  const cursor = input.cursor(tokens[0] ?? null)
  if (!cursor) return refuse(400)
  if (!same(grant, cursor)) return refuse(403)
  const { sequence } = cursor
  if (!Number.isSafeInteger(sequence) || sequence < 0) return refuse(400)
  const { streamGeneration, oldest, last } = input.window
  if (!text(streamGeneration) || streamGeneration !== cursor.streamGeneration ||
      !Number.isSafeInteger(oldest) || !Number.isSafeInteger(last) || oldest < 1 || last < oldest ||
      sequence < oldest - 1 || sequence > last) {
    return Response.json({ error: 'resync' }, { status: 409, headers })
  }
  return Object.freeze({ ...grant, streamGeneration, sequence })
}

function projectFields(fields: Frame['fields'], projection: readonly string[]) {
  const data = Object.fromEntries(projection.map(name =>
    [name, Object.getOwnPropertyDescriptor(fields, name)?.value]))
  return structuredClone(data)
}

/**
 * Open a pull-based NDJSON feed on an explicitly mounted GET with activity:read permission.
 * @param input - Bind the full query, including any ticket and filters, to the live grant. Resolve the
 * opaque cursor parameter through trusted host storage, or the authorized snapshot when absent. Issue
 * opaque handles for subsequent positions. The producer must honor abort and close synchronously.
 * Serialize current() with each enqueue and signal revoked on access changes, even while idle.
 * @returns One projected record per owner event. A gap, foreign or oversized frame, or over 1,000 consecutive
 * duplicates requires a fresh snapshot. The default frame limit is 64 KiB.
 */
export function streamAuthorized(input: Feed): Response {
  const { request, route, scope, query, revoked, maxFrameBytes = 64 * 1024 } = input
  const { viewer, project, revision, operation, permission } = scope
  if (route.method !== 'GET' || request.method !== 'GET' || route.effect !== 'read' ||
      permission !== 'activity:read' || permission !== route.permission || operation !== route.operation ||
      project !== input.project || ![viewer, project, revision, operation, query].every(text)) return refuse(403)
  if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes < resync.length) return refuse(400)
  const grant = Object.freeze({ viewer, project, revision, operation, permission, query })
  const projection = [...route.projection]
  const end = new AbortController()
  const signal = AbortSignal.any([request.signal, revoked, end.signal])
  function allowed() {
    try {
      return !signal.aborted && same(grant, input.current()) && !signal.aborted
    } catch {
      return false
    }
  }

  if (!allowed()) return refuse(403)
  let start: Cursor | Response
  try {
    start = resume(input, grant)
  } catch {
    return refuse(allowed() ? 400 : 403)
  }
  if (!allowed()) return refuse(403)
  if (start instanceof Response) return start
  const { streamGeneration } = start
  let through = start.sequence
  let producer: Producer
  try {
    producer = input.subscribe(grant, start, signal)
  } catch {
    const status = allowed() ? 502 : 403
    end.abort()
    return refuse(status)
  }

  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  function stop() {
    if (end.signal.aborted) return
    signal.removeEventListener('abort', stop)
    end.abort()
    controller?.close()
    try {
      producer.close()
    } catch {
      // An abort listener must not throw into a different subscriber's request.
    }
  }
  if (!allowed()) {
    stop()
    return refuse(403)
  }

  function gap() {
    if (allowed()) controller?.enqueue(resync.slice())
    stop()
  }
  const body = new ReadableStream<Uint8Array>({
    start(handle) {
      controller = handle
      signal.addEventListener('abort', stop, { once: true })
    },
    cancel() {
      controller = undefined
      stop()
    },
    async pull(handle) {
      try {
        let duplicates = 0
        while (allowed()) {
          const event = await producer.next()
          if (!allowed() || event === null) return stop()
          if (event === 'gap' || event.streamGeneration !== streamGeneration) return gap()
          if (event.project !== project || event.query !== query) return gap()
          const { sequence, eventId } = event
          if (!Number.isSafeInteger(sequence) || sequence < 1 || !text(eventId)) return gap()
          if (sequence <= through) {
            if (++duplicates > replayPage) return gap()
            continue
          }
          if (sequence !== through + 1) return gap()
          // The producer can reuse its buffer once the host issues a cursor.
          const data = projectFields(event.fields, projection)
          const cursor = input.issue(Object.freeze({ ...grant, streamGeneration, sequence }))
          if (!text(cursor)) return gap()
          const bytes = encoder.encode(JSON.stringify({ eventId, cursor, data }) + '\n')
          if (bytes.length > maxFrameBytes) return gap()
          if (!allowed()) return stop()
          handle.enqueue(bytes)
          through = sequence
          return
        }
        stop()
      } catch {
        gap()
      }
    },
  }, { highWaterMark: 0 })
  return new Response(body, { headers: { ...headers, 'content-type': 'application/x-ndjson' } })
}
