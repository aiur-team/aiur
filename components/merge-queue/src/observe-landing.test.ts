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
    ['head changed', 'unverified', x => { x.mappings[1].association.members = [{ pr: 9, head: 'moved' }] }],
    ['another pull request on the commit', 'unverified', x => {
      x.mappings.push({ ...x.mappings[1], association: { ...x.mappings[1].association, members: [{ pr: 77, head: 'X' }] } })
    }],
    ['named on a later commit too', 'unverified', x => {
      x.mappings.push({ ...x.mappings[1], association: { ...x.mappings[1].association, commit: 'S2' } })
    }],
    ['the third commit names the second member too', 'unverified', x => { x.mappings[2].association.members = x.mappings[2].test.members.slice(1) }],
    ['reported for another base', 'missing', x => { x.mappings[1].association.base = 'older' }],
    ['check without a group commit', 'unverified', x => {
      x.mappings[1].test.route = x.mappings[1].association.route = { kind: 'group', sha: '', entries: ['E0', 'E1'] }
    }],
    ['the third entry on this commit too', 'unverified', x => {
      x.mappings.splice(1, 0, { ...x.mappings[2], association: { ...x.mappings[2].association, commit: 'S1' } })
    }],
    ['a check of an older generation in another order', 'unverified', x => {
      const old = structuredClone(x.mappings[1])
      old.test.request.generation = 6
      old.test.route = old.association.route = { kind: 'group', sha: 'old', entries: ['E1', 'E0'] }
      x.mappings.push(old)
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
    ['the second commit names the first member too', x => { x.mappings[1].association.members = [a, b] }],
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
  mappings[1].test.route = mappings[1].association.route = { kind: 'group', sha: 'G1', entries: ['E1', 'E0'] }
  assert.deepEqual(landings(admissions, { mappings, history }), [held, held, held])
})

/** One saved record and a simulated provider that accepts every request once. */
function journal(given = '[]') {
  let saved = given
  const sent: string[] = [], plans = new Map<string, Submission>()
  const store = { transact<T>(decide: (record: QueueRecord) => T): T {
    const record: QueueRecord = { operations: new Map(JSON.parse(saved)) }, result = decide(record)
    saved = JSON.stringify([...record.operations])
    return result
  } }
  function ask(pr: number, key = String(pr), base = 'base', head = 'h' + pr): ReviewRequest {
    const revision = { ...target, base, policyRev: 'P', pr, head }, check = { name: 'test', producer: 'ci' }
    return { key, provider: 'native', generation: 7, authorized: true, paused: false, authorityRef: 'grant', proofRefs: ['approval-' + key],
      mode: 'automatic', method: 'squash', admission: { ...target, base, policyRev: 'P', current: true, protected: true, required: [check],
        writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, members: [{
          pr, head: revision.head, author: 'writer', internal: true, draft: false, carried: [],
          review: { ...revision, approved: true, independentHuman: true }, checks: [{ ...revision, ...check, result: 'success' }] }] } }
  }
  /** Each open request asks the provider. Without an answer nothing is known. */
  async function observe(answer: (key: string, plans: Submission[]) => LandingRead | undefined | Promise<LandingRead | undefined> = () => undefined, next: ReviewRequest[] = []) {
    const lines = await resumeQueue(store, {
      provider: 'native', atomic: true, async lookup() { return undefined },
      async enqueue(intent, allowed) {
        if (!allowed(next.find(item => item.key === intent.key)!)) return { intent, kind: 'refused', complete: true }
        sent.push(intent.key)
        return { intent, kind: 'queued', entry: 'E' + intent.key.replace('r', ''), complete: true }
      },
      async landing(plan) { plans.set(plan.key, plan); return answer(plan.key, [...plans.values()]) },
    }, next)
    return lines.map(({ key, state, commit, check, contest }) => [key, state, commit, check?.result, check?.after && 'after ' + check.after,
      contest?.results && 'against ' + contest.results.map(row => row.commit + ' ' + row.result).join()].filter(Boolean).join(' '))
  }
  async function start(...prs: number[]) {
    await observe(undefined, prs.map(pr => ask(pr)))
    await observe()
    return [...plans.values()]
  }
  /** The submissions as the provider sees them. */
  const all = async () => { await observe(); return plans }
  return { observe, start, ask, sent, plans: all, saved: () => saved }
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

test('a held member names the first earlier one that holds it', () => {
  const group = chained(3)
  group.mappings[1].test.result = 'failure'
  assert.deepEqual(group.admissions.map(plan => confirmLanding(plan, group).check), [
    { commit: 'S0', result: 'success' }, { commit: 'S1', result: 'failure' }, { commit: 'S2', result: 'success', after: 'K1' }])
})

test('a direct caller keeps a saved exit when a later list still names that member', () => {
  const group = chained(2), plan = group.admissions[1], short = { ...group.history, path: group.history.path.slice(0, 1), tip: 'S0' }
  const left = confirmLanding(plan, { history: short, mappings: [], exit: { request: plan, tip: 'S0', complete: true, active: [], open: true,
    removedWithoutLanding: true, reason: 'removed' } })
  assert.equal(left.kind, 'left')
  assert.deepEqual(confirmLanding(plan, { ...group, history: short, mappings: group.mappings.slice(0, 1) }, left), left)
})

test('a report without a result is incomplete, and a later green one can still prove the member', async () => {
  const q = journal(), plans = await q.start(8, 9)
  assert.deepEqual(await q.observe(() => report(plans, x => { x.mappings[1].test.result = '' })), ['8 landed S0 success', '9 queued missing'])
  assert.deepEqual(await q.observe(() => report(plans)), ['8 landed S0 success', '9 landed S1 success'])
})

test('the saved queue credits each member once, and a replay changes nothing', async () => {
  for (const readers of [['8', '9', '10'], ['10'], ['9', '8']]) {
    const q = journal(), plans = await q.start(8, 9, 10)
    const expected = ['8 landed S0 success', '9 landed S1 success', '10 landed S2 success']
    assert.deepEqual(await q.observe(key => readers.includes(key) ? report(plans) : undefined), expected)
    const before = q.saved()
    assert.deepEqual(await q.observe(() => report(plans)), expected)
    assert.equal(q.saved(), before)
    assert.deepEqual(await journal(before).observe(), expected) // A finished landing needs no new read.
    assert.deepEqual(q.sent, ['8', '9', '10'])
  }
})

test('a red second member stays visible and reserved, and a later green report alone does not clear it', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  const red = () => report(plans, x => { x.mappings[1].test.result = 'failure' })
  const expected = ['8 landed S0 success', '9 queued failure', '10 queued success after 9']
  assert.deepEqual(await q.observe(red), expected)
  // A later exit cannot free work that the target already names.
  const other = journal(), same = await other.start(8, 9, 10)
  await other.observe(() => report(same, x => { x.mappings[1].test.result = 'failure' }))
  assert.deepEqual((await other.observe(key => key === '9' ? departed(same, key) : undefined, [other.ask(9, '9b')])).filter(line => line.startsWith('9')),
    ['9 contested failure', '9b blocked'])
  assert.deepEqual(brief(await q.observe(() => report(plans), [q.ask(5)])), ['8 landed', '9 contested', '10 contested', '5 queued'])
})

