import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { ProjectContext, ProjectInstance } from './context.ts'

/** One explicit project generation and loopback address. Port zero requests a kernel-assigned port. */
export type LocalBinding = ProjectInstance & Readonly<{ address: '127.0.0.1' | '::1', port: number }>

type Endpoint = LocalBinding & Readonly<{ origin: string }>

/** The trusted host authorizes the socket separately from each viewer and operation. */
export interface EndpointHost {
  /** Check the original request and, after binding, the exact allocated port. */
  allow(request: LocalBinding, allocated?: number): boolean
  /** Use the selected project only. Authenticate each caller and recheck access before delivering asynchronous results. */
  serve(endpoint: Endpoint, request: IncomingMessage, response: ServerResponse): void | Promise<void>
}

type Failure = 'occupied' | 'unavailable' | 'denied'
type Binding =
  | { kind: 'bind-failed', target: ProjectInstance, reason: Failure }
  | { kind: 'bound', endpoint: Endpoint, close(): Promise<void> }

/**
 * Bind one optional Dashboard listener without changing worker admission or contacting the port's occupant.
 * @param scope - Context from projectAction. Inspection alone gives no permission to listen.
 * @param input - Explicit identity and authorized address. Retry separately with another permitted port.
 * @param owner - Trusted local listener policy and HTTP handler, including Web API Host route grants.
 * @returns The exact origin and its private cleanup, or a scoped refusal. Close the listener on retirement.
 */
export async function bindEndpoint(scope: ProjectContext, input: LocalBinding, owner: EndpointHost): Promise<Binding> {
  const { host, project, instance, generation } = scope
  const target = Object.freeze({ host, project, instance, generation })
  const failed = (reason: Failure): Binding => ({ kind: 'bind-failed', target, reason })
  if (!input || typeof owner?.serve !== 'function') return failed('denied')
  const { address, port } = input
  if ((address !== '127.0.0.1' && address !== '::1') || !Number.isInteger(port) || port < 0 || port > 65535)
    return failed('denied')
  const requested = Object.freeze({ ...target, address, port })

  function current(allocated?: number) {
    try {
      return owner.allow(requested, allocated) === true && scope.receive(target, () => {})
    } catch {
      return false
    }
  }
  if (!scope.receive(input, () => {}) || !current()) return failed('denied')

  const server = createServer()
  let closing: Promise<void> | undefined
  function close() {
    return closing ??= new Promise<void>(resolve => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
  }
  try {
    server.listen({ host: address, port, exclusive: true })
    await once(server, 'listening')
  } catch (error) {
    return failed((error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? 'occupied' : 'unavailable')
  }

  const actual = server.address()
  if (!actual || typeof actual === 'string' || actual.address !== address || (port && port !== actual.port)) {
    await close()
    return failed('unavailable')
  }
  if (!current(actual.port)) {
    await close()
    return failed('denied')
  }

  const authority = (address === '::1' ? '[::1]' : address) + (actual.port === 80 ? '' : ':' + actual.port)
  const endpoint = Object.freeze({ ...requested, port: actual.port, origin: 'http://' + authority })
  server.on('error', () => { void close() })
  server.on('request', async (request, response) => {
    if (closing || request.headers.host !== authority || !current(endpoint.port)) {
      response.writeHead(403, { 'cache-control': 'no-store' }).end()
      return
    }
    try {
      await owner.serve(endpoint, request, response)
    } catch {
      response.destroy()
    }
  })
  return { kind: 'bound', endpoint, close }
}
