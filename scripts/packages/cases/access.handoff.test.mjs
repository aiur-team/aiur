import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { applyAccess, describeAccess, matchAccess, previewAccess, recoverAccess } from '@aiur/project-setup/access'
import { dispatchScoped } from '@aiur/web-api-host/dispatch'
import { receiveComment } from '@aiur/repository-mirror/comment'
import { checkpointSweep } from '@aiur/repository-mirror/sweep'

// Simulate the native slot and its trusted clock. No listener, provider or real sign-in.
function slot(edge) {
  const state = {
    project: 'demo', receiver: 'box', settings: 'one', revision: '1', port: 4000, repoId: '17',
    nowMs: 10, expiresAtMs: 20, native: true, mapping: null, listener: 401, outside: null,
    origin: edge === 'cloudflare' ? 'https://hooks.example.invalid' : 'https://box.team.ts.net',
    protection: edge === 'cloudflare' ? 'github-signature' : 'host-session',
  }
  let changes = 0
  const host = {
    inspect: () => structuredClone(state),
    change(step) {
      if (step.revision !== state.revision || step.settings !== state.settings) throw Error('stale slot')
      if (step.action === 'add' && state.nowMs >= step.route.expiresAtMs) throw Error('expired')
      changes++
      state.mapping = step.action === 'add' ? { route: step.route, installedBy: step.planDigest } : null
      state.revision = String(Number(step.revision) + 1)
    },
  }
  const plan = previewAccess(edge, host)
  assert.deepEqual(plan.gaps, [])
  if (edge !== 'local') {
    const receipt = applyAccess(plan, plan.planDigest, host)
    assert.equal(typeof receipt, 'object')
    assert.equal(matchAccess(edge, host, { ...plan.route, headers: {} }), null)
    state.grant = receipt
  }
  return {
    state,
    describe: () => describeAccess(previewAccess(edge, host)),
    match: (fields = {}) => matchAccess(edge, host, { ...plan.route, headers: {}, ...fields }),
    remove() {
      const receipt = recoverAccess(JSON.parse(JSON.stringify(plan)), { inspect: host.inspect })
      assert.equal(typeof receipt, 'object')
      const undo = previewAccess(edge, host, receipt)
      assert.equal(applyAccess(undo, undo.planDigest, host), 'removed')
      assert.equal(changes, 2)
    },
  }
}

test('installed hosts enforce a route deadline independently of sign-in, hook identity and loopback', async t => {
  const local = slot('local')
  const grant = { viewer: 'operator', project: 'demo', ticket: '42', revision: 'one', operation: 'view', permission: 'read' }
  for (const name of ['serve', 'funnel']) {
    const edge = slot(name)
    edge.state.outside = 503
    assert.deepEqual(edge.describe(), {
      listener: { state: 'responded', status: 401 }, mapping: 'matched', grant: 'verified',
      outside: { state: 'http_error', status: 503 }, session: 'unverified', delivery: null, fallback: null,
    })
    const current = edge.match()
    assert.equal(current.audience, name === 'serve' ? 'tailnet' : 'public')
    assert.equal(edge.match({ headers: { Cookie: 'session' } }), null)
    assert.equal(edge.match({ target: 'http://127.0.0.1:4000/api/v1/admin' }), null)
    const path = name === 'serve' ? '/dashboard' : '/build-order'
    assert.equal(new URL(current.target).pathname, '/api/v1' + path)
    const route = { owner: 'dashboard', method: 'GET', version: 'v1', major: 1, effect: 'read', path,
      operation: 'view', permission: 'read', projection: ['title'] }
    let signedIn = false
    const read = now => dispatchScoped({
      request: new Request(current.target), project: current.project, scope: grant, ticket: '42', route,
      current: () => signedIn && edge.match() ? grant : null,
      load: () => () => {
        edge.state.nowMs = now
        return { revision: 'report', fields: { title: 'Build', admin: 'private' } }
      },
    })
    assert.equal((await read(10)).status, 403)
    signedIn = true
    assert.deepEqual(await (await read(19)).json(), { title: 'Build', revision: 'report' })
    edge.state.settings = 'changed'
    assert.equal(edge.describe().grant, 'unverified')
    assert.equal((await read(19)).status, 403)
    edge.state.settings = 'one'
    const late = await read(20)
    assert.equal(late.status, 403)
    assert.equal(await late.text(), '')
    edge.remove()
    assert.equal(edge.match(), null)
  }

  const hook = slot('cloudflare')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const scope = { repoId: '17', scope: 'demo', visibility: 'private' }
  const key = Buffer.from('synthetic fixture only')
  const bytes = Buffer.from(JSON.stringify({ issue: { id: 3 }, repository: { id: 17 }, action: 'created',
    comment: { id: 31, body: 'private text', updated_at: '2026-01-01T08:00:00Z' } }))
  const signature = 'sha256=' + createHmac('sha256', key).update(bytes).digest('hex')
  const packet = { event: 'issue_comment', delivery: '086f4c5a-9a32-471b-815b-dd4213e10fe9', bytes, signature }
  const receive = (payload, fields = {}) => {
    const route = hook.match(fields)
    if (route?.gate !== 'github-signature' || route.repoId !== scope.repoId || route.project !== scope.scope) return 'denied'
    return receiveComment(db, scope, key, payload)
  }
  assert.equal(receive(packet, { headers: { 'X-Forwarded-User': 'admin' } }), 'denied')
  assert.equal(receive({ ...packet, signature: '' }), 'denied')
  assert.equal(receive(packet), 'emit')
  assert.equal(receive(packet), 'duplicate')
  assert.equal(hook.describe().delivery, 'unverified')
  hook.state.nowMs = 20
  assert.equal(hook.describe().fallback, 'poll_if_authorized')
  assert.equal(receive(packet), 'denied')
  hook.remove()
  const seen = []
  await checkpointSweep(scope, db, {
    read: async () => 'deferred', reread: async () => 'deferred',
    deliver: async (_, change) => { seen.push(change.objectId); return true },
  }, 1)
  assert.deepEqual(seen, ['31'])
  local.state.nowMs = 30
  assert.equal(local.match().audience, 'loopback')
  assert.equal(local.describe().outside, null)
})
