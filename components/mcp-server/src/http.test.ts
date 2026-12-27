import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import type { ReadServer } from './session.ts'
import { connectReadHttp } from './http.ts'

type Call = Parameters<ReadServer['setRequestHandler']>[1]
type List = () => { tools: { name: string }[] }
class Server {
  list!: List
  call!: Call
  onclose?: () => void
  setRequestHandler(...args: ['tools/list', List] | ['tools/call', Call]) {
    if (args[0] === 'tools/list') this.list = args[1]
    else this.call = args[1]
  }
}

const origin = 'https://editor.example'
const name = 'usage.ticket'
const scope = (account: string) => ({ account, project: 'project-' + account })
const auth = (account: string) => ({ ...scope(account), grants: [{ id: name, major: 1 }] })
const call = { params: { name, arguments: { identifier: '7' } } }
const metadata = {
  declaration: {
    owner: 'group-usage', operation: name, major: 1, effect: 'read',
    inputSchema: { type: 'object' }, resultSchema: { type: 'object' },
    examples: [{ input: {}, result: {} }], errorCodes: [],
  },
  description: 'Read usage',
  accepts: (args: Record<string, unknown>) => typeof args.identifier === 'string',
}
function request(user?: string, from: string | null = origin, signal?: AbortSignal) {
  const headers = new Headers()
  if (from !== null) headers.set('Origin', from)
  if (user) headers.set('Authorization', user)
  return new Request('https://gateway.example/mcp', { method: 'POST', headers, signal })
}

// Simulated host authentication, SDK and owner. Responses are Web-standard Fetch streams.
function fixture(handle: (server: Server, req: Request) => Promise<Response>) {
  const checked: Request[] = []
  const opened: Server[] = []
  const closed: Server[] = []
  const seen: unknown[] = []
  const tool = {
    ...metadata, load: () => (args: unknown, host: ReturnType<typeof scope>) => {
      seen.push([args, host])
      return { project: host.project }
    },
  }
  const options = {
    Server, origins: [origin], validateOperation, tools: () => [() => tool],
    authenticate(req: Request) {
      checked.push(req)
      const account = req.headers.get('Authorization')
      if (account === 'invalid') throw Error('private')
      return account ? () => auth(account) : null
    },
    createMcpHandler(factory: () => Server) {
      const server = factory()
      opened.push(server)
      return {
        fetch: (req: Request) => handle(server, req),
        async close() {
          server.onclose?.()
          closed.push(server)
        },
      }
    },
  }
  return { options, checked, opened, closed, seen }
}

test('a native client without Origin still needs a verified principal', async () => {
  const host = fixture(async server => Response.json(server.list()))
  const fetch = connectReadHttp(host.options)
  assert.equal((await fetch(request(undefined, null))).status, 401)
  assert.equal(host.opened.length, 0)
  const accepted = await fetch(request('ann', null))
  assert.equal(accepted.status, 200)
  assert.equal((await accepted.json()).tools[0].name, name)
  assert.equal(host.checked.length, 2)
  assert.equal(host.opened.length, 1)
})

test('origin refusal precedes authentication and reveals no SDK names, even to the same account', async () => {
  const host = fixture(async server => Response.json(server.list()))
  const fetch = connectReadHttp(host.options)
  const allowed = await fetch(request('ann'))
  assert.equal((await allowed.json()).tools[0].name, name)
  for (const from of ['', 'null', 'https://other.example', origin + '/x', origin + '.evil.example', origin + ', ' + origin]) {
    const denied = await fetch(request('ann', from))
    assert.equal(denied.status, 403)
    assert.equal(await denied.text(), '')
  }
  assert.equal(host.checked.length, 1)
  assert.equal(host.opened.length, 1)
  assert.equal(host.seen.length, 0)
})

