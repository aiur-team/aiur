import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-12.md, integration/methods.json (V1-12-B), integration/reviews/01-13.md,
// integration/CODE-NAVIGATION.md, components/group-code-health/src/ownership.ts and growth.ts. The import check and the full review are not merged yet.
// Domain of the owners: two paths, each absent or with one of seven sets of matching owners, before and after, and a missing base.
// Domain of the imports: which of two files of one package are public before and after, a file that changes its owner, five imports of a CLI, a Rust importer, an import inside the package,
// an import back, gaps in either language and one or two declarations of an operation.
// Domain of the declarations: three files that hold one operation at major 1, at major 2 or not, before and after.

// Domain of the growth: two files with six contents before and after, one generated file, four expected digests, one of them for another head.
// Domain of the review: every combination of its findings, at one revision or with one part from another base or head.
export const contract = {
  owner: 'BO-12',
  scope: 'What one change adds to a code base: new ownership conflicts, new forbidden imports, second implementations, growth and generated drift.',
  assumptions: [
    'The language tools resolve each import to its real file, and name every part of the graph that they did not read.',
    'Base and head are pinned revisions, and every file is listed with its digest.',
    'An approved recipe produced the expected digest of a generated file. It names the head whose sources it used.',
    'The list of similar code was made for the same base and head.',
  ],
  invariants: [
    'Only a problem that is new at the head blocks. A file with another set of tied owners is new and needs review, also when one owner left.',
    'An old import or declaration is old only with the same owners. The same files under another owner are a new problem.',
    'A second declaration of one operation and major is new only if a declaration was added. Removing one of three never blocks.',
    'Every import that reaches a private file of another owner is reported with both paths, also when only the export or the owner changed.',
    'A link between owners that lies on a circle, and did not before, blocks. It is named with both owners.',
    'An import inside one owner, or of a public file, is no finding. Two callers of one operation are no duplicate, two declarations of one ID and major are. Two majors may stand side by side.',
    'A gap in the head never gives a clean result, and never hides a violation that was found. An operation without a name is a gap.',
    'A finding that a gap in the base could have hidden is unsure. It is named, it keeps the result from being clean, and the change is not blamed for it.',
    'Added, removed and moved lines are counted once. A move adds nothing, a copy is growth, and an unread file is uncounted, not zero.',
    'Generated output is judged by its digest for this head, not its length or the digest of another head, and never counts as authored growth.',
    'Similar code and size are advice. They never block, and they never excuse a violation. Without a base there is no result.',
  ],
  progress: 'When base and head were read completely and the recipe ran for this head, each change is clean, blocked or needs a reader. ' +
    'A missing base or a gap can be repaired, and the same input then gives the same report again.',
  exclusions: [
    'Whether the compiler or Cargo reports every import (a mixed-language fixture with the real tools).',
    'Lines that changed while they moved, short blocks and files that were reordered. The merged growth code has its own rules for them.',
    'Whether similar code is a true duplicate (a reviewer), review thresholds (BO-14), operation declarations (BO-04).',
    'Dynamic imports, and code that is reached without an import.',
  ],
  tickets: {
    'V1-12-A': 'inspectOwners: an old unowned file stays in the baseline, and a new path with two equal owners names both and blocks.',
    'V1-12-B': 'inspectEdges: an unchanged CLI import fails with both paths after the export is gone, passes after it is public again, and a gap is incomplete.',
    'V1-12-C': 'compareTrees: 80 moved lines are 80 moved and none added. A generated file of equal length with another digest is drift.',
    'V1-12-D': 'reviewChange: similar helpers need a reader, a forbidden import blocks on its own, and a missing base gives missingBase. The run over a real tree needs its own test.',
  },
} as const

export type Match = { owner: string, strength: number }
export type OwnerRow = { path: string, matches: readonly Match[] }
export type OwnerFinding = { path: string, kind: 'unowned' | 'ambiguous', owners: string[] }
export type WeakerOwners = 'all debt blocks' | 'same path is inherited' | 'same kind is inherited' | 'every match is an owner' | 'first match wins' | 'no base means empty' | 'unowned is fine'
/** Separates new ownership conflicts from those that the base already had. */
export function inspectOwners(base: readonly OwnerRow[] | null, head: readonly OwnerRow[], weaker?: WeakerOwners): { baseline: OwnerFinding[], violations: OwnerFinding[],
  blocked: boolean } | 'missingBase' | 'invalid' {
  if (!base && weaker !== 'no base means empty') return 'missingBase'
  for (const rows of [base ?? [], head]) if (new Set(rows.map(row => row.path)).size < rows.length || rows.some(row => !row.path || row.matches.some(match => !match.owner ||
    !(match.strength >= 0)))) return 'invalid'
  const find = (rows: readonly OwnerRow[]) => rows.flatMap((row): OwnerFinding[] => {
    const best = Math.max(...row.matches.map(match => match.strength)), strongest = row.matches.filter(match => match.strength === best || weaker === 'every match is an owner')
    const owners = [...new Set((weaker === 'first match wins' ? strongest.slice(0, 1) : strongest).map(match => match.owner))].sort()
    return owners.length === 1 || (!owners.length && weaker === 'unowned is fine') ? [] : [{ path: row.path, kind: owners.length ? 'ambiguous' : 'unowned', owners }]
  }).sort((a, b) => a.path < b.path ? -1 : 1)
  const before = find(base ?? []), now = find(head)
  const old = (item: OwnerFinding) => weaker !== 'all debt blocks' && before.some(was => was.path === item.path && (weaker === 'same path is inherited' || (was.kind === item.kind &&
    (weaker === 'same kind is inherited' || was.owners.join() === item.owners.join()))))
  const violations = now.filter(item => !old(item))
  return { baseline: now.filter(old), violations, blocked: violations.length > 0 }
}

