import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { decide } from '../../group-tickets/src/decide.ts'
import { qualifyReceipt } from '../../run-snapshots/src/evidence.ts'
import { confirmLanding, observedHeads, type Submission, type LandingRead, type Mapping } from './observe-landing.ts'

const a = { pr: 8, head: 'A' }
const b = { pr: 9, head: 'B' }
const integration = { pr: 20, head: 'combined' }
const target = { repo: 'org/project', branch: 'main' }
const request: Submission = {
  ...target, action: 'external', key: 'K', provider: 'queue', entry: 'E', generation: 7, policyRev: 'P', authorityRef: 'grant',
  proofRefs: ['approval', 'ci'], method: 'squash', base: 'base', members: [a],
}
const batch = { ...request, members: [a, b] }

function history(): LandingRead['history'] {
  return { ...target, tip: 'T', path: [
    { parent: 'base', commit: 'S', tree: 'tree' }, { parent: 'S', commit: 'T', tree: 'later' },
  ] }
}

function link(plan: Submission = request, members = plan.members): Mapping {
  const route = members.length === 1 ? { kind: 'direct' as const }
    : { kind: 'group' as const, sha: 'group', entries: ['E', 'F'] }
  return structuredClone({
    test: { request: structuredClone(plan), members: structuredClone(members), tree: 'tree', route, result: 'success', authorized: true },
    association: { ...target, base: 'base', commit: 'S', members, route: structuredClone(route) },
  })
}

function read(...mappings: Mapping[]): LandingRead {
  return { history: history(), mappings }
}

test('a squash must belong to the exact approved PR and be on its selected target', () => {
  const evidence = read(link())
  const another = structuredClone(evidence)
  another.history.branch = 'release'
  const missing = confirmLanding(request, read())
  assert.equal(missing.kind, 'uncertain')
  assert.equal(confirmLanding(request, another).kind, 'uncertain')
  const landed = confirmLanding(request, evidence, missing)
  assert.equal(landed.kind, 'landed')
  assert.equal(landed.commit, 'S')
  assert.equal(landed.target, 'main')
  assert.deepEqual(landed.verifiedMembers, [a])
  assert.deepEqual(confirmLanding(request, read(), landed), landed)
})

test('missing history, an intermediate base, wrong target or another generation cannot establish delivery', () => {
  const evidence = read(link())
  const confirmed = confirmLanding(request, evidence)
  const changes: ((x: LandingRead) => void)[] = [
    x => { x.history.tip = 'missing' }, x => { x.history.repo = 'other' },
    x => { x.history.path[1].parent = 'unrelated' }, x => { x.history.path[0].tree = 'different' },
    x => { x.history.path[0].parent = 'A' }, x => { x.history.path[1].commit = x.history.tip = 'base' },
    x => {
      x.history.path[0].parent = 'P'
      x.history.path = [{ parent: 'base', commit: 'P', tree: 'other' }, ...x.history.path]
    },
    x => { x.mappings[0].association.commit = 'T' }, x => { x.mappings[0].association.base = 'A' },
    x => { x.mappings[0].association.branch = 'other' }, x => { x.mappings[0].test.authorized = false },
    x => { x.mappings[0].test.request.generation++ }, x => { x.mappings[0].test.request.method = 'merge' },
    x => { x.mappings[0].test.request.entry = 'F' }, x => { x.mappings[0].test.request.provider = 'other' },
    x => { x.mappings[0].test.request.proofRefs = ['previous'] }, x => { x.mappings[0].test.request.key = 'old' },
  ]
  for (const change of changes) {
    const altered = structuredClone(evidence)
    change(altered)
    assert.equal(confirmLanding(request, altered).kind, 'uncertain', String(change))
  }
  for (const update of [{ generation: 8 }, { branch: 'other' }, { repo: 'other' }, { members: [b] },
    { authorityRef: 'another' }, { base: 'advanced' }, { policyRev: 'next' }])
    assert.equal(confirmLanding({ ...request, ...update }, evidence, confirmed).kind, 'uncertain')
})

