import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { previewSetup, type Contribution, type Inventory } from './preview.ts'
import { applySetup, type SetupHost } from './apply.ts'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const settings = '.aiur/settings.json', guide = '.agents/skills/aiur-plan/SKILL.md'
const tool = { name: 'prewarm', version: '1.1.0' }
const inputs = ['host', 'origin', 'lock', 'packageDigest', 'grants', 'scripts']
const config = (slots: number, enabled: boolean) => JSON.stringify({ slots, enabled })
const warm: Contribution = {
  id: 'BO-27', revision: 'v1', native: [tool], edits: [{ path: settings, content: config(2, true) }],
  verify: ['prewarming ready'],
}
const skill: Contribution = {
  id: 'aiur-plan', revision: 'v1', native: [], edits: [{ path: guide, content: 'Plan locally' }], verify: [],
}
function preview(inventory: Inventory) {
  const plan = previewSetup(inventory)
  assert.ok(typeof plan === 'object', String(plan))
  return plan
}

// Disposable project and a foreign default. Simulate native package, skill and settings owners.
// No real manager, worker, service or lifecycle hook runs.
function project(t: TestContext, contributions = [warm]) {
  const temp = mkdtempSync(join(tmpdir(), 'aiur-setup-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, 'A'), foreign = join(temp, 'B')
  const put = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const get = (path: string) => readFileSync(join(root, path), 'utf8')
  const hash = (path: string) => existsSync(join(root, path)) ? digest(get(path)) : null
  const managed: Record<string, string> = {}
  const save = (path: string, content: string) => {
    put(path, content)
    managed[path] = digest(content)
  }
  put('installed.json', '{}')
  put('manifest.json', JSON.stringify(contributions))
  for (const key of inputs) put(key, key + '-v1')
  save(settings, config(2, false))
  mkdirSync(foreign)
  writeFileSync(join(foreign, 'tracker'), 'repo=B')

  const writes: string[] = []
  const read = (): Inventory => {
    const manifests: Contribution[] = JSON.parse(get('manifest.json'))
    const installed = JSON.parse(get('installed.json'))
    return {
      root, scope: 'project', selected: contributions.map(c => c.id), manifests,
      origins: [{ scope: 'global', root: foreign, revision: 'B1' }, { scope: 'project', root, revision: 'A1' }],
      baseDigest: digest(JSON.stringify(inputs.map(get))),
      files: Object.fromEntries(manifests.flatMap(m => m.edits.map(({ path }) => {
        const value = hash(path)
        return [path, value === null ? null : { hash: value, managedHash: managed[path] }]
      }))),
      installed: Object.fromEntries(manifests.flatMap(m => m.native.map(({ name }) => [name, installed[name] ?? null]))),
    }
  }
  const plan = () => preview(read())
  // No await between the simulated owners' comparison and write.
  const current = (guard: Parameters<NonNullable<SetupHost['edit']>>[1]) => {
    const now = previewSetup(read())
    return typeof now === 'object' && now.scope.root === guard.root &&
      now.baseDigest === guard.baseDigest && now.planDigest === guard.planDigest
  }
  const host: SetupHost = {
    read,
    install({ name, version }, guard) {
      if (!current(guard)) return false
      writes.push('install ' + name)
      put('installed.json', JSON.stringify({ ...JSON.parse(get('installed.json')), [name]: { version, compatible: true } }))
      return true
    },
    edit({ path, content, baseHash }, guard) {
      if (!current(guard) || hash(path) !== baseHash) return false
      writes.push(path === guide ? 'skill' : 'settings')
      save(path, content)
      return true
    },
    verify: (checks, guard) => current(guard) && checks.every(check => check === 'prewarming ready' &&
      read().installed[tool.name]?.version === tool.version && JSON.parse(get(settings)).enabled === true),
  }
  return { host, read, plan, put, get, save, writes, foreign }
}

test('SIZE-07: stop after install on a settings change, preserve the edit and approve only the new remainder', async t => {
  const p = project(t), approved = p.plan()
  const install = p.host.install!
  p.host.install = async (step, guard) => {
    const installed = await install(step, guard)
    p.save(settings, config(7, false))
    return installed
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, p.host), {
    status: 'partial', completedSteps: [{ kind: 'native', ...tool }],
  })
  assert.deepEqual(p.writes, ['install prewarm'])
  assert.equal(p.get(settings), config(7, false))
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  // The setting owner prepares an updated edit that keeps the operator's choice.
  p.put('manifest.json', JSON.stringify([{ ...warm, revision: 'v2', edits: [{ path: settings, content: config(7, true) }] }]))
  const next = p.plan()
  assert.deepEqual(next.nativeSteps, [])
  assert.deepEqual(next.edits, [{ path: settings, baseHash: digest(config(7, false)), content: config(7, true) }])
  assert.equal(await applySetup(next, approved.planDigest, p.host), 'stale')
  assert.equal(await applySetup(next, next.planDigest, p.host), 'applied')
  assert.equal(p.get(settings), config(7, true))
  const empty = p.plan()
  assert.deepEqual([empty.edits, empty.nativeSteps], [[], []])
  assert.equal(await applySetup(empty, empty.planDigest, p.host), 'applied')
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  assert.deepEqual(p.writes, ['install prewarm', 'settings'])
  assert.equal(readFileSync(join(p.foreign, 'tracker'), 'utf8'), 'repo=B')
})

test('A dirty settings file stays untouched even when an installer loses its reply', async t => {
  const p = project(t), approved = p.plan()
  const install: SetupHost['install'] = async (step, guard) => {
    await p.host.install!(step, guard)
    p.put(settings, config(9, false))
    throw Error('interrupted')
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, { ...p.host, install }), {
    status: 'partial', completedSteps: [{ kind: 'native', ...tool }],
  })
  assert.equal(previewSetup(p.read()), 'conflict')
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  assert.equal(p.get(settings), config(9, false))
  assert.deepEqual(p.writes, ['install prewarm'])
})

