// Synthetic coordination evidence. The only effects are local Git writes under mkdtemp.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { closeSync, openSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const reader = process.argv[2] === '--read'
const root = reader ? dirname(process.cwd()) : mkdtempSync(join(tmpdir(), 'aiur-replay-'))
const env = { PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file' }
const opts = { env, encoding: 'utf8', timeout: 5000 } as const
const run = promisify(execFile)
const work = (repo: string) => 'refs/work/' + repo + '/42'
const tracker = 'refs/tracker/R/42'
const pause = 'aiur:paused'
const block = 'aiur:blocked'
const now = 12 // Injected authority clock, in fixture ticks.

function command(store: string, args: string[], input = '') {
  const file = join(root, 'fixture-input')
  if (input) writeFileSync(file, input)
  const fd = input ? openSync(file, 'r') : null
  try {
    const p = spawnSync('git', ['--git-dir=' + join(root, store), ...args],
      { ...opts, stdio: [fd ?? 'ignore', 'pipe', 'pipe'] })
    if (p.error) throw p.error
    assert.equal(p.signal, null)
    return p
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

function git(store: string, args: string[], input = '') {
  const p = command(store, args, input)
  assert.equal(p.status, 0, p.stderr)
  return p.stdout.trim()
}

function blob(store: string, data: object) {
  return git(store, ['hash-object', '-w', '--stdin'], JSON.stringify(data))
}

function read<T>(store: string, ref: string) {
  const p = command(store, ['rev-parse', '--verify', '--quiet', ref])
  if (p.status === 1 || (p.status === 128 && /not a git repository/.test(p.stderr))) return null
  assert.equal(p.status, 0, p.stderr)
  const oid = p.stdout.trim()
  return { oid, data: JSON.parse(git(store, ['cat-file', 'blob', oid])) as T }
}

function put(store: string, ref: string, data: object, expected = '') {
  git(store, ['update-ref', ref, blob(store, data), expected])
}

type Child = { key: string, path: string, worker: string, generation: number, incarnation: number }
type Claim = { holder: string, generation: number, incarnation: number, holdRev: number, holdUntil: number, children: Child[] }
type Facts = { rev: number, labels: string[], dependency: 'missing-page'|'cancelled'|'verified',
  request: number, command: number }
const receipt = (repo: string, c: Child) => 'refs/start/' + repo + '/42/' + c.incarnation + '/' + c.key
const claim = (repo: string) => read<Claim>('hub', work(repo))
const facts = () => read<Facts>('tracker', tracker)

// A synthetic provider can answer by key. Its receipt is separate from the admission write.
function view(repo: string) {
  const state = claim(repo)?.data
  const t = repo === 'R' ? facts()?.data : { rev: 1, labels: [], dependency: 'verified', request: 0, command: 0 }
  const causes = [...(t?.labels ?? [])]
  if (state && state.holdUntil > now) causes.push('timed-hold')
  if (t?.dependency === 'cancelled') causes.push('artifact-missing')
  if (t && t.command !== t.request) causes.push('request')
  const confirmed: string[] = [], uncertain: string[] = []
  for (const child of state?.children ?? []) {
    const proof = read<Child>('provider', receipt(repo, child))?.data
    const matches = proof && proof.key === child.key && proof.generation === child.generation &&
      proof.path === child.path && proof.worker === child.worker && proof.incarnation === child.incarnation
    if (matches) confirmed.push(child.key)
    else uncertain.push(child.key)
  }
  const complete = !!state && !!t && t.dependency !== 'missing-page' && !uncertain.length
  return { generation: state?.generation ?? null, confirmed, uncertain, causes: causes.sort(),
    phase: confirmed.length ? 'Active' : complete ? 'Open' : null,
    paused: causes.includes(pause) || causes.includes('timed-hold'),
    blocked: causes.some(c => [block, 'artifact-missing', 'request'].includes(c)),
    liveness: 'unknown', eligibility: !complete ? 'unknown' : causes.length ? 'held' : 'consider' }
}

// Each reader gets a new process and an empty directory alongside the authority stores.
function cold(repo: string) {
  const cwd = mkdtempSync(join(root, 'B-'))
  const p = spawnSync(process.execPath, [import.meta.filename, '--read', repo], { ...opts, cwd })
  if (p.error) throw p.error
  assert.equal(p.status, 0, p.stderr)
  assert.deepEqual(readdirSync(cwd), [])
  return JSON.parse(p.stdout) as ReturnType<typeof view>
}

function reserve(repo: string, key: string, path: string, worker: string) {
  const latest = claim(repo)
  if (!latest) return 'withheld'
  const { oid, data } = latest
  const prior = data.children.find(c => c.key === key)
  if (prior) return prior.path === path && prior.worker === worker ? 'lookup' : 'conflict'
  if (data.children.some(c => c.path === path)) return 'overlap'
  if (view(repo).eligibility !== 'consider') return 'withheld'
  const child = { key, path, worker, generation: data.generation, incarnation: data.incarnation }
  put('hub', work(repo), { ...data, children: [...data.children, child] }, oid)
  return child
}

function changeFacts(patch: Partial<Facts>) {
  const { oid, data } = facts()!
  put('tracker', tracker, { ...data, ...patch, rev: data.rev + 1 }, oid)
}

function changeClaim(patch: Partial<Claim>) {
  const { oid, data } = claim('R')!
  put('hub', work('R'), { ...data, ...patch }, oid)
}

// Different ticket refs never contend, even when the proposed writes collide.
function crossTicketOverlap() {
  const manifest = 'package.json'
  const left = ['a.ts', manifest], right = ['b.ts', manifest]
  put('hub', 'refs/control/tickets/R/42', left)
  put('hub', 'refs/control/tickets/R/43', right)
  const scope = 'refs/scopes/R'
  const grants = 'refs/granted/R/'
  put('hub', scope, {})
  const snapshot = () => read<Record<string, string>>('hub', scope)!
  function acquire(ticket: string, files: string[], base: ReturnType<typeof snapshot>) {
    if (files.some(file => Object.hasOwn(base.data, file))) return 'overlap'
    const next = { ...base.data, ...Object.fromEntries(files.map(file => [file, ticket])) }
    return command('hub', ['update-ref', '--stdin'],
      'create ' + grants + ticket + ' ' + blob('hub', files) + '\n' +
      'update ' + scope + ' ' + blob('hub', next) + ' ' + base.oid + '\n')
  }
  const empty = snapshot()
  const first = acquire('42', left, empty)
  assert(first !== 'overlap' && first.status === 0)
  const stale = acquire('43', right, empty)
  assert(stale !== 'overlap' && stale.status !== 0)
  assert.match(stale.stderr, /but expected/)
  assert.equal(acquire('43', right, snapshot()), 'overlap')
  assert.deepEqual(snapshot().data, { 'a.ts': '42', [manifest]: '42' })
  assert.equal(read('hub', grants + '43'), null)
  const disjoint = acquire('43', ['b.ts'], snapshot())
  assert(disjoint !== 'overlap' && disjoint.status === 0)
  assert.deepEqual(snapshot().data, { 'a.ts': '42', [manifest]: '42', 'b.ts': '43' })
  console.log('PASS ticket-only guards admitted both manifest claims, shared scope refused overlap without partial grant')
}

async function trial() {
  for (const dir of ['hub', 'tracker', 'provider']) {
    const p = spawnSync('git', ['init', '--quiet', '--template=', '--bare', join(root, dir)], opts)
    assert.equal(p.status, 0, p.stderr)
  }
  crossTicketOverlap()
  const disk = join(root, 'A')
  mkdirSync(disk)
  writeFileSync(join(disk, 'private.log'), 'synthetic local detail')
  const initial: Claim = { holder: 'A/1/boot1', generation: 1, incarnation: 1, holdRev: 0, holdUntil: 0, children: [] }
  const owners = [initial.holder, 'A/2/boot1']
  const race = await Promise.allSettled(owners.map(holder => run('git', [
    '--git-dir=' + join(root, 'hub'), 'update-ref', work('R'), blob('hub', { ...initial, holder }), ''
  ], opts)))
  assert.equal(race.filter(p => p.status === 'fulfilled').length, 1)
  for (const p of race) if (p.status === 'rejected') assert.match(p.reason.stderr, /cannot lock ref|already exists/)
  const holder = claim('R')!.data.holder
  assert.equal(holder, owners[race.findIndex(p => p.status === 'fulfilled')])
  put('tracker', tracker, { rev: 1, labels: [], dependency: 'verified', request: 0, command: 0 })
  for (const repo of ['S', 'U']) put('hub', work(repo), initial)

  for (const [i, worker] of [...owners, 'B/1/boot1'].entries()) {
    const child = reserve('R', 'a' + i, 'file' + i, worker)
    assert(typeof child === 'object')
    put('provider', receipt('R', child), child)
  }
  assert.equal(reserve('R', 'a3', 'file0', 'B/1/boot1'), 'overlap')
  assert.equal(reserve('R', 'a0', 'file0', owners[0]), 'lookup')
  assert.equal(reserve('R', 'a0', 'other', owners[0]), 'conflict')
  assert.equal(typeof reserve('U', 'pending', 'u', owners[0]), 'object') // Loss before provider call.
  changeClaim({ holdRev: 1, holdUntil: 10 })
  const expired = claim('R')!
  changeClaim({ holdRev: 2, holdUntil: 20 })
  changeFacts({ labels: [pause, block], dependency: 'cancelled', request: 2, command: 1 })
  rmSync(disk, { recursive: true })
  const recovered = cold('R')
  assert.deepEqual(recovered, { generation: 1, confirmed: ['a0', 'a1', 'a2'], uncertain: [],
    causes: [block, pause, 'artifact-missing', 'request', 'timed-hold'], phase: 'Active',
    paused: true, blocked: true, liveness: 'unknown', eligibility: 'held' })
  assert.deepEqual(cold('R'), recovered)
  assert.equal(cold('S').phase, 'Open')
  const pending = cold('U')
  assert.deepEqual(pending.uncertain, ['pending'])
  assert.equal(pending.phase, null)
  assert.equal(pending.eligibility, 'unknown')
  assert.equal(reserve('U', 'pending', 'u', owners[0]), 'lookup')
  assert.equal(reserve('U', 'new', 'v', owners[0]), 'withheld')
  console.log('PASS one parent, three disjoint starts, one unresolved intent, cold recovery after loss of A')

  // Removing a label by name a second time erases a new stop with the same spelling.
  const firstStop = facts()!
  changeFacts({ labels: [block] })
  changeFacts({ labels: [pause, block] })
  const readded = facts()!
  const unsafe = 'refs/control/remove-by-name'
  put('tracker', unsafe, readded.data)
  git('tracker', ['update-ref', unsafe, blob('tracker', { ...readded.data, labels: [block] })])
  assert.deepEqual(read<Facts>('tracker', unsafe)!.data.labels, [block])
  // Same label set, different revision. A compare-and-set can see the intervening edit.
  const staleRemove = command('tracker', ['update-ref', tracker,
    blob('tracker', { ...firstStop.data, labels: [block] }), firstStop.oid])
  assert.match(staleRemove.stderr, /but expected/)
  assert.deepEqual(cold('R').causes, recovered.causes)
  const oldRelease = command('hub', ['update-ref', work('R'), blob('hub', { ...expired.data, holdUntil: 0 }), expired.oid])
  assert.match(oldRelease.stderr, /but expected/)
  changeFacts({ labels: [block], command: 2 })
  changeClaim({ holdRev: 3, holdUntil: 0 })
  assert.deepEqual(cold('R').causes, [block, 'artifact-missing'])
  changeFacts({ dependency: 'missing-page' })
  const partial = cold('R')
  assert.equal(partial.blocked, true)
  assert.equal(partial.eligibility, 'unknown')
  changeFacts({ labels: [] })
  assert.equal(cold('R').eligibility, 'unknown')
  assert.equal(reserve('R', 'late', 'z', owners[0]), 'withheld')
  changeFacts({ dependency: 'verified' })
  renameSync(join(root, 'hub'), join(root, 'offline'))
  assert.equal(cold('R').eligibility, 'unknown')
  assert.equal(reserve('R', 'offline', 'z', owners[0]), 'withheld')
  renameSync(join(root, 'offline'), join(root, 'hub'))
  assert.equal(cold('R').eligibility, 'consider')
  console.log('PASS name-only retry erased the new pause in the control, stale hold release refused, gaps withheld')

  const old = claim('R')!
  changeClaim({ holder: 'B/1/boot1', generation: 2 })
  changeClaim({ holder, generation: 3 })
  assert.equal(claim('R')!.data.holder, old.data.holder)
  const output = 'refs/results/R/42'
  const publish = (oid: string, ref = output) => command('hub', ['update-ref', '--stdin'],
    'verify ' + work('R') + ' ' + oid + '\ncreate ' + ref + ' ' + oid + '\n')
  const current = claim('R')!
  assert.equal(publish(current.oid, 'refs/control/current').status, 0)
  assert.match(publish(old.oid).stderr, /but expected/)
  changeClaim({ incarnation: 2, children: [] })
  assert.match(publish(current.oid).stderr, /but expected/)
  assert.equal(read('hub', output), null)
  assert.equal(cold('R').phase, 'Open')
  // A hub-only transaction cannot fence an edit at a separate tracker.
  const grant = claim('R')!.oid
  changeFacts({ labels: [pause] })
  assert.equal(publish(grant, 'refs/control/split-read').status, 0)
  assert.equal(reserve('R', 'paused', 'z', owners[0]), 'withheld')
  changeClaim({ holdRev: 4, holdUntil: 22 })
  assert.match(publish(grant, 'refs/control/strict-hold').stderr, /but expected/)
  console.log('PASS hub-only check missed a tracker stop, conditional grant refused after a shared hold')
  assert.equal(git('provider', ['for-each-ref', '--format=%(refname)']).split('\n').length, 3)
  console.log('PASS obsolete generation rejected after transfer back, stale completion rejected after reopen')
}

if (reader) {
  console.log(JSON.stringify(view(process.argv[3])))
} else {
  try { await trial() } finally { rmSync(root, { recursive: true, force: true }) }
}
