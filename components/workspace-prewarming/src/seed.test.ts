import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { prepareSeed } from './seed.ts'

const root = { name: 'root.lock', digest: 'X' }
const ui = { name: 'ui.lock', digest: 'Y' }
const setup = {
  project: 'game', revision: 'A', recipeDigest: 'install', toolchain: 'node abi 137',
  platform: 'linux', arch: 'x64', envDigest: 'e1', lockDigests: [root, ui], deadlineMs: 100,
}
// SHA-256 of the BO-27 tuple [["game","A","install","node abi 137","linux","x64","e1"],[["root.lock","X"],["ui.lock","Y"]]]
const expected = 'f31f6596dc568a45c5347d9a36b462c1a2c864c4aa6e55f5803b98579ab7fdbb'
const hash = (text: string) => createHash('sha256').update(text).digest('hex')

function generation(key: string) {
  const manifest = JSON.stringify({ key, entries: [{ path: 'dependency', digest: hash('ready') }] })
  return { manifest, manifestDigest: hash(manifest) }
}

const host = { nowMs: () => 1, approved: () => true, read: () => null, build: generation }

test('revision A shares a build across reordered lockfile pairs and different caller deadlines', async () => {
  const cache = new Map<string, ReturnType<typeof generation>>()
  const calls: unknown[] = []
  const local = {
    ...host,
    read(key: string, deadline: number) {
      calls.push(['read', key, deadline])
      return cache.get(key) ?? null
    },
    build(key: string, deadline: number) {
      calls.push(['build', key, deadline])
      const result = generation(key)
      cache.set(key, result)
      return result
    },
  }
  const receipt = { key: expected, manifestDigest: generation(expected).manifestDigest }
  const reverse = Object.freeze([ui, root])
  assert.deepEqual(await prepareSeed(setup, local), { ...receipt, source: 'built' })
  assert.deepEqual(await prepareSeed({ ...setup, lockDigests: reverse, deadlineMs: 200 }, local),
    { ...receipt, source: 'hit' })
  assert.deepEqual(calls, [['read', expected, 100], ['build', expected, 100], ['read', expected, 200]])
})

const required = ['project', 'revision', 'recipeDigest', 'toolchain', 'platform', 'arch', 'envDigest'] as const

test('unknown inputs stop before approval, cache access or setup', async () => {
  const calls: string[] = []
  function touched(): never {
    calls.push('touched')
    throw new Error('unexpected host access')
  }
  const blocked = { approved: touched, nowMs: touched, read: touched, build: touched }
  const invalid: unknown[] = [{ ...setup, recipeDigest: '' }, null, {}, { ...setup, lockDigests: null }]
  for (const field of required) {
    for (const value of ['', '  ', undefined, null, 0, { digest: 'invented' }]) {
      invalid.push({ ...setup, [field]: value })
    }
  }
  for (const lockDigests of [[], [root, root], [root, { ...root, digest: 'Y' }], [null], Array(1),
    [{ ...ui, name: '' }], [{ ...ui, digest: ' ' }], [{ name: 2, digest: 3 }], 'not pairs']) {
    invalid.push({ ...setup, lockDigests })
  }
  for (const deadlineMs of [undefined, NaN, Infinity, 1.1, -1, Number.MAX_SAFE_INTEGER + 1]) {
    invalid.push({ ...setup, deadlineMs })
  }
  for (const data of invalid) {
    assert.deepEqual(await prepareSeed(data as typeof setup, blocked), { cold: 'unknown-input' })
    assert.deepEqual(calls, [])
  }
})

async function keyOf(input: typeof setup) {
  const actual = await prepareSeed(input, host)
  assert.ok('key' in actual)
  return actual.key
}

test('equal sets of lockfile names and digests do not imply equal bindings', async () => {
  const changed = [
    { toolchain: 'node abi 127' }, { project: 'gam', revision: 'eA' },
    { lockDigests: [root] }, { lockDigests: [root, { ...ui, name: 'other.lock' }] },
    { lockDigests: [root, { ...ui, digest: 'Z' }] },
    { lockDigests: [{ ...root, digest: 'Y' }, { ...ui, digest: 'X' }] },
  ]
  for (const variant of changed) assert.notEqual(await keyOf({ ...setup, ...variant }), expected)
})

