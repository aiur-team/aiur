import assert from 'node:assert/strict'
import test from 'node:test'
import { latestChecks, type CheckPage, type CheckRule, type CheckRun } from './checks.ts'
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
