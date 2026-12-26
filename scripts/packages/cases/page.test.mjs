import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

test('Verify reads a saved report only for its grant, without loading a checker', async t => {
  const style = new URL(import.meta.resolve('@aiur/verify/page.css'))
  assert.ok(readFileSync(style, 'utf8').trim())
  const imports = []
  const hooks = registerHooks({ resolve(name, context, next) {
    imports.push(name)
    return next(name, context)
  } })
  t.after(() => hooks.deregister())
  const { readProofs } = await import('@aiur/verify/page')
  const scope = { actor: 'me', account: 'studio', project: 'game', repository: 'studio/game', grantRevision: 'r1' }
  const proof = {
    id: 'flight', subject: 'Runner', rule: 'Start once', view: 'history', method: 'model', kind: 'model',
    checker: 'TLC', digest: 'job-1', status: 'passed', reason: 'Checked', assumptions: 'One caller',
    bounds: 'One retry', outside: 'Longer histories',
  }
  const saved = { scope, proofs: [proof] }
  const result = readProofs(scope, saved)
  assert.deepEqual(result, [proof])
  assert.notEqual(result[0], proof)
  assert.equal(readProofs({ ...scope, grantRevision: 'r2' }, saved), null)
  assert.deepEqual(imports, ['@aiur/verify/page', './view.js'])
})
