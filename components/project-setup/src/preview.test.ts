import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewSetup, type Inventory, type Contribution } from './preview.ts'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const root = resolve('A'), other = resolve('B'), file = '.aiur/prewarm.json'
const warm: Contribution = {
  id: 'BO-27', revision: 'warm-r1', edits: [{ path: file, content: '{"enabled":true}' }],
  native: [{ name: '@aiur/workspace-prewarming', version: '1.1.0' }], verify: ['prewarming ready'],
}
const tracker: Contribution = {
  id: 'tracker', revision: 'git-4', edits: [{ path: 'tracker', content: 'repo=B' }],
  native: [{ name: 'tracker', version: '1.0.0' }], verify: ['tracker ready'],
}
function example(): Inventory {
  return {
    root, selected: [warm.id], manifests: structuredClone([tracker, warm]),
    origins: [{ scope: 'global', root: other, revision: 'global-2' }],
    files: { [file]: null }, installed: { [warm.native[0].name]: null },
    baseDigest: digest('saved inventory'),
  }
}
function plan(input: Inventory) {
  const result = previewSetup(input)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('a global tracker for B requires a decision in A, then only local prewarming appears', () => {
  const inventory = example(), before = structuredClone(inventory)
  assert.equal(previewSetup(inventory), 'choose_scope')
  const result = plan({ ...inventory, scope: 'project' })
  assert.deepEqual(result.scope, { root, selected: ['BO-27'], mode: 'project' })
  assert.deepEqual(result.edits, [{ ...warm.edits[0], baseHash: null }])
  assert.deepEqual(result.nativeSteps, warm.native)
  assert.deepEqual(result.verify, warm.verify)
  assert.equal(result.baseDigest, inventory.baseDigest)
  assert.match(result.planDigest, /^[0-9a-f]{64}$/)
  assert.doesNotMatch(JSON.stringify(result), /tracker|repo=B/)
  assert.deepEqual(inventory, before)
})

const tool = warm.native[0].name, old = digest('old bytes')
const current = digest(warm.edits[0].content)
function local() {
  return { ...example(), scope: 'project' } as Inventory
}

test('recheck the local source, native version, selected manifest and scope on a fresh preview', () => {
  const input = { ...local(), files: { [file]: { hash: old, managedHash: old } } }
  const initial = plan(input)
  assert.deepEqual(initial.edits, [{ ...warm.edits[0], baseHash: old }])
  assert.equal(plan(structuredClone(input)).planDigest, initial.planDigest)
  const fromHere = { scope: 'project', root, revision: 'a1' } as const
  for (const change of [
    { root: other }, { baseDigest: digest('other snapshot') }, { files: { [file]: null } },
    { manifests: [{ ...warm, revision: 'changed' }] }, { origins: [fromHere] },
    { origins: [fromHere], scope: 'inherit' as const }, { manifests: [{ ...warm, verify: ['new check'] }] },
    { manifests: [{ ...warm, native: [{ name: tool, version: '2.0.0' }] }] },
  ]) assert.notEqual(plan({ ...input, ...change }).planDigest, initial.planDigest)

  const afterInstall = { ...input, installed: { [tool]: { version: '1.1.0', compatible: true } } }
  assert.deepEqual(plan(afterInstall).nativeSteps, [])
  assert.deepEqual(plan(afterInstall).edits, initial.edits)
  const done = plan({ ...afterInstall, files: { [file]: { hash: current, managedHash: current } } })
  assert.deepEqual([done.edits, done.nativeSteps], [[], []])
  assert.deepEqual(done.verify, warm.verify)
})

test('a managed update defers to an existing updater, preserves pins and flags edits', () => {
  const v1 = { version: '1.0.0', compatible: true }
  const propose = (state: typeof v1 & { pinned?: boolean, updater?: string }) =>
    plan({ ...local(), installed: { [tool]: state } })
  assert.deepEqual(propose(v1).nativeSteps, warm.native)
  for (const [state, reason] of [
    [{ ...v1, pinned: true }, 'pinned'],
    [{ ...v1, compatible: false }, 'review'],
    [{ ...v1, updater: 'dependabot-17' }, 'dependabot-17'],
  ] as const) {
    const result = propose(state)
    assert.deepEqual(result.nativeSteps, [])
    assert.deepEqual(result.deferred, [{ name: tool, reason }])
  }
  for (const state of [{ hash: digest('local edits'), managedHash: old }, { hash: old }]) {
    assert.equal(previewSetup({ ...local(), files: { [file]: state } }), 'conflict')
  }
})

test('unknown or conflicting inventory never supplies a partial plan', () => {
  const a = local()
  for (const change of [{ root: '' }, { root: 'relative' }, { selected: [] }, { selected: ['missing'] },
    { manifests: [warm, warm] }, { files: {} }, { installed: {} }, { baseDigest: '' },
    { origins: [{ scope: 'project' as const, root: other, revision: 'wrong' }] }]) {
    assert.equal(previewSetup({ ...a, ...change }), 'conflict')
  }
  for (const path of ['../secret', '/secret', '.git/config', 'a//b', 'A\\B', 'x/./y']) {
    const copy = { ...warm, edits: [{ path, content: 'unsafe' }] }
    assert.equal(previewSetup({ ...a, manifests: [copy], files: { [path]: null } }), 'conflict')
  }
  const second = { ...warm, id: 'second' }
  const two = { ...a, selected: ['second', warm.id] }
  assert.equal(previewSetup({ ...two, manifests: [second, warm] }), 'conflict')
  assert.equal(previewSetup({ ...two, manifests: [{ ...second, edits: [] }, warm] }), 'conflict')
})

test('a pending update cannot apply settings for the new version', () => {
  const later = { ...local(), installed: { [tool]: { version: '1.0.0', compatible: true, pinned: true } } }
  const result = plan(later)
  assert.deepEqual([result.edits, result.nativeSteps], [[], []])
  assert.deepEqual(result.deferred, [{ name: tool, reason: 'pinned' }])
  assert.deepEqual(result.verify, [])
})

// Finite check of the production preview. Each axis is independent and every
// point in the product is visited. The oracle states what the host may do.
// No installer or disk writes. The input hashes are trusted observations.
test('bounded preview authority across 2 scopes × 3 sources × 5 file states × 6 package states', () => {
  const managed = { hash: old, managedHash: old }
  const files = [null, managed, { hash: current }, { hash: old }, { hash: digest('newer'), managedHash: old }]
  const v1 = { version: '1.0.0', compatible: true }
  const packages = [null, v1, { ...v1, version: '1.1.0' }, { ...v1, pinned: true },
    { ...v1, compatible: false }, { ...v1, updater: 'dependabot-17' }]
  const outcomes = { choose_scope: 0, conflict: 0, deferred: 0, install: 0, noInstall: 0 }
  for (const scope of ['project', 'inherit'] as const) for (const source of [root, other, undefined]) {
    for (const [f, state] of files.entries()) for (const [p, pkg] of packages.entries()) {
      const inventory: Inventory = { ...example(), scope, files: { [file]: state }, installed: { [tool]: pkg },
        origins: [{ root: source, revision: '1', scope: 'global' }] }
      const before = structuredClone(inventory)
      const result = previewSetup(inventory)
      assert.deepEqual(inventory, before)
      if (scope === 'inherit' && source !== root) {
        assert.equal(result, 'choose_scope')
        outcomes.choose_scope++
      } else if (f >= 3) {
        assert.equal(result, 'conflict')
        outcomes.conflict++
      } else {
        assert.ok(typeof result === 'object')
        assert.deepEqual(result.scope.selected, [warm.id])
        assert.deepEqual(result.nativeSteps, p < 2 ? warm.native : [])
        assert.deepEqual(result.edits, f < 2 && p < 3 ? [{ ...warm.edits[0], baseHash: state?.hash ?? null }] : [])
        assert.equal(result.deferred.length, Number(p >= 3))
        assert.deepEqual(result.verify, p < 3 ? warm.verify : [])
        outcomes[p < 2 ? 'install' : p === 2 ? 'noInstall' : 'deferred']++
      }
    }
  }
  // Non-vacuity: required as well as forbidden actions occur.
  assert.deepEqual(outcomes, { choose_scope: 60, conflict: 48, deferred: 36, install: 24, noInstall: 12 })
})

test('only selected contributions and effective sources enter the plan, in stable order', () => {
  const a = local(), selected = [warm.id, tracker.id]
  const both = { ...a, selected, files: { ...a.files, tracker: null }, installed: { ...a.installed, tracker: null } }
  const result = plan(both)
  assert.deepEqual(result.sources, [])
  assert.deepEqual(result.nativeSteps, [...warm.native, ...tracker.native])
  assert.deepEqual(plan({ ...both, selected: [...selected].reverse() }), result)
  assert.deepEqual(plan({ ...both, manifests: [...a.manifests].reverse() }), result)
  assert.equal(plan({ ...a, origins: [] }).planDigest, plan(a).planDigest)
  assert.notEqual(plan({ ...a, origins: [], scope: 'inherit' }).planDigest, plan({ ...a, origins: [] }).planDigest)
  const held = plan({ ...both, installed: { ...both.installed,
    [tool]: { compatible: true, pinned: true, version: '1.0.0' } } })
  assert.deepEqual(held.edits.map(e => e.path), ['tracker'])
  assert.deepEqual(held.nativeSteps, tracker.native)
})

test('one planned file cannot be another file’s parent, in either order', () => {
  const withPaths = (...paths: string[]) => previewSetup({
    ...local(), selected: [warm.id, tracker.id], installed: { [tool]: null, tracker: null },
    files: Object.fromEntries(paths.map(path => [path, null])),
    manifests: [warm, tracker].map((m, i) => ({ ...m, edits: [{ path: paths[i], content: 'v' }] })),
  })
  for (const pair of [['x', 'x/y'], ['X/y/z', 'x'], ['a/b', 'A/b/c']]) {
    assert.equal(withPaths(...pair), 'conflict')
  }
  assert.equal(typeof withPaths('x', 'xy/z'), 'object')
})

test('read the selected revision once and reject blank identities', () => {
  let reads = 0
  const manifest = { ...warm, get revision() { return ++reads === 1 ? 'r1' : '' } }
  assert.deepEqual(plan({ ...local(), manifests: [manifest] }).manifests, [[warm.id, 'r1']])
  assert.equal(reads, 1)
  for (const changed of [{ ...warm, id: ' ' }, { ...warm, revision: ' ' }]) {
    assert.equal(previewSetup({ ...local(), selected: [changed.id], manifests: [changed] }), 'conflict')
  }
  assert.equal(previewSetup({ ...local(), origins: [{ scope: 'project', root, revision: ' ' }] }), 'conflict')
})

test('even the requested version must be compatible before proposing settings', () => {
  const installed = { [tool]: { version: '1.1.0', compatible: false } }
  const { edits, verify, nativeSteps, deferred } = plan({ ...local(), installed })
  assert.deepEqual([edits, verify, nativeSteps, deferred], [[], [], [], [{ name: tool, reason: 'review' }]])
})
