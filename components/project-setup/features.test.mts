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
import { savedSlot } from './examples/restore-link.ts'
import { applyAccess, matchAccess, previewAccess, recoverAccess, type AccessHost, type AccessState } from './src/access.ts'

const project = 'demo'
const pin = { kind: 'local', host: 'station', instance: 'first' } as const

type Answer = { instance?: string, boot?: string | null, now?: number, observedMs?: number, permitted?: boolean }
async function receiver({ instance = 'first', boot = 'boot', now = 10, observedMs = now - 2, permitted = true }: Answer = {}) {
  const seen = await inspectGateway({ gateway: 'office', project }, {
    directory: () => pin, permits: () => permitted, now: () => now, deadlineMs: 500,
    client: {
      async identify() { return { ...pin, instance, boot } },
      async read() {
        return { status: 'read', project, binding: { ...pin, instance, boot }, revision: '1',
          draining: false, sampleId: 'sample', observedMs, validUntilMs: observedMs + 12, limits: [], options: [] }
      },
    },
  })
  // Machine Gateway reports a fresh reading without a boot ID as well. Such a machine stays unproven here.
  return typeof seen === 'object' && seen.fresh && seen.binding.kind === 'local' && seen.binding.boot !== null ? JSON.stringify([seen.gateway, seen.binding]) : null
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
  return { host, state, plan, receipt, incoming, match: (change = {}) => matchAccess(edge, host, { ...incoming, ...change }) }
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
    state.receiver = await receiver({ instance: 'another' })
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

/** A private link was installed on port 4000. Then the dashboard restarted on 4001, with new settings and a new lifetime. */
async function restarted() {
  const { host, state, plan, receipt, incoming, match } = await fixture('serve')
  const funnel = await fixture('funnel')
  const other = structuredClone(funnel.state)
  // Each edge has its own native slot. The public one is only here to show that it stays the same.
  const edits: string[] = []
  const link = { silent: false }
  const native: AccessHost = {
    inspect(edge) { if (link.silent) throw Error('no answer'); return (edge === 'serve' ? host : funnel.host).inspect(edge) },
    change(step) {
      edits.push(step.action + ' ' + step.route.edge + ' ' + step.route.target)
      ;(step.route.edge === 'serve' ? host : funnel.host).change(step)
      link.silent = true
      throw Error('lost reply')
    },
  }
  // The owner keeps the original preview and its receipt. Every reader starts from this text alone.
  const file = JSON.stringify({ plan, receipt })
  const load = (): { plan: typeof plan, receipt: { installedBy: string, revision: string, settings: string } } => JSON.parse(file)
  /** Ask Machine Gateway again, with the current clock and grant. */
  const ask = async (change: Answer = {}) => { state.receiver = await receiver({ now: state.nowMs!, ...change }) }
  assert.ok(match())
  Object.assign(state, { port: 4001, settings: 'restarted', nowMs: 25, expiresAtMs: 40, receiver: null })
  function review() {
    const wanted = previewAccess('serve', native), saved = load()
    if (!wanted.route || !saved.plan.route) return null
    const old = savedSlot(native, saved.plan.route, wanted.route)
    return { old, wanted, undo: previewAccess('serve', old, saved.receipt) }
  }
  const untouched = () => { assert.deepEqual(funnel.state, other); assert.ok(funnel.match()) }
  return { state, native, link, edits, load, ask, review, receipt, incoming, match, untouched }
}

test('a private dashboard link returns on a new local port after two approvals, lost replies and a restarted reader', async () => {
  const { state, native, link, edits, load, ask, review, receipt, incoming, match, untouched } = await restarted()
  await ask()
  assert.equal(match(), null)
  assert.equal(match({ target: incoming.target.replace('4000', '4001') }), null)
  assert.equal(applyAccess(load().plan, load().plan.planDigest, native), 'stale')
  assert.equal(previewAccess('serve', native, load().receipt).action, 'none')

  // First step: the live slot is exactly the saved installation, so its removal can be reviewed.
  assert.deepEqual(recoverAccess(load().plan, native), receipt)
  const before = load().plan.route!
  const { old, wanted, undo } = review()!
  assert.deepEqual(wanted.gaps, ['occupied slot'])
  assert.deepEqual([undo.action, undo.route], ['remove', before])
  assert.equal(applyAccess(undo, load().plan.planDigest, old), 'stale')
  assert.equal(applyAccess(undo, undo.planDigest, old), 'unknown')
  assert.equal(recoverAccess(undo, native), 'unknown')
  link.silent = false
  assert.equal(recoverAccess(JSON.parse(JSON.stringify(undo)), native), 'removed')

  // Another service that takes the free slot meanwhile stays. The removal is no longer confirmed either.
  const free = structuredClone(state)
  state.revision = '9'
  state.mapping = { route: { ...before, target: 'http://127.0.0.1:9000/api/v1/dashboard' }, installedBy: 'someone else' }
  assert.equal(recoverAccess(undo, native), 'unknown')
  const blocked = previewAccess('serve', native)
  assert.deepEqual([blocked.action, blocked.gaps], ['none', ['occupied slot']])
  assert.equal(applyAccess(blocked, blocked.planDigest, native), 'stale')
  Object.assign(state, free, { revision: '10', mapping: null })

  // Second step: a new reading of the machine and a new approval. Neither earlier approval counts.
  state.nowMs = 38
  await ask()
  const next = previewAccess('serve', native)
  assert.deepEqual([next.action, next.route], ['add', wanted.route])
  assert.deepEqual(next.route, { ...before, target: before.target.replace('4000', '4001'), expiresAtMs: 40 })
  for (const used of [undo.planDigest, load().plan.planDigest]) assert.equal(applyAccess(next, used, native), 'stale')
  // The grant ends after the approval.
  await ask({ permitted: false })
  assert.equal(applyAccess(next, next.planDigest, native), 'stale')
  assert.deepEqual(previewAccess('serve', native).gaps, ['gateway'])
  assert.equal(state.mapping, null)
  await ask()
  assert.equal(applyAccess(next, next.planDigest, native), 'unknown')
  link.silent = false
  const renewed = recoverAccess(JSON.parse(JSON.stringify(next)), native)
  assert.ok(typeof renewed === 'object')
  assert.deepEqual(edits, ['remove serve ' + before.target, 'add serve ' + next.route!.target])

  // The same private address works again only after another reading and the owner's grant for the new installation.
  const target = next.route!.target
  assert.equal(match({ target }), null)
  await ask({ permitted: false })
  assert.ok(previewAccess('serve', native).gaps.includes('gateway'))
  await ask()
  assert.deepEqual(previewAccess('serve', native).gaps, ['route grant'])
  state.grant = renewed
  assert.deepEqual(match({ target }), next.route)
  assert.equal(match(), null)
  untouched()
})

test('a machine that is denied, stale, replaced or rebooted keeps its old link, and so does a repair that changed', async () => {
  for (const [reason, answer] of Object.entries({ denied: { permitted: false }, stale: { observedMs: 8 }, replaced: { instance: 'another' }, rebooted: { boot: 'later' }, 'boot not told': { boot: null } })) {
    const { state, native, edits, load, ask, review, untouched } = await restarted()
    // Before the review.
    await ask(answer)
    const held = structuredClone(state), early = review()
    if (early) assert.equal(applyAccess(early.undo, early.undo.planDigest, early.old), 'stale', reason)
    else assert.ok(previewAccess('serve', native).gaps.includes('gateway'), reason)
    assert.equal(recoverAccess(load().plan, native), 'unknown', reason)
    assert.deepEqual(state, held)
    // After the approval.
    await ask()
    const { old, undo } = review()!
    assert.equal(undo.action, 'remove')
    await ask(answer)
    assert.equal(applyAccess(undo, undo.planDigest, old), 'stale', reason)
    assert.deepEqual(edits, [], reason)
    untouched()
  }
  // Two answers without a boot ID are no proof of the same machine.
  assert.equal(await receiver({ boot: null }), null)
  for (const drift of [{ port: 4002 }, { port: 4000 }, { nowMs: 40 }, { expiresAtMs: 50 }, { listener: null }, { protection: null }, { origin: 'https://other.team.ts.net' }, { settings: 'edited' }]) {
    const { state, edits, ask, review, untouched } = await restarted()
    await ask()
    const { old, undo } = review()!
    assert.equal(undo.action, 'remove')
    Object.assign(state, drift)
    assert.equal(applyAccess(undo, undo.planDigest, old), 'stale', JSON.stringify(drift))
    assert.deepEqual(edits, [])
    untouched()
  }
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
