import assert from 'node:assert/strict'
import { join, relative } from 'node:path'
import test from 'node:test'
import { inspectEdges, type Graph, type Import } from './dependencies.ts'

// Simulated graphs of pinned revisions. Two parts are recorded tool output and say so.
const open = 'core/public.ts', secret = 'core/secret.ts', cli = 'cli/main.ts', tui = 'tui/my view.ts'
const imported = (from: string, to: string | null, as = to ?? '#gone', language = 'ts'): Import => ({ from, as, to, language })
const quota = { id: 'quota.windows', major: 1, owner: 'core', file: open }
const graph = (change: Partial<Graph> = {}): Graph => ({ owners: { [open]: 'core', [secret]: 'core', [cli]: 'cli', [tui]: 'tui' }, exports: [open],
  imports: [imported(cli, open)], operations: [quota], unread: [], ...change })
const nothing = { violations: [], duplicates: [], cycles: [] }
const clean = { kind: 'clean', ...nothing, baseline: [], unsure: nothing, gaps: [] }
const privateImport = { from: cli, to: secret, consumer: 'cli', owner: 'core' }
const compare = (base: Partial<Graph>, head: Partial<Graph>) => inspectEdges({ base: graph(base), head: graph(head) })

test('public consumers pass, a private import fails with its path, and a second implementation names both files', () => {
  const callers = [imported(cli, open), imported(tui, open), imported(secret, open)]
  assert.deepEqual(compare({}, { imports: callers }), clean)
  assert.deepEqual(compare({}, { imports: [...callers, imported(cli, secret)] }), { ...clean, kind: 'blocked', violations: [privateImport] })
  const second = { ...quota, owner: 'cli', file: cli }, declarations = [{ owner: 'cli', file: cli }, { owner: 'core', file: open }]
  assert.deepEqual(compare({}, { imports: callers, operations: [quota, second] }), { ...clean, kind: 'blocked', duplicates: [{ id: 'quota.windows', major: 1, declarations }] })
  // A private alias stays a separate finding, and one file can hold both.
  const both = compare({}, { imports: [imported(cli, secret, '#quota')], operations: [quota, second] })
  assert.deepEqual([both.violations, both.duplicates.length], [[privateImport], 1])
})

test('recorded compiler and Cargo output shows an alias to a private file, a missing module and a crate dependency', () => {
  // tsc 5.9.3 --traceResolution for cli/main.ts, without the paths of the machine and the library lookups.
  const trace = `======== Module name '#quota' was successfully resolved to 'core/secret.ts'. ========
======== Module name '../core/public.ts' was successfully resolved to 'core/public.ts'. ========
======== Module name '#gone' was not resolved. ========`
  const typescript = [...trace.matchAll(/^=+ Module name '(.+)' was (?:successfully resolved to '(.+)'|not resolved)\. =+$/gm)].map(([, as, to]) => imported(cli, to ?? null, as))
  // cargo 1.97.1 metadata --no-deps, with the workspace at /ws and only the fields that name an edge.
  const packages = [{ name: 'core-lib', manifest_path: '/ws/crates/core/Cargo.toml', dependencies: [] },
    { name: 'tui', manifest_path: '/ws/crates/tui/Cargo.toml', dependencies: [{ name: 'core-lib', rename: 'engine', path: '/ws/crates/core', kind: null }] }]
  const at = (path: string) => relative('/ws', path)
  const rust = packages.flatMap(({ manifest_path, dependencies }) => dependencies.map(({ rename, path }) => imported(at(manifest_path), at(join(path, 'Cargo.toml')), rename, 'rust')))
  const owners = { ...graph().owners, 'crates/core/Cargo.toml': 'engine', 'crates/tui/Cargo.toml': 'tui' }
  const got = inspectEdges({ base: graph({ owners }), head: graph({ owners, imports: [...typescript, ...rust] }) })
  assert.deepEqual([got.kind, got.violations, got.gaps], ['blocked', [privateImport, { from: 'crates/tui/Cargo.toml', to: 'crates/core/Cargo.toml', consumer: 'tui', owner: 'engine' }],
    ['cli/main.ts imports #gone, which was not found']])
})

