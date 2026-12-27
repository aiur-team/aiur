import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { reviewForLanding } from '../../review-policy/findings.ts'
import { confirmLanding } from './observe-landing.ts'
import {
  enqueueReviewed, type QueueIntent, type QueueJournal, type ProtectedQueue, type ReviewRequest,
} from './enqueue.ts'

const check = { name: 'test', producer: 'ci' }

function ready(base = 'B', heads = ['H', 'J']): ReviewRequest {
  const target = { repo: 'org/app', branch: 'main', base, policyRev: 'P' }
  const members = heads.map((head, index) => {
    const pr = index + 8
    const decision = reviewForLanding({
      repository: target.repo, pr, head, policyRev: 'P', author: 'writer', linked: [], provenance: 'internal',
      policy: { repository: target.repo, revision: 'P', owner: 'admin', mode: 'required',
        humanOnly: true, humans: ['owner'], tickets: [], threshold: 2 },
      coverage: { reviews: true, threads: true, findings: true }, approvals: [{ by: 'owner', head }], findings: [],
    }, { ...target, queued: true, dropsOldApprovals: true, objections: [] })
    assert.ok(decision.kind === 'resolved')
    const revision = { ...target, pr, head }
    return { pr, head, author: 'writer', internal: true, draft: false, carried: [],
      review: decision.receipt,
      checks: [{ ...revision, ...check, result: 'success' }] }
  })
  return {
    key: 'op', provider: 'native', generation: 4, authorized: true, paused: false,
    authorityRef: 'grant', proofRefs: ['approval', 'tests'], mode: 'after_approval', method: 'squash',
    admission: { ...target, current: true, protected: true, required: [check], writers: ['native'],
      enforced: true, actor: 'admin', principals: [], allowAuthorMerge: false, members },
  }
}

const accepted = (intent: QueueIntent) => ({ intent, kind: 'queued', entry: 'E', complete: true } as const)

function destination(live: ReviewRequest, journal: QueueJournal = new Map()) {
  const calls = { requests: 0, entries: 0, lookups: 0 }
  const client: ProtectedQueue = {
    provider: 'native', atomic: true,
    transact: decide => decide(journal),
    async enqueue(intent, allowed) {
      calls.requests++
      assert.deepEqual(journal.get(intent.key)?.intent, intent)
      if (!allowed(live)) return { intent, kind: 'refused', complete: true }
      calls.entries++
      return accepted(intent)
    },
    async lookup(intent) {
      calls.lookups++
      return accepted(intent)
    },
  }
  return { journal, client, calls }
}

test('two current approved revisions are durably submitted in order and replay without another send', async () => {
  const request = ready()
  const { client, calls } = destination(request)
  const first = await enqueueReviewed(request, client)
  assert.equal(first.kind, 'queued')
  assert.equal(first.entry, 'E')
  assert.equal(first.intent.action, 'merge_queue')
  assert.equal(first.intent.bypassRules, false)
  assert.deepEqual(first.intent.members, [{ pr: 8, head: 'H' }, { pr: 9, head: 'J' }])
  assert.deepEqual(await enqueueReviewed(request, client), first)
  assert.deepEqual(calls, { requests: 1, entries: 1, lookups: 0 })
})

test('human handoff, unsupported destinations and missing grants never call a writer', async () => {
  const good = ready()
  const { client, calls } = destination(good)
  const run = async (change: Partial<ReviewRequest>, writer = client) => (await enqueueReviewed({ ...good, ...change }, writer)).kind
  assert.equal(await run({ mode: 'human' }), 'preview')
  assert.equal(await run({ admission: { ...good.admission, members: Array(1) } }), 'blocked')
  assert.equal(await run({ admission: { ...good.admission, writers: [] } }), 'preview')
  assert.equal(await run({ admission: { ...good.admission, writers: ['external'] } }), 'blocked')
  assert.equal(await run({ admission: { ...good.admission, base: 'advanced' } }), 'stale')
  for (const change of [{ authorized: false }, { paused: true }, { generation: 0 }, { generation: 1.1 },
    { authorityRef: ' ' }, { proofRefs: [] }, { key: ' ' }, { admission: { ...good.admission, principals: ['writer'] } }])
    assert.equal(await run(change), 'blocked')
  assert.equal(await run({}, { ...client, atomic: false }), 'unsupported')
  assert.equal(await run({}, { ...client, provider: 'other' }), 'unsupported')
  assert.deepEqual(calls, { requests: 0, entries: 0, lookups: 0 })
})

