import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { mountHttp, type HttpOperation, type HttpScope } from './routes.ts'

const operation = 'usage.ticket'
const http = { method: 'GET', version: 'v1', path: '/42/usage', permission: 'usage:read', projection: ['totals'] }
const usage = { owner: 'group-usage', operation, major: 1, effect: 'read', inputSchema: { type: 'object' },
  resultSchema: { type: 'object' }, errorCodes: [], examples: [{ input: {}, result: {} }], http }
const transcript = { owner: 'conversations', operation: 'conversation.history', major: 1, effect: 'read',
  inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: [], examples: [{ input: {}, result: {} }],
  cli: { path: ['conversation', 'history'], options: {}, help: 'Read history', example: 'aiur conversation history',
    entryRef: 'conversations/history' } }
const scope: HttpScope = { viewer: 'Ada', project: 'A', revision: 'r1', operation, permission: 'usage:read' }
const get = (path = '/api/v1/42/usage', method = 'GET') => new Request('https://fixture.invalid' + path, { method })

function fixture() {
  const calls: string[] = []
  const installed = new Map<string, HttpOperation>([
    [operation, { declaration: JSON.stringify(usage), load: async () => {
      calls.push('load usage')
      const { usage } = await import('../group-usage/ticket.ts')
      return (request, grant, route) => {
        calls.push('read usage')
        assert.equal(request.method, route.method)
        const result = usage.ticket({ owner: 'team', repository: 'repo', identifier: '42', snapshot: 's1' }, {
          resolve: () => ({ id: 'A', index: new Map([['42', 'ticket-A']]), compacted: false,
            cells: new Map([['ticket-A', { input: 120, output: 30, gaps: [] }]]) }),
          permits: (project, permission) => grant.project === project && grant.permission === permission,
        })
        assert.ok(typeof result === 'object')
        return Response.json({ totals: result.totals })
      }
    } }],
    [transcript.operation, { declaration: JSON.stringify(transcript), load: () => {
      calls.push('load transcript')
      throw Error('unselected reader')
    } }],
  ])
  const host = { selected: [operation], installed, validateOperation, authorize: async () => {
    calls.push('authorize')
    return scope
  } }
  return { host, installed, calls }
}

test('only the selected v1 GET can import the usage reader', async () => {
  const { host, calls } = fixture()
  assert.deepEqual(validateOperation(transcript), { id: transcript.operation, major: 1, cliPath: ['conversation', 'history'] })
  const serve = mountHttp(host)
  assert.deepEqual(calls, [])
  for (const request of [get('/api/v1/42/transcript'), get(undefined, 'POST'), get('/api/v2/42/usage')]) {
    assert.equal((await serve(request)).status, 404)
    assert.deepEqual(calls, [])
  }
  const response = await serve(get())
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { totals: { tokens: { input: 120, output: 30 } } })
  assert.deepEqual(calls, ['authorize', 'load usage', 'read usage'])
})

test('duplicates fail before import and leave an existing mount usable', async () => {
  const { host, installed, calls } = fixture()
  const serve = mountHttp(host)
  assert.throws(() => mountHttp({ ...host, selected: [operation, operation] }), /duplicate/)
  const other = { ...usage, owner: 'rival', operation: 'other.read' }
  installed.set(other.operation, { declaration: JSON.stringify(other), load: () => assert.fail('duplicate imported') })
  assert.throws(() => mountHttp({ ...host, selected: [operation, other.operation] }), /duplicate/)
  assert.deepEqual(calls, [])
  assert.equal((await serve(get())).status, 200)
})

test('host authentication is mandatory for the selected operation and permission', async () => {
  const { host, calls } = fixture()
  const fake = new Request('https://fixture.invalid/api/v1/42/usage?viewer=Ada&permission=usage:read',
    { headers: { 'X-Viewer': 'Ada', 'X-Project': 'A' } })
  const results = ['unauthenticated', 'denied', { ...scope, operation: transcript.operation },
    { ...scope, permission: 'other:read' }, { ...scope, viewer: '' }, { ...scope, project: ' ' },
    { ...scope, revision: '' }, {}, true, null, undefined] as const
  for (const result of results) {
    const serve = mountHttp({ ...host, authorize: async () => result as HttpScope })
    const response = await serve(fake)
    assert.equal(response.status, result === 'unauthenticated' ? 401 : 403)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(await response.text(), '')
  }
  assert.deepEqual(calls, [])
})

