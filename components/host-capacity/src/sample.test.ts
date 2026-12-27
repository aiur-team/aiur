import assert from 'node:assert/strict'
import { statfsSync } from 'node:fs'
import { availableParallelism, freemem, tmpdir, uptime } from 'node:os'
import test from 'node:test'
import { admit, type Amounts, type HostSample } from './admit.ts'
import { sampleHost, type SampleSource } from './sample.ts'

const GiB = 2 ** 30
const target = { checkout: '/checkout', cgroup: { root: '/group', leaf: '/group/worker' } }
const empty = { cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0 }
const host = { host: 'H', boot: 'b' }
const machine = { cpuMillis: 8000, memoryBytes: 12 * GiB, pids: 30, descriptors: 12 }

function fixture() {
  const files = new Map<string, string>()
  for (const path of ['/group', '/group/worker']) {
    files.set(path + '/cpu.max', 'max 100000\n')
    files.set(path + '/memory.max', 'max')
    files.set(path + '/memory.high', 'max')
    files.set(path + '/memory.current', String(GiB))
    files.set(path + '/pids.max', 'max')
  }
  files.set('/group/worker/cpuset.cpus.effective', '0-1,4,7-9\n')
  files.set('/group/worker/pids.max', '7')
  files.set('/group/worker/pids.current', '5')
  let nowMs = 100
  const source: SampleSource = {
    clock: () => ({ ...host, nowMs: nowMs++ }),
    machine: () => machine,
    read: path => files.get(path),
    statfs: path => ({ bavail: path === target.checkout ? 2n : 90n, bsize: BigInt(GiB) }),
  }
  return { files, source }
}

function fit(sample: HostSample | null, need: Partial<Amounts>, nowMs = 105) {
  return admit({ ...host, project: 'A', need: { ...empty, ...need }, kind: 'worker', count: 1 }, {
    ...host, sample, nowMs, maxAgeMs: 10, grants: [], protect: empty,
    ceilings: [{ name: 'slots', limit: 4, kind: 'worker' }],
  })
}

test('only an explicit identity from a valid disk reading can separate a budget', () => {
  const { source } = fixture()
  assert.equal(Object.hasOwn(sampleHost(target, source)!, 'diskPool'), false)
  const statfs = (diskPool: string, bavail = 2n) => () => ({ diskPool, bavail, bsize: BigInt(GiB) })
  for (const name of ['', ' ', 'left ', 'left\0', 'left\uD800']) {
    const measured = sampleHost(target, { ...source, statfs: statfs(name) })!
    assert.equal(measured.free.diskBytes, 2 * GiB)
    assert.equal(Object.hasOwn(measured, 'diskPool'), false)
  }
  for (const blocks of [-1n, BigInt(Number.MAX_SAFE_INTEGER)]) {
    const invalid = sampleHost(target, { ...source, statfs: statfs('left', blocks) })!
    assert.equal(invalid.free.diskBytes, null)
    assert.equal(Object.hasOwn(invalid, 'diskPool'), false)
  }
  const measured = sampleHost(target, { ...source, statfs: statfs('left') })!
  assert.equal(measured.diskPool, 'left')
  assert.equal(measured.free.diskBytes, 2 * GiB)
})

test('a three-process worker cannot use the host’s thirty places when the container has two', () => {
  const { source, files } = fixture()
  const sample = sampleHost(target, source)
  assert.equal(sample?.free.pids, 2)
  assert.deepEqual(fit(sample, { pids: 3 }).holds, [{ hold: 'pressure', resource: 'pids', left: 2, need: 3 }])
  files.delete('/group/worker/pids.max')
  const missing = sampleHost(target, source)
  assert.equal(missing?.free.pids, null)
  assert.deepEqual(fit(missing, { pids: 1 }).holds, [{ hold: 'unknown', resource: 'pids', reason: 'not measured' }])
  assert.equal(fit(missing, { memoryBytes: 1 }).admitted, 1)
})

test('an unlimited leaf never masks a tighter parent or low space on the checkout volume', () => {
  const { source, files } = fixture()
  files.set('/group/memory.max', String(2 * GiB))
  files.set('/group/cpu.max', '150050 100000')
  const sample = sampleHost(target, source)
  assert.deepEqual(sample?.free, { cpuMillis: 1500, memoryBytes: GiB, diskBytes: 2 * GiB, pids: 2 })
  assert.equal(sample?.takenMs, 100)
  assert.equal(sample?.ageMs, 1)
  assert.equal(sample?.checkout, '/checkout')
  assert.equal(fit(sample, { memoryBytes: 4 * GiB }).admitted, 0)
  files.set('/group/worker/memory.max', String(40 * GiB))
  assert.equal(sampleHost(target, source)?.free.memoryBytes, GiB)
})

test('disk pressure is local to the checkout and only a fresh reading can show recovery', () => {
  const { source } = fixture()
  let blocks = 3n
  source.statfs = path => ({ bavail: path === '/checkout' ? blocks : 90n, bsize: BigInt(GiB) })
  const need = { diskBytes: 4 * GiB }
  assert.equal(fit(sampleHost(target, source), need).admitted, 0)
  assert.equal(fit(sampleHost({ ...target, checkout: '/other' }, source), need).admitted, 1)
  blocks = 7n
  const reclaimed = sampleHost(target, source)
  assert.equal(fit(reclaimed, need, 115).holds[0].hold, 'unknown')
  assert.equal(fit(sampleHost(target, source), need, 115).admitted, 1)
  source.statfs = () => { throw Error('unmounted') }
  assert.equal(fit(sampleHost(target, source), need, 115).holds[0].hold, 'unknown')
})

