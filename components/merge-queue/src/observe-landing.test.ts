import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { decide } from '../../group-tickets/src/decide.ts'
import { qualifyReceipt } from '../../run-snapshots/src/evidence.ts'
import type { ReviewRequest } from './enqueue.ts'
import { confirmLanding, observedHeads, type Submission, type LandingRead, type Mapping } from './observe-landing.ts'
import { resumeQueue, type QueueRecord } from './resume.ts'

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

/** Two or more admissions of one native group that the host landed as one commit per pull request, each tested with all before it. */
function chained(count = 2) {
  const admissions = [a, b, { pr: 10, head: 'C' }, { pr: 11, head: 'D' }].slice(0, count).map((m, i): Submission => ({
    ...request, action: 'merge_queue', key: 'K' + i, entry: 'E' + i, members: [m], proofRefs: ['proof-' + i] }))
  const members = admissions.flatMap(plan => plan.members), entries = admissions.map((_, i) => 'E' + i)
  const mappings = admissions.map((plan, i): Mapping => {
    const route = { kind: 'group' as const, sha: 'G' + i, entries: entries.slice(0, i + 1) }
    return structuredClone({
      test: { request: plan, members: members.slice(0, i + 1), tree: 'tree-' + i, route, result: 'success', authorized: true },
      association: { ...target, base: 'base', commit: 'S' + i, members: plan.members, route },
    })
  })
  const path = admissions.map((_, i) => ({ parent: i ? 'S' + (i - 1) : 'base', commit: 'S' + i, tree: 'tree-' + i }))
  return { admissions, mappings, history: { ...target, tip: 'S' + (count - 1), path } }
}
const landings = (plans: readonly Submission[], read: LandingRead) => plans.map(plan => {
  const result = confirmLanding(plan, read)
  return 'commit' in result ? result.kind + ' ' + result.commit : result.kind
})

test('a group with one commit per pull request credits each member at its own commit', () => {
  const group = chained(3)
  assert.deepEqual(landings(group.admissions, group), ['landed S0', 'landed S1', 'landed S2'])
})

type Chain = ReturnType<typeof chained>
const landed = ['landed S0', 'landed S1', 'landed S2'], held = 'uncertain'

test('doubt about the second commit holds it and all after it, also with a green last commit', () => {
  const cases: [string, string, (x: Chain) => void][] = [
    ['admission missing', 'success', x => { x.admissions.splice(1, 1) }],
    ['other approval', 'unverified', x => { x.mappings[1].test.request.proofRefs = ['older'] }],
    ['own check failed', 'failure', x => { x.mappings[1].test.result = 'failure' }],
    ['own check cancelled', 'cancelled', x => { x.mappings[1].test.result = 'cancelled' }],
    ['own check missing', 'missing', x => { x.mappings.splice(1, 1) }],
    ['second run of the same commit failed', 'failure', x => { x.mappings.push({ ...x.mappings[1], test: { ...x.mappings[1].test, result: 'failure' } }) }],
    ['check not authorized', 'unverified', x => { x.mappings[1].test.authorized = false }],
    ['another tree tested', 'unverified', x => { x.mappings[1].test.tree = 'other' }],
    ['tested without the first member', 'unverified', x => { x.mappings[1].test.members = [b] }],
    ['tested without the first entry', 'unverified', x => {
      x.mappings[1].test.route = x.mappings[1].association.route = { kind: 'group', sha: 'G1', entries: ['E1'] }
    }],
    ['head changed', 'missing', x => { x.mappings[1].association.members = [{ pr: 9, head: 'moved' }] }],
    ['another pull request on the commit', 'unverified', x => {
      x.mappings.push({ ...x.mappings[1], association: { ...x.mappings[1].association, members: [{ pr: 77, head: 'X' }] } })
    }],
    ['named on a later commit too', 'unverified', x => {
      x.mappings.push({ ...x.mappings[1], association: { ...x.mappings[1].association, commit: 'S2' } })
    }],
    ['foreign commit in between', 'unverified', x => {
      x.history.path.splice(1, 1, { parent: 'S0', commit: 'X', tree: 'x' }, { parent: 'X', commit: 'S1', tree: 'tree-1' })
    }],
  ]
  for (const [name, check, edit] of cases) {
    const group = chained(3), plans = [...group.admissions]
    edit(group)
    assert.deepEqual(landings(plans, group), ['landed S0', held, held], name)
    if (name !== 'admission missing') assert.equal(confirmLanding(plans[1], group).check?.result, check, name)
  }
  assert.deepEqual(landings(chained(3).admissions, chained(3)), landed)
})

test('in each of 27 combinations the credit ends at the first commit without its own green check', () => {
  const states = ['success', 'failure', 'missing']
  for (const x of states) for (const y of states) for (const z of states) {
    const group = chained(3), results = [x, y, z]
    group.mappings.forEach((row, i) => { row.test.result = results[i] })
    group.mappings = group.mappings.filter((_, i) => results[i] !== 'missing')
    const expected = x !== 'success' ? [held, held, held] : y !== 'success' ? [landed[0], held, held] : z !== 'success' ? [landed[0], landed[1], held] : landed
    assert.deepEqual(landings(group.admissions, group), expected, results.join())
  }
})

