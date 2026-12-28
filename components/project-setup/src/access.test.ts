import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { checkTable } from '../../verify/src/table.ts'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import assert from 'node:assert/strict'
import { savedSlot } from '../examples/restore-link.ts'
import { previewAccess, describeAccess, applyAccess, matchAccess, recoverAccess, type AccessHost, type AccessState } from './access.ts'

// Native routes are in memory. Revisions and operation receipts survive the simulated lost reply.
function fixture() {
  const state: AccessState = {
    project: 'demo', settings: 's', nowMs: 10, expiresAtMs: 20, receiver: 'box1', revision: '1', port: 4000,
    origin: 'https://box.team.ts.net', repoId: '17', native: true, protection: 'host-session',
    listener: 401, outside: null, mapping: null,
  }
  let writes = 0
  const host: AccessHost = {
    inspect: () => structuredClone(state),
    change(step) {
      assert.equal(step.revision, state.revision)
      writes++
      state.revision = String(Number(state.revision) + 1)
      state.mapping = step.action === 'add' ? { route: step.route, installedBy: step.planDigest } : null
      throw Error('lost reply')
    },
  }
  return { state, host, writes: () => writes }
}

function mapped(edge: 'funnel' | 'cloudflare') {
  const slot = fixture()
  const { host, state } = slot
  if (edge === 'cloudflare') {
    state.protection = 'github-signature'
    state.listener = 405
  }
  const { route, planDigest } = previewAccess(edge, host)
  assert.ok(route)
  state.revision = '2'
  state.mapping = { route, installedBy: planDigest }
  state.grant = { revision: state.revision, settings: state.settings, installedBy: planDigest }
  return { ...slot, grant: state.grant }
}

test('a local 401 and an outside 503 leave sign-in and the cause of the HTTP error unverified', () => {
  const { host, state, writes } = mapped('funnel')
  state.outside = 503
  const current = previewAccess('funnel', host)
  assert.deepEqual([current.active, current.gaps], [true, []])
  const saved = structuredClone(current)
  assert.deepEqual(describeAccess(current), {
    listener: { state: 'responded', status: 401 }, mapping: 'matched', grant: 'verified',
    outside: { state: 'http_error', status: 503 }, session: 'unverified', delivery: null, fallback: null,
  })
  assert.deepEqual(current, saved)
  state.outside = 401
  const challenged = describeAccess(previewAccess('funnel', host))
  assert.deepEqual(challenged.outside, { state: 'responded', status: 401 })
  assert.equal(challenged.session, 'unverified')
  assert.equal(writes(), 0)
})

test('local details need one local inspection and no outside observation', () => {
  const { host, state } = fixture()
  state.outside = 503
  const inspected: string[] = []
  const local = previewAccess('local', { ...host, inspect: edge => {
    inspected.push(edge)
    return state
  } })
  const expected = { listener: { state: 'responded', status: 401 }, mapping: null, grant: null,
    outside: null, session: 'unverified', delivery: null, fallback: null }
  for (let i = 0; i < 20; i++) assert.deepEqual(describeAccess(local), expected)
  assert.deepEqual(inspected, ['local'])
})

test('an unknown slot, an absent mapping and another target stay distinct', () => {
  const { host, state } = fixture()
  state.outside = 200
  const absent = previewAccess('serve', host)
  assert.ok(absent.route)
  assert.equal(describeAccess(absent).mapping, 'absent')
  state.mapping = 'unknown'
  assert.equal(describeAccess(previewAccess('serve', host)).mapping, 'unknown')
  state.mapping = { route: absent.route, installedBy: null }
  state.port++
  const wrong = describeAccess(previewAccess('serve', host))
  assert.equal(wrong.mapping, 'mismatch')
  assert.deepEqual(wrong.outside, { state: 'unknown', status: null })
  assert.equal(wrong.grant, 'unknown')
  const lost = previewAccess('serve', { ...host, inspect() { throw Error('private host details') } })
  assert.deepEqual(describeAccess(lost), {
    listener: { state: 'unknown', status: null }, mapping: 'unknown', grant: 'unknown',
    outside: { state: 'unknown', status: null }, session: 'unverified', delivery: null, fallback: null,
  })
})

