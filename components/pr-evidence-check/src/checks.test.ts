import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectCandidate, latestChecks, type CandidateReader, type CheckPage, type CheckRule, type CheckRun } from './checks.ts'
import { verify } from './verify.ts'

// All pages are simulated. No live provider was read.
const repo = 'owner/game', head = 'B', rule: CheckRule = { context: 'tests', producer: 'actions' }
const group = { workflow: 'ci.yml', event: 'merge_group', ref: 'refs/heads/queue/main/pr-7' }
const green: CheckRun = { repo, sha: head, context: 'tests', producer: 'actions', attempt: 'a1', order: 1, result: 'success' }
const run = (attempt: string, order: number, result: string, change: Partial<CheckRun> = {}): CheckRun => ({ ...green, attempt, order, result, ...change })
/** The reader names each field, also the absent ones. */
const full = ({ trigger, ...one }: CheckRun): CheckRun => ({ pr: undefined, scopeHash: undefined, policyRev: undefined, checkRef: undefined, ...one, ...(trigger && { trigger }) })
/** One listing, with each row on its own page. */
const paged = (...runs: CheckRun[]): CheckPage[] => runs.length ? runs.map((one, i) => ({ runs: [one], total: runs.length,
  ...(i > 0 && { cursor: 'p' + i }), ...(i + 1 < runs.length && { next: 'p' + (i + 1) }) })) : [{ runs: [] }]
const orders = <T,>(list: readonly T[]): T[][] => list.length < 2 ? [[...list]] : list.flatMap((item, i) => orders(list.filter((_, j) => j !== i)).map(rest => [item, ...rest]))

