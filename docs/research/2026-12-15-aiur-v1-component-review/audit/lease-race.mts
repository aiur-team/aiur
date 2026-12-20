// Offline counterexample for BO-03. Only creates Git objects under a fresh temp directory.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const root = mkdtempSync(join(tmpdir(), 'aiur-claim-fixture-'))
const env = {
  PATH: process.env.PATH, HOME: root, LC_ALL: 'C',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file'
}
const opts = { cwd: root, env, encoding: 'utf8', timeout: 5000 } as const
const hub = join(root, 'destination.git')
const claim = 'refs/fixture/project-1/issue-42/owner'
const intent = 'refs/fixture/journal'
const result = 'refs/fixture/project-1/issue-42/result'
const receipt = 'refs/fixture/project-1/issue-42/operations/deliver-v1'

function run(repo: string, args: string[], input = '') {
  const path = join(root, 'stdin')
  writeFileSync(path, input)
  const fd = openSync(path, 'r')
  try {
    const proc = spawnSync('git', ['--git-dir=' + repo, ...args], { ...opts, stdio: [fd, 'pipe', 'pipe'] })
    if (proc.error) throw proc.error
    assert.equal(proc.signal, null)
    return proc
  } finally {
    closeSync(fd)
  }
}

function git(repo: string, args: string[], input = '') {
  const proc = run(repo, args, input)
  assert.equal(proc.status, 0, proc.stderr)
  return args[0] === 'cat-file' ? proc.stdout : proc.stdout.trim()
}

function bare(dir: string) {
  const init = spawnSync('git', ['init', '--template=', '--bare', '--quiet', dir], opts)
  assert.equal(init.status, 0, init.stderr)
}

function blob(repo: string, data: string) {
  return git(repo, ['hash-object', '-w', '--stdin'], data)
}

function ref(repo: string, name: string) {
  return git(repo, ['for-each-ref', '--format=%(objectname)', name])
}

// Dropping one symlink removes that peer's route. The other route stays live.
function peer(name: string) {
  const local = join(root, name + '.git')
  const route = join(root, name + '-route')
  const connect = () => symlinkSync(hub, route, 'dir')
  bare(local)
  connect()
  return { name, local, route, connect, disconnect: () => unlinkSync(route) }
}
type Peer = ReturnType<typeof peer>

function prepare(p: Peer, epoch: number, payload: string) {
  const owner = blob(p.local, JSON.stringify({ worker: p.name, epoch }))
  const output = blob(p.local, payload)
  const token = blob(p.local, JSON.stringify({ owner, output }))
  git(p.local, ['update-ref', intent, token])
  return { owner, output, token }
}

// Restart from local Git state. Copy only fixture blobs, never shared references.
function restore(p: Peer) {
  const token = ref(p.local, intent)
  const { owner, output }: { owner: string, output: string } =
    JSON.parse(git(p.local, ['cat-file', 'blob', token]))
  return { owner, output, token }
}

function stage(p: Peer) {
  for (const id of Object.values(restore(p))) {
    const data = git(p.local, ['cat-file', 'blob', id])
    assert.equal(blob(p.route, data), id)
  }
}

function publish(p: Peer) {
  const { owner, output, token } = restore(p)
  const commands = [
    'verify ' + claim + ' ' + owner,
    'create ' + result + ' ' + output,
    'create ' + receipt + ' ' + token
  ]
  return run(p.route, ['update-ref', '--stdin'], commands.join('\n') + '\n')
}

function reconcile(p: Peer) {
  const { owner, output } = restore(p)
  const saved = ref(p.route, receipt)
  if (saved) {
    const original = JSON.parse(git(p.route, ['cat-file', 'blob', saved]))
    if (original.output !== output) return 'conflict'
    return ref(p.route, result) === output ? 'delivered' : 'hold'
  }
  if (ref(p.route, result) || ref(p.route, claim) !== owner) return 'hold'
  return 'retry with transaction'
}

