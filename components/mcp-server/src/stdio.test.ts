import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { once } from 'node:events'
import test from 'node:test'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import type { ReadServer } from './session.ts'
import { connectStdio } from './stdio.ts'

// Fake only the SDK boundary. The SDK routes validated requests and closes its server at EOF.
type List = () => { tools: { name: string }[] }
type Call = Parameters<ReadServer['setRequestHandler']>[1]
class Server {
  list!: List
  call!: Call
  onclose?: () => void
  setRequestHandler(...args: ['tools/list', List] | ['tools/call', Call]) {
    if (args[0] === 'tools/list') this.list = args[1]
    else this.call = args[1]
  }
}

const name = 'usage.ticket'
const request = { params: { name, arguments: { identifier: '7' } } }
const scope = { account: 'ann', project: 'garden' }
const context = () => ({ ...scope, grants: [{ id: name, major: 1 }] })
const metadata = {
  declaration: {
    owner: 'group-usage', operation: name, major: 1, effect: 'read',
    inputSchema: { type: 'object' }, resultSchema: { type: 'object' },
    examples: [{ input: {}, result: {} }], errorCodes: [],
  },
  description: 'Read usage', accepts: (args: Record<string, unknown>) => typeof args.identifier === 'string',
}

function stdio() {
  const input = new PassThrough()
  const diagnostics: string[] = []
  const transport = { async start() { input.resume() }, async close() { input.end() } }
  let server: Server | undefined
  let warn: (err: Error) => void
  function serveStdio(factory: () => Server, options: { transport: typeof transport, onerror(error: Error): void }) {
    assert.equal(options.transport, transport)
    warn = options.onerror
    server = factory()
    input.once('end', () => server?.onclose?.())
    void options.transport.start()
    return { close: () => options.transport.close() }
  }
  return {
    options: { Server, transport, serveStdio, validateOperation, diagnostic(line: string) { diagnostics.push(line) } },
    input, diagnostics, warn: () => warn(Error('private input')), get instance() { return server },
  }
}

test('usage alone over the SDK entry, zero ledger calls for a foreign account and private diagnostics', async () => {
  const host = stdio()
  const seen: unknown[] = []
  const tool = {
    ...metadata, load: () => (args: unknown, owner: typeof scope) => {
      seen.push([args, owner])
      return { input: 5 }
    },
  }
  const connection = connectStdio({ ...host.options, context, tools: () => [() => tool] })
  assert.ok(connection && host.instance)
  assert.deepEqual(host.instance.list().tools.map(t => t.name), [name])
  const extra = { mcpReq: new AbortController() }
  const refused = await host.instance.call({ params: { name, arguments: { identifier: '7', account: 'bo' } } }, extra)
  assert.deepEqual(refused, { isError: true, content: [{ type: 'text', text: 'invalid_input' }] })
  assert.equal(seen.length, 0)
  host.warn()
  assert.deepEqual(host.diagnostics, ['MCP stdio error'])
  assert.deepEqual((await host.instance.call(request, extra)).structuredContent, { input: 5 })
  assert.deepEqual(seen, [[request.params.arguments, scope]])
  await connection.close()
})

test('without authenticated host context the SDK never opens the transport', () => {
  const host = stdio()
  const connection = connectStdio({ ...host.options, context: () => null, tools: () => [] })
  assert.equal(connection, null)
  assert.equal(host.instance, undefined)
  assert.equal(host.input.readableFlowing, null)
})

test('EOF cancels the owner signal, drops its late data and keeps diagnostics separate', async () => {
  const host = stdio()
  const entered = Promise.withResolvers<AbortSignal>()
  const waiting = Promise.withResolvers<object>()
  let reads = 0
  const connection = connectStdio({
    ...host.options, context,
    tools(signal) {
      const tool = {
        ...metadata,
        load: () => () => {
          reads++
          entered.resolve(signal())
          return waiting.promise
        },
      }
      return [() => tool]
    },
  })
  assert.ok(connection && host.instance)
  const result = host.instance.call(request, { mcpReq: new AbortController() })
  const active = await entered.promise
  const ended = once(host.input, 'end')
  host.input.end()
  await ended
  assert.equal(active.aborted, true)
  waiting.resolve({ secret: 'never send' })
  host.warn()
  assert.equal((await result).structuredContent, undefined)
  assert.deepEqual(host.instance.list().tools, [])
  assert.deepEqual(host.diagnostics, ['MCP stdio error'])
  assert.equal(reads, 1)
})