test('a hook response never proves delivery and a rollback cannot vouch for the grant', () => {
  const { host, state, grant } = mapped('cloudflare')
  const read = () => describeAccess(previewAccess('cloudflare', host))
  assert.equal(read().fallback, 'poll_if_authorized')
  state.outside = 200
  assert.deepEqual(read(), {
    listener: { state: 'responded', status: 405 }, mapping: 'matched', grant: 'verified',
    outside: { state: 'responded', status: 200 }, session: null, delivery: 'unverified', fallback: null,
  })
  state.outside = 503
  assert.equal(read().fallback, 'poll_if_authorized')
  state.grant = null
  assert.equal(read().grant, 'unverified')
  assert.equal(describeAccess(previewAccess('cloudflare', host, grant)).grant, 'unknown')
  state.grant = grant
  state.nowMs = null
  assert.equal(read().grant, 'unknown')
  state.nowMs = state.expiresAtMs
  assert.equal(read().grant, 'expired')
})

test('local never proposes a tool. Serve and Funnel expose only their reviewed path and read back rollback', () => {
  for (const [kind, path] of [['serve', 'dashboard'], ['funnel', 'build-order']] as const) {
    const { host, state, writes } = fixture()
    const local = previewAccess('local', host)
    assert.equal(local.action, 'none')
    assert.equal(local.route?.endpoint, 'http://127.0.0.1:4000/api/v1/dashboard')
    const plan = previewAccess(kind, host)
    const endpoint = state.origin + '/api/v1/' + path
    assert.equal(plan.route?.endpoint, endpoint)
    assert.equal(plan.action, 'add')
    assert.equal(plan.route?.audience, kind === 'serve' ? 'tailnet' : 'public')
    assert.deepEqual(plan.rollback, { action: 'remove', method: 'GET', endpoint })
    assert.equal(writes(), 0)
    assert.equal(applyAccess(plan, 'unapproved', host), 'stale')
    const reply = applyAccess(JSON.parse(JSON.stringify(plan)), plan.planDigest, host)
    assert.ok(typeof reply === 'object')
    assert.equal(writes(), 1)
    assert.equal(applyAccess(plan, plan.planDigest, host), 'stale')
    state.grant = reply
    const current = previewAccess(kind, host)
    assert.deepEqual([current.action, current.listener, current.outside], ['none', 401, null])
    assert.ok(current.route)
    const attempt = { method: 'GET', endpoint, target: current.route.target, receiver: 'box1', headers: {} }
    assert.deepEqual(matchAccess(kind, host, attempt), current.route)
    const failures: Partial<Parameters<typeof matchAccess>[2]>[] = [
      { method: 'POST' }, { endpoint: endpoint + '/admin' }, { endpoint: endpoint + '?link=secret' },
      { endpoint: 'https://other.team.ts.net/api/v1/' + path }, { target: 'http://127.0.0.1:4030/api/v1/admin' },
      { receiver: 'other' }, { headers: { 'X-Forwarded-User': 'owner' } }, { headers: { Cookie: 'private' } },
      { headers: { Authorization: 'private' } }, { headers: { 'Tailscale-User-Login': 'owner' } },
    ]
    for (const changed of failures) assert.equal(matchAccess(kind, host, { ...attempt, ...changed }), null)
    const undo = previewAccess(kind, host, reply)
    assert.equal(undo.action, 'remove')
    assert.equal(applyAccess(undo, undo.planDigest, host), 'removed')
    assert.equal(matchAccess(kind, host, attempt), null)
    assert.equal(applyAccess(undo, undo.planDigest, host), 'stale')
    assert.equal(writes(), 2)
  }
})

