import assert from 'node:assert/strict'
import { statfsSync } from 'node:fs'
import { freemem, tmpdir } from 'node:os'
import test from 'node:test'
import { admit, type Amounts, type Ceiling, type HostGrant, type HostRequest, type HostSample, type HostState } from './admit.ts'

const GiB = 2 ** 30, MiB = 2 ** 20
const amounts = (more: Partial<Amounts> = {}): Amounts => ({ cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0, ...more })
const sample = (free: Partial<HostSample['free']> = {}, more: Partial<HostSample> = {}): HostSample =>
  ({ host: 'H', boot: 'b1', takenMs: 90, free: { cpuMillis: 'unlimited', memoryBytes: 'unlimited', diskBytes: 'unlimited', pids: 'unlimited', ...free }, used: [], ...more })
const slots = (limit: Ceiling['limit'], more: Partial<Ceiling> = {}): Ceiling => ({ name: 'worker slots', kind: 'worker', limit, ...more })
const builds = (limit: Ceiling['limit']): Ceiling => ({ name: 'build slots', kind: 'step', limit })
const grant = (id: string, more: Partial<HostGrant> = {}): HostGrant => ({ id, boot: 'b1', project: 'P', kind: 'worker', need: amounts(), ...more })
const host = (more: Partial<HostState> = {}): HostState =>
  ({ host: 'H', boot: 'b1', nowMs: 100, sample: sample(), grants: [], ceilings: [slots(4), builds(2)], protect: amounts(), maxAgeMs: 30, ...more })
const workers = (count: number, need: Partial<Amounts>, more: Partial<HostRequest> = {}) => ({ host: 'H', boot: 'b1', project: 'P', kind: 'worker', count, need: amounts(need), ...more }) as HostRequest
const step = (need: Partial<Amounts>, parent = 'S') => ({ host: 'H', boot: 'b1', project: 'P', kind: 'step', parent, need: amounts(need) }) as HostRequest
const four = { diskBytes: 4 * GiB }, disk7 = sample({ diskBytes: 7 * GiB })

test('disk headroom fits every placement that is consistent with what the host knows', () => {
  const options = ['a', 'b', undefined]
  // A checkout without a known budget can draw from both disks.
  const possible = (pool?: string) => pool ? [pool] : ['a', 'b']
  let cases = 0
  for (const target of options) for (const first of options) for (const second of options) {
    const grants = [grant('A', { diskPool: first, need: amounts({ diskBytes: 2 }) }), grant('B', { diskPool: second, need: amounts({ diskBytes: 3 }) })]
    for (const diskBytes of [0, 1, 2, 3, 4, 5, 6, 7, 8]) for (const used of [0, 1, 2]) {
      const available = sample({ diskBytes }, { diskPool: target, used: [{ grant: 'A', amounts: amounts({ diskBytes: used }) }] })
      const state = host({ grants, sample: available, protect: amounts({ diskBytes: 1 }) })
      const disks = possible(target)
      const fits = [2, 1, 0].find(count => possible(first).every(a => possible(second).every(b =>
        diskBytes >= 1 + count + (disks.includes(a) ? 2 - used : 0) + (disks.includes(b) ? 3 : 0))))
      assert.equal(admit(workers(2, { diskBytes: 1 }), state).admitted, fits ?? 0, JSON.stringify({ target, first, second, used, diskBytes }))
      cases++
    }
  }
  assert.equal(cases, 729)
})

