// No listener or tunnel. Only the native slot, transport, browser identity, clock and upstream pages are simulated.
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { resolveSettings } from '../configuration/resolve.ts'
import { inspectGateway } from '../group-gateway/src/client.ts'
import { dispatchScoped } from '../web-api-host/dispatch.ts'
import { admitCall, settleCall, type QuotaState, type QuotaStore } from '../github-access/src/admission.ts'
import { receiveComment } from '../repository-mirror/comment.ts'
import { checkpointSweep, type Ports } from '../repository-mirror/sweep.ts'
import { listDestinations, selectDestination, type DestinationHost } from './src/destinations.ts'
import { applyAccess, matchAccess, previewAccess, type AccessHost, type AccessState } from './src/access.ts'

const project = 'demo'
const pin = { kind: 'local', host: 'station', instance: 'first' } as const

async function receiver(instance = 'first') {
  const seen = await inspectGateway({ gateway: 'office', project }, {
    directory: () => pin, permits: () => true, now: () => 10, deadlineMs: 500,
    client: {
      async identify() { return { ...pin, instance, boot: 'boot' } },
      async read() {
        return { status: 'read', project, binding: { ...pin, instance, boot: 'boot' }, revision: '1',
          draining: false, sampleId: 'sample', observedMs: 8, validUntilMs: 20, limits: [], options: [] }
      },
    },
  })
  return typeof seen === 'object' && seen.fresh ? JSON.stringify([seen.gateway, seen.binding]) : null
}

type Edge = Parameters<typeof previewAccess>[0]
async function fixture(edge: Edge) {
  const settings = resolveSettings({ project, activeRun: 'run', nowMs: 10,
    owners: [{ id: 'access', revision: '1', fields: { mode: { default: 'local', last: 'project',
      valid: mode => typeof mode === 'string' && ['local', 'serve', 'funnel', 'cloudflare'].includes(mode) } } }],
    profile: { revision: '1', values: {} },
    projectValues: { revision: '2', values: edge === 'local' ? {} : { access: { mode: edge } } } })
  assert.equal(settings.error, undefined)
  assert.equal(settings.effective.access.mode, edge)
  const state: AccessState = { project, nowMs: 10, expiresAtMs: 20, settings: settings.revision, receiver: edge === 'local' ? null : await receiver(), revision: '1', port: 4000,
    native: edge !== 'local', protection: edge === 'cloudflare' ? 'github-signature' : 'host-session', outside: null, listener: 401, repoId: '17',
    origin: edge === 'cloudflare' ? 'https://hooks.example.invalid' : 'https://box.team.ts.net', mapping: null }
  const host: AccessHost = {
    inspect: () => structuredClone(state),
    change(step) {
      assert.equal(state.revision, step.revision)
      assert.equal(state.settings, step.settings)
      assert.equal(state.receiver, step.route.receiver)
      assert.equal(state.mapping === null, step.action === 'add')
      state.mapping = step.action === 'add' ? { route: step.route, installedBy: step.planDigest } : null
      state.revision = String(Number(state.revision) + 1)
    },
  }
  const plan = previewAccess(edge, host)
  assert.ok(plan.route, JSON.stringify(plan.gaps))
  const receipt = edge === 'local' ? null : applyAccess(plan, plan.planDigest, host)
  if (edge !== 'local') {
    assert.ok(receipt && typeof receipt === 'object')
    state.grant = receipt
  }
  const { endpoint, receiver: actual, method, target } = plan.route
  const incoming = { endpoint, receiver: actual, method, target, headers: {} }
  return { host, state, receipt, incoming, match: (change = {}) => matchAccess(edge, host, { ...incoming, ...change }) }
}

test('local, private Serve and explicit public Funnel use a live host grant even when the URL is reused', async () => {
  for (const edge of ['local', 'serve', 'funnel'] as const) {
    const { state, match } = await fixture(edge)
    const path = edge === 'funnel' ? '/build-order' : '/dashboard'
    const route = { method: 'GET', version: 'v1', path, owner: 'dashboard', operation: 'view',
      major: 1, effect: 'read', permission: 'read', projection: ['title'] }
    const grant = { project, operation: 'view', viewer: 'operator', permission: 'read', ticket: '42', revision: '1' }
    let now = 10, expires = 20, live = '', reads = 0
    async function visit(revision: string, revoke = false) {
      const mapped = match()
      if (!mapped) return new Response(null, { status: 404 })
      const scope = { ...grant, revision }
      return dispatchScoped({
        request: new Request(mapped.target), scope, route, project: mapped.project, ticket: grant.ticket,
        current: () => match() && live === revision && now < expires ? scope : null,
        load: () => () => {
          reads++
          if (revoke) live = ''
          return { revision: 'report', fields: { title: 'Build', cookie: 'private', admin: true } }
        },
      })
    }
    assert.equal((await visit('1')).status, 403)
    assert.equal(reads, 0)
    live = '1'
    const shown = await visit('1')
    assert.deepEqual(await shown.json(), { title: 'Build', revision: 'report' })
    assert.equal(shown.headers.get('set-cookie'), null)
    now = 20
    assert.equal((await visit('1')).status, 403)
    expires = 30
    live = '2'
    assert.equal((await visit('1')).status, 403)
    assert.equal((await visit('2', true)).status, 403)
    assert.equal((await visit('2')).status, 403)
    live = '3'
    assert.equal((await visit('3')).status, 200)
    state.receiver = await receiver('another')
    assert.equal((await visit('3')).status, edge === 'local' ? 200 : 404)
  }
})

