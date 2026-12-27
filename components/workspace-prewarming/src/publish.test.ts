import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { prepareSeed } from './seed.ts'
import { publishSeed } from './publish.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const key = hash('build for A')
const other = hash('build for B')
const entries = [
  { path: 'deps/dep', kind: 'file', digest: hash('ready') },
  { path: 'out', kind: 'bound' },
] as const

function fixture(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'seed-publication-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'cache')
  mkdirSync(root)
  const events: string[] = []
  const grant = {
    current: () => true,
    drained() { events.push('drained'); return true },
    release() { events.push('released') },
  }
  const host = {
    approved: () => true,
    nowMs: () => 1,
    admit() { events.push('admitted'); return grant },
    setup(work: string) {
      events.push('setup')
      mkdirSync(join(work, 'deps'))
      writeFileSync(join(work, 'deps/dep'), 'ready')
      writeFileSync(join(work, 'private'), 'local only')
      return entries
    },
  }
  return { home, root, request: { root, key, deadlineMs: 100 }, events, grant, host }
}

test('the approved setup publishes only declared bytes and a checked receipt for prepareSeed', async t => {
  const { root, request, host, events } = fixture(t)
  const setup = {
    project: 'game', revision: 'A', recipeDigest: 'install', toolchain: 'node abi 137',
    platform: 'linux', arch: 'x64', envDigest: 'e1', lockDigests: [{ name: 'lock', digest: 'X' }],
    deadlineMs: request.deadlineMs,
  }
  const receipt = await prepareSeed(setup, {
    ...host, read: () => null,
    build: (key, deadlineMs) => publishSeed({ root, key, deadlineMs }, host),
  })
  assert.ok('key' in receipt)
  const dir = join(root, receipt.key)
  assert.deepEqual(readdirSync(root), [receipt.key])
  const manifest = readFileSync(join(dir, 'manifest.json'), 'utf8')
  assert.deepEqual(JSON.parse(manifest), { key: receipt.key, entries })
  assert.equal(readFileSync(join(dir, 'manifest.sha256'), 'utf8'), hash(manifest))
  assert.deepEqual(receipt, { key: receipt.key, manifestDigest: hash(manifest), source: 'built' })
  assert.deepEqual(readdirSync(join(dir, 'files')), ['deps'])
  assert.equal(readFileSync(join(dir, 'files/deps/dep'), 'utf8'), 'ready')
  assert.deepEqual(events, ['admitted', 'setup', 'drained', 'released'])

  // A delayed builder can arrive after its initial miss and after the other builder published.
  assert.deepEqual(await publishSeed({ ...request, key: receipt.key }, host), { manifest, manifestDigest: hash(manifest) })
  assert.equal(events.length, 4)
})

test('an interrupted setup publishes nothing and allows a retry after the host confirms exit', async t => {
  const { request, root, host, events } = fixture(t)
  const failed = await publishSeed(request, {
    ...host,
    setup(work) {
      host.setup(work)
      throw new Error('interrupted')
    },
  })
  assert.deepEqual(failed, { cold: 'invalid' })
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(events, ['admitted', 'setup', 'drained', 'released'])
  assert.ok('manifest' in await publishSeed(request, host))
  assert.deepEqual(readdirSync(root), [key])
})

test('a same-key waiter cannot observe or interrupt a builder even at its own deadline',
  { timeout: 5000 }, async t => {
    const { request, root, host, events } = fixture(t)
    const began = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    const first = publishSeed(request, {
      ...host,
      async setup(work) {
        host.setup(work)
        began.resolve()
        await finish.promise
        return entries
      },
    })
    await began.promise
    assert.deepEqual(await publishSeed(request, host), { cold: 'busy' })
    assert.deepEqual(await publishSeed({ ...request, deadlineMs: 1 }, host), { cold: 'timeout' })
    assert.deepEqual(await publishSeed(request, host), { cold: 'busy' })
    assert.deepEqual(events, ['admitted', 'setup'])
    assert.equal(existsSync(join(root, key)), false)
    finish.resolve()
    assert.ok('manifest' in await first)
    assert.deepEqual(readdirSync(root), [key])
    assert.deepEqual(events, ['admitted', 'setup', 'drained', 'released'])
  })

test('interrupting the winner with a complete staging directory leaves no hit', async t => {
  const { request, root, host, grant, events } = fixture(t)
  let interrupted = false
  let waiter: ReturnType<typeof publishSeed> | undefined
  const result = await publishSeed(request, {
    ...host,
    admit: () => ({
      ...grant,
      current() {
        if (!existsSync(join(root, '.' + key + '.build/ready/manifest.sha256'))) return true
        interrupted = true
        waiter = publishSeed(request, host)
        throw new Error('builder interrupted just before rename')
      },
    }),
  })
  assert.equal(interrupted, true)
  assert.deepEqual(await waiter, { cold: 'busy' })
  assert.deepEqual(result, { cold: 'invalid' })
  assert.deepEqual(events, ['setup', 'drained', 'released'])
  assert.deepEqual(readdirSync(root), [])
})