function ownersAll(weaker?: WeakerOwners) {
  const one = (owner: string, strength = 8): Match => ({ owner, strength })
  // truth is the set of strongest owners, written by hand.
  const sets = [{ matches: [], truth: '' }, { matches: [one('X')], truth: 'X' }, { matches: [one('Y'), one('X', 4)], truth: 'Y' }, { matches: [one('X'), one('Y')], truth: 'X,Y' },
    { matches: [one('Y'), one('X'), one('Y')], truth: 'X,Y' }, { matches: [one('Z'), one('X')], truth: 'X,Z' }, { matches: [one('Z', 0)], truth: 'Z' }]
  const found = new Set<string>(), options = [undefined, ...sets], bad = (truth: string) => truth === '' || truth.includes(',')
  let count = 0, blocked = 0, inherited = 0
  for (const oldA of options) for (const oldB of options) for (const a of options) for (const b of options) {
    const rows = (x?: typeof sets[number], y?: typeof sets[number]) => [...x ? [{ path: 'a.ts', matches: x.matches }] : [], ...y ? [{ path: 'b.ts', matches: y.matches }] : []]
    const got = inspectOwners(rows(oldA, oldB), rows(a, b), weaker)
    assert.ok(typeof got === 'object')
    count++
    if (got.blocked) blocked++
    if (got.baseline.length) inherited++
    for (const [path, was, now] of [['a.ts', oldA, a], ['b.ts', oldB, b]] as const) {
      const fresh = now && bad(now.truth) && was?.truth !== now.truth, shown = got.violations.find(item => item.path === path), kept = got.baseline.find(item => item.path === path)
      for (const item of [shown, kept]) if (item && (item.owners.join() !== now?.truth || item.kind !== (now.truth ? 'ambiguous' : 'unowned'))) found.add('wrong owners named')
      if (fresh && kept) found.add('new conflict hidden')
      if (fresh && shown?.owners.join() !== now.truth) found.add('new conflict hidden')
      if (!fresh && shown) found.add('false alarm')
      if (now && bad(now.truth) && !fresh && !kept) found.add('old debt hidden')
    }
    if (got.blocked !== got.violations.length > 0) found.add('wrong block')
    const paths = [...got.violations, ...got.baseline].map(item => item.path)
    if (new Set(paths).size < paths.length) found.add('conflict named twice')
  }
  if (inspectOwners(null, [{ path: 'a.ts', matches: [] }], weaker) !== 'missingBase') found.add('result without a base')
  return { count, blocked, inherited, found }
}

test('BO-12 bounded: every owner of two paths before and after', () => {
  const { count, blocked, inherited, found } = ownersAll()
  assert.deepEqual([[...found], count, blocked, inherited], [[], 4_096, 2_652, 732])
  const twice = [{ path: 'a.ts', matches: [] }, { path: 'a.ts', matches: [] }]
  assert.deepEqual([inspectOwners([], twice), inspectOwners([], [{ path: '', matches: [] }])], ['invalid', 'invalid'])
  for (const match of [{ owner: '', strength: 8 }, { owner: 'X', strength: -1 }, { owner: 'X', strength: NaN }]) assert.equal(inspectOwners([], [{ path: 'a.ts', matches: [match] }]), 'invalid')
  assert.equal(inspectOwners(twice, []), 'invalid')
})

test('BO-12 negative control: each weaker ownership rule hides or invents a conflict', () => {
  for (const [weaker, fault] of Object.entries({ 'all debt blocks': 'false alarm', 'same path is inherited': 'new conflict hidden', 'same kind is inherited': 'new conflict hidden',
    'every match is an owner': 'false alarm',
    'first match wins': 'new conflict hidden', 'no base means empty': 'result without a base', 'unowned is fine': 'new conflict hidden' } satisfies Record<WeakerOwners, string>))
    assert.ok(ownersAll(weaker as WeakerOwners).found.has(fault), weaker)
})

export type Import = { from: string, language: 'ts' | 'rust', as: string, to: string | null }
export type Operation = { id: string, major: number, owner: string, file: string }
// owners: the owner of each file. exports: the public files. to is null when the tool could not resolve the import.
export type Graph = { owners: Readonly<Record<string, string>>, exports: readonly string[], imports: readonly Import[], unread: readonly ('ts' | 'rust')[],
  operations: readonly Operation[] }
export type Edge = { from: string, to: string, owner: string }
export type EdgeReport = 'missingBase' | { is: 'clean' | 'blocked' | 'incompleteGraph', violations: Edge[], inherited: Edge[], duplicates: { id: string, major: number, files: string[] }[],

  cycles: string[],
  // Findings that may be older than this change.
  unsure: string[], gaps: string[] }
export type WeakerEdges = 'only changed imports' | 'trust the written name' | 'gap is clean' | 'gap hides findings' | 'own files count' | 'public files count' | 'callers are duplicates' |
  'one declaration is enough' | 'old and new alike' |
  'a gap in the base is old debt' | 'ignore cycles' | 'any owner is the same' | 'an owner on an old circle is old' |
  'every name has an owner' | 'an unnamed operation is dropped' | 'blame the change for an unread base' |
  'a removed declaration is new' | 'one major for each name' | 'old declarations stay new' |
  'the importer may change its owner' | 'a declaration may change its owner'




const key = ({ from, to }: { from: string, to: string }) => JSON.stringify([from, to])

// A file name comes from outside. A name such as constructor must not find what every object inherits.
const ownerOf = (graph: Graph, file: string, weaker?: WeakerEdges) => Object.hasOwn(graph.owners, file) || weaker === 'every name has an owner' ? graph.owners[file] : undefined

// Imports that reach a private file of another owner.
const forbidden = (graph: Graph, weaker?: WeakerEdges) => graph.imports.flatMap((item): Edge[] => {
  if (!item.to || (weaker === 'trust the written name' && item.as.startsWith('#'))) return []
  const owner = ownerOf(graph, item.to, weaker)
  if ((owner === ownerOf(graph, item.from, weaker) && weaker !== 'own files count') || (graph.exports.includes(item.to) && weaker !== 'public files count')) return []
  return [{ from: item.from, to: item.to, owner: owner ?? 'nobody' }]
}).sort((a, b) => key(a) < key(b) ? -1 : 1)

// Everything that the tools did not read or could not resolve.
const gapsOf = (graph: Graph, weaker?: WeakerEdges) => [...graph.unread.map(language => language + ' not read'),
  ...graph.imports.filter(item => !item.to || !ownerOf(graph, item.to, weaker) || !ownerOf(graph, item.from, weaker)).map(item => item.from + ' imports ' + item.as),
  ...graph.operations.filter(item => !(item.id && item.major && item.owner) && weaker !== 'an unnamed operation is dropped').map(item => 'operation without a name in ' + item.file)].sort()

// Operations with more than one declaration of the same major.
const claims = (graph: Graph, weaker?: WeakerEdges) => {
  const named = graph.operations.filter(item => item.id && item.major).map(item => ({ ...item, major: weaker === 'one major for each name' ? 1 : item.major }))
  const keys = [...new Set(named.map(item => JSON.stringify([item.id, item.major])))].sort().map(text => JSON.parse(text) as [string, number])
  return keys.map(([id, major]) => ({ id, major, files: named.filter(item => item.id === id && item.major === major).map(item => item.file).sort() })).filter(item => item.files.length > 1)
}

