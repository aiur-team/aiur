import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkApiSource } from '../../scripts/api-source.mjs'

const path = 'components/demo/src/start.ts'
const source = '100644 blob ce013625030ba8dba906f756967f9e9ca394464a\t' + path + '\0'
const entry = { name: 'start', kind: 'function', line: 2, summary: 'Claim a slot.', signature: 'function start()' }
const api = {
  format: 1, compiler: '5.9.3', files: [{ path, entries: [entry] }],
  input: 'bb71ff531aae6bec3c82eafc71a0761480ba294b98aef4efbab59fd70ee521ec',
}

test('API pin checks the Git tree without importing a component', () => {
  for (const helper of ['start.test.ts', '__tests__/fixture.ts', 'test_helper.ts', 'start.tests.ts', 'start-test.mjs'])
    checkApiSource(source + source.replace('start.ts', helper), api, api.compiler)
  for (const tree of ['', source.replace('ce01', 'fe01'), source.replace('100644', '120000'),
    source + source.replace('/start.ts', '/stop.ts'), source.replace('/src/', '/lib/')]) {
    assert.throws(() => checkApiSource(tree, api, api.compiler))
  }
})

test('The source catalog accepts public classes and rejects unknown kinds', () => {
  const controller = { ...entry, name: 'View', kind: 'class', signature: 'class View { close(): void }' }
  const check = kind => checkApiSource(source, {
    ...api, files: [{ path, entries: [{ ...controller, kind }] }],
  }, api.compiler)
  check(controller.kind)
  assert.throws(() => check('unknown'))
})

test('Only reviewed files, declarations and compiler version can be linked', () => {
  assert.throws(() => checkApiSource(source, api, 'older'))
  for (const files of [
    [{ path: 'other.ts', entries: [entry] }], [...api.files, ...api.files],
    [{ path, entries: [{ ...entry, line: 0 }] }], [{ path, entries: [{ ...entry, summary: ' ' }] }],
  ]) assert.throws(() => checkApiSource(source, { ...api, files }, api.compiler))
})

test('Documented failures must be a nonempty list of text conditions', () => {
  const check = failures => checkApiSource(source, {
    ...api, files: [{ path, entries: [{ ...entry, throws: failures }] }],
  }, api.compiler)
  check(['When unavailable.', 'If the request is stale.'])
  for (const invalid of [null, 'text', [], [null], ['  '], ['ok', {}]]) assert.throws(() => check(invalid))
})