test('an admission that this record does not hold stops the credit at its place', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  const changed = [plans[0], { ...plans[1], proofRefs: ['other'] }, plans[2]]
  assert.deepEqual(await q.observe(() => report(changed)), ['8 landed S0 success', '9 queued', '10 queued success after 9'])
})

/** The keys with a saved landing receipt, whatever a line shows. */
const receipts = (q: ReturnType<typeof journal>) => (JSON.parse(q.saved()) as [string, { settlement?: { kind: string } }][])
  .filter(([, row]) => row.settlement?.kind === 'landed').map(([key]) => key)

/** Give each commit from this place on another name. */
function branchOff(x: Chain, from: number) {
  x.history.path.forEach((row, i) => { if (i >= from) row.commit = 'R' + i; if (i) row.parent = x.history.path[i - 1].commit })
  x.mappings.forEach((row, i) => { row.association.commit = x.history.path[i].commit })
  x.history.tip = x.history.path.at(-1)!.commit
}

/** The same group on another history: the member at `place` has landed as another commit. */
const rival = (plans: Submission[], place: number) => report(plans.slice(0, place + 1), x => branchOff(x, place))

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

/** The provider's word that this request left the queue, on a history up to S`upTo`. Its own read names nothing. */
function departed(plans: Submission[], key: string, upTo = 2): LandingRead {
  const path = report(plans).history.path.slice(0, upTo + 1), tip = path.at(-1)!.commit
  return { history: { ...target, path, tip }, mappings: [], exit: { request: plans.find(plan => plan.key === key)!, tip,
    complete: true, active: [], open: true, removedWithoutLanding: true, reason: 'removed' } }
}
const brief = (lines: string[]) => lines.map(line => line.split(' ').slice(0, 2).join(' '))