test('A replaced contribution must show its new package before the project owner approves again', async t => {
  const p = project(t, [skill]), before = p.plan()
  const changed = { ...skill, revision: 'v2', native: [tool] }
  p.put('manifest.json', JSON.stringify([changed]))
  const fresh = p.plan()
  assert.equal(fresh.baseDigest, before.baseDigest)
  assert.deepEqual(fresh.nativeSteps, [tool])
  assert.notEqual(fresh.planDigest, before.planDigest)
  assert.equal(await applySetup(before, before.planDigest, p.host), 'stale')
  assert.equal(await applySetup(fresh, before.planDigest, p.host), 'stale')
  assert.deepEqual(p.writes, [])
  assert.equal(p.get('installed.json'), '{}')
  assert.equal(p.get(settings), config(2, false))
  assert.equal(await applySetup(fresh, fresh.planDigest, p.host), 'applied')
  assert.deepEqual(p.writes, ['install prewarm', 'skill'])
  assert.equal(p.get(guide), skill.edits[0].content)
})

test('An unchanged base and copied digest cannot authorize a different plan or any additional adapter call', async t => {
  const p = project(t, [skill]), approved = p.plan()
  let calls = 0
  const count = () => { calls++; return true }
  const host = { read: () => { calls++; return p.read() }, install: count, edit: count, verify: count }
  for (const change of [
    { nativeSteps: [tool] }, { edits: [{ ...approved.edits[0], content: 'replacement' }] },
    { edits: [{ ...approved.edits[0], path: settings }] }, { edits: [] }, { verify: ['not approved'] },
    { scope: { ...approved.scope, root: p.foreign } }, { sources: [] }, { manifests: [] },
  ]) assert.equal(await applySetup({ ...approved, ...change }, approved.planDigest, host), 'stale')
  assert.equal(calls, 0)
  assert.equal(await applySetup(approved, '', host), 'stale')
  assert.equal(calls, 0)
  assert.equal(await applySetup(approved, approved.planDigest, { read: p.read, edit: p.host.edit }), 'applied')
  assert.deepEqual(p.writes, ['skill'])
  assert.equal(p.get(guide), skill.edits[0].content)
  assert.equal(p.get('installed.json'), '{}')
})

test('Only a fresh preview of the same root, scope, selection, sources and verified base permits writes', async t => {
  const p = project(t), approved = p.plan()
  for (const key of inputs) {
    const before = p.get(key)
    p.put(key, key + '-v2')
    assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale', key)
    p.put(key, before)
  }
  const inventory = p.read()
  const changed: Partial<Inventory>[] = [
    { root: p.foreign, origins: [] }, { scope: 'inherit' }, { selected: [] },
    { origins: [{ scope: 'project', root: inventory.root, revision: 'A2' }] },
    { files: {} }, { installed: {} }, { manifests: [{ ...warm, revision: 'v2' }] },
    { installed: { prewarm: { version: 'old', compatible: true, pinned: true } } },
  ]
  for (const change of changed) {
    const host = { ...p.host, read: () => ({ ...inventory, ...change }) }
    assert.equal(await applySetup(approved, approved.planDigest, host), 'stale')
  }
  const unreadable = { ...p.host, read: (): never => { throw Error('source offline') } }
  assert.equal(await applySetup(approved, approved.planDigest, unreadable), 'stale')
  assert.deepEqual(p.writes, [])
})

