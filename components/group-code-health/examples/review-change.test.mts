// Git, the commits and the files are real. The import list, the owners and the similar pair are recorded by hand.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Import } from '../src/dependencies.ts'
import type { File } from '../src/growth.ts'
import { reviewChange, show, type Change } from './review-change.mts'

const root = mkdtempSync(join(tmpdir(), 'review change '))
after(() => rmSync(root, { recursive: true, force: true }))
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' } })
function commit(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text) }
  git('add', '.')
  git('commit', '-qm', 'step')
  return git('rev-parse', 'HEAD').trim()
}
const tree = (at: string): File[] => git('ls-tree', '-r', '-z', at).split('\0').filter(Boolean).map(row => {
  const [info, path] = row.split('\t'), digest = info.split(' ')[2]
  return { path, digest, text: git('cat-file', 'blob', digest) }
})
function mergeBase(a: string, b: string) {
  try { return git('merge-base', a, b).trim() } catch { return null }
}

// The new formatter shows an unknown role. The old check must refuse it. The code looks the same.
const allow = "export const secret = 1\n\nexport function allowed(role?: string) {\n  const known = role ?? 'none'\n  return known === 'admin'\n}\n"
const format = "import { open } from '../core/public.ts'\n\nexport function label(role?: string) {\n  const known = role ?? 'unknown'\n  return open + known\n}\n"
git('init', '-q', '-b', 'main', '--template=')
const base = commit({ 'core/public.ts': "export const open = 'Role: '\n", 'core/access.ts': allow, 'tui/main.rs': 'use core_lib::secret;\n', 'scripts/old.sh': 'true\n', 'made.json': '{}\n' })
const head = commit({ 'cli/label.ts': format, 'cli/label.test.ts': "import { label } from './label.ts'\nlabel()\n", 'docs/label.md': '# Show a role\n' })

const row = (from: string, to: string | null, as: string, language = 'ts'): Import => ({ from, to, as, language })
const old = [row('tui/main.rs', 'core/access.ts', 'core_lib::secret', 'rust')]
const imports = [...old, row('cli/label.ts', 'core/public.ts', '../core/public.ts'), row('cli/label.test.ts', 'cli/label.ts', './label.ts')]
const own = (files: File[]) => files.map(({ path }) => ({ path, matches: path === 'scripts/old.sh' ? [] : [{ owner: path.split('/')[0], specificity: 1 }] }))
const graph = (imports: Import[]) => ({ exports: ['core/public.ts'], imports, operations: [{ id: 'role.label', major: 1, owner: 'core', file: 'core/public.ts' }], unread: [] as string[] })
const digest = (path: string) => tree(head).find(file => file.path === path)!.digest
/** The complete change. It has a similar pair and nothing forbidden. */
function change(to = head): Required<Change> & { base: string } {
  const at = { base, head: to }, before = tree(base), after = tree(to)
  return { ...at, owners: { ...at, before: own(before), after: own(after) }, graph: { ...at, before: graph(old), after: graph(imports) },
    files: { ...at, before, after, generated: [{ path: 'made.json', expected: digest('made.json') }] }, similar: { ...at, pairs: [{ places: [{ path: 'cli/label.ts', line: 3 }, { path: 'core/access.ts', line: 3 }] }] } }
}
function full(input: Change) {
  const review = reviewChange(input)
  assert.ok('gaps' in review, review.kind)
  return review
}
const alike = { text: 'Similar code. Check first whether both treat unknown data in the same way. They may have to stay apart', at: ['cli/label.ts#L3', 'core/access.ts#L3'] }
const debt = [{ text: 'No owner', at: ['scripts/old.sh'] }, { text: 'tui imports core/access.ts, a private file of core', at: ['tui/main.rs#L1'] }]

test('a formatter, its test and its help page need a reader for the similar code, and old debt does not block', () => {
  assert.equal(mergeBase(base, head), base)
  assert.deepEqual(full(change()), { kind: 'needsReader', base, head, violations: [], unsure: [], advice: [alike], baseline: debt, gaps: [], lines: { added: 9, removed: 0, moved: 0 } })
  const input = change()
  input.similar.pairs = []
  assert.equal(full(input).kind, 'clean')
})