test('all 256 distinct setup combinations keep their key in either lockfile order', async () => {
  const keys = new Set<string>()
  for (let bits = 0; bits < 256; bits++) {
    const input = structuredClone(setup)
    required.forEach((name, index) => {
      if (bits & (1 << index)) input[name] += '2'
    })
    if (bits & 128) input.lockDigests = [{ ...root, digest: 'Y' }, { ...ui, digest: 'X' }]
    const key = await keyOf(input)
    assert.match(key, /^[0-9a-f]{64}$/)
    assert.equal(await keyOf({ ...input, lockDigests: input.lockDigests.toReversed() }), key)
    keys.add(key)
  }
  assert.equal(keys.size, 256)
})

test('approval or time ending during an await cannot start a build or return a late generation', async () => {
  for (const changed of ['before', 'after miss', 'after hit', 'after build']) {
    for (const expired of [false, true]) {
      const calls: string[] = []
      let stopped = changed === 'before'
      const result = await prepareSeed(setup, {
        nowMs: () => stopped && expired ? 100 : 99,
        approved: key => key === expected && !(stopped && !expired),
        async read(key) {
          calls.push('read')
          stopped = changed === 'after hit' || changed === 'after miss'
          return changed === 'after hit' ? generation(key) : null
        },
        async build(key) {
          calls.push('build')
          stopped = true
          return generation(key)
        },
      })
      assert.deepEqual(result, { cold: expired ? 'timeout' : 'invalid' }, changed)
      const effects = changed === 'before' ? [] : changed === 'after build' ? ['read', 'build'] : ['read']
      assert.deepEqual(calls, effects, changed)
    }
  }
})

test('an input changed during lookup or setup cannot be reused under its old key', async () => {
  for (const phase of ['miss', 'hit', 'build']) {
    const input = structuredClone(setup)
    let builds = 0
    const result = await prepareSeed(input, {
      ...host,
      async read(key) {
        if (phase !== 'build') input.toolchain = 'node abi 127'
        return phase === 'hit' ? generation(key) : null
      },
      async build(key) {
        builds++
        input.lockDigests[0].digest = 'changed'
        return generation(key)
      },
    })
    assert.deepEqual(result, { cold: 'invalid' })
    assert.equal(builds, phase === 'build' ? 1 : 0)
  }
})

test('a damaged, stale or unavailable generation falls back cold without a speculative rebuild', async () => {
  const bad = generation('wrong')
  const damaged = { ...generation(expected), manifest: bad.manifest }
  const truncated = '{"key":'
  const unusable = [bad, damaged, { manifest: truncated, manifestDigest: hash(truncated) }]
  for (const cause of ['busy', 'timeout', 'invalid'] as const) {
    for (const where of ['read', 'build']) {
      let builds = 0
      const cold = { cold: cause }
      const result = await prepareSeed(setup, {
        ...host, read: () => where === 'read' ? cold : null,
        build() {
          builds++
          return cold
        },
      })
      assert.deepEqual(result, cold)
      assert.equal(builds, where === 'read' ? 0 : 1)
    }
  }
  for (const record of unusable) {
    let builds = 0
    const build = () => {
      builds++
      return record
    }
    assert.deepEqual(await prepareSeed(setup, { ...host, read: () => record, build }), { cold: 'invalid' })
    assert.equal(builds, 0)
    assert.deepEqual(await prepareSeed(setup, { ...host, build }), { cold: 'invalid' })
    assert.equal(builds, 1)
  }
})

test('a reader failure or an interrupted build exposes no receipt and permits later recovery', async () => {
  async function interrupted(): Promise<never> {
    throw new Error('path and private details')
  }
  for (const operation of ['read', 'build', 'approved', 'nowMs']) {
    const fail = () => { throw new Error('private details') }
    const callback = operation === 'read' || operation === 'build' ? interrupted : fail
    assert.deepEqual(await prepareSeed(setup, { ...host, [operation]: callback }), { cold: 'invalid' })
  }
  assert.deepEqual(await prepareSeed(setup, host),
    { key: expected, source: 'built', manifestDigest: generation(expected).manifestDigest })
})

