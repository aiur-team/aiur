/** The explicit HTTP binding of a validated operation. Path excludes the /api/v1 prefix. */
export type HttpRoute = Readonly<{
  owner: string, operation: string, major: number, effect: string, method: string, version: string,
  path: string, permission: string, projection: readonly string[]
}>

/** A current host grant for the selected operation and the project in this request. */
export type HttpScope = Readonly<{ viewer: string, project: string, revision: string, operation: string, permission: string }>

type Handler = (request: Request, scope: HttpScope, route: HttpRoute) => Response | Promise<Response>
type Selection = { id: string, major: number, cliPath?: readonly string[] }
type Authorization = HttpScope | 'unauthenticated' | 'denied'

/** Trusted installer record. Store the BO-04 declaration with its explicit http binding as JSON text. */
export type HttpOperation = Readonly<{ declaration: string, load(): Handler | Promise<Handler> }>

/** Select operation IDs explicitly. Supply the shared validateOperation and the server's own identity and grant check. */
export type HttpHost = {
  selected: readonly string[]
  installed: ReadonlyMap<string, HttpOperation>
  validateOperation(data: unknown, selected: readonly Selection[]): Selection | 'duplicate' | 'unsupportedMajor' | { invalid: string }
  authorize(request: Request, route: HttpRoute): Authorization | Promise<Authorization>
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const literal = /^\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*$/
const refuse = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

// Do not evaluate accessors while resolving metadata or checking the installed binding.
function field(value: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value
}

function granted(decision: Authorization, route: HttpRoute): HttpScope | undefined {
  if (!decision || typeof decision !== 'object') return
  const viewer = field(decision, 'viewer'), project = field(decision, 'project'), revision = field(decision, 'revision')
  const { operation, permission } = route
  if (!text(viewer) || !text(project) || !text(revision) ||
      field(decision, 'operation') !== operation || field(decision, 'permission') !== permission) return
  return Object.freeze({ viewer, project, revision, operation, permission })
}

function compile(id: string, host: HttpHost, selected: Selection[]) {
  const installed = host.installed.get(id)
  if (!installed) throw TypeError('missing operation')
  const declaration = field(installed, 'declaration'), load = field(installed, 'load')
  if (typeof declaration !== 'string' || typeof load !== 'function') throw TypeError('invalid installation')
  const data = JSON.parse(declaration)
  const checked = host.validateOperation(data, selected)
  if (checked === 'duplicate') throw TypeError('duplicate operation')
  if (!checked || typeof checked !== 'object' || !('id' in checked) || checked.id !== id || checked.major !== 1 ||
      data.operation !== id || data.major !== checked.major || !text(data.owner)) throw TypeError('invalid operation')

  const { owner, operation, major, effect, http } = data
  if (!http || !Object.hasOwn(data, 'http')) throw TypeError('missing HTTP binding')
  const { method, version, path, permission, projection } = http
  if (!methods.has(method) || version !== 'v' + major || typeof path !== 'string' || !literal.test(path) ||
      !text(permission) || !Array.isArray(projection) || !projection.length || new Set(projection).size !== projection.length ||
      !projection.every(name => text(name) && /^[A-Za-z][A-Za-z0-9_-]*$/.test(name))) throw TypeError('invalid HTTP binding')
  if (['GET', 'HEAD', 'OPTIONS'].includes(method) && effect !== 'read' && effect !== 'preview')
    throw TypeError('unsafe method for this effect')

  selected.push(checked)
  const route: HttpRoute = Object.freeze({ owner, operation, major, effect, method, version, path, permission,
    projection: Object.freeze(projection) })
  // A partial upgrade cannot inherit the previous selection. Remount to adopt a new binding.
  const current = () => host.installed.get(id) === installed && field(installed, 'declaration') === declaration &&
    field(installed, 'load') === load
  return { route, current, load: load as HttpOperation['load'] }
}

/**
 * Compile the selected literal routes into a Fetch handler for an existing listener.
 * @param host - Trusted installation, BO-04 validator and per-request authorization. Each loaded handler
 * owns domain checks, response projection and any later access checks before delivery.
 * @returns A handler for /api/{version}{path}. Missing routes return 404 before authorization or import.
 * @throws If selected bindings are missing, invalid or duplicated.
 */
export function mountHttp(host: HttpHost): (request: Request) => Promise<Response> {
  if (!Array.isArray(host.selected) || typeof host.validateOperation !== 'function' ||
      typeof host.authorize !== 'function') throw TypeError('invalid HTTP host')
  const routes = new Map<string, ReturnType<typeof compile>>()
  const selected: Selection[] = []
  for (let i = 0; i < host.selected.length; i++) {
    const id = field(host.selected, String(i))
    if (!text(id)) throw TypeError('invalid selection')
    const binding = compile(id, host, selected)
    const { method, version, path } = binding.route
    const key = method + ' /api/' + version + path
    if (routes.has(key)) throw TypeError('duplicate HTTP route')
    routes.set(key, binding)
  }
  return async request => {
    const url = new URL(request.url)
    const binding = routes.get(request.method + ' ' + url.pathname)
    if (!binding || !['http:', 'https:'].includes(url.protocol) || !binding.current()) return refuse(404)
    const { route, load, current } = binding
    request.signal.throwIfAborted()
    let decision: Authorization
    try {
      decision = await host.authorize(request, route)
    } catch {
      request.signal.throwIfAborted()
      return refuse(403)
    }
    request.signal.throwIfAborted()
    if (decision === 'unauthenticated') return refuse(401)
    const scope = granted(decision, route)
    if (!scope) return refuse(403)
    if (!current()) return refuse(404)
    try {
      const handle = await load()
      request.signal.throwIfAborted()
      if (!current()) return refuse(404)
      const response = await handle(request, scope, route)
      return response instanceof Response ? response : refuse(502)
    } catch {
      request.signal.throwIfAborted()
      return refuse(502)
    }
  }
}
