import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { dispatchScoped } from '../web-api-host/dispatch.ts'
import { mountHttp } from '../web-api-host/routes.ts'
import { httpTransport, type HttpPort, type HttpTarget } from './http.ts'

const target: HttpTarget = {
  url: 'https://fixture.invalid/api/v1/rework', viewer: 'Ada', project: 'A', revision: 'r1',
  owner: 'group-tickets', operation: 'ticket.rework', major: 1, permission: 'ticket:rework',
}
const input = { ticket: '42', reason: 'Line 1 "quoted"\nLine 2: \\path $(text)' }
const key = 'k7'
const binding = {
  owner: target.owner, id: target.operation, major: 1,
  parseIn(value: unknown) {
    if (!value || typeof value !== 'object' || !('ticket' in value) || typeof value.ticket !== 'string' ||
        !('reason' in value) || typeof value.reason !== 'string') throw TypeError('rework')
    return { ticket: value.ticket, reason: value.reason }
  },
  parseOut(value: unknown, status: number) {
    if (status === 409 && (value === 'stale' || value === 'conflict')) return value
    if (status === 403 && value === 'denied') return value
    if (status !== 200 || !value || typeof value !== 'object' ||
        !('receipt' in value) || typeof value.receipt !== 'string') throw TypeError('reply')
    return { receipt: value.receipt }
  },
}
test('a host method uses its own authenticated session for the request', async () => {
  const port = {
    target, submitted: 0,
    current() { return this.target },
    async request() {
      this.submitted++
      return Response.json({ receipt: 'r1' })
    },
  }
  assert.deepEqual(await httpTransport(binding, port)(input, key), { receipt: 'r1' })
  assert.equal(port.submitted, 1)
})

const uncertain = { status: 'uncertain', key, target }

// Real route selection, declaration validation and dispatch. Local grants and rework owner.
function fixture(revoke?: 'before' | 'after') {
  const { viewer, project, permission, operation, owner, revision, major } = target
  const declaration = {
    owner, operation, major, effect: 'change', inputSchema: { type: 'object' }, resultSchema: { type: 'object' },
    errorCodes: ['stale', 'conflict', 'denied'], examples: [{ input, result: { receipt: 'one' } }],
    http: { method: 'POST', version: 'v1', path: '/rework', permission, projection: ['receipt'] },
  }
  const effects: unknown[] = []
  const serve = mountHttp({
    validateOperation, selected: [operation],
    authorize: () => ({ viewer, project, revision, operation, permission }),
    installed: new Map([[operation, {
      declaration: JSON.stringify(declaration),
      load: () => async (req, scope, route) => {
        const body = await req.json()
        const ticket = body.input.ticket
        let allowed = revoke !== 'before'
        return dispatchScoped({
          request: req, scope, route, project: body.project, ticket, key: body.key,
          current: () => allowed ? { ...scope, ticket } : null,
          load: () => (grant, original) => {
            effects.push({ project: grant.project, key: original, input: body.input })
            if (revoke === 'after') allowed = false
            return { revision: 'r2', fields: { receipt: 'one' } }
          },
        })
      },
    }]]),
  })
  return { effects, serve }
}

test('quoted multiline rework reaches one owner. A lost response cannot move the key after a login and project switch', async () => {
  const { serve, effects } = fixture()
  let active = { ...target }, sent = 0
  const submit = httpTransport(binding, {
    target, current: () => active,
    async request(req) {
      sent++
      assert.equal(req.redirect, 'error')
      const reply = await serve(req)
      assert.equal(reply.status, 200)
      active = { ...target, project: 'B', viewer: 'Bea' }
      throw Error('connection lost')
    },
  })
  assert.deepEqual(await submit(input, key), uncertain)
  assert.deepEqual(effects, [{ project: 'A', key, input }])
  assert.equal(await submit(input, key), 'denied')
  assert.equal(sent, 1)
})

const port = (request: HttpPort['request']): HttpPort => ({ target, current: () => target, request })

