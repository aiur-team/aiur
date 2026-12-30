import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { checkConsumers, waitForInstall } from '../scripts/packages/installs.mts'

test('named handoffs keep the same archive across selections and masks while --all batches compilation', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur pack-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const scripts = join(root, 'scripts/packages')
  mkdirSync(scripts, { recursive: true })
  mkdirSync(join(root, 'scripts/api-docs'))
  for (const file of ['pack.mts', 'index.mts', 'consumer-types.mts', 'installs.mts', '../api-docs.mts'])
    copyFileSync(join(import.meta.dirname, '../scripts/packages', file), join(scripts, file))
  // Keep the real CLI, inventory and npm. Simulate a compiler whose declaration reflects its input set.
  writeFileSync(join(root, 'scripts/api-docs/inspect.mts'), 'export const ts = {}, inspect = null, compilerVersion = "fixture"')
  writeFileSync(join(scripts, 'compile.mts'), `
    export function compile(owners, selected) {
      const names = selected.map(owner => owner.slug).join(',')
      return new Map(selected.flatMap(({ slug }) => [
        [slug + '/dist/id.js', 'export const id = 1'],
        [slug + '/dist/id.d.ts', 'export type Inputs = ' + JSON.stringify(names)],
      ]))
    }
  `)
  for (const file of ['LICENSE', 'NOTICE']) writeFileSync(join(root, file), file, { mode: 0o600 })
  const version = '0.0.0-local'
  function owner(name, dependencies = {}) {
    const dir = join(root, 'components', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'id.ts'), 'export const id = 1')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: '@aiur/' + name, version, private: true, license: 'Apache-2.0', type: 'module', dependencies,
      files: ['dist/id.js', 'dist/id.d.ts', 'NOTICE'],
      exports: { './id': { types: './dist/id.d.ts', import: './dist/id.js' } },
    }))
  }
  owner('core')
  owner('widget', { '@aiur/core': version })
  owner('other')
  function pack(mask, ...names) {
    const dir = mkdtempSync(join(root, 'output-'))
    const previous = process.umask(mask)
    try {
      const log = execFileSync(process.execPath, ['scripts/packages/pack.mts', dir, ...names], {
        cwd: root, env: { HOME: root, TMPDIR: root }, encoding: 'utf8', stdio: 'pipe', timeout: 60_000,
      })
      const file = join(dir, 'aiur-core-0.0.0-local.tgz')
      const bytes = readFileSync(file)
      const digest = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
      assert.ok(log.includes(file + ' ' + bytes.length + ' ' + digest))
      return { dir, file, bytes, digest }
    } finally { process.umask(previous) }
  }
  const first = pack(0o022, 'core')
  const next = pack(0o077, 'other', 'widget')
  assert.deepEqual(readdirSync(next.dir).sort(), ['core', 'other', 'widget'].map(slug => 'aiur-' + slug + '-0.0.0-local.tgz'))
  assert.equal(next.digest, first.digest)
  assert.notEqual(pack(0o022, '--all').digest, first.digest)
  assert.equal(statSync(join(root, 'NOTICE')).mode & 0o777, 0o600)
  owner('widget', { '@aiur/core': '0.0.1' })
  assert.throws(() => pack(0o022, 'widget'), /Unknown dependency @aiur\/core/)
  assert.deepEqual(readFileSync(first.file), first.bytes)
})

test('an offline override cannot hide a missing, ambiguous or incompatible local dependency', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur archive-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  copyFileSync(join(import.meta.dirname, '../scripts/packages/isolated.mts'), join(root, 'isolated.mts'))
  writeFileSync(join(root, 'pack.mts'), 'export const npm = null, npmAsync = null')
  const { alternate } = await import(pathToFileURL(join(root, 'isolated.mts')).href)
  const bundle = (slug, version, dependencies) => ({ owner: {
    slug, manifest: { name: '@aiur/' + slug, version, dependencies },
  } })
  const viewer = bundle('viewer', '1', { '@aiur/source': '2' })
  const source = bundle('source', '2')
  for (const manager of ['pnpm', 'yarn']) {
    const attempt = (...deps) => alternate(root, manager, root, [viewer, ...deps])
    assert.throws(() => attempt(), /Missing exact local dependency @aiur\/source/)
    assert.throws(() => attempt(bundle('source', '1')), /Missing exact local dependency @aiur\/source/)
    assert.throws(() => attempt(source, source), /Ambiguous local package/)
  }
  assert.deepEqual(readdirSync(root).sort(), ['isolated.mts', 'pack.mts'])
})

