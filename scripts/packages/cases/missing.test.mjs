import assert from 'node:assert/strict'
import test from 'node:test'

test('Verify evaluation identifies the missing Tests peer', async () => {
  await assert.rejects(import('@aiur/verify/evidence'), {
    code: 'ERR_MODULE_NOT_FOUND',
    message: /^Cannot find package '@aiur\/group-testing' imported from /,
  })
})