test('a pull request that any later commit names is never offered again after an exit, in both orders', async () => {
  const named: [string, (x: Chain) => void][] = [
    ['no check data', x => { x.mappings[1] = { association: x.mappings[1].association } as Mapping }],
    ['two pull requests on the commit', x => { x.mappings[1].association.members = x.mappings[1].test.members }],
    ['tested without it', x => { x.mappings[1].test.members = x.mappings[0].test.members }],
    ['no group route', x => { x.mappings[1].test.route = x.mappings[1].association.route = { kind: 'direct' } }],
    ['a foreign pull request beside it', x => { x.mappings[1].association.members = [x.mappings[1].association.members[0], { pr: 77, head: 'X' }] }],
    ['shared first commit', x => { x.mappings[0].association.members = [x.mappings[0].association.members[0], { pr: 77, head: 'X' }] }],
  ]
  for (const [name, edit] of named) for (const order of ['name exit', 'exit name', 'together']) {
    const q = journal(), plans = await q.start(8, 9, 10)
    const names = (key: string) => key === '8' ? report(plans, edit) : undefined
    const leaves = (key: string) => key === '9' ? departed(plans, '9') : undefined
    if (order === 'together') await q.observe(key => names(key) ?? leaves(key))
    else for (const step of order === 'name exit' ? [names, leaves] : [leaves, names]) await q.observe(step)
    const lines = brief(await q.observe(undefined, [q.ask(9, '9b')]))
    assert.deepEqual([lines[1], lines.at(-1)], ['9 contested', '9b blocked'], name + ', ' + order)
    assert.deepEqual(q.sent, ['8', '9', '10'], name + ', ' + order)
  }
})

test('a saved exit stays when the group list still names it, and a later landing contests it in any order', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  await q.observe(key => key === '9' ? departed(plans, '9', 0) : undefined)
  const early = () => report(plans, x => { x.history.path.splice(1); x.history.tip = 'S0'; x.mappings.splice(1) })
  assert.deepEqual(brief(await q.observe(early)), ['8 landed', '9 left', '10 queued'])
  assert.deepEqual(brief(await q.observe(undefined, [q.ask(9, '9b', 'S0')])).slice(1), ['9 left', '10 queued', '9b queued'])
  for (const red of [true, false]) {
    const other = journal(), own = await other.start(8, 9, 10)
    await other.observe(key => key === '9' ? departed(own, '9', 0) : undefined)
    await other.observe(undefined, [other.ask(9, '9b', 'S0')])
    const group = (edit?: (x: Chain) => void) => (key: string) => key === '9b' ? undefined : report(own, edit)
    if (red) await other.observe(group(x => { x.mappings[1].test.result = 'failure' }))
    assert.deepEqual(brief(await other.observe(group())), ['8 landed', '9 contested', '10 contested', '9b queued'], 'red first ' + red)
  }
})

test('red and green reports of one commit are a disagreement, in both orders and in one pass', async () => {
  const expected = ['8 landed S0 success', '9 contested S1', '10 contested S2', '11 contested']
  for (const bad of ['failure', 'timed_out', 'unknown']) for (const order of ['green red', 'red green', 'together']) {
    const q = journal(), plans = await q.start(8, 9, 10, 11)
    const answer = (result: string) => report(plans, x => { x.mappings[1].test.result = result; x.mappings.pop() })
    if (order === 'together') await q.observe(key => answer(key === '11' ? bad : 'success'))
    else for (const word of order.split(' ')) await q.observe(() => answer(word === 'red' ? bad : 'success'))
    const lines = await q.observe()
    assert.deepEqual(brief(lines), expected.map(line => line.split(' ').slice(0, 2).join(' ')), order)
    assert.match(lines[1], new RegExp('against S1 ' + bad))
    assert.deepEqual(receipts(q), order === 'green red' ? ['8', '9', '10'] : ['8'])
  }
})

test('another later history disputes every member that it names elsewhere, also without a check', async () => {
  for (const result of ['failure', 'missing', 'success']) for (const place of [0, 1]) for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11), first = () => report(plans, x => { x.mappings.pop() })
    const second = () => report(plans, x => {
      branchOff(x, place)
      if (result === 'missing') x.mappings[place] = { association: x.mappings[place].association } as Mapping
      else x.mappings[place].test.result = result
      x.mappings.pop()
    })
    for (const step of late ? [first, second] : [second, first]) await q.observe(step)
    assert.deepEqual(brief(await q.observe()), [place ? '8 landed' : '8 contested', '9 contested', '10 contested', '11 contested'], [result, place, late].join())
    assert.deepEqual(receipts(q).includes('9'), late || (result === 'success'))
  }
})

