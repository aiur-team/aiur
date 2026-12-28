import assert from 'node:assert/strict'
import test from 'node:test'
import { projectAction } from '@aiur/project-runtime/context'
import { bindEndpoint } from '@aiur/project-runtime/endpoint'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { mountHttp } from '@aiur/web-api-host/routes'
import { dispatchScoped } from '@aiur/web-api-host/dispatch'

// Real sockets, route selection and scoped delivery. The viewer, dashboard data and host policy are local fixtures.
function dashboard(project, current) {
  const operation = 'dashboard.read'
  const declaration = JSON.stringify({
    operation, owner: 'dashboard', major: 1, effect: 'read', inputSchema: { type: 'object' },
    resultSchema: { type: 'object' }, examples: [{ input: {}, result: {} }], errorCodes: [],
    http: { method: 'GET', version: 'v1', path: '/dashboard', projection: ['project'], permission: 'dashboard:read' },
  })
  return mountHttp({
    selected: [operation], validateOperation,
    authorize: (request, route) => request.headers.get('x-fixture') === 'viewer'
      ? { viewer: 'local', project, revision: 'one', operation, permission: route.permission }
      : 'unauthenticated',
    installed: new Map([[operation, { declaration, load: () => (request, scope, route) => dispatchScoped({
      request, scope, route, project, ticket: '42',
      current: () => current() ? { ...scope, ticket: '42' } : null,
      load: () => grant => ({ revision: 'saved', fields: { project: grant.project, hidden: 'private' } }),
    }) }]]),
  })
}

test('installed dashboard readers stay on their own project through collision, retry and stale cleanup', async t => {
  const a = { host: 'local', project: 'A', instance: 'app', generation: 'one' }
  const b = { ...a, project: 'B' }
  const registry = () => ({ grantRevision: 'view', projects: ['A', 'B'], entries: [a, b] })
  const calls = []
  async function listen(row, port, permitted = port) {
    const scope = projectAction({ ...row, action: 'inspect' }, registry, value => value)
    const handle = dashboard(row.project, () => scope.receive(row, () => {}))
    const result = await bindEndpoint(scope, { ...row, address: '127.0.0.1', port }, {
      allow: input => input.project === row.project && input.port === permitted,
      async serve(endpoint, incoming, outgoing) {
        calls.push(endpoint.project)
        const request = new Request(endpoint.origin + incoming.url, { method: incoming.method, headers: incoming.headers })
        const response = await handle(request)
        outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text())
      },
    })
    if (result.kind === 'bound') t.after(result.close)
    return result
  }
  const read = (binding, viewer = 'viewer') => fetch(binding.endpoint.origin + '/api/v1/dashboard', {
    headers: { 'x-fixture': viewer, connection: 'close' }, redirect: 'error', signal: AbortSignal.timeout(3000),
  })
  const first = await listen(a, 0)
  assert.equal(first.kind, 'bound')
  assert.equal(first.endpoint.origin, 'http://127.0.0.1:' + first.endpoint.port)
  const preferred = first.endpoint.port
  assert.deepEqual(await listen(b, preferred), { kind: 'bind-failed', target: b, reason: 'occupied' })
  assert.deepEqual(await listen(b, 0, preferred), { kind: 'bind-failed', target: b, reason: 'denied' })
  assert.deepEqual(calls, [])
  const second = await listen(b, 0)
  assert.equal(second.kind, 'bound')
  assert.notEqual(second.endpoint.port, preferred)
  assert.equal((await read(first, 'anonymous')).status, 401)
  assert.deepEqual(await (await read(first)).json(), { project: 'A', revision: 'saved' })
  assert.deepEqual(await (await read(second)).json(), { project: 'B', revision: 'saved' })
  b.generation = 'two'
  assert.equal((await read(second)).status, 403)
  assert.deepEqual(calls, ['A', 'A', 'B'])
  await second.close()
  const replacement = await listen(b, second.endpoint.port)
  assert.equal(replacement.kind, 'bound')
  assert.equal(replacement.endpoint.generation, 'two')
  await second.close()
  assert.deepEqual(await (await read(replacement)).json(), { project: 'B', revision: 'saved' })
  assert.deepEqual(await (await read(first)).json(), { project: 'A', revision: 'saved' })
})
