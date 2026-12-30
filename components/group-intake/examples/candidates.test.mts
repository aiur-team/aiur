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
    { ticket: 'o/r#10', signals: ['path'], path: { file: 'src/draft.ts', from: 'issue', against: 'cache paths' } },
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

test('an exact path still leads when twelve uncommon identifiers would fill the list', () => {
  const file = 'packages/editor/src/grid.ts', ids = Array.from({ length: 12 }, (_, i) => 'GRID-' + (20 + i))
  const rows = ids.map((id, i) => open(40 + i, id))
  const pr = { ...open(60, 'Keyboard focus'), kind: 'pr', paths: [file] }
  const subject = { ticket: target.ticket, title: 'Align controls', body: ids.join(' '), paths: ['./' + file] }
  const { hits, summary } = related(subject, cache(...rows, pr), now)
  assert.equal(hits[0].ticket, pr.ticket)
  assert.deepEqual(hits[0].path, { file, from: 'snapshot', against: 'cache paths' })
  assert.equal(hits.length, 12)
  assert.equal(summary.omitted, 1)
  assert.doesNotMatch(JSON.stringify(summary), /grid|o\/r/i)
})

test('a browser name on six rows is common even in a larger corpus. Count weak hits separately', () => {
  const words = ['capsule', 'lantern', 'orbit', 'quartz']
  const rows = Array.from({ length: 90 }, (_, i) => open(i + 20,
    i < 17 ? words[i % words.length] + (i < 6 ? ' WebKit' : '') : 'Other'))
  const subject = { ...target, title: words.join(' '), body: 'WebKit. See src/game.ts' }
  const { summary, hits } = related(subject, cache(...rows, { ...open(9, 'Sounds'), kind: 'pr', paths: ['src/game.ts'] }), now)
  assert.equal(summary.signals.identifier, 0)
  assert.equal(summary.weakOnly, 17)
  assert.equal(summary.matches, 18)
  assert.equal(hits[0].ticket, 'o/r#9')
  assert.deepEqual(hits[0].path, { file: 'src/game.ts', from: 'issue', against: 'cache paths' })
  assert.doesNotMatch(JSON.stringify(summary), /WebKit|game\.ts|quartz/i)
})

test('literal file evidence never expands a basename, changes case or extracts a path from a URL', () => {
  const file = 'src/game.ts'
  const pr = { ...open(11, 'Unrelated'), kind: 'pr', paths: [file] }
  for (const body of ['game.ts', 'src/Game.ts', '../src/game.ts', '/src/game.ts', 'src/*.ts',
    'https://other.test/src/game.ts', 'https://github.com/other/r/blob/main/src/game.ts', 'src/game.ts.bak']) {
    assert.equal(related({ ...target, body }, cache(pr), now).summary.signals.path, 0, body)
  }
  for (const path of ['../src/game.ts', '/src/game.ts', 'src/*.ts', 'src/../game.ts', 'https://other.test/a.ts',
    'src//game.ts', 'src/\u001bgame.ts', 'x'.repeat(257)]) {
    const { summary } = related({ ...target, body: '', paths: [path] }, cache({ ...pr, paths: [path] }), now)
    assert.equal(summary.signals.path, 0, path)
    assert.equal(summary.partialPaths, 2, path)
  }
  const text = { ...target, body: 'See `./src/game.ts:27`.' }
  assert.deepEqual(related(text, cache(open(8, 'Touch src/game.ts')), now).hits[0]?.path,
    { file, from: 'issue', against: 'cache title' })
})

test('common identifier evidence counts scoped titles once, including capitalization variants', () => {
  const subject = { ...target, title: 'WebKit', body: '' }
  const rows = [open(10, 'WebKit WebKit'), open(11, 'WebKit'), open(12, 'webkit')]
  assert.equal(related(subject, cache(...rows), now).summary.signals.identifier, 0)
  const elsewhere = { ...rows[2], ticket: 'other/r#12' }
  const { summary } = related(subject, cache(rows[0], rows[1], elsewhere), now)
  assert.equal(summary.signals.identifier, 2)
  assert.equal(summary.weakOnly, 0)
})

test('a shared contact address in prose cannot become a local file', () => {
  const address = 'editor@example.org'
  const result = related({ ...target, body: 'Ask ' + address }, cache(open(10, 'Contact ' + address)), now)
  assert.equal(result.summary.signals.path, 0)
  assert.doesNotMatch(JSON.stringify(result.hits), /editor@example/)
})

test('root filenames retain exact matches in supplied paths and explicit file locations', () => {
  const file = 'package.json'
  const pr = { ...open(10, 'Update dependencies'), kind: 'pr', paths: [file] }
  const supplied = related({ ...target, body: '', paths: [file] }, cache(pr), now)
  assert.deepEqual(supplied.hits[0].path, { file, from: 'snapshot', against: 'cache paths' })
  for (const body of ['./package.json', 'package.json:12:3', 'package.json#L2-L8']) {
    const { hits } = related({ ...target, body }, cache(open(11, 'Edit ./package.json')), now)
    assert.deepEqual(hits[0].path, { file, from: 'issue', against: 'cache title' }, body)
  }
})

test('file suggestions have a separate bound, even with a full shortlist and repeated PRs', () => {
  const parent = 'o/r#2', file = 'src/routes.ts'
  const paths = ['src/AudioMixer.tsx', 'src/volume-slider.ts', 'src/height_scale.ts', 'src/icon-picker.ts', file]
  const rows = Array.from({ length: 16 }, (_, i) => ({
    ...open(i + 20, 'For #7'), kind: 'pr', paths,
  }))
  const merged = [50, 51].map(id => ({ ticket: 'o/r#' + id, parent, mergedAtMs: now, paths: [file] }))
  const subject = { ticket: target.ticket, title: 'Audio mixer volume slider height scale icon picker', body: '', parent }
  const result = related(subject, { ...cache(...rows), merged }, now)
  assert.deepEqual(result.suggestions.map(s => s.file), [file, ...paths.slice(0, 2)])
  assert.deepEqual(result.suggestions[1].pulls, ['o/r#20', 'o/r#21', 'o/r#22'])
  assert.equal(result.hits.length, 12)
  assert.equal(result.summary.signals.direct, rows.length)
  assert.equal(result.summary.signals.path, 0)
  assert.equal(result.summary.omitted, 4)
  assert.doesNotMatch(JSON.stringify(result.summary), /mixer|routes|o\/r|#20/i)
})

test('a merge beyond the bounded window cannot confirm a file', () => {
  const parent = 'o/r#2', paths = ['src/route.ts']
  const subject = { ...target, parent }
  const changes = [40, 41].map(n => ({ ticket: 'o/r#' + n, parent, mergedAtMs: now, paths }))
  const rows = cache({ ...open(13, 'Other'), kind: 'pr', paths })
  const read = (pad: number) => related(subject, { ...rows, merged: [...Array(pad).fill(null), ...changes] }, now)
  assert.equal(read(58).suggestions.length, 1)
  assert.equal(read(59).suggestions.length, 0)
})
