import { readSession, type ReadServer, type SessionOptions } from './session.ts'

type Handler = { fetch(request: Request): Promise<Response>, close(): Promise<void> }
type Http<S extends ReadServer> = Omit<SessionOptions<S>, 'context'> & {
  origins: readonly string[]
  authenticate(request: Request): SessionOptions<S>['context'] | null | Promise<SessionOptions<S>['context'] | null>
  createMcpHandler(factory: () => NoInfer<S>, options: { logger: { warn(): void } }): Handler
}

function canonical(origin: string) {
  if (typeof origin !== 'string' || !URL.canParse(origin)) return false
  const parsed = new URL(origin)
  return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin === origin
}

// The SDK may return a streaming body before the owner answers. Forward the bytes untouched
// and close this handler on body completion, cancellation, request abort or transport failure.
async function respond(request: Request, start: () => Handler) {
  let handler: Handler | undefined
  let closed = false
  async function close() {
    if (closed) return
    closed = true
    request.signal.removeEventListener('abort', close)
    try {
      await handler?.close()
    } catch {
      // The exchange is over. Closing it again cannot recover a response.
    }
  }
  try {
    handler = start()
    request.signal.throwIfAborted()
    request.signal.addEventListener('abort', close, { once: true })
    const response = await handler.fetch(request)
    if (!response.body) {
      await close()
      return response
    }
    const stream = new TransformStream<Uint8Array, Uint8Array>()
    void response.body.pipeTo(stream.writable, { signal: request.signal }).then(close, close)
    return new Response(stream.readable, response)
  } catch {
    await close()
    return new Response(null, { status: 500 })
  }
}

/**
 * Make a Fetch endpoint for the official MCP SDK's stateless HTTP handler.
 * @param options - Inject Server and createMcpHandler from `@modelcontextprotocol/server`
 * (tested with 2.6.0). Supply exact serialized origins. Authenticate each request and return
 * a current-grant accessor for that principal, or null. Forward disconnection to the request signal.
 * @returns A handler that checks present origins against the allowlist before authentication and opens
 * a fresh SDK handler only for a verified request. Authenticate native clients even without an Origin.
 * Consume or cancel each response body.
 */
export function connectReadHttp<S extends ReadServer>(options: Http<S>) {
  const origins = new Set(options.origins.filter(canonical))
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('Origin')
    if (origin !== null && !origins.has(origin)) return new Response(null, { status: 403 })
    request.signal.throwIfAborted()
    let context
    try {
      context = await options.authenticate(request)
    } catch {
      return new Response(null, { status: 401 })
    }
    request.signal.throwIfAborted()
    const factory = context && readSession({ ...options, context })
    if (!factory) return new Response(null, { status: 401 })
    return respond(request, () => options.createMcpHandler(factory, { logger: { warn() {} } }))
  }
}