// A link between two owners lies on a circle when its end can reach its start. Unresolved imports are already a gap.
const circles = (graph: Graph) => {
  const links = [...new Set(graph.imports.flatMap(({ from, to }) => {
    const [a, b] = [ownerOf(graph, from), to && ownerOf(graph, to)]
    return a && b && a !== b ? [JSON.stringify([a, b])] : []
  }))].sort().map(text => JSON.parse(text) as [string, string])
  return links.filter(([start, end]) => {
    const reached = [end]
    for (const owner of reached) for (const [from, to] of links) if (from === owner && !reached.includes(to)) reached.push(to)
    return reached.includes(start)
  }).map(link => link.join(' > '))
}

// Findings that the base cannot confirm as new, because it was not read completely there.
function unsureOf(base: Graph, head: Graph, found: { violations: readonly Edge[], duplicates: readonly { id: string, major: number, files: string[] }[], cycles: readonly string[] }) {
    if (!gapsOf(base).length) return { violations: [], duplicates: [], cycles: [] }
  const listed = (edge: Edge) => base.imports.some(item => item.from === edge.from && item.to === edge.to)
  const blind = (edge: Edge) => base.imports.some(item => item.from === edge.from && !item.to) ||
    head.imports.some(item => item.from === edge.from && item.to === edge.to && base.unread.includes(item.language))
  const declared = (id: string, major: number, file: string) => base.operations.some(item => item.id === id && item.major === major && item.file === file)


  return { violations: found.violations.filter(edge => !listed(edge) && blind(edge)), duplicates: found.duplicates.filter(({ id, major, files }) => files.some(file => !declared(id, major, file))),
    cycles: found.cycles }
}

/** Finds what the imports and declarations of the head add to those of the base. */
export function inspectEdges(base: Graph | null, head: Graph, weaker?: WeakerEdges): EdgeReport {
  if (!base) return 'missingBase'
  // A file that went to another owner makes an old import a new problem.
  const full = (graph: Graph) => (edge: Edge) => key(edge) + (weaker === 'any owner is the same' ? '' : edge.owner) +
    ' for ' + (weaker === 'the importer may change its owner' ? '' : ownerOf(graph, edge.from))
  const before = new Set(forbidden(base, weaker).map(full(base))), all = forbidden(head, weaker), gaps = gapsOf(head, weaker)
  const inherited = all.filter(edge => before.has(full(head)(edge)) || (weaker === 'a gap in the base is old debt' && gapsOf(base).length)),
    same = new Set(base.imports.map(item => item.to && key({ from: item.from, to: item.to })))
  const violations = weaker === 'old and new alike' ? all : all.filter(edge => !inherited.includes(edge) && !(weaker === 'only changed imports' && same.has(key(edge))))
  // How often one owner declares the operation in one file. Only one more than before is new.
  const times = (graph: Graph, row: Operation) => graph.operations.filter(item => item.id === row.id && item.major === row.major && item.file === row.file &&
    (item.owner === row.owner || weaker === 'a declaration may change its owner')).length
  const old = claims(base, weaker).map(item => JSON.stringify(item))
  const added = (claim: { id: string, major: number, files: readonly string[] }) => weaker === 'old declarations stay new' ||
    (weaker === 'a removed declaration is new' ? !old.includes(JSON.stringify(claim)) : head.operations.some(row => row.id === claim.id && row.major === claim.major && times(head,
      row) > times(base, row)))
  const duplicates = weaker === 'one declaration is enough' ? [] : claims(head, weaker).filter(added)
  if (weaker === 'callers are duplicates' && head.imports.length > 1) duplicates.push({ id: 'quota.windows', major: 1, files: head.imports.map(item => item.from) })
  const was = circles(base), circled = was.flatMap(link => link.split(' > '))
  const known = (link: string) => weaker === 'an owner on an old circle is old' ? link.split(' > ').every(owner => circled.includes(owner)) : was.includes(link)
  const cycles = weaker === 'ignore cycles' ? [] : circles(head).filter(link => !known(link))
  if (gaps.length && weaker === 'gap hides findings') return { is: 'incompleteGraph', violations: [], inherited: [], duplicates: [], cycles: [], unsure: [], gaps }
  const open = weaker === 'blame the change for an unread base' ? { violations: [], duplicates: [], cycles: [] } : unsureOf(base, head, { violations, duplicates, cycles })
  const sure = { violations: violations.filter(edge => !open.violations.includes(edge)), duplicates: duplicates.filter(item => !open.duplicates.includes(item)),
    cycles: cycles.filter(link => !open.cycles.includes(link)) }
  const unsure = [...open.violations.map(edge => edge.from + ' imports ' + edge.to), ...open.duplicates.map(item => item.id), ...open.cycles]
  if (unsure.length) gaps.push(...gapsOf(base, weaker).map(gap => 'base: ' + gap))
  const bad = sure.violations.length + sure.duplicates.length + sure.cycles.length > 0
  return { is: bad ? 'blocked' : gaps.length && weaker !== 'gap is clean' ? 'incompleteGraph' : 'clean', ...sure, inherited, unsure, gaps }
}

const [open, secret, inner, cli, tui] = ['core/open.ts', 'core/secret.ts', 'core/inner.ts', 'cli/main.ts', 'tui/main.rs']
const ts = (from: string, to: string | null, as = to ?? '#lost'): Import => ({ from, language: 'ts', as, to })
const graphOf = (o: { exports: string[], secretOwner?: string, cliTo?: Import, rust?: boolean, back?: boolean, unread?: ('ts' | 'rust')[], twice?: boolean }): Graph => ({
  owners: { [open]: 'core', [secret]: o.secretOwner ?? 'core', [inner]: 'core', [cli]: 'cli', [tui]: 'tui' }, exports: [...o.exports, cli], unread: o.unread ?? [],
  imports: [ts(inner, secret), ...o.cliTo ? [o.cliTo] : [], ...o.rust ? [{ from: tui, language: 'rust' as const, as: secret, to: secret }] : [], ...o.back ? [ts(inner, cli)] : []],
  operations: [{ id: 'quota.windows', major: 1, owner: 'core', file: open }, ...o.twice ? [{ id: 'quota.windows', major: 1, owner: 'cli', file: cli }] : []],
})

