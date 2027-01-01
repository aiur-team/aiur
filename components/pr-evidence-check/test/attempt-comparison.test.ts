// Compare the public decision with the BO-10 reference when a retry has no usable order, PR number, attempt or checker reference.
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

const values = { absent: undefined, empty: '', spaces: '  ', tab: '\t', same: 'same', other: 'other' } as const

/** What has to come out when one field of one success has this value. The other success, if any, is complete. */
function expectName(field: 'attempt' | 'checkRef', value: keyof typeof values, where: 'only' | 'earlier' | 'later'): Answer {
  const names = value === 'same' || value === 'other'
  // An attempt without a name can be any attempt. One attempt at two places in the order proves nothing.
  if (field === 'attempt') return names && (where === 'only' || value === 'other') ? 'satisfied' : 'unknown'
  // Only the newest receipt has to name the checker.
  if (where === 'earlier' || value === 'same') return 'satisfied'
  return names ? 'stale' : 'unknown'
}

/** One success alone, or before or after another one: two fields, six values, both page orders, with and without exact copies. */
function names() {
  const all: Case[] = []
  for (const field of ['attempt', 'checkRef'] as const) for (const value of Object.keys(values) as (keyof typeof values)[]) for (const where of ['only', 'earlier', 'later'] as const) {
    const text = value === 'same' ? first[field] : values[value]
    const changed = { ...first, attempt: 'two', order: where === 'later' ? 2 : 0, [field]: text } as Receipt
    const pages = where === 'only' ? [[changed]] : [[first, changed], [changed, first]]
    for (const [page, receipts] of pages.entries()) for (const copies of [1, 2])
      all.push({ name: `${field} ${value}, ${where}, page order ${page}, ${copies} of each`, receipts: Array(copies).fill(receipts).flat().map(row => ({ ...row })), expected: expectName(field, value, where) })
  }
  return all
}

test('the reference and the public decision agree on a blank, a matching and another name of an attempt or a checker', () => {
  assert.equal(new Set(names().map(({ name }) => name)).size, 120)
  assert.deepEqual(compare(names()), { matches: 120, counts: { satisfied: 42, unknown: 72, stale: 6 }, different: [] })
  // Asking only for any text lets spaces and a tab through. Asking only whether the field is there lets empty text through as well.
  const spaces = compare(names(), 'only empty text is blank').different, blank = compare(names(), 'a blank is another name').different
  const wrong = (wanted: RegExp) => names().filter(({ name, expected }) => wanted.test(name) && expected === 'unknown').map(({ name }) => name)
  assert.deepEqual([spaces.length, spaces], [32, wrong(/ (spaces|tab),/)])
  assert.deepEqual([blank.length, blank], [48, wrong(/ (empty|spaces|tab),/)])
})

test('a blank name keeps its place among the other reasons', () => {
  const blank = { ...first, attempt: ' ' }, unchecked = { ...first, checkRef: ' ' }
  const cases: Case[] = [
    { name: 'surely another PR', receipts: [first, { ...blank, pr: 18, order: 2 }], expected: 'satisfied' },
    { name: 'two contents without an attempt', receipts: [blank, { ...blank, result: 'failure' }], expected: 'unknown' },
    { name: 'two contents of one attempt', receipts: [first, unchecked], expected: 'invalidEvidence' },
    { name: 'an older scope before the checker', receipts: [{ ...unchecked, scopeHash: 'h0' }], expected: 'stale' },
    { name: 'the checker before a failure', receipts: [{ ...unchecked, result: 'failure' }], expected: 'unknown' },
  ]
  assert.deepEqual(compare(cases).different, [])
})
