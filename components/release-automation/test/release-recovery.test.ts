// Real release operations and an offline npm consumer. Registry, crate bytes and BO-57 installer are simulated.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import test, { before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { npm } from '../../../scripts/packages/pack.mts'
import { observeTarget, type RegistryRead } from '../observe.ts'
import { planArtifacts, type ArtifactTarget } from '../plan.ts'
import { reconcileRelease, type PublicationLease, type Publisher, type ReleasePlan } from '../publish.ts'

const arm = 'linux-arm64', x64 = 'linux-x64'
type Platform = typeof arm | typeof x64
const name = '@fixture/worker', version = '1.0.2', commit = 'b'.repeat(40)
const crate = 'crates.io/worker@1.0.2', wrapper = 'npm/@fixture/worker@1.0.2'
const crateBytes = Buffer.from('synthetic crate B')
const binary = (platform: Platform) => Buffer.from('inert data ' + platform)
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const binaryDigest = (platform: Platform) => 'sha256:' + sha256(binary(platform))
const sha512 = (bytes: Buffer) => createHash('sha512').update(bytes).digest()
const address = (a: Omit<ArtifactTarget, 'digest'>) => a.registry + '/' + a.name + '@' + a.version

function isolated<T>(run: (root: string) => T) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wrapper-')))
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function packWrapper(defect?: 'wrong export' | 'wrong content') {
  return isolated(root => {
    const source = join(root, 'package')
    mkdirSync(join(source, 'bin'), { recursive: true })
    const exports = { './binary': { [arm]: './bin/' + (defect === 'wrong export' ? x64 : arm), [x64]: './bin/' + x64 } }
    writeFileSync(join(source, 'package.json'), JSON.stringify({ name, version, private: true, exports }))
    writeFileSync(join(source, 'bin', arm), defect === 'wrong content' ? 'wrong' : binary(arm))
    writeFileSync(join(source, 'bin', x64), binary(x64))
    const [packed] = JSON.parse(npm(root, source, ['pack', '--json', '--pack-destination', root]))
    const bytes = readFileSync(join(root, packed.filename))
    assert.equal(packed.integrity, 'sha512-' + sha512(bytes).toString('base64'))
    return bytes
  })
}

function inspect(bytes: Buffer, platform: Platform) {
  return isolated(root => {
    const consumer = join(root, 'consumer'), tar = join(root, 'worker.tgz')
    mkdirSync(consumer)
    writeFileSync(tar, bytes)
    writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}')
    npm(root, consumer, ['install', '--save-exact', tar])
    const location = 'node_modules/' + name
    const { packages } = JSON.parse(readFileSync(join(consumer, 'package-lock.json'), 'utf8'))
    assert.deepEqual(Object.keys(packages), ['', location])
    assert.equal(packages[location].version, version)
    assert.equal(packages[location].integrity, 'sha512-' + sha512(bytes).toString('base64'))

    // Resolve only. The process has no child-process grant, Cargo, checkout access or executable search path.
    const url = execFileSync(process.execPath, [
      '--permission', '--allow-fs-read=' + consumer, '--conditions=' + platform, '--input-type=module',
      '-e', "console.log(import.meta.resolve('@fixture/worker/binary'))",
    ], { cwd: consumer, env: { HOME: consumer, PATH: '' }, timeout: 10_000, encoding: 'utf8' })
    const path = realpathSync(fileURLToPath(url.trim()))
    const file = relative(join(consumer, location), path).split(sep).join('/')
    return { file, digest: 'sha256:' + sha256(readFileSync(path)) }
  })
}

function build(bytes: Buffer) {
  const plan = planArtifacts({ commit, channel: 'stable', changed: ['worker.rs'], artifacts: [
    { id: 'crate', registry: 'crates.io', name: 'worker', version, commit, inputs: ['worker.rs'], requires: [],
      digest: 'sha256:' + sha256(crateBytes) },
    { id: 'wrapper', registry: 'npm', name, version, commit, inputs: ['index.js'], requires: ['crate'],
      digest: 'sha512:' + sha512(bytes).toString('hex') },
  ] })
  assert.ok(plan !== 'invalid')
  assert.deepEqual(plan.targets.map(address), [crate, wrapper])
  return plan
}