test('a moved base, a red first commit, another form of report or a conflicting order holds the whole group', () => {
  const cases: [string, (x: Chain) => void][] = [
    ['base moved', x => { x.history.path.splice(0, 1, { parent: 'base', commit: 'M', tree: 'm' }, { parent: 'M', commit: 'S0', tree: 'tree-0' }) }],
    ['first check failed', x => { x.mappings[0].test.result = 'failure' }],
    ['each commit names all pull requests so far', x => {
      x.mappings.forEach(row => { row.association.members = row.test.members })
    }],
    ['the last commit names the whole group', x => { x.mappings[2].association.members = x.mappings[2].test.members }],
    ['admissions in another order', x => { x.admissions.reverse() }],
    ['one check in another order', x => {
      const route = { kind: 'group' as const, sha: 'G2', entries: ['E1', 'E0', 'E2'] }
      x.mappings[2].test.route = x.mappings[2].association.route = route
    }],
    ['commits in another order', x => {
      x.mappings[1].association.commit = 'S2'
      x.mappings[2].association.commit = 'S1'
    }],
  ]
  for (const [name, edit] of cases) {
    const group = chained(3), plans = [...group.admissions]
    edit(group)
    assert.deepEqual(landings(plans, group), [held, held, held], name)
  }
})

test('a shared squash keeps its rule beside an earlier red run of one member', () => {
  const group = chained(2), route = { kind: 'group' as const, sha: 'G', entries: ['E0', 'E1'] }, members = [a, b]
  const shared = group.admissions.map((plan): Mapping => ({
    test: { request: plan, members, tree: 'tree-0', route, result: 'success', authorized: true },
    association: { ...target, base: 'base', commit: 'S0', members, route } }))
  const early = { ...group.mappings[0], test: { ...group.mappings[0].test, result: 'failure' } }
  const read = { ...group, mappings: [early, ...shared] }
  assert.deepEqual(landings(group.admissions, read), ['landed S0', 'landed S0'])
  assert.equal(confirmLanding(group.admissions[0], read).check, undefined)
  assert.deepEqual(landings(group.admissions, { ...read, mappings: [early, shared[0]] }), [held, held])
})

test('without the list of admissions only the first member can use its own evidence', () => {
  const { mappings, history, admissions } = chained(3)
  assert.deepEqual(landings(admissions, { mappings, history }), ['landed S0', held, held])
  assert.deepEqual(landings(admissions, { mappings: mappings.slice(1), history }), [held, held, held])
})

/** One saved record and a simulated provider that accepts every request once. */
function journal() {
  let saved = JSON.stringify([])
  const sent: string[] = [], plans = new Map<string, Submission>()
  const store = { transact<T>(decide: (record: QueueRecord) => T): T {
    const record: QueueRecord = { operations: new Map(JSON.parse(saved)) }, result = decide(record)
    saved = JSON.stringify([...record.operations])
    return result
  } }
  function ask(pr: number, key = String(pr), base = 'base'): ReviewRequest {
    const revision = { ...target, base, policyRev: 'P', pr, head: 'h' + pr }, check = { name: 'test', producer: 'ci' }
    return { key, provider: 'native', generation: 7, authorized: true, paused: false, authorityRef: 'grant', proofRefs: ['approval-' + key],
      mode: 'automatic', method: 'squash', admission: { ...target, base, policyRev: 'P', current: true, protected: true, required: [check],
        writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, members: [{
          pr, head: revision.head, author: 'writer', internal: true, draft: false, carried: [],
          review: { ...revision, approved: true, independentHuman: true }, checks: [{ ...revision, ...check, result: 'success' }] }] } }
  }
  /** Each open request asks the provider. Without an answer nothing is known. */
  async function observe(answer: (key: string, plans: Submission[]) => LandingRead | undefined = () => undefined, next: ReviewRequest[] = []) {
    const lines = await resumeQueue(store, {
      provider: 'native', atomic: true, async lookup() { return undefined },
      async enqueue(intent, allowed) {
        if (!allowed(next.find(item => item.key === intent.key)!)) return { intent, kind: 'refused', complete: true }
        sent.push(intent.key)
        return { intent, kind: 'queued', entry: 'E' + intent.key, complete: true }
      },
      async landing(plan) { plans.set(plan.key, plan); return answer(plan.key, [...plans.values()]) },
    }, next)
    return lines.map(({ key, state, commit, check }) => [key, state, commit, check && check.result].filter(Boolean).join(' '))
  }
  async function start(...prs: number[]) {
    await observe(undefined, prs.map(pr => ask(pr)))
    await observe()
    return [...plans.values()]
  }
  return { observe, start, ask, sent, saved: () => saved }
}

