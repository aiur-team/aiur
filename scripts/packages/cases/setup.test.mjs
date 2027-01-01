import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { resolveSettings } from '@aiur/configuration/resolve'
import { explainSetting } from '@aiur/configuration/explain'
import { planSkills } from '@aiur/group-skills/manifest'
import { diffTarget } from '@aiur/group-skills/diff'
import { applyPlan, restorePlan } from '@aiur/group-skills/apply'
import { previewSetup } from '@aiur/project-setup/preview'
import { applySetup } from '@aiur/project-setup/apply'

const hash = data => createHash('sha256').update(data).digest('hex')
const skill = 'example.md', config = 'settings.json', client = 'demo'
const text = 'Example guide', digest = hash(text)
const settings = slots => JSON.stringify({ host_capacity: { worker_slots: slots } })

// The file sets worker_slots and leaves out review_slots. That one comes from the owner's current default.
const valid = n => Number.isSafeInteger(n) && n > 0
function resolve(value, { revision, review }) {
  const resolved = resolveSettings({
    project: 'demo', activeRun: 'example', nowMs: 10,
    owners: [{ id: 'host_capacity', revision, fields: { worker_slots: { default: 4, valid }, review_slots: { default: review, valid } } }],
    profile: { revision: 'policy-1', values: {} },
    projectValues: { revision: hash(value), values: JSON.parse(value) },
  })
  assert.equal(resolved.error, undefined)
  return resolved
}

function explain(value, max, owner) {
  const key = 'host_capacity.worker_slots'
  return explainSetting({ key, settings: resolve(value, owner), sensitive: [],
    bounds: [{ key, by: 'host', revision: 'max-' + max, max }] })
}

// What an approval covers beside the files. The two others are wrong and stay as controls.
const grant = 'demo-grant'
const bases = {
  // Take the settings that Setup will write. Its own write then leaves the digest as it was.
  proposed: (owner, _, next) => hash(JSON.stringify([grant, owner.revision, resolve(next, owner).revision])),
  current: (owner, now) => hash(JSON.stringify([grant, owner.revision, resolve(now, owner).revision])),
  fixed: () => hash(grant),
}

// Single writer in a disposable project. The simulated installer loses its first receipt.
function skillOwner(root) {
  const path = join(root, skill)
  const plan = planSkills({
    client, selected: ['aiur-example'], grants: new Set(['guide']), maxBytes: 128,
    manifest: [{ id: 'guide', action: 'aiur-example', path: skill, sha256: digest, clients: [client] }],
    files: new Map([[skill, Buffer.from(text)]]),
  })
  assert.equal(plan.error, undefined)
  const desired = plan.stage
  const preview = diffTarget({ client, desired, installed: null, target: { client, files: new Map([[skill, 'absent']]) } })
  assert.equal(preview.error, undefined)
  const current = () => existsSync(path) ? hash(readFileSync(path)) : null
  let receipt = null, lastMove, attempts = 0
  const adapter = {
    client,
    async read() {
      const sha256 = current()
      return sha256 === null ? 'absent' : { sha256 }
    },
    async has(sha) { return sha === digest },
    async receipt() { return receipt },
    async record(next, before) {
      assert.deepEqual(receipt, before)
      if (attempts === 1) throw Error('receipt unavailable')
      receipt = next
    },
    async made({ path, from, to }) {
      return lastMove?.path === path && lastMove.from === from && lastMove.to === to
    },
    async swap(move) {
      if (move.path !== skill || current() !== move.from) return false
      if (move.to === null) rmSync(path)
      else {
        assert.equal(move.to, digest)
        writeFileSync(path, text)
        attempts++
      }
      lastMove = move
      return true
    },
  }
  return {
    current, attempts: () => attempts,
    ready: () => receipt?.client === client && receipt.files.some(f => f.path === skill &&
      f.sha256 === digest && f.owners.includes('aiur-example')) && current() === digest,
    recover: () => restorePlan({ preview, before: null }, adapter),
    install: () => applyPlan({ preview, desired }, adapter),
  }
}

function example(root, guide, base = bases.proposed) {
  const path = join(root, config)
  const read = () => readFileSync(path, 'utf8')
  writeFileSync(path, settings(4))
  let managedHash = hash(read()), max = 4, writes = 0, beforeEdit = () => {}
  let owner = { revision: 'default-1', review: 4 }
  const refusals = []
  const inventory = () => ({
    root, scope: 'project', selected: ['example'], origins: [], baseDigest: base(owner, read(), settings(3)),
    installed: {}, files: {
      [skill]: guide.current() ? { hash: guide.current() } : null,
      [config]: { hash: hash(read()), managedHash },
    },
    manifests: [{ id: 'example', revision: 'v1', native: [], verify: ['ready'],
      edits: [{ path: skill, content: text }, { path: config, content: settings(3) }] }],
  })
  const preview = () => previewSetup(inventory())
  function unchanged(guard) {
    const plan = preview()
    return typeof plan === 'object' && guard.root === root && guard.baseDigest === plan.baseDigest &&
      guard.planDigest === plan.planDigest
  }
  const host = {
    read: inventory,
    async edit(step, guard) {
      beforeEdit()
      if (!unchanged(guard)) return false
      if (step.path === skill) return (await guide.install()).status === 'applied'
      if (step.path !== config || step.baseHash !== hash(read())) return false
      const reason = guide.ready() ? explain(step.content, max, owner).error : 'missing receipt'
      if (reason) {
        refusals.push(reason)
        return false
      }
      writeFileSync(path, step.content)
      writes++
      managedHash = hash(read())
      return true
    },
    verify(checks, guard) {
      const result = explain(read(), max, owner)
      return unchanged(guard) && checks[0] === 'ready' && guide.ready() && !result.error && result.value === 3
    },
  }
  return {
    read, preview, refusals, writes: () => writes,
    /** The project owner keeps the digest that they approved apart from the plan. */
    approve() {
      const plan = preview()
      return { plan, digest: plan.planDigest }
    },
    apply: ({ plan, digest }) => applySetup(plan, digest, host),
    /** The settings that this host uses now, and the layer of each one. */
    inUse() {
      const { effective, source } = resolve(read(), owner)
      return { ...effective.host_capacity, layers: source.map(({ key, layer }) => [key, layer]) }
    },
    setDefault(revision, review) { owner = { revision, review } },
    duringEdit(run) { beforeEdit = run },
    restrict() { max = 2 },
    ownerEdit() { writeFileSync(path, settings(2)) },
    reviewEdit() {
      managedHash = hash(read())
      max = 4
    },
  }
}