test('a forbidden import blocks with its exact line, and only the advice remains after its removal', () => {
  const next = commit({ 'cli/label.ts': format.replace('\n', "\nimport { secret } from '../core/access.ts'\n") }), input = change(next)
  input.graph.after = graph([...imports, row('cli/label.ts', 'core/access.ts', '../core/access.ts')])
  const review = full(input)
  assert.deepEqual([review.kind, review.violations, review.advice, review.baseline], ['blocked', [{ text: 'cli imports core/access.ts, a private file of core', at: ['cli/label.ts#L2'] }], [alike], debt])
  // A comment above it names the same file. Then nobody can say which line it is.
  const noted = input.files.after.map(file => file.path === 'cli/label.ts' ? { ...file, text: '// See ../core/access.ts\n' + file.text } : file)
  assert.deepEqual(full({ ...input, files: { ...input.files, after: noted } }).violations[0].at, ['cli/label.ts'])
  // The advice is no excuse, and a gap elsewhere hides nothing.
  input.similar.pairs = []
  input.graph.after.unread = ['rust']
  assert.deepEqual([full(input).kind, full(input).violations, full(input).gaps], ['blocked', review.violations, ['rust was not read completely']])
  const fixed = change(commit({ 'cli/label.ts': format }))
  assert.deepEqual([full(fixed).kind, full(fixed).violations, full(fixed).advice], ['needsReader', [], [alike]])
})

test('without a merge base there is no result and no growth figure', () => {
  git('checkout', '-q', '--orphan', 'other')
  const other = commit({ 'new.ts': 'export {}\n' })
  git('checkout', '-q', 'main')
  assert.equal(mergeBase(other, head), null)
  const review = reviewChange({ ...change(), base: mergeBase(other, head) })
  assert.deepEqual(review, { kind: 'missingBase' })
  assert.deepEqual(show(review), ['missingBase · There is no merge base, so nothing was compared and growth is unknown'])
})

test('a missing, blank or short revision is refused, also when every part has the same one', () => {
  for (const name of ['base', 'head'] as const) for (const wrong of [undefined, '', ' ', 'main', head.slice(0, 12), head + ' ', 7, [head], ...(name === 'head' ? [null] : [])]) {
    const input: any = change()
    for (const part of [input, input.owners, input.graph, input.files, input.similar]) if (wrong === undefined) delete part[name]; else part[name] = wrong
    assert.throws(() => reviewChange(input), TypeError, name + ' ' + wrong)
    assert.throws(() => reviewChange({ ...input, base: name === 'head' ? null : input.base }), TypeError)
  }
})

test('results of another base or head are never joined', () => {
  for (const part of ['owners', 'graph', 'files', 'similar'] as const) for (const wrong of [{ base: 'other' }, { head: 'other' }]) {
    const input = change()
    Object.assign(input[part], wrong)
    assert.deepEqual(reviewChange(input), { kind: 'mixedRevisions' }, part)
  }
})

test('a check that did not run is a gap, and a missing search for similar code asks for a reader', () => {
  for (const [part, gap] of [['graph', 'Imports were not checked'], ['files', 'Files were not compared']] as const) {
    const { [part]: _, ...rest } = change()
    assert.deepEqual([full(rest).kind, full(rest).gaps], ['incomplete', [gap]])
    assert.equal('lines' in full(rest), part !== 'files')
  }
  const { owners: _, ...unowned } = change(), { similar: __, ...unsearched } = change()
  // Without owners nobody knows whether an import crosses a border.
  assert.deepEqual([full(unowned).kind, full(unowned).gaps[0], full(unowned).gaps.length], ['incomplete', 'Ownership was not checked', 4])
  assert.deepEqual([full(unsearched).kind, full(unsearched).advice], ['needsReader', [{ text: 'Nobody looked for similar code', at: [] }]])
  const input = change()
  input.owners.after = input.owners.after.filter(({ path }) => path !== 'docs/label.md')
  assert.deepEqual([full(input).kind, full(input).gaps], ['incomplete', ['docs/label.md is missing in the ownership list']])
})

test('new owner conflicts, a second implementation, a cycle and generated drift each name their files', () => {
  const claims = (path: string, ...owners: [string, number][]) => ({ path, matches: owners.map(([owner, specificity]) => ({ owner, specificity })) })
  const cases: [(input: ReturnType<typeof change>) => void, string, string[]][] = [
    [input => { input.owners.after = input.owners.after.map(row => row.path === 'docs/label.md' ? claims(row.path, ['cli', 2], ['docs', 2], ['core', 1]) : row) }, 'Two owners claim this file: cli, docs', ['docs/label.md']],
    [input => { input.owners.after = input.owners.after.map(row => row.path === 'docs/label.md' ? claims(row.path) : row) }, 'No owner', ['docs/label.md']],
    [input => { input.graph.after.operations = [...input.graph.after.operations, { id: 'role.label', major: 1, owner: 'cli', file: 'cli/label.ts' }] }, 'role.label version 1 has 2 implementations', ['cli/label.ts', 'core/public.ts']],
    [input => { input.files.generated = [{ path: 'made.json', expected: 'x' }] }, 'The generated file differs from its recipe', ['made.json']],
    [input => { input.files.generated = [{ path: 'gone.json', expected: 'x' }] }, 'The generated file is missing', ['gone.json']],
  ]
  for (const [edit, text, at] of cases) {
    const input = change()
    edit(input)
    assert.deepEqual([full(input).kind, full(input).violations], ['blocked', [{ text, at }]], text)
  }
  const input = change()
  input.graph.after.exports = ['core/public.ts', 'cli/label.ts']
  input.graph.after.imports = [...imports, row('core/public.ts', 'cli/label.ts', 'open')]
  assert.deepEqual(full(input).violations, [{ text: 'cli and core now depend on each other', at: ['cli/label.ts#L1'] }, { text: 'core and cli now depend on each other', at: ['core/public.ts#L1'] }])
})