function read(pages: (CheckPage | null)[], required = [rule], at = head) {
  const found = latestChecks({ repo, head: at, required, pages })
  assert.ok(Array.isArray(found))
  return found
}
/** What the merged verifier says about the first rule. */
function verdict(pages: (CheckPage | null)[], required = [rule], at = head) {
  const report = verify({ repo, pr: 7, head: at, scopeHash: 'S', policyRev: 'P', checksComplete: true, evidence: read(pages, required, at)[0].receipts,
    required: [{ kind: 'check', context: required[0].context, producer: required[0].producer, scope: required[0].pr ? 'pr' : 'commit' }] })
  assert.ok(typeof report === 'object')
  return (['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const).find(list => report[list].length)
}

test('the newest attempt decides, in every page order, and older attempts stay in the history', () => {
  const cases: [CheckRun[], string][] = [
    [[green, run('a2', 2, 'queued')], 'unknown'], [[green, run('a2', 2, 'cancelled')], 'unknown'], [[green, run('a2', 2, 'neutral')], 'unknown'],
    [[green, run('a2', 2, 'failure')], 'failed'], [[run('a1', 1, 'failure'), run('a2', 2, 'success')], 'satisfied'],
    [[run('c', 1, 'success'), run('b', 2, 'failure'), run('a', 10, 'success')], 'satisfied'], [[green], 'satisfied'], [[], 'missing'],
  ]
  for (const [runs, expected] of cases) for (const pages of orders(paged(...runs))) {
    const [found] = read(pages)
    assert.deepEqual([found.latest, found.unknown, found.history], [runs.map(full).at(-1), undefined, runs.map(full)])
    assert.equal(verdict(pages), expected)
  }
  // A single attempt needs no order.
  assert.equal(verdict(paged({ ...green, order: undefined })), 'satisfied')
})
test('a lookalike from another producer, repository or pull request changes nothing, and a failed sibling stays failed', () => {
  const queued = run('a2', 2, 'queued')
  for (const other of [{ producer: 'upload' }, { repo: 'fork/game' }, { context: 'tests / windows' }]) {
    const lookalike = run('b9', 9, 'success', other)
    assert.equal(verdict(paged(green, queued, lookalike)), 'unknown')
    assert.equal(verdict(paged(lookalike)), 'missing')
    assert.equal(verdict(paged(green, { ...lookalike, result: 'failure' })), 'satisfied')
    // Each source has its own attempt IDs.
    assert.equal(verdict(paged(green, { ...lookalike, attempt: 'a1', result: 'failure' })), 'satisfied')
  }
  const lint = { ...rule, context: 'lint' }, [tests, failed] = read(paged(run('a1', 1, 'failure'), run('a2', 2, 'success'), run('l1', 1, 'failure', { context: 'lint' })), [rule, lint])
  assert.deepEqual([tests.latest?.result, tests.history.length, failed.latest?.result, failed.history.length], ['success', 2, 'failure', 1])
  // Two pull requests can share this commit.
  const seven = [{ ...rule, pr: 7 }], ours = { pr: 7, scopeHash: 'S', policyRev: 'P' }
  assert.equal(verdict(paged(run('a1', 1, 'success', ours), run('a2', 2, 'failure', { ...ours, pr: 8 })), seven), 'satisfied')
  assert.equal(verdict(paged(run('a1', 1, 'success', ours), run('a2', 2, 'success', { ...ours, pr: undefined })), seven), 'unknown')
  assert.equal(read(paged(run('a1', 1, 'success', ours), run('a2', 2, 'success', { ...ours, pr: undefined })), seven)[0].unknown, 'source')
})

test('a green pull request run cannot stand in for the merge group', () => {
  const required = [{ ...rule, trigger: group }], good = { ...green, trigger: group }
  assert.equal(verdict(paged(good), required), 'satisfied')
  for (const change of [{ workflow: 'other.yml' }, { event: 'pull_request' }, { ref: 'refs/heads/queue/main/pr-8' }]) {
    const other = run('b2', 2, 'success', { trigger: { ...group, ...change } })
    assert.deepEqual([verdict(paged(other), required), read(paged(other), required)[0].history], ['missing', []])
    assert.equal(verdict(paged(good, { ...other, result: 'failure' }), required), 'satisfied')
  }
  // Without its trigger the newer run could be ours. An older one could not hide ours.
  for (const trigger of [undefined, {}, { ...group, event: ' ' }]) {
    assert.equal(read(paged(good, run('b2', 2, 'success', { trigger })), required)[0].unknown, 'source')
    assert.equal(verdict(paged(good, run('b0', 0, 'failure', { trigger })), required), 'satisfied')
  }
  // The same job name in two workflows is two requirements.
  const both = [{ ...rule, trigger: group }, { ...rule, trigger: { ...group, event: 'pull_request' } }]
  assert.deepEqual(read(paged(good), both).map(check => check.latest?.attempt), ['a1', undefined])
  assert.equal(verdict(paged(good), required, 'group-2'), 'stale')
})

test('a lost, repeated or miscounted page makes every check unknown until it is read', () => {
  const pages = paged(green, run('a2', 2, 'queued'), run('b1', 1, 'success', { producer: 'upload' }))
  const [first, second, third] = pages
  const { next: _, ...last } = first, { cursor: __, ...headless } = first
  for (const partial of [[], [null], [first], [first, null], [first, null, third], [second, third], [first, second], [last], [first, second, third, { runs: [], cursor: 'p9' }],
    [first, second, { ...third, next: 'p1' }], [first, second, { ...third, next: 'p9' }], [first, { ...second, next: 'p1' }], [{ ...headless, next: '' }],
    [...pages, { ...second, runs: [] }], pages.map(page => ({ ...page, total: 4 })), [first, second, { ...third, total: 2 }]]) {
    const [found] = read(partial)
    assert.deepEqual([found.unknown, found.latest, verdict(partial)], ['incomplete listing', undefined, 'unknown'], JSON.stringify(partial))
  }
  // What arrived is still shown, also when the listing is not complete.
  assert.deepEqual(read([{ ...first, runs: [run('a1', 1, 'failure')] }, null])[0].history, [full(run('a1', 1, 'failure'))])
  assert.equal(read([...pages, second, structuredClone(first)])[0].latest?.attempt, 'a2')
  assert.equal(verdict(paged(green).map(({ total: _, ...page }) => page)), 'satisfied')
  const again = { runs: [green], cursor: 'p1', total: 1 }
  assert.equal(verdict([{ runs: [green], next: 'p1', total: 1 }, again]), 'satisfied')
})

test('an attempt with an unclear order, name or source never exposes the older success', () => {
  const unclear: [Partial<CheckRun>, string][] = [
    [{ order: undefined }, 'attempt order'], [{ order: 1 }, 'attempt order'], [{ order: -1 }, 'attempt order'], [{ order: 1.5 }, 'attempt order'], [{ order: NaN }, 'attempt order'],
    [{ attempt: ' ' }, 'attempt order'], [{ attempt: 'a1' }, 'contradictory attempt'], [{ attempt: 'a1', order: 1 }, 'contradictory attempt'], [{ attempt: 'a1', order: 1, result: 'success', sha: 'A' }, 'contradictory attempt'],
    [{ repo: '' }, 'source'], [{ sha: '' }, 'source'], [{ context: undefined }, 'source'], [{ producer: ' ' }, 'source'],
  ]
  for (const [change, reason] of unclear) for (const runs of orders([green, run('a2', 2, 'queued', change)])) {
    const pages = [{ runs }], [found] = read(pages)
    assert.deepEqual([found.unknown, found.latest, found.history.length, verdict(pages)], [reason, undefined, 2, 'unknown'], JSON.stringify(change))
  }
  // An attempt that another workflow also claims has no known source.
  const required = [{ ...rule, trigger: group }], good = { ...green, trigger: group }
  assert.equal(read([{ runs: [good, { ...good, trigger: { ...group, event: 'push' } }] }], required)[0].unknown, 'contradictory attempt')
  // Trouble on another commit says nothing about this one.
  assert.equal(verdict([{ runs: [green, run('x', 1, 'success', { sha: 'A' }), run('x', 1, 'failure', { sha: 'A' })] }]), 'satisfied')
})

test('a saved failure is not the current attempt after a rerun or a push, and the report permits nothing', () => {
  const saved = run('a1', 1, 'failure'), later = paged(saved, run('a2', 2, 'queued'))
  assert.equal(read(later)[0].latest?.attempt, 'a2')
  const moved = read(paged(saved), [rule], 'C')[0]
  assert.deepEqual([moved.latest, moved.history, verdict(paged(saved), [rule], 'C')], [undefined, [full(saved)], 'stale'])
  assert.deepEqual(read(paged(saved, run('n1', 2, 'success', { sha: 'C' })), [rule], 'C')[0].history.map(one => one.sha), ['B', 'C'])
  assert.deepEqual(Object.keys(read(paged(saved))[0]).sort(), ['history', 'latest', 'receipts', 'rule'])
})

test('incomplete or repeated rules are refused, and the input stays as it was', () => {
  const input = { repo, head, required: [rule], pages: paged(green, run('a2', 2, 'queued')).reverse() }, before = structuredClone(input)
  latestChecks(input)
  assert.deepEqual(input, before)
  for (const change of [{ repo: '' }, { head: ' ' }, { required: [] }, { required: [rule, { ...rule }] }, { required: [{ ...rule, context: '' }] }, { required: [{ ...rule, producer: ' ' }] },
    ...[0, -1, 1.5, NaN].map(pr => ({ required: [{ ...rule, pr }] })),
    ...[{ workflow: '' }, { event: ' ' }, { ref: '' }].map(part => ({ required: [{ ...rule, trigger: { ...group, ...part } }] }))])
    assert.equal(latestChecks({ ...input, ...change }), 'invalidEvidence', JSON.stringify(change))
})

// Offline replay of #10163's later run. Integration b5e2344e independently had this tree.
// Scope, checker and policy labels stand in for the host's private pins.
const assignedBase = '6d41ed832e41a5beb23a1eb5ddeb6fb0f10d0227'
const proposal = {
  repo: 'aiur-team/aiur', pr: 10163, head: 'c5512ee2feeddf683b63be85d6ceae546bce13f7', targetRef: 'refs/heads/v1',
  target: '7c52e661b59f28c136b9128b14cfe11e52f1e91d', candidate: 'bf73bcc2222a2c333a9352cad03f3aa66bde05ea',
  tree: '136193a43ee64b95ec3c3d6586991f129a725b9a', scopeHash: 'scope', policyRev: 'policy',
}
const source = { producer: 'github-actions', context: 'V1 verification', attempt: '52423659122.1.162165651964' }
const request = { ...proposal, ...source, assignedBase, workflow: '460898544', checkRef: 'approved' }

function replay(pins = request) {
  const { assignedBase, workflow, context, producer, checkRef, attempt, ...revision } = pins
  const { repo, pr, head, scopeHash, policyRev, target, targetRef, candidate, tree } = revision
  const trigger = { workflow, event: 'pull_request', ref: 'refs/pull/10163/merge' }
  const check = { repo, pr, context, producer, trigger, attempt, sha: head, scopeHash, policyRev, checkRef, order: 1, result: 'success' }
  const current = { ...revision, parents: [target, head], pages: paged(check) }
  const tested = { repo, pr, head, targetRef, context, producer, trigger, attempt, candidate, tree, parents: [target, head], eventBase: assignedBase }
  return { check, current, tested }
}

test('the event can lag the checkout but a current event cannot rescue an obsolete checkout', async () => {
  const { current, tested } = replay()
  const reader = { current: async () => current, tested: async () => [tested] }
  assert.deepEqual(await inspectCandidate(request, reader), { kind: 'tested', ...request, eventBase: assignedBase })
  tested.eventBase = 'c'.repeat(40)
  assert.deepEqual(await inspectCandidate(request, reader), { kind: 'tested', ...request, eventBase: tested.eventBase })
  tested.eventBase = proposal.target
  tested.parents[0] = assignedBase
  assert.deepEqual(await inspectCandidate(request, reader), { kind: 'hold', reason: 'different checkout' })
})

test('#10167 original run needs independent checkout evidence even when both event links agree', async () => {
  // Only the first two commits and run/job IDs below were given. Attempt number and tree are injected.
  const pins = { ...request, head: 'd0d86aaa113ca3755b7af8b63a9871f56de47926', candidate: 'bf09dde7749e8929aa5afe263a401377832fc7f3',
    attempt: '52418983820.1.162149785486', tree: 'a'.repeat(40) }
  const { current, tested } = replay(pins)
  const reader = { current: async () => current, tested: async () => [tested] }
  assert.equal((await inspectCandidate(pins, { ...reader, tested: async () => null })).kind, 'hold')
  assert.equal((await inspectCandidate(pins, { ...reader, tested: async () => [{ ...tested, tree: '' }] })).kind, 'hold')
  assert.equal((await inspectCandidate(pins, reader)).kind, 'tested')
})

test('a checkout belongs to one PR, workflow, attempt and exact Git object', async () => {
  const { current, tested } = replay()
  const { trigger, parents } = tested
  const other = 'b'.repeat(40)
  const wrong = [
    { repo: 'fork/aiur' }, { pr: 10162 }, { head: other }, { targetRef: 'refs/heads/main' },
    { context: 'build' }, { producer: 'bot' }, { attempt: '52423659122.2.162165651964' },
    { trigger: group }, { trigger: { ...trigger, ref: 'refs/pull/1/merge' } }, { trigger: { ...trigger, workflow: '460898545' } },
    { candidate: other }, { tree: other }, { parents: [parents[1], parents[0]] }, { parents: [parents[0], other] },
    { parents: [parents[0]] }, { parents: [...parents, other] }, { eventBase: '' }, { eventBase: '0'.repeat(40) },
  ]
  for (const rows of [[], [tested, { ...tested, tree: other }], ...wrong.map(change => [{ ...tested, ...change }])]) {
    const result = await inspectCandidate(request, { current: async () => current, tested: async () => rows })
    assert.equal(result.kind, 'hold', JSON.stringify(rows))
  }
  const malformed = JSON.parse(JSON.stringify({ 0: tested, length: 1 }))
  assert.equal((await inspectCandidate(request, { current: async () => current, tested: async () => malformed })).kind, 'hold')
})

test('inspect the latest attempt on the submitted head in PR scope before reading its checkout', async () => {
  const { current, check, tested } = replay()
  const artifact = { ...check, kind: 'artifact', digest: 'uploaded' }
  const later = { ...check, attempt: '52423659122.2.162165651965', order: 2 }
  const wrong = [
    { sha: proposal.candidate }, { sha: assignedBase }, { repo: 'fork/aiur' }, { pr: 10162 }, { producer: 'bot' },
    { checkRef: 'other' }, { scopeHash: 'other' }, { policyRev: 'other' }, { result: 'failure' }, { result: 'neutral' },
    { trigger: group }, { trigger: undefined }, { trigger: { ...check.trigger, workflow: '460898545' } },
  ]
  let reads = 0
  for (const pages of [[], [null], paged(artifact), paged(check, later), paged(check, { ...later, order: 1 }),
    paged(check, { ...check, sha: assignedBase }), ...wrong.map(change => paged({ ...check, ...change }))]) {
    const result = await inspectCandidate(request, { current: async () => ({ ...current, pages }), tested: async () => { reads++; return [tested] } })
    assert.equal(result.kind, 'hold', JSON.stringify(pages))
  }
  assert.equal(reads, 0)
})

test('one pinned job cannot also belong to a sibling PR on either reading, even without totals', async () => {
  const { current, check, tested } = replay()
  const sibling = { ...check, pr: 10162, trigger: { ...check.trigger, ref: 'refs/pull/10162/merge' } }
  const listings = (other: CheckRun) => [
    [{ runs: [check, other] }],
    [{ runs: [other], next: 'more' }, { runs: [check], cursor: 'more' }],
  ]
  for (const conflict of [sibling, { ...check, trigger: group }, { ...check, repo: 'fork/aiur' }, { ...check, producer: 'bot' }]) {
    for (const pages of listings(conflict)) for (const when of [0, 1]) {
      let reads = 0, checkouts = 0
      const result = await inspectCandidate(request, {
        current: async () => reads++ === when ? { ...current, pages } : current,
        tested: async () => { checkouts++; return [tested] },
      })
      assert.deepEqual(result, { kind: 'hold', reason: 'contradictory attempt' })
      assert.equal(checkouts, when)
    }
  }
  for (const other of [{ ...sibling, attempt: 'another job' }, { ...check }]) for (const pages of listings(other)) {
    const result = await inspectCandidate(request, { current: async () => ({ ...current, pages }), tested: async () => [tested] })
    assert.equal(result.kind, 'tested')
  }
})

test('fresh PR and attempt readings must still agree after the independent checkout reading', async () => {
  const { current, check, tested } = replay()
  const other = 'b'.repeat(40)
  for (const change of [{ repo: 'fork/aiur' }, { pr: 10162 }, { head: other }, { target: other }, { targetRef: 'refs/heads/main' },
    { candidate: other }, { tree: other }, { parents: [assignedBase, proposal.head] }, { scopeHash: 'other' }, { policyRev: 'other' },
    { pages: [null] }, { pages: paged(check, { ...check, attempt: 'new', order: 2, result: 'queued' }) }]) {
    let read = false
    const reader: CandidateReader = {
      current: async () => read ? { ...current, ...change } : current,
      tested: async attempt => { read = attempt === source.attempt; return [tested] },
    }
    assert.equal((await inspectCandidate(request, reader)).kind, 'hold', JSON.stringify(change))
    assert.ok(read)
  }
  const pins = { ...request }
  const reader = { current: async () => current, tested: async () => [tested] }
  assert.deepEqual(await inspectCandidate(pins, { ...reader, tested: async () => { pins.assignedBase = other; return [tested] } }),
    { kind: 'hold', reason: 'changed pins' })
  for (const method of ['current', 'tested']) {
    const lost = { ...reader, [method]: async () => { throw Error('private source details') } }
    assert.deepEqual(await inspectCandidate(request, lost), { kind: 'hold', reason: 'unavailable evidence' })
  }
})

test('the host must name a synthetic merge, a checker and the original full assignment', async () => {
  const { current, tested } = replay()
  for (const pins of [{ assignedBase: '6d41ed83' }, { target: '0'.repeat(40) }, { candidate: proposal.head },
    { tree: '' }, { attempt: '' }, { workflow: '' }, { checkRef: ' ' }, { targetRef: 'refs/pull/10163/merge' }]) {
    assert.deepEqual(await inspectCandidate({ ...request, ...pins }, { current: async () => current, tested: async () => [tested] }),
      { kind: 'hold', reason: 'invalid pins' })
  }
})