test('a disposable host uses the lockfile bytes and detects a damaged manifest without changing a checkout', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const lock = join(dir, 'root.lock')
  const dependency = join(dir, 'dependency')
  writeFileSync(lock, 'first lock')
  writeFileSync(dependency, 'frozen output')
  const inputs = () => ({
    ...setup, toolchain: 'node abi ' + process.versions.modules, arch: process.arch, platform: process.platform,
    recipeDigest: hash('private copy'), envDigest: hash('offline'),
    lockDigests: [{ name: 'root.lock', digest: hash(readFileSync(lock, 'utf8')) }],
  })
  // A local fixture supplies the completed file and trusted digest. No package installation runs.
  const receipts = new Map<string, string>()
  const local = {
    ...host,
    read(key: string) {
      const manifestDigest = receipts.get(key)
      if (!manifestDigest) return null
      return { manifest: readFileSync(join(dir, key, 'manifest.json'), 'utf8'), manifestDigest }
    },
    build(key: string) {
      const folder = join(dir, key)
      mkdirSync(folder)
      copyFileSync(dependency, join(folder, 'output'))
      const digest = hash(readFileSync(join(folder, 'output'), 'utf8'))
      const manifest = JSON.stringify({ key, entries: [{ path: 'output', digest }] })
      writeFileSync(join(folder, 'manifest.json'), manifest)
      const manifestDigest = hash(manifest)
      receipts.set(key, manifestDigest)
      return { manifest, manifestDigest }
    },
  }
  const first = await prepareSeed(inputs(), local)
  assert.ok('key' in first)
  assert.equal(first.source, 'built')
  assert.deepEqual(await prepareSeed(inputs(), local), { ...first, source: 'hit' })
  const seed = join(dir, first.key, 'output')
  const x = join(dir, 'checkout-x'), y = join(dir, 'checkout-y')
  copyFileSync(seed, x)
  copyFileSync(seed, y)
  writeFileSync(x, 'worker edit')
  assert.equal(readFileSync(seed, 'utf8'), 'frozen output')
  assert.equal(readFileSync(y, 'utf8'), 'frozen output')

  const path = join(dir, first.key, 'manifest.json')
  const original = readFileSync(path, 'utf8')
  writeFileSync(path, original + ' ')
  assert.deepEqual(await prepareSeed(inputs(), local), { cold: 'invalid' })
  assert.equal(receipts.size, 1)
  assert.equal(readFileSync(x, 'utf8'), 'worker edit')
  writeFileSync(path, original)
  assert.deepEqual(await prepareSeed(inputs(), local), { ...first, source: 'hit' })

  writeFileSync(lock, 'second lock')
  const next = await prepareSeed(inputs(), local)
  assert.ok('key' in next)
  assert.equal(next.source, 'built')
  assert.notEqual(next.key, first.key)
  assert.equal(receipts.size, 2)
})

test('distinct file names that may collate equally retain exact identities', async () => {
  const lockDigests = [
    { name: 'é.lock', digest: 'one' }, { name: 'e\u0301.lock', digest: 'two' },
    { name: '__proto__', digest: 'three' },
  ]
  const key = await keyOf({ ...setup, lockDigests })
  assert.equal(await keyOf({ ...setup, lockDigests: lockDigests.toReversed() }), key)
  assert.notEqual(await keyOf({ ...setup, lockDigests: lockDigests.slice(1) }), key)
})

test('an invalid host clock and a malformed reader response cannot authorize a build', async () => {
  const calls: string[] = []
  const build = (key: string) => {
    calls.push('build')
    return generation(key)
  }
  for (const time of [-1, NaN, Infinity, 0.5]) {
    const result = await prepareSeed(setup, {
      ...host, nowMs: () => time, build,
      read() {
        calls.push('read')
        return null
      },
    })
    assert.deepEqual(result, { cold: 'invalid' })
  }
  const manifest = JSON.stringify({ key: expected })
  for (const record of [undefined, false, { cold: 'miss' }, { manifest, manifestDigest: hash(manifest) }]) {
    const read = () => record as ReturnType<typeof generation>
    assert.deepEqual(await prepareSeed(setup, { ...host, read, build }), { cold: 'invalid' })
  }
  assert.deepEqual(calls, [])
})