test('only the tested ordered group is confirmed, even with a failed prefix and duplicate events', () => {
  const group = link(batch)
  const cancelled = link(batch, [a])
  cancelled.test.result = 'cancelled'
  const pass = confirmLanding(batch, read(cancelled, group, group))
  assert.equal(pass.kind, 'landed')
  assert.deepEqual(pass.verifiedMembers, [a, b])
  const edits: ((x: Mapping) => void)[] = [
    x => { x.test.members = [b, a] }, x => { x.test.members = [a] }, x => { x.test.result = 'cancelled' },
    x => { x.association.members = [] }, x => { x.association.members = [a] },
    x => { x.association.members = [b, a] }, x => { x.association.members = [a, a] },
    x => { x.association.members[1].head = 'moved' }, x => { x.test.tree = 'older' },
    x => { x.association.route = { kind: 'group', sha: 'changed', entries: ['E', 'F'] } },
    x => { x.association.route = { kind: 'group', sha: 'group', entries: ['F', 'E'] } },
    x => { x.test.route = x.association.route = { kind: 'group', sha: 'group', entries: ['E', 'E'] } },
  ]
  for (const edit of edits) {
    const altered = link(batch)
    edit(altered)
    const result = confirmLanding(batch, read(cancelled, altered))
    assert.equal(result.kind, 'uncertain', String(edit))
    assert.deepEqual(result.verifiedMembers, [])
  }
})

function composed() {
  const row = link(batch)
  const route = { kind: 'integration' as const, change: integration }
  row.test.route = route
  row.association.route = structuredClone(route)
  row.association.members = [integration]
  row.composition = structuredClone({ request: batch, members: batch.members, tree: 'tree', route })
  return row
}

test('integration squash S must identify PR 20 and its independently reconstructed approved members', () => {
  const accepted = confirmLanding(batch, read(composed()))
  assert.equal(accepted.kind, 'landed')
  assert.deepEqual(accepted.verifiedMembers, [a, b])
  const changes: ((x: Mapping) => void)[] = [
    x => { delete x.composition }, x => { x.composition!.members = [b, a] },
    x => { x.composition!.request.base = 'A' }, x => { x.composition!.tree = 'different' },
    x => { x.association.members = [a, b] }, x => { x.association.members = [{ ...integration, head: 'changed' }] },
    x => { x.composition!.route = { kind: 'integration', change: a } },
  ]
  for (const change of changes) {
    const row = composed()
    change(row)
    assert.equal(confirmLanding(batch, read(row)).kind, 'uncertain', String(change))
  }
})

test('record an apparent partial write, then confirm only the member with independent evidence', () => {
  const combined = link(batch)
  combined.association.members = [a]
  const held = confirmLanding(batch, read(combined))
  assert.equal(held.kind, 'uncertain')
  assert.deepEqual(held.observed, { commit: 'S', members: [a] })
  assert.deepEqual(held.unresolved, [a, b])
  const gap = link(batch)
  gap.association.members = []
  assert.deepEqual(confirmLanding(batch, read(gap), held), held)

  const single = link(batch, [a])
  const failed = link(batch, [b])
  failed.test.result = 'failure'
  const partial = confirmLanding(batch, read(single, failed, single), held)
  assert.equal(partial.kind, 'partial')
  assert.deepEqual(partial.verifiedMembers, [a])
  assert.deepEqual(partial.unresolved, [b])
  assert.deepEqual(confirmLanding(batch, read(), partial), partial)
  assert.equal(confirmLanding(batch, read(single, link(batch, [b]))).kind, 'uncertain')
})

test('a missing entry waits for explicit exit and complete membership, with a stable follow-up key', () => {
  const exit = { request, tip: 'T', reason: 'removed by owner', complete: true,
    active: ['other'], open: true, removedWithoutLanding: true }
  const pending = confirmLanding(request, read())
  for (const change of [{ complete: false }, { active: ['E'] }, { reason: '' }, { open: false },
    { removedWithoutLanding: false }, { request: { ...request, entry: 'F' } }, { tip: 'another' }])
    assert.equal(confirmLanding(request, { ...read(), exit: { ...exit, ...change } }).kind, 'uncertain')
  const status = { ...read(), exit }
  const unrelated = link()
  unrelated.association.members = [b]
  const held = confirmLanding(request, read(unrelated))
  assert.equal(confirmLanding(request, status, held).kind, 'left')
  const left = confirmLanding(request, status, pending)
  assert.equal(left.kind, 'left')
  assert.equal(left.followUp.reason, exit.reason)
  assert.deepEqual(confirmLanding(request, status), left)
  assert.deepEqual(confirmLanding(request, read(), left), left)
})

