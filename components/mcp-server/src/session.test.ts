import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { readSession } from './session.ts'

// Stand in for the SDK's two registered methods. No wire framing or negotiation here.
type List = () => { tools: { name: string, description: string, inputSchema: { type: 'object' } }[] }
type Call = (request: { params: { name: string, arguments?: unknown } }, context: { mcpReq: { signal: AbortSignal } }) =>
  Promise<{ content: { type: 'text', text: string }[], isError?: boolean, structuredContent?: object }>

class Server {
  list!: List
  call!: Call
  onclose?: () => void
  setRequestHandler(...entry: ['tools/list', List] | ['tools/call', Call]) {
    if (entry[0] === 'tools/list') this.list = entry[1]
    else this.call = entry[1]
  }
}

const scope = { account: 'ann', project: 'garden' }
const name = 'usage.ticket'
const context = () => ({ ...scope, grants: [{ id: name, major: 1 }] })
const request = { params: { name, arguments: { identifier: '7' } } }
const extra = () => ({ mcpReq: { signal: new AbortController().signal } })
const metadata = {
  declaration: {
    owner: 'group-usage', operation: name, major: 1, effect: 'read',
    inputSchema: { type: 'object', properties: { identifier: { type: 'string' } }, required: ['identifier'] },
    resultSchema: { type: 'object' }, examples: [{ input: request.params.arguments, result: {} }], errorCodes: [],
  },
  description: 'Read ticket usage',
  accepts: (args: Record<string, unknown>) => typeof args.identifier === 'string',
}

test('only the pinned principal can see or invoke a selected read, even when a probe creates another instance', async () => {
  let who = context()
  const received: unknown[] = []
  const data = { input: 9, cost: null, observedMs: 5 }
  const tool = {
    ...metadata, load: () => (args: unknown, host: typeof scope) => {
      received.push([args, host])
      return data
    },
  }
  const factory = readSession({ Server, tools: () => [() => tool], context: () => who, validateOperation })
  assert.ok(factory)
  const server = factory()
  assert.deepEqual(server.list().tools.map(t => t.name), [name])
  const result = await server.call(request, extra())
  assert.deepEqual(result.structuredContent, data)
  assert.deepEqual(JSON.parse(result.content[0].text), data)
  who = { ...context(), account: 'different' }
  assert.deepEqual(server.list().tools, [])
  assert.deepEqual(factory().list().tools, [])
  assert.equal((await server.call(request, extra())).isError, true)
  who = { ...context(), project: 'other' }
  assert.deepEqual(server.list().tools, [])
  assert.deepEqual(received, [[request.params.arguments, scope]])
})

test('authentication failure refuses the connection before inspecting selected exports', () => {
  for (const current of [() => null, () => ({ ...context(), project: '' }), () => { throw Error('private') }]) {
    assert.equal(readSession({ Server, context: current, validateOperation, tools: () => assert.fail('discovered') }), null)
  }
})

test('an unreadable result cannot expose an owner exception through the SDK', async () => {
  const tool = {
    ...metadata,
    load: () => () => ({ toJSON() { throw Error('private account detail') } }),
  }
  const server = readSession({ Server, tools: () => [() => tool], context, validateOperation })!()
  assert.deepEqual(await server.call(request, extra()), { isError: true, content: [{ type: 'text', text: 'unavailable' }] })
})

test('cancelling one call closes only its signal and a late owner answer exposes no data', async () => {
  const started = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<{ private: string }>()
  const signals: AbortSignal[] = []
  const factory = readSession({
    Server, context, validateOperation,
    tools(signal) {
      const entry = {
        ...metadata, load: () => async () => {
          signals.push(signal())
          if (signals.length === 2) started.resolve()
          return answer.promise
        },
      }
      return [() => entry]
    },
  })
  const server = factory!()
  const first = new AbortController()
  const a = server.call(request, { mcpReq: first })
  const b = server.call(request, extra())
  await started.promise
  first.abort()
  assert.deepEqual(signals.map(s => s.aborted), [true, false])
  answer.resolve({ private: 'allowed' })
  assert.deepEqual(await a, { isError: true, content: [{ type: 'text', text: 'denied' }] })
  assert.deepEqual((await b).structuredContent, { private: 'allowed' })
  server.onclose?.()
  assert.deepEqual(server.list().tools, [])
  assert.equal((await server.call(request, extra())).isError, true)
  assert.equal(signals.length, 2)
})

test('the table rechecks revocation, export compatibility and closure while a loader waits', async () => {
  for (const change of ['close', 'revoke', 'version']) {
    let access = context()
    let calls = 0
    const pending = Promise.withResolvers<() => object>()
    const entered = Promise.withResolvers<AbortSignal>()
    const declaration = { ...metadata.declaration }
    const factory = readSession({
      Server, context: () => access, validateOperation,
      tools(signal) {
        const entry = {
          ...metadata, declaration,
          load() {
            entered.resolve(signal())
            return pending.promise
          },
        }
        return [() => entry]
      },
    })
    const server = factory!()
    assert.equal(server.list().tools[0].inputSchema.type, 'object')
    const result = server.call(request, extra())
    const signal = await entered.promise
    if (change === 'close') server.onclose?.()
    if (change === 'version') declaration.major = 2
    if (change === 'revoke') access = { ...scope, grants: [] }
    pending.resolve(() => { calls++; return { private: 'forbidden' } })
    const reply = await result
    assert.equal(reply.isError, true)
    assert.equal(reply.content[0].text, change === 'version' ? 'incompatible' : 'denied')
    assert.equal(calls, 0)
    assert.equal(signal.aborted, change === 'close')
    assert.deepEqual(server.list().tools, [])
  }
})