/** The provider's report for these saved submissions, in this order. */
function report(admissions: Submission[], edit: (x: Chain) => void = () => {}): LandingRead {
  const entries = admissions.map(plan => plan.entry!), members = admissions.flatMap(plan => plan.members), group = chained(admissions.length)
  group.admissions = [...admissions]
  group.mappings.forEach((row, i) => {
    const route = { kind: 'group' as const, sha: 'G' + i, entries: entries.slice(0, i + 1) }
    row.test = { ...row.test, request: admissions[i], members: members.slice(0, i + 1), route }
    row.association = { ...row.association, members: admissions[i].members, route }
  })
  edit(group)
  return group
}

test('the saved queue credits each member once, and a replay changes nothing', async () => {
  for (const readers of [['8', '9', '10'], ['10'], ['9', '8']]) {
    const q = journal(), plans = await q.start(8, 9, 10)
    const expected = ['8 landed S0 success', '9 landed S1 success', '10 landed S2 success']
    assert.deepEqual(await q.observe(key => readers.includes(key) ? report(plans) : undefined), expected)
    const before = q.saved()
    assert.deepEqual(await q.observe(() => report(plans)), expected)
    assert.equal(q.saved(), before)
    assert.deepEqual(q.sent, ['8', '9', '10'])
  }
})

test('a red second member stays visible and reserved until its own evidence is complete', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  const red = () => report(plans, x => { x.mappings[1].test.result = 'failure' })
  const expected = ['8 landed S0 success', '9 queued failure', '10 queued success']
  assert.deepEqual(await q.observe(red), expected)
  // A later exit cannot free work that the target already names.
  const exit = (key: string): LandingRead => {
    const plan = plans.find(item => item.key === key)!
    return { history: report(plans).history, mappings: [], exit: { request: plan, tip: 'S2', complete: true, active: [], open: true, removedWithoutLanding: true, reason: 'removed' } }
  }
  const other = journal(), same = await other.start(8, 9, 10)
  await other.observe(() => report(same, x => { x.mappings[1].test.result = 'failure' }))
  assert.deepEqual((await other.observe(key => key === '9' ? exit(key) : undefined, [other.ask(9, '9b')])).filter(line => line.startsWith('9')),
    ['9 contested failure', '9b blocked'])
  assert.deepEqual(await q.observe(() => report(plans), [q.ask(5)]), ['8 landed S0 success', '9 landed S1 success', '10 landed S2 success', '5 queued'])
})

test('an admission that this record does not hold stops the credit at its place', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  const changed = [plans[0], { ...plans[1], proofRefs: ['other'] }, plans[2]]
  assert.deepEqual(await q.observe(() => report(changed)), ['8 landed S0 success', '9 queued', '10 queued success'])
})

/** The keys with a saved landing receipt, whatever a line shows. */
const receipts = (q: ReturnType<typeof journal>) => (JSON.parse(q.saved()) as [string, { settlement?: { kind: string } }][])
  .filter(([, row]) => row.settlement?.kind === 'landed').map(([key]) => key)

/** The same group on another history: the member at `place` has landed as another commit. */
function rival(plans: Submission[], place: number) {
  return report(plans.slice(0, place + 1), x => {
    x.history.path[place].commit = x.history.tip = x.mappings[place].association.commit = 'R'
  })
}

test('a competing receipt holds its member and all after it, and those before it keep their credit, in both orders', async () => {
  for (const [place, expected] of [[0, ['8 contested', '9 contested', '10 contested']], [1, ['8 landed', '9 contested', '10 contested']]] as const) {
    for (const late of [true, false]) {
      // Member 11 never gets a check, so it stays open and receives the second report after the others have landed.
      const q = journal(), plans = await q.start(8, 9, 10, 11)
      const whole = () => report(plans, x => { x.mappings.pop() }), other = () => rival(plans, place)
      const first = await q.observe(late ? whole : other)
      if (late) assert.deepEqual(first.slice(0, 3), ['8 landed S0 success', '9 landed S1 success', '10 landed S2 success'])
      const lines = (await q.observe(late ? other : whole)).map(line => line.split(' ').slice(0, 2).join(' '))
      assert.deepEqual(lines.slice(0, 3), expected, place + ' ' + late)
      assert.match(lines[3], /^11 (contested|queued)$/)
      const before = q.saved()
      await q.observe(late ? other : whole)
      assert.equal(q.saved(), before)
    }
  }
})

test('a proven member never saves a receipt for one in doubt', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  await q.observe(key => key === '8' ? report(plans) : rival(plans, 1))
  assert.deepEqual(receipts(q), ['8'])
})

test('reports of opposite order put the whole group in doubt, whichever came first', async () => {
  for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10)
    const turned = () => report(plans, x => { x.admissions = [plans[1], plans[0], plans[2]] })
    // One open member is enough to receive the later report.
    const first = () => report(plans, x => { x.mappings[2].test.result = 'failure' })
    await q.observe(late ? first : turned)
    const states = (await q.observe(late ? turned : first)).map(line => line.split(' ').slice(0, 2).join(' '))
    assert.deepEqual(states, ['8 contested', '9 contested', '10 contested'])
    assert.deepEqual(receipts(q), late ? ['8', '9'] : [])
    assert.deepEqual(await q.observe(undefined, [q.ask(5)]).then(lines => lines.at(-1)), '5 queued')
  }
})