test('the run view and Tickets can consume a confirmed squash without treating a successful exit as landing', () => {
  const scope = { project: 'game', run: 'r', attempt: 'X' }
  function consume(observation: LandingRead, closed = false) {
    const result = confirmLanding(request, observation)
    const view = qualifyReceipt({
      ...scope, events: [], through: 4, asOfMs: 20, maxAgeMs: 20, verificationScope: 'fixture', checks: [],
      terminal: { scope, position: 2, exit: 0, digest: 'digest' },
      merge: { repository: target.repo, target: 'main', change: '8', fromMs: 0, untilMs: 20,
        evidence: result.kind === 'landed' ? {
          repository: result.request.repo, target: result.target, commit: result.commit, targetReachable: true,
          position: 4, mergedMs: 15, members: result.verifiedMembers.map(m => String(m.pr)),
        } : null },
    })
    assert.ok(typeof view === 'object' && view.exit === 0)
    const ticket = decide({ ref: 'app/8', revision: 'r', generation: 'g', scope: target.repo, atMs: 20,
      evidence: { complete: true, closed, confirmedLaunch: true, attempt: 'stopped', owner: 'self',
        ready: true, granted: true, automatic: true, competingOffer: false, labels: [], children: [], steps: [],
        prs: [{ id: '8', head: a.head, base: request.base, state: view.mergeCommit ? 'merged' : 'checks' }],
        proof: view.mergeCommit ? 'merged' : null },
    })
    return { commit: view.mergeCommit, action: ticket.action, delivered: ticket.delivered }
  }
  assert.deepEqual(consume(read()), { commit: null, action: 'none', delivered: null })
  const another = read(link())
  another.history.branch = 'wrong'
  assert.deepEqual(consume(another), { commit: null, action: 'none', delivered: null })
  assert.deepEqual(consume(read(link())), { commit: 'S', action: 'close', delivered: null })
  assert.deepEqual(consume(read(link()), true), { commit: 'S', action: 'none', delivered: true })
})

test('Verify challenges an observer that trusts a PR number without its native repository', t => {
  const rows = ['fork', 'exact', 'moved', 'unrelated', 'empty'].flatMap(association =>
    ['main', 'elsewhere', 'gap'].flatMap(ancestry => ['success', 'cancelled'].map(result => ({
      label: [association, ancestry, result].join('/'), input: makeRead(association, ancestry, result),
      expected: association === 'exact' && ancestry === 'main' && result === 'success' ? 'landed' : 'uncertain',
    }))))
  const hash = (path: URL) => createHash('sha256').update(readFileSync(path)).digest('hex')
  const plan: Plan = {
    project: 'aiur', subject: 'Merge Queue', operation: 'confirmLanding', environment: 'fixture',
    digest: hash(new URL('./observe-landing.ts', import.meta.url)), harness: hash(new URL(import.meta.url)),
    rule: 'A squash belongs to this repository and exact approved PR on the intended target with protected evidence.',
    assumptions: 'The host authenticates the ordered ancestry, each association and protected test receipts.',
    method: 'typescript', checker: process.version, producer: 'local-comparison',
    bounds: 'Five native associations, three branch histories and two protected test results.', cases: 30,
    outside: 'Remote collection, journal persistence, provider enforcement, tracker writes and release.',
  }
  function makeRead(association: string, ancestry: string, result: string) {
    const mapping = link()
    mapping.test.result = result
    const input = read(mapping)
    if (ancestry === 'elsewhere') input.history.branch = 'release'
    if (ancestry === 'gap') input.history.path[1].parent = 'unknown'
    if (association === 'fork') mapping.association.repo = 'fork/project'
    if (association === 'moved') mapping.association.members[0].head = 'new'
    if (association === 'unrelated') mapping.association.members = [b]
    if (association === 'empty') mapping.association.members = []
    return input
  }
  const decideLanding = (input: LandingRead) => confirmLanding(request, input).kind
  function weaker(input: LandingRead) {
    input.mappings[0].association.repo = request.repo
    return decideLanding(input)
  }
  const table = { plan, rows, positive: 'exact/main/success',
    trace: { observationId: 'landing', attempt: 'local', evidence: 'squash-observation' },
    control: { label: 'fork/main/success', wrong: 'landed', run: weaker } }
  const actual = inspect(plan, [checkTable(table, decideLanding)])
  const fault = inspect(plan, [checkTable(table, weaker)])
  assert.equal(actual.status, 'passed', JSON.stringify(actual.failure ?? actual.reason))
  assert.equal(actual.checked, 30)
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: 'fork/main/success', expected: 'uncertain', actual: 'landed' })
  t.diagnostic(JSON.stringify({ digest: plan.digest, harness: plan.harness, checked: actual.checked, failure: fault.failure }))
})

