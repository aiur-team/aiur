import { AsyncLocalStorage } from 'node:async_hooks'
import { serveReads } from './reads.ts'

type Selection = Parameters<typeof serveReads>[0]
type Call = ReturnType<typeof serveReads>['call']
type Request = Parameters<Call>[0]
type Tool = { name: string, description: string, inputSchema: { type: 'object' } }
type Reply = { content: { type: 'text', text: string }[], isError?: boolean, structuredContent?: object }

/** The two low-level methods of the official MCP Server used by the read adapters. */
export type ReadServer = {
  onclose?: () => void
  setRequestHandler(method: 'tools/list', handler: () => { tools: Tool[] }): void
  setRequestHandler(method: 'tools/call', handler: (
    request: { params: Request }, context: { mcpReq: { signal: AbortSignal } }
  ) => Promise<Reply>): void
}

/** Host dependencies shared by the stdio and HTTP adapters. */
export type SessionOptions<S extends ReadServer> = Pick<Selection, 'validateOperation' | 'context'> & {
  Server: new(info: { name: string, version: string }, options: { capabilities: { tools: object } }) => S
  tools(signal: () => AbortSignal): Selection['tools']
}

const named = (s: string) => typeof s === 'string' && s.trim() !== ''
function principal(context: Selection['context']) {
  try {
    const host = context()
    if (host && Object.getPrototypeOf(host) === Object.prototype && named(host.account) && named(host.project) &&
        Array.isArray(host.grants)) return { account: host.account, project: host.project }
  } catch {
    // No authenticated host.
  }
}

function reply(value: Awaited<ReturnType<Call>>): Reply {
  if (typeof value === 'string') return { content: [{ type: 'text', text: value }], isError: true }
  try {
    const text = JSON.stringify(value)
    const data: unknown = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return { content: [{ type: 'text', text }], structuredContent: data }
    }
  } catch {
    // The transport must never serialize private owner exceptions or run its serializer again.
  }
  return { content: [{ type: 'text', text: 'unavailable' }], isError: true }
}

/**
 * Bind an SDK server factory to the current authenticated account and project.
 * @param options - Inject Server from @modelcontextprotocol/server (tested with 2.6.0),
 * Shared Contracts' validator and a context that checks current grants. Select stable exports
 * once per server. Call signal() inside the loader or reader and honor it during pending work.
 * @returns Null without a principal, otherwise a factory for the SDK's serving entry point.
 * The SDK owns negotiation, cancellation, framing and the connection's lifetime.
 */
export function readSession<S extends ReadServer>({ Server, context, tools, validateOperation }: SessionOptions<S>) {
  const bound = principal(context)
  if (!bound) return null
  return () => {
    const server = new Server({ name: 'aiur-reads', version: '1' }, { capabilities: { tools: {} } })
    const lifetime = new AbortController()
    const pending = new AsyncLocalStorage<AbortSignal>()
    const signal = () => pending.getStore() ?? lifetime.signal
    const reads = serveReads({
      tools: tools(signal), validateOperation,
      context() {
        if (signal().aborted) return null
        const host = context()
        return host?.account === bound.account && host.project === bound.project ? host : null
      },
    })
    server.onclose = () => {
      lifetime.abort()
      pending.disable()
    }
    server.setRequestHandler('tools/list', () => ({
      tools: reads.list().map(({ name, description, inputSchema }) => ({
        name, description, inputSchema: { ...inputSchema, type: 'object' as const },
      })),
    }))
    server.setRequestHandler('tools/call', ({ params }, { mcpReq }) => {
      const active = AbortSignal.any([lifetime.signal, mcpReq.signal])
      return pending.run(active, async () => reply(await reads.call(params)))
    })
    return server
  }
}