test('a grant lost after a keyed edit leaves it uncertain while loss before dispatch denies it', async () => {
  for (const revoke of [undefined, 'before', 'after'] as const) {
    const { serve, effects } = fixture(revoke)
    const statuses: number[] = []
    const submit = httpTransport(binding, port(async req => {
      const reply = await serve(req)
      statuses.push(reply.status)
      return reply
    }))
    assert.equal(await submit(input, key, AbortSignal.abort()), 'cancelledBeforeDispatch')
    assert.deepEqual(statuses, [])
    const result = await submit(input, key)
    assert.deepEqual(statuses, [revoke ? 403 : 200])
    assert.deepEqual(effects, revoke === 'before' ? [] : [{ project: 'A', key, input }])
    assert.deepEqual(result, revoke === 'before' ? 'denied' : revoke === 'after' ? uncertain : { receipt: 'one' })
  }
})

test('denial data can signal uncertainty but cannot supply a receipt, key or destination', async () => {
  const foreign = { receipt: 'private', key: 'other', target: { ...target, project: 'B' } }
  let decoded = 0
  const permissive = { ...binding, parseOut() { decoded++; return foreign } }
  for (const status of [401, 403]) {
    for (const [response, expected] of [
      [new Response('Forbidden', { status }), 'denied'],
      [new Response('{"outcome":"unk', { status, headers: { 'content-type': 'application/json; charset=utf-8' } }), uncertain],
      [Response.json({ error: 'denied', ...foreign }, { status }), 'denied'],
      [Response.json({ outcome: 'unknown', ...foreign }, { status }), uncertain],
    ] as const) {
      let sent = 0
      const submit = httpTransport(permissive, port(async () => { sent++; return response }))
      assert.deepEqual(await submit(input, key), expected)
      assert.equal(sent, 1)
      assert.equal(decoded, 0)
    }
  }
})

test('lost access or a broken stream while reading the denial keeps the original key', async () => {
  for (const failure of ['revoked', 'disconnected']) {
    let current = true
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (failure === 'disconnected') return controller.error(new Error('lost connection'))
        current = false
        controller.enqueue(new TextEncoder().encode('{"error":"denied"}'))
        controller.close()
      },
    }, { highWaterMark: 0 })
    const submit = httpTransport(binding, {
      target, current: () => current ? target : undefined,
      async request() { return new Response(stream, { status: 403 }) },
    })
    assert.deepEqual(await submit(input, key), uncertain)
  }
})

test('a pre-aborted call sends nothing. A denial and a stale refusal are final owner replies', async () => {
  let sent = 0
  const submit = httpTransport(binding, port(async () => {
    sent++
    return sent === 1 ? new Response(null, { status: 403 }) : Response.json('stale', { status: 409 })
  }))
  assert.equal(await submit(input, key, AbortSignal.abort()), 'cancelledBeforeDispatch')
  assert.equal(sent, 0)
  assert.equal(await submit(input, key), 'denied')
  assert.equal(await submit(input, 'k8'), 'stale')
  assert.equal(sent, 2)
})

test('invalid input, a mismatched declaration or an untrusted destination cannot reach the request function', async () => {
  let sent = 0
  const endpoint = port(async () => { sent++; return Response.json({ receipt: 'wrong' }) })
  const submit = httpTransport(binding, endpoint)
  // @ts-expect-error Validate untyped clients too.
  assert.equal(await submit({ ticket: 42 }, key), 'invalidInput')
  assert.equal(await submit(input, ''), 'invalidInput')
  for (const change of [{ id: 'other' }, { owner: 'other' }]) {
    assert.equal(await httpTransport({ ...binding, ...change }, endpoint)(input, key), 'undeclaredOperation')
  }
  assert.equal(await httpTransport({ ...binding, major: 2 }, endpoint)(input, key), 'unsupportedMajor')
  assert.equal(await httpTransport(Object.create(binding), endpoint)(input, key), 'undeclaredOperation')
  const changed = { ...binding }
  const swapped = httpTransport(changed, { ...endpoint, current() { changed.owner = 'other'; return target } })
  assert.equal(await swapped(input, key), 'denied')
  for (const url of ['file:///tmp/target', 'https://user:pw@fixture.invalid/op', target.url + '?token=secret', 'not a URL']) {
    const wrong = { ...target, url }
    assert.equal(await httpTransport(binding, { ...endpoint, target: wrong, current: () => wrong })(input, key), 'denied')
  }
  assert.equal(sent, 0)
})