function edgesAll(weaker?: WeakerEdges, stopAt?: string) {
  const found = new Set<string>(), count: Record<string, number> = {}, visible = [[], [open], [secret], [open, secret]], targets = [undefined, ts(cli, open), ts(cli, secret), ts(cli,
    secret, '#core'), ts(cli, null)]
  for (const oldExports of visible) for (const exports of visible) for (const was of targets.slice(0, 3)) for (const cliTo of targets) for (const secretOwner of ['core',
    'data']) for (const rust of [false, true]) for (const back of [false, true])
    for (const unread of [[], ['ts'], ['rust']] as ('ts' | 'rust')[][]) for (const oldGap of [false, true]) for (const twice of [false, true]) {
      if (stopAt && found.has(stopAt)) return { count, found }
      const got = inspectEdges(graphOf({ exports: oldExports, cliTo: was, rust, unread: oldGap ? ['ts'] : [] }), graphOf({ exports, secretOwner, cliTo, rust, back,
        unread, twice }), weaker)
      assert.ok(typeof got === 'object')
      count[got.is] = (count[got.is] ?? 0) + 1
      // Judged import by import, on who owns the file and whether it is public.
      const closed = !exports.includes(secret), oldClosed = !oldExports.includes(secret), at = cliTo?.to, oldAt = was?.to
      const facts = [
        { from: cli, to: at, now: at ? !exports.includes(at) : false, old: !!oldAt && oldAt === at && !oldExports.includes(oldAt) && !(at === secret && secretOwner === 'data') },
          { from: tui, to: secret, now: rust && closed,
          old: rust && oldClosed && secretOwner === 'core' },
        { from: inner, to: secret, now: secretOwner === 'data' && closed, old: false }, { from: inner, to: cli, now: false, old: false }]
      const lines = (rows: readonly { from: string, to?: string | null,
        owner?: string }[]) => rows.map(row => row.from + ' ' + row.to + ' ' + (row.owner ?? (row.to === secret ? secretOwner : 'core'))).sort().join()
      // The base did not read TypeScript: a new import of the CLI, a second declaration or a circle may be older.
      const added = facts.filter(item => item.now && !item.old), maybe = oldGap ? added.filter(item => item.from === cli && oldAt !== at) : []
      const fresh = added.filter(item => !maybe.includes(item)), kept = facts.filter(item => item.now && item.old)
      if (fresh.some(item => !got.violations.some(edge => edge.from === item.from && edge.to === item.to))) found.add('new violation hidden')
      if (kept.some(item => got.violations.some(edge => edge.from === item.from && edge.to === item.to))) found.add('old debt blocks')
      if (facts.some(item => !item.now && [...got.violations, ...got.inherited].some(edge => edge.from === item.from && edge.to === item.to))) found.add('false alarm')
      // The exact lines, without a copy and with the right owner.
      if (lines(got.violations) !== lines(fresh) || lines(got.inherited) !== lines(kept)) found.add('wrong lines')
      const twin = twice, round = back && (at === open || (at === secret && secretOwner === 'core')), double = twin && !oldGap, circle = round && !oldGap, lost = cliTo?.to === null
      if (JSON.stringify(got.duplicates) !== (double ? JSON.stringify([{ id: 'quota.windows', major: 1, files: [cli, open] }]) : '[]')) found.add('duplicate misjudged')
      if (got.cycles.join() !== (circle ? 'cli > core,core > cli' : '')) found.add('cycle misjudged')
      const doubt = [...maybe.map(item => cli + ' imports ' + item.to), ...twin && oldGap ? ['quota.windows'] : [], ...round && oldGap ? ['cli > core', 'core > cli'] : []]
      if (doubt.length && got.unsure.length < doubt.length) found.add('blamed on an unread base')
      if (got.unsure.join() !== doubt.join()) found.add('unsure finding misnamed')
      if (got.gaps.join() !== [...lost ? ['cli/main.ts imports #lost'] : [], ...unread.map(language => language + ' not read'),
        ...doubt.length ? ['base: ts not read'] : []].join()) found.add('gap misnamed')
      if (got.is === 'clean' && (unread.length || lost || doubt.length)) found.add('gap taken as clean')
      if ((got.is === 'blocked') !== (fresh.length > 0 || double || circle)) found.add('new violation hidden')
    }
  return { count, found }
}

test('BO-12 allowed: a public import and a second caller pass, and 80 moved lines add nothing', () => {
  const graph = graphOf({ exports: [open, secret], cliTo: ts(cli, open), rust: true })
  assert.deepEqual(inspectEdges(graph, graph), { is: 'clean', violations: [], inherited: [], duplicates: [], cycles: [], unsure: [], gaps: [] })
  assert.deepEqual(compareTrees([file('a.ts', 'X')], [file('b.ts', 'X')], []), { added: 0, removed: 0, moved: 80, uncounted: [], drift: [], unverified: [] })
})

test('BO-12 refused: an unchanged import after its export is gone, a second implementation, and a gap', () => {
  const before = graphOf({ exports: [open, secret], cliTo: ts(cli, secret, '#core') }), after = { ...before, exports: [open, cli] }
  const got = inspectEdges(before, after)
  assert.ok(typeof got === 'object')
  assert.deepEqual([got.is, got.violations], ['blocked', [{ from: cli, to: secret, owner: 'core' }]])
  const twice = inspectEdges(before, { ...before, operations: graphOf({ exports: [], twice: true }).operations })
  assert.deepEqual(typeof twice === 'object' && twice.duplicates, [{ id: 'quota.windows', major: 1, files: [cli, open] }])
  const gap = inspectEdges(before, { ...before, unread: ['rust'] })
  assert.deepEqual(typeof gap === 'object' && [gap.is, gap.gaps], ['incompleteGraph', ['rust not read']])
})