test('separate disks do not lift global limits or grant an exception on partial evidence', () => {
  const need = amounts({ ...four, pids: 1, cpuMillis: 1000, memoryBytes: GiB })
  const old = grant('S', { need, diskPool: 'a' })
  const now = sample(need, { diskPool: 'b' })
  const state = host({ sample: now, grants: [old] })
  assert.deepEqual(admit(workers(1, need), state).holds.map(h => h.resource), ['cpuMillis', 'memoryBytes', 'pids'])
  assert.equal(admit(workers(1, four), { ...state, ceilings: [slots(1)] }).admitted, 0)
  assert.equal(admit(step(four), state).admitted, 1)
  assert.equal(admit(step(four), { ...state, ceilings: [builds(0)] }).admitted, 0)
  assert.equal(admit(workers(1, four), { ...state, protect: amounts({ diskBytes: 1 }) }).admitted, 0)
  assert.equal(admit(workers(1, four), { ...state, nowMs: 121 }).admitted, 0)
  assert.equal(admit(workers(1, four), { ...state, grants: [{ ...old, boot: 'b0' }] }).admitted, 0)
  for (const diskPool of ['', ' ', ' a', 'a\0', 'a\uD800', undefined, 1 as unknown as string]) {
    assert.equal(admit(workers(1, four), { ...state, grants: [{ ...old, diskPool }] }).admitted, 0)
    assert.equal(admit(workers(1, four), { ...state, sample: { ...now, diskPool } }).admitted, 0)
  }
})

test('four slots and 7 GiB of free disk admit one worker of 4 GiB, also when two ask', () => {
  assert.deepEqual(admit(workers(1, four), host({ sample: disk7 })), { admitted: 1, holds: [] })
  for (const count of [2, 4]) assert.deepEqual(admit(workers(count, four), host({ sample: disk7 })),
    { admitted: 1, holds: [{ hold: 'pressure', resource: 'diskBytes', left: 7 * GiB, need: 4 * GiB }] })
  // The same numbers for every resource, and the exact amount still fits.
  for (const name of ['cpuMillis', 'memoryBytes', 'diskBytes', 'pids'] as const) for (const [free, admitted] of [[3, 0], [4, 1], [7, 1], [8, 2], [0, 0]])
    assert.equal(admit(workers(2, { [name]: 4 }), host({ sample: sample({ [name]: free }) })).admitted, admitted, name + free)
})

test('a missing sample is unknown and zero slots are full', () => {
  assert.deepEqual(admit(workers(1, four), host({ sample: sample({ diskBytes: null }) })), { admitted: 0, holds: [{ hold: 'unknown', resource: 'diskBytes', reason: 'not measured' }] })
  assert.deepEqual(admit(workers(1, four), host({ sample: disk7, ceilings: [slots(0)] })), { admitted: 0, holds: [{ hold: 'full', resource: 'worker slots', open: 0, limit: 0 }] })
  // A resource that the work does not use can stay unmeasured.
  assert.equal(admit(workers(1, { pids: 1 }), host({ sample: sample({ diskBytes: null }) })).admitted, 1)
  for (const [state, reason] of [[{ sample: null }, 'no sample'], [{ sample: { ...disk7, boot: 'b0' } }, 'sample of another boot'], [{ sample: { ...disk7, host: 'G' } }, 'sample of another host'],
    [{ sample: { ...disk7, takenMs: 69 } }, 'sample too old'], [{ sample: { ...disk7, takenMs: 101 } }, 'sample age unknown'], [{ sample: { ...disk7, takenMs: NaN } }, 'sample age unknown'],
    [{ sample: disk7, nowMs: NaN }, 'sample age unknown'], [{ sample: disk7, maxAgeMs: NaN }, 'sample age unknown'], [{ sample: sample({ diskBytes: NaN }) }, 'not measured'], [{ sample: sample({ diskBytes: -1 }) }, 'not measured'],
    [{ sample: disk7, protect: amounts({ diskBytes: NaN }) }, 'protected amount not set']] as [Partial<HostState>, string][])
    assert.deepEqual(admit(workers(1, four), host(state)), { admitted: 0, holds: [{ hold: 'unknown', resource: 'diskBytes', reason }] }, reason)
  // The oldest reading that is still good.
  assert.equal(admit(workers(1, four), host({ sample: { ...disk7, takenMs: 70 } })).admitted, 1)
})