test('a changed export or owner breaks an unchanged import, and a restored export passes again', () => {
  const imports = [imported(cli, secret)], shared = { imports, exports: [open, secret] }
  assert.deepEqual(compare(shared, shared), clean)
  assert.deepEqual(compare(shared, { imports }).violations, [privateImport])
  assert.deepEqual(compare({ imports }, shared), clean)
  // The same import was private before, but now it reaches another owner or comes from one.
  assert.deepEqual(compare({ imports }, { imports }), { ...clean, baseline: [privateImport] })
  const moved = { ...graph().owners, [secret]: 'data' }, taken = { ...graph().owners, [cli]: 'tools' }
  assert.deepEqual(compare({ imports }, { imports, owners: moved }).violations, [{ ...privateImport, owner: 'data' }])
  assert.deepEqual(compare({ imports }, { imports, owners: taken }).violations, [{ ...privateImport, consumer: 'tools' }])
  // An import inside one owner becomes private when its target moves away.
  const inner = { imports: [imported(open, secret)] }
  assert.deepEqual([compare(inner, inner).kind, compare(inner, { ...inner, owners: moved }).violations.length], ['clean', 1])
})

test('majors may stand side by side, and only an added declaration is a new duplicate', () => {
  const row = (file: string, change = {}) => ({ ...quota, file, ...change }), [a, b, c] = [row(open), row(secret), row(cli)]
  const added = (before: Graph['operations'], after: Graph['operations']) => compare({ operations: before }, { operations: after }).duplicates.map(({ major, declarations }) => [major, declarations.length])
  assert.deepEqual(added([a], [a, row(secret, { major: 2 })]), [])
  assert.deepEqual(added([a], [a, row(secret, { id: 'quota.reset' })]), [])
  assert.deepEqual(added([a], [a, row(secret, { major: 2 }), row(cli, { major: 2 })]), [[2, 2]])
  assert.deepEqual([added([a, b], [a, b]), added([a, b, c], [a, b]), added([a, b], [a, b, c])], [[], [], [[1, 3]]])
  assert.deepEqual([added([a, b], [a, c]), added([a, b], [a, { ...b, owner: 'cli' }]), added([a], [a, a])], [[[1, 2]], [[1, 2]], [[1, 2]]])
})

test('a new cycle between owners blocks and names each link, and an old one does not', () => {
  const forth = imported(cli, open), back = imported(secret, cli), exports = [open, cli, tui]
  const got = compare({ exports }, { exports, imports: [forth, back] })
  assert.deepEqual([got.kind, got.violations, got.cycles], ['blocked', [], [{ from: 'cli', to: 'core' }, { from: 'core', to: 'cli' }]])
  assert.equal(compare({ exports, imports: [forth, back] }, { exports, imports: [forth, back] }).kind, 'clean')
  // Three owners form a cycle. A link that only leads to it is not on it.
  const owners = { ...graph().owners, 'docs/a.ts': 'docs' }, ring = [forth, imported(open, tui), imported(tui, cli)]
  assert.deepEqual(compare({ owners, exports }, { owners, exports, imports: [...ring, imported('docs/a.ts', cli)] }).cycles.map(({ from, to }) => from + '>' + to), ['cli>core', 'core>tui', 'tui>cli'])
  // A second way round an old cycle is new, although both owners were on one before.
  const wide = [forth, back, imported(tui, open), imported(open, tui)]
  assert.deepEqual(compare({ exports, imports: wide }, { exports, imports: [...wide, imported(cli, tui)] }).cycles, [{ from: 'cli', to: 'tui' }])
})

test('what the tools did not read is never clean, and it hides no violation that was found', () => {
  const gap = (change: Partial<Graph>) => { const { kind, gaps, violations } = compare({}, change); return [kind, gaps.length, violations.length] }
  const copy = 'vendor/core@0.9/public.ts'
  for (const change of [{ unread: ['rust'] }, { imports: [imported(cli, null)] }, { imports: [imported(cli, copy, '#core')] }, { imports: [imported('new.ts', open)] },
    { imports: [imported(cli, 'constructor')] }, { owners: { ...graph().owners, [open]: '' } },
    { owners: { ...graph().owners, [open]: ' ' } }, { owners: { ...graph().owners, [cli]: '\t' } }, { owners: { ...graph().owners, [open]: 7 as never } },
    ...[{ id: '' }, { owner: '' }, { file: '' }, { id: ' ' }, { owner: ' ' }, { file: ' ' }, { major: 1.5 }, { major: -1 }, { major: undefined as never }].map(part => ({ operations: [{ ...quota, ...part }] }))])
    assert.deepEqual(gap(change), ['incompleteGraph', 1, 0], JSON.stringify(change))
  assert.deepEqual(compare({}, { imports: [imported(cli, copy, '#core')] }).gaps, ['cli/main.ts imports #core from vendor/core@0.9/public.ts, and an owner is unknown'])
  assert.deepEqual(gap({ unread: ['rust'], imports: [imported(cli, secret)] }), ['blocked', 1, 1])
  assert.equal(compare({ operations: [] }, { operations: [{ ...quota, major: 0 }] }).kind, 'clean')
  assert.throws(() => inspectEdges({ base: null, head: graph() }), /missingBase/)
})

