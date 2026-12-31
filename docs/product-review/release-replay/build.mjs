// Connect one confirmed local landing to a separate push check and two real packed files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { health } from '@aiur/main-branch-health/health'
import { planAction } from '@aiur/group-triggers/plan'
import { planArtifacts } from '@aiur/release-automation/plan'
import { baseEnv, bytes, control, digest, fixture, git, home, npm, packPath, planPath, player,
  read, save, sha } from './shared.mjs'

const projects = readdirSync(tmpdir()).filter(n => /^game-check-[a-zA-Z0-9]+$/.test(n))
  .map(n => join(tmpdir(), n))
assert.equal(projects.length, 2)
function select(mode) {
  const matches = projects.filter(p => read(join(p, 'fixture.json')).mode === mode)
  assert.equal(matches.length, 1)
  const dir = matches[0]
  const repo = join(dir, 'origin')
  const tip = git(repo, 'rev-parse', 'main').trim()
  const tree = git(repo, 'rev-parse', 'main^{tree}').trim()
  const { H1, H3 } = read(join(dir, 'evidence.json'))
  assert.equal(tree, 'c9a2b412bbc1dee9dc16ba2b6540bd78d6d29625')
  assert.equal(git(repo, 'rev-parse', H3 + '^{tree}').trim(), tree)
  const file = join(dir, 'landing.json')
  if (!existsSync(file)) return { kind: 'no confirmed landing', tip, tree }
  const receipt = read(file)
  assert.equal(receipt.kind, 'landed')
  assert.equal(receipt.realDeployment, false)
  assert.equal(receipt.tree, tree)
  assert.equal(receipt.commit, tip)
  assert.equal(receipt.tests.F1.status, 0)
  assert.equal(receipt.tests.F2.status, 0)
  return { kind: 'confirmed', tip, tree, H1, H3, repo }
}
const held = select('no-link'), ready = select('cold')
assert.equal(held.kind, 'no confirmed landing')
assert.equal(ready.kind, 'confirmed')
assert.equal(held.tree, ready.tree)
console.log(JSON.stringify({ mode: 'unmapped', tree: held.tree, decision: held.kind, packages: 0 }))

const { tip, H1, H3, repo } = ready
const source = git(repo, 'show', tip + ':ship.mjs')
assert.equal(source, git(repo, 'show', H3 + ':ship.mjs'))
const earlier = git(repo, 'show', H1 + ':ship.mjs')
assert.notEqual(earlier, source)
const job = join(home, 'target')
mkdirSync(job)
writeFileSync(join(job, 'ship.mjs'), source, { flag: 'wx' })