test('a pending grant is charged once: refused while the sample does not show it, admitted when it does', () => {
  const pending = grant('G', { project: 'Q', need: amounts({ memoryBytes: 6 * GiB }) }), ask = workers(1, { memoryBytes: 4 * GiB })
  const free = { memoryBytes: 9 * GiB }, used = [{ grant: 'G', amounts: amounts({ memoryBytes: 6 * GiB }) }]
  const excluded = admit(ask, host({ grants: [pending], sample: sample(free) }))
  assert.deepEqual(excluded, { admitted: 0, holds: [{ hold: 'pressure', resource: 'memoryBytes', left: 3 * GiB, need: 4 * GiB }] })
  assert.deepEqual(admit(ask, host({ grants: [pending], sample: sample(free, { used }) })), { admitted: 1, holds: [] })
  // Half of it is visible. The other half stays promised.
  const half = [{ grant: 'G', amounts: amounts({ memoryBytes: 3 * GiB }) }]
  assert.deepEqual(admit(workers(2, { memoryBytes: 4 * GiB }), host({ grants: [pending], sample: sample(free, { used: half }) })).holds, [{ hold: 'pressure', resource: 'memoryBytes', left: 6 * GiB, need: 4 * GiB }])
  // More use than granted gives nothing back to others.
  const over = [{ grant: 'G', amounts: amounts({ memoryBytes: 8 * GiB }) }]
  assert.equal(admit(workers(3, { memoryBytes: 4 * GiB }), host({ grants: [pending], sample: sample(free, { used: over }) })).admitted, 2)
  // Without a clear line for this grant of this boot, the whole amount stays promised.
  for (const unclear of [[...used, ...used], [{ grant: 'other', amounts: used[0].amounts }], [{ grant: 'G', amounts: amounts({ memoryBytes: NaN }) }], [{ grant: 'G', amounts: amounts({ memoryBytes: -1 }) }]])
    assert.deepEqual(admit(ask, host({ grants: [pending], sample: sample(free, { used: unclear }) })), excluded)
  assert.deepEqual(admit(ask, host({ grants: [{ ...pending, boot: 'b0' }], sample: sample(free, { used }) })), excluded)
})

test('7 GiB free, 1 protected and 4 promised hold the next 4 GiB test and let a 256 MiB scan pass', () => {
  const session = grant('S'), first = grant('T', { kind: 'step', need: amounts({ memoryBytes: 4 * GiB }) })
  const state = host({ sample: sample({ memoryBytes: 7 * GiB }), protect: amounts({ memoryBytes: GiB }), grants: [session, first], ceilings: [slots(1), builds(2)] })
  assert.deepEqual(admit(step({ memoryBytes: 4 * GiB }), state), { admitted: 0, holds: [{ hold: 'pressure', resource: 'memoryBytes', left: 2 * GiB, need: 4 * GiB }] })
  // The only worker slot is taken by the session itself. A step inside it needs none.
  assert.deepEqual(admit(step({ memoryBytes: 256 * MiB }), state), { admitted: 1, holds: [] })
  assert.deepEqual(admit(workers(1, { memoryBytes: 256 * MiB }), state).holds, [{ hold: 'full', resource: 'worker slots', open: 1, limit: 1 }])
  // No build slot stops a build, but not another session that reviews.
  const noBuilds = { ...state, ceilings: [slots(2), builds(1)] }
  assert.deepEqual(admit(step({ memoryBytes: 256 * MiB }), noBuilds).holds, [{ hold: 'full', resource: 'build slots', open: 1, limit: 1 }])
  assert.equal(admit(workers(1, { memoryBytes: 256 * MiB }), noBuilds).admitted, 1)
})

test('the use of a step belongs to the step, because counting it in its session too gives away what the session may still take', () => {
  // The session may take 2 GiB and uses 1. Its step may take 4 and uses all of it. 3 GiB are free, and 1 of them is still promised.
  const grants = [grant('S', { need: amounts({ memoryBytes: 2 * GiB }) }), grant('T', { kind: 'step', need: amounts({ memoryBytes: 4 * GiB }) })]
  const fits = (session: number) => admit(workers(9, { memoryBytes: GiB }), host({ grants, ceilings: [slots('unlimited')], sample: sample({ memoryBytes: 3 * GiB },
    { used: [{ grant: 'S', amounts: amounts({ memoryBytes: session * GiB }) }, { grant: 'T', amounts: amounts({ memoryBytes: 4 * GiB }) }] }) })).admitted
  assert.equal(fits(1), 2)
  // The whole tree of the session shows 5. A sampler that reports this breaks the contract, and one worker too many fits.
  assert.equal(fits(5), 3)
})

