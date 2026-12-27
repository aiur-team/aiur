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

function explain(value, max) {
  const resolved = resolveSettings({
    project: 'demo', activeRun: 'example', nowMs: 10,
    owners: [{ id: 'host_capacity', revision: 'default-1', fields: {
      worker_slots: { default: 4, valid: n => Number.isSafeInteger(n) && n > 0 },
    } }],
    profile: { revision: 'policy-1', values: {} },
    projectValues: { revision: hash(value), values: JSON.parse(value) },
  })
  assert.equal(resolved.error, undefined)
  const key = 'host_capacity.worker_slots'
  return explainSetting({ key, settings: resolved, sensitive: [],
    bounds: [{ key, by: 'host', revision: 'max-' + max, max }] })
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

function example(root, guide) {
  const path = join(root, config)
  const read = () => readFileSync(path, 'utf8')
  writeFileSync(path, settings(4))
  let managedHash = hash(read()), max = 4
  const refusals = []
  const inventory = () => ({
    root, scope: 'project', selected: ['example'], origins: [], baseDigest: hash('demo-grant'),
    installed: {}, files: {
      [skill]: guide.current() ? { hash: guide.current() } : null,
      [config]: { hash: hash(read()), managedHash },
    },
    manifests: [{ id: 'example', revision: 'v1', native: [], verify: ['ready'],
      edits: [{ path: skill, content: text }, { path: config, content: settings(3) }] }],
  })
  const preview = () => previewSetup(inventory())
  function valid(guard) {
    const plan = preview()
    return typeof plan === 'object' && guard.root === root && guard.baseDigest === plan.baseDigest &&
      guard.planDigest === plan.planDigest
  }
  const host = {
    read: inventory,
    async edit(step, guard) {
      if (!valid(guard)) return false
      if (step.path === skill) return (await guide.install()).status === 'applied'
      if (step.path !== config || step.baseHash !== hash(read())) return false
      const reason = guide.ready() ? explain(step.content, max).error : 'missing receipt'
      if (reason) {
        refusals.push(reason)
        return false
      }
      writeFileSync(path, step.content)
      managedHash = hash(read())
      return true
    },
    verify(checks, guard) {
      const result = explain(read(), max)
      return valid(guard) && checks[0] === 'ready' && guide.ready() && !result.error && result.value === 3
    },
  }
  return {
    read, preview, refusals, apply: plan => applySetup(plan, plan.planDigest, host),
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
  const first = project.preview()
  assert.equal((await project.apply(first)).status, 'partial')
  assert.equal(guide.current(), digest)
  assert.equal(guide.ready(), false)

  // The bytes match but the installer cannot confirm ownership.
  const retry = project.preview()
  assert.deepEqual(retry.edits.map(e => e.path), [config])
  assert.equal((await project.apply(retry)).status, 'partial')
  assert.deepEqual(project.refusals, ['missing receipt'])
  assert.equal(project.read(), settings(4))
  assert.deepEqual(await guide.recover(), { left: [] })
  assert.equal(guide.current(), null)

  project.restrict()
  assert.equal((await project.apply(project.preview())).status, 'partial')
  assert.deepEqual(project.refusals, ['missing receipt', 'exceedsLimit'])
  assert.equal(guide.ready(), true)
  assert.equal(project.read(), settings(4))
  const pending = project.preview()
  project.ownerEdit()
  assert.equal(await project.apply(pending), 'stale')
  assert.equal(project.preview(), 'conflict')
  assert.equal(project.read(), settings(2))

  project.reviewEdit()
  assert.equal(await project.apply(pending), 'stale')
  const approved = project.preview()
  assert.deepEqual(approved.edits.map(e => e.path), [config])
  assert.equal(await project.apply(approved), 'applied')
  assert.equal(project.read(), settings(3))
  assert.deepEqual(project.preview().edits, [])
  assert.equal(guide.attempts(), 2)
})