test('Each changed installation input after one step disallows all remaining writes', async t => {
  for (const key of inputs) {
    const p = project(t), approved = p.plan()
    const install = p.host.install!
    p.host.install = async (step, guard) => {
      const result = await install(step, guard)
      p.put(key, key + '-v2')
      return result
    }
    assert.deepEqual(await applySetup(approved, approved.planDigest, p.host),
      { status: 'partial', completedSteps: [{ kind: 'native', ...tool }] }, key)
    assert.deepEqual(p.writes, ['install prewarm'])
    assert.equal(p.get(settings), config(2, false))
    assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
    assert.deepEqual(p.plan().nativeSteps, [])
  }
})

test('A lost installer reply is reconciled from disk. Fresh approval skips the existing package', async t => {
  const p = project(t), approved = p.plan()
  const install = p.host.install!
  p.host.install = async (step, guard) => {
    await install(step, guard)
    throw Error('reply lost')
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, p.host), {
    status: 'partial', completedSteps: [{ kind: 'native', ...tool }],
  })
  assert.deepEqual(p.writes, ['install prewarm'])
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  const fresh = p.plan()
  assert.deepEqual(fresh.nativeSteps, [])
  assert.equal(await applySetup(fresh, fresh.planDigest, p.host), 'applied')
  assert.deepEqual(p.writes, ['install prewarm', 'settings'])
  assert.equal(p.get(settings), config(2, true))
})

test('A missing or incompatible install, false success and lost readback never authorize settings', async t => {
  const p = project(t), approved = p.plan()
  for (const install of [undefined, () => true, () => false, (): never => { throw Error('failed') },
    () => {
      p.put('installed.json', JSON.stringify({ prewarm: { version: tool.version, compatible: false } }))
      return true
    }]) {
    assert.deepEqual(await applySetup(approved, approved.planDigest, { ...p.host, install }),
      { status: 'partial', completedSteps: [] })
    assert.deepEqual(p.writes, [])
  }
  p.put('installed.json', '{}')
  const read = () => {
    if (p.writes.length) throw Error('readback lost')
    return p.read()
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, { ...p.host, read }),
    { status: 'partial', completedSteps: [] })
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  assert.deepEqual(p.plan().nativeSteps, [])
  assert.deepEqual(p.writes, ['install prewarm'])
})

test('Readiness is checked after all changes and the confirmed files survive a failed check', async t => {
  const p = project(t, [warm, skill]), approved = p.plan()
  const expected = { status: 'partial', completedSteps: [
    { kind: 'native', ...tool }, { kind: 'edit', path: settings }, { kind: 'edit', path: guide },
  ] }
  assert.deepEqual(await applySetup(approved, approved.planDigest, { ...p.host, verify: () => false }), expected)
  assert.deepEqual(p.writes, ['install prewarm', 'settings', 'skill'])
  const remaining = p.plan()
  assert.deepEqual([remaining.edits, remaining.nativeSteps], [[], []])
  assert.equal(await applySetup(remaining, remaining.planDigest, p.host), 'applied')
  assert.deepEqual(p.writes, ['install prewarm', 'settings', 'skill'])
  assert.equal(p.get(settings), config(2, true))
  assert.equal(p.get(guide), 'Plan locally')
})

test('An owner refuses a raced write and untracked bytes are never cleaned up to enable a retry', async t => {
  const p = project(t, [skill]), approved = p.plan()
  const edit = p.host.edit!
  p.host.edit = (step, guard) => {
    p.put(guide, 'my unfinished changes')
    return edit(step, guard)
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, p.host), { status: 'partial', completedSteps: [] })
  assert.equal(previewSetup(p.read()), 'conflict')
  assert.equal(await applySetup(approved, approved.planDigest, p.host), 'stale')
  assert.equal(p.get(guide), 'my unfinished changes')
  assert.deepEqual(p.writes, [])
})

