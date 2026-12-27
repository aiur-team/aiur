import assert from 'node:assert/strict'
import test from 'node:test'
import { request as questions, type Authority, type Project } from '../../request/request-service/open.ts'
import { request, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { advanceTurn, type Draft, type Turn, type VerifiedActor } from './turn.ts'
import { submitConfirmedTurn, type ReceiptProof, type TurnHost } from './submit.ts'

const owner = { actor: 'user', account: 'A', project: 'P#1' }
const client: VerifiedActor = { ...owner, permitted: true, origin: 'client', gesture: 'confirm', serviceAvailable: true }
const draft: Draft = { turnId: 'T', version: 1, text: 'Approve Elm', target: 'Elm',
  choice: 'approve', requestId: 'R', requestRev: 3, evidenceHash: 'mock-3' }
const confirm = { kind: 'confirm', draft } as const
const recover = { kind: 'recover' } as const
const key = JSON.stringify(['voice', 'A', 'P#1', 'user', 'T', 1])
const response = { request_id: 'R', revision: 3, choice: 'approve', key }
const command = { command_id: 'C9', request_id: 'R', revision: 3, choice: 'approve', responder: 'user', receipt: 'receipt/C9' }
const proof: ReceiptProof = { owner, key, submission: 'matched', command }

function fixture() {
  const opened = advanceTurn(null, { kind: 'draft', draft }, client)
  assert.ok(typeof opened === 'object')
  let saved = opened.state
  const calls: string[] = []
  const host: TurnHost = {
    actor: () => client,
    load: async () => structuredClone(saved),
    async save(expected, pending) {
      if (saved.phase !== 'editing') return false
      assert.deepEqual(expected, saved)
      saved = structuredClone(pending)
      calls.push('save')
      return true
    },
    service: {
      async respond(scope, input) {
        calls.push('respond')
        assert.deepEqual(scope, owner)
        assert.deepEqual(input, response)
        assert.deepEqual(saved, { owner, draft, phase: 'pending', operationId: key })
        throw Error('reply lost after acceptance')
      },
      async lookup(scope, input) {
        calls.push('lookup')
        assert.deepEqual(scope, owner)
        assert.deepEqual(input, response)
        return proof
      },
    },
  }
  return { host, calls, saved: () => saved, replace: (state: Turn) => { saved = state } }
}

test('R3 accepted, reply lost, recover the exact C9 receipt with one call to respond', async () => {
  const { host, calls, saved } = fixture()
  const expected = { status: 'accepted', command }
  assert.deepEqual(await submitConfirmedTurn(confirm, host), expected)
  assert.deepEqual(calls, ['save', 'respond', 'lookup'])
  assert.equal(saved().phase, 'pending')
  assert.deepEqual(await submitConfirmedTurn(recover, host), expected)
  assert.deepEqual(calls, ['save', 'respond', 'lookup', 'lookup'])
})

test('R4 already current requires review. Removing the decision port leaves ordinary dictation editable', async () => {
  const { host, calls, saved } = fixture()
  assert.equal(await submitConfirmedTurn(confirm, { ...host, service: undefined }), 'offline')
  assert.equal(saved().phase, 'editing')
  assert.deepEqual(calls, [])
  assert.equal(await submitConfirmedTurn(confirm, {
    ...host, service: { ...host.service!, respond: async () => 'stale' },
  }), 'conflict')
  assert.deepEqual(calls, ['save'])
  assert.deepEqual(saved().draft, draft)
})

test('recover a corrected choice from the Request journal only after a permitted keyed read', async () => {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const authority: Authority = { transact: (_, decide) => decide(project, 'host', 1) }
  for (let revision = 1; revision <= 3; revision++) {
    const receipt = questions.open(authority, { request_id: 'R', revision, key: 'open-' + revision,
      question: 'Approve Elm?', evidenceHash: 'mock-' + revision, options: ['approve', 'reject'], blocking: false,
      provisionalOption: 'reject', responder: { user: 'user' } })
    assert.ok(typeof receipt === 'object')
  }
  project.notifications.clear()
  const writer: ResponseAuthority = { transact: (_, decide) => decide(project, { kind: 'user', id: 'user' }) }
  const f = fixture()
  const edited = { ...draft, version: 2, text: 'Reject Elm', choice: 'reject' }
  const correction = advanceTurn(f.saved(), { kind: 'correct', from: draft, to: edited }, client)
  assert.ok(typeof correction === 'object')
  f.replace(correction.state)

  const submissions: unknown[] = []
  const authorized = (scope: Turn['owner']) =>
    scope.account === owner.account && scope.project === owner.project && scope.actor === owner.actor
  const service: NonNullable<TurnHost['service']> = {
    async respond(scope, input) {
      if (!authorized(scope)) return 'forbidden'
      submissions.push({ scope, input, pending: f.saved() })
      const decision = request.respond(writer, input)
      if (typeof decision === 'string') return decision
      throw Error('reply lost')
    },
    async lookup() { return 'unavailable' },
  }
  const host = { ...f.host, service }
  assert.equal(await submitConfirmedTurn(confirm, host), 'stale')
  assert.equal(submissions.length, 0)
  assert.equal(await submitConfirmedTurn({ kind: 'confirm', draft: edited }, host), 'unknown')
  const operationId = JSON.stringify(['voice', 'A', 'P#1', 'user', 'T', 2])
  const corrected = { ...response, choice: 'reject', key: operationId }
  assert.deepEqual(submissions, [{ scope: owner, input: corrected,
    pending: { owner, phase: 'pending', operationId, draft: edited } }])
  const read = questions.read(authority, 'R', 3)
  assert.ok(typeof read === 'object' && read.command)
  assert.equal(read.command.choice, 'reject')
  assert.equal('submission' in read, false)
  const stop = advanceTurn(f.saved(), { kind: 'interrupt', turnId: 'T', version: 2 }, client)
  assert.ok(typeof stop === 'object' && stop.effect === 'stop')
  f.replace(JSON.parse(JSON.stringify(stop.state)))
  const restored = structuredClone(project)
  let permitted = false
  const reader: Authority = { transact: (permission, decide) => permission === 'request:read' && permitted
    ? decide(restored, owner.actor, 2, { kind: 'user', id: owner.actor }) : 'forbidden' }
  const resumed: NonNullable<TurnHost['service']> = {
    respond: service.respond,
    async lookup(scope, { request_id, revision, choice, key }) {
      if (!authorized(scope)) return 'forbidden'
      const current = questions.read(reader, request_id, revision, { choice, key })
      if (typeof current === 'string') return current
      if (!current.command || !current.submission) return null
      return { owner, key, submission: current.submission,
        command: { ...current.command, request_id: current.request_id, revision: current.revision } }
    },
  }
  const recovered = { ...host, service: resumed }
  assert.equal(await submitConfirmedTurn(recover, recovered), 'unknown')
  permitted = true
  for (const change of [{ account: 'B' }, { project: 'P#2' }, { actor: 'other' }]) {
    assert.equal(await resumed.lookup({ ...owner, ...change }, corrected), 'forbidden')
  }
  const unrelated = await resumed.lookup(owner, { ...corrected, key: response.key })
  assert.ok(unrelated && typeof unrelated === 'object' && unrelated.submission === 'unknown')
  assert.deepEqual(await submitConfirmedTurn(recover, recovered), { status: 'accepted',
    command: { ...read.command, request_id: 'R', revision: 3 } })
  assert.deepEqual(restored, project)
  assert.equal(project.notifications.size, 1)
  assert.equal(submissions.length, 1)
})

test('no second Command after lost lookup, account switch, malformed key or regained authority', async () => {
  const { host, calls, saved, replace } = fixture()
  const offline = { ...host, service: { ...host.service!, lookup: async () => { throw Error('offline') } } }
  assert.equal(await submitConfirmedTurn(confirm, offline), 'unknown')
  const original = saved()
  assert.equal(original.phase, 'pending')
  assert.equal(await submitConfirmedTurn(confirm, host), 'stale')
  for (const change of [{ account: 'B' }, { actor: 'other' }, { project: 'P#2' }, { permitted: false }]) {
    const actor = () => ({ ...client, ...change })
    assert.equal(await submitConfirmedTurn(recover, { ...host, actor }), 'unknown')
  }
  replace({ ...original, owner: { ...owner, account: 'B' } })
  assert.equal(await submitConfirmedTurn(recover, { ...host, actor: () => ({ ...client, account: 'B' }) }), 'unknown')
  replace({ ...original, operationId: 'other-key' })
  assert.equal(await submitConfirmedTurn(recover, host), 'unknown')
  assert.deepEqual(calls, ['save', 'respond'])
  replace(original)
  assert.deepEqual(await submitConfirmedTurn(recover, host), { status: 'accepted', command })
  assert.deepEqual(calls, ['save', 'respond', 'lookup'])
})

test('a different verified winner is a conflict. An unkeyed or wrong responder reply stays unknown', async () => {
  const f = fixture()
  const service = { ...f.host.service!, lookup: async () => null }
  assert.equal(await submitConfirmedTurn(confirm, { ...f.host, service }), 'unknown')
  const other = { ...proof, key: 'different', command: { ...command, command_id: 'C8', choice: 'reject' } }
  const restore = (result: ReceiptProof) =>
    submitConfirmedTurn(recover, { ...f.host, service: { ...service, lookup: async () => result } })
  assert.deepEqual(await restore(other), { status: 'conflict', winner: { command_id: 'C8', choice: 'reject' } })
  for (const result of [
    { ...other, submission: 'unknown' as const }, { ...proof, key: 'different' }, { ...proof, key: '' },
    { ...proof, command: { ...command, command_id: '' } }, { ...proof, command: { ...command, receipt: '' } },
    { ...proof, command: { ...command, responder: 'exec' } }, { ...proof, command: { ...command, choice: 'reject' } },
  ]) assert.equal(await restore(result), 'unknown')
  assert.deepEqual(f.calls, ['save', 'respond'])
})

test('two confirmations racing on one visible draft can persist and send only once', async () => {
  const { host, calls } = fixture()
  const results = await Promise.all([submitConfirmedTurn(confirm, host), submitConfirmedTurn(confirm, host)])
  assert.deepEqual(results, [{ status: 'accepted', command }, 'unknown'])
  assert.deepEqual(calls, ['save', 'respond', 'lookup'])
})

test('an uncertain durable save does not release the effect, including after a restart', async () => {
  const { host, calls } = fixture()
  const crash: TurnHost = { ...host, async save(before, intent) {
    await host.save(before, intent)
    throw Error('store reply lost')
  } }
  assert.equal(await submitConfirmedTurn(confirm, crash), 'unknown')
  assert.deepEqual(calls, ['save'])
  const service = { ...host.service!, lookup: async () => null }
  assert.equal(await submitConfirmedTurn(recover, { ...host, service }), 'unknown')
  assert.deepEqual(calls, ['save'])
})

test('authority is checked after storage and again after a delayed receipt', async () => {
  const f = fixture()
  let permitted = true
  const actor = () => ({ ...client, permitted })
  const host = { ...f.host, actor, async save(before: Turn, after: Extract<Turn, { phase: 'pending' }>) {
    const result = await f.host.save(before, after)
    permitted = false
    return result
  } }
  assert.equal(await submitConfirmedTurn(confirm, host), 'unknown')
  assert.deepEqual(f.calls, ['save'])
  permitted = true
  const gate = Promise.withResolvers<void>(), started = Promise.withResolvers<void>()
  const lookup = async () => { started.resolve(); await gate.promise; return proof }
  const result = submitConfirmedTurn(recover, { ...host, service: { ...host.service!, lookup } })
  assert.equal(await Promise.race([started.promise, result]), undefined, 'recovery must wait for lookup')
  permitted = false
  gate.resolve()
  assert.equal(await result, 'unknown')
  assert.deepEqual(f.calls, ['save'])
})

test('the original actor, account, project, operation, revision, request, responder and choice all have to match', async () => {
  const { host, calls } = fixture()
  assert.deepEqual(await submitConfirmedTurn(confirm, host), { status: 'accepted', command })
  let accepted = 0
  for (let mask = 0; mask < 512; mask++) {
    const receipt: ReceiptProof = {
      submission: mask & 256 ? 'unknown' : 'matched',
      owner: { account: mask & 1 ? 'B' : 'A', project: mask & 2 ? 'P#2' : 'P#1', actor: mask & 4 ? 'other' : 'user' },
      key: mask & 8 ? 'other' : key,
      command: {
        ...command, request_id: mask & 16 ? 'S' : 'R', revision: mask & 32 ? 4 : 3,
        choice: mask & 64 ? 'reject' : 'approve', responder: mask & 128 ? 'other' : 'user',
      },
    }
    const result = await submitConfirmedTurn(recover, { ...host, service: { ...host.service!, lookup: async () => receipt } })
    if (!mask) {
      assert.deepEqual(result, { status: 'accepted', command })
      accepted++
    } else if (mask === 72) {
      assert.deepEqual(result, { status: 'conflict', winner: { command_id: 'C9', choice: 'reject' } })
    } else assert.equal(result, 'unknown')
  }
  assert.equal(accepted, 1)
  assert.deepEqual(calls, ['save', 'respond', 'lookup'])
})

test('a pending turn replaced during lookup cannot settle the new draft with the old receipt', async () => {
  const f = fixture()
  assert.deepEqual(await submitConfirmedTurn(confirm, f.host), { status: 'accepted', command })
  const lookup = async () => {
    f.replace({ ...f.saved(), draft: { ...draft, text: 'Other target', target: 'Oak', evidenceHash: 'new' } })
    return proof
  }
  assert.equal(await submitConfirmedTurn(recover, { ...f.host, service: { ...f.host.service!, lookup } }), 'unknown')
})

test('a direct authenticated typed receipt accepts without a lookup or any execution claim', async () => {
  const { host, calls } = fixture()
  const seen: unknown[] = []
  const service: NonNullable<TurnHost['service']> = { ...host.service!, async respond(scope, input) {
    seen.push([scope, input])
    return proof
  } }
  assert.deepEqual(await submitConfirmedTurn(confirm, { ...host, service }), { status: 'accepted', command })
  assert.deepEqual(seen, [[owner, response]])
  assert.deepEqual(calls, ['save'])
})

test('only the current gesture and exact durable draft can release the effect', async () => {
  const { host, calls, saved, replace } = fixture()
  const actor = () => ({ ...client, origin: 'provider' as const })
  assert.equal(await submitConfirmedTurn(confirm, { ...host, actor }), 'denied')
  assert.equal(await submitConfirmedTurn({ kind: 'confirm', draft: { ...draft, choice: 'reject' } }, host), 'stale')
  assert.deepEqual(calls, [])
  assert.equal(await submitConfirmedTurn(confirm, { ...host, async save(before, intent) {
    await host.save(before, intent)
    replace({ ...saved(), draft: { ...draft, evidenceHash: 'other' } })
    return true
  } }), 'unknown')
  assert.deepEqual(calls, ['save'])
})
