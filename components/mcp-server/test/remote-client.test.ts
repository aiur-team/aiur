import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { PassThrough } from 'node:stream'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { quota } from '../../group-quota/windows.ts'
import { usage } from '../../group-usage/ticket.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { connectReadHttp } from '../src/http.ts'
import { connectStdio } from '../src/stdio.ts'

type Adapter = Parameters<typeof connectStdio>[0]
type Tool = NonNullable<ReturnType<ReturnType<Adapter['tools']>[number]>>
type Call = Parameters<InstanceType<Adapter['Server']>['setRequestHandler']>[1]
type List = () => { tools: { name: string }[] }
type Method = { method: 'tools/list' } | { method: 'tools/call', params: Parameters<Call>[0]['params'] }
type Result = ReturnType<List> | Awaited<ReturnType<Call>>
type Transport = 'stdio' | 'http'

const ticket = { name: 'usage.ticket', arguments: { identifier: '7' } }
const windows = { name: 'quota.windows', arguments: {} }
const names = [ticket.name, windows.name]
const transports = ['stdio', 'http'] as const

// Inject the two decoded SDK methods. The SDK's wire format and negotiation are outside this fixture.
class Server {
  list!: List
  call!: Call
  onclose?: () => void
  setRequestHandler(...entry: ['tools/list', List] | ['tools/call', Call]) {
    if (entry[0] === 'tools/list') this.list = entry[1]
    else this.call = entry[1]
  }
  deliver(message: Method, signal: AbortSignal) {
    if (message.method === 'tools/list') return this.list()
    return this.call({ params: message.params }, { mcpReq: { signal } })
  }
}

function projectFixture(project: 'A' | 'B') {
  const identity: { account: string, project: string } = { account: 'fixture', project }
  const meter = { provider: 'offline', alias: 'team', accountRef: identity.account }
  const stored = { ...meter, windows: [{ kind: 'weekly', observedMs: 5, resetMs: 250, usedPercent: 30 }] }
  const repository = {
    id: 'repo-' + project, compacted: false, index: new Map([['7', 'item-' + project]]),
    cells: new Map([['item-' + project, { input: project === 'A' ? 20 : 50, output: 3, gaps: [] }]]),
  }
  const state = { identified: true, allowUsage: true, available: true }
  const context = () => state.identified ? {
    ...identity, grants: (state.allowUsage ? names : [windows.name]).map(id => ({ id, major: 1 })),
  } : null

  function readUsage(scope = identity, identifier = '7') {
    const value = usage.ticket({ owner: scope.account, repository: scope.project, identifier, snapshot: 'saved' }, {
      resolve: (account, repo, revision) => state.available && account === identity.account &&
        repo === project && revision === 'saved' ? repository : undefined,
      permits: (id, permission) => state.allowUsage && id === repository.id && permission === 'usage:read',
    })
    return value === 'noRecord' || value === 'compacted' ? { status: value } : value
  }

  function readQuota(scope = identity) {
    return quota.windows({ ...meter, nowMs: 100, maxAgeMs: 80, required: ['weekly'],
      snapshot: state.available ? stored : null },
    [{ ...meter, accountRef: scope.account, permission: 'quota:read' }])
  }
  return { state, context, readUsage, readQuota }
}

type Project = ReturnType<typeof projectFixture>
function pauseLoad() {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  return { queued: entered.promise, resume: release.resolve, wait() { entered.resolve(); return release.promise } }
}

function selection(p: Project, effects: string[], pause?: ReturnType<typeof pauseLoad>) {
  const declaration = {
    effect: 'read', major: 1, resultSchema: { type: 'object' }, errorCodes: ['forbidden', 'unavailable'],
  }
  const ticketRead: Tool = {
    description: 'Saved ticket usage',
    declaration: { ...declaration, operation: ticket.name, owner: 'group-usage',
      inputSchema: { type: 'object', required: ['identifier'], properties: { identifier: { type: 'string' } },
        additionalProperties: false }, examples: [{ input: ticket.arguments, error: 'forbidden' }] },
    accepts: args => typeof args.identifier === 'string' && Object.keys(args).length === 1,
    async load() {
      effects.push('load usage')
      await pause?.wait()
      return (args, scope) => {
        effects.push('usage ' + scope.account + '/' + scope.project)
        return p.readUsage(scope, String(args.identifier))
      }
    },
  }
  const quotaRead: Tool = {
    description: 'Saved quota',
    declaration: { ...declaration, operation: windows.name, owner: 'group-quota',
      inputSchema: { type: 'object', additionalProperties: false }, examples: [{ input: {}, error: 'unavailable' }] },
    accepts: args => Object.keys(args).length === 0,
    load() {
      effects.push('load quota')
      return (_, scope) => {
        effects.push('quota ' + scope.account + '/' + scope.project)
        return p.readQuota(scope)
      }
    },
  }
  return [() => ticketRead, () => quotaRead]
}