test('an import without its language is never clean, and a private one stays visible', () => {
  const gap = 'cli/main.ts imports core/public.ts, and its language is unknown', hiddenGap = gap.replace('public', 'secret')
  for (const language of [undefined, null, '', ' ', 7] as never[]) {
    const bare = (to: string) => ({ ...imported(cli, to), language })
    assert.deepEqual(compare({}, { imports: [bare(open)] }), { ...clean, kind: 'incompleteGraph', gaps: [gap] })
    assert.deepEqual(compare({}, { imports: [bare(secret)] }), { ...clean, kind: 'blocked', violations: [privateImport], gaps: [hiddenGap] })
    // The base listed this private import, so it is old. Only the gap is left.
    const old = compare({ imports: [bare(secret)] }, { imports: [bare(secret)] })
    assert.deepEqual([old.kind, old.baseline, old.gaps], ['incompleteGraph', [privateImport], [hiddenGap]])
    // It can belong to the language that the base did not read, so nobody knows whether it is new.
    const unsure = compare({ unread: ['rust'], imports: [] }, { imports: [bare(secret)] })
    assert.deepEqual([unsure.kind, unsure.violations, unsure.unsure.violations], ['incompleteGraph', [], [privateImport]])
    // A gap in the base alone does not spoil a complete head.
    assert.deepEqual(compare({ imports: [bare(open)] }, {}), clean)
  }
  // A missing name must not say that an owner is a different one.
  const blank = compare({}, { owners: { ...graph().owners, [cli]: ' ' }, imports: [imported(cli, secret)] })
  assert.deepEqual([blank.kind, blank.violations, blank.gaps], ['incompleteGraph', [], ['cli/main.ts imports core/secret.ts from core/secret.ts, and an owner is unknown']])
})

test('a gap in the base makes only the findings unsure that it could have hidden', () => {
  const imports = [imported(cli, secret)], second = { ...quota, file: cli }
  // Nothing new at the head, so an old gap does not matter.
  assert.deepEqual(compare({ unread: ['ts'] }, {}), clean)
  for (const base of [{ unread: ['ts'], imports: [] }, { imports: [imported(cli, null)] }]) {
    const got = compare(base, { imports })
    assert.deepEqual([got.kind, got.violations, got.unsure.violations], ['incompleteGraph', [], [privateImport]])
    assert.match(got.gaps.join(), /^Base: /)
  }
  // The gap is in another language or another file, or the base did list this import.
  for (const base of [{ unread: ['rust'], imports: [] }, { imports: [imported(tui, null)] }, { unread: ['ts'], imports, exports: [open, secret] }])
    assert.deepEqual([compare(base, { imports }).kind, compare(base, { imports }).violations], ['blocked', [privateImport]])
  const twice = compare({ unread: ['rust'] }, { operations: [quota, second] })
  assert.deepEqual([twice.kind, twice.duplicates, twice.unsure.duplicates.length], ['incompleteGraph', [], 1])
  const known = compare({ unread: ['rust'], operations: [quota, second] }, { operations: [quota, { ...second, owner: 'cli' }] })
  assert.deepEqual([known.kind, known.duplicates.length], ['blocked', 1])
  const exports = [open, cli], round = compare({ exports, unread: ['rust'] }, { exports, imports: [imported(cli, open), imported(open, cli)] })
  assert.deepEqual([round.kind, round.cycles, round.unsure.cycles.length], ['incompleteGraph', [], 2])
})

test('the order of the input and repeated rows do not change the report', () => {
  const head = graph({ imports: [imported(cli, secret), imported(tui, secret), imported(open, cli), imported(cli, null), imported(tui, null)], operations: [quota, { ...quota, file: cli }, { ...quota, file: secret }], unread: ['rust', 'go'] })
  const turned = { ...head, imports: [...head.imports, ...head.imports].reverse(), operations: [...head.operations].reverse(), unread: [...head.unread].reverse() }
  const report = inspectEdges({ base: graph(), head })
  assert.deepEqual([report.violations.length, report.cycles.length, report.gaps.length], [3, 2, 4])
  assert.deepEqual(inspectEdges({ base: graph(), head: turned }), report)
})