test('changed settings, absent evidence or a replaced route never authorize an edit', () => {
  for (const change of [
    { listener: 404 }, { native: false }, { protection: null }, { revision: 'replacement' }, { settings: 'edited' },
    { port: 4001 }, { origin: 'https://box.team.ts.net.evil.example' }, { receiver: null },
    { origin: 'https://key:secret@box.team.ts.net' }, { listener: null }, { mapping: 'unknown' },
  ]) {
    const { host, state, writes } = fixture()
    const plan = previewAccess('funnel', host)
    Object.assign(state, change)
    assert.equal(applyAccess(plan, plan.planDigest, host), 'stale')
    assert.equal(writes(), 0)
    assert.ok(!JSON.stringify(previewAccess('funnel', host)).includes('secret'))
  }
  const { host, state, writes } = fixture()
  const plan = previewAccess('serve', host)
  const done = applyAccess(plan, plan.planDigest, host)
  assert.ok(typeof done === 'object')
  const undo = previewAccess('serve', host, done)
  state.revision = '3'
  assert.equal(applyAccess(undo, undo.planDigest, host), 'stale')
  assert.equal(previewAccess('serve', host, done).action, 'none')
  assert.equal(writes(), 1)
})

test('missing native evidence never falls back to public access or disables loopback', () => {
  const { host, state } = fixture()
  assert.equal(previewAccess('serve', { ...host, inspect: () => ({ ...state, mapping: undefined! }) }).action, 'none')
  assert.deepEqual(previewAccess('cloudflare', host).gaps, ['signature verifier'])
  state.listener = 404
  assert.deepEqual(previewAccess('serve', host).gaps, ['listener'])
  state.listener = 401
  Object.assign(state, { receiver: null, origin: null, native: false, mapping: 'unknown' })
  const blocked = previewAccess('serve', host)
  assert.deepEqual(blocked.gaps, ['gateway', 'origin', 'native tool', 'mapping'])
  const local = previewAccess('local', host)
  assert.deepEqual(local.gaps, [])
  assert.equal(local.route?.receiver, 'loopback')
  const absent = previewAccess('funnel', { ...host, inspect() { throw Error('secret value') } })
  assert.deepEqual(absent.gaps, ['inspection unavailable'])
  assert.ok(!JSON.stringify(absent).includes('secret'))
})

test('a changed destination blocks a stale removal and a write without readback stays uncertain', () => {
  const { host, state } = fixture()
  const plan = previewAccess('serve', host)
  assert.equal(applyAccess(plan, plan.planDigest, { ...host, change() {} }), 'unknown')
  const done = applyAccess(plan, plan.planDigest, host)
  assert.ok(typeof done === 'object')
  const undo = previewAccess('serve', host, done)
  assert.ok(state.mapping && state.mapping !== 'unknown')
  state.mapping.route.target += '/other'
  assert.deepEqual(previewAccess('serve', host).gaps, ['occupied slot'])
  assert.equal(applyAccess(undo, undo.planDigest, host), 'stale')
})

test('lost reply and failed inspection recover the original installation without a second write', () => {
  const { host, state, writes } = fixture()
  const plan = previewAccess('funnel', host)
  let reads = 0
  const interrupted = { ...host, inspect() {
    if (++reads > 1) throw Error('temporarily unavailable')
    return structuredClone(state)
  } }
  assert.equal(applyAccess(plan, plan.planDigest, interrupted), 'unknown')
  assert.equal(recoverAccess(plan, interrupted), 'unknown')
  state.nowMs = 21
  assert.equal(matchAccess('funnel', host, { ...plan.route!, headers: {} }), null)
  assert.equal(recoverAccess({ ...plan, action: 'remove' }, host), 'unknown')
  const read = { inspect: host.inspect }
  const receipt = recoverAccess(JSON.parse(JSON.stringify(plan)), read)
  assert.ok(typeof receipt === 'object')
  const undo = previewAccess('funnel', host, receipt)
  assert.equal(writes(), 1)
  assert.equal(applyAccess(undo, undo.planDigest, host), 'removed')
  assert.equal(recoverAccess(undo, read), 'removed')
  assert.equal(recoverAccess(plan, read), 'unknown')
  state.nowMs = 10
  const replacement = previewAccess('funnel', host)
  assert.equal(typeof applyAccess(replacement, replacement.planDigest, host), 'object')
  assert.equal(recoverAccess(plan, read), 'unknown')
  assert.equal(recoverAccess(undo, read), 'unknown')
  assert.equal(writes(), 3)
})

