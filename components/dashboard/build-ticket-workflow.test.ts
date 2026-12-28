import assert from 'node:assert/strict'
import test from 'node:test'
import { gateReviewOperations, type GateReviewHost } from '../group-workflow/review-http.ts'
import { request, type Project } from '../request/request-service/open.ts'
import { request as commands } from '../request/request-service/respond.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { mountHttp } from '../web-api-host/routes.ts'
import { ticketWorkflow, type TicketWorkflowHost, type WorkflowTarget } from './src/build-ticket-workflow.ts'

function fixture() {
  const life = new AbortController()
  const slot = {
    key: { project: 'demo', repository: 'repo', ticket: '7', generation: 'open-1' },
    viewer: { actor: 'Ada', account: 'A', grant: 'private', grantRevision: 'access-1', instance: 'west' },
    revision: 3, attempt: 'one', current: () => true, signal: life.signal,
  }
  const target: WorkflowTarget = {
    key: { ...slot.key }, viewer: { ...slot.viewer }, revision: slot.revision, attempt: slot.attempt,
    ticket: 'repo/7', run: 'build/1', definition: 'layout', version: 12,
  }
  const calls = { reads: 0, authorized: true, selection: target as WorkflowTarget | null }
  const store: Project = { history: new Map(), notifications: new Map(), receipts: new Map(), gaps: [] }
  const requests: GateReviewHost['requests'] = {
    project: 'demo', transact: (_, apply) => apply(store, 'Ada', 1),
  }
  function ask(revision = 1) {
    const opened = request.open(requests, {
      request_id: 'mock', revision, key: 'open-' + revision, question: 'Private preview',
      options: ['approve', 'revise'], evidenceHash: 'private-image-' + revision, blocking: true,
      requiredEffect: { step: 'design', reason: 'approval' }, responder: { user: 'Ada' },
    })
    assert.equal(typeof opened, 'object')
  }
  ask()
  function decide(choice: string) {
    const command = commands.respond({ transact: (_, apply) => apply(store, { kind: 'user', id: 'Ada' }) },
      { request_id: 'mock', revision: 1, key: 'answer', choice })
    assert.equal(typeof command, 'object')
  }

  const gate = {
    step: 'design', ref: 'opaque-link',
    review: { request_id: 'mock', revision: 1, evidenceHash: 'private-image-1', reviewer: 'Ada',
      approvingChoice: 'approve', changesChoices: ['revise'] },
  }
  const installed = gateReviewOperations(scope => ({
    requests,
    current: () => ({
      ...scope, ticket: target.ticket, run: target.run, definition: target.definition, version: target.version,
      gates: [gate, { step: 'test', ref: 'unlinked' }],
    }),
  }))
  const handle = mountHttp({
    selected: ['workflow.progress'], installed, validateOperation,
    authorize: (_, route) => calls.authorized ? { project: 'demo', viewer: 'Ada', revision: 'access-1',
      operation: route.operation, permission: route.permission } : 'denied',
  })
  const host: TicketWorkflowHost = {
    link: () => calls.selection,
    async read(target, signal) {
      calls.reads++
      const query = new URLSearchParams({ ticket: target.ticket, run: target.run })
      const request = new Request('https://fixture.invalid/api/v1/workflow/progress?' + query, { signal })
      return { target, response: await handle(request) }
    },
  }
  return { host, slot, target, life, calls, decide, ask, store }
}

test('an explicit read uses the real Workflow snapshot, never a submission or an automatic fetch', async () => {
  for (const choice of ['pending', 'approve', 'revise', 'replaced']) {
    const { host, slot, calls, decide, ask, store } = fixture()
    if (choice !== 'pending') decide(choice === 'revise' ? 'revise' : 'approve')
    if (choice === 'replaced') ask(2)
    const saved = structuredClone(store)
    const client = ticketWorkflow(host, slot)!
    assert.ok(client.current())
    assert.equal(client.reference('design'), null)
    assert.equal(calls.reads, 0)
    const snapshot = await client.read()
    assert.ok(typeof snapshot === 'object')
    const verdict = choice === 'pending' ? 'pending' : choice === 'approve' ? 'approved' : 'needs_changes'
    const card = { request_id: 'mock', revision: 1 }
    assert.deepEqual(snapshot, { revision: '12', gates: [
      { step: 'design', review: choice === 'replaced' ? 'unavailable' : { ...card, verdict } },
      { step: 'test', review: 'unavailable' },
    ] })
    assert.deepEqual(client.reference('design', snapshot), choice === 'replaced' ? null : { step: 'design', ...card })
    assert.equal(client.reference('test'), null)
    assert.equal(calls.reads, 1)
    assert.deepEqual(store, saved)
  }
})