test('a current send grant must match the original user, operation, target and authorization revision', async () => {
  let sent = 0
  for (const change of [
    { owner: 'elsewhere' }, { viewer: 'Bea' }, { revision: 'r2' }, { project: 'B' },
    { url: target.url + '/other' }, { operation: 'other.action' }, { major: 2 }, { permission: 'view' },
  ]) {
    const active = { ...target }
    const api = { ...port(async () => { sent++; return Response.json({}) }), current: () => active }
    const submit = httpTransport({
      ...binding, parseIn(value) { Object.assign(active, change); return binding.parseIn(value) },
    }, api)
    assert.equal(await submit(input, key), 'denied')
  }
  assert.equal(sent, 0)
})

test('never return a late receipt after a grant change, including a change in the reply decoder', async () => {
  for (const phase of ['request', 'decode']) {
    let allowed = true, decodes = 0
    const submit = httpTransport({
      ...binding,
      parseOut(value, status) {
        decodes++
        allowed = false
        return binding.parseOut(value, status)
      },
    }, {
      target,
      current: purpose => purpose === 'send' || allowed ? target : undefined,
      async request() {
        if (phase === 'request') allowed = false
        return Response.json({ receipt: 'private' })
      },
    })
    assert.deepEqual(await submit(input, key), uncertain)
    assert.equal(decodes, phase === 'request' ? 0 : 1)
  }
})

test('the saved target excludes unrelated secrets and detects changes to the endpoint itself', async () => {
  const original = { ...target, token: 'private' }
  const submit = httpTransport(binding, {
    target: original, current: () => target,
    async request() { original.project = 'B'; return Response.json({ receipt: 'wrong' }) },
  })
  assert.deepEqual(await submit(input, key), uncertain)
})

test('redirects and ambiguous service failures cannot settle a key', async () => {
  for (const response of [
    Response.error(), new Response(null, { status: 408 }),
    Response.redirect('https://elsewhere.invalid', 307), Response.json({ receipt: 'bad' }, { status: 502 }),
  ]) assert.deepEqual(await httpTransport(binding, port(async () => response))(input, key), uncertain)
})

test('abort reaches the injected request and unblocks the caller even if the transport ignores it', async () => {
  const pending = Promise.withResolvers<Response>()
  const controller = new AbortController()
  let received: AbortSignal | undefined
  const submit = httpTransport(binding, port(async req => {
    received = req.signal
    return pending.promise
  }))
  const result = submit(input, key, controller.signal)
  controller.abort()
  assert.ok(received?.aborted)
  const early = await Promise.race([result, new Promise(resolve => setImmediate(resolve))])
  pending.resolve(Response.json({ receipt: 'late' }))
  assert.deepEqual(early, uncertain)
})

test('48 keyed calls distinguish a proven non-send from a possible effect and keep malformed answers unresolved', async () => {
  let checked = 0
  for (const valid of [false, true]) for (const cancel of ['never', 'before', 'after']) {
    for (const sent of [false, true]) for (const reply of ['result', 'refusal', 'lost', 'malformed']) {
      const controller = new AbortController()
      let calls = 0
      const submit = httpTransport(binding, port(async () => {
        calls++
        if (!sent) return 'notSent'
        if (cancel === 'after') controller.abort()
        if (reply === 'lost') throw Error('disconnected')
        if (reply === 'malformed') return Response.json({ token: 'private' })
        if (reply === 'refusal') return Response.json('conflict', { status: 409 })
        return Response.json({ receipt: 'one' })
      }))
      if (cancel === 'before') controller.abort()
      const answer = await submit(input, valid ? key : '', controller.signal)
      assert.equal(calls, valid && cancel !== 'before' ? 1 : 0)
      const expected = !valid ? 'invalidInput' : cancel === 'before' ? 'cancelledBeforeDispatch' :
        !sent ? 'notSent' : cancel === 'after' || reply === 'lost' ? uncertain :
        reply === 'refusal' ? 'conflict' : reply === 'malformed' ? { ...uncertain, status: 'invalidReply' } : { receipt: 'one' }
      assert.deepEqual(answer, expected)
      checked++
    }
  }
  assert.equal(checked, 48)
})