test('the registry finds a second machine for a private route without a platform tool, until its enrollment ends', async () => {
  const registry = new Map([['office', { ...pin }], ['studio', { ...pin, host: 'tower' }]])
  const work = { project, need: { operation: 'worker.start', major: 1 } }
  const host: DestinationHost = {
    registered: () => [...registry.keys()], directory: id => registry.get(id), permits: () => true, now: () => 10, deadlineMs: 500,
    client: {
      async identify(id) { return registry.get(id)! },
      async read(id) {
        return { status: 'read', project, binding: { ...registry.get(id)!, boot: 'boot' }, revision: '1',
          draining: id === 'office', sampleId: 'sample', observedMs: 8, validUntilMs: 20, limits: [],
          options: [{ optionId: 'codex', session: null, operations: [{ id: 'worker.start', major: 1, evidence: 'enforced', needs: [] }] }] }
      },
    },
  }
  const rows = await listDestinations(work, host)
  assert.deepEqual(rows.map(({ gateway, state }) => [gateway, state]), [['office', 'draining'], ['studio', 'ready']])
  const { state, host: route } = await fixture('serve')
  async function preview() {
    const chosen = await selectDestination(work, rows[1], 'codex', host)
    Object.assign(state, { mapping: null, grant: null, receiver: chosen.state === 'ready' ? JSON.stringify([chosen.gateway, chosen.binding]) : null })
    return previewAccess('serve', route)
  }
  const plan = await preview()
  assert.deepEqual([plan.action, plan.gaps], ['add', []])
  assert.equal(plan.route?.receiver, '["studio",{"kind":"local","host":"tower","instance":"first","boot":"boot"}]')
  registry.delete('studio')
  const ended = await preview()
  assert.deepEqual([ended.action, ended.route, ended.gaps], ['none', null, ['gateway']])
})

test('only a signed comment enters the hook. A bounded read repairs the gap while local access stays available', async t => {
  const edge = await fixture('cloudflare')
  const local = await fixture('local')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const scope = { repoId: '17', scope: project, visibility: 'private' }
  const key = new TextEncoder().encode('offline test signer')
  const bytes = new TextEncoder().encode(JSON.stringify({ action: 'created', issue: { id: 5 },
    repository: { id: 17 }, comment: { id: 31, updated_at: '2026-01-01T08:00:00Z', body: 'first' } }))
  const delivery = { bytes, signature: 'sha256=' + createHmac('sha256', key).update(bytes).digest('hex'),
    event: 'issue_comment', delivery: '086f4c5a-9a32-471b-815b-dd4213e10fe9' }
  function accept(change = {}, payload = delivery) {
    const matched = edge.match(change)
    if (matched?.gate !== 'github-signature' || matched.repoId !== scope.repoId || matched.project !== scope.scope) return 'denied'
    return receiveComment(db, scope, key, payload)
  }
  assert.equal(edge.incoming.endpoint, 'https://hooks.example.invalid/api/v1/github/webhook')
  for (const change of [{ endpoint: local.incoming.endpoint }, { method: 'GET' }, { receiver: 'foreign' },
    { target: local.incoming.target }, { headers: { 'X-Forwarded-User': 'owner' } }]) assert.equal(accept(change), 'denied')
  assert.equal(accept({}, { ...delivery, signature: '' }), 'denied')
  assert.equal(accept(), 'emit')
  assert.equal(accept(), 'duplicate')
  edge.state.native = false
  assert.equal(accept(), 'denied')
  assert.ok(local.match())

  const quota: QuotaState = { cooldownUntilMs: 0, windows: {}, debits: [] }
  const store: QuotaStore = { transact: (_, update) => update(quota, 1) }
  const seen: string[] = []
  let attempts = 0, reads = 0, budget = 1
  const ports: Ports = {
    async read(at) {
      const op = 'page-' + ++attempts, quotaRef = 'demo'
      const result = admitCall({ op, quotaRef, actor: 'sweep', units: 1, pool: 'core', background: true,
        limits: { actorPerHour: 4, idlePerHour: budget, keepForForeground: 1 } }, store)
      if (result.kind !== 'admitted') return 'deferred'
      reads++
      settleCall({ quotaRef, op, hints: { remaining: 7, resetAtMs: 100, used: 1, limited: false } }, store)
      const next = at.page ? null : 'p2'
      return { items: [{ ...scope, kind: 'comment', source: 'sweep', objectId: next ? '31' : '32',
        version: '2026-01-01T08:00:00Z', normalizedHash: createHash('sha256').update(next ? 'first' : 'missed').digest('hex') }],
        next, until: 'cursor' }
    },
    async reread() { assert.fail('hook and poll agree') },
    async deliver(_, change) { seen.push(change.objectId); return true },
  }
  assert.equal((await checkpointSweep(scope, db, ports, 1)).state, 'incomplete')
  assert.equal((await checkpointSweep(scope, db, ports, 1)).state, 'deferred')
  assert.deepEqual([reads, seen], [1, ['31']])
  budget++
  assert.equal((await checkpointSweep(scope, db, ports, 1)).state, 'complete')
  assert.deepEqual([reads, seen], [2, ['31', '32']])
  edge.state.native = true
  assert.equal(accept(), 'duplicate')
  assert.ok(edge.receipt && typeof edge.receipt === 'object')
  const undo = previewAccess('cloudflare', edge.host, edge.receipt)
  assert.equal(applyAccess(undo, undo.planDigest, edge.host), 'removed')
  assert.equal(accept(), 'denied')
  assert.ok(local.match())
})