function comparison(operation: string, rule: string, bounds: string, cases: number, sources = ['./access.ts']): Plan {
  const digest = (...paths: URL[]) => paths.reduce((hash, path) => hash.update(readFileSync(path)), createHash('sha256')).digest('hex')
  return { project: 'aiur', subject: 'Project Setup', operation, environment: 'fixture',
    digest: digest(...sources.map(path => new URL(path, import.meta.url))), harness: digest(new URL(import.meta.url)),
    method: 'typescript', checker: process.version, producer: 'local-comparison', rule, bounds, cases,
    assumptions: 'The native owner supplies independent settings, grant and slot revisions, and serializes edits.',
    outside: 'Actual network, native tools and session identity.' }
}

test('Verify compares the BO-54 access matrix with the native writes and catches shared consent', () => {
  const choices = ['local', 'serve', 'funnel', 'cloudflare'] as const
  type Edge = typeof choices[number]
  type Input = { edge: Edge, consent: Edge, slot: string, live: boolean, guard: boolean, undo: boolean, now: number | null }
  const rows: { label: string, input: Input, expected: string }[] = []
  for (const edge of choices) for (const consent of choices) for (const slot of ['absent', 'same', 'replaced', 'unknown']) {
    for (const live of [true, false]) for (const guard of [true, false]) for (const undo of [true, false]) {
      for (const now of [19, 20, null]) {
        const allowed = edge === consent && edge !== 'local' && live
        const expected = allowed && undo && slot === 'same' ? 'remove'
          : allowed && !undo && slot === 'absent' && guard && now === 19 ? 'add' : 'none'
        const input = { edge, consent, slot, live, guard, undo, now }
        rows.push({ input, label: Object.values(input).map(v => v ?? 'unknown').join(' '), expected })
      }
    }
  }
  function run(input: Input, weak = false) {
    const { edge, consent, slot, live, guard, undo } = input
    const { host, state, writes } = fixture()
    if (edge === 'cloudflare') state.protection = 'github-signature'
    const original = previewAccess(edge, host)
    let receipt = { installedBy: original.planDigest, revision: state.revision, settings: state.settings }
    if (edge !== 'local' && (slot === 'same' || slot === 'replaced')) {
      const result = applyAccess(original, original.planDigest, host)
      assert.ok(typeof result === 'object')
      receipt = result
      if (slot === 'replaced') state.revision = 'replacement'
    } else if (slot === 'unknown') state.mapping = 'unknown'
    state.native = live
    state.nowMs = input.now
    if (!guard) state.protection = null
    const plan = previewAccess(edge, host, undo ? receipt : undefined)
    const approval = previewAccess(weak ? edge : consent, host, undo ? receipt : undefined)
    const before = writes()
    applyAccess(plan, approval.planDigest, host)
    return writes() === before ? 'none' : state.mapping ? 'add' : 'remove'
  }
  const plan = comparison('applyAccess',
    'Only the selected route may change under exact approval. Its lifetime limits installation but never removal.',
    'Four choices, four approvals, four slot states, tool, protection, rollback, before, at or unknown deadline.', 1536)
  const table = { plan, rows, positive: 'serve serve absent true true false 19',
    trace: { observationId: 'access', attempt: 'offline', evidence: 'route changes' },
    control: { label: 'funnel serve absent true true false 19', wrong: 'add', run: (input: Input) => run(input, true) } }
  const observed = inspect(plan, [checkTable(table, run)])
  assert.equal(observed.status, 'passed', JSON.stringify(observed.failure ?? observed.reason))
  assert.equal(observed.checked, 1536)
})