test('BO-12 regression: a gap in the base makes only the findings unsure that it could hide', () => {
  const graph = (more: Partial<Graph>): Graph => ({ ...graphOf({ exports: [open] }), operations: [], ...more }), lost = { ...ts(tui, null), language: 'rust' as const }
  const said = (base: Graph, head: Graph) => { const got = inspectEdges(base, head); assert.ok(typeof got === 'object'); return [got.is, got.violations.length, got.duplicates.length, got.unsure] }
  // The gap is an import of another file, or a language in which the new import is not written.
  const read = { ...lost, as: open, to: open }
  assert.deepEqual(said(graph({ imports: [ts(cli, open), lost] }), graph({ imports: [ts(cli, secret), read] })), ['blocked', 1, 0, []])
  assert.deepEqual(said(graph({ imports: [read], unread: ['rust'] }), graph({ imports: [ts(cli, secret), read] })), ['blocked', 1, 0, []])
  assert.deepEqual(said(graph({ unread: ['ts'], imports: [] }), graph({ imports: [ts(cli, secret)] })), ['incompleteGraph', 0, 0, [cli + ' imports ' + secret]])
  // Both declarations were read in the base, and one of them has another owner now.
  const two = (owner: string) => [{ id: 'x.y', major: 1, owner: 'core', file: open }, { id: 'x.y', major: 1, owner, file: cli }]
  assert.deepEqual(said(graph({ operations: two('core'), unread: ['rust'] }), graph({ operations: two('cli') })), ['blocked', 0, 1, []])
  // Two declarations without a major, or without an ID, are gaps. They are no duplicate.
  for (const part of [{ major: 0 }, { id: '' }]) assert.deepEqual(said(graph({}), graph({ operations: two('cli').map(row => ({ ...row, ...part })) })), ['incompleteGraph', 0, 0, []])
})

test('BO-12 recovery: a restored export and a restored base give the first clean report again', () => {
  const graph = graphOf({ exports: [open, secret], cliTo: ts(cli, secret) }), closed = { ...graph, exports: [open, cli] }
  assert.equal(inspectEdges(null, graph), 'missingBase')
  const again = inspectEdges(closed, graph)
  assert.deepEqual(typeof again === 'object' && [again.is, again.violations], ['clean', []])
  assert.deepEqual(inspectEdges(graph, { ...graph, imports: [...graph.imports].reverse() }), inspectEdges(graph, graph))
  assert.equal(compareTrees(null, [file('a.ts', 'X')], []), 'missingBase')
})

test('BO-12 bounded: every change of exports, owners, imports, gaps and declarations', () => {
  const { count, found } = edgesAll()
  assert.deepEqual([[...found], count], [[], { clean: 1_290, blocked: 12_621, incompleteGraph: 9_129 }])
})

test('BO-12 negative control: each weaker import check hides or invents a violation', () => {
  for (const [weaker, fault] of Object.entries({ 'only changed imports': 'new violation hidden', 'trust the written name': 'new violation hidden', 'gap is clean': 'gap taken as clean',
    'gap hides findings': 'new violation hidden',
    'own files count': 'false alarm', 'public files count': 'false alarm', 'callers are duplicates': 'duplicate misjudged', 'one declaration is enough': 'duplicate misjudged',
      'old and new alike': 'old debt blocks',
    'a gap in the base is old debt': 'new violation hidden', 'ignore cycles': 'cycle misjudged', 'blame the change for an unread base': 'blamed on an unread base',
      'any owner is the same': 'new violation hidden' } satisfies Record<Exclude<WeakerEdges,
        'an owner on an old circle is old' | 'every name has an owner' | 'an unnamed operation is dropped' | 'the importer may change its owner' |
      'a declaration may change its owner' | 'a removed declaration is new' | 'one major for each name' |
      'old declarations stay new'>, string>))
    assert.ok(edgesAll(weaker as WeakerEdges, fault).found.has(fault), weaker)
  // Two old circles are joined into one. Both new links are named, although every owner was on a circle before.
  const owners = { a: 'A', b: 'B', c: 'C', d: 'D' }, circle = (...links: string[]): Graph => ({ owners, exports: ['a', 'b', 'c', 'd'], imports: links.map(link => ts(link[0], link[1])),
    unread: [], operations: [] })
  const joined = (weaker?: WeakerEdges) => { const got = inspectEdges(circle('ab', 'ba', 'cd', 'dc'), circle('ab', 'ba', 'cd', 'dc', 'bc', 'cb'), weaker); return typeof got === 'object' &&
    [got.is, got.cycles] }
  assert.deepEqual([joined(), joined('an owner on an old circle is old')], [['blocked', ['B > C', 'C > B']], ['clean', []]])
  const old = inspectEdges(circle('ab', 'ba'), circle('ab', 'ba'))
  assert.deepEqual(typeof old === 'object' && [old.is, old.cycles], ['clean', []])
  // A file or a target without an owner is a gap, and the import is still reported.
  const lost = inspectEdges(circle(), { ...circle('ab'), exports: [], owners: { a: 'A' } })
  assert.deepEqual(typeof lost === 'object' && [lost.is, lost.violations, lost.gaps], ['blocked', [{ from: 'a', to: 'b', owner: 'nobody' }], ['a imports b']])
      // The same private import, but its file went to another owner. The same lines are a new problem.
  const mine = { ...circle('ac'), exports: [] }, moved = { ...mine, owners: { ...owners, a: 'B' } }
  const shift = (weaker?: WeakerEdges) => { const got = inspectEdges(mine, moved, weaker); return typeof got === 'object' && [got.is, got.violations.length, got.inherited.length] }
  assert.deepEqual([shift(), shift('the importer may change its owner')], [['blocked', 1, 0], ['clean', 0, 1]])
  // A file without an owner lies on no circle. It is a gap.
  const loose = inspectEdges(circle(), { ...circle('ab', 'ba'), owners: { a: 'A' } })
  assert.deepEqual(typeof loose === 'object' && [loose.is, loose.cycles, loose.gaps], ['incompleteGraph', [], ['a imports b', 'b imports a']])
  // Files named after an inherited member, public and without an owner. Only the gap can show that.
  for (const name of ['constructor', 'toString', '__proto__']) {
    const graph = { ...circle('ab'), imports: [ts('a', name)], exports: [name] }, look = (weaker?: WeakerEdges) => { const got = inspectEdges(graph, graph,
      weaker); return typeof got === 'object' && [got.is, got.gaps] }
    assert.deepEqual([look(), look('every name has an owner')], [['incompleteGraph', ['a imports ' + name]], ['clean', []]])
  }
  // A declaration whose name could not be read may be the second one.
  const unnamed: Graph = { ...circle(), operations: [{ id: 'quota.windows', major: 1, owner: 'A', file: 'a' }, { id: '', major: 1, owner: 'B', file: 'b' }] }
  const claim = (weaker?: WeakerEdges) => { const got = inspectEdges(circle(), unnamed, weaker); return typeof got === 'object' && [got.is, got.gaps] }
  assert.deepEqual([claim(), claim('an unnamed operation is dropped')], [['incompleteGraph', ['operation without a name in b']], ['clean', []]])
  // The base could not resolve one import of the same file. The import may be as old as that gap.
  const blurred = { ...circle(), imports: [ts('a', null)] }, clear = { ...circle('ab'), exports: [] }, seen = inspectEdges(blurred, clear)
  assert.deepEqual(typeof seen === 'object' && [seen.is, seen.violations, seen.unsure, seen.gaps], ['incompleteGraph', [], ['a imports b'], ['base: a imports #lost']])
  // The visible harm: nobody touched the CLI, so a check of the changed files says that all is well.
  const before = graphOf({ exports: [open, secret], cliTo: ts(cli, secret) }), after = { ...before, exports: [open, cli] }
  const verdict = (weaker?: WeakerEdges) => { const got = inspectEdges(before, after, weaker); return typeof got === 'object' && got.is }
  assert.deepEqual([verdict(), verdict('only changed imports')], ['blocked', 'clean'])
})

