import assert from 'node:assert/strict'
import test from 'node:test'
import { checkExamples } from './coverage.ts'

const windows = {
  owner: 'quota-monitor', operation: 'quota.windows', major: 1, effect: 'read',
  inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: ['denied'],
  examples: [{ input: {}, result: {} }, { input: {}, error: 'denied' }],
}
const limit = { ...windows, operation: 'quota.limit' }
const ok = { id: 'windows-ok', operation: 'quota.windows', major: 1 }
const denied = { ...ok, id: 'windows-denied', error: 'denied' }

test('one report names a retired operation and an untested error', () => {
  // A CLI entry that does not exist shows that no implementation is loaded.
  const cli = { path: ['quota'], options: {}, help: 'Show', example: 'aiur quota', entryRef: 'missing/entry' }
  const poll = { id: 'poll-ok', operation: 'quota.poll', major: 1 }
  assert.deepEqual(checkExamples([{ ...windows, cli }], [ok, poll]), {
    stale: [{ ...poll, missing: 'operation' }],
    uncovered: [{ operation: 'quota.windows', major: 1, error: 'denied' }],
  })
  assert.deepEqual(checkExamples([windows], [ok, denied]), { stale: [], uncovered: [] })
})

test('a shared error name covers only the operation that exercised it', () => {
  const report = checkExamples([windows, limit], [ok, denied, { ...ok, id: 'limit-ok', operation: 'quota.limit' }])
  assert.deepEqual(report, { stale: [], uncovered: [{ operation: 'quota.limit', major: 1, error: 'denied' }] })
})

test('examples in the declaration, errors and other majors never count as an exercised success', () => {
  const all = [{ operation: 'quota.windows', major: 1 }, { operation: 'quota.windows', major: 1, error: 'denied' }]
  assert.deepEqual(checkExamples([windows], []), { stale: [], uncovered: all })
  assert.deepEqual(checkExamples([windows], [denied]), { stale: [], uncovered: [all[0]] })
  const next = { ...ok, major: 2 }, retired = { ...denied, id: 'windows-offline', error: 'offline' }
  assert.deepEqual(checkExamples([windows], [next, retired]), {
    stale: [{ ...next, missing: 'operation' }, { ...retired, missing: 'error' }], uncovered: all,
  })
})

test('invalid input is refused instead of reported as full coverage', () => {
  assert.deepEqual(checkExamples([], []), { invalid: 'declarations' })
  assert.deepEqual(checkExamples([windows, windows], [ok]), { invalid: 'declarations[1]: duplicate' })
  assert.deepEqual(checkExamples([{ ...windows, major: 2 }], []), { invalid: 'declarations[0]: unsupportedMajor' })
  assert.deepEqual(checkExamples([{ ...windows, errorCodes: 'denied' }], []), { invalid: 'declarations[0].errorCodes' })
  assert.deepEqual(checkExamples([windows], [ok, { ...denied, id: ok.id }]), { invalid: 'exercised[1].id' })
})