test('two open members in doubt still prove the one before them, also after a restart', async () => {
  for (const order of [['9', '10'], ['10', '9']]) for (const restart of [true, false]) {
    let q = journal()
    const plans = await q.start(8, 9, 10), answer = (key: string) => key === order[0] ? report(plans) : key === order[1] ? report(plans, x => branchOff(x, 1)) : undefined
    if (restart) q = await cut(q, answer)
    if (restart) assert.deepEqual(receipts(q), [])
    assert.deepEqual(brief(await q.observe(answer)), ['8 landed', '9 contested', '10 contested'])
    assert.deepEqual(receipts(q), ['8'])
  }
})

test('a member that landed before its group was known is disputed like any other, in both orders', async () => {
  const bare = (x: Chain, i: number) => { x.mappings[i] = { association: x.mappings[i].association } as Mapping }
  const alone = (plans: Submission[]) => ({ ...report(plans.slice(0, 1)), admissions: undefined })
  // Only two observations, then the same with a complete report after them.
  for (const order of [[0, 1], [1, 0]]) for (const red of [false, true]) {
    const q = journal(), plans = await q.start(8, 9)
    const steps = [(key: string) => key === '8' ? alone(plans) : undefined, (key: string) => key !== '9' ? undefined : report(plans, x => {
      if (red) x.mappings[0].test.result = 'failure'
      else { branchOff(x, 0); bare(x, 0) }
    })]
    let lines: string[] = []
    for (const i of order) lines = await q.observe(steps[i])
    assert.deepEqual(brief(lines), ['8 contested', '9 contested'], order + ' ' + red)
    assert.deepEqual(brief(await q.observe(() => report(plans))), ['8 contested', '9 contested'], order + ' ' + red)
  }
})

test('a red check counts in any incomplete form, whoever reports it', async () => {
  const forms: [string, (row: Mapping) => void][] = [
    ['direct route', row => { row.test.route = { kind: 'direct' } }], ['no route', row => { Reflect.deleteProperty(row.test, 'route') }],
    ['tested the first member only', row => { row.test.members = row.test.members.slice(0, 1) }], ['no tested members', row => { row.test.members = [] }],
    ['commit names nobody', row => { row.association.members = [] }],
  ]
  for (const [name, form] of forms) for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11)
    const green = (key: string) => key === '8' ? report(plans.slice(0, 3)) : undefined
    const red = (key: string) => key !== '11' ? undefined : report(plans.slice(0, 3), x => { x.mappings[1].test.result = 'failure'; form(x.mappings[1]) })
    for (const step of late ? [green, red] : [red, green]) await q.observe(step)
    const lines = await q.observe()
    assert.deepEqual(brief(lines), ['8 landed', '9 contested', '10 contested', '11 queued'], name + ' ' + late)
    assert.match(lines[0], /^8 landed S0 success$/)
  }
})

test('a list in another order than the commits disputes the group, also if its reader is not in it', async () => {
  for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11), green = (key: string) => key === '8' ? report(plans.slice(0, 3)) : undefined
    const turned = (key: string) => key !== '11' ? undefined : report(plans.slice(0, 3), x => { x.admissions = [plans[1], plans[0], plans[2]] })
    for (const step of late ? [green, turned] : [turned, green]) await q.observe(step)
    assert.deepEqual(brief(await q.observe()), ['8 contested', '9 contested', '10 contested', '11 queued'])
  }
})

/** 8 and 9 landed together as S0, which is also the first commit of their chain. */
function squashed(plans: Submission[]): LandingRead {
  const two = plans.slice(0, 2), members = two.flatMap(plan => plan.members), route = { kind: 'group' as const, sha: 'G', entries: two.map(plan => plan.entry!) }
  return { admissions: two, history: { ...target, tip: 'S0', path: [{ parent: 'base', commit: 'S0', tree: 'tree-0' }] }, mappings: two.map(request => ({
    test: { request, members, tree: 'tree-0', route, result: 'success', authorized: true },
    association: { ...target, base: 'base', commit: 'S0', members, route } })) }
}

test('a squash and a chain of the same work are contested in both orders, after one read, also from a reader outside', async () => {
  for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 11)
    const squash = (key: string) => key !== '11' ? squashed(plans) : undefined, chain = (key: string) => key === '11' ? report(plans.slice(0, 2)) : undefined
    let lines: string[] = []
    for (const step of late ? [squash, chain] : [chain, squash]) lines = await q.observe(step)
    assert.deepEqual(brief(lines), ['8 contested', '9 contested', '11 queued'], String(late))
    assert.deepEqual(brief(await q.observe(chain)), ['8 contested', '9 contested', '11 queued'])
  }
})

