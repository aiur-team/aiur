// Move a checked-in source file in memory. The caller supplies the ownership matches.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compareTrees } from './src/growth.ts'
import { inspectOwners } from './src/ownership.ts'

test('Moving a module adds no code but still needs an owner at its new location', () => {
  const text = readFileSync(new URL('./src/growth.ts', import.meta.url), 'utf8')
  const before = { path: 'src/growth.ts', text, digest: createHash('sha256').update(text).digest('hex') }
  const after = { ...before, path: 'reports/growth.ts' }
  const delta = compareTrees({ head: [after], parent: [before], release: null, generated: [] })
  assert.equal(delta.parent.added, 0)
  assert.ok(delta.parent.moved > 0)
  const matches = [{ owner: 'Code Health', specificity: 1 }]
  const base = [{ path: before.path, matches }]
  const targets = delta.parent.files.filter(path => path === after.path)
  const check = (owned: boolean) => inspectOwners({
    base, head: targets.map(path => ({ path, matches: owned ? matches : [] })),
  })
  assert.equal(check(false).violations[0].path, after.path)
  assert.equal(check(true).blocked, false)
})