test('host admission includes workers, other keys and remaining disk before setup', async t => {
  const { request, root, host, grant } = fixture(t)
  const began = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  let memoryGiB = 31 - 16 // another worker already admitted
  let diskGiB = 4
  let builds = 0
  const offers: string[] = []
  const local = {
    ...host,
    admit(key: string) {
      offers.push(key)
      if (memoryGiB < 16 || diskGiB < 4) return null
      memoryGiB -= 16
      return {
        ...grant,
        current: () => diskGiB >= 4,
        release: () => { memoryGiB += 16 },
      }
    },
    async setup(work: string) {
      builds++
      began.resolve()
      await finish.promise
      return host.setup(work)
    },
  }
  const next = { ...request, key: other }
  assert.deepEqual(await publishSeed(request, local), { cold: 'busy' })
  memoryGiB += 16
  diskGiB = 3
  assert.deepEqual(await publishSeed(request, local), { cold: 'busy' })
  assert.equal(builds, 0)
  assert.deepEqual(readdirSync(root), [])
  diskGiB = 4
  const first = publishSeed(request, local)
  await began.promise
  assert.deepEqual(await publishSeed(next, local), { cold: 'busy' })
  assert.equal(builds, 1)
  assert.equal(memoryGiB, 15)
  assert.equal(existsSync(join(root, other)), false)
  diskGiB = 3
  finish.resolve()
  assert.deepEqual(await first, { cold: 'busy' })
  assert.deepEqual(readdirSync(root), [])
  diskGiB = 4
  assert.ok('manifest' in await publishSeed(next, local))
  assert.equal(memoryGiB, 31)
  assert.deepEqual(readdirSync(root), [other])
  assert.deepEqual(offers, [key, key, key, other, other])
})

test('a helper outliving a failed launcher keeps the lock and slot until the host confirms exit', async t => {
  const { request, host, grant, events } = fixture(t)
  const began = Promise.withResolvers<void>()
  const exit = Promise.withResolvers<boolean>()
  const first = publishSeed(request, {
    ...host,
    setup(work) {
      host.setup(work)
      throw new Error('launcher exited')
    },
    admit: () => ({
      ...grant,
      drained() { began.resolve(); return exit.promise },
    }),
  })
  await began.promise
  assert.deepEqual(await publishSeed(request, host), { cold: 'busy' })
  assert.deepEqual(events, ['setup'])
  exit.resolve(true)
  assert.deepEqual(await first, { cold: 'invalid' })
  assert.deepEqual(events, ['setup', 'released'])
  assert.ok('manifest' in await publishSeed(request, host))
})

test('absent helper proof never releases capacity or clears an old lock', async t => {
  for (const drained of [() => false, () => { throw new Error('unknown') }]) {
    const { request, root, host, grant, events } = fixture(t)
    assert.deepEqual(await publishSeed(request, { ...host, admit: () => ({ ...grant, drained }) }), { cold: 'invalid' })
    assert.deepEqual(await publishSeed(request, host), { cold: 'busy' })
    assert.equal(existsSync(join(root, key)), false)
    assert.deepEqual(events, ['setup'])
  }
})

test('approval, input identity, time and the grant must all hold before setup and publication', async t => {
  for (const when of ['start', 'after admission', 'after setup', 'at rename']) {
    for (const change of ['approval', 'inputs', 'time', 'grant']) {
      const { request, root, host, grant, events } = fixture(t)
      let phase = 'start'
      function closed(reason: string) {
        if (existsSync(join(root, '.' + key + '.build/ready/manifest.json'))) phase = 'at rename'
        return phase === when && reason === change
      }
      if (when === 'start' && change === 'grant') continue // no slot requested yet
      const result = await publishSeed(request, {
        ...host,
        approved: candidate => !closed('approval') && candidate === (closed('inputs') ? other : key),
        nowMs: () => closed('time') ? 100 : 1,
        admit() {
          phase = 'after admission'
          return { ...grant, current: () => !closed('grant') }
        },
        setup(work) {
          phase = 'after setup'
          return host.setup(work)
        },
      })
      const reason = change === 'grant' ? 'busy' : change === 'time' ? 'timeout' : 'invalid'
      assert.deepEqual([result, readdirSync(root)], [{ cold: reason }, []], change + ' ' + when)
      assert.equal(events.includes('setup'), ['after setup', 'at rename'].includes(when))
      assert.equal(events.includes('released'), when !== 'start')
    }
  }
})

