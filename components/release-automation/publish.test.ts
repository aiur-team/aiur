import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { planArtifacts, type ArtifactTarget } from './plan.ts'
import { observeTarget, type RegistryObservation, type RegistryRead } from './observe.ts'
import { reconcileRelease, type Publisher, type PublicationLease, type ReleasePlan } from './publish.ts'

const id = (t: Omit<ArtifactTarget, 'digest'>) => JSON.stringify([t.registry, t.name, t.version.split('+')[0]])
const hash = (algorithm: string, packed: string) => createHash(algorithm).update(packed).digest('hex')

function build(revision = 1, channel: ReleasePlan['channel'] = 'stable'): ReleasePlan {
  const commit = String(revision).repeat(40), version = '1.0.' + revision
  const plan = planArtifacts({ commit, channel, changed: ['worker.rs'], artifacts: [
    {
      id: 'crate', registry: 'crates.io', name: 'worker', version, commit, inputs: ['worker.rs'],
      requires: [], digest: 'sha256:' + hash('sha256', 'crate' + revision),
    },
    {
      id: 'wrapper', registry: 'npm', name: '@studio/worker', platform: 'linux-x64', version,
      commit, inputs: ['wrapper.ts'], requires: ['crate'], digest: 'sha512:' + hash('sha512', 'wrapper' + revision),
    },
  ] })
  assert.ok(plan !== 'invalid')
  return plan
}

// Retained across simulated process replacement. The lock is represented by a generation at the destination.
function destination(initial = build()) {
  const registry = new Map<string, string>()
  const ledger = new Map<string, { kind: 'open' | 'rejected', digest: string }>()
  const uploads: string[] = [], promotions: number[] = []
  const state = {
    generation: 'A', reviewedCommit: initial.commit, approval: { ...initial, revision: 1 },
    selectedRevision: null as number | null,
  }
  const native = async (address: Omit<ArtifactTarget, 'digest'>): Promise<RegistryRead> => {
    const digest = registry.get(id(address))
    if (!digest) return { ...address, kind: 'absent', authoritative: true }
    const [algorithm, hex] = digest.split(':')
    return address.registry === 'npm'
      ? { ...address, kind: 'npm', dist: { integrity: algorithm + '-' + Buffer.from(hex, 'hex').toString('base64') } }
      : { ...address, kind: 'crate', checksum: hex }
  }
  const lease: PublicationLease = {
    generation: state.generation, current: () => state,
    read: async target => (await observeTarget([target], native))[0],
    previous: target => ledger.get(id(target)) ?? null,
    record(target, kind) {
      if (kind) ledger.set(id(target), { kind, digest: target.digest })
      else ledger.delete(id(target))
      return true
    },
    async upload(target) {
      assert.equal(ledger.get(id(target))?.kind, 'open')
      uploads.push(target.name)
      registry.set(id(target), target.digest)
      return 'submitted'
    },
    async promoteIfCurrent(approval, expected) {
      if (state.generation !== expected.generation || state.selectedRevision !== expected.selectedRevision ||
          state.approval.revision !== approval.revision) return false
      promotions.push(approval.revision)
      state.selectedRevision = approval.revision
      return true
    },
  }
  const publisher: Publisher = {
    lock: async (_, run) => run({ ...lease, generation: state.generation }),
  }
  async function release(plan = initial, observed?: RegistryObservation[]) {
    return reconcileRelease({ ...plan, observed: observed ?? await observeTarget(plan.targets, native) }, publisher)
  }
  return { registry, ledger, uploads, promotions, state, lease, publisher, release }
}

test('stable approval cannot publish another commit or turn nightly approval into a stable release', async () => {
  const first = destination()
  assert.equal(await first.release(build(2)), 'unapproved')
  assert.deepEqual(first.uploads, [])
  const nightly = destination(build(1, 'nightly'))
  assert.equal(await nightly.release(build(1, 'stable')), 'unapproved')
  assert.deepEqual(nightly.uploads, [])
  assert.deepEqual(nightly.promotions, [])
})

test('publish missing outputs, read both back and replay a completed release without repeating effects', async () => {
  const plan = build(), d = destination(plan)
  const report = { verified: plan.targets, pending: [], uncertain: [], rejected: [] }
  assert.deepEqual(await d.release(), { ...report, kind: 'promoted' })
  assert.deepEqual(await d.release(), { ...report, kind: 'current' })
  assert.deepEqual(d.uploads, ['worker', '@studio/worker'])
  assert.deepEqual(d.promotions, [1])
})

