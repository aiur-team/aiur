import assert from 'node:assert/strict'
import test from 'node:test'
import { related } from './candidates.mts'

const now = 1_800_000_000_000
const target = { ticket: 'o/r#7', title: 'Update recovery autosave', body: 'Keep src/draft.ts. Compare #9.' }
const open = (n: number, title: string) => ({ ticket: 'o/r#' + n, title, kind: 'open' })
const cache = (...rows: unknown[]) => ({ observedAtMs: now, rows })

test('one shared file flags competing work under a different title, without treating it as a duplicate', () => {
  const { hits, summary } = related(target, cache(
    open(8, 'Autosave recovery'), open(9, 'Draft reader'),
    { ...open(10, 'Portable export'), kind: 'pr', paths: ['src/draft.ts'] },
    open(11, 'Autosave toggle'), open(12, 'Update chart'),
  ), now)
  assert.deepEqual(hits, [
    { ticket: 'o/r#9', signals: ['direct'] },
    { ticket: 'o/r#10', signals: ['path'] },
    { ticket: 'o/r#8', signals: ['rare'] },
    { ticket: 'o/r#11', signals: ['weak'] },
  ])
  assert.equal(summary.coverage, 'partial')
  assert.equal(summary.examined, 5)
})
test('include exact links and identifiers first, even without cached rows, but never another repo', () => {
  const body = 'Other/r#2 https://github.com/other/r/issues/3 O/R#4 #7 https://github.com/o/r/pull/5 OGM-715'
  const { hits, summary } = related({ ...target, body }, cache(
    open(14, 'OGM-715'), { ...open(1, 'Recovery autosave'), ticket: 'other/r#1' }, open(7, 'Self'),
    open(6, 'Related to #7'), open(5, 'Unrelated wording'),
  ), now)
  assert.deepEqual(hits, [
    { ticket: 'o/r#6', signals: ['direct'] },
    { ticket: 'o/r#5', signals: ['direct'] },
    { ticket: 'o/r#4', signals: ['direct'] },
    { ticket: 'o/r#14', signals: ['identifier'] },
  ])
  assert.equal(summary.skipped.outside, 1)
  assert.equal(summary.skipped.duplicate, 1)
  assert.equal(summary.unlistedLinks, 1)
})

test('stale and partially observed caches retain leads without promising complete coverage', () => {
  const evidence = { ...cache(
    { ...open(8, 'Autosave'), kind: 'closed', closedAtMs: now - 1 },
    { ...open(10, 'Autosave'), kind: 'closed', closedAtMs: now - 31 * 86_400_000 },
    { ...open(11, 'Other'), kind: 'pr' },
    { ...open(12, 'Other'), paths: [null] }, null,
  ), observedAtMs: now - 300_001, complete: true }
  const { hits, summary } = related(target, evidence, now)
  assert.equal(summary.coverage, 'stale')
  assert.equal(summary.callerComplete, true)
  assert.deepEqual(summary.counts, { open: 1, closed: 1, pr: 1 })
  assert.equal(summary.skipped.old, 1)
  assert.equal(summary.skipped.invalid, 1)
  assert.equal(summary.missingPrPaths, 1)
  assert.equal(summary.partialPaths, 1)
  assert.deepEqual(hits.map(h => h.ticket), ['o/r#9', 'o/r#8'])
  const future = related(target, { ...evidence, observedAtMs: now + 1 }, now)
  assert.equal(future.summary.coverage, 'stale')
})

test('frequent words and empty evidence never imply no other work', () => {
  const plain = { ...target, body: '' }
  const many = Array.from({ length: 210 }, (_, n) => open(n + 30, 'Recovery update'))
  const { summary, hits } = related(plain, cache(...many), now)
  assert.deepEqual(hits, [])
  assert.equal(summary.coverage, 'partial')
  assert.equal(summary.examined, 200)
  assert.equal(summary.skipped.overLimit, 10)
  const absent = related(plain, undefined, now)
  assert.deepEqual(absent.hits, [])
  assert.equal(absent.summary.coverage, 'unknown')
})

test('bound both the shortlist and the number of supplied PR paths', () => {
  const many = Array.from({ length: 13 }, (_, i) => ({ ...open(100 + i, 'Other'), kind: 'pr', paths: ['src/draft.ts'] }))
  const paths = Array.from({ length: 100 }, () => 'ignored.ts').concat('src/draft.ts')
  const { hits, summary } = related({ ...target, body: 'src/draft.ts' }, cache(...many,
    { ...open(99, 'Other'), kind: 'pr', paths },
  ), now)
  assert.equal(summary.partialPaths, 1)
  assert.equal(summary.matches, 13)
  assert.equal(hits.length, 12)
  assert.equal(summary.omitted, 1)
})
test('a repository name inside a qualified reference is never a shared file path', () => {
  const subject = { ...target, body: 'See other/repo#21' }
  const { hits } = related(subject, cache(open(11, 'See other/repo#22')), now)
  assert.deepEqual(hits, [])
})
