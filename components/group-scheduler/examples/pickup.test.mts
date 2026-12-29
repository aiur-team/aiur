import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { Duplex } from 'node:stream'
import { text } from 'node:stream/consumers'
import test, { after, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import { answer } from '../../work-claims/examples/peer.mts'
import { openLocalManager } from '../../workspace-manager/examples/local.mts'
import { packetDigest } from './team.mts'

const source = resolve(import.meta.dirname, '../../..')
const entry = 'components/group-scheduler/examples/pickup.mts'
const branch = 'aiur/10137-peer-checkout', holder = 'remote', repoId = '1241902373'
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 1e7 }).trimEnd()
const save = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value), { mode: 0o600 })

function cleanRevision(base: string) {
  const files = git(source, 'ls-files', '-z', '--cached', '--others', '--exclude-standard',
    'docs', 'components', '.agents', '.github/ci')
  for (const name of files.split('\0')) {
    if (!name || !existsSync(join(source, name))) continue
    mkdirSync(dirname(join(base, name)), { recursive: true })
    cpSync(join(source, name), join(base, name))
  }
  git(base, 'init', '-q')
  git(base, 'add', '-A')
  git(base, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'fixture')
  return git(base, 'rev-parse', 'HEAD')
}

// All cases use the same pinned reader and packet. Each writer gets a fresh clone and lead desk.
const readerHome = realpathSync(mkdtempSync(join(tmpdir(), 'aiur-reader-')))
after(() => rmSync(readerHome, { recursive: true, force: true }))
const trusted = join(readerHome, 'trusted')
const base = cleanRevision(trusted)

const input = {
  original: 9172, followUp: 10137, base, role: 'code', tools: ['read', 'edit', 'test'],
  languages: ['typescript'], paths: [entry],
  scope: 'Exercise the pickup. Branch ' + branch + '.',
  check: 'Deliver one writer.', stop: 'Stop if the branch has moved.',
}
const request = join(readerHome, 'brief.json')
save(request, input)
const packet = execFileSync(process.execPath, ['docs/v1.mts', 'assign', request],
  { cwd: trusted, encoding: 'utf8', env })
const digest = packetDigest(packet)!
assert.ok(digest)