test('pin every input before a wait and check authority again at insertion', async () => {
  const changed: ((row: ReviewRequest) => void)[] = [
    row => { row.key = 'other' }, row => { row.provider = 'other' }, row => { row.authorityRef = 'other' },
    row => { row.proofRefs = ['other'] }, row => { row.method = 'merge' }, row => { row.admission.actor = 'next' },
    row => { row.admission.members = [...row.admission.members].reverse() },
    row => { row.admission.members = row.admission.members.slice(0, 1) },
    row => { row.admission.members[1].review.independentHuman = false },
    row => { row.admission.members[1].checks[0].result = 'failure' },
    row => { row.admission.required = [] }, row => { row.admission.writers = ['external'] },
    row => { row.admission.principals = ['writer'] }, row => { row.admission.protected = false },
  ]
  for (const edit of changed) {
    const request = ready()
    const { calls, client } = destination(request)
    const insert = client.enqueue
    client.enqueue = async (...args) => {
      await Promise.resolve()
      return insert(...args)
    }
    const result = enqueueReviewed(request, client)
    edit(request)
    assert.equal((await result).kind, 'refused')
    assert.equal(calls.entries, 0)
  }
})

test('mismatched bindings, ambiguous errors and a bare success never establish admission', async () => {
  const mutations: ((intent: QueueIntent) => void)[] = [
    item => { item.repo = 'other' }, item => { item.branch = 'other' }, item => { item.base = 'A' },
    item => { item.members[1].head = 'K' }, item => { item.members[0].pr = 18 },
    item => { item.members = [...item.members].reverse() }, item => { item.generation++ },
    item => { item.authorityRef = 'other' }, item => { item.policyRev = 'other' }, item => { item.key = 'other' },
  ]
  const wrong: ProtectedQueue['enqueue'][] = mutations.map(edit => async (intent, allowed) => {
    assert.equal(allowed(ready()), true)
    const other = structuredClone(intent)
    edit(other)
    return accepted(other)
  })
  for (const enqueue of [...wrong, async (intent: QueueIntent) => accepted(intent), ...[
    { entry: ' ' }, { complete: false }, { errors: ['partial'] },
  ].map(change => async (intent: QueueIntent, allowed: (row: ReviewRequest) => boolean) => {
    assert.equal(allowed(ready()), true)
    return { ...accepted(intent), ...change }
  })]) {
    const { client } = destination(ready())
    assert.equal((await enqueueReviewed(ready(), { ...client, enqueue })).kind, 'uncertain')
  }
})

test('reopen after a lost reply, refuse key reuse or a second writer and recover only by lookup', async () => {
  const request = ready()
  const { client, calls, journal } = destination(request)
  const insert = client.enqueue
  client.enqueue = async (...args) => { await insert(...args); throw Error('lost reply') }
  assert.equal((await enqueueReviewed(request, client)).kind, 'uncertain')
  assert.equal(calls.entries, 1)

  const restart = destination(request, structuredClone(journal))
  const replay = (row = request, adapter = restart.client) => enqueueReviewed(row, adapter)
  assert.equal((await replay(ready('A'))).kind, 'stale')
  assert.equal((await replay({ ...request, key: 'second' })).kind, 'blocked')
  assert.equal((await replay({ ...request, key: 'second', provider: 'alternate' },
    { ...restart.client, provider: 'alternate' })).kind, 'blocked')
  assert.equal((await replay(request, { ...restart.client, lookup: async () => undefined })).kind, 'uncertain')
  const recovered = await replay()
  assert.equal(recovered.kind, 'queued')
  assert.equal(recovered.entry, 'E')
  recovered.intent.members[0].head = 'mutated'
  assert.equal((await replay()).kind, 'queued')
  assert.equal((await replay({ ...request, key: 'second' })).kind, 'blocked')
  assert.deepEqual(restart.calls, { requests: 0, entries: 0, lookups: 1 })
})

