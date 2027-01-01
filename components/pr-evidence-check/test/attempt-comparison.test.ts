// Compare the public decision with the BO-10 reference when a retry has no usable order or PR number.
// Real: the public verify and the decision that the BO-10 model checks. Simulated: every receipt. Nothing was fetched.
import assert from 'node:assert/strict'
import test from 'node:test'
import { verify as reference, type Receipt, type Weaker } from '../../../docs/formal/BO-10/verify.mts'
import { verify } from '../src/verify.ts'

const subject = { repo: 'r', pr: 17, head: 'B', scopeHash: 'h1', policyRev: 'p1' }
const design = { kind: 'check', context: 'design', producer: 'ci', scope: 'pr', checkRef: 'k1' } as const
const first: Receipt = { kind: 'check', context: 'design', producer: 'ci', repo: 'r', sha: 'B', pr: 17, scopeHash: 'h1', policyRev: 'p1',
  checkRef: 'k1', attempt: 'one', order: 1, result: 'success' }

const lists = ['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const
type Answer = typeof lists[number] | 'invalidEvidence'
type Case = { name: string, receipts: Receipt[], expected: Answer }

/** The one list that holds the requirement. */
function answer(report: Record<typeof lists[number], string[]> | 'invalidEvidence'): Answer {
  if (report === 'invalidEvidence') return report
  const found = lists.filter(list => report[list].length)
  assert.equal(found.length, 1)
  assert.deepEqual(report[found[0]], ['["check","design","ci"]'])
  return found[0]
}

/** What has to come out, from the rules alone. It asks neither decision. */
function expect(pr: number | undefined, order: number | undefined, attempt: string): Answer {
  // Surely another PR.
  if (pr === 18) return 'satisfied'
  // The same attempt as the success: two contents at one place, or one attempt at two places.
  if (attempt === 'one') return order === 1 ? 'invalidEvidence' : 'unknown'
  // Only a retry that is surely older leaves the success in place.
  return order === 0 ? 'satisfied' : 'unknown'
}

/** A success at order 1, then one queued retry: four PR numbers, five orders, another or the same attempt, both page orders. */
function histories() {
  const all: Case[] = []
  for (const pr of [17, 18, undefined, 0]) for (const order of [2, 1, 0, -1, undefined]) for (const attempt of ['two', 'one']) {
    const retry: Receipt = { ...first, pr, order, attempt, result: 'queued' }
    for (const receipts of [[first, retry], [retry, first]])
      all.push({ name: `PR ${pr}, order ${order}, attempt ${attempt}, ${receipts[0].result} first`, receipts, expected: expect(pr, order, attempt) })
  }
  return all
}

function compare(cases: readonly Case[], weaker?: Weaker) {
  const counts: Partial<Record<Answer, number>> = {}, different: string[] = []
  for (const { name, receipts, expected } of cases) {
    assert.equal(answer(verify({ ...subject, required: [design], checksComplete: true, evidence: receipts })), expected, 'public decision: ' + name)
    counts[expected] = (counts[expected] ?? 0) + 1
    if (answer(reference(subject, [design], receipts, true, () => 'unreadable', weaker)) !== expected) different.push(name)
  }
  assert.ok(cases.length, 'nothing was compared')
  return { matches: cases.length - different.length, counts, different }
}

test('the reference and the public decision agree on all 80 retries', () => {
  assert.equal(new Set(histories().map(({ name }) => name)).size, 80)
  assert.deepEqual(compare(histories()), { matches: 80, counts: { satisfied: 26, unknown: 48, invalidEvidence: 6 }, different: [] })
})

test('controls: zero as another PR, a negative order that counts and an empty comparison are noticed', () => {
  const zero = compare(histories(), 'zero is another PR').different, negative = compare(histories(), 'a negative order counts').different
  assert.deepEqual([zero.length, zero.filter(name => !name.startsWith('PR 0,'))], [18, []])
  assert.deepEqual([negative.length, negative.filter(name => !name.includes('order -1, attempt two'))], [6, []])
  assert.throws(() => compare([]), /nothing was compared/)
})