function readFromCloud(kind: Transport, p: Project, pause?: ReturnType<typeof pauseLoad>) {
  const effects: string[] = []
  const options = { Server, validateOperation, tools: () => selection(p, effects, pause) }
  let opened = 0, closed = 0
  function session(factory: () => Server) {
    const server = factory()
    opened++
    return { server, async close() { server.onclose?.(); closed++ } }
  }

  let local: Server | undefined
  const stop = new AbortController()
  const connection = kind === 'stdio' && connectStdio({
    ...options, context: p.context,
    transport: { async start() {}, async close() { stop.abort() } },
    serveStdio(factory, { transport }) {
      const handle = session(factory)
      local = handle.server
      return { async close() { await transport.close(); await handle.close() } }
    },
  })
  const endpoint = kind === 'http' && connectReadHttp({
    ...options, origins: ['https://page.invalid'], authenticate: () => p.context,
    createMcpHandler(factory) {
      const handle = session(factory)
      return { close: handle.close, async fetch(request) {
        return Response.json(await handle.server.deliver(await request.json(), request.signal))
      } }
    },
  })
  async function send(message: Method): Promise<Result | null> {
    if (!endpoint) return local ? structuredClone(await local.deliver(structuredClone(message), stop.signal)) : null
    const response = await endpoint(new Request('https://service.invalid/mcp', {
      method: 'POST', body: JSON.stringify(message), headers: { Origin: 'https://page.invalid' },
    }))
    if (response.status === 401) {
      assert.equal(await response.text(), '')
      return null
    }
    assert.equal(response.status, 200)
    return response.json()
  }
  async function list() {
    const response = await send({ method: 'tools/list' })
    if (!response) return null
    assert.ok('tools' in response)
    return response.tools.map(tool => tool.name)
  }
  async function call(params: Parameters<Call>[0]['params'], expected: string | object) {
    const reply = await send({ method: 'tools/call', params })
    const failure = typeof expected === 'string'
    assert.deepEqual(reply, {
      content: [{ type: 'text', text: failure ? expected : JSON.stringify(expected) }],
      ...(failure ? { isError: true } : { structuredContent: expected }),
    })
  }
  async function close() {
    if (connection) await connection.close()
    await setImmediate()
    assert.equal(closed, opened)
    return closed
  }
  return { list, call, close, effects }
}

function noUpstream(t: TestContext) {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected upstream request') })
  t.after(() => assert.equal(network.mock.callCount(), 0))
}

for (const kind of transports) {
  test('queued and cached ' + kind + ' reads lose only project B usage before dispatch', { timeout: 5000 }, async t => {
    noUpstream(t)
    const a = projectFixture('A'), b = projectFixture('B'), pause = pauseLoad()
    const left = readFromCloud(kind === 'stdio' ? 'http' : 'stdio', a)
    const right = readFromCloud(kind, b, pause)
    assert.notDeepEqual(a.readUsage(), b.readUsage())
    assert.deepEqual(await left.list(), names)
    assert.deepEqual(await right.list(), names)
    assert.deepEqual([left.effects, right.effects], [[], []])

    const pending = right.call(ticket, 'denied')
    await pause.queued
    b.state.allowUsage = false
    assert.equal(b.readUsage(), 'forbidden')
    const direct = b.readQuota()
    assert.ok(typeof direct === 'object')
    assert.equal(direct.remaining_percent, null)
    assert.equal(direct.windows[0].ageMs, 95)
    try {
      await Promise.all([left.call(ticket, a.readUsage()), right.call({ name: windows.name }, direct),
        right.call(ticket, 'denied')])
      assert.deepEqual(right.effects, ['load usage', 'load quota', 'quota fixture/B'])
    } finally {
      pause.resume()
      await pending
    }
    assert.deepEqual(await left.list(), names)
    assert.deepEqual(await right.list(), [windows.name])
    assert.deepEqual(left.effects, ['load usage', 'usage fixture/A'])
    assert.deepEqual(right.effects, ['load usage', 'load quota', 'quota fixture/B'])
    b.state.allowUsage = true
    await right.call(ticket, b.readUsage())
    assert.deepEqual(right.effects.slice(3), ['load usage', 'usage fixture/B'])
    assert.deepEqual(await Promise.all([left.close(), right.close()]), kind === 'stdio' ? [3, 1] : [1, 6])
  })

  test(kind + ' reconnects to saved reads and returns owner failures without retry', async t => {
    noUpstream(t)
    const p = projectFixture('A')
    const saved = p.readUsage(), balance = p.readQuota()
    assert.ok(typeof saved === 'object' && 'totals' in saved)
    assert.deepEqual(saved.totals.tokens, { input: 20, output: 3 })
    for (let round = 0; round < 3; round++) {
      p.state.available = true
      const client = readFromCloud(kind, p)
      assert.deepEqual(await client.list(), names)
      assert.deepEqual(client.effects, [])
      await client.call(ticket, saved)
      await client.call(windows, balance)
      p.state.available = false
      assert.equal(p.readUsage(), 'unavailable')
      assert.equal(p.readQuota(), 'unavailable')
      await client.call(ticket, 'unavailable')
      await client.call(windows, 'unavailable')
      const one = ['load usage', 'usage fixture/A', 'load quota', 'quota fixture/A']
      assert.deepEqual(client.effects, [...one, ...one])
      assert.equal(await client.close(), kind === 'stdio' ? 1 : 5)
    }
  })

  test(kind + ' requires the host identity even to list tools', async t => {
    noUpstream(t)
    const p = projectFixture('A')
    p.state.identified = false
    const client = readFromCloud(kind, p)
    assert.equal(await client.list(), null)
    assert.deepEqual(client.effects, [])
    assert.equal(await client.close(), 0)
  })
}