test('a step needs the open session of its own project and boot', () => {
  const ask = step({ memoryBytes: 1 }), conflict = { admitted: 0, holds: [{ hold: 'conflict', resource: 'parent' }] }
  assert.equal(admit(ask, host({ grants: [grant('S')] })).admitted, 1)
  for (const grants of [[], [grant('R')], [grant('S', { project: 'Q' })], [grant('S', { boot: 'b0' })], [grant('S', { kind: 'step' })], [grant('S'), grant('S')]])
    assert.deepEqual(admit(ask, host({ grants })), conflict)
})

test('the ceiling of the host and of the project both count, and a missing one is not unlimited', () => {
  const grants = [grant('1'), grant('2', { project: 'Q' }), grant('3', { project: 'Q', boot: 'b0' }), grant('4', { kind: 'step' })]
  const own = slots(2, { name: 'slots of P', project: 'P' }), foreign = slots(0, { name: 'slots of Q', project: 'Q' })
  // A grant of the earlier boot keeps its place until somebody closes it.
  assert.deepEqual(admit(workers(9, { pids: 1 }), host({ grants })), { admitted: 1, holds: [{ hold: 'full', resource: 'worker slots', open: 3, limit: 4 }] })
  assert.deepEqual(admit(workers(9, { pids: 1 }), host({ grants, ceilings: [slots('unlimited'), own, foreign] })), { admitted: 1, holds: [{ hold: 'full', resource: 'slots of P', open: 1, limit: 2 }] })
  assert.equal(admit(workers(9, { pids: 1 }), host({ grants, ceilings: [slots('unlimited')] })).admitted, 9)
  // More open workers than a lowered ceiling allows.
  assert.equal(admit(workers(1, { pids: 1 }), host({ grants, ceilings: [slots(1)] })).admitted, 0)
  for (const ceilings of [[], [own], [builds(2)]]) assert.deepEqual(admit(workers(1, { pids: 1 }), host({ ceilings })), { admitted: 0, holds: [{ hold: 'unknown', resource: 'slots', reason: 'no limit for the host' }] })
  for (const limit of [null, NaN, -1, 1.5]) assert.deepEqual(admit(workers(1, { pids: 1 }), host({ ceilings: [slots(limit)] })), { admitted: 0, holds: [{ hold: 'unknown', resource: 'worker slots', reason: 'limit not set' }] })
})

test('every reason is shown, so one cannot hide another', () => {
  // LIFE-16: the slots are full, the disk is full and the memory is not measured.
  const ask = workers(1, { ...four, memoryBytes: 1 }), full = { hold: 'full', resource: 'worker slots', open: 1, limit: 1 }, pressure = { hold: 'pressure', resource: 'diskBytes', left: 0, need: 4 * GiB }
  const unknown = { hold: 'unknown', resource: 'memoryBytes', reason: 'not measured' }, state = host({ ceilings: [slots(1)], grants: [grant('1')], sample: sample({ diskBytes: 0, memoryBytes: null }), protect: amounts({ diskBytes: GiB }) })
  assert.deepEqual(admit(ask, state), { admitted: 0, holds: [full, unknown, pressure] })
  assert.deepEqual(admit(ask, { ...state, sample: disk7 }).holds, [full])
  assert.deepEqual(admit(ask, { ...state, grants: null }).holds, [{ hold: 'unknown', resource: 'grants', reason: 'open grants not read' }, unknown])
  // Grants that contradict each other cannot be charged.
  for (const grants of [[grant('1'), grant('1')], [grant('1', { need: amounts({ pids: NaN }) })]])
    assert.deepEqual(admit(workers(1, four), host({ grants, sample: disk7 })), { admitted: 0, holds: [{ hold: 'unknown', resource: 'grants', reason: 'open grants not clear' }] })
})

test('one host without readings does not stop another one, and asking again changes nothing', () => {
  // STAB-24 and LAND-06, simulated.
  const dark = Object.freeze(host({ sample: null })), bright = host({ host: 'G', sample: { ...disk7, host: 'G' } })
  const answers = Array.from({ length: 50 }, () => JSON.stringify(admit(workers(1, four), dark)))
  assert.equal(new Set(answers).size, 1)
  assert.equal(admit(workers(1, four, { host: 'G' }), bright).admitted, 1)
})