test('contradictory observations of the same candidate cannot certify each other in either order', () => {
  const good = link(batch)
  for (const edit of [
    (m: Mapping) => { m.test.result = 'cancelled' },
    (m: Mapping) => { m.test.authorized = false },
    (m: Mapping) => { m.test.tree = 'different' },
    (m: Mapping) => { m.association.members = [b, a] },
  ]) {
    const conflict = link(batch)
    edit(conflict)
    for (const mappings of [[good, conflict], [conflict, good]]) {
      const pending = confirmLanding(batch, read(...mappings))
      assert.equal(pending.kind, 'uncertain')
      assert.deepEqual(pending.unresolved, [a, b])
      assert.equal(confirmLanding(batch, read(good), pending).kind, 'landed')
    }
  }
  assert.equal(confirmLanding(batch, read(good, structuredClone(good))).kind, 'landed')
})

test('disjoint target history does not mask an exit, and contradictory receipts never close a ticket', () => {
  const exit = { request, tip: 'T', reason: 'owner removed it', complete: true, active: ['F'], open: true, removedWithoutLanding: true }
  const conflict = confirmLanding(request, { ...read(link()), exit })
  assert.equal(conflict.kind, 'uncertain')
  assert.deepEqual(conflict.verifiedMembers, [])
  const other = link({ ...request, members: [b], key: 'other', entry: 'F' })
  assert.equal(confirmLanding(request, { ...read(other), exit }).kind, 'left')
  assert.equal(confirmLanding(request, { ...read(link(), other), exit }).kind, 'uncertain')
})

test('a native queue cannot silently switch to a direct merge or borrow a group without its entry', () => {
  const native = { ...request, action: 'merge_queue' as const }
  assert.equal(confirmLanding(native, read(link(native))).kind, 'uncertain')
  const missing = { ...native, entry: undefined, members: [a, b] }
  assert.equal(confirmLanding(missing, read(link(missing))).kind, 'uncertain')
})

test('an associated head can hold a retry before the provider returns its queue entry', () => {
  const result = read(link(request, [a, b]))
  const seen = observedHeads(request, result)
  assert.deepEqual(seen, { commit: 'S', members: [a, b] })
  assert.equal(observedHeads({ ...request, base: 'other' }, result), undefined)
  assert.equal(observedHeads({ ...request, branch: 'other' }, result), undefined)
  assert.equal(observedHeads({ ...request, repo: 'other' }, result), undefined)
  assert.equal(observedHeads(request, { ...result, history: { ...result.history, tip: 'unrelated' } }), undefined)
  const mapping = result.mappings[0]
  for (const changed of [{ commit: 'T' }, { base: 'other' }, { branch: 'other' }, { repo: 'other' }]) {
    const wrong = { ...mapping, association: { ...mapping.association, ...changed } }
    assert.equal(observedHeads(request, { ...result, mappings: [wrong] }), undefined)
  }
  if (seen) seen.members[0].head = 'different'
  assert.deepEqual(observedHeads(request, result), { commit: 'S', members: [a, b] })
})

test('a native group built from separate admissions must match every original entry in order', () => {
  const first = { ...request, action: 'merge_queue' as const }
  const second = { ...first, key: 'other', members: [b], entry: 'F', proofRefs: ['B'] }
  const admissions = [first, second]
  const receipts = admissions.map(plan => link(plan, [a, b]))
  const joined = { ...read(...receipts), admissions }
  for (const plan of admissions) {
    const landed = confirmLanding(plan, joined)
    assert.equal(landed.kind, 'landed')
    assert.deepEqual(landed.verifiedMembers, plan.members)
  }
  for (const update of [
    { admissions: undefined }, { admissions: [first] }, { mappings: [receipts[0]] },
    { admissions: [second, first] }, { admissions: [first, { ...second, policyRev: 'older' }] },
    { admissions: [first, { ...second, proofRefs: ['new'] }] }, { admissions: [first, first] },
  ]) assert.equal(confirmLanding(first, { ...joined, ...update }).kind, 'uncertain')
  const mixed = structuredClone(joined)
  mixed.mappings[1].test.result = 'cancelled'
  assert.equal(confirmLanding(first, mixed).kind, 'uncertain')
  assert.equal(confirmLanding(first, { ...joined, mappings: [...receipts, mixed.mappings[1]] }).kind, 'uncertain')
})