// Three files that declare one operation at major 1, at major 2 or not, before and after, with a base that was read or not.
function declarationsAll(weaker?: WeakerEdges) {
  const found = new Set<string>(), sets = Array.from({ length: 27 }, (_, n) => [n % 3, Math.floor(n / 3) % 3, Math.floor(n / 9)]), files = ['a', 'b', 'c']
  const graph = (majors: number[], read: boolean): Graph => ({ owners: { a: 'A', b: 'B', c: 'C' }, exports: [], imports: [], unread: read ? [] : ['ts'],
    operations: majors.flatMap((major, i) => major ? [{ id: 'quota.windows', major, owner: files[i].toUpperCase(), file: files[i] }] : []) })
  let count = 0, blocked = 0
  for (const was of sets) for (const now of sets) for (const read of [true, false]) {
    count++
    const got = inspectEdges(graph(was, read), graph(now, true), weaker)
    assert.ok(typeof got === 'object')
        if (got.is === 'blocked') blocked++
    const mirror = (one: Graph): Graph => ({ ...one, operations: [...one.operations].reverse() })
    if (!weaker) assert.deepEqual(inspectEdges(mirror(graph(was, read)), mirror(graph(now, true))), got)
    // By hand: at least two files hold this major now, and one of them did not hold it before.
    const fresh = [1, 2].filter(major => now.filter(one => one === major).length > 1 && now.some((one, i) => one === major && was[i] !== major))
    const shown = got.duplicates.map(item => item.major + ':' + item.files.join('')).join(), expected = fresh.map(major => major + ':' + files.filter((_, i) => now[i] === major).join(''))
    if (read && !fresh.length && got.is === 'blocked') found.add('repair or old debt blocked')
    if (read && fresh.length && got.is !== 'blocked') found.add('second implementation hidden')
    if (shown !== (read ? expected.join() : '')) found.add('wrong declarations named')
    if (!read && (got.unsure.length !== fresh.length || got.is !== (fresh.length ? 'incompleteGraph' : 'clean'))) found.add('blamed on an unread base')
  }
  return { count, blocked, found }
}

test('BO-12 bounded: every declaration of one operation in three files and two majors', () => {
  const { count, blocked, found } = declarationsAll()
  assert.deepEqual([[...found], count, blocked], [[], 1_458, 340])
  for (const [weaker, fault] of Object.entries({ 'a removed declaration is new': 'repair or old debt blocked', 'one major for each name': 'repair or old debt blocked',
    'old declarations stay new': 'repair or old debt blocked', 'one declaration is enough': 'second implementation hidden', 'blame the change for an unread base': 'blamed on an unread base' }))
    assert.ok(declarationsAll(weaker as WeakerEdges).found.has(fault), weaker)
    // One of two old declarations went to another owner. The files are the same, and the problem is new.
  const two = (owner: string): Graph => ({ owners: { a: 'A', b: owner }, exports: [], imports: [], unread: [], operations: [{ id: 'x.y', major: 1, owner: 'A', file: 'a' }, { id: 'x.y',
    major: 1, owner, file: 'b' }] })
  const verdict = (weaker?: WeakerEdges) => { const got = inspectEdges(two('B'), two('Z'), weaker); return typeof got === 'object' && got.is }
  assert.deepEqual([verdict(), verdict('a declaration may change its owner')], ['blocked', 'clean'])
  // One file can hold the second declaration too, and a missing major is a gap.
  const one = { id: 'quota.windows', major: 1, owner: 'A', file: 'a' }, plain: Graph = { owners: { a: 'A' }, exports: [], imports: [], unread: [], operations: [one] }
  const double = inspectEdges(plain, { ...plain, operations: [one, one] }), unknown = inspectEdges(plain, { ...plain, operations: [one, { ...one, major: 0 }] })
  assert.deepEqual([typeof double === 'object' && double.is, typeof unknown === 'object' && unknown.is], ['blocked', 'incompleteGraph'])
})

// Each letter is a block of 80 lines that is unlike the others. text is missing when a file was not read.
export type File = { path: string, digest: string, text?: string }
export type Growth = 'missingBase' | 'invalid' | { added: number, removed: number, moved: number, uncounted: string[], drift: string[], unverified: string[] }
export type WeakerGrowth = 'a move is growth' | 'a copy is a move' | 'count generated lines' | 'compare the length' | 'no recipe run is fine' | 'no base is zero growth' | 'unread is zero' |
  'a missing output is fine' | 'a recipe for another head is fine'