test('only selected inert JSON metadata reaches the BO-04 validator during composition', async () => {
  const { installed, host, calls } = fixture()
  let touched = 0
  installed.set('unused.read', {
    get declaration(): string { touched++; throw Error('unrelated metadata') },
    get load(): HttpOperation['load'] { touched++; throw Error('unrelated import') },
  })
  const checked: unknown[] = []
  const serve = mountHttp({ ...host, validateOperation: (data, selected) => {
    checked.push(data)
    return validateOperation(data, selected)
  } })
  assert.deepEqual(checked, [usage])
  assert.equal((await serve(get('/api/v1/unused'))).status, 404)
  assert.throws(() => mountHttp({ ...host, selected: ['unused.read'] }), /invalid installation/)
  assert.throws(() => mountHttp({ ...host, selected: [transcript.operation] }), /missing HTTP binding/)
  assert.throws(() => mountHttp({ ...host, selected: ['absent.read'] }), /missing operation/)
  const accessor = Object.defineProperty([operation], '0', { get() { touched++; return operation } })
  assert.throws(() => mountHttp({ ...host, selected: accessor }), /invalid selection/)
  assert.equal(touched, 0)
  assert.deepEqual(calls, [])
})

test('invalid operations, ambiguous paths, implicit permissions and unsafe GETs fail at mount', () => {
  const { host, installed, calls } = fixture()
  for (const patch of [{ owner: '' }, { operation: 'renamed.read' }, { major: 2 }, { effect: 'change' },
    { inputSchema: { type: 'number' } }, { resultSchema: null }, { examples: [] },
    { examples: [{ input: {}, result: {}, error: 'missing' }] }, { errorCodes: ['same', 'same'] }]) {
    installed.set(operation, { ...installed.get(operation)!, declaration: JSON.stringify({ ...usage, ...patch }) })
    assert.throws(() => mountHttp(host), TypeError, JSON.stringify(patch))
  }
  const invalid = [
    { method: '' }, { method: '*' }, { method: 'get' }, { method: 'GET ' }, { method: 'TRACE' },
    { version: 1 }, { version: 'v2' }, { version: undefined }, { permission: '' }, { permission: null },
    { projection: [] }, { projection: ['*'] }, { projection: ['name', 'name'] }, { projection: [null] },
    ...['', '/', 'usage', '/usage/', '//usage', '/a//usage', '/./usage', '/../usage', '/x/../usage', '/u%73age',
      '/usage?', '/usage#x', '/usage\n', '/usage/*', '/:id/usage', '/a\\b', '/foo bar'].map(path => ({ path })),
  ]
  for (const patch of invalid) {
    const declaration = JSON.stringify({ ...usage, http: { ...http, ...patch } })
    installed.set(operation, { ...installed.get(operation)!, declaration })
    assert.throws(() => mountHttp(host), TypeError, JSON.stringify(patch))
  }
  assert.throws(() => mountHttp({ ...host, validateOperation: undefined } as never), TypeError)
  assert.throws(() => mountHttp({ ...host, authorize: undefined } as never), TypeError)
  assert.deepEqual(calls, [])
})

test('separately declared methods share one path without granting an implicit HEAD, OPTIONS or override', async () => {
  const { installed, host, calls } = fixture()
  const update = { ...usage, operation: 'usage.change', effect: 'change',
    http: { ...http, method: 'POST', permission: 'usage:change' } }
  installed.set(update.operation, { declaration: JSON.stringify(update), load: () => {
    calls.push('load change')
    return (request, grant, route) => {
      calls.push('change')
      assert.equal(route.owner, 'group-usage')
      assert.equal(route.major, 1)
      assert.equal(grant.permission, 'usage:change')
      return new Response(request.body, { status: 409, headers: { 'X-Revision': '0093' } })
    }
  } })
  const serve = mountHttp({ ...host, selected: [operation, update.operation],
    authorize: (_, route) => ({ ...scope, operation: route.operation, permission: route.permission }) })
  for (const method of ['HEAD', 'OPTIONS', 'DELETE']) assert.equal((await serve(get(undefined, method))).status, 404)
  assert.deepEqual(calls, [])
  const query = new Request(get().url + '?method=POST&operation=usage.change', { headers: { 'X-HTTP-Method-Override': 'POST' } })
  assert.equal((await serve(query)).status, 200)
  assert.deepEqual(calls, ['load usage', 'read usage'])
  const response = await serve(new Request(get().url, { method: 'POST', body: 'opaque-key' }))
  assert.equal(response.status, 409)
  assert.equal(response.headers.get('X-Revision'), '0093')
  assert.equal(await response.text(), 'opaque-key')
  assert.deepEqual(calls, ['load usage', 'read usage', 'load change', 'change'])
})

test('a malformed grant cannot supply viewer identity through a prototype or executable getter', async () => {
  const { host, calls } = fixture()
  let reads = 0
  const inherited = Object.create(scope)
  const accessor = { ...scope, get viewer() { reads++; return 'Ada' } }
  for (const result of [inherited, accessor]) {
    const serve = mountHttp({ ...host, authorize: async () => result })
    assert.equal((await serve(get())).status, 403)
  }
  assert.equal(reads, 0)
  assert.deepEqual(calls, [])
})