test('Verify moves a saved private link to a new port and leaves every other occupant alone', () => {
  const slots = ['saved', 'other installer', 'other target', 'replaced', 'absent', 'unknown'] as const
  const approvals = ['both', 'removal', 'addition', 'original'] as const
  const machines = ['same', 'other', 'unproven'] as const
  const changes = ['none', 'port', 'expired', 'authority'] as const
  type Input = { slot: typeof slots[number], approved: typeof approvals[number], machine: typeof machines[number], listening: boolean, change: typeof changes[number] }
  const rows: { label: string, input: Input, expected: string }[] = []
  for (const slot of slots) for (const approved of approvals) for (const machine of machines) for (const listening of [true, false]) for (const change of changes) {
    const input = { slot, approved, machine, listening, change }
    // The port and the deadline change before the removal, the authority ends after it.
    const removed = slot === 'saved' && machine === 'same' && listening && (approved === 'both' || approved === 'removal') && (change === 'none' || change === 'authority')
    const expected = !removed ? 'untouched' : approved === 'both' && change === 'none' ? 'moved' : 'removed'
    rows.push({ input, label: Object.values(input).join(' '), expected })
  }
  function run({ slot, approved, machine, listening, change }: Input, trustLiveSlot = false) {
    const { host, state, writes } = fixture()
    // Port 80 has no number in a URL.
    state.port = 80
    const original = previewAccess('serve', host)
    let receipt = applyAccess(original, original.planDigest, host)
    assert.ok(typeof receipt === 'object' && original.route && state.mapping && state.mapping !== 'unknown')
    state.grant = receipt
    if (slot === 'other installer') state.mapping.installedBy = 'someone else'
    if (slot === 'other target') state.mapping.route.target = 'http://127.0.0.1:9000/api/v1/dashboard'
    if (slot === 'replaced') state.revision = '7'
    if (slot === 'absent') state.mapping = null
    if (slot === 'unknown') state.mapping = 'unknown'
    state.receiver = { same: 'box1', other: 'box2', unproven: null }[machine]
    Object.assign(state, { port: 4001, settings: 'restarted', nowMs: 25, expiresAtMs: 40, listener: listening ? 401 : null })
    assert.equal(isDeepStrictEqual(recoverAccess(original, host), receipt), slot === 'saved' && machine === 'same')
    // Continue even when that readback says no. The removal has to refuse on its own.
    if (trustLiveSlot && state.mapping && state.mapping !== 'unknown') receipt = { ...receipt, installedBy: state.mapping.installedBy! }
    const before = writes(), wanted = previewAccess('serve', host).route
    const old = wanted && savedSlot(host, original.route, wanted)
    const undo = old && previewAccess('serve', old, receipt)
    if (change === 'port') state.port = 4002
    if (change === 'expired') state.nowMs = 40
    const held = structuredClone(state)
    if (undo) {
      const yes = approved === 'both' || approved === 'removal'
      if (applyAccess(undo, yes ? undo.planDigest : original.planDigest, old) === 'removed') {
        const next = previewAccess('serve', host)
        if (change === 'authority') state.receiver = null
        applyAccess(next, approved === 'both' ? next.planDigest : undo.planDigest, host)
      }
    }
    if (writes() === before) { assert.deepEqual(state, held); return 'untouched' }
    if (state.mapping === null) return 'removed'
    assert.ok(state.mapping !== 'unknown')
    assert.deepEqual(state.mapping.route, wanted)
    // The grant of the first installation opens nothing at the new port.
    assert.equal(matchAccess('serve', host, { ...state.mapping.route, headers: {} }), null)
    return 'moved'
  }
  const plan = comparison('applyAccess', 'A changed port moves only the exact saved installation, one approval for each edit.',
    'Six slot states, four sets of approvals, same, other or unproven receiver, answering or silent new port, and no change, another port, the deadline or lost authority on the way.', 576, ['./access.ts', '../examples/restore-link.ts'])
  const observed = inspect(plan, [checkTable({ plan, rows, positive: 'saved both same true none',
    trace: { observationId: 'port-change', attempt: 'offline', evidence: 'route changes' },
    control: { label: 'other installer both same true none', wrong: 'moved', run: input => run(input, true) },
  }, run)])
  assert.equal(observed.status, 'passed', JSON.stringify(observed.failure ?? observed.reason))
  assert.equal(observed.checked, 576)
})