const file = (path: string, text: string): File => ({ path, digest: text || 'empty', text })
/** Counts moved, added and removed lines once, and checks each generated file by its digest. */
export function compareTrees(base: readonly File[] | null, head: readonly File[], generated: readonly { path: string, expected: string | null, head: string }[], revision = 'h1',
  weaker?: WeakerGrowth): Growth {
  if (!base) return weaker === 'no base is zero growth' ? { added: 0, removed: 0, moved: 0, uncounted: [], drift: [], unverified: [] } : 'missingBase'
  if ([base, head, generated].some(rows => rows.some(row => !row.path) || new Set(rows.map(row => row.path)).size < rows.length) || [...base, ...head].some(item => !item.digest)) return 'invalid'
  // A digest that was made for another head proves nothing about this one.
  const checked = (row: { expected: string | null, head: string }) => row.expected !== null && (row.head === revision || weaker === 'a recipe for another head is fine')
  const made = new Set(weaker === 'count generated lines' ? [] : generated.map(row => row.path)), at = (files: readonly File[], path: string) => files.find(item => item.path === path)
  const gained: string[] = [], lost: string[] = [], uncounted: string[] = []
  for (const path of [...new Set([...base, ...head].map(item => item.path))].sort()) {
    const old = at(base, path), now = at(head, path)
    if (made.has(path) || old?.digest === now?.digest) continue
    if ((old && old.text === undefined) || (now && now.text === undefined)) { if (weaker !== 'unread is zero') uncounted.push(path); continue }
    const rest = [...old?.text ?? '']
    for (const block of now?.text ?? '') { const i = rest.indexOf(block); if (i < 0) gained.push(block); else rest.splice(i, 1) }
    lost.push(...rest)
  }
  let moved = 0
  for (const block of [...gained]) {
    const i = lost.indexOf(block), copied = weaker === 'a copy is a move' && base.some(item => item.text?.includes(block))
    if (weaker === 'a move is growth' || (i < 0 && !copied)) continue
    if (i >= 0) lost.splice(i, 1)
    gained.splice(gained.indexOf(block), 1)
    moved++
  }
  const wrong = generated.filter(row => {
    if (!checked(row)) return false
    const { path } = row, expected = row.expected!
    const actual = at(head, path)
    if (!actual) return weaker !== 'a missing output is fine'
    return weaker === 'compare the length' ? actual.digest.length !== expected.length : actual.digest !== expected
  })
  return { added: 80 * gained.length, removed: 80 * lost.length, moved: 80 * moved, uncounted, drift: wrong.map(row => row.path),
    unverified: weaker === 'no recipe run is fine' ? [] : generated.filter(row => !checked(row)).map(row => row.path) }
}

function growthAll(weaker?: WeakerGrowth, stopAt?: string) {
  const found = new Set<string>(), contents = [null, '', 'X', 'Y', 'XY', 'unread'], tree = (a: string | null, b: string | null, made: string | null): File[] =>
    [['a.ts', a], ['b.ts', b], ['made.ts', made]].flatMap(([path, text]) => text === null ? [] : [text === 'unread' ? { path: path!, digest: path + ' bytes' } : file(path!, text)])
  let count = 0, moves = 0, drifts = 0
  if (compareTrees(null, [], [], 'h1', weaker) !== 'missingBase') found.add('result without a base')
  for (const oldA of contents) for (const oldB of contents) for (const a of contents) for (const b of contents) for (const made of [null, 'PQ', 'QP',
    'PQR']) for (const [expected, madeFor] of [['PQ', 'h1'], ['QP', 'h1'], [null, 'h1'], ['PQ', 'h0']] as const) {
    if (stopAt && found.has(stopAt)) return { count, moves, drifts, found }
    count++
    const got = compareTrees(tree(oldA, oldB, 'PQ'), tree(a, b, made), [{ path: 'made.ts', expected, head: madeFor }], 'h1', weaker)
    assert.ok(typeof got === 'object')
    if (got.moved) moves++
    if (got.drift.length) drifts++
    // Judged on each block: how many files gained it and how many lost it. Files that were not read are left out.
    const pairs = [[oldA, a], [oldB, b]].filter(pair => !pair.includes('unread')), total = { added: 0, removed: 0, moved: 0 }
    for (const block of ['X', 'Y']) {
      const more = pairs.filter(pair => !pair[0]?.includes(block) && pair[1]?.includes(block)).length, less = pairs.filter(pair => pair[0]?.includes(block) && !pair[1]?.includes(block)).length
      total.moved += Math.min(more, less)
      total.added += Math.max(more - less, 0)
      total.removed += Math.max(less - more, 0)
    }
    if (got.added !== 80 * total.added) found.add('growth misjudged')
    if (got.removed !== 80 * total.removed) found.add('removal misjudged')
    if (got.moved !== 80 * total.moved) found.add('move misjudged')
    const unread = [[oldA, a, 'a.ts'], [oldB, b, 'b.ts']].flatMap(([old, now, path]) => old !== now && [old, now].includes('unread') ? [path] : [])
    if (got.uncounted.join() !== unread.join()) found.add('unread file hidden')
    const proof = expected !== null && madeFor === 'h1'
    if (got.drift.join() !== (proof && made !== expected ? 'made.ts' : '')) found.add('drift misjudged')
    if (got.unverified.join() !== (proof ? '' : 'made.ts')) found.add('unchecked output hidden')
  }

  return { count, moves, drifts, found }
}

test('BO-12 bounded: every change of two files and one generated file', () => {
  const { count, moves, drifts, found } = growthAll()
  assert.deepEqual([[...found], count, moves, drifts], [[], 20_736, 2_144, 7_776])
  assert.equal(compareTrees([], [file('a.ts', 'X'), file('a.ts', 'Y')], []), 'invalid')
  assert.deepEqual([compareTrees([], [file('', 'X')], []), compareTrees([{ path: 'a.ts', digest: '' }], [], [])], ['invalid', 'invalid'])
  // The sources changed after the recipe ran. Its old digest still fits the old output, and that is no proof.
  const stale = [{ path: 'made.ts', expected: 'PQ', head: 'h0' }], made = [file('made.ts', 'PQ')]
  assert.deepEqual(compareTrees(made, made, stale), { added: 0, removed: 0, moved: 0, uncounted: [], drift: [], unverified: ['made.ts'] })
  // Two copies of one block: one moved, one is growth.
  assert.deepEqual(compareTrees([file('a.ts', 'X')], [file('b.ts', 'XX')], []), { added: 80, removed: 0, moved: 80, uncounted: [], drift: [], unverified: [] })
})

test('BO-12 negative control: each weaker count misjudges the change', () => {
  for (const [weaker, fault] of Object.entries({ 'a move is growth': 'growth misjudged', 'a copy is a move': 'growth misjudged', 'count generated lines': 'growth misjudged',
    'compare the length': 'drift misjudged',
    'no recipe run is fine': 'unchecked output hidden', 'no base is zero growth': 'result without a base', 'unread is zero': 'unread file hidden',
      'a missing output is fine': 'drift misjudged', 'a recipe for another head is fine': 'unchecked output hidden' } satisfies Record<WeakerGrowth, string>))
    assert.ok(growthAll(weaker as WeakerGrowth, fault).found.has(fault), weaker)
})