test('a committed entry survives failure to store the reply', async () => {
  const { client, calls } = destination(ready())
  let writes = 0
  const durable = client.transact
  client.transact = decide => {
    if (++writes === 2) throw Error('lost connection')
    return durable(decide)
  }
  assert.equal((await enqueueReviewed(ready(), client)).kind, 'uncertain')
  assert.equal((await enqueueReviewed(ready(), client)).kind, 'queued')
  assert.deepEqual(calls, { requests: 1, entries: 1, lookups: 1 })
})

test('request IDs and even partially observed entry IDs must agree through recovery', async () => {
  const { client, calls } = destination(ready())
  client.enqueue = async intent => ({ intent, kind: 'pending', requestId: 'R', complete: true })
  const pending = await enqueueReviewed(ready(), client)
  assert.equal(pending.kind, 'pending')
  assert.equal(pending.requestId, 'R')
  const seen: (string | undefined)[] = []
  for (const [requestId, entry, complete, expected] of [
    ['other', 'E', true, 'uncertain'], ['R', 'E', false, 'uncertain'],
    ['R', 'new', true, 'uncertain'], ['R', 'E', true, 'queued'],
  ] as const) {
    client.lookup = async (intent, id) => {
      seen.push(id)
      return { ...accepted(intent), entry, requestId, complete }
    }
    assert.equal((await enqueueReviewed(ready(), client)).kind, expected)
  }
  assert.deepEqual(seen, ['R', 'R', 'R', 'R'])
  assert.equal(calls.entries, 0)
})

test('a late timeout cannot replace a confirmed receipt and a failed journal cannot start a write', async () => {
  const { client, calls } = destination(ready())
  const interrupted = { ...client, transact() { throw Error('lock unavailable') } }
  assert.equal((await enqueueReviewed(ready(), interrupted)).kind, 'uncertain')
  assert.equal(calls.requests, 0)
  const deferred = Promise.withResolvers<undefined>()
  const insert = client.enqueue
  client.enqueue = async (...args) => { await insert(...args); return deferred.promise }
  const original = enqueueReviewed(ready(), client)
  const confirmed = await enqueueReviewed(ready(), client)
  deferred.resolve(undefined)
  assert.equal(confirmed.kind, 'queued')
  assert.deepEqual(await original, confirmed)
  assert.deepEqual(await enqueueReviewed(ready(), client), confirmed)
  assert.deepEqual(calls, { requests: 1, entries: 1, lookups: 1 })
})

