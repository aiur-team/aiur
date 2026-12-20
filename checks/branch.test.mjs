import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

test('V1 starts independently of the V0 checkout and release machinery', () => {
  for (const path of ['src/mix.exs', 'src/test/test_helper.exs', '.aiur/config', 'scripts/aiurdev',
    '.github/workflows/nightly-release.yml', '.github/workflows/publish-image.yml',
    '.github/workflows/release-npm.yml', 'website/package.json']) {
    assert(!existsSync(path), 'Keep ' + path + ' on main')
  }
  assert.match(readFileSync('LICENSE', 'utf8'), /Apache License/)
  assert.match(readFileSync('NOTICE', 'utf8'), /Symphony/)
})
