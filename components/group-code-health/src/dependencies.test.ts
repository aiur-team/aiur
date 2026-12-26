import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectEdges, type Graph } from './dependencies.ts'

// Recorded edges, as a compiler and Cargo would supply them. No tool runs here.
const api = 'quota/api.ts', secret = 'quota/store.ts', cli = 'cli/usage.ts', rust = 'native/quota.rs'
const graph: Graph = {
  files: [{ path: cli, owner: 'CLI', read: true }, { path: api, owner: 'Quota', read: true }, { path: secret, owner: 'Quota', read: true },
    { path: 'web/usage page.ts', owner: 'Web', read: true }, { path: rust, owner: 'Native', read: true }],
  exports: [{ owner: 'Quota', path: api }],
  edges: [{ from: cli, to: api, source: '@aiur/quota' }, { from: 'web/usage page.ts', to: api, source: '@aiur/quota' }, { from: api, to: secret, source: './store.ts' }],
  operations: [{ id: 'quota.windows', owner: 'Quota', file: api }],
  forbidden: [],
}
const run = (head: Partial<Graph>, base: Partial<Graph> = {}) => inspectEdges({ base: { ...graph, ...base }, head: { ...graph, ...head } })
const clean = { kind: 'complete', baseline: [], violations: [], gaps: [], blocked: false }
const hidden = { kind: 'private', from: cli, to: secret, source: '@aiur/quota', consumer: 'CLI', owner: 'Quota' }

test('two consumers of a public operation are not duplicates, and a second implementation links both', () => {
  assert.deepEqual(run({}), clean)
  assert.deepEqual(run({ operations: [...graph.operations, ...graph.operations] }), clean)
  const copy = { id: 'quota.windows', owner: 'Native', file: rust }
  const declarations = [{ owner: 'Native', file: rust }, { owner: 'Quota', file: api }]
  const duplicate = { kind: 'duplicate', operation: 'quota.windows', declarations }
  assert.deepEqual(run({ operations: [...graph.operations, copy] }), { ...clean, violations: [duplicate], blocked: true })
  assert.deepEqual(run({ operations: [...graph.operations, { ...copy, id: 'quota.reset' }] }), clean)
  // One owner with two implementations is still two.
  assert.equal(run({ operations: [...graph.operations, { ...copy, owner: 'Quota', file: secret }] }).violations.length, 1)
  assert.equal(run({ operations: [...graph.operations, { ...copy, file: api }] }).violations.length, 1)
})

test('an alias to a private file is reported with both paths, whatever name it uses', () => {
  const edges = [{ ...graph.edges[0], to: secret }, ...graph.edges.slice(1)]
  assert.deepEqual(run({ edges }), { ...clean, violations: [hidden], blocked: true })
  // One consumer can cross two boundaries.
  const both = run({ exports: [], edges: [graph.edges[0], { ...graph.edges[0], to: secret }] })
  assert.deepEqual(both.violations, [{ ...hidden, to: api }, hidden])
  // Rust data uses the same rule.
  const crate = { from: rust, to: secret, source: 'quota::store' }
  assert.deepEqual(run({ edges: [...graph.edges, crate] }).violations, [{ ...hidden, from: rust, source: 'quota::store', consumer: 'Native' }])
})

test('a new owner or a removed export breaks an unchanged consumer until the path is public again', () => {
  const files = graph.files.map(file => file.path === api ? { ...file, owner: 'Usage' } : file)
  const moved = run({ files })
  // The old export names an owner that no longer has the file. Its own import of the store now crosses too.
  assert.deepEqual(moved.violations, [
    { ...hidden, to: api, owner: 'Usage' },
    { kind: 'private', from: api, to: secret, source: './store.ts', consumer: 'Usage', owner: 'Quota' },
    { ...hidden, from: 'web/usage page.ts', to: api, consumer: 'Web', owner: 'Usage' },
  ].sort((a, b) => a.from < b.from ? -1 : 1))
  assert.equal(moved.blocked, true)
  const restored = run({ files, exports: [{ owner: 'Usage', path: api }, { owner: 'Quota', path: secret }] })
  assert.deepEqual(restored, clean)
  assert.deepEqual(run({ exports: [] }).violations.map(row => 'from' in row && row.from), [cli, 'web/usage page.ts'])
})