test('a delayed publisher loses the conditional write at the destination after takeover', async () => {
  const first = build(), second = build(2)
  const d = destination(first)
  const paused = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>()
  const write = d.lease.promoteIfCurrent!
  d.lease.promoteIfCurrent = async (approval, expected) => {
    if (expected.generation === 'A') {
      paused.resolve()
      await resume.promise
    }
    return write(approval, expected)
  }
  const delayed = d.release()
  const reached = await Promise.race([paused.promise.then(() => true), delayed.then(() => false)])
  assert.equal(reached, true)
  d.state.generation = 'B'
  d.state.approval = { ...second, revision: 2 }
  d.state.reviewedCommit = second.commit
  const promoted = await d.release(second)
  assert.ok(typeof promoted === 'object' && promoted.kind === 'promoted')
  resume.resolve()
  assert.equal(await delayed, 'stale')
  assert.deepEqual(d.promotions, [2])
  assert.equal(d.state.selectedRevision, 2)
  d.state.approval = { ...first, revision: 1 }
  d.state.reviewedCommit = first.commit
  assert.equal(await d.release(), 'stale')
  assert.equal(d.state.selectedRevision, 2)
})

test('an unresolved upload survives takeover and repeated empty reads without moving the nightly tag', async () => {
  const plan = build(2, 'nightly'), d = destination(plan)
  const [crate, npm] = plan.targets
  d.state.approval.revision = 2
  d.state.selectedRevision = 1
  const upload = d.lease.upload
  d.lease.upload = async target => {
    if (target.registry !== 'npm') return upload(target)
    d.uploads.push(target.name)
    throw Error('transport timeout')
  }
  const incomplete = { kind: 'pending', verified: [crate], pending: [], rejected: [], uncertain: [npm] }
  assert.deepEqual(await d.release(), incomplete)
  d.state.generation = 'B'
  assert.deepEqual(await d.release(), incomplete)
  assert.equal(d.state.selectedRevision, 1)
  assert.deepEqual(d.promotions, [])
  d.registry.set(id(npm), npm.digest)
  const final = await d.release()
  assert.ok(typeof final === 'object' && final.kind === 'promoted')
  assert.deepEqual(d.uploads, [crate.name, npm.name])
  assert.deepEqual(d.promotions, [2])
})

test('definitive refusal permits retry of only the missing artifact and a lost acceptance is read back', async () => {
  const plan = build(), d = destination(plan)
  const [crate, npm] = plan.targets
  const upload = d.lease.upload
  d.lease.upload = async target => {
    if (target.registry === 'npm' && !d.uploads.includes(target.name)) {
      d.uploads.push(target.name)
      return 'refused'
    }
    await upload(target)
    throw Error('reply lost after acceptance')
  }
  assert.deepEqual(await d.release(), { kind: 'pending', verified: [crate], pending: [npm], uncertain: [], rejected: [] })
  assert.deepEqual(d.promotions, [])
  assert.deepEqual(await d.release(), { kind: 'promoted', verified: plan.targets, pending: [], uncertain: [], rejected: [] })
  assert.deepEqual(d.uploads, [crate.name, npm.name, npm.name])
})

test('a deterministic rejection is retained across takeover until changed bytes pass a new preflight', async () => {
  const plan = build(), d = destination(plan)
  const [crate, npm] = plan.targets
  const upload = d.lease.upload
  d.lease.upload = async target => {
    if (target.registry !== 'npm') return upload(target)
    d.uploads.push(target.name)
    return 'rejected'
  }
  const blocked = { kind: 'pending', verified: [crate], pending: [], rejected: [npm], uncertain: [] }
  assert.deepEqual(await d.release(), blocked)
  d.lease.upload = upload
  d.state.generation = 'B'
  assert.deepEqual(await d.release(), blocked)
  const fixed = { ...plan, targets: [crate, { ...npm, digest: 'sha512:' + hash('sha512', 'fixed') }] }
  assert.equal(await d.release(fixed), 'unapproved')
  assert.deepEqual(d.uploads, [crate.name, npm.name])
  assert.deepEqual(d.promotions, [])
  d.state.approval = { ...fixed, revision: 2 }
  const result = await d.release(fixed)
  assert.ok(typeof result === 'object' && result.kind === 'promoted')
  assert.deepEqual(d.uploads, [crate.name, npm.name, npm.name])
})

test('a successful client reply without exact readback cannot complete the release', async () => {
  for (const outcome of ['conflict', 'foreign', 'error', 'absent']) {
    const plan = build(), d = destination(plan)
    const [crate, npm] = plan.targets
    d.registry.set(id(crate), crate.digest)
    const read = d.lease.read
    d.lease.read = async target => {
      if (!d.uploads.length) return read(target)
      if (outcome === 'error') throw Error('unavailable')
      if (outcome === 'foreign') return read(crate)
      if (outcome === 'conflict') d.registry.set(id(npm), 'sha512:' + hash('sha512', 'foreign'))
      if (outcome === 'absent') d.registry.delete(id(npm))
      return read(target)
    }
    const result = await d.release()
    if (outcome === 'conflict') assert.equal(result, 'digestConflict')
    else assert.deepEqual(result, { kind: 'pending', verified: [crate], pending: [], uncertain: [npm], rejected: [] })
    assert.deepEqual(d.promotions, [])
  }
})

