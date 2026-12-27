import assert from 'node:assert/strict'
import test from 'node:test'
import { usage } from '../group-usage/ticket.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { dispatchScoped } from './dispatch.ts'
import { mountHttp, type HttpOperation, type HttpRoute, type HttpScope } from './routes.ts'

const http = { method: 'GET', path: '/42/usage', permission: 'usage:read', projection: ['totals'], version: 'v1' }
const operation = { owner: 'group-usage', operation: 'usage.ticket', effect: 'read', major: 1 }
const route = { ...operation, ...http }
const declaration = JSON.stringify({ ...operation, http, inputSchema: { type: 'object' }, resultSchema: { type: 'object' },
  errorCodes: [], examples: [{ input: {}, result: {} }] })
const scope: HttpScope = { viewer: 'Ada', project: 'A', operation: route.operation, permission: http.permission, revision: 'g1' }
const grant = { ...scope, ticket: '42' }
const req = (query = '') => new Request('https://fixture.invalid/api/v1/42/usage' + query)

test('mounted ticket 42 uses the host identity and projects the real usage reader only for project A', async () => {
  const effects: string[] = []
  const direct = () => usage.ticket({ owner: 'team', repository: 'repo', identifier: '42', snapshot: 's7' }, {
    resolve: () => ({ id: 'A', index: new Map([['42', 'A/42']]), compacted: false,
      cells: new Map([['A/42', { input: 120, output: 30, gaps: [] }]]) }),
    permits: (project, action) => project === 'A' && action === 'usage:read',
  })
  const entry: HttpOperation = {
    declaration,
    load: () => (request, scope, route) => dispatchScoped({
      request, scope, route, project: new URL(request.url).searchParams.get('repo')!, ticket: '42',
      current: () => grant,
      async load() {
        effects.push('load')
        return (bound, key, signal) => {
          effects.push(bound.viewer, bound.project, bound.ticket)
          assert.equal(signal, request.signal)
          assert.equal(key, undefined)
          const result = direct()
          assert.ok(typeof result === 'object')
          return { revision: 's7', fields: { ...result, note: 'private note' } }
        }
      },
    }),
  }
  const serve = mountHttp({ selected: [route.operation], installed: new Map([[route.operation, entry]]),
    validateOperation, authorize: () => scope })
  const denied = await serve(req('?repo=B&viewer=owner&permission=admin'))
  assert.equal(denied.status, 403)
  assert.equal(await denied.text(), '')
  assert.equal(denied.headers.get('cache-control'), 'no-store')
  assert.deepEqual(effects, [])

  const result = direct()
  assert.ok(typeof result === 'object')
  const response = await serve(req('?repo=A&viewer=owner&permission=admin&projection=note'))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { totals: result.totals, revision: 's7' })
  assert.deepEqual(effects, ['load', 'Ada', 'A', '42'])
})

const change: HttpRoute = { ...route, method: 'POST', effect: 'change', operation: 'ticket.pause',
  path: '/42/pause', permission: 'ticket:pause', projection: ['count'] }
const edit = { ...grant, operation: change.operation, permission: change.permission }
const post = () => new Request('https://fixture.invalid/api/v1/42/pause', { method: 'POST' })
const read = { request: req(), route, scope, project: 'A', ticket: '42' }
const write = { request: post(), route: change, scope: edit, project: 'A', ticket: '42', key: 'op-01' }

test('a grant must still cover the ticket after both the mount import and the owner import', async () => {
  for (const step of ['mount', 'owner']) {
    const calls: string[] = []
    let live = true
    const entry: HttpOperation = { declaration, async load() {
      calls.push('mount')
      if (step === 'mount') live = false
      return (request, scope, route) => dispatchScoped({
        request, scope, route, project: 'A', ticket: '42', current: () => live ? grant : null,
        async load() {
          calls.push('owner')
          live = false
          return () => {
            calls.push('read')
            return { revision: 'r1', fields: { totals: 7 } }
          }
        },
      })
    } }
    const serve = mountHttp({ selected: [route.operation], installed: new Map([[route.operation, entry]]),
      validateOperation, authorize: () => scope })
    const response = await serve(req())
    assert.equal(response.status, 403)
    assert.equal(await response.text(), '')
    assert.deepEqual(calls, step === 'mount' ? ['mount'] : ['mount', 'owner'])
  }
})

