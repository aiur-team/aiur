import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { planSkills, portable, type Entry } from './manifest.ts'

const bytes = Buffer.from('café\n')
const sha256 = createHash('sha256').update(bytes).digest('hex')
const rule: Entry = { id: 'rule', path: 'shared/rule.md', sha256, clients: ['codex'] }
const guide: Entry = { ...rule, id: 'guide', path: 'shared/guide.md', required: [{ id: 'rule', sha256 }] }
function skill(action: string, sibling: string): Entry {
  return { ...rule, id: action, action, path: action + '/SKILL.md', optional: [sibling],
    required: [{ id: 'guide', sha256, alias: action + '-guide' }] }
}
const a = 'aiur-research-spike'
const b = 'aiur-review'
const manifest = [skill(a, b), skill(b, a), guide, rule]
const input = { client: 'codex', selected: [a], manifest, grants: new Set(manifest.map(e => e.id)),
  files: new Map(manifest.map(e => [e.path, bytes])), maxBytes: bytes.length * 4 }

test('missing transitive helpers leave no partial plan, even after a valid root', () => {
  const files = new Map(input.files)
  files.delete(rule.path)
  assert.deepEqual(planSkills({ ...input, files }), { error: 'missingFile', at: rule.path })
  assert.equal(planSkills({ ...input, manifest: manifest.slice(0, 3) }).error, 'missingReference')
  files.set(rule.path, Buffer.from('café\r\n'))
  assert.equal(planSkills({ ...input, files }).error, 'digestMismatch')
  files.set(rule.path, bytes)
  assert.equal(planSkills({ ...input, files }).stage?.length, 3)
})

test('optional siblings stay out and aliases share one pinned guide for both owners', () => {
  for (const [root, other] of [[a, b], [b, a]]) {
    const plan = planSkills({ ...input, selected: [root] })
    assert.deepEqual(plan.optional, [other])
    assert.deepEqual(plan.stage?.map(f => f.path), [root + '/SKILL.md', guide.path, rule.path])
  }
  const both = planSkills({ ...input, selected: [b, a] })
  assert.deepEqual(both, planSkills({ ...input, selected: [a, b] }))
  assert.deepEqual(both.optional, [])
  assert.equal(both.stage?.length, 4)
  for (const file of [guide, rule])
    assert.deepEqual(both.stage?.find(f => f.path === file.path)?.owners, [a, b].sort())
})

test('conflicting reference or destination pins reject the entire selection', () => {
  const bad = '0'.repeat(64)
  const second = { ...manifest[1], required: [{ id: guide.id, sha256: bad }] }
  for (const selected of [[a, b], [b, a]]) {
    const result = planSkills({ ...input, selected, manifest: [manifest[0], second, guide, rule] })
    assert.equal(result.error, 'pinConflict')
    assert.equal(result.stage, undefined)
  }
  const collision = { ...manifest[1], path: guide.path, sha256: bad }
  assert.equal(planSkills({ ...input, selected: [a, b], manifest: [manifest[0], collision, guide, rule] }).error, 'pinConflict')
})

test('validate portable paths, unique actions and the directory reservation', () => {
  for (const path of ['../x', 'x/./y', '/x', 'x//y', 'C:/x', 'x\\y', 'x/..', 'x\0y'])
    assert.equal(planSkills({ ...input, manifest: [...manifest.slice(0, 3), { ...rule, path }] }).error, 'invalidPath')
  for (const action of ['research-spike', 'aiur', 'aiur-', a])
    assert.equal(planSkills({ ...input, manifest: [...manifest, { ...rule, id: 'extra', action }] }).error, 'aliasConflict')
  const directory = { ...rule, id: 'index', action: 'aiur', directory: true, path: 'aiur/SKILL.md' }
  assert.equal(planSkills({ ...input, manifest: [...manifest, directory] }).stage?.length, 3)
})

test('required user actions, client support, grants and byte limits gate preparation', () => {
  const restricted = [...manifest.slice(0, 2), { ...guide, action: 'aiur-guide', userOnly: true }, rule]
  assert.equal(planSkills({ ...input, manifest: restricted }).error, 'selectionRequired')
  assert.equal(planSkills({ ...input, manifest: restricted, selected: [a, 'aiur-guide'] }).stage?.length, 3)
  assert.equal(planSkills({ ...input, client: 'other' }).error, 'incompatibleClient')
  assert.equal(planSkills({ ...input, grants: new Set([a, guide.id]) }).error, 'missingGrant')
  assert.equal(planSkills({ ...input, maxBytes: bytes.length * 3 - 1 }).error, 'overflow')
})

test('other steps can check an old path by the same rule', () => {
  for (const path of ['aiur-a/SKILL.md', 'shared/guide.v2.md']) assert.ok(portable(path), path)
  for (const path of ['../notes', '/etc/x', 'a//b', 'a\\b', 'a./b', 'a/con.md', '']) assert.equal(portable(path), false, path)
})

test('a closed assignment forbids unused entries even when another ID has the same bytes and path', () => {
  const pins = [manifest[0], guide, rule]
  const candidate = { ...input, manifest: [...pins, { ...rule, id: 'other' }] }
  assert.equal(planSkills(candidate).stage?.length, 3)
  assert.deepEqual(planSkills({ ...candidate, requireAll: true }), { error: 'unselected', at: 'other' })
  assert.deepEqual(planSkills({ ...input, manifest: pins, requireAll: true }), planSkills(candidate))
})
