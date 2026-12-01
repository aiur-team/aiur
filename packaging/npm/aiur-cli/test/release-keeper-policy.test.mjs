import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { admit, awaitDispatch, policy } from '../libexec/engine/release_keeper.mts'

test('routine work waits, while an urgent candidate still needs fresh proof', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-release-policy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const state = join(dir, 'state')
  const proof = join(dir, 'proof')
  const outside = new Date('2000-01-01T06:00:00Z')

  assert.match(admit(state, policy(undefined), 'candidate', false, false, outside), /window/)
  assert.equal(admit(state, policy(undefined), 'candidate', true, true, outside), null)
  assert.match(admit(state, policy({ busy_hook: '/bin/false' }), 'candidate', true, true, outside), /busy hook/)

  writeFileSync(proof, 'previous')
  assert.equal(await awaitDispatch(proof, 'candidate', 5), false)
  writeFileSync(proof, 'candidate')
  assert.equal(await awaitDispatch(proof, 'candidate', 50), true)
})

test('routine slots survive process restarts and schedule edits', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-release-policy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const state = join(dir, 'state')
  const midnight = new Date('2000-01-01T00:00:00Z')
  const noon = new Date('2000-01-01T12:00:00Z')
  const later = new Date('2000-01-01T13:00:00Z')

  assert.equal(admit(state, policy(undefined), 'first', false, true, midnight), null)
  assert.match(admit(state, policy(undefined), 'duplicate', false, true, midnight), /window/)
  assert.equal(admit(state, policy(undefined), 'second', false, true, noon), null)
  assert.match(admit(state, policy({ windows: [13] }), 'third', false, true, later), /window/)
})