test('an interrupted setup needs the skill receipt, current limits and a fresh approval', async t => {
  const root = mkdtempSync(join(tmpdir(), 'setup-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const guide = skillOwner(root), project = example(root, guide)
  const first = project.approve()
  assert.equal((await project.apply(first)).status, 'partial')
  assert.equal(guide.current(), digest)
  assert.equal(guide.ready(), false)

  // The bytes match but the installer cannot confirm ownership.
  const retry = project.approve()
  assert.deepEqual(retry.plan.edits.map(e => e.path), [config])
  assert.equal((await project.apply(retry)).status, 'partial')
  assert.deepEqual(project.refusals, ['missing receipt'])
  assert.equal(project.read(), settings(4))
  assert.deepEqual(await guide.recover(), { left: [] })
  assert.equal(guide.current(), null)

  project.restrict()
  assert.equal((await project.apply(project.approve())).status, 'partial')
  assert.deepEqual(project.refusals, ['missing receipt', 'exceedsLimit'])
  assert.equal(guide.ready(), true)
  assert.equal(project.read(), settings(4))
  const pending = project.approve()
  project.ownerEdit()
  assert.equal(await project.apply(pending), 'stale')
  assert.equal(project.preview(), 'conflict')
  assert.equal(project.read(), settings(2))

  project.reviewEdit()
  assert.equal(await project.apply(pending), 'stale')
  // The file stays as it is. Only the default behind a setting that it leaves out changes.
  const old = project.approve()
  assert.deepEqual(old.plan.edits.map(e => e.path), [config])
  project.setDefault('default-2', 2)
  assert.equal(await project.apply(old), 'stale')
  assert.deepEqual([project.writes(), project.read()], [0, settings(2)])
  const fresh = project.approve()
  assert.deepEqual(fresh.plan.edits, old.plan.edits)
  assert.notEqual(fresh.digest, old.digest)
  // The old approval does not cover the new plan either.
  assert.equal(await project.apply({ plan: fresh.plan, digest: old.digest }), 'stale')
  assert.equal(project.writes(), 0)
  assert.equal(await project.apply(fresh), 'applied')
  assert.deepEqual([project.writes(), project.read()], [1, settings(3)])
  assert.equal(guide.attempts(), 2)

  // One value is inherited and one is the explicit override.
  const { worker_slots, review_slots } = resolve(settings(3), { revision: 'default-2', review: 2 }).effective.host_capacity
  assert.deepEqual([worker_slots, review_slots], [3, 2])
  assert.deepEqual(project.inUse(), { worker_slots, review_slots,
    layers: [['host_capacity.review_slots', 'default'], ['host_capacity.worker_slots', 'project']] })
  const replay = project.approve()
  assert.deepEqual(replay.plan.edits, [])
  assert.equal(await project.apply(replay), 'applied')
  assert.equal(project.writes(), 1)

  // The same steps with each digest, after the guide is installed. A revision alone or a value alone is a change too.
  const installed = { current: () => digest, ready: () => true }
  for (const [name, change, late, after] of [
    ['proposed', ['default-2', 2], 'stale', 'applied'], ['proposed', ['default-1', 2], 'stale', 'applied'],
    ['proposed', ['default-2', 4], 'stale', 'applied'],
    // Control: a fixed digest accepts the old approval and writes.
    ['fixed', ['default-2', 2], 'applied'],
    // Control: with the settings of the current file, the host's own correct write looks like a change.
    ['current', ['default-2', 2], 'stale', 'partial'],
  ]) {
    const other = example(root, installed, bases[name]), before = other.approve()
    other.setDefault(...change)
    assert.equal(await other.apply(before), late, name)
    assert.equal(other.writes(), late === 'stale' ? 0 : 1)
    if (late !== 'stale') continue
    const result = await other.apply(other.approve())
    assert.equal(result.status ?? result, after, name)
    assert.deepEqual([other.writes(), other.read()], [1, settings(3)])
  }

  // The default changes after the first check of the approval. The host refuses just before it writes.
  const late = example(root, installed), approved = late.approve()
  late.duringEdit(() => late.setDefault('default-2', 2))
  assert.deepEqual(await late.apply(approved), { status: 'partial', completedSteps: [] })
  assert.deepEqual([late.writes(), late.read()], [0, settings(4)])
})