test('another path to the place of a member disputes it and all after it, and a shorter path does not', async () => {
  for (const [from, length, expected] of [[1, 3, ['8 landed', '9 contested', '10 contested']], [0, 3, ['8 contested', '9 contested', '10 contested']],
    [0, 1, ['8 contested', '9 contested', '10 contested']], [3, 1, ['8 landed', '9 landed', '10 landed']], [3, 2, ['8 landed', '9 landed', '10 landed']]] as const) {
    for (const late of [true, false]) {
      const q = journal(), plans = await q.start(8, 9, 10, 11)
      const whole = (key: string) => key === '8' ? report(plans.slice(0, 3)) : undefined
      // Only the last commit of this path names anybody.
      const other = (key: string) => key !== '11' ? undefined : report(plans.slice(0, 3), x => {
        branchOff(x, from)
        x.history.path = x.history.path.slice(0, length)
        x.history.tip = x.history.path[length - 1].commit
        x.mappings = [x.mappings[length - 1]]
      })
      for (const step of late ? [whole, other] : [other, whole]) await q.observe(step)
      assert.deepEqual(brief(await q.observe()).slice(0, 3), expected, [from, length, late].join())
    }
  }
})

test('a first commit alone is a path too, and a squash stays beside an unproven path', async () => {
  const other = (plans: Submission[]) => report(plans.slice(0, 2), x => {
    branchOff(x, 0)
    x.mappings.splice(0, 1)
  })
  for (const late of [true, false]) for (const shared of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 11)
    const first = (key: string) => key === '11' ? undefined : shared ? squashed(plans) : key === '8' ? { ...report(plans.slice(0, 1)), admissions: undefined } : undefined
    const second = (key: string) => key === '11' ? other(plans) : undefined
    for (const step of late ? [first, second] : [second, first]) await q.observe(step)
    assert.deepEqual(brief(await q.observe()).slice(0, 2), shared ? ['8 landed', '9 landed'] : ['8 contested', '9 contested'], late + ' ' + shared)
  }
})

test('a name on a later commit of the same path disputes a proven member in both orders', async () => {
  for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11)
    const whole = (key: string) => key === '8' ? report(plans.slice(0, 3)) : undefined
    const twice = (key: string) => key === '11' ? report(plans.slice(0, 3), x => { x.mappings[2].association.members = x.mappings[2].test.members.slice(1) }) : undefined
    for (const step of late ? [whole, twice] : [twice, whole]) await q.observe(step)
    assert.deepEqual(brief(await q.observe()), ['8 landed', '9 contested', '10 contested', '11 queued'], String(late))
  }
})

test('a later commit that names the first member too holds it, with and without the list', async () => {
  for (const listed of [true, false]) {
    const edit = (x: Chain) => { x.mappings[1].association.members = x.mappings[1].test.members; if (!listed) Reflect.deleteProperty(x, 'admissions') }
    const group = chained(2), plans = group.admissions
    edit(group)
    assert.deepEqual(landings(plans, group), [held, held])
    const q = journal(), own = await q.start(8, 9)
    assert.deepEqual(brief(await q.observe(() => report(own, edit))).map(line => line.includes('landed')), [false, false])
  }
})

/** Stop after every open request has reported and before anything is settled. Then open the saved record again. */
async function cut(q: ReturnType<typeof journal>, answer: (key: string) => LandingRead | undefined) {
  let saved = ''
  // The last request reports nothing, so the record it meets holds every report.
  await q.observe(key => { saved = q.saved(); return answer(key) })
  return journal(saved)
}

test('a longer report counts although a shorter one in the same pass settles its reader', async () => {
  for (const [short, long] of [['8', '9'], ['9', '8']]) for (const stop of [false, true]) {
    let q = journal()
    const plans = await q.start(8, 9, 10, 11), answer = (key: string) => key === short ? report(plans.slice(0, 2)) : key === long ? report(plans.slice(0, 3)) : undefined
    if (stop) q = await cut(q, answer)
    assert.deepEqual(await q.observe(stop ? undefined : answer), [...stop ? ['8 queued success', '9 queued success', '10 queued success'] : ['8 landed S0 success', '9 landed S1 success', '10 landed S2 success'], '11 queued'])
    assert.deepEqual(q.sent, stop ? [] : ['8', '9', '10', '11'])
  }
})