type Offer = ReleasePlan & { platform: Platform, binary: string }
type Outcome = 'accepted' | 'refused' | 'late' | 'lost reply' | 'rejected'

function publication(bytes: Buffer, outcome: Outcome = 'accepted') {
  const plan = build(bytes)
  const registry = new Map<string, Buffer>()
  const records = new Map<string, { digest: string, kind: 'open' | 'rejected' }>()
  const state = { generation: '0', selectedRevision: 1, reviewedCommit: commit, approval: { ...plan, revision: 2 } }
  const uploads: string[] = []
  let writer = 0
  const read = async (target: Omit<ArtifactTarget, 'digest'>): Promise<RegistryRead> => {
    const found = registry.get(address(target))
    if (!found) return { ...target, kind: 'absent', authoritative: true }
    if (target.registry === 'crates.io') return { ...target, kind: 'crate', checksum: sha256(found) }
    return { ...target, kind: 'npm', dist: { integrity: 'sha512-' + sha512(found).toString('base64') } }
  }
  const lease: PublicationLease = {
    generation: state.generation, current: () => state,
    read: async target => (await observeTarget([target], read))[0],
    previous: target => records.get(address(target)) ?? null,
    record(target, kind) {
      if (kind) records.set(address(target), { kind, digest: target.digest })
      else records.delete(address(target))
      return true
    },
    async upload(target) {
      const key = address(target)
      uploads.push(key)
      if (key === crate) {
        registry.set(key, crateBytes)
        return 'submitted'
      }
      if (!registry.has(crate)) return 'refused'
      const first = outcome
      outcome = 'accepted'
      if (first === 'refused' || first === 'rejected') return first
      if (first === 'late') return 'unknown'
      registry.set(key, bytes)
      if (first === 'lost reply') throw Error('timeout after acceptance')
      return 'submitted'
    },
    async promoteIfCurrent(approval, expected) {
      if (state.generation !== expected.generation || state.selectedRevision !== expected.selectedRevision ||
          approval.revision !== state.approval.revision) return false
      state.selectedRevision = approval.revision
      return true
    },
  }
  const publisher: Publisher = {
    async lock(_, run) {
      state.generation = 'writer-' + ++writer
      return run({ ...lease, generation: state.generation })
    },
  }
  const offers: Offer[] = [], inspections: ReturnType<typeof inspect>[] = []
  return { registry, uploads, state, plan, read, publisher, offers, inspections,
    acceptLate: () => registry.set(wrapper, bytes), download: () => registry.get(wrapper) }
}

/**
 * Reconcile one frozen build and offer its verified pair to a simulated installer.
 * @returns A publication hold, a consumer mismatch or an offer. An offer says nothing about rollout.
 */
export async function resumeWrapper(f: ReturnType<typeof publication>, platform: Platform) {
  const observed = await observeTarget(f.plan.targets, f.read)
  const result = await reconcileRelease({ ...f.plan, observed }, f.publisher)
  if (typeof result === 'string') return result
  if (result.kind !== 'current' && result.kind !== 'promoted') return result.kind
  const [rust, node] = result.verified
  if (result.verified.length !== 2 || address(rust) !== crate || address(node) !== wrapper) return 'incomplete pair'
  const bytes = f.download()
  if (!bytes || 'sha512:' + sha512(bytes).toString('hex') !== node.digest) return 'archive mismatch'
  const selected = inspect(bytes, platform)
  f.inspections.push(selected)
  if (selected.file !== 'bin/' + platform) return 'platform mismatch'
  if (selected.digest !== binaryDigest(platform)) return 'binary mismatch'
  f.offers.push({ ...f.plan, targets: result.verified, platform, binary: selected.digest })
  return 'offered'
}

