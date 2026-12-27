import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { planArtifacts, type BuildArtifact } from './plan.ts'

const commit = 'a'.repeat(40)
const digest = (bytes: string) => 'sha256:' + createHash('sha256').update(bytes).digest('hex')
const base = { commit, channel: 'nightly' as const }
const node = (id: string, requires: string[] = [], fields: Partial<BuildArtifact> = {}): BuildArtifact => ({
  id, registry: 'npm', name: '@aiur/' + id, version: '1.0.0-nightly.1', commit, digest: digest(id),
  inputs: [id + '.ts'], requires, ...fields,
})

function selected(artifacts: BuildArtifact[], ...changed: string[]) {
  const result = planArtifacts({ ...base, artifacts, changed })
  assert.notEqual(result, 'invalid')
  assert.ok(typeof result === 'object')
  return result
}

test('binary changes reach their crate, platform bundle and wrapper, independent of input order', () => {
  const crate = node('core', [], { registry: 'crates.io', name: 'core', inputs: ['lib.rs'] })
  const linux = node('linux', ['core'], { platform: 'linux-x64' })
  const app = node('app', ['linux'])
  const nodes = [linux, node('unrelated'), app, crate]
  const first = selected(nodes, 'lib.rs')
  assert.deepEqual(first, selected(nodes.toReversed(), 'lib.rs', 'lib.rs'))
  assert.deepEqual(first.targets.map(t => t.name), ['@aiur/app', 'core', '@aiur/linux'])
  assert.deepEqual(first.targets[2], { registry: 'npm', name: linux.name, version: linux.version,
    platform: 'linux-x64', digest: linux.digest })
  assert.equal(first.commit, commit)
  assert.equal(first.channel, 'nightly')
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.targets) && first.targets.every(Object.isFrozen))
  assert.deepEqual(selected(nodes, 'app.ts').targets.map(t => t.name), [app.name])
  assert.deepEqual(selected(nodes, 'website.md').targets, [])
})

test('an unpacked skill fixture catches a missing helper declaration without selecting the CLI', t => {
  const root = mkdtempSync(join(tmpdir(), 'release-content-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function unpack(id: string, helper?: string) {
    const path = join(root, id)
    writeFileSync(path + '.md', id)
    if (helper) writeFileSync(path + '.js', helper)
    const files = readdirSync(root).filter(f => f.startsWith(id + '.')).sort()
    return digest(JSON.stringify(files.map(f => [f, readFileSync(join(root, f), 'utf8')])))
  }
  const ids = ['design', 'review', 'cli']
  const before = ids.map(id => unpack(id, id === 'cli' ? undefined : 'v1'))
  const after = ids.map(id => unpack(id, id === 'cli' ? undefined : 'v2'))
  const actual = ids.filter((_, i) => before[i] !== after[i])
  const bundles = ids.map((id, i) => node(id, [], {
    inputs: [id + '.md', ...(i === 0 ? ['helper.js'] : [])], digest: after[i],
  }))
  const planned = () => selected(bundles, 'helper.js').targets.map(t => t.name.slice(6))
  assert.deepEqual(actual, ['design', 'review'])
  assert.deepEqual(planned(), ['design'])
  bundles[1] = { ...bundles[1], inputs: ['review.md', 'helper.js'] }
  assert.deepEqual(planned(), actual)
  assert.deepEqual(selected(bundles, 'review.md').targets.map(t => t.digest), [after[1]])
})

test('a malformed manifest cannot yield a partial or mutable publication target', () => {
  const item = node('a')
  for (const change of [{ version: 'latest' }, { version: '^1.0.0' }, { digest: 'sha256:old' }, { registry: '' },
    { commit: 'f'.repeat(40) }, { platform: '' }, { requires: ['unknown'] }, { inputs: [''] }]) {
    assert.equal(planArtifacts({ ...base, changed: ['a.ts'], artifacts: [{ ...item, ...change }] }), 'invalid')
  }
  for (const second of [node('a', [], { name: 'different' }), node('b', [], { name: item.name })]) {
    assert.equal(planArtifacts({ ...base, changed: ['a.ts'], artifacts: [item, second] }), 'invalid')
  }
})

test('only immutable, exact source and semver coordinates can reach a registry', () => {
  const pinned = node('a', [], { digest: 'sha512:' + 'f'.repeat(128), version: '0.9.0-rc.1+sha.001' })
  const input = { ...base, changed: ['a.ts'], artifacts: [pinned] }
  assert.equal(selected([pinned], 'a.ts').targets[0].digest, pinned.digest)
  for (const version of [undefined, '00.1.1', '0.0.01', '1.2.3-rev_x', '1.2.3-01', '1.2.3-rc..2', '1.2.3+.']) {
    const artifacts = [{ ...pinned, version }] as BuildArtifact[]
    assert.equal(planArtifacts({ ...input, artifacts }), 'invalid', String(version))
  }
  for (const commit of ['HEAD', 'f'.repeat(39)]) {
    assert.equal(planArtifacts({ ...input, commit, artifacts: [{ ...pinned, commit }] }), 'invalid')
  }
})

test('native registries cannot publish the same version twice under different platform labels or builds', () => {
  for (const registry of ['npm', 'crates.io']) {
    const a = node('a', [], { registry, platform: 'linux', version: '1.0.0+build.1' })
    const b = { ...a, id: 'b', digest: digest('b') }
    for (const change of [{ platform: 'darwin' }, { version: '1.0.0+build.2' }, { version: '1.0.0' }]) {
      const artifacts = [a, { ...b, ...change }]
      assert.equal(planArtifacts({ ...base, changed: ['a.ts'], artifacts }), 'invalid')
    }
    assert.equal(selected([a, { ...b, name: 'app-linux' }], 'a.ts').targets.length, 2)
    assert.equal(selected([a, { ...b, version: '1.0.0-rc.1' }], 'a.ts').targets.length, 2)
  }
})

test('all directed three-artifact graphs agree with an independent bounded reachability check', () => {
  const ids = ['a', 'b', 'c']
  for (let edges = 0; edges < 512; edges++) {
    const rows = ids.map((id, i) => node(id, ids.filter((_, j) => edges & (1 << (i * 3 + j)))))
    for (let mask = 0; mask < 8; mask++) {
      const changed = ids.filter((_, i) => mask & (1 << i))
      const direct = (id: string) => changed.includes(id)
      const reached = rows.filter(r => direct(r.id) || r.requires.some(d => direct(d) ||
        rows[ids.indexOf(d)].requires.some(direct)))
      const got = selected(rows.toReversed(), ...changed.map(id => id + '.ts'))
      assert.deepEqual(got.targets.map(t => t.name), reached.map(a => a.name), JSON.stringify({ edges, mask }))
    }
  }
})