test('launcher descriptor exhaustion is independent of process count and optional load signals', () => {
  const { source } = fixture()
  source.machine = () => ({ ...machine, descriptors: 0 })
  const reading = sampleHost(target, source)
  assert.equal(reading?.launcher, 'descriptor-exhaustion')
  assert.equal(reading?.free.pids, 2)
  source.machine = () => ({ ...machine, descriptors: null, cpuMillis: null })
  const partial = sampleHost({ ...target, cgroup: null }, source)
  assert.equal(partial?.launcher, 'unknown')
  assert.equal(fit(partial, { cpuMillis: 1 }).admitted, 0)
  assert.equal(fit(partial, { memoryBytes: 1 }).admitted, 1)
})

test('a mixed boot, backwards clock or unrelated cgroup cannot supply a sample', () => {
  const { source } = fixture()
  for (const after of [
    { ...host, nowMs: 101, boot: 'next' }, { ...host, nowMs: 99 },
    { ...host, nowMs: 100, host: 'other' }, { ...host, nowMs: NaN },
  ]) {
    let first = true
    source.clock = () => {
      if (!first) return after
      first = false
      return { ...host, nowMs: 100 }
    }
    assert.equal(sampleHost(target, source), null)
  }
  source.clock = () => ({ ...host, nowMs: 100 })
  for (const leaf of ['/group-two', '/other', '/group/../group', 'relative']) {
    assert.equal(sampleHost({ ...target, cgroup: { root: '/group', leaf } }, source), null)
  }
})

test('effective CPUs, high memory and every intervening parent limit the worker', () => {
  const { source, files } = fixture()
  const deeper = { ...target, cgroup: { root: '/group', leaf: '/group/worker/child' } }
  const dir = deeper.cgroup.leaf
  files.set(dir + '/cpuset.cpus.effective', '0-1,5')
  for (const file of ['cpu.max', 'memory.high', 'memory.max', 'pids.max']) {
    files.set(dir + '/' + file, file === 'cpu.max' ? 'max 100000' : 'max')
  }
  files.set('/group/worker/memory.high', String(GiB))
  assert.deepEqual(sampleHost(deeper, source)?.free,
    { cpuMillis: 3000, pids: 2, memoryBytes: 0, diskBytes: 2 * GiB })
  for (const line of ['2-1', '1,1', '0-4,3', 'x', '1.5', '']) {
    files.set(dir + '/cpuset.cpus.effective', line)
    assert.equal(sampleHost(deeper, source)?.free.cpuMillis, null)
  }
})

test('unknown, unlimited and finite parent process readings agree with an independent minimum', () => {
  const limits = [0, 1, 2, 3, 4, 'unlimited', null] as const
  const { source, files } = fixture()
  function set(path: string, value: typeof limits[number]) {
    files.set(path + '/pids.current', '2')
    if (value === null) files.delete(path + '/pids.max')
    else files.set(path + '/pids.max', value === 'unlimited' ? 'max' : String(value + 2))
  }
  for (const pids of limits) for (const parent of limits) for (const leaf of limits) {
    source.machine = () => ({ ...machine, pids })
    set('/group', parent)
    set('/group/worker', leaf)
    const all = [pids, parent, leaf]
    const finite = all.filter(n => typeof n === 'number')
    const expected = all.includes(null) ? null : finite.length ? Math.min(...finite) : 'unlimited'
    assert.equal(sampleHost(target, source)?.free.pids, expected)
  }
})

test('malformed, overflowing and unavailable readings cannot increase headroom', () => {
  const { source, files } = fixture()
  for (const value of ['-1', '1.5', 'bad', '', '0x10', '9007199254740992']) {
    files.set('/group/memory.max', value)
    files.set('/group/cpu.max', value + ' 100000')
    files.set('/group/worker/pids.current', value)
    source.statfs = () => ({ bsize: 4096n, bavail: 2n ** 60n })
    assert.deepEqual(sampleHost(target, source)?.free, { cpuMillis: null, memoryBytes: null, pids: null, diskBytes: null })
  }
  source.read = () => { throw Error('permission denied') }
  assert.equal(sampleHost(target, source)?.free.memoryBytes, null)
})

test('read the local checkout filesystem as an unprivileged user without writing any files', () => {
  const checkout = tmpdir()
  const sample = sampleHost({ checkout, cgroup: null }, {
    clock: () => ({ ...host, nowMs: Math.floor(uptime() * 1000) }),
    machine: () => ({ pids: null, descriptors: null, cpuMillis: availableParallelism() * 1000, memoryBytes: freemem() }),
  })
  const volume = statfsSync(checkout, { bigint: true })
  const disk = sample?.free.diskBytes
  assert.ok(typeof disk === 'number' && disk >= 0 && disk <= Number(volume.blocks * volume.bsize))
  assert.equal(sample?.free.pids, null)
})