// Optional peer check. In a disposable checkout with @modelcontextprotocol/{client,server}@2.6.0:
// AIUR_MCP_SDK=1 node --test components/mcp-server/test/remote-client.test.ts
async function sdkClient(kind: Transport, project: Project, paused?: ReturnType<typeof pauseLoad>) {
  const require = createRequire(import.meta.url)
  const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client')
  const { Server, createMcpHandler } = require('@modelcontextprotocol/server')
  const { StdioServerTransport, serveStdio } = require('@modelcontextprotocol/server/stdio')
  const client = new Client({ name: 'snapshot-reader', version: '1' }, { capabilities: {} })
  const effects: string[] = []
  const options = { Server, validateOperation, tools: () => selection(project, effects, paused) }
  let closeServer: (() => Promise<void>) | undefined
  if (kind === 'stdio') {
    // Use the SDK's newline framing in both directions, without opening process-wide stdin.
    const input = new PassThrough(), output = new PassThrough()
    const transport = new StdioServerTransport(input, output)
    const server = connectStdio({ ...options, transport, serveStdio, context: project.context })
    if (!server) return null
    closeServer = () => server.close()
    await client.connect(new StdioServerTransport(output, input))
  } else {
    const endpoint = connectReadHttp({ ...options, createMcpHandler, origins: [], authenticate: () => project.context })
    const url = new URL('https://fixture.invalid/mcp')
    const local = (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      assert.equal(request.url, url.href)
      return endpoint(request)
    }
    if (!project.context()) {
      assert.equal((await local(url, { method: 'POST' })).status, 401)
      return null
    }
    await client.connect(new StreamableHTTPClientTransport(url, { fetch: local }))
  }
  return {
    effects,
    async names() {
      const response = await client.listTools()
      return response.tools.map((tool: { name: string }) => tool.name)
    },
    async call(args: typeof ticket | typeof windows) {
      const result = await client.callTool(args)
      return result.isError ? result.content[0].text : result.structuredContent
    },
    async close() {
      try { await client.close() } finally { await closeServer?.() }
    },
  }
}

if (process.env.AIUR_MCP_SDK === '1') for (const kind of transports) {
  test('SDK ' + kind + ' negotiates, reconnects and rechecks grants during a queued read', { timeout: 10000 }, async t => {
    noUpstream(t)
    const p = projectFixture('A'), pause = pauseLoad()
    const balance = p.readQuota(), saved = p.readUsage()
    p.state.identified = false
    assert.equal(await sdkClient(kind, p), null)
    p.state.identified = true
    const first = await sdkClient(kind, p, pause)
    assert.ok(first)
    try {
      assert.deepEqual(await first.names(), names)
      const queued = first.call(ticket)
      await Promise.race([pause.queued, queued.then(() => assert.fail('read bypassed queue'))])
      p.state.allowUsage = false
      pause.resume()
      assert.equal(await queued, 'denied')
      assert.deepEqual(await first.names(), [windows.name])
      assert.deepEqual(await first.call(windows), balance)
      assert.deepEqual(first.effects, ['load usage', 'load quota', 'quota fixture/A'])
    } finally {
      pause.resume()
      await first.close()
    }
    p.state.allowUsage = true
    for (let round = 0; round < 3; round++) {
      p.state.available = true
      const client = await sdkClient(kind, p)
      assert.ok(client)
      try {
        assert.deepEqual(await client.names(), names)
        assert.deepEqual(client.effects, [])
        assert.deepEqual(await client.call(ticket), saved)
        assert.deepEqual(await client.call(windows), balance)
        p.state.available = false
        assert.equal(await client.call(ticket), 'unavailable')
        assert.equal(await client.call(windows), 'unavailable')
        const one = ['load usage', 'usage fixture/A', 'load quota', 'quota fixture/A']
        assert.deepEqual(client.effects, [...one, ...one])
      } finally {
        await client.close()
      }
    }
  })
}
