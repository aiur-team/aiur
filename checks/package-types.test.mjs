import assert from 'node:assert/strict'
import test from 'node:test'
import { consumerInstalls, consumerPrograms, consumerTypes } from '../scripts/packages/consumer-types.mts'

const typed = { types: './dist/read.d.ts', import: './dist/read.js' }
const fixture = {
  name: '@aiur/example',
  exports: { './read': typed, './check': typed, './page': typed, './listen': typed, './styles.css': './dist/styles.css' },
  peerDependencies: { '@types/node': '^24.0.0' },
  aiurTypes: { './page': 'web', './check': 'node', './listen': 'web+node' },
}

const withPeers = {
  ...fixture,
  peerDependencies: { ...fixture.peerDependencies, '@aiur/a': '1', '@aiur/b': '1' },
  peerDependenciesMeta: { '@aiur/a': { optional: true }, '@aiur/b': { optional: true } },
  aiurPeers: { './check': ['@aiur/b', '@aiur/a'], './listen': ['@aiur/a'] },
}

test('every new reader joins the smallest install unless its owner declares an integration', () => {
  const pkg = { ...withPeers, exports: { ...fixture.exports, './next': typed } }
  assert.deepEqual(consumerInstalls(pkg), {
    alone: ['./read', './page', './next'],
    integrations: [
      { peers: ['@aiur/a','@aiur/b'], entries: ['./check'] },
      { peers: ['@aiur/a'], entries: ['./listen'] },
    ],
  })
  assert.deepEqual(consumerInstalls(fixture), { alone: ['./read', './check', './page', './listen'], integrations: [] })
  const same = { ...pkg, aiurPeers: { ...pkg.aiurPeers, './next': ['@aiur/a','@aiur/b'] } }
  assert.deepEqual(consumerInstalls(same).integrations[0].entries, ['./check','./next'])
})

test('the smallest install cannot silently omit all readers or hide an invalid peer', () => {
  const bad = [null, false, [], 'x', { './typo': ['@aiur/a'] }, { './styles.css': ['@aiur/a'] },
    ...[[], null, 'a', ['@aiur/a','@aiur/a'], ['@types/node'], ['@aiur/other'], ['@aiur/toString'], [1]].map(x => ({ './read': x }))]
  for (const aiurPeers of bad) assert.throws(() => consumerInstalls({ ...withPeers, aiurPeers }), /aiurPeers/)
  assert.throws(() => consumerInstalls({ ...withPeers, exports: { './read': typed, './listen': typed } }), /aiurPeers .\/check/)
  assert.throws(() => consumerInstalls({ ...withPeers, peerDependenciesMeta: {} }), /aiurPeers/)
  assert.throws(() => consumerInstalls({ ...withPeers, peerDependencies: {} }), /aiurPeers/)
  assert.throws(() => consumerInstalls({ ...withPeers, exports: { './check': typed, './listen': typed } }), /independent/)
  assert.throws(() => consumerInstalls({ ...withPeers, dependencies: { '@aiur/a': '1' } }), /aiurPeers/)
})

test('TypeScript never redirects an import to a different installation in either order', () => {
  const full = { entry: 'a', packages: ['tests','dashboard','delivery','telemetry'] }
  const small = { entry: 'b', packages: ['dashboard','delivery'] }
  const extra = { entry: 'c', packages: ['other','delivery'] }
  const unrelated = { entry: 'd', packages: ['usage'] }
  assert.deepEqual(consumerPrograms([]), [])
  assert.deepEqual(consumerPrograms([small]), [['b']])
  for (const pair of [[full, small], [small, full]]) {
    const samples = [...pair, extra, unrelated]
    const groups = consumerPrograms(samples)
    assert.equal(groups.length, 3)
    assert.deepEqual(groups.flat().sort(), ['a','b','c','d'])
    for (const entries of groups) {
      const names = samples.filter(x => entries.includes(x.entry)).flatMap(x => x.packages)
      assert.equal(names.length, new Set(names).size)
    }
  }
})

test('each typed import has its own environment even with optional Node types', () => {
  assert.deepEqual([...consumerTypes(fixture)], [
    ['standard', ['./read']], ['node', ['./check']], ['web', ['./page']], ['web+node', ['./listen']],
  ])
  assert.deepEqual([...consumerTypes(fixture, ['./read', './page'])], [
    ['standard', ['./read']], ['web', ['./page']],
  ])
  const portable = { name: fixture.name, exports: { './read': typed } }
  assert.deepEqual([...consumerTypes(portable)], [['standard', ['./read']]])
  assert.deepEqual([...consumerTypes({ ...portable, aiurTypes: { './read': 'web+node' } })], [
    ['web+node', ['./read']],
  ])
})

test('reject invalid profiles and never weaken validation for the peer-free subset', () => {
  for (const aiurTypes of [null, false, [], 'node', { './typo': 'web' }, { './styles.css': 'web' },
    { './page': 'dom' }, { './read': null }, { './read': ['node'] }, { constructor: 'web' }]) {
    assert.throws(() => consumerTypes({ ...fixture, aiurTypes }, ['./read']), /aiurTypes/)
  }
  assert.throws(() => consumerTypes({ ...fixture, peerDependencies: {} }), /@types\/node/)
  for (const keys of [['./global'], ['./styles.css']]) {
    assert.throws(() => consumerTypes(fixture, keys), /typed export/)
  }
})
