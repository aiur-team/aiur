import type { HttpRoute, HttpScope } from './routes.ts'

type Grant = HttpScope & { readonly ticket: string }
type RecordReply = { revision: string, fields: Record<string, unknown> }
type ErrorReply = { status: number, error: string, revision?: string }
type Reply = RecordReply | ErrorReply | undefined
type Handler = (grant: Grant, key: string | undefined, signal: AbortSignal) => Reply | Promise<Reply>
type Dispatch = {
  request: Request
  route: HttpRoute
  scope: HttpScope
  project: string
  ticket: string
  key?: string
  current(): Grant | null
  load(): Handler | Promise<Handler>
}

const headers = { 'cache-control': 'no-store' }
const denied = () => new Response(null, { status: 403, headers })
const unavailable = () => Response.json({ error: 'owner unavailable' }, { status: 502, headers })
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function projectReply(reply: Reply, projection: readonly string[], key?: string) {
  if (!reply) return
  const identity = key ? { key } : {}
  if ('error' in reply) {
    const { status, error, revision } = reply
    if (!Number.isInteger(status) || status < 400 || status > 599 || !text(error) ||
        (revision !== undefined && !text(revision))) return
    return Response.json({ error, revision, ...identity }, { status, headers })
  }
  const { revision, fields } = reply
  if (!text(revision) || !fields || typeof fields !== 'object' || Array.isArray(fields)) return
  const selected = Object.fromEntries(projection.map(name =>
    [name, Object.getOwnPropertyDescriptor(fields, name)?.value]))
  // Copy only projected data. An owner-supplied toJSON hook must never replace the envelope.
  return Response.json({ ...structuredClone(selected), revision, ...identity }, { headers })
}

/**
 * Call one selected owner under the host grant and return only its declared public fields.
 * @param input - Pass mountHttp's request, scope and route, the resolved project and ticket, and the original
 * key for a mutation. Supply a synchronous live grant check serialized with dispatch and response handoff.
 * Owners enforce domain authority and supply safe error codes and JSON values for each projected field.
 * Owners may omit optional projected fields. Aborting before the call rejects with the request's abort reason.
 * @returns A no-store Fetch response. Reconcile an unknown edit under its original key before retrying.
 */
export async function dispatchScoped(input: Dispatch): Promise<Response> {
  const { request, scope, route, ticket } = input
  const { viewer, project, revision, operation, permission } = scope
  if (![viewer, project, revision, ticket].every(text) || project !== input.project ||
      operation !== route.operation || permission !== route.permission) return denied()
  const grant = Object.freeze({ viewer, project, revision, operation, permission, ticket })
  const editing = route.effect !== 'read' && route.effect !== 'preview'
  const key = editing ? input.key : undefined
  const projection = [...route.projection]
  const current = input.current
  const permitted = () => {
    try {
      const live = current.call(input)
      return live && Object.entries(grant).every(([name, expected]) =>
        Object.getOwnPropertyDescriptor(live, name)?.value === expected)
    } catch {
      return false
    }
  }
  const { signal } = request
  if (!permitted()) return denied()
  signal.throwIfAborted()
  if (editing && !text(key)) return new Response(null, { status: 400, headers })

  let invoke: Handler
  try {
    invoke = await input.load()
  } catch {
    signal.throwIfAborted()
    return permitted() ? unavailable() : denied()
  }
  if (!permitted()) return denied()
  signal.throwIfAborted()
  if (typeof invoke !== 'function') return unavailable()

  // From the first owner call onward, losing a reply cannot establish that an edit failed.
  let response: Response | undefined
  try {
    response = projectReply(await invoke(grant, key, signal), projection, key)
  } catch {
    response = undefined
  }
  const authorized = permitted()
  if (authorized && !signal.aborted && response) return response
  if (!key) return authorized ? unavailable() : denied()
  return Response.json({ key, outcome: 'unknown' }, { status: authorized ? 502 : 403, headers })
}