test('a wrong ticket incarnation, scope, run, definition or response version never binds', async () => {
  const { target } = fixture()
  for (const change of [
    { ticket: 'other/7' }, { key: { ...target.key, project: 'other' } }, { key: { ...target.key, generation: 'reopened' } },
    { viewer: { ...target.viewer, account: 'another' } }, { viewer: { ...target.viewer, grantRevision: 'new' } },
    { run: 'build/2' }, { definition: 'other' }, { version: 13 }, { attempt: 'two' }, { revision: 4 },
  ]) {
    const { host, slot } = fixture()
    const real = host.read
    host.read = async (selected, signal) => ({ ...await real(selected, signal), target: { ...target, ...change } })
    const client = ticketWorkflow(host, slot)!
    assert.equal(await client.read(), 'stale')
    assert.equal(client.reference('design'), null)
  }
  const { host, slot, calls } = fixture()
  calls.selection = null
  assert.equal(ticketWorkflow(host, slot), null)
  calls.selection = { ...target, key: { ...target.key, repository: 'other' } }
  assert.equal(ticketWorkflow(host, slot), null)
  assert.equal(calls.reads, 0)
})

test('a superseded click and a changed current grant cannot use the previous review', async () => {
  const { host, slot, calls, target } = fixture()
  const client = ticketWorkflow(host, slot)!
  const first = await client.read()
  assert.ok(typeof first === 'object')
  const refreshing = client.read()
  assert.equal(client.reference('design', first), null)
  const second = await refreshing
  assert.ok(typeof second === 'object')
  assert.ok(client.reference('design', second))
  assert.equal(client.reference('design', first), null)
  calls.selection = { ...target, definition: 'other' }
  assert.equal(client.reference('design'), null)
  calls.selection = target
  assert.equal(client.current(), false)
  assert.equal(await client.read(), 'stale')
  assert.equal(calls.reads, 2)
})

test('overlap and closing a ticket cancel even a reader that ignores abort', async () => {
  const { slot, host, life } = fixture()
  const read = host.read
  const first = Promise.withResolvers<void>()
  let count = 0
  host.read = async (target, signal) => {
    if (++count !== 2) await first.promise
    return read(target, signal)
  }
  const client = ticketWorkflow(host, slot)!
  const earlier = client.read()
  assert.ok(typeof await client.read() === 'object')
  assert.equal(await earlier, 'stale')
  assert.ok(client.reference('design'))
  const last = client.read()
  life.abort()
  assert.equal(await last, 'stale')
  first.resolve()
  assert.equal(client.reference('design'), null)
})

test('revocation during decoding, denial, stale versions and malformed gates drop prior decisions', async () => {
  const sample = { step: 'design', review: { request_id: 'mock', revision: 1, verdict: 'approved' } }
  for (const [body, status, expected] of [
    [{ revision: '11', gates: [sample] }, 200, 'stale'],
    [{ revision: '12', gates: [sample, sample] }, 200, 'unavailable'],
    [{ revision: '12', gates: [{ ...sample, review: { ...sample.review, revision: 0 } }] }, 200, 'unavailable'],
    [{ revision: '12', gates: [{ ...sample, review: { ...sample.review, verdict: 'approve' } }] }, 200, 'unavailable'],
    [{ revision: '12', gates: [sample] }, 409, 'stale'],
    [{ revision: '12', gates: [sample] }, 403, 'forbidden'],
    [{ revision: '12', gates: [sample] }, 500, 'unavailable'],
  ] as const) {
    const { host, slot } = fixture()
    const client = ticketWorkflow(host, slot)!
    await client.read()
    host.read = async target => ({ target, response: Response.json(body, { status }) })
    assert.equal(await client.read(), expected)
    assert.equal(client.reference('design'), null)
  }
  const { host, slot } = fixture()
  host.read = async target => {
    const response = Response.json({})
    response.json = async () => { slot.viewer.grant = 'revoked'; return { revision: '12', gates: [sample] } }
    return { target, response }
  }
  const client = ticketWorkflow(host, slot)!
  assert.equal(await client.read(), 'stale')
  assert.equal(client.reference('design'), null)
})

test('a local link refresh never receives old run fields that could shadow a new definition', async () => {
  const { host, slot, target } = fixture()
  let now = target
  host.link = selection => ({ ...now, ...selection })
  const client = ticketWorkflow(host, slot)!
  assert.equal(typeof await client.read(), 'object')
  now = { ...target, version: target.version + 1, definition: 'changed' }
  assert.equal(client.reference('design'), null)
  assert.equal(client.current(), false)
})

test('a cursor belongs to the owner. Never expose it or accept a conflicting body as the selected snapshot', async () => {
  const { host, slot } = fixture()
  const gates = [{ step: 'design', review: { request_id: 'mock', revision: 1, verdict: 'pending' } }]
  const body = { revision: '12', gates, cursor: 'private-cursor' }
  host.read = async target => ({ target, response: Response.json(body) })
  const client = ticketWorkflow(host, slot)!
  assert.deepEqual(await client.read(), { revision: '12', gates })
  host.read = async target => ({ target, response: Response.json({ ...body, ticket: 'other/7' }) })
  assert.equal(await client.read(), 'unavailable')
  assert.equal(client.reference('design'), null)
})