// The whole report. Each part names the two revisions that it compared.
type Part<T> = { base: string, head: string, result: T } | null
export type Review = { is: 'missingBase' | 'mixed revisions' | 'blocked' | 'incomplete' | 'needs a reader' | 'clean', reasons: string[] }
export type WeakerReview = 'similar code blocks' | 'size blocks' | 'a reader can excuse' | 'mix revisions' | 'compare only the head' | 'compare only the base' | 'owners may be old' |
  'growth may be old' | 'a missing part is clean' | 'gaps are advice' | 'drift is advice' | 'unchecked output is clean'
/** Joins the reports of one base and head into one verdict. */
export function reviewChange(at: { base: string | null, head: string }, owners: Part<{ blocked: boolean }>, edges: Part<{ is: 'clean' | 'blocked' | 'incompleteGraph' }>,
  growth: Part<{ added: number, drift: readonly string[], unverified: readonly string[], uncounted: readonly string[] }>, similar: readonly string[], limit: number,
    weaker?: WeakerReview): Review {
  if (!at.base) return { is: 'missingBase', reasons: [] }
  const parts = [weaker === 'owners may be old' ? null : owners, edges, weaker === 'growth may be old' ? null : growth]
  if (parts.some(part => part && ((part.base !== at.base && weaker !== 'compare only the head') || (part.head !== at.head && weaker !== 'compare only the base'))) &&
    weaker !== 'mix revisions') return { is: 'mixed revisions', reasons: [] }
  const bad = [owners?.result.blocked && 'owners', edges?.result.is === 'blocked' && 'imports',
    growth?.result.drift.length && weaker !== 'drift is advice' && 'drift'].filter(item => typeof item === 'string')
  const gaps = [!owners && 'owners', (!edges || edges.result.is === 'incompleteGraph') && 'imports',
    (!growth || growth.result.unverified.length > 0) && 'growth'].filter(item => typeof item === 'string')
  const advice = [similar.length > 0 && 'similar code', growth && growth.result.added > limit && 'size',
    growth && growth.result.uncounted.length > 0 && 'unread files'].filter(item => typeof item === 'string')
  if (weaker === 'similar code blocks' && similar.length) bad.push('similar code')
  if (weaker === 'size blocks' && advice.includes('size')) bad.push('size')
  if (bad.length && !(weaker === 'a reader can excuse' && similar.length)) return { is: 'blocked', reasons: [...bad, ...gaps, ...advice] }
  const open = weaker === 'gaps are advice' || (weaker === 'a missing part is clean' && [owners, edges,
    growth].includes(null)) || (weaker === 'unchecked output is clean' && gaps.join() === 'growth' && growth)
  if (gaps.length && !open) return { is: 'incomplete', reasons: [...gaps, ...advice] }
  return { is: advice.length ? 'needs a reader' : 'clean', reasons: advice }
}

function reviewAll(weaker?: WeakerReview) {
  const count: Record<string, number> = {}, found = new Set<string>()
  for (const base of ['b1', null]) for (const [who, ...revision] of [['nobody', 'b1', 'h1'], ...(['owners', 'imports', 'growth'] as const).flatMap(name => [[name, 'b1', 'h0'], [name, 'b0',
    'h1']] as const)] as const) for (const owner of [null, false, true]) for (const edge of [null, 'clean',
    'blocked',
    'incompleteGraph'] as const) for (const added of [null, 100, 101])
    for (const drift of [[], ['made.ts']]) for (const unverified of [[], ['made.ts']]) for (const uncounted of [[], ['logo']]) for (const similar of [[], ['two helpers']]) {
      const part = <T,>(name: string, result: T) => ({ base: name === who ? revision[0] : 'b1', head: name === who ? revision[1] : 'h1', result })
      const got = reviewChange({ base, head: 'h1' }, owner === null ? null : part('owners', { blocked: owner }), edge && part('imports', { is: edge }),
        added === null ? null : part('growth', { added, drift,
        unverified, uncounted }), similar, 100, weaker)
      count[got.is] = (count[got.is] ?? 0) + 1
      const mixed = (who === 'owners' && owner !== null) || (who === 'imports' && edge !== null) || (who === 'growth' && added !== null), broken = owner === true || edge === 'blocked' ||
        (added !== null && drift.length > 0)
      if (base === null) { if (got.is !== 'missingBase') found.add('result without a base'); continue }
      if (mixed) { if (got.is !== 'mixed revisions') found.add('reports of two revisions joined'); continue }
      if (broken !== (got.is === 'blocked')) found.add(broken ? 'violation excused' : 'advice blocks')
      if (!broken && (owner === null || edge === null || edge === 'incompleteGraph' || added === null || unverified.length) && got.is !== 'incomplete') found.add('gap taken as a result')
      // Every reason by name: first what blocks, then what is unknown, then advice.
      const reasons = [[owner === true, 'owners'], [edge === 'blocked', 'imports'], [added !== null && drift.length, 'drift'], [owner === null, 'owners'],
        [edge === null || edge === 'incompleteGraph', 'imports'], [added === null || unverified.length, 'growth'], [similar.length, 'similar code'], [added === 101, 'size'],
        [added !== null && uncounted.length, 'unread files']].filter(([fact]) => fact).map(([, name]) => name)
      if (got.reasons.join() !== reasons.join()) found.add('wrong reasons')
      if ((got.is === 'clean') !== !reasons.length) found.add('wrong reasons')
    }
  return { count, found }
}

test('BO-12 bounded: every combination of findings gives one verdict', () => {
  const { count, found } = reviewAll()
  assert.deepEqual([[...found], count], [[], { incomplete: 696, blocked: 928, clean: 1, 'needs a reader': 7, 'mixed revisions': 2_400, missingBase: 4_032 }])
})

test('BO-12 negative control: each weaker review excuses or invents a problem', () => {
  for (const [weaker, fault] of Object.entries({ 'similar code blocks': 'advice blocks', 'size blocks': 'advice blocks', 'a reader can excuse': 'violation excused',
    'mix revisions': 'reports of two revisions joined', 'compare only the head': 'reports of two revisions joined', 'compare only the base': 'reports of two revisions joined',
    'owners may be old': 'reports of two revisions joined', 'growth may be old': 'reports of two revisions joined',
    'a missing part is clean': 'gap taken as a result', 'gaps are advice': 'gap taken as a result', 'drift is advice': 'violation excused',
      'unchecked output is clean': 'gap taken as a result' } satisfies Record<WeakerReview, string>))
    assert.ok(reviewAll(weaker as WeakerReview).found.has(fault), weaker)
})
