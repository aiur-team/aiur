import { readSession, type ReadServer, type SessionOptions } from './session.ts'

type Handle = { close(): Promise<void> }
type Transport = Handle & { start(): Promise<void> }
type Stdio<S extends ReadServer, T extends Transport> = SessionOptions<S> & {
  transport: T
  serveStdio(factory: () => NoInfer<S>, options: { transport: NoInfer<T>, onerror(error: Error): void }): Handle
  diagnostic?(line: string): void
}

/**
 * Open one local MCP connection using the SDK's framing and EOF cancellation.
 * @param options - Inject serveStdio and a new StdioServerTransport from
 * `@modelcontextprotocol/server/stdio` (tested with 2.6.0). Send any diagnostic to stderr only.
 * @returns The SDK's close handle, or null without an authenticated host and transport.
 */
export function connectStdio<S extends ReadServer, T extends Transport>(options: Stdio<S, T>) {
  const factory = readSession(options)
  if (!factory || !options.transport) return null
  return options.serveStdio(factory, {
    transport: options.transport,
    onerror: () => options.diagnostic?.('MCP stdio error'),
  })
}
