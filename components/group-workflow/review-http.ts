import { dispatchScoped } from '../web-api-host/dispatch.ts'
import { streamAuthorized } from '../web-api-host/events.ts'
import type { HttpOperation, HttpScope } from '../web-api-host/routes.ts'
import { readGateReview, type GateReader, type ReviewLink } from './review.ts'

type Target = { ticket: string, run: string }
type Position = { streamGeneration: string, sequence: number }
type Notice = Position & NonNullable<Parameters<typeof readGateReview>[2]> & { eventId: string }
type Feed = Parameters<typeof streamAuthorized>[0]
type Source = Pick<Feed, 'window' | 'revoked' | 'cursor' | 'issue'> & {
  subscribe(...input: Parameters<Feed['subscribe']>): { next(): Promise<Notice | null | 'gap'>, close(): void }
}
type Row = { step: string, ref: string, review?: ReviewLink }
type Saved = HttpScope & Target & {
  version: number, definition: string, stopped?: boolean, gates: readonly Row[], through?: Position
}

/** Bind a viewer to a saved run, its authorized Request store and optionally a replayable stream. */
export type GateReviewHost = {
  /** Serialize grants with delivery. Return approved gate rows in order. Bump version on link or verdict
   * changes. Pin through at that snapshot when replay is available. Gate refs are unique to the run. */
  current(): Saved | null
  requests: GateReader['requests']
  /** Supply a contiguous authorized workflow/gate-review stream. Keep opaque event IDs and cursor handles. */
  feed?: Source
}

type Handler = Awaited<ReturnType<HttpOperation['load']>>
type Resolve = (scope: HttpScope, target: Readonly<Target>) => GateReviewHost | null
const progress = 'workflow.progress'
const events = 'workflow.progress.events'
const text = (part: unknown): part is string => typeof part === 'string' && !!part.trim() && part.isWellFormed()
const refuse = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

function targetOf(request: Request, streaming: boolean) {
  const params = new URL(request.url).searchParams
  const [ticket, secondTicket] = params.getAll('ticket'), [run, secondRun] = params.getAll('run')
  if (!text(ticket) || !text(run) || secondTicket !== undefined || secondRun !== undefined) return
  for (const name of params.keys()) if (name !== 'ticket' && name !== 'run' && !(streaming && name === 'cursor')) return
  return Object.freeze({ ticket, run })
}

function select(host: GateReviewHost, scope: HttpScope, target: Target) {
  const current = host.current()
  if (!current || current.ticket !== target.ticket || current.run !== target.run ||
      current.viewer !== scope.viewer || current.project !== scope.project || current.revision !== scope.revision ||
      current.operation !== scope.operation || current.permission !== scope.permission) return
  return current
}

function valid(view: Saved) {
  return text(view.definition) && Number.isSafeInteger(view.version) && view.version >= 0 &&
    view.gates.every(gate => text(gate.step) && text(gate.ref)) &&
    new Set(view.gates.map(gate => gate.step)).size === view.gates.length &&
    new Set(view.gates.map(gate => gate.ref)).size === view.gates.length
}

type Live = () => Saved | undefined
type Context = { request: Request, scope: HttpScope, route: Parameters<Handler>[2], host: GateReviewHost,
  current: Live, definition: string, ticket: string, query: string }

function project(view: Saved, index: number, host: GateReviewHost, current: Live, notice?: Notice) {
  const { project, run, definition, version } = view
  const { step, ref } = view.gates[index]
  const gate = { project, run, definition, step }
  const result = readGateReview(gate, {
    requests: host.requests,
    current() {
      const saved = current()
      if (!saved) return 'forbidden'
      const row = saved.gates[index]
      if (saved.version !== version || saved.definition !== definition || row?.step !== step || row.ref !== ref) {
        return 'unavailable'
      }
      return { ...gate, version, grant: saved.revision, stopped: saved.stopped, ref, review: row.review }
    },
  }, notice)
  return result === 'unavailable' ? { step, review: result } : result
}

