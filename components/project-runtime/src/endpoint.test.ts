import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { projectAction } from './context.ts'
import { bindEndpoint, type EndpointHost, type LocalBinding } from './endpoint.ts'

const target = { host: 'machine', project: 'A', instance: 'app', generation: 'one' }
const request: LocalBinding = { ...target, address: '127.0.0.1', port: 0 }
const denial = { kind: 'bind-failed', target, reason: 'denied' }

function context() {
  const view = { grantRevision: 'one', projects: ['A'], entries: [{ ...target }] }
  const scope = projectAction({ host: 'machine', action: 'inspect' }, () => view, value => value)
  assert.ok(typeof scope === 'object')
  return { scope, view }
}

test('inspection alone cannot infer a binding, open a wildcard or authorize a change of port', async t => {
  const { scope } = context()
  let asks = 0
  const owner: EndpointHost = {
    allow() { asks++; return false },
    serve() { assert.fail('A refused endpoint has no readers') },
  }
  for (const change of [
    { host: 'other' }, { project: undefined }, { instance: 'another' }, { generation: 'old' },
    { address: undefined }, { address: '0.0.0.0' }, { address: '::' }, { address: 'localhost' },
    { port: -1 }, { port: 65536 }, { port: '0' }, { port: 1.5 },
  ]) {
    const result = await bindEndpoint(scope, { ...request, ...change } as LocalBinding, owner)
    if (result.kind === 'bound') t.after(result.close)
    assert.deepEqual(result, denial)
  }
  assert.equal(asks, 0)
  assert.deepEqual(await bindEndpoint(scope, request, owner), denial)
  assert.deepEqual(await bindEndpoint(scope, null as unknown as LocalBinding, owner), denial)
  assert.deepEqual(await bindEndpoint(scope, request, { ...owner, allow() { throw Error('offline') } }), denial)
})

test('a temporary occupant receives no probes and releases the port on its own terms', async t => {
  let connections = 0
  const occupant = createServer((_, response) => response.end('other'))
  occupant.on('connection', () => { connections++ })
  t.after(() => { if (occupant.listening) occupant.close() })
  occupant.listen({ host: request.address, port: 0 })
  await once(occupant, 'listening')
  const address = occupant.address()
  assert.ok(address && typeof address === 'object')
  const wanted = { ...request, port: address.port }
  const owner: EndpointHost = {
    allow: binding => binding.port === address.port,
    serve(_, __, response) { response.end('project') },
  }
  const { scope } = context()
  const result = await bindEndpoint(scope, wanted, owner)
  if (result.kind === 'bound') t.after(result.close)
  assert.deepEqual(result, { ...denial, reason: 'occupied' })
  assert.equal(connections, 0)
  assert.ok(occupant.listening)
  await new Promise<void>(resolve => occupant.close(() => resolve()))
  const retry = await bindEndpoint(scope, wanted, owner)
  assert.equal(retry.kind, 'bound')
  t.after(retry.close)
  assert.equal(retry.endpoint.port, address.port)
})

test('a lost grant or rejected allocation during listen leaves no endpoint behind', async t => {
  for (const lost of ['grant', 'generation', 'port']) {
    const { scope, view } = context()
    let allocated = 0
    const owner: EndpointHost = {
      allow(_, port) {
        if (!port) return true
        allocated = port
        return lost !== 'port'
      },
      serve() { assert.fail('No HTTP traffic expected') },
    }
    const pending = bindEndpoint(scope, request, owner)
    if (lost === 'grant') view.grantRevision = 'two'
    if (lost === 'generation') view.entries[0].generation = 'two'
    const result = await pending
    if (result.kind === 'bound') t.after(result.close)
    assert.deepEqual(result, denial)
    assert.ok(allocated > 0)
    const next = await bindEndpoint(context().scope, { ...request, port: allocated }, { ...owner, allow: () => true })
    assert.equal(next.kind, 'bound')
    t.after(next.close)
    assert.equal(next.endpoint.port, allocated)
  }
})