test('a partial upgrade before or during authorization cannot transfer a route to a replacement owner', async () => {
  for (const when of ['before', 'during']) {
    const { host, installed, calls } = fixture()
    const replace = () => installed.set(operation, { declaration: JSON.stringify({ ...usage, major: 2 }),
      load: () => { calls.push('replacement'); throw Error('wrong owner') } })
    const serve = mountHttp({ ...host, authorize: async () => {
      calls.push('authorize')
      replace()
      return scope
    } })
    if (when === 'before') replace()
    assert.equal((await serve(get())).status, 404)
    assert.deepEqual(calls, when === 'before' ? [] : ['authorize'])
  }
})

test('removing the selected package while loading prevents invocation', async () => {
  const { host, installed, calls } = fixture()
  installed.set(operation, { declaration: JSON.stringify(usage), load: async () => {
    calls.push('load')
    installed.delete(operation)
    return () => { calls.push('read'); return Response.json({ private: 1 }) }
  } })
  const serve = mountHttp(host)
  assert.equal((await serve(get())).status, 404)
  assert.equal((await serve(get())).status, 404)
  assert.deepEqual(calls, ['authorize', 'load'])
})

test('the installation cannot change in place or gain routes by changing the original selection', async () => {
  const { host, installed, calls } = fixture()
  const entry = { ...installed.get(operation)! }
  installed.set(operation, entry)
  const serve = mountHttp(host)
  host.selected.push(transcript.operation)
  assert.equal((await serve(get('/api/v1/42/transcript'))).status, 404)
  entry.declaration = JSON.stringify({ ...usage, owner: 'replacement' })
  assert.equal((await serve(get())).status, 404)
  entry.declaration = JSON.stringify(usage)
  entry.load = () => { calls.push('replacement'); throw Error('changed loader') }
  assert.equal((await serve(get())).status, 404)
  assert.deepEqual(calls, [])
})

test('authentication is checked again on each call and exceptions reveal no private details', async () => {
  const { installed, host, calls } = fixture()
  let current = true
  const serve = mountHttp({ ...host, authorize: () => current ? scope : 'denied' })
  assert.equal((await serve(get())).status, 200)
  current = false
  assert.equal((await serve(get())).status, 403)
  assert.deepEqual(calls, ['load usage', 'read usage'])
  const fail = (): never => { throw Error('private host details') }
  const denied = await mountHttp({ ...host, authorize: fail })(get())
  assert.equal(denied.status, 403)
  assert.equal(await denied.text(), '')
  for (const load of [fail, () => fail]) {
    installed.set(operation, { declaration: JSON.stringify(usage), load })
    const response = await mountHttp(host)(get())
    assert.equal(response.status, 502)
    assert.equal(await response.text(), '')
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
})

test('abort signals reach the selected handler and stop admission while a lookup is pending', async () => {
  for (const stage of ['before', 'authorize', 'load', 'handle']) {
    const { host, installed, calls } = fixture()
    const controller = new AbortController()
    const request = new Request(get(), { signal: controller.signal })
    const reason = new Error('cancelled')
    const at = (step: string) => {
      calls.push(step)
      if (stage === step) controller.abort(reason)
    }
    installed.set(operation, { declaration: JSON.stringify(usage), load: async () => {
      at('load')
      return received => {
        assert.equal(received.signal, request.signal)
        at('handle')
        received.signal.throwIfAborted()
        return Response.json({})
      }
    } })
    const serve = mountHttp({ ...host, authorize: async () => { at('authorize'); return scope } })
    at('before')
    await assert.rejects(serve(request), error => error === reason)
    const steps = ['before', 'authorize', 'load', 'handle']
    assert.deepEqual(calls, steps.slice(0, steps.indexOf(stage) + 1))
  }
})

test('only one of 108 method, version and literal path combinations reaches the reader', async () => {
  const { host, calls } = fixture()
  const serve = mountHttp(host)
  let checked = 0, admitted = 0
  const paths = ['/42/usage', '/42/transcript', '/42/usage/', '/42/Usage', '/42/%75sage', '/42//usage']
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS', 'DELETE']) {
    for (const version of ['v1', 'v2', 'v01']) for (const path of paths) {
      const input = '/api/' + version + path
      const allowed = method === 'GET' && input === '/api/v1/42/usage'
      const response = await serve(get(input + '?operation=usage.ticket&version=v1', method))
      assert.equal(response.status, allowed ? 200 : 404, method + ' ' + input)
      if (allowed) admitted++
      else assert.equal(await response.text(), '')
      checked++
    }
  }
  assert.deepEqual([checked, admitted], [108, 1])
  assert.deepEqual(calls, ['authorize', 'load usage', 'read usage'])
})