let approved: Buffer
before(() => { approved = packWrapper() })

test('a failed npm attempt leaves the old pair selected. Retry only npm at the original version', async () => {
  const f = publication(approved, 'refused')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  assert.equal(f.state.selectedRevision, 1)
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.deepEqual(f.inspections, [])
  assert.deepEqual(f.offers, [])

  assert.equal(await resumeWrapper(f, arm), 'offered')
  assert.equal(f.state.selectedRevision, 2)
  assert.deepEqual(f.uploads, [crate, wrapper, wrapper])
  assert.deepEqual(f.offers, [{ ...f.plan, platform: arm, binary: binaryDigest(arm) }])
  assert.deepEqual(f.inspections, [{ file: 'bin/' + arm, digest: binaryDigest(arm) }])
})

test('an arm64 consumer refuses an authentic x64 binary. The x64 consumer can still use it', async () => {
  const f = publication(packWrapper('wrong export'))
  assert.equal(await resumeWrapper(f, arm), 'platform mismatch')
  assert.deepEqual(f.inspections, [{ file: 'bin/' + x64, digest: binaryDigest(x64) }])
  assert.deepEqual(f.offers, [])
  assert.equal(await resumeWrapper(f, x64), 'offered')
  assert.deepEqual(f.offers, [{ ...f.plan, platform: x64, binary: binaryDigest(x64) }])
  assert.deepEqual(f.uploads, [crate, wrapper])
})

test('a verified tarball and the right export cannot vouch for different binary bytes', async () => {
  const f = publication(packWrapper('wrong content'))
  assert.equal(await resumeWrapper(f, arm), 'binary mismatch')
  assert.equal(f.inspections[0].file, 'bin/' + arm)
  assert.notEqual(f.inspections[0].digest, binaryDigest(arm))
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.deepEqual(f.offers, [])
})

test('an upload of uncertain outcome stays open through takeover until exact readback', async () => {
  const f = publication(approved, 'late')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  assert.equal(f.state.selectedRevision, 1)
  assert.deepEqual(f.offers, [])
  assert.deepEqual(f.inspections, [])
  f.acceptLate()
  assert.equal(await resumeWrapper(f, arm), 'offered')
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.equal(f.offers.length, 1)
})

test('a different archive at the planned immutable version blocks retry and installation', async () => {
  const f = publication(approved, 'refused')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  f.registry.set(wrapper, Buffer.from('foreign bytes'))
  assert.equal(await resumeWrapper(f, arm), 'digestConflict')
  assert.equal(f.state.selectedRevision, 1)
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.deepEqual(f.inspections, [])
  assert.deepEqual(f.offers, [])
})

test('a lost acceptance reply needs exact readback, never a second wrapper upload', async () => {
  const f = publication(approved, 'lost reply')
  assert.equal(await resumeWrapper(f, arm), 'offered')
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.deepEqual(f.offers, [{ ...f.plan, platform: arm, binary: binaryDigest(arm) }])
})

test('a permanent rejection cannot be retried as a temporary refusal', async () => {
  const f = publication(approved, 'rejected')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  assert.equal(await resumeWrapper(f, arm), 'pending')
  assert.deepEqual(f.uploads, [crate, wrapper])
  assert.deepEqual(f.inspections, [])
  assert.deepEqual(f.offers, [])
})

test('a matching registry receipt cannot authorize substituted bytes in the download', async () => {
  const f = publication(approved)
  f.download = () => Buffer.from('not the approved archive')
  assert.equal(await resumeWrapper(f, arm), 'archive mismatch')
  assert.deepEqual(f.inspections, [])
  assert.deepEqual(f.offers, [])
})

test('absent evidence for the reviewed commit keeps both artifacts out of publication', async () => {
  const f = publication(approved)
  f.state.reviewedCommit = ''
  assert.equal(await resumeWrapper(f, arm), 'unapproved')
  assert.deepEqual(f.uploads, [])
  assert.deepEqual(f.offers, [])
})