test('unavailable admission, missing outputs and bad declarations never create a seed', async t => {
  const { root, request, host } = fixture(t)
  assert.deepEqual(await publishSeed(request, {
    ...host, admit: () => { throw new Error('ledger unavailable') },
  }), { cold: 'invalid' })
  const [file, bound] = entries
  const attempts: unknown[] = [
    null, {}, [null], [{ ...file, digest: hash('other') }], [{ ...file, path: 'missing' }],
    [{ ...file, kind: 'link' }], [bound, bound], [file, file], [file, { ...bound, path: 'deps' }],
    [file, { ...bound, path: file.path + '/sub' }],
  ]
  for (const path of ['', '.', '..', '/outside', 'a/../../sibling', 'a//b', 'a/b/', '.git/hooks/setup',
    'a\\b', 'C:out', 'last\0', '\ud800']) attempts.push([{ ...bound, path }])
  for (const result of attempts) {
    const actual = await publishSeed(request, {
      ...host,
      setup(work) {
        host.setup(work)
        return result as typeof entries
      },
    })
    assert.deepEqual([actual, readdirSync(root)], [{ cold: 'invalid' }, []])
  }
})

test('links to matching bytes still disqualify a source file, parent or cache root', async t => {
  const { home, root, request, host } = fixture(t)
  const sibling = join(home, 'sibling')
  mkdirSync(sibling)
  writeFileSync(join(sibling, 'dep'), 'ready')
  const alias = join(home, 'alias')
  symlinkSync(root, alias, 'dir')
  assert.deepEqual(await publishSeed({ ...request, root: alias }, host), { cold: 'invalid' })
  for (const kind of ['link', 'parent', 'hardlink', 'directory']) {
    const result = await publishSeed(request, {
      ...host,
      setup(work) {
        const deps = join(work, 'deps')
        const dest = join(deps, 'dep')
        if (kind === 'parent') symlinkSync(sibling, deps, 'dir')
        else mkdirSync(deps)
        if (kind === 'link') symlinkSync(join(sibling, 'dep'), dest)
        if (kind === 'hardlink') linkSync(join(sibling, 'dep'), dest)
        if (kind === 'directory') mkdirSync(dest)
        return entries
      },
    })
    assert.deepEqual([result, readdirSync(root)], [{ cold: 'invalid' }, []], kind)
    assert.equal(readFileSync(join(sibling, 'dep'), 'utf8'), 'ready')
    assert.equal(statSync(join(sibling, 'dep')).nlink, 1)
  }
})

test('a malformed key or deadline stops before authority, admission or file access', async t => {
  const { root, request, host, events } = fixture(t)
  for (const bad of [{ key: '../escape' }, { key: 'x' }, { deadlineMs: -1 }, { deadlineMs: Infinity }]) {
    assert.deepEqual(await publishSeed({ ...request, ...bad }, {
      ...host, approved: () => { events.push('checked'); return true },
    }), { cold: 'invalid' })
  }
  assert.deepEqual([events, readdirSync(root)], [[], []])
})

test('a damaged generation is never reused, replaced or repaired by a builder', async t => {
  for (const name of ['files/deps/dep', 'manifest.json', 'manifest.sha256']) {
    const { request, root, host, events } = fixture(t)
    assert.ok('manifest' in await publishSeed(request, host))
    const file = join(root, key, name)
    writeFileSync(file, 'damaged')
    assert.deepEqual(await publishSeed(request, host), { cold: 'invalid' })
    assert.equal(readFileSync(file, 'utf8'), 'damaged')
    assert.equal(events.length, 4)
  }
})

test('a replaced build directory cannot authorize setup or cleanup of the replacement', async t => {
  const { request, root, home, host, grant, events } = fixture(t)
  const lock = join(root, '.' + key + '.build')
  const reply = await publishSeed(request, {
    ...host,
    admit() {
      renameSync(lock, join(home, 'moved'))
      mkdirSync(lock)
      writeFileSync(join(lock, 'owner'), 'another builder')
      return grant
    },
  })
  assert.deepEqual(reply, { cold: 'invalid' })
  assert.deepEqual(events, ['released'])
  assert.deepEqual(readdirSync(root), ['.' + key + '.build'])
  assert.equal(readFileSync(join(lock, 'owner'), 'utf8'), 'another builder')
})

test('a late reply cannot hide that publication already happened or trigger a second setup', async t => {
  const { root, request, host, grant, events } = fixture(t)
  let now = 1
  const reply = await publishSeed(request, {
    ...host,
    nowMs: () => now,
    admit: () => ({
      ...grant,
      async release() {
        grant.release()
        now = 100
      },
    }),
  })
  assert.deepEqual(reply, { cold: 'timeout' })
  assert.deepEqual(readdirSync(root), [key])
  assert.ok('manifest' in await publishSeed(request, host))
  assert.deepEqual(events, ['setup', 'drained', 'released'])
})

test('a malformed host grant cannot start setup', async t => {
  const { host, request, events, root } = fixture(t)
  const grant = { current: () => true } as ReturnType<typeof host.admit>
  assert.deepEqual(await publishSeed(request, { ...host, admit: () => grant }), { cold: 'invalid' })
  assert.deepEqual([events, readdirSync(root)], [[], []])
})