test('A saved JSON preview with an inherited origin remains usable after restart', async t => {
  const p = project(t, [skill])
  const read = (): Inventory => ({
    ...p.read(), scope: 'inherit', origins: [{ scope: 'global', root: p.read().root, revision: 'G1' }],
  })
  const approved = preview(read())
  const saved = JSON.parse(JSON.stringify(approved))
  const edit: SetupHost['edit'] = ({ path, content }, guard) => {
    if (preview(read()).planDigest !== guard.planDigest) return false
    p.save(path, content)
    return true
  }
  assert.equal(await applySetup(saved, approved.planDigest, { read, edit }), 'applied')
  assert.equal(p.get(guide), 'Plan locally')
})

test('The last edit and final readiness report cannot substitute for observed project state', async t => {
  const p = project(t, [skill]), approved = p.plan()
  const partial = { status: 'partial', completedSteps: [] }
  assert.deepEqual(await applySetup(approved, approved.planDigest, { read: p.read, edit: () => true }), partial)
  const edit: SetupHost['edit'] = (step, guard) => {
    p.host.edit!(step, guard)
    throw Error('last reply lost')
  }
  assert.deepEqual(await applySetup(approved, approved.planDigest, { read: p.read, edit }),
    { status: 'partial', completedSteps: [{ kind: 'edit', path: guide }] })
  assert.equal(p.get(guide), skill.edits[0].content)
  assert.deepEqual(p.plan().edits, [])

  const q = project(t), before = q.plan()
  const verify = () => {
    q.put('installed.json', '{}')
    return true
  }
  assert.deepEqual(await applySetup(before, before.planDigest, { ...q.host, verify }),
    { status: 'partial', completedSteps: [{ kind: 'edit', path: settings }] })
  assert.deepEqual(q.plan().nativeSteps, [tool])
  assert.deepEqual(q.writes, ['install prewarm', 'settings'])
})

test('An uncopyable plan is refused. A caller cannot alter pending writes while awaiting a host reply', async t => {
  const p = project(t), approved = p.plan(), digest = approved.planDigest
  const malformed = { ...approved, run: () => false }
  assert.equal(await applySetup(malformed, digest, p.host), 'stale')
  assert.deepEqual(p.writes, [])
  const install: SetupHost['install'] = async (step, guard) => {
    approved.edits[0].content = 'different'
    approved.nativeSteps.push({ name: 'extra', version: '2' })
    const installed = await p.host.install!(step, guard)
    step.version = 'not approved'
    guard.root = p.foreign
    return installed
  }
  assert.equal(await applySetup(approved, digest, { ...p.host, install }), 'applied')
  assert.equal(p.get(settings), config(2, true))
  assert.deepEqual(p.writes, ['install prewarm', 'settings'])
})

// Independent decision table over 32 states. In-memory adapters expose the physical write attempts.
// The negative control gives the operation stale inputs while reporting the package accurately.
test('Bounded: approval, package readback, installer reply and four kinds of post-install inventory', async t => {
  const p = project(t), initial = p.read(), approved = p.plan()
  let checked = 0, caught = 0, applied = 0
  for (const valid of [true, false]) for (const installed of [true, false]) for (const reply of [true, false]) {
    for (const drift of ['none', 'edit', 'lock', 'manifest']) {
      const proceed = valid && installed && reply && drift === 'none'
      const expected = !valid ? { result: 'stale', writes: [] } : proceed
        ? { result: 'applied', writes: ['package', 'settings'] }
        : { result: { status: 'partial', completedSteps: installed ? [{ kind: 'native', ...tool }] : [] }, writes: ['package'] }
      const run = async (hideDrift: boolean) => {
        const writes: string[] = []
        const state = structuredClone(initial)
        const host: SetupHost = {
          read: () => state,
          install() {
            writes.push('package')
            if (installed) state.installed = { prewarm: { version: tool.version, compatible: true } }
            if (!hideDrift) {
              if (drift === 'edit') state.files = { [settings]: { hash: digest('personal edit') } }
              if (drift === 'lock') state.baseDigest = digest('other lock')
              if (drift === 'manifest') state.manifests = [{ ...warm, revision: 'v2' }]
            }
            return reply
          },
          edit(step) {
            writes.push('settings')
            state.files = { [settings]: { hash: digest(step.content) } }
            return true
          },
          verify: () => true,
        }
        const result = await applySetup(approved, valid ? approved.planDigest : digest('old'), host)
        return { result, writes }
      }
      assert.deepEqual(await run(false), expected)
      if (!isDeepStrictEqual(await run(true), expected)) caught++
      if (proceed) applied++
      checked++
    }
  }
  assert.deepEqual({ checked, applied, caught }, { checked: 32, applied: 1, caught: 3 })
})