test('the view of a saved link serves only the same private service', () => {
  for (const edge of ['serve', 'funnel', 'cloudflare'] as const) for (const change of [{}, { endpoint: 'https://other.team.ts.net/api/v1/dashboard' }, { project: 'other' }, { receiver: 'box2' }]) {
    const { host, state, writes } = fixture()
    if (edge === 'cloudflare') state.protection = 'github-signature'
    const original = previewAccess(edge, host), receipt = applyAccess(original, original.planDigest, host)
    assert.ok(typeof receipt === 'object' && original.route)
    Object.assign(state, { port: 4001, nowMs: 25, expiresAtMs: 40 })
    const old = savedSlot(host, { ...original.route, ...change }, previewAccess(edge, host).route!)
    const undo = previewAccess(edge, old, receipt)
    assert.equal(undo.action, edge === 'serve' && !Object.keys(change).length ? 'remove' : 'none')
    if (undo.action === 'none') assert.equal(applyAccess(undo, undo.planDigest, old), 'stale')
    assert.equal(writes(), 1)
  }
})

test('an approved repair keeps the routes that the owner reviewed, also when the caller edits its copies', () => {
  for (const edit of ['intended', 'saved', 'none'] as const) {
    const { host, state, writes } = fixture()
    const original = previewAccess('serve', host), receipt = applyAccess(original, original.planDigest, host)
    assert.ok(typeof receipt === 'object' && original.route && state.mapping && state.mapping !== 'unknown')
    Object.assign(state, { port: 4001, nowMs: 15, expiresAtMs: 40 })
    const saved = structuredClone(original.route), intended = previewAccess('serve', host).route!
    const old = savedSlot(host, saved, intended), undo = previewAccess('serve', old, receipt)
    assert.equal(undo.action, 'remove')
    if (edit === 'intended') {
      // The live port and the caller's own route move together while the approval is pending.
      state.port = 4002
      intended.target = intended.target.replace('4001', '4002')
    }
    if (edit === 'saved') saved.expiresAtMs = 30
    const held = structuredClone(state), done = applyAccess(undo, undo.planDigest, old)
    assert.equal(done, edit === 'intended' ? 'stale' : 'removed', edit)
    assert.equal(writes(), edit === 'intended' ? 1 : 2)
    if (edit === 'intended') assert.deepEqual(state, held)
  }
})

test('remote routes stop at their own deadline and remain removable while local access stays available', () => {
  for (const edge of ['serve', 'funnel', 'cloudflare'] as const) {
    const { host, state, writes } = fixture()
    if (edge === 'cloudflare') state.protection = 'github-signature'
    const plan = previewAccess(edge, host)
    assert.ok(plan.route)
    state.nowMs = 20
    assert.equal(applyAccess(plan, plan.planDigest, host), 'stale')
    assert.equal(writes(), 0)
    state.nowMs = 19
    state.expiresAtMs = 21
    assert.equal(applyAccess(plan, plan.planDigest, host), 'stale')
    state.expiresAtMs = 20
    const receipt = applyAccess(plan, plan.planDigest, host)
    assert.ok(typeof receipt === 'object')
    const { method, endpoint, receiver, target } = plan.route
    const request = { method, endpoint, receiver, target, headers: {} }
    state.grant = receipt
    assert.ok(matchAccess(edge, host, request))
    state.nowMs = 20
    assert.equal(matchAccess(edge, host, request), null)
    const expired = previewAccess(edge, host)
    assert.equal(expired.active, true)
    assert.deepEqual(expired.gaps, ['route expired'])
    assert.equal(expired.action, 'none')
    assert.equal(expired.route?.expiresAtMs, 20)
    const undo = previewAccess(edge, host, receipt)
    assert.equal(applyAccess(undo, undo.planDigest, host), 'removed')
    assert.equal(writes(), 2)
    state.protection = 'host-session'
    state.nowMs = state.expiresAtMs = null
    assert.deepEqual(previewAccess('local', host).gaps, [])
  }
})

test('unknown time or missing deadline denies remote installation without changing the native slot', () => {
  for (const key of ['nowMs', 'expiresAtMs'] as const) {
    for (const value of [null, -1, 1.2, Infinity, NaN]) {
      const { host, state, writes } = fixture()
      state[key] = value
      const plan = previewAccess('funnel', host)
      assert.equal(plan.action, 'none')
      assert.equal(applyAccess(plan, plan.planDigest, host), 'stale')
      assert.equal(writes(), 0)
    }
  }
})