// In the child only, pause just before the first real lock acquisition after Git created the writer.
function pauseConfirmation() {
  const { existsSync, readSync, writeSync } = process.getBuiltinModule('node:fs')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const execute = DatabaseSync.prototype.exec
  DatabaseSync.prototype.exec = function (sql) {
    if (sql === 'BEGIN IMMEDIATE' && existsSync(process.argv.at(-1)!)) {
      DatabaseSync.prototype.exec = execute
      writeSync(3, 'ready')
      if (readSync(3, Buffer.alloc(1)) !== 1) throw Error('Lost test connection')
      writeSync(3, 'enter')
    }
    return execute.call(this, sql)
  }
}
const confirmationGate = 'data:text/javascript,' + encodeURIComponent('(' + pauseConfirmation + ')()')

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'aiur-pickup-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const repo = join(home, 'repo'), state = join(home, 'private')
  const writer = join(home, 'writer'), envelope = join(home, 'delivery.json')
  mkdirSync(state, { mode: 0o700 })
  git(home, 'clone', '-q', '--no-hardlinks', trusted, repo)
  git(repo, 'remote', 'set-url', 'origin', 'https://github.com/aiur-team/aiur.git')
  for (const ref of ['v1', branch]) git(repo, 'update-ref', 'refs/remotes/origin/' + ref, base)

  const location = createDesk(join(home, 'lead.sqlite'), repoId)
  const desk = () => openDesk(location)
  const assignment = desk().reserve({
    action: 'acquire', repoId, workKey: '10137', holder, op: 'try-1', scopes: [entry], base,
    packetDigest: digest, ttlMs: 600_000, expectedGeneration: '0',
  })
  assert.ok(typeof assignment === 'object')
  const { digest: receipt, ...fields } = assignment
  const expected = { ...fields, priorGeneration: '0', status: 'reserved' }
  save(envelope, { input, expected })

  // CI supplies a separate, locked installation. Never run a compiler supplied by the delivery.
  const compiler = process.env.AIUR_TYPESCRIPT
  assert.ok(compiler, 'Supply AIUR_TYPESCRIPT from the isolated CI installation')
  const host = { repo, tools: resolve(compiler, '../../../..'), holder, journal: location.journal }
  save(join(state, 'host.json'), host)
  function start(destination = writer, pause = false) {
    const processArgs = ['--no-warnings', entry, state, envelope, branch, destination]
    const child = pause
      ? spawn(process.execPath, ['--import', confirmationGate, ...processArgs],
          { cwd: trusted, env, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
      : spawn(process.execPath, processArgs, { cwd: trusted, env })
    const done = once(child, 'close').then(([code]) => code)
    const error = text(child.stderr)
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    const next = async () => (await lines.next()).value as string | undefined
    child.stdin.on('error', () => {})
    t.after(() => { if (child.exitCode === null) child.kill() })
    return { child, done, error, next }
  }

  return { state, envelope, start, trusted, repo, writer, base, host, assignment, expected, packet, input, receipt, desk }
}

test('a fresh relay prepares one writer before the receipt and leaves acknowledgement with the lead', async t => {
  const f = fixture(t)
  const { child, done, next, error } = f.start()
  const request = await next()
  assert.ok(request, 'the worker sends a live request before preparing the checkout')
  const response = answer(request, holder, f.desk())
  assert.equal(response?.kind, 'peer-reply-v1')
  assert.equal(existsSync(f.writer), false)
  child.stdin.end(JSON.stringify(response) + '\n')

  const line = await next()
  assert.ok(line)
  assert.equal(await done, 0)
  assert.equal(await error, '')
  assert.equal(await next(), undefined)
  assert.deepEqual(JSON.parse(line), {
    kind: 'peer-receipt-v1', challenge: JSON.parse(request).challenge, op: 'try-1', digest: f.receipt,
  })
  assert.equal(git(f.writer, 'rev-parse', 'HEAD'), f.base)
  assert.equal(git(f.writer, 'branch', '--show-current'), branch)
  assert.equal(git(f.writer, 'status', '--porcelain', '--ignored'), '')
  const privateFile = (name: string) => readFileSync(join(f.state, f.receipt, name), 'utf8')
  assert.equal(privateFile('packet.md'), f.packet)
  assert.deepEqual(JSON.parse(privateFile('assignment.json')), f.assignment)
  assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
  const note = join(f.writer, 'work-in-progress')
  writeFileSync(note, 'pending')
  const alternate = join(dirname(f.writer), 'another')
  for (const where of [f.writer, alternate]) {
    const replay = f.start(where)
    replay.child.stdin.end(JSON.stringify(response) + '\n')
    await held(replay)
  }
  assert.equal(existsSync(alternate), false)
  assert.equal(readFileSync(note, 'utf8'), 'pending')
  assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
  assert.deepEqual(answer(line, holder, f.desk()), { kind: 'acknowledged', done: true })
  assert.equal(f.desk().lookup('try-1')?.status, 'acknowledged')
})

type Worker = ReturnType<ReturnType<typeof fixture>['start']>

async function held(worker: Worker, message?: string) {
  assert.equal(await worker.done, 2, message)
  assert.equal(await worker.next(), undefined)
  assert.equal(await worker.error, 'Hold. No receipt. Preserve any checkout and reconcile with the lead.\n')
}

test('three concurrent deliveries leave one writer and one receipt for the lead', async t => {
  const f = fixture(t)
  const contenders = await Promise.all(['first', 'second', 'third'].map(async name => {
    const path = join(dirname(f.writer), name)
    const worker = f.start(path)
    const request = await worker.next()
    assert.ok(request)
    const reply = answer(request, holder, f.desk())
    assert.equal(reply?.kind, 'peer-reply-v1')
    return { path, worker, reply }
  }))
  for (const { worker, reply } of contenders) worker.child.stdin.end(JSON.stringify(reply) + '\n')
  const results = await Promise.all(contenders.map(async ({ path, worker }) => {
    if (await worker.done === 2) {
      await held(worker)
      assert.equal(existsSync(path), false)
      return false
    }
    assert.equal(await worker.done, 0, await worker.error)
    const receipt = await worker.next()
    assert.ok(receipt)
    assert.equal(JSON.parse(receipt).digest, f.receipt)
    assert.equal(await worker.next(), undefined)
    assert.equal(git(path, 'branch', '--show-current'), branch)
    return true
  }))
  assert.equal(results.filter(Boolean).length, 1)
  assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
})

for (const condition of ['brief lock', 'sustained lock', 'changed delivery']) {
  test('checkout confirmation with a ' + condition, { timeout: 120_000 }, async t => {
    const f = fixture(t)
    const worker = f.start(f.writer, true)
    const request = await worker.next()
    assert.ok(request)
    const reply = answer(request, holder, f.desk())
    assert.equal(reply?.kind, 'peer-reply-v1')
    worker.child.stdin.end(JSON.stringify(reply) + '\n')

    const gate = worker.child.stdio[3]
    assert.ok(gate instanceof Duplex)
    const signal = async () => String((await Promise.race([once(gate, 'data'), worker.done.then(() => [])]))[0])
    assert.equal(await signal(), 'ready')
    const lock = new DatabaseSync(join(f.state, 'workspace-lock.sqlite'))
    try {
      lock.exec('BEGIN IMMEDIATE')
      const entering = signal()
      gate.end('1')
      assert.equal(await entering, 'enter')
      if (condition === 'changed delivery') save(f.envelope, { changed: true })
      if (condition === 'sustained lock') await held(worker)
      else await delay(100)
    } finally { lock.close() }

    const confirmed = condition === 'brief lock'
    if (confirmed) {
      assert.equal(await worker.done, 0, await worker.error)
      assert.equal(await worker.error, '')
      const line = await worker.next()
      assert.ok(line)
      assert.deepEqual(JSON.parse(line), {
        kind: 'peer-receipt-v1', challenge: reply.challenge, op: 'try-1', digest: f.receipt,
      })
      assert.equal(await worker.next(), undefined)
    } else if (condition === 'changed delivery') await held(worker)
    assert.equal(git(f.writer, 'rev-parse', 'HEAD'), f.base)
    assert.equal(git(f.writer, 'branch', '--show-current'), branch)
    assert.equal(git(f.repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm)?.length, 2)
    assert.equal(existsSync(join(f.state, f.receipt)), confirmed)
    assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
    const manager = openLocalManager(f.state)
    try {
      const records = manager.exclusive(records => records.all())
      assert.equal(records.length, 1)
      assert.equal(records[0].path, f.writer)
      assert.equal(records[0].attempt, 'try-1')
      assert.equal(!!records[0].made, confirmed)
    } finally { manager.close() }
  })
}

test('the prepared ticket, writer, tools and inputs must agree before any worktree is made', async t => {
  const f = fixture(t)
  const original = { expected: f.expected, input: f.input }
  async function invalid(offer: unknown) {
    save(f.envelope, offer)
    const worker = f.start()
    worker.child.stdin.end()
    await held(worker)
    assert.equal(existsSync(f.writer), false)
  }
  for (const patch of [
    { holder: 'someone-else' }, { workKey: '9518' }, { generation: '2' }, { journal: 'other' },
    { scopes: ['docs/v1.mts'] }, { repoId: '1234' }, { status: 'acknowledged' },
  ]) await invalid({ ...original, expected: { ...f.expected, ...patch } })
  for (const patch of [
    { role: 'review' }, { tools: ['read'] }, { paths: [] }, { languages: ['rust'] },
    { scope: 'Different branch. Branch aiur/10137-another.' }, { base: 'a'.repeat(40) },
  ]) await invalid({ ...original, input: { ...f.input, ...patch } })

  git(f.repo, 'remote', 'set-url', 'origin', 'https://example.invalid/other')
  await invalid(original)
  git(f.repo, 'remote', 'set-url', 'origin', 'https://github.com/aiur-team/aiur.git')
  save(join(f.state, 'host.json'), { ...f.host, tools: join(f.state, 'missing') })
  await invalid(original)
  save(join(f.state, 'host.json'), f.host)
  appendFileSync(join(f.trusted, '.agents/skills/aiur-typescript/SKILL.md'), 'changed guide')
  await invalid(original)
  writeFileSync(join(f.trusted, '.agents/skills/aiur-typescript/SKILL.md'),
    readFileSync(join(source, '.agents/skills/aiur-typescript/SKILL.md')))
  assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
})

test('a lost line, stale reply or moved ref cannot complete a handoff', async t => {
  const f = fixture(t)
  git(f.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--allow-empty', '-m', 'new target')
  const nextBase = git(f.repo, 'rev-parse', 'HEAD')
  const active = () => f.desk().lookup('try-1')
  for (const change of ['lost', 'expired', 'different', 'foreign', 'late edit', 'changed input', 'packet', 'v1', branch]) {
    const input = change === 'packet' ? { ...f.input, stop: 'Different stop condition.' } : f.input
    save(f.envelope, { input, expected: f.expected })
    const w = f.start(), request = await w.next()
    assert.ok(request, change)
    const response = answer(request, holder, f.desk())
    assert.equal(response?.kind, 'peer-reply-v1')
    let line = JSON.stringify(response)
    if (change === 'lost') line = ''
    if (change === 'expired') line = JSON.stringify({ ...response, observedAtMs: f.expected.expiresAtMs })
    if (change === 'different') line = line.replace('"generation":"1"', '"generation":"2"')
    if (change === 'foreign') line = line.replace(response.challenge, '0'.repeat(32))
    const guide = '.agents/skills/aiur-typescript/SKILL.md'
    if (change === 'changed input') save(f.envelope, { changed: true })
    if (change === 'late edit') appendFileSync(join(f.trusted, guide), 'changed during wait')
    const move = change === 'v1' || change === branch
    if (move) git(f.repo, 'update-ref', 'refs/remotes/origin/' + change, nextBase)
    w.child.stdin.end(line + '\n')
    await held(w, change)
    assert.equal(existsSync(f.writer), false)
    assert.equal(active()?.status, 'reserved')
    if (move) git(f.repo, 'update-ref', 'refs/remotes/origin/' + change, f.base)
    if (change === 'late edit') writeFileSync(join(f.trusted, guide), readFileSync(join(source, guide)))
  }
})

// Change one private input while the real compiler is verifying the new worktree.
function editDuringVerification(f: ReturnType<typeof fixture>, file: string) {
  const tools = join(dirname(f.state), 'tools')
  for (const item of ['package.json', 'package-lock.json', 'node_modules/typescript/package.json',
    'node_modules/@types/node/package.json', 'node_modules/@types/node/index.d.ts']) {
    cpSync(join(f.host.tools, item), join(tools, item))
  }
  const compiler = 'node_modules/typescript/bin/tsc'
  mkdirSync(dirname(join(tools, compiler)), { recursive: true })
  const changed = file === f.envelope
    ? { input: { ...f.input, stop: 'Revised scope.' }, expected: f.expected }
    : { ...f.host, tools, holder: 'new-owner' }
  writeFileSync(join(tools, compiler),
    'require("node:fs").writeFileSync(' + JSON.stringify(file) + ', ' + JSON.stringify(JSON.stringify(changed)) + ')\n' +
    'require(' + JSON.stringify(join(f.host.tools, compiler)) + ')\n')
  save(join(f.state, 'host.json'), { ...f.host, tools })
  return changed
}

test('a change during compiler verification holds the receipt and preserves the writer', async t => {
  for (const change of ['host', 'delivery']) {
    const f = fixture(t)
    const file = change === 'host' ? join(f.state, 'host.json') : f.envelope
    const changed = editDuringVerification(f, file)
    const worker = f.start(), request = await worker.next()
    assert.ok(request)
    const reply = answer(request, holder, f.desk())
    assert.equal(reply?.kind, 'peer-reply-v1')
    worker.child.stdin.end(JSON.stringify(reply) + '\n')
    await held(worker, change)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), changed)
    assert.equal(git(f.writer, 'rev-parse', 'HEAD'), f.base)
    assert.equal(existsSync(join(f.state, f.receipt)), false)
    assert.equal(f.desk().lookup('try-1')?.status, 'reserved')
  }
})