// The older-frame check is intentionally stricter than both PR checks. Keep it in a separate scenario.
function run(name, assertion, expected) {
  const path = join(job, name + '.mjs')
  const setup = "import { advance, blur } from './ship.mjs'\nimport assert from 'node:assert/strict'\n"
  writeFileSync(path, setup + assertion + '\n', { flag: 'wx' })
  const result = spawnSync(process.execPath, [path], { cwd: job, env: baseEnv, timeout: 5000, encoding: 'utf8' })
  assert.equal(result.status, expected, result.stderr)
  if (expected === 1) assert.match(result.stderr, /ERR_ASSERTION/)
  writeFileSync(join(job, name + '.log'), result.stderr, { flag: 'wx' })
  return expected === 0 ? 'success' : 'failure'
}
const baseCheck = run('baseline', 'assert.equal(advance(4, 7, 7), 4)\nassert.equal(advance(4, 8, 7), 5)\nassert.equal(blur(true), false)', 0)
const lateCheck = run('late-frame', 'assert.equal(advance(4, 6, 7), 4)', 1)
const trigger = { workflow: 'game', event: 'push', ref: 'refs/heads/main' }
const rule = { kind: 'check', context: 'controls', producer: 'local-runner', trigger }
const push = { ...rule, attempt: 'push-1', order: 1, sha: tip, result: baseCheck }
const queue = { ...push, attempt: 'queue-1', trigger: { ...trigger, event: 'merge_group' } }
const newer = { ...push, attempt: 'push-2', order: 2, result: lateCheck }
const variants = [
  ['no-push', [queue], true, 'missing'],
  ['wrong-tip', [{ ...push, sha: H1 }], true, 'missing'],
  ['partial', [push], false, 'unknown'],
  ['order-unknown', [push, { ...newer, order: undefined }], true, 'unknown'],
  ['new-failure', [newer, queue, push], true, 'fail'],
  ['original', [push, queue], true, 'pass']
]
let build = false
for (const [mode, observations, complete, expected] of variants) {
  const snapshot = { repo: 'game', branch: 'main', tip, policyRev: 'p1', required: [rule],
    observations, complete, observedAtMs: 500 }
  const { verdict } = health(snapshot)
  assert.equal(verdict, expected)
  const actions = new Set()
  if (verdict === 'fail') {
    const signal = { scope: 'game', subject: 'main', revision: tip, rule: { name: 'broken', topic: 'test-failed' },
      topic: 'test-failed', enabled: true, target: 'repair', occurredMs: 500, windowUtcMs: 0,
      origin: 'job-reader', signalId: newer.attempt }
    for (const origin of ['job-reader', 'job-reader', 'catchup']) {
      const proposed = planAction({ ...signal, origin })
      assert.equal(typeof proposed, 'object')
      actions.add(proposed.operationKey)
    }
    assert.equal(planAction({ ...signal, enabled: false }), 'ignored')
    assert.equal(actions.size, 1)
  }
  build = verdict === 'pass'
  console.log(JSON.stringify({ mode, verdict, build, repairKeys: actions.size, dispatches: 0 }))
}
assert(build)
assert.equal(git(repo, 'rev-parse', 'main').trim(), tip)
assert.equal(readFileSync(join(job, 'ship.mjs'), 'utf8'), source)

// One upstream package and its otherwise unchanged player. The unrelated manual stays out.
const wrapper = "import { advance, blur } from '@fixture/controls'\n" +
  "export const play = ({ x, frame, previous, pressed }) => ({ x: advance(x, frame, previous), pressed: blur(pressed) })\n"
function pack(dir, name, code, commit) {
  const input = join(dir, name === control ? 'code' : 'app')
  mkdirSync(input)
  const version = commit === H3 ? '1.0.0-rc.1' : '1.0.0'
  save(join(input, 'package.json'), { name, version, type: 'module', private: true, exports: './index.mjs',
    ...(name === player ? { peerDependencies: { [control]: version } } : {}) })
  save(join(input, 'source.json'), { commit })
  writeFileSync(join(input, 'index.mjs'), code, { flag: 'wx' })
  const [result] = JSON.parse(npm(input, 'pack', '--json', '--pack-destination', dir))
  const path = packPath(dir, name)
  renameSync(join(dir, result.filename), path)
  assert.equal(result.integrity, 'sha512-' + sha(bytes(path), 'base64'))
  return { name, registry: 'npm', version, commit, digest: digest(path) }
}
function make(folder, code, commit) {
  const dir = join(home, folder)
  mkdirSync(dir)
  const upstream = pack(dir, control, code, commit)
  const client = pack(dir, player, wrapper, commit)
  return [
    { ...upstream, id: '1.controls', inputs: ['ship.mjs'], requires: [] },
    { ...client, id: '2.player', inputs: ['ui.mjs'], requires: ['1.controls'] }
  ]
}
assert.notEqual(H3, tip)
const artifacts = make('new', source, tip), previous = make('old', earlier, H1)
const prior = make('prior', source, H3)
artifacts.push({ ...artifacts[0], name: '@fixture/manual', id: '3.manual', inputs: ['guide.md'] })
const input = { commit: tip, channel: 'nightly', changed: ['ship.mjs'], artifacts }
const plan = planArtifacts(input)
assert.deepEqual(plan.targets.map(t => t.name), [control, player])
assert.equal(planArtifacts({ ...input, commit: H1 }), 'invalid')
assert.deepEqual(planArtifacts({ ...input, changed: [] }).targets, [])
save(planPath, plan)
save(fixture, { tip, H1, H3, prior, previous, tree: ready.tree, job: { baseCheck, lateCheck }, policy: 'p1' })
console.log(JSON.stringify({ mode: 'build', approval: 'separate', targets: plan.targets.map(t => t.name), omitted: ['manual'] }))