test('the owner of an import is the single strongest match at its own revision', () => {
  const claim = (rows: Required<Change>['owners']['after'], ...matches: [string, number][]) => rows.map(row => row.path === 'core/access.ts' ? { ...row, matches: matches.map(([owner, specificity]) => ({ owner, specificity })) } : row)
  // The same old import now reaches another owner, so it is a new problem.
  const moved = change()
  moved.owners.after = claim(moved.owners.after, ['core', 1], ['data', 2])
  assert.deepEqual([full(moved).violations, full(moved).baseline], [[{ text: 'tui imports core/access.ts, a private file of data', at: ['tui/main.rs#L1'] }], [debt[0]]])
  // A tie has no owner. The tie blocks, and the import stays unknown.
  const tied = change()
  tied.owners.after = claim(tied.owners.after, ['core', 1], ['data', 1])
  assert.deepEqual([full(tied).violations, full(tied).gaps], [[{ text: 'Two owners claim this file: core, data', at: ['core/access.ts'] }], ['tui/main.rs imports core_lib::secret from core/access.ts, and an owner is unknown']])
})

test('an unread file, an unproven recipe and a gap in the base are not called clean', () => {
  const unread = change(), recipe = change(), base = change()
  unread.files.after = unread.files.after.map(({ text, ...file }) => file.path === 'docs/label.md' ? file : { ...file, text })
  unread.similar.pairs = []
  assert.deepEqual([full(unread).kind, full(unread).advice, full(unread).lines?.added], ['needsReader', [{ text: 'This file was not read, so its lines are not counted', at: ['docs/label.md'] }], 8])
  recipe.files.generated = [{ path: 'made.json', expected: null }]
  assert.deepEqual([full(recipe).kind, full(recipe).gaps], ['incomplete', ['made.json is generated, and its recipe did not run']])
  // The base did not read Rust, so nobody knows whether this import is new.
  base.graph.before = { ...graph([]), unread: ['rust'] }
  assert.deepEqual([full(base).kind, full(base).violations, full(base).unsure, full(base).gaps], ['incomplete', [], [debt[1]], ['Base: rust was not read completely']])
})

test('the command prints links from saved JSON, and its exit code separates a violation from a gap', () => {
  const run = (input: string) => spawnSync(process.execPath, [fileURLToPath(new URL('review-change.mts', import.meta.url))], { input, cwd: root, encoding: 'utf8' })
  const { status, stdout } = run(JSON.stringify(change()))
  assert.deepEqual([status, stdout.split('\n')], [0, ['needsReader · ' + base + ' to ' + head, 'For a reader · ' + alike.text + ' · cli/label.ts#L3 · core/access.ts#L3',
    'Already there · No owner · scripts/old.sh', 'Already there · tui imports core/access.ts, a private file of core · tui/main.rs#L1', 'Lines · 9 added, 0 removed, 0 moved', '']])
  const blocked = change(), { files: _, ...partial } = change(), { base: __, ...baseless } = change(), escape = String.fromCharCode(27), override = String.fromCharCode(0x202e)
  blocked.owners.after = [...blocked.owners.after, { path: 'a' + override + '\n' + escape + '[2J', matches: [] }]
  assert.deepEqual([run(JSON.stringify(blocked)).status, run(JSON.stringify(partial)).status, run(JSON.stringify({ ...change(), base: null })).status, run('{').status], [1, 2, 2, 2])
  const shown = run(JSON.stringify(blocked)).stdout
  assert.ok(shown.includes('New · No owner · a' + String.raw`\u202e\u000a\u001b[2J` + '\n'))
  assert.ok(!shown.includes(escape) && !shown.includes(override))
  const refused = run(JSON.stringify(baseless))
  assert.deepEqual([refused.status, refused.stdout, refused.stderr], [2, '', 'Expected the saved output for one change as JSON on stdin.\n'])
  assert.ok(run(JSON.stringify(partial)).stdout.endsWith('Unknown · Files were not compared\nLines · unknown\n'))
})