test('a matching native route needs the live grant for its exact installation and settings', () => {
  for (const edge of ['serve', 'funnel', 'cloudflare'] as const) {
    const { host, state, writes } = fixture()
    if (edge === 'cloudflare') state.protection = 'github-signature'
    const plan = previewAccess(edge, host)
    const receipt = applyAccess(plan, plan.planDigest, host)
    assert.ok(typeof receipt === 'object' && plan.route)
    const request = { ...plan.route, headers: {} }
    assert.equal(matchAccess(edge, host, request), null)
    state.outside = 401
    assert.equal(previewAccess(edge, host).outside, 401)
    assert.equal(matchAccess(edge, host, request), null)
    state.grant = receipt
    assert.deepEqual(matchAccess(edge, host, request), plan.route)
    for (const change of [{ settings: 'different' }, { revision: 'replacement' },
      { mapping: { route: plan.route, installedBy: null } }, { grant: { ...receipt, installedBy: 'other' } }]) {
      const stale = { ...host, inspect: () => ({ ...state, ...change }) }
      assert.equal(matchAccess(edge, stale, request), null)
    }
    state.grant = null
    assert.equal(matchAccess(edge, host, request), null)
    const undo = previewAccess(edge, host, receipt)
    assert.equal(applyAccess(undo, undo.planDigest, host), 'removed')
    assert.equal(writes(), 2)
  }
})

test('only the permitted path is handed off and Web Headers carry no forwarded identity', () => {
  const { host } = fixture()
  const plan = previewAccess('local', host)
  assert.ok(plan.route)
  const request = { ...plan.route, headers: new Headers({ Accept: 'application/json' }) }
  assert.deepEqual(matchAccess('local', host, request), plan.route)
  assert.equal(matchAccess('local', host, { ...request, target: request.target + '/admin' }), null)
  request.headers.set('X-Forwarded-User', 'owner')
  assert.equal(matchAccess('local', host, request), null)
})

test('Verify checks 96 remote handoffs and catches a host that forgets revocation', () => {
  const remote = ['serve', 'funnel', 'cloudflare'] as const
  type Input = { edge: typeof remote[number], live: boolean, settings: boolean, slot: boolean, receipt: boolean, fresh: boolean }
  const rows: { label: string, input: Input, expected: string }[] = []
  const bit = [true, false]
  for (const edge of remote) for (const live of bit) for (const settings of bit) for (const slot of bit) {
    for (const receipt of bit) for (const fresh of bit) {
      const input = { edge, live, settings, slot, receipt, fresh }
      const expected = live && settings && slot && receipt && fresh ? 'matched' : 'refused'
      rows.push({ input, label: Object.values(input).join(' '), expected })
    }
  }
  function run({ edge, live, settings, slot, receipt, fresh }: Input) {
    const { host, state } = fixture()
    if (edge === 'cloudflare') state.protection = 'github-signature'
    const start = previewAccess(edge, host)
    const installed = applyAccess(start, start.planDigest, host)
    assert.ok(typeof installed === 'object' && start.route)
    state.grant = !live ? null : receipt ? installed : { ...installed, installedBy: 'different' }
    if (!settings) state.settings = 'new'
    if (!slot) state.revision = 'new'
    if (!fresh) state.nowMs = state.expiresAtMs
    return matchAccess(edge, host, { ...start.route, headers: {} }) ? 'matched' : 'refused'
  }
  const plan = comparison('matchAccess', 'A route needs a current grant bound to the installed slot and settings.',
    'Three routes, current grant, unchanged settings, same slot revision, matching receipt and time before expiry.', 96)
  const observed = inspect(plan, [checkTable({ plan, rows, positive: 'serve true true true true true',
    trace: { observationId: 'owner-grant', attempt: 'offline', evidence: 'matched route' },
    control: { label: 'serve false true true true true', wrong: 'matched', run: input => run({ ...input, live: true }) },
  }, run)])
  assert.equal(observed.status, 'passed', JSON.stringify(observed.failure ?? observed.reason))
  assert.equal(observed.checked, 96)
})