test('a request for another host or boot, or without a real amount, is a conflict', () => {
  const conflict = (resource: string) => ({ admitted: 0, holds: [{ hold: 'conflict', resource }] }), ask = workers(1, four)
  assert.deepEqual([admit({ ...ask, host: 'G' }, host()), admit({ ...ask, boot: 'b0' }, host())], [conflict('host'), conflict('boot')])
  assert.deepEqual([admit({ ...ask, host: '' }, host({ host: '' })), admit({ ...ask, boot: ' ' }, host({ boot: ' ' }))], [conflict('host'), conflict('boot')])
  for (const bad of [workers(0, four), workers(-1, four), workers(1.5, four), workers(NaN, four), workers(1, {}), workers(1, { pids: -1 }), workers(1, { ...four, pids: NaN }), workers(1, { pids: 0.5 }), { ...ask, project: ' ' }])
    assert.deepEqual(admit(bad, host()), conflict('request'), JSON.stringify(bad))
})

test('real readings of this machine give the same answer as a direct calculation', () => {
  // Only reads. The free memory and the volume of the temporary folder can change at any time, so both sides use one reading.
  const { bavail, bsize } = statfsSync(tmpdir()), diskBytes = bavail * bsize, memoryBytes = freemem()
  assert.ok(diskBytes >= 0 && memoryBytes > 0)
  const taken = Math.floor(performance.now()), state = host({ sample: sample({ diskBytes, memoryBytes }, { takenMs: taken }), nowMs: Math.floor(performance.now()), maxAgeMs: 60_000, ceilings: [slots('unlimited')] })
  const need = { diskBytes: 100 * MiB, memoryBytes: 50 * MiB }
  let direct = 0
  while (direct < 10_000 && (direct + 1) * need.diskBytes <= diskBytes && (direct + 1) * need.memoryBytes <= memoryBytes) direct++
  assert.equal(admit(workers(10_000, need), state).admitted, direct)
  assert.equal(admit(workers(1, { diskBytes: diskBytes + 1 }), state).admitted, 0)
})

test('bounded: every small host agrees with starting the workers one after another', () => {
  let cases = 0, some = 0
  const values = [0, 1, 2, 3, 5]
  for (const memory of values) for (const disk of values) for (const limit of [0, 1, 2, 3, 'unlimited'] as const) for (const mine of [1, 3, 'unlimited'] as const) for (const keep of [0, 1])
    for (const promised of [0, 1, 3]) for (const used of [0, 1, 3]) for (const [needMemory, needDisk] of [[1, 0], [1, 1], [2, 1], [0, 2]]) for (const owner of ['P', 'Q']) {
      const grants = [grant('G', { project: owner, need: amounts({ memoryBytes: promised }) })]
      const state = host({ grants, protect: amounts({ memoryBytes: keep }), ceilings: [slots(limit), slots(mine, { name: 'own', project: 'P' })],
        sample: sample({ memoryBytes: memory, diskBytes: disk }, { used: [{ grant: 'G', amounts: amounts({ memoryBytes: used }) }] }) })
      // Let the open grant grow to its whole amount first. Then start workers while everything still holds.
      let left = memory
      for (let grown = used; grown < promised; grown++) left--
      let space = disk, open = 1, own = owner === 'P' ? 1 : 0, started = 0
      while (started < 4 && left - needMemory >= (needMemory ? keep : -99) && space - needDisk >= 0 && (limit === 'unlimited' || open < limit) && (mine === 'unlimited' || own < mine)) {
        left -= needMemory; space -= needDisk; open++; own++; started++
      }
      const { admitted, holds } = admit(workers(4, { memoryBytes: needMemory, diskBytes: needDisk }), state)
      assert.deepEqual([admitted, holds.length > 0], [started, started < 4], JSON.stringify(state))
      cases++
      if (admitted) some++
    }
  assert.ok(cases === 54_000 && some > 13_000, cases + ' ' + some)
})