test('a check without a verdict is not green and speaks against nothing, in both orders', async () => {
  for (const word of ['queued', 'pending', 'in_progress', 'running', 'waiting', 'requested', 'cancelled', 'skipped', 'neutral']) for (const order of [[word, 'success'], ['success', word]]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11), seen: string[] = []
    for (const result of order) seen.push((await q.observe(() => report(plans, x => { x.mappings[1].test.result = result; x.mappings.pop() })))[1])
    assert.deepEqual(seen, [word === order[0] ? '9 queued ' + word : '9 landed S1 success', '9 landed S1 success'])
  }
})

test('an empty result hides no failure, in both orders', async () => {
  for (const order of [['failure', ''], ['', 'failure']]) {
    const q = journal(), plans = await q.start(8, 9, 10)
    for (const result of order) await q.observe(() => report(plans, x => { x.mappings[1].test.result = result }))
    assert.deepEqual(await q.observe(), ['8 landed S0 success', '9 queued failure', '10 queued success after 9'])
  }
})

test('after a restart without a new answer no saved report gives credit, and a complete one only waits for an own read', async () => {
  const cases: [string, string[], (plans: Submission[]) => Record<string, LandingRead>][] = [
    ['complete', ['8 queued success', '9 queued success', '10 queued success'], p => ({ 8: report(p) })],
    ['failed', ['8 queued success', '9 queued failure', '10 queued success after 9'], p => ({ 8: report(p, x => { x.mappings[1].test.result = 'failure' }) })],
    ['no result', ['8 queued success', '9 queued missing', '10 queued success after 9'], p => ({ 8: report(p, x => { x.mappings[1].test.result = '' }) })],
    ['another approval', ['8 queued success', '9 queued', '10 queued success after 9'], p => ({ 8: report([p[0], { ...p[1], proofRefs: ['older'] }, p[2]]) })],
    ['conflicting', ['8 queued success', '9 contested', '10 contested'], p => ({ 8: report(p), 9: rival(p, 1) })],
    ['failed elsewhere', ['8 queued success', '9 contested', '10 contested'], p => ({ 8: report(p), 9: report(p, x => { x.mappings[1].test.result = 'failure' }) })],
    ['complete beside an unfinished one', ['8 queued success', '9 queued success', '10 queued success'], p => ({ 8: report(p, x => { x.mappings[1].test.result = 'pending' }), 9: report(p) })],
    ['left in the same report', ['8 queued success', '9 queued unverified', '10 queued success after 9'], p => ({ 8: { ...report(p), exit: departed(p, '9').exit } })],
    ['left and landed', ['8 queued success', '9 contested', '10 contested'], p => ({ 8: report(p), 9: departed(p, '9', 0) })],
  ]
  for (const [name, expected, reports] of cases) {
    const q = journal(), plans = await q.start(8, 9, 10, 11), given = reports(plans.slice(0, 3)), again = await cut(q, key => given[key]), lines = await again.observe()
    lines.slice(0, 3).forEach((line, i) => assert.ok(line === expected[i] || (expected[i].endsWith('contested') && line.startsWith(expected[i] + ' ')), name + ': ' + line))
    assert.deepEqual([again.sent, receipts(again)], [[], expected.filter(line => line.includes('landed')).map(line => line.split(' ')[0])], name)
    const saved = again.saved()
    await again.observe(undefined, name === 'complete' ? [again.ask(9, '9b', 'S1')] : []).then(() => assert.deepEqual(again.sent, [], name))
    if (name !== 'left and landed') assert.equal(again.saved(), saved, name)
    if (name !== 'complete') continue
    const bare = journal(saved), alone = { ...report(plans.slice(0, 1)), admissions: undefined }
    assert.deepEqual(brief(await bare.observe(key => key === '8' ? alone : undefined, [bare.ask(8, '8b', 'S1'), bare.ask(9, '9b', 'S1')])), ['8 landed', '9 queued', '10 queued', '11 queued', '8b queued', '9b blocked'])
    assert.match((await again.observe(() => report(plans.slice(0, 3)), [again.ask(9, '9b', 'S1')])).at(-1)!, /^9b queued/)
  }
})

