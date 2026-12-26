import assert from 'node:assert/strict'
import test from 'node:test'

test('a damaged Tests peer is distinct from an absent peer', async () => {
  await assert.rejects(import('@aiur/verify/evidence'), {
    code: 'ERR_MODULE_NOT_FOUND',
    message: /^Cannot find module .*group-testing\/dist\/assess\.js/,
  })
})