test('a delayed A/42 reply becomes invisible after revocation while a new viewer can still read B/42', async () => {
  const waiting = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let live = true
  const pending = dispatchScoped({
    ...read, current: () => live ? grant : null,
    load: () => async () => {
      waiting.resolve()
      await release.promise
      return { revision: 'a7', fields: { totals: 71, note: 'private' } }
    },
  })
  await waiting.promise
  live = false
  const other = { ...grant, viewer: 'Bo', project: 'B' }
  const fresh = await dispatchScoped({
    ...read, request: req(), scope: other, project: 'B', current: () => other,
    load: () => () => ({ revision: 'b3', fields: { totals: 10 } }),
  })
  release.resolve()
  const late = await pending
  assert.equal(late.status, 403)
  assert.equal(late.headers.get('cache-control'), 'no-store')
  assert.equal(await late.text(), '')
  assert.equal(fresh.status, 200)
  assert.deepEqual(await fresh.json(), { revision: 'b3', totals: 10 })
})

test('a mutation needs an original key and forwards stale without losing the owner revision', async () => {
  const attempts: unknown[] = []
  const run = (key?: string) => dispatchScoped({
    ...write, key, current: () => edit,
    load: () => (received, original) => {
      attempts.push([received, original])
      return { status: 409, error: 'stale', revision: 'r7', note: 'private' }
    },
  })
  for (const key of [undefined, '', '  ']) assert.equal((await run(key)).status, 400)
  assert.deepEqual(attempts, [])
  const reply = await run('001')
  assert.equal(reply.status, 409)
  assert.equal(reply.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await reply.json(), { error: 'stale', revision: 'r7', key: '001' })
  assert.deepEqual(attempts, [[edit, '001']])
})

test('a failed import cannot claim an uncertain write, but a lost reply must preserve the original key', async () => {
  for (const step of ['load', 'invoke', 'lost', 'revoke']) {
    let active = true
    let calls = 0
    const args = {
      ...write, current: () => active ? edit : null,
      async load() {
        if (step === 'load') throw Error('private module name')
        return async () => {
          calls++
          args.key = 'replacement'
          if (step === 'invoke') throw Error('private owner message')
          if (step === 'lost') return undefined
          active = false
          return { revision: 'r8', fields: { count: 71 } }
        }
      },
    }
    const response = await dispatchScoped(args)
    assert.equal(response.status, step === 'revoke' ? 403 : 502)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), step === 'load' ? { error: 'owner unavailable' } :
      { key: 'op-01', outcome: 'unknown' })
    assert.equal(calls, step === 'load' ? 0 : 1)
  }
})