test('a caller sends nothing for a landing that its own reads do not prove, and a later conflict still counts', async () => {
  for (const [late, state] of [['failure', 'contested'], ['success', 'landed']]) for (const older of [false, true]) {
    const q = journal(), plans = await q.start(8, 9, 10), other = report([plans[0], { ...plans[1], proofRefs: ['older'] }, plans[2]])
    let second: string[] = []
    // The first caller still waits for the answer to 9. The second one gets no answer, or one for an older approval of 9.
    await q.observe(async key => {
      if (key === '9') second = brief(await q.observe(() => older ? other : undefined, [q.ask(9, '9b', 'S1'), q.ask(7)]))
      return key === '8' ? report(plans) : key === '9' ? report(plans, x => { x.mappings[1].test.result = late }) : undefined
    })
    assert.deepEqual(second, [older ? '8 landed' : '8 queued', '9 queued', '10 queued', '7 queued', '9b blocked'])
    assert.deepEqual(brief(await q.observe(undefined, [q.ask(9, '9b', 'S1')])).slice(0, 3), ['8 landed', '9 ' + state, '10 ' + state])
    assert.equal(q.sent.includes('9b'), late === 'success')
  }
})

test('a saved report of an earlier admission credits no later one of the same pull request', async () => {
  for (const [name, head, base] of [['again', 'h9', 'base'], ['new head', 'new', 'base'], ['new base', 'h9', 'S0']]) {
    const q = journal(), plans = await q.start(8, 9, 10), next = q.ask(9, '9b', base, head)
    await q.observe(key => key === '9' ? departed(plans, '9', 0) : undefined)
    assert.ok((await q.observe(undefined, [next, q.ask(11)])).includes('9b queued'), name)
    const again = await cut(q, key => key === '8' ? report(plans) : undefined)
    assert.deepEqual(brief(await again.observe()), ['8 queued', '9 contested', '10 contested', '9b queued', '11 queued'], name)
    assert.deepEqual([again.sent, receipts(again)], [[], []], name)
  }
})

test('a saved exit still waits for a finished pass after a restart', async () => {
  const q = journal(), plans = await q.start(8, 9, 11), again = await cut(q, key => key === '8' ? report(plans.slice(0, 1)) : key === '9' ? departed(plans, '9', 0) : undefined)
  const states = brief(await again.observe(undefined, [again.ask(9, '9b', 'S0')]))
  assert.deepEqual([states[1], states.at(-1)], ['9 left', '9b queued'])
})

test('a red check speaks against its commit, whatever request it names, also before the entry is known', async () => {
  for (const strip of [(row: Mapping) => { Reflect.deleteProperty(row.test, 'request') }, (row: Mapping) => { row.test.request.key = 'x' }]) for (const result of ['failure', 'success']) for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 10, 11), green = (key: string) => key === '8' ? report(plans.slice(0, 3)) : undefined
    const red = (key: string) => key !== '11' ? undefined : report(plans.slice(0, 3), x => { x.mappings[1] = structuredClone(x.mappings[1]); x.mappings[1].test.result = result; strip(x.mappings[1]) })
    for (const step of late ? [green, red] : [red, green]) await q.observe(step)
    // A success without its request, or with another one, proves nothing and says nothing against the commit.
    const state = result === 'success' ? 'landed' : 'contested'
    assert.deepEqual(brief(await q.observe()), ['8 landed', '9 ' + state, '10 ' + state, '11 queued'])
  }
  const q = journal(), plans = await q.start(8, 9), rows = JSON.parse(q.saved()), known = rows[1][1].observation
  rows[1][1].observation = { kind: 'uncertain', intent: known.intent }
  const lost = journal(JSON.stringify(rows))
  await lost.observe(key => key === '8' ? report(plans, x => { x.mappings[1].test.result = 'failure' }) : undefined)
  const found = JSON.parse(lost.saved())
  found[1][1].observation = known
  assert.deepEqual(brief(await journal(JSON.stringify(found)).observe(() => report(plans))), ['8 landed', '9 contested'])
})

test('the queue can change the order until the first member has landed', async () => {
  const q = journal(), plans = await q.start(8, 9, 10), [x, y, z] = plans
  await q.observe(key => key === '8' ? { admissions: plans, mappings: [], history: { ...target, path: [], tip: 'base' } } : undefined)
  assert.deepEqual(brief(await q.observe(() => report([y, x, z]))), ['8 landed', '9 landed', '10 landed'])
  const other = journal(), own = await other.start(8, 9, 10)
  await other.observe(() => report(own, one => { one.history.path.length = one.mappings.length = 1; one.history.tip = 'S0' }))
  assert.deepEqual(brief(await other.observe(() => report([own[0], own[2], own[1]]))), ['8 contested', '9 contested', '10 contested'])
})

