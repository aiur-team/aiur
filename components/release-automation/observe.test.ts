import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { planArtifacts, type ArtifactTarget } from './plan.ts'
import { observeTarget } from './observe.ts'

const commit = 'c'.repeat(40)
const bytes = Buffer.from([0, 255, 1, 64, 0, 42])
const crateHex = createHash('sha256').update(bytes).digest('hex')
const wrapperHex = createHash('sha512').update(bytes).digest('hex')
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
const wrong = createHash('sha512').update('other')
const wrongHex = wrong.copy().digest('hex')
const different = 'sha512-' + wrong.digest('base64')
const wrapper = { registry: 'npm', name: '@studio/worker', version: '1.2.3', digest: 'sha512:' + wrapperHex }
const crate = { registry: 'crates.io', name: 'worker', version: wrapper.version, digest: 'sha256:' + crateHex }

function plan(...targets: ArtifactTarget[]) {
  const release = planArtifacts({
    commit, channel: 'nightly', changed: ['core'],
    artifacts: targets.map((target, i) => ({ ...target, commit, id: String(i), inputs: ['core'], requires: [] })),
  })
  assert.ok(release !== 'invalid')
  return release
}

test('compare native crate checksums and npm integrity over the packed bytes of each planned target', async () => {
  const { targets } = plan(crate, wrapper)
  const results = await observeTarget(targets, async address => {
    assert.equal('digest' in address, false)
    return address.registry === 'crates.io'
      ? { ...address, kind: 'crate', checksum: crateHex.toUpperCase() }
      : { ...address, kind: 'npm', dist: { integrity: different } }
  })
  assert.deepEqual(results, [
    { kind: 'verified', target: crate, digest: crate.digest },
    { kind: 'conflict', target: wrapper, digest: 'sha512:' + wrongHex },
  ])
})

test('equal coordinates on different registries cannot cover for a timeout', async () => {
  const mirror = { ...wrapper, registry: 'mirror' }
  const result = await observeTarget(plan(wrapper, mirror).targets, async address => {
    if (address.registry === 'mirror') throw Object.assign(Error('private endpoint'), { code: 'ETIMEDOUT' })
    return { ...address, kind: 'npm', dist: { integrity } }
  })
  assert.deepEqual(result, [
    { kind: 'verified', target: wrapper, digest: wrapper.digest },
    { kind: 'uncertain', target: mirror, error: 'timeout' },
  ])
})

test('only exact authoritative absence counts, even if a client forwards a malformed native response', async () => {
  const binary = { ...wrapper, platform: 'linux-x64' }
  const targets = plan(binary).targets
  const reply = { ...binary, kind: 'absent', authoritative: true }
  for (const bad of [
    { registry: 'other' }, { name: 'other' }, { version: 'latest' }, { platform: 'win32' },
    { authoritative: false }, { authoritative: undefined }, { kind: '404' },
    { error: 'timeout' }, { checksum: crateHex }, { dist: { integrity } },
  ]) {
    const [row] = await observeTarget(targets, async () => JSON.parse(JSON.stringify({ ...reply, ...bad })))
    assert.equal(row.kind, 'uncertain')
  }
  const [absent] = await observeTarget(targets, async address => ({ ...address, kind: 'absent', authoritative: true }))
  assert.deepEqual(absent, { kind: 'absent', target: binary })
})

test('foreign algorithms, noncanonical checksums and tags provide no byte evidence', async () => {
  const [mismatch] = await observeTarget(plan({ ...wrapper, digest: crate.digest }).targets, async address =>
    ({ ...address, kind: 'npm', dist: { integrity } }))
  assert.equal(mismatch.kind, 'uncertain')
  const targets = plan(wrapper).targets
  for (const value of [
    undefined, 123, 'latest', 'sha1-deadbeef', integrity.slice(0, -1), integrity + '!',
    integrity + ' ' + different, integrity.slice(0, 10), integrity + '\n',
  ]) {
    const [row] = await observeTarget(targets, async address => JSON.parse(JSON.stringify({
      ...address, kind: 'npm', dist: { integrity: value },
    })))
    assert.equal(row.kind, 'uncertain')
  }
  const [wrongKind] = await observeTarget(plan(crate).targets, async address =>
    ({ ...address, kind: 'npm', dist: { integrity: 'sha256-' + Buffer.from(crateHex, 'hex').toString('base64') } }))
  assert.equal(wrongKind.kind, 'uncertain')
})

test('bounded reads retain plan order and safe per-target failures while other reads succeed', async () => {
  const targets = plan(...Array.from({ length: 7 }, (_, i) => ({ ...wrapper, registry: 'source-' + i }))).targets
  let pending = 0, peak = 0
  const result = await observeTarget(targets, async address => {
    peak = Math.max(peak, ++pending)
    try {
      await Promise.resolve()
      if (address.registry === 'source-0') await Promise.resolve()
      if (address.registry === 'source-1') throw Error('credentials and diagnostic details')
      if (address.registry === 'source-4') return { ...address, kind: 'error', error: 'denied' }
      return { ...address, kind: 'npm', dist: { integrity } }
    } finally {
      pending--
    }
  }, 2)
  assert.equal(peak, 2)
  assert.deepEqual(result.map(r => r.target), targets)
  assert.deepEqual(result.map(r => r.kind === 'uncertain' ? r.error : r.kind),
    ['verified', 'unavailable', 'verified', 'verified', 'denied', 'verified', 'verified'])
  assert.ok(!JSON.stringify(result).includes('credentials'))
  for (const cap of [0, -1, Infinity, 2.5]) {
    await assert.rejects(observeTarget(targets, async () => assert.fail('no read'), cap), RangeError)
  }
})

test('classify same-algorithm native results for every combination of target and returned bytes', async () => {
  const payloads = [Buffer.of(0), Buffer.of(255), Buffer.from('version 1'), Buffer.from('version 2')]
  for (const original of payloads) for (const actual of payloads) {
    for (const algorithm of ['sha256', 'sha512']) {
      const digest = algorithm + ':' + createHash(algorithm).update(original).digest('hex')
      const integrity = algorithm + '-' + createHash(algorithm).update(actual).digest('base64')
      const [row] = await observeTarget(plan({ ...wrapper, digest }).targets,
        async address => ({ ...address, kind: 'npm', dist: { integrity } }))
      assert.equal(row.kind, original.equals(actual) ? 'verified' : 'conflict')
    }
  }
})

test('the injected client sees only the exact lookup address, even when the caller retains private build fields', async () => {
  const staged = { ...wrapper, sourcePath: '/private/checkout' }
  const seen: object[] = []
  const [row] = await observeTarget([staged], async address => {
    seen.push(address)
    return { ...address, kind: 'npm', dist: { integrity } }
  })
  assert.deepEqual(seen, [{ registry: 'npm', name: wrapper.name, version: wrapper.version }])
  assert.deepEqual(row.target, wrapper)
})