test('49 initial grants by 49 final grants bind both reads and edits to the exact viewer and purpose', async () => {
  const variants: (typeof grant | null)[] = []
  for (const viewer of ['Ada', 'Bo']) for (const project of ['A', 'B']) for (const ticket of ['42', '43']) {
    for (const purpose of [grant, { ...grant, operation: 'activity.read', permission: 'activity:read' }, edit]) {
      for (const revision of ['g1', 'g2']) variants.push({ ...purpose, viewer, project, ticket, revision })
    }
  }
  variants.push(null)
  let checked = 0, dispatched = 0
  for (const editing of [false, true]) {
    const args = editing ? write : read
    for (const [i, initial] of variants.entries()) for (const [j, final] of variants.entries()) {
      const calls: unknown[] = []
      const snapshot = { ...args.scope, revision: initial?.revision ?? 'g1' }
      const response = await dispatchScoped({
        ...args, scope: snapshot, current: () => calls.length ? final : initial,
        load: () => (bound, key) => {
          calls.push([bound, key])
          return { revision: 'r3', fields: { totals: 7, count: 8, private: 9 } }
        },
      })
      const allowed = editing ? i === 4 || i === 5 : i === 0 || i === 1
      assert.deepEqual(calls, allowed ? [[initial, editing ? 'op-01' : undefined]] : [])
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.status, allowed && i === j ? 200 : 403)
      if (allowed && i === j) {
        assert.deepEqual(await response.json(), editing ? { count: 8, revision: 'r3', key: 'op-01' } :
          { totals: 7, revision: 'r3' })
      } else if (allowed && editing) {
        assert.deepEqual(await response.json(), { key: 'op-01', outcome: 'unknown' })
      } else assert.equal(await response.text(), '')
      checked++
      dispatched += calls.length
    }
  }
  assert.deepEqual([checked, dispatched], [4802, 196])
})

test('an untrusted grant cannot gain scope through a getter, inherited field, or the wrong purpose', async () => {
  let attempts = 0
  const get = { ...grant, get project() { attempts++; return 'A' } }
  for (const current of [() => get, () => Object.create(grant), () => ({ ...grant, permission: 'other' }),
    () => ({ ...grant, operation: 'other.read' }), () => null, () => { throw Error('private detail') }]) {
    const result = await dispatchScoped({
      ...read, current,
      load() {
        attempts++
        throw Error('not permitted')
      },
    })
    assert.equal(result.status, 403)
    assert.equal(await result.text(), '')
  }
  assert.equal(attempts, 0)
})

test('an owner exception hides diagnostics and an accidental serialization hook cannot override projection', async () => {
  const attempts: string[] = []
  const fields = {
    count: 7,
    toJSON() {
      attempts.push('hook')
      return { note: 'private note' }
    },
    get note() {
      attempts.push('note')
      return 'private note'
    },
  }
  for (const broken of [true, false]) {
    const reply = await dispatchScoped({
      ...read, route: { ...route, projection: ['count', 'toJSON'] }, current: () => grant,
      load: () => () => {
        if (broken) throw new Error('private note')
        return { revision: 'r7', fields }
      },
    })
    assert.equal(reply.status, 502)
    assert.deepEqual(await reply.json(), { error: 'owner unavailable' })
  }
  assert.deepEqual(attempts, [])
})

test('the final scope check follows serialization and conceals even a prepared owner error', async () => {
  for (const error of [true, false]) {
    let live = true
    const reply = await dispatchScoped({
      ...read, current: () => live ? grant : null,
      load: () => () => {
        if (error) {
          live = false
          return { error: 'stale', status: 409, revision: 'r7' }
        }
        const totals = {
          get value() {
            live = false
            return 700
          },
        }
        return { revision: 's7', fields: { totals } }
      },
    })
    assert.equal(reply.status, 403)
    assert.equal(await reply.text(), '')
  }
})

test('aborting an import prevents dispatch, aborting a possible edit loses only the response', async () => {
  for (const step of ['import', 'effect']) {
    const controller = new AbortController()
    const request = new Request(post(), { signal: controller.signal })
    let calls = 0
    const response = dispatchScoped({
      ...write, request, current: () => edit,
      async load() {
        if (step === 'import') controller.abort()
        return () => {
          calls++
          controller.abort()
          return { revision: 'r2', fields: { count: 4 } }
        }
      },
    })
    if (step === 'import') {
      await assert.rejects(response, { name: 'AbortError' })
      assert.equal(calls, 0)
    } else {
      const result = await response
      assert.equal(calls, 1)
      assert.equal(result.status, 502)
      assert.deepEqual(await result.json(), { key: 'op-01', outcome: 'unknown' })
    }
  }
})