test('a child that handles termination and exits zero still fails after close', async () => {
  for (const interrupt of ['signal', 'abort']) {
    const stop = new AbortController()
    const run = promisify(execFile)(process.execPath, ['-e', `
      process.once('SIGTERM', () => setTimeout(() => process.exit(0), 50))
      setTimeout(() => process.exit(2), 5000)
      process.stdout.write('ready')
    `], { signal: stop.signal })
    let closed = false
    run.child.once('close', () => { closed = true })
    run.child.stdout.once('data', () => interrupt === 'signal' ? run.child.kill() : stop.abort())
    await assert.rejects(waitForInstall(run), interrupt === 'signal' ? /terminated/ : { name: 'AbortError' })
    assert.equal(closed, true, 'wait before removing the private directory')
    assert.equal(run.child.exitCode, 0)
  }
})

test('a later install may finish first, but its checks and compiler inputs stay in order', async () => {
  const first = Promise.withResolvers()
  const starts = [], checks = []
  const pending = checkConsumers(['a', 'b', 'c'], async name => {
    starts.push(name)
    if (name === 'a') await first.promise
    return 'project-' + name
  }, (name, dir) => checks.push([name, dir]), 2)
  await new Promise(resolve => setImmediate(resolve))
  const outstanding = starts.slice(), checked = checks.slice()
  first.resolve()
  await pending
  assert.deepEqual(outstanding, ['a', 'b'])
  assert.deepEqual(checked, [])
  assert.deepEqual(starts, ['a', 'b', 'c'])
  assert.deepEqual(checks, [['a', 'project-a'], ['b', 'project-b'], ['c', 'project-c']])
})

test('wait for the other active child before cleanup, even if starting one install throws', async () => {
  const seen = [], failed = new Error('no archive')
  await assert.rejects(async () => {
    try {
      await checkConsumers(['missing', 'active', 'next'], name => {
        seen.push(name)
        if (name === 'missing') throw failed
        return new Promise(resolve => setImmediate(() => {
          seen.push('closed')
          resolve('project-' + name)
        }))
      }, () => assert.fail('unverified install'), 2)
    } finally { seen.push('cleanup') }
  }, error => error === failed)
  assert.deepEqual(seen, ['missing', 'active', 'closed', 'cleanup'])
})

test('one processor stays serial and a failed install or check stops the next project', async () => {
  for (const failure of ['install', 'check']) {
    const seen = []
    await assert.rejects(checkConsumers(['a', 'b', 'c'], async name => {
      seen.push('start ' + name)
      if (name === 'b' && failure === 'install') throw new Error('missing archive')
      return 'project-' + name
    }, (name, dir) => {
      if (name === 'b') throw new Error('wrong files')
      seen.push(dir)
    }, 1), failure === 'install' ? /missing archive/ : /wrong files/)
    assert.deepEqual(seen, ['start a', 'project-a', 'start b'])
  }
})

test('a large host never starts more than three installs and all projects keep their own path', async () => {
  const rows = ['a', 'b', 'c', 'd', 'e']
  for (const cores of [1, 2, 3, 64]) {
    let peak = 0, active = 0
    const seen = []
    await checkConsumers(rows, async id => {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return 'private-' + id
    }, (id, path) => seen.push([id, path]), cores)
    assert.equal(peak, cores === 64 ? 3 : cores)
    assert.deepEqual(seen, rows.map(id => [id, 'private-' + id]))
  }
})

test('empty selection runs nothing and invalid capacity cannot skip a selected package', async () => {
  await checkConsumers([], assert.fail, assert.fail)
  for (const invalid of [0, -1, NaN, 1.5]) {
    await assert.rejects(checkConsumers(['only'], assert.fail, assert.fail, invalid), /processor count/)
  }
})

test('a rejected child does not let a faster successful sibling report a verified batch', async () => {
  const closed = [], checked = []
  await assert.rejects(checkConsumers(['ok', 'fail', 'slow', 'next'], async name => {
    if (name === 'slow') await new Promise(resolve => setImmediate(resolve))
    closed.push(name)
    if (name === 'fail') throw new Error('not installed')
    return name
  }, name => checked.push(name), 3), /not installed/)
  assert.deepEqual(closed, ['ok', 'fail', 'slow'])
  assert.deepEqual(checked, [])
})