test('Verify checks insertion for either writer mode and detects using the preflight generation', async t => {
  const changes = ['unchanged', 'paused', 'withdrawn', 'advanced', 'pushed', 'reordered']
  const rows = changes.flatMap(change => ['after_approval', 'automatic'].flatMap(mode =>
    [5, 4].map(generation => ({
      label: [change, mode, generation].join('/'), input: { change, mode, generation },
      expected: change === 'unchanged' && generation === 4 ? 'insert' : 'hold',
    }))))
  const hash = (path: URL) => createHash('sha256').update(readFileSync(path)).digest('hex')
  const plan: Plan = {
    project: 'aiur', subject: 'Merge Queue', operation: 'enqueueReviewed', environment: 'fixture',
    digest: hash(new URL('./enqueue.ts', import.meta.url)), harness: hash(new URL(import.meta.url)),
    rule: 'Only the original approved batch with current writer authority may enter.',
    assumptions: 'Trusted adapter enforces the guard atomically at insertion and through landing.',
    method: 'typescript', checker: process.version, producer: 'local-comparison',
    bounds: 'Six destination states, two writer modes, two generations.', cases: 24,
    outside: 'Host and provider correctness, remote races, storage durability and landing proof.',
  }
  const receipts: Promise<void>[] = []
  function effect({ change, mode, generation }: typeof rows[number]['input']) {
    const request = ready()
    if (mode === 'automatic') request.mode = mode
    const live = ready(change === 'advanced' ? 'A' : 'B', change === 'pushed' ? ['H', 'K'] : ['H', 'J'])
    live.mode = request.mode
    live.generation = generation
    live.paused = change === 'paused'
    live.authorized = change !== 'withdrawn'
    if (change === 'reordered') live.admission.members = [...live.admission.members].reverse()
    const { client, calls } = destination(live)
    // The fixture records insertion synchronously before returning its transport promise.
    const receipt = enqueueReviewed(request, client)
    assert.equal(calls.requests, 1)
    receipts.push(receipt.then(row => assert.equal(row.kind, calls.entries ? 'queued' : 'refused')))
    return calls.entries === 1 ? 'insert' : 'hold'
  }
  const weaker = (row: typeof rows[number]['input']) => effect({ ...row, generation: 4 })
  const table = { plan, rows, positive: 'unchanged/automatic/4',
    trace: { observationId: 'enqueue', attempt: 'local', evidence: 'conditional-insertion' },
    control: { label: 'unchanged/after_approval/5', wrong: 'insert', run: weaker } }
  const actual = inspect(plan, [checkTable(table, effect)])
  const fault = inspect(plan, [checkTable(table, weaker)])
  await Promise.all(receipts)
  assert.equal(actual.status, 'passed', JSON.stringify(actual.failure ?? actual.reason))
  assert.equal(actual.checked, 24)
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: 'unchanged/after_approval/5', expected: 'hold', actual: 'insert' })
  t.diagnostic(JSON.stringify({ digest: plan.digest, harness: plan.harness, checked: actual.checked, failure: fault.failure }))
})

test('one accepted intent becomes delivery only after the protected group is confirmed on the pinned target', async () => {
  const request = ready(), { client, calls } = destination(request)
  const admitted = await enqueueReviewed(request, client)
  assert.equal(admitted.kind, 'queued')
  const plan = { ...admitted.intent, entry: admitted.entry }
  const { repo, branch, base, members } = plan
  const history = { repo, branch, path: [{ parent: base, commit: 'merged', tree: 'tested' }], tip: 'merged' }
  const route = { kind: 'group' as const, sha: 'candidate', entries: [admitted.entry, 'F'] }
  const mapping = {
    test: { request: plan, members, route, tree: 'tested', authorized: true, result: 'success' },
    association: { repo, branch, base, commit: 'merged', members, route },
  }
  const waiting = confirmLanding(plan, { history, mappings: [] })
  assert.equal(waiting.kind, 'uncertain')
  const moved = { ...history, path: [{ ...history.path[0], parent: 'elsewhere' }] }
  assert.equal(confirmLanding(plan, { history: moved, mappings: [mapping] }, waiting).kind, 'uncertain')
  const landed = confirmLanding(plan, { history, mappings: [mapping] }, waiting)
  assert.equal(landed.kind, 'landed')
  assert.deepEqual(landed.verifiedMembers, members)
  assert.deepEqual(await enqueueReviewed(request, client), admitted)
  assert.deepEqual(calls, { requests: 1, entries: 1, lookups: 0 })
})

test('a different legitimate reviewer needs a new admission even when the proof reference is unchanged', async () => {
  const reviewed = (reviewer: string) => {
    const request = ready()
    request.admission.members = request.admission.members.map(m => ({ ...m, review: { ...m.review,
      decision: { mode: 'required', source: 'org/app repository', author: m.author, provenance: 'internal', reviewer, queued: true } } }))
    return request
  }
  const { client, calls } = destination(reviewed('another-owner'))
  assert.equal((await enqueueReviewed(reviewed('owner'), client)).kind, 'refused')
  assert.equal(calls.entries, 0)
})

