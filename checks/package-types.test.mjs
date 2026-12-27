import assert from 'node:assert/strict'
import test from 'node:test'
import { consumerTypes } from '../scripts/packages/consumer-types.mts'

const typed = { types: './dist/read.d.ts', import: './dist/read.js' }
const fixture = {
  name: '@aiur/example',
  exports: { './read': typed, './check': typed, './page': typed, './listen': typed, './styles.css': './dist/styles.css' },
  peerDependencies: { '@types/node': '^24.0.0' },
  aiurTypes: { './page': 'web', './check': 'node', './listen': 'web+node' },
}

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