async function race() {
  bare(hub)
  const peers = [peer('a'), peer('b')]
  const proposals = peers.map(p => prepare(p, 1, 'patch-' + p.name))

  // Both local create-only writes succeed when disconnected.
  for (const [i, p] of peers.entries()) {
    p.disconnect()
    assert.throws(() => ref(p.route, claim), /not a git repository/)
    git(p.local, ['update-ref', claim, proposals[i].owner, ''])
    assert.equal(ref(p.local, claim), proposals[i].owner)
  }
  assert.equal(ref(hub, claim), '')
  for (const p of peers) {
    p.connect()
    stage(p)
  }

  const start = promisify(execFile)
  const races = await Promise.allSettled(peers.map((p, i) => start(
    'git', ['--git-dir=' + p.route, 'update-ref', claim, proposals[i].owner, ''], opts
  )))
  const winner = races.findIndex(r => r.status === 'fulfilled')
  assert.equal(races.filter(r => r.status === 'fulfilled').length, 1)
  const loser = races[1 - winner]
  assert(loser.status === 'rejected')
  assert.match(loser.reason.stderr, /cannot lock ref|reference already exists/)
  const previous = peers[winner]
  const next = peers[1 - winner]
  return { previous, next }
}

function handOver(previous: Peer, next: Peer) {
  const old = restore(previous)
  assert.equal(ref(previous.route, claim), old.owner)
  previous.disconnect()

  const current = prepare(next, 2, 'reviewed patch\n')
  stage(next)
  git(next.route, ['update-ref', claim, current.owner, old.owner])
  assert.equal(ref(previous.local, claim), old.owner)
  previous.connect()

  // A separate write succeeds even though the claimant lost ownership.
  const unsafe = 'refs/fixture/unprotected'
  git(previous.route, ['update-ref', unsafe, old.output, ''])
  assert.equal(ref(hub, unsafe), old.output)
  assert.equal(reconcile(previous), 'hold')
  const rejected = publish(previous)
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /but expected/)
  assert.equal(ref(hub, result), '')
  assert.equal(ref(hub, receipt), '')

  return { old, current }
}

async function check() {
  const { previous, next } = await race()
  const { old, current } = handOver(previous, next)

  // Compare loss before acceptance with loss just after acceptance.
  next.disconnect()
  const noRoute = publish(next)
  assert.notEqual(noRoute.status, 0)
  assert.match(noRoute.stderr, /not a git repository/)
  next.connect()
  assert.equal(reconcile(next), 'retry with transaction')
  const observedByTestOnly = publish(next)
  assert.equal(observedByTestOnly.status, 0, observedByTestOnly.stderr)
  next.disconnect()
  assert.throws(() => reconcile(next), /not a git repository/)

  // Ownership returns to the original worker under a new generation.
  const newer = prepare(previous, 3, 'another patch')
  stage(previous)
  git(previous.route, ['update-ref', claim, newer.owner, current.owner])
  assert.notEqual(newer.owner, old.owner)
  const stale = run(hub, ['update-ref', '--stdin'], 'verify ' + claim + ' ' + old.owner + '\n')
  assert.notEqual(stale.status, 0)
  assert.match(stale.stderr, /but expected/)
  next.connect()
  assert.equal(reconcile(next), 'delivered')
  assert.equal(reconcile(previous), 'conflict')
  const duplicate = publish(previous)
  assert.notEqual(duplicate.status, 0)
  assert.match(duplicate.stderr, /reference already exists/)
  // A new owner asking for the same exact bytes finds the original receipt.
  const replay = prepare(previous, 3, 'reviewed patch\n')
  assert.equal(replay.owner, newer.owner)
  assert.notEqual(replay.token, current.token)
  assert.equal(reconcile(previous), 'delivered')
  assert.equal(ref(hub, result), current.output)
  assert.equal(ref(hub, receipt), current.token)
  assert.equal(ref(hub, claim), newer.owner)
}

try {
  await check()
  console.log('PASS local claims=2 shared winners=1 stale unprotected=1 stale protected=0')
  console.log('PASS lost reply recovered, old generation refused, conflicting retry refused')
} finally {
  rmSync(root, { recursive: true, force: true })
}