test('Verify · an explicit self-review and the right to merge are independent', async t => {
  type Input = {
    mode: ReviewRequest['mode'], policy: 'required' | 'off'
    proof: 'worker' | 'owner' | 'opposed' | 'missing', actor: 'operator' | 'writer' | 'authorized writer'
  }
  const rows: { label: string, input: Input, expected: string }[] = []
  for (const mode of ['after_approval', 'automatic', 'human'] as const) for (const policy of ['off', 'required'] as const)
    for (const proof of ['worker', 'owner', 'opposed', 'missing'] as const) for (const actor of ['operator', 'writer', 'authorized writer'] as const) {
      const evidence = policy === 'required' ? proof === 'owner' : proof === 'worker' && mode === 'automatic'
      const allowed = evidence && mode !== 'human' && actor !== 'writer'
      rows.push({ label: [mode, policy, proof, actor].join('/'), input: { mode, policy, proof, actor }, expected: allowed ? 'insert' : 'hold' })
    }
  const digest = createHash('sha256')
  for (const path of ['./enqueue.ts', './admit.ts', '../../review-policy/policy.ts', '../../review-policy/findings.ts'])
    digest.update(readFileSync(new URL(path, import.meta.url)))
  const plan: Plan = {
    project: 'aiur', subject: 'Merge Queue', operation: 'enqueueReviewed', environment: 'fixture',
    digest: digest.digest('hex'), harness: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'),
    rule: 'A worker exception permits submission only in automatic mode. The author needs a separate grant.',
    assumptions: 'Verified identities and policy. The simulated provider rechecks the same trusted facts before insertion.',
    method: 'typescript', checker: process.version, producer: 'local-comparison', cases: 72,
    bounds: 'Three merge modes, two review rules, four evidence sets and three author grants.',
    outside: 'Changes during transport, provider enforcement and actual landing.',
  }
  const pending: Promise<void>[] = []
  function submit({ mode, policy, proof, actor }: Input) {
    const request = ready('B', ['H']), admission = request.admission
    const review = reviewForLanding({
      repository: 'org/app', pr: 8, head: 'H', policyRev: 'P', author: 'writer', linked: [], provenance: 'internal',
      policy: { repository: 'org/app', revision: 'P', owner: 'owner', mode: policy, threshold: 2,
        humanOnly: false, humans: ['owner'], tickets: [] },
      coverage: { reviews: true, threads: true, findings: true }, findings: [],
      approvals: proof === 'owner' || proof === 'opposed' ? [{ by: 'owner', head: 'H' }] : [],
      ...(proof === 'worker' || proof === 'opposed' ? { attestedHead: 'H', handoffHead: 'H' } : {}),
    }, { branch: 'main', base: 'B', queued: true, dropsOldApprovals: true, objections: proof === 'opposed' ? ['owner'] : [] })
    assert.equal(review.kind, 'resolved')
    admission.members[0].review = review.receipt
    admission.actor = actor === 'operator' ? 'operator' : 'writer'
    admission.allowAuthorMerge = actor === 'authorized writer'
    request.mode = mode
    const { client, calls } = destination(request)
    // The simulated provider records insertion synchronously, before replying.
    pending.push(enqueueReviewed(request, client).then(result => assert.equal(result.kind === 'queued', calls.entries === 1)))
    return calls.entries === 1 ? 'insert' : 'hold'
  }
  const weaker = (row: Input) => submit(row.mode === 'after_approval' ? { ...row, mode: 'automatic' } : row)
  const table = { plan, rows, positive: 'automatic/off/worker/operator',
    trace: { observationId: 'review', attempt: 'local', evidence: 'revalidated-insertion' },
    control: { label: 'after_approval/off/worker/operator', wrong: 'insert', run: weaker } }
  const result = inspect(plan, [checkTable(table, submit)])
  const fault = inspect(plan, [checkTable(table, weaker)])
  await Promise.all(pending)
  assert.equal(result.status, 'passed')
  assert.equal(result.checked, 72)
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: table.control.label, expected: 'hold', actual: 'insert' })
  t.diagnostic(JSON.stringify({ digest: plan.digest, harness: plan.harness, checked: result.checked, failure: fault.failure }))
})