test('changed review, lost lock and an uncommitted send record prevent dispatch', async () => {
  const d = destination()
  d.state.reviewedCommit = 'f'.repeat(40)
  assert.equal(await d.release(), 'unapproved')
  d.state.reviewedCommit = d.state.approval.commit
  d.lease.record = () => false
  const blocked = await d.release()
  assert.ok(typeof blocked === 'object' && blocked.kind === 'pending')
  assert.equal(blocked.uncertain.length, 2)
  d.lease.record = () => { d.state.generation = 'B'; return true }
  assert.equal(await d.release(), 'stale')
  assert.deepEqual(d.uploads, [])
  assert.deepEqual(d.promotions, [])
})

test('unprotected promotion is withheld even when every target verifies', async () => {
  const plan = build(), d = destination(plan)
  for (const target of plan.targets) d.registry.set(id(target), target.digest)
  delete d.lease.promoteIfCurrent
  assert.deepEqual(await d.release(), { kind: 'withheld', verified: plan.targets, pending: [], rejected: [], uncertain: [] })
  assert.deepEqual(d.promotions, [])
})

test('missing, duplicate, foreign and contradicted observations never establish completion', async () => {
  const plan = build(), d = destination(plan)
  const [a, b] = plan.targets
  const first = { kind: 'verified', target: a, digest: a.digest } as const
  for (const target of [{ ...b, platform: 'darwin' }, { ...b, registry: 'other' }, { ...b, version: '1.2.4' }, a]) {
    const result = await d.release(plan, [first, { target, kind: 'verified', digest: b.digest }])
    assert.ok(typeof result === 'object' && result.kind === 'pending')
    assert.ok(result.uncertain.some(t => t.name === b.name))
  }
  assert.equal(await d.release(plan, [first, { target: b, kind: 'verified', digest: a.digest }]), 'digestConflict')
  assert.deepEqual(d.uploads, [])
  assert.deepEqual(d.promotions, [])
})

test('absence from before the lock is checked again before reserving an upload', async () => {
  const plan = build(), d = destination(plan)
  const observed = plan.targets.map(target => ({ target, kind: 'absent' } as const))
  for (const target of plan.targets) d.registry.set(id(target), target.digest)
  const result = await d.release(plan, observed)
  assert.ok(typeof result === 'object' && result.kind === 'promoted')
  assert.deepEqual(d.uploads, [])
})

test('a selected immutable revision with contradictory empty reads cannot be published again', async () => {
  const d = destination()
  d.state.selectedRevision = d.state.approval.revision
  const result = await d.release()
  assert.ok(typeof result === 'object' && result.kind === 'pending')
  assert.deepEqual(d.uploads, [])
  assert.deepEqual(d.promotions, [])
})

test('all two-target evidence pairs admit only exact missing artifacts and require a complete release', async () => {
  const statuses = ['verified', 'absent', 'uncertain', 'conflict'] as const
  for (const left of statuses) for (const right of statuses) {
    const evidence = [left, right]
    const plan = build(), d = destination(plan)
    const observations = plan.targets.map((target, i): RegistryObservation => {
      const kind = evidence[i]
      if (kind === 'uncertain') return { target, kind, error: 'timeout' }
      if (kind === 'absent') return { target, kind }
      const algorithm = target.registry === 'npm' ? 'sha512' : 'sha256'
      const digest = kind === 'verified' ? target.digest : algorithm + ':' + hash(algorithm, 'other')
      return { target, kind, digest }
    })
    await d.release(plan, observations)
    const expected = evidence.includes('conflict') ? [] : plan.targets.filter((_, i) => evidence[i] === 'absent')
    assert.deepEqual(d.uploads, expected.map(t => t.name))
    assert.equal(d.promotions.length, evidence.includes('conflict') || evidence.includes('uncertain') ? 0 : 1)
  }
})

test('takeover of the same revision cannot lend its new writer token to an earlier publisher', async () => {
  const plan = build(), d = destination(plan)
  for (const target of plan.targets) d.registry.set(id(target), target.digest)
  let checked = false
  d.lease.current = () => {
    const snapshot = { ...d.state }
    if (checked) d.state.generation = 'B'
    checked = true
    return snapshot
  }
  assert.equal(await d.release(), 'stale')
  assert.deepEqual(d.promotions, [])
})

test('an open upload blocks replacement through a new channel, platform label or build suffix', async () => {
  const nightly = build(1, 'nightly'), d = destination(nightly)
  const [crate, npm] = nightly.targets
  d.registry.set(id(crate), crate.digest)
  d.ledger.set(id(npm), { kind: 'open', digest: npm.digest })
  const newTarget = { ...npm, platform: 'win32', version: npm.version + '+build2', digest: 'sha512:' + hash('sha512', 'win32') }
  const stable = { ...build(), targets: [crate, newTarget] }
  d.state.approval = { ...stable, revision: 2 }
  assert.deepEqual(await d.release(stable), {
    kind: 'pending', verified: [crate], uncertain: [newTarget], rejected: [], pending: [],
  })
  assert.deepEqual(d.uploads, [])
  assert.deepEqual(d.promotions, [])
})