test('missing metadata is incomplete, and known violations stay visible beside it', () => {
  const unread = graph.files.map(file => file.path === rust ? { ...file, read: false } : file)
  assert.deepEqual(run({ files: unread }), { ...clean, kind: 'incompleteGraph', gaps: [{ path: rust, reason: 'unread' }], blocked: true })
  // One alias has no answer and another points at a version that is not in this graph.
  const edges = [...graph.edges, { from: 'gone.ts', to: api, source: 'x' }, { from: cli, to: 'old/quota@1/api.ts', source: 'quota-old' },
    { from: cli, to: null, source: '#quota' }, { from: cli, to: secret, source: '@aiur/quota' }]
  assert.deepEqual(run({ edges }), { ...clean, kind: 'incompleteGraph', violations: [hidden], blocked: true, gaps: [
    { path: cli, source: '#quota', reason: 'unresolved' }, { path: cli, source: 'quota-old', reason: 'unresolved' },
    { path: 'gone.ts', source: 'x', reason: 'unresolved' }] })
  assert.deepEqual(run({ operations: [{ id: 'quota.windows', owner: 'Quota', file: 'gone.ts' }] }).gaps,
    [{ path: 'gone.ts', source: 'quota.windows', reason: 'unresolved' }])
  // A gap in the base cannot excuse a finding in the head.
  const before = [...graph.edges, { from: cli, to: null, source: '@aiur/quota' }]
  assert.deepEqual(run({ edges: [...graph.edges, { from: cli, to: secret, source: '@aiur/quota' }] }, { edges: before }).violations, [hidden])
})

test('old findings stay in the baseline, and only new ones block', () => {
  const old = { from: cli, to: secret, source: '../quota/store.ts' }
  const copy = { id: 'quota.windows', owner: 'Native', file: rust }
  const debt = { edges: [...graph.edges, old], operations: [...graph.operations, copy] }
  const same = run({ edges: [{ ...old, source: '@aiur/quota' }, ...graph.edges], operations: [copy, ...graph.operations] }, debt)
  assert.deepEqual([same.baseline.map(row => row.kind), same.violations, same.blocked], [['duplicate', 'private'], [], false])
  const third = run({ ...debt, operations: [...debt.operations, { ...copy, owner: 'Web', file: 'web/usage page.ts' }] }, debt)
  assert.deepEqual([third.baseline.length, third.violations.map(row => row.kind)], [1, ['duplicate']])
  assert.deepEqual(run({}, debt), clean)
})

test('a forbidden dependency fails even through a public path', () => {
  const forbidden = [{ from: 'CLI', to: 'Quota' }]
  const row = { ...hidden, kind: 'forbidden', to: api }
  assert.deepEqual(run({ forbidden }), { ...clean, violations: [row], blocked: true })
  assert.deepEqual(run({ forbidden: [{ from: 'Quota', to: 'CLI' }] }), clean)
  assert.deepEqual(run({ forbidden, edges: [{ ...graph.edges[0], to: secret }] }).violations.map(found => found.kind), ['forbidden', 'private'])
})

test('a missing base or an unclear file or operation is an error, not a clean report', () => {
  assert.throws(() => inspectEdges({ base: null, head: graph }), /missingBase/)
  for (const file of [graph.files[0], { path: '', owner: 'X', read: true }, { path: 'x.ts', owner: '', read: true }])
    assert.throws(() => run({ files: [...graph.files, file] }), /file entry/)
  for (const change of [{ id: '' }, { owner: '' }])
    assert.throws(() => run({ operations: [{ ...graph.operations[0], ...change }] }), /operation identity/)
})
