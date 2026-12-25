import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from './declaration.ts'

const input = { accountRef: 'acct_7F' }
const result = { remaining: 42 }
const quota = {
  owner: 'quota-monitor', operation: 'quota.windows', major: 1, effect: 'read',
  inputSchema: {
    type: 'object', properties: { accountRef: { type: 'string' } },
    required: ['accountRef'], additionalProperties: false,
  },
  resultSchema: {
    type: 'object', properties: { remaining: { type: 'integer' } }, required: ['remaining'],
  },
  errorCodes: ['denied'],
  examples: [{ input, result }, { input, error: 'denied' }],
}
const cli = {
  path: ['accounts'], options: {}, help: 'Show quota windows',
  example: 'aiur accounts --json', entryRef: 'quota-monitor/accounts',
}

test('resolve a declared command and a library-only operation without loading handlers', () => {
  const binding = { id: 'quota.windows', major: 1, cliPath: ['accounts'] }
  assert.deepEqual(validateOperation({ ...quota, cli }), binding)
  const selected = Object.freeze([binding])
  const library = { ...quota, owner: 'sample', operation: 'sample.read' }
  assert.deepEqual(validateOperation(library, selected), { id: 'sample.read', major: 1 })
  assert.equal(validateOperation(quota, selected), 'duplicate')
  assert.equal(validateOperation({ ...library, cli }, selected), 'duplicate')
  assert.deepEqual(selected, [{ id: 'quota.windows', major: 1, cliPath: ['accounts'] }])
})

test('each example needs exactly one declared outcome', () => {
  for (const example of [{ input }, { input, result, error: 'denied' }, { input, error: 'offline' }]) {
    assert.deepEqual(validateOperation({ ...quota, examples: [quota.examples[0], example] }),
      { invalid: 'examples[1]' })
  }
})

test('check declared schemas even for error-only examples', () => {
  for (const example of [{ input: {}, result }, { input: { accountRef: 7 }, result },
    { input: { ...input, extra: true }, result }, { input, result: { remaining: 1.5 } }]) {
    assert.deepEqual(validateOperation({ ...quota, examples: [example] }), { invalid: 'examples[0]' })
  }
  assert.deepEqual(validateOperation({ ...quota, resultSchema: { type: 'unknown' },
    examples: [{ input, error: 'denied' }] }), { invalid: 'resultSchema' })
})

test('reject malformed identifiers, unsupported versions and reserved flags', () => {
  assert.equal(validateOperation({ ...quota, major: 2 }), 'unsupportedMajor')
  for (const operation of ['quota', 'quota..windows', '.windows', 'quota.windows ']) {
    assert.deepEqual(validateOperation({ ...quota, operation }), { invalid: 'operation' })
  }
  for (const name of ['--help', 'json']) {
    assert.deepEqual(validateOperation({ ...quota, cli: { ...cli, options: { [name]: true } } }),
      { invalid: 'cli' })
  }
})