async function snapshot({ request, scope, route, host, current, definition, ticket, query }: Context) {
  let prepared: number | undefined
  const response = await dispatchScoped({
    request, route, scope, project: scope.project, ticket, current: () => current() ?? null,
    load: () => () => {
      const saved = current()
      if (!saved) return { status: 403, error: 'forbidden' }
      if (!valid(saved) || saved.definition !== definition) return { status: 409, error: 'resync' }
      const { version, through } = saved
      prepared = version
      const gates = []
      for (const index of saved.gates.keys()) {
        const gate = project(saved, index, host, current)
        if (gate === 'forbidden') return { status: 403, error: gate }
        gates.push(gate)
      }
      if (current()?.version !== version) return { status: 409, error: 'resync' }
      let cursor
      if (host.feed && through) {
        const { streamGeneration, sequence } = through
        if (!text(streamGeneration) || !Number.isSafeInteger(sequence) || sequence < 0) return { status: 409, error: 'resync' }
        cursor = host.feed.issue({ ...scope, operation: events, query, streamGeneration, sequence })
        if (!text(cursor)) return
      }
      return { revision: String(version), fields: { gates, cursor } }
    },
  })
  if (!response.ok) return response
  const latest = current()
  if (!latest) return refuse(403)
  if (latest.version !== prepared || latest.definition !== definition) {
    return Response.json({ error: 'resync' }, { status: 409, headers: { 'cache-control': 'no-store' } })
  }
  return response
}

function stream({ request, scope, route, host, current, definition, query }: Context) {
  const { feed } = host
  if (!feed) return refuse(404)
  let prepared: number | undefined
  return streamAuthorized({
    request, route, scope, project: scope.project, query,
    current: () => current()?.definition === definition ? { ...scope, query } : null,
    window: feed.window, revoked: feed.revoked, cursor: token => feed.cursor(token),
    issue(position) {
      // A decision can change while the host persists a cursor. An empty handle requests resync.
      const token = feed.issue(position)
      return current()?.version === prepared ? token : ''
    },
    subscribe(grant, after, signal) {
      const input = feed.subscribe(grant, after, signal)
      return {
        close: () => input.close(),
        async next() {
          const event = await input.next()
          if (!event || event === 'gap' || signal.aborted) return event === 'gap' ? event : null
          const saved = current()
          if (!saved || saved.definition !== definition || !valid(saved)) return 'gap'
          const index = saved.gates.findIndex(gate => gate.ref === event.ref)
          if (index < 0 || event.project !== scope.project || event.origin !== 'workflow' || event.topic !== 'gate-review') {
            return 'gap'
          }
          prepared = saved.version
          const fields = project(saved, index, host, current, event)
          if (fields === 'forbidden' || current()?.version !== prepared) return 'gap'
          const { eventId, streamGeneration, sequence } = event
          return { project: scope.project, query, eventId, streamGeneration, sequence, fields }
        },
      }
    },
  })
}

function bind(resolve: Resolve): Handler {
  return (request, scope, route) => {
    const streaming = route.operation === events
    const target = targetOf(request, streaming)
    if (!target) return refuse(400)
    const host = resolve(scope, target)
    if (!host) return refuse(403)
    const current = () => select(host, scope, target)
    const view = current()
    if (!view) return refuse(403)
    if (!valid(view)) return refuse(409)
    const { definition } = view
    const { ticket, run } = target
    const query = JSON.stringify([ticket, run, definition])
    const handle = streaming ? stream : snapshot
    return handle({ request, scope, route, host, current, definition, ticket, query })
  }
}

/**
 * Register these read-only operations explicitly with mountHttp. The host resolves project, viewer and
 * ticket authority. GET /api/v1/workflow/progress?ticket=…&run=… returns gates and an optional cursor.
 * Resume /api/v1/workflow/progress/events with the same selection and cursor. Both operations share
 * the grant revision. Each notice refreshes one gate. A missing or outdated link yields review: 'unavailable'.
 * A displayed approval never authorizes execution.
 */
export function gateReviewOperations(resolve: Resolve): ReadonlyMap<string, HttpOperation> {
  const installed = new Map<string, HttpOperation>()
  function add(operation: string, path: string, projection: string[]) {
    const string = { type: 'string' }
    const input = { ticket: 'repo/7', run: 'build' }
    const gate = { step: 'mock', review: { request_id: 'card-1', revision: 1, verdict: 'pending' } }
    const result = operation === events ? { eventId: 'e1', cursor: 'next', data: gate } : { revision: '1', gates: [gate] }
    const properties = { ticket: string, run: string, ...operation === events ? { cursor: string } : {} }
    const declaration = JSON.stringify({
      owner: 'workflow-engine', operation, major: 1, effect: 'read',
      inputSchema: { type: 'object', properties, required: ['ticket', 'run'], additionalProperties: false },
      resultSchema: { type: 'object' }, examples: [{ input, result }], errorCodes: ['forbidden', 'resync'],
      http: { method: 'GET', version: 'v1', path, projection, permission: 'activity:read' },
    })
    installed.set(operation, { declaration, load: () => bind(resolve) })
  }
  add(progress, '/workflow/progress', ['gates', 'cursor'])
  add(events, '/workflow/progress/events', ['step', 'review'])
  return installed
}