test('two accounts using the same URL and ticket get fresh server and owner scopes, a third is unauthenticated', async () => {
  const host = fixture(async (server, req) => Response.json(await server.call(call, { mcpReq: req })))
  const fetch = connectReadHttp(host.options)
  for (const user of ['ann', 'bob', 'ann']) {
    const response = await fetch(request(user))
    assert.deepEqual((await response.json()).structuredContent, { project: scope(user).project })
  }
  for (const user of [undefined, 'invalid']) {
    const blocked = await fetch(request(user))
    assert.equal(blocked.status, 401)
    assert.equal(await blocked.text(), '')
  }
  assert.deepEqual(host.seen, ['ann', 'bob', 'ann'].map(user => [call.params.arguments, scope(user)]))
  assert.equal(new Set(host.opened).size, 3)
})

test('overlapping streamed responses close separately on cancellation, completion and abort', async () => {
  const controllers: ReadableStreamDefaultController<Uint8Array>[] = []
  const cancelled: number[] = []
  const host = fixture(async () => {
    const index = controllers.length
    const bytes = new ReadableStream<Uint8Array>({
      start(controller) { controllers.push(controller) },
      cancel() { cancelled.push(index) },
    })
    return new Response(bytes, { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const fetch = connectReadHttp(host.options)
  const stop = new AbortController()
  const a = await fetch(request('ann'))
  const b = await fetch(request('bob'))
  const c = await fetch(request('ann', origin, stop.signal))
  assert.equal(host.closed.length, 0)
  await a.body!.cancel()
  await new Promise<void>(done => setImmediate(done))
  assert.deepEqual(cancelled, [0])
  assert.deepEqual(host.closed, [host.opened[0]])
  stop.abort()
  await assert.rejects(c.text())
  await new Promise<void>(done => setImmediate(done))
  assert.deepEqual(cancelled, [0, 2])
  assert.equal(host.closed[1], host.opened[2])
  const bytes = new Uint8Array([1, 7, 0, 4])
  controllers[1].enqueue(bytes)
  controllers[1].close()
  assert.equal(b.headers.get('Content-Type'), 'text/event-stream')
  assert.deepEqual(new Uint8Array(await b.arrayBuffer()), bytes)
  await new Promise<void>(done => setImmediate(done))
  assert.equal(host.closed[2], host.opened[1])
  assert.equal(host.closed.length, 3)
})

test('host or SDK errors, empty responses and disconnected authentication leave no open handler', async () => {
  const host = fixture(async (_, req) => {
    if (req.headers.get('Authorization') === 'failure') throw Error('private path')
    return new Response(null, { status: 202 })
  })
  const fetch = connectReadHttp(host.options)
  const failure = await fetch(request('failure'))
  assert.equal(failure.status, 500)
  assert.equal(await failure.text(), '')
  const unavailable = connectReadHttp({ ...host.options, createMcpHandler() { throw Error('private path') } })
  const failed = await unavailable(request('ann'))
  assert.equal(failed.status, 500)
  assert.equal(await failed.text(), '')
  assert.equal((await fetch(request('ann'))).status, 202)
  assert.equal(host.closed.length, 2)
  const missing = connectReadHttp({ ...host.options, authenticate: async () => () => null })
  assert.equal((await missing(request('ann'))).status, 401)
  const controller = new AbortController()
  const late = connectReadHttp({ ...host.options, authenticate: async () => {
    controller.abort()
    return () => auth('bob')
  } })
  await assert.rejects(late(request('bob', origin, controller.signal)), { name: 'AbortError' })
  assert.equal(host.opened.length, 2)
})

test('the handler requires an exact HTTP origin, rejecting opaque and malformed allowlist entries', async () => {
  const host = fixture(async server => Response.json(server.list()))
  for (const entry of ['null', 'file://', 'https://editor.example/', 'https://ann@editor.example', 'ftp://editor.example']) {
    const fetch = connectReadHttp({ ...host.options, origins: [entry] })
    assert.equal((await fetch(request('ann', entry))).status, 403)
  }
  assert.equal(host.checked.length, 0)
  assert.equal(host.opened.length, 0)
})