test('a path counts without any name on it, and only for its own base', async () => {
  for (const [path, expected] of [[['X'], ['8 contested', '9 contested']], [['S0', 'X'], ['8 landed', '9 contested']]] as const) for (const late of [true, false]) {
    const q = journal(), plans = await q.start(8, 9, 11), whole = (key: string) => key === '8' ? report(plans.slice(0, 2)) : undefined
    const bare = (key: string) => key !== '11' ? undefined : { mappings: [], history: { ...target, tip: path.at(-1)!, path: path.map((commit, i) => ({ parent: i ? path[i - 1] : 'base', commit, tree: 't' })) } }
    for (const step of late ? [whole, bare] : [bare, whole]) await q.observe(step)
    assert.deepEqual(brief(await q.observe()).slice(0, 2), expected)
  }
  // A name far out keeps its path, so nobody takes it for the first commit.
  const far = journal(), own = await far.start(8, 9, 11), long = report(own, x => { x.mappings.splice(2); x.history.path[2].commit = 'Y' })
  for (const [parent, commit] of [['Y', 'Z'], ['Z', 'W']]) long.history.path = [...long.history.path, { parent, commit, tree: 't' }]
  await far.observe(() => ({ ...long, history: { ...long.history, tip: 'W' }, mappings: [...long.mappings, { association: { ...target, base: 'base', commit: 'W', members: own[2].members, route: { kind: 'direct' } } } as unknown as Mapping] }))
  assert.deepEqual(brief(await far.observe()), ['8 landed', '9 landed', '11 queued'])
  const q = journal(), plans = await q.start(8, 9)
  await q.observe(() => report(plans))
  await q.observe(undefined, [q.ask(6, '6', 'S1'), q.ask(7, '7', 'S1')])
  for (const members of ['x', 0]) await q.observe(() => ({ ...report(plans), admissions: [{ ...plans[0], members }, plans[1]] } as unknown as LandingRead))
  const later = (await q.plans()).values().toArray().slice(2), rename = (text: string) => text.replaceAll('"S', '"Q').replaceAll('"base":"base"', '"base":"S1"').replaceAll('"parent":"base"', '"parent":"S1"').replaceAll('"Q1","policyRev', '"S1","policyRev')
  assert.deepEqual(brief(await q.observe(() => JSON.parse(rename(JSON.stringify(report(later)))))), ['8 landed', '9 landed', '6 landed', '7 landed'])
})

test('the same entry names on another branch are another group', async () => {
  const q = journal(), plans = await q.start(8, 9), release = { branch: 'release' }
  const other = [q.ask(9, 'r9'), q.ask(8, 'r8')].map(item => {
    const admission = { ...item.admission, ...release, members: item.admission.members.map(m => ({ ...m, review: { ...m.review, ...release }, checks: m.checks.map(x => ({ ...x, ...release })) })) }
    return { ...item, admission }
  })
  await q.observe(undefined, other)
  const own = await q.plans()
  const there = () => report([own.get('r9')!, own.get('r8')!], x => {
    x.history.branch = 'release'
    x.mappings.forEach(row => { row.association.branch = 'release' })
  })
  assert.deepEqual(brief(await q.observe(key => key.startsWith('r') ? there() : report(plans))), ['8 landed', '9 landed', 'r9 landed', 'r8 landed'])
})

test('a saved uncertain result keeps the first commit that named the member', () => {
  const red = (commit: string) => { const x = chained(2); x.mappings[1].test.result = 'failure'; x.history.path[1].commit = x.history.tip = x.mappings[1].association.commit = commit; return x }
  const plan = chained(2).admissions[1], first = confirmLanding(plan, red('S1')), second = confirmLanding(plan, red('R1'), first)
  assert.deepEqual(second.kind === 'uncertain' && second.observed?.commit, 'S1')
})

test('a record from before these fields reads and prints as it did', async () => {
  const q = journal(), [plan] = await q.start(8)
  const single = { ...report([plan]), admissions: undefined }
  await q.observe(() => single)
  assert.doesNotMatch(q.saved(), /"(orders|results|check)":[{[]"?(commit|E)/)
  const before = q.saved()
  assert.deepEqual(await q.observe(), ['8 landed S0'])
  assert.equal(q.saved(), before)
})

test('a follow-up on the moved base can land as the later commit without disputing the earlier exit', async () => {
  const q = journal(), plans = await q.start(8, 9, 10)
  await q.observe(key => key === '9' ? departed(plans, '9', 0) : undefined)
  await q.observe(undefined, [q.ask(9, '9b', 'S0')])
  await q.observe(key => key !== '10' ? undefined : report(plans, x => {
    x.mappings.splice(1)
    x.mappings.push({ association: { ...target, base: 'S0', commit: 'S1', members: plans[1].members, route: { kind: 'direct' } } } as unknown as Mapping)
  }))
  assert.deepEqual(brief(await q.observe()), ['8 landed', '9 left', '10 queued', '9b queued'])
})
