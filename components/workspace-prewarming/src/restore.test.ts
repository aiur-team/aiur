import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, {
  existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { prepareSeed } from './seed.ts'
import { publishSeed } from './publish.ts'
import { restoreSeed } from './restore.ts'

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const gate = { approved: () => true, nowMs: () => 1 }
const key = hash('build')
const file = { path: 'deps/lib', kind: 'file', digest: hash('ready') }
const last = { path: 'last', kind: 'file', digest: hash('also ready') }
const bound = { path: 'build/out', kind: 'bound' }
const listed = [file, last, bound]

function fixture(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'seed-restore-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'cache')
  const seed = join(root, key)
  const files = join(seed, 'files')
  const checkout = join(home, 'X')
  const other = join(home, 'Y')
  mkdirSync(join(files, 'deps'), { recursive: true })
  writeFileSync(join(files, file.path), 'ready')
  writeFileSync(join(files, last.path), 'also ready')
  for (const dest of [checkout, other]) {
    mkdirSync(join(dest, 'deps'), { recursive: true })
    writeFileSync(join(dest, 'deps/mine'), 'local dependency')
    writeFileSync(join(dest, 'mine'), 'local')
  }
  function record(entries: unknown, identity = key) {
    const manifest = JSON.stringify({ key: identity, entries })
    writeFileSync(join(seed, 'manifest.json'), manifest)
    writeFileSync(join(seed, 'manifest.sha256'), hash(manifest))
    return { root, checkout, key, manifestDigest: hash(manifest), deadlineMs: 100 }
  }
  function untouched() {
    assert.deepEqual(readdirSync(home).sort(), ['X', 'Y', 'cache'])
    for (const dest of [checkout, other]) {
      assert.deepEqual(readdirSync(dest).sort(), ['deps', 'mine'])
      assert.deepEqual(readdirSync(join(dest, 'deps')), ['mine'])
      assert.equal(readFileSync(join(dest, 'deps/mine'), 'utf8'), 'local dependency')
      assert.equal(readFileSync(join(dest, 'mine'), 'utf8'), 'local')
    }
  }
  return { home, root, seed, files, checkout, other, record, request: record(listed), untouched }
}

test('two private checkouts can edit the same dependency without changing each other or the seed', t => {
  const { home, request, files, other, checkout } = fixture(t)
  for (const dest of [checkout, other]) {
    assert.deepEqual(restoreSeed({ ...request, checkout: dest }, gate), { skipped: [bound.path] })
    assert.equal(readFileSync(join(dest, file.path), 'utf8'), 'ready')
    assert.equal(readFileSync(join(dest, last.path), 'utf8'), 'also ready')
    assert.equal(existsSync(join(dest, 'build')), false)
    assert.equal(readFileSync(join(dest, 'deps/mine'), 'utf8'), 'local dependency')
  }
  const paths = [checkout, other, files].map(dir => join(dir, file.path))
  assert.equal(new Set(paths.map(path => statSync(path).ino)).size, 3)
  writeFileSync(paths[0], 'changed in X')
  for (const path of paths.slice(1)) assert.equal(hash(readFileSync(path)), file.digest)
  assert.deepEqual(readdirSync(home).sort(), ['X', 'Y', 'cache'])
})

test('a damaged last file leaves even the first file out and a later retry can restore both', t => {
  const { files, request, untouched } = fixture(t)
  writeFileSync(join(files, last.path), 'damaged')
  assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  untouched()
  writeFileSync(join(files, last.path), 'also ready')
  assert.deepEqual(restoreSeed(request, gate), { skipped: [bound.path] })
})

test('a changed final source or an incomplete private copy cannot pass on the original digest', t => {
  for (const fault of ['source', 'copy']) {
    const { home, files, request, untouched } = fixture(t)
    const copy = fs.copyFileSync
    const copied: string[] = []
    const intercept = t.mock.method(fs, 'copyFileSync', (from: fs.PathLike, to: fs.PathLike, mode?: number) => {
      copy(from, to, mode)
      copied.push(String(from))
      if (fault === 'source' && from === join(files, file.path)) writeFileSync(join(files, last.path), 'changed')
      if (fault === 'copy' && from === join(files, last.path)) writeFileSync(to, 'truncated')
    })
    syncBuiltinESMExports()
    try {
      assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
    } finally {
      intercept.mock.restore()
      syncBuiltinESMExports()
    }
    assert.deepEqual(copied, [join(files, file.path), join(files, last.path)])
    assert.equal(existsSync(join(home, 'X', file.path)), false)
    untouched()
  }
})

test('a link to another checkout is invalid even if the bytes match', t => {
  for (const kind of ['link', 'hardlink', 'directory', 'missing']) {
    const { files, other, record, untouched } = fixture(t)
    const dest = join(files, last.path)
    const sibling = join(other, 'mine')
    unlinkSync(dest)
    if (kind === 'link') symlinkSync(sibling, dest)
    if (kind === 'hardlink') linkSync(sibling, dest)
    if (kind === 'directory') mkdirSync(dest)
    const request = record([file, { ...last, digest: hash('local') }])
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' }, kind)
    untouched()
  }
})

test('every ancestor and manifest file must also be physical', t => {
  for (const selected of ['root', 'seed', 'files', 'deps', 'manifest.json', 'manifest.sha256', 'checkout']) {
    const { root, seed, files, checkout, request, home, untouched } = fixture(t)
    const target = new Map([
      ['root', root], ['seed', seed], ['files', files], ['deps', join(files, 'deps')], ['checkout', checkout],
    ]).get(selected) ?? join(seed, selected)
    const sibling = join(home, 'moved')
    renameSync(target, sibling)
    symlinkSync(sibling, target, statSync(sibling).isDirectory() ? 'dir' : 'file')
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' }, selected)
    unlinkSync(target)
    renameSync(sibling, target)
    untouched()
  }
})

test('an existing checkout link cannot redirect writes, including dangling links', t => {
  for (const ancestor of [true, false]) {
    const { request, home, checkout, other, untouched } = fixture(t)
    const dest = join(checkout, ancestor ? 'deps' : 'last')
    const backup = join(home, 'backup')
    if (ancestor) renameSync(dest, backup)
    symlinkSync(ancestor ? other : join(other, 'missing'), dest, ancestor ? 'dir' : 'file')
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
    unlinkSync(dest)
    if (ancestor) renameSync(backup, dest)
    untouched()
  }
})

test('the caller pins the key and exact manifest bytes including the declared omissions', t => {
  const { root, seed, request, record, untouched } = fixture(t)
  for (const bad of [{ key: hash('elsewhere') }, { key: '../escape' }, { manifestDigest: hash('wrong') },
    { manifestDigest: undefined }, { checkout: root }, { checkout: seed }, { checkout: dirname(root) }]) {
    assert.deepEqual(restoreSeed({ ...request, ...bad } as typeof request, gate), { cold: 'invalid' })
    untouched()
  }
  assert.deepEqual(restoreSeed(record(listed, hash('other key')), gate), { cold: 'invalid' })
  record([file, last]) // internally consistent but no longer the receipt pinned by prepareSeed
  assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  for (const missing of ['manifest.json', 'manifest.sha256']) {
    record(listed)
    unlinkSync(join(seed, missing))
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  }
  record(listed)
  writeFileSync(join(seed, 'manifest.json'), JSON.stringify({ key, entries: [] }))
  assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  untouched()
})

test('a mismatched key, closed recipe or expired clock stops the restore at either boundary', t => {
  for (const phase of ['initial', 'write']) {
    for (const change of ['key', 'approval', 'timeout', 'clock']) {
      const { request, home, checkout, untouched } = fixture(t)
      let checked = 0
      const observations: boolean[][] = []
      const closed = () => checked === (phase === 'initial' ? 1 : 2)
      const result = restoreSeed(request, {
        approved(candidate) {
          checked++
          observations.push([readdirSync(home).some(name => name.startsWith('.seed-')),
            existsSync(join(checkout, file.path))])
          if (change === 'key' && closed()) return candidate === hash('new inputs')
          return !(change === 'approval' && closed())
        },
        nowMs() {
          if (!closed()) return 1
          return change === 'timeout' ? 100 : change === 'clock' ? NaN : 1
        },
      })
      assert.deepEqual(result, { cold: change === 'timeout' ? 'timeout' : 'invalid' })
      assert.deepEqual(observations, phase === 'initial' ? [[false, false]] : [[false, false], [true, false]])
      untouched()
    }
  }
})

test('bounded restore compares 307 independently classified manifests against actual checkout files', t => {
  const { files, checkout, home, record } = fixture(t)
  const valid = [file, last, bound, { ...file, path: '__proto__' }, { ...file, path: 'another' }]
  const invalid = [
    { ...file, path: 'mine' }, { ...file, path: 'deps/mine' }, { ...file, path: 'own' },
    { ...file, path: 'mine/x' }, { ...file, path: 'missing' }, { ...file, path: '../escape' },
    { ...file, path: 'deps//lib' }, { ...file, path: './deps/lib' }, { ...file, path: '/outside' },
    { ...file, kind: 'device' }, { ...file, kind: 'link' }, { ...file, digest: hash('damaged') },
  ]
  for (const path of ['__proto__', 'another', 'mine', 'deps/mine', 'own']) writeFileSync(join(files, path), 'ready')
  mkdirSync(join(checkout, 'own'))
  const all = [...valid, ...invalid]
  const rows = [[], ...all.map(a => [a]), ...all.flatMap(a => all.map(b => [a, b]))]
  let accepted = 0
  for (const row of rows) {
    const allowed = row.every(entry => valid.includes(entry)) && new Set(row).size === row.length
    const result = restoreSeed(record(row), gate)
    assert.deepEqual(result, allowed ? { skipped: row.includes(bound) ? [bound.path] : [] } : { cold: 'invalid' },
      JSON.stringify(row))
    const copied = allowed ? row.filter(entry => entry !== bound) : []
    const expected = ['deps', 'deps/mine', 'mine', 'own', ...copied.map(entry => entry.path)]
    assert.deepEqual(readdirSync(checkout, { recursive: true }).sort(), expected.sort())
    assert.equal(readFileSync(join(checkout, 'mine'), 'utf8'), 'local')
    assert.equal(readFileSync(join(checkout, 'deps/mine'), 'utf8'), 'local dependency')
    for (const entry of copied) {
      const path = join(checkout, entry.path)
      assert.equal(readFileSync(path, 'utf8'), entry === last ? 'also ready' : 'ready')
      unlinkSync(path)
    }
    if (allowed) accepted++
  }
  assert.deepEqual([rows.length, accepted], [307, 26])
  assert.deepEqual(readdirSync(home).sort(), ['X', 'Y', 'cache'])
})

test('a late collision cannot overwrite a checkout file or leave a partial installation', t => {
  const { checkout, request, untouched } = fixture(t)
  const collision = join(checkout, last.path)
  let calls = 0
  const reply = restoreSeed(request, {
    ...gate,
    approved() {
      if (++calls === 2) writeFileSync(collision, 'late edit')
      return true
    },
  })
  assert.deepEqual(reply, { cold: 'invalid' })
  assert.equal(readFileSync(collision, 'utf8'), 'late edit')
  unlinkSync(collision)
  untouched()
})

test('a replaced checkout cannot inherit the old authorization', t => {
  const { checkout, home, request, untouched } = fixture(t)
  const moved = join(home, 'parked')
  const result = restoreSeed(request, {
    ...gate,
    approved() {
      if (readdirSync(home).some(name => name.startsWith('.seed-'))) {
        renameSync(checkout, moved)
        mkdirSync(join(checkout, 'deps'), { recursive: true })
      }
      return true
    },
  })
  assert.deepEqual(result, { cold: 'invalid' })
  assert.deepEqual(readdirSync(checkout), ['deps'])
  rmdirSync(join(checkout, 'deps'))
  renameSync(moved, checkout)
  untouched()
})

test('a failed second rename rolls back the first verified file', t => {
  const { request, checkout, untouched } = fixture(t)
  const move = fs.renameSync
  let installedFirst = false
  const intercept = t.mock.method(fs, 'renameSync', (from: fs.PathLike, to: fs.PathLike) => {
    if (to === join(checkout, last.path)) {
      installedFirst = readFileSync(join(checkout, file.path), 'utf8') === 'ready'
      throw new Error('simulated volume fault')
    }
    move(from, to)
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  } finally {
    intercept.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(installedFirst, true)
  untouched()
  assert.deepEqual(restoreSeed(request, gate), { skipped: [bound.path] })
})

test('an interrupted staging cleanup cannot report cold with files already installed', t => {
  const { request, home, checkout, untouched } = fixture(t)
  const remove = fs.rmSync
  let interrupted = false
  const intercept = t.mock.method(fs, 'rmSync', (path: fs.PathLike, options?: fs.RmOptions) => {
    if (!interrupted && String(path).startsWith(join(home, '.seed-'))) {
      interrupted = true
      throw new Error('first cleanup call failed')
    }
    remove(path, options)
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(restoreSeed(request, gate), { cold: 'invalid' })
  } finally {
    intercept.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(interrupted, true)
  assert.equal(existsSync(join(checkout, file.path)), false)
  untouched()
})

test('the prepared manifest carries nested binary outputs through publication and a later cache hit', async t => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'seed-consumer-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'seed')
  mkdirSync(root)
  const setup = {
    project: 'game', revision: 'A', recipeDigest: 'install', toolchain: 'node abi 137',
    platform: 'linux', arch: 'x64', envDigest: 'e1', lockDigests: [{ name: 'lock', digest: 'X' }], deadlineMs: 100,
  }
  const binary = Buffer.alloc(150_000, 0xff)
  binary[64 * 1024] = 0
  let builds = 0
  const cache = {
    ...gate,
    read(key: string) {
      const dir = join(root, key)
      if (!existsSync(dir)) return null
      return {
        manifest: readFileSync(join(dir, 'manifest.json'), 'utf8'),
        manifestDigest: readFileSync(join(dir, 'manifest.sha256'), 'utf8'),
      }
    },
    build(key: string, deadlineMs: number) {
      return publishSeed({ root, key, deadlineMs }, {
        ...gate,
        admit: () => ({ current: () => true, drained: () => true, release() {} }),
        setup(work) {
          builds++
          mkdirSync(join(work, 'lib/bin'), { recursive: true })
          writeFileSync(join(work, 'lib/bin/mod'), binary)
          writeFileSync(join(work, 'lib/extra'), 'also ready')
          return [
            { path: 'lib/bin/mod', kind: 'file', digest: hash(binary) },
            { path: 'lib/extra', kind: 'file', digest: hash('also ready') },
            { path: 'build/local', kind: 'bound' },
          ]
        },
      })
    },
  }
  for (const source of ['built', 'hit']) {
    const checkout = join(home, source)
    mkdirSync(checkout)
    const ready = await prepareSeed(setup, cache)
    assert.ok('key' in ready)
    assert.equal(ready.source, source)
    assert.deepEqual(restoreSeed({ root, checkout, ...ready, deadlineMs: setup.deadlineMs }, gate),
      { skipped: ['build/local'] })
    assert.deepEqual(readFileSync(join(checkout, 'lib/bin/mod')), binary)
    assert.equal(readFileSync(join(checkout, 'lib/extra'), 'utf8'), 'also ready')
    writeFileSync(join(checkout, 'lib/bin/mod'), 'edited')
  }
  assert.equal(builds, 1)
})

test('invalid file and folder combinations cannot add any output', t => {
  const { record, untouched } = fixture(t)
  for (const combination of [
    [file, { path: 'deps', kind: 'bound' }], [{ path: 'last/sub', kind: 'bound' }, last],
    [file, { ...file, path: 'C:dep' }], [file, { ...file, path: 'deps\\lib' }],
    [file, { ...file, path: '.git/config' }], [file, { ...file, path: 'a/../last' }],
    [file, null], [file, { kind: 'bound', path: '../escape' }], null, {},
  ]) {
    assert.deepEqual(restoreSeed(record(combination), gate), { cold: 'invalid' })
    untouched()
  }
})

test('failure of both installation and rollback must surface an interrupted checkout to BO-26', t => {
  const { checkout, request } = fixture(t)
  const move = fs.renameSync
  const intercept = t.mock.method(fs, 'renameSync', (from: fs.PathLike, to: fs.PathLike) => {
    if (to === join(checkout, last.path) || from === join(checkout, file.path)) {
      throw new Error('volume unavailable')
    }
    move(from, to)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => restoreSeed(request, gate), /interrupted checkout/)
  } finally {
    intercept.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(join(checkout, file.path), 'utf8'), 'ready')
  assert.equal(existsSync(join(checkout, last.path)), false)
})
