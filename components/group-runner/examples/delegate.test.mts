// node --test components/group-runner/examples/delegate.test.mts
// Real npm install, SQLite, interrupted caller, second client and subject test.
// The session owner, permissions, observation channel and provider are fixtures.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import type { Binding, Provider, Saved, Store } from '../src/session.ts'
import type { Receipt, Recovery } from '../src/recovery.ts'

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data))
const subject = "import {test} from 'node:test'; import assert from 'node:assert/strict'; test('trim',()=>assert.equal(' x','x'))"

// This function also runs as the isolated client. No Aiur source imports survive
// the type strip. All Runner operations come from the installed package.
async function client(action: string) {
  const pkg = '@fixture/runner/'
  const runner = { ...await import(pkg + 'attempt'), ...await import(pkg + 'session'), ...await import(pkg + 'recovery') }
  const { reproduceFailure } = await import('./delegate.mjs')
  const reservations = new DatabaseSync('attempts.db')
  // Clients run one at a time. This file is not a concurrent session store.
  const sessions: Store = {
    transact(attempt, decide) {
      const saved: Saved | undefined = existsSync('saved') ? read('saved') : undefined
      if (saved) assert.equal(saved.binding.attempt, attempt)
      const { result, save } = decide(saved)
      if (save) write('saved', save)
      return result
    },
  }
  const job = read('job')
  let permitted = true
  const recovery: Recovery = {
    reservations, sessions,
    access: () => action === 'status' || !permitted ? 'status' : 'result',
    cancel: async () => assert.fail('lookup cannot cancel'),
    async lookup(binding, _, access) {
      if (action === 'offline') return
      const record: Receipt = read('receipt')
      assert.deepEqual(record.binding, binding)
      if (access === 'status') {
        delete record.outputDigest
        delete record.answerRef
        delete record.outcome
      }
      return record
    },
  }
  if (action !== 'start') {
    const result = await reproduceFailure(runner, job, { kind: 'recover', recovery,
      observe() {
        if (action === 'revoked') permitted = false
        appendFileSync('reads', '1')
        return read('observation')
      },
    })
    console.log(JSON.stringify(result))
    return
  }
  let opened: Binding
  const provider: Provider = {
    async open(binding) {
      opened = binding
      appendFileSync('starts', '1')
      return 'original'
    },
    async find() { assert.fail('no second session') },
    async restrict(session, rules) {
      return { session, role: opened.role, model: opened.model, revision: job.revision, ...rules }
    },
    async receipts() { return [] },
    async deliver() { assert.fail('no skills in this synthetic example') },
    async turn(session, input) {
      appendFileSync('turns', '1')
      assert.ok(input.remainingMs > 0 && input.remainingMs <= 30_000)
      // The fixture agent can see the task, never the expected file bytes.
      assert.doesNotMatch(input.prompt, /trim: failed/)
      const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'trim.test.mjs'], {
        cwd: 'work', encoding: 'utf8', timeout: input.remainingMs,
      })
      const name = /^not ok 1 - (\w+)$/m.exec(run.stdout)?.[1]
      assert.equal(name, 'trim', run.stdout + run.stderr)
      assert.equal(run.status, 1)
      const report = name + ': failed\n'
      writeFileSync('work/report.txt', report, { flag: 'wx' })
      const row = reservations.prepare('SELECT binding FROM attempts WHERE key=?').get(job.key)
      const [inputHash, revision, deadlineMs, limitRef] = JSON.parse(String(row?.binding))
      write('observation', { attempt: opened.attempt, turn: 1, revision, inputHash, deadlineMs,
        test: name, subjectExit: run.status, finishedMs: Date.now(), snapshot: 'work' })
      write('receipt', { binding: opened, session, turn: 1, inputHash, revision, deadlineMs, limitRef,
        disposition: 'Terminal', exit: 0, outcome: 'answer', answerRef: 'private', outputDigest: hash(report),
        events: [] } satisfies Receipt)
      process.exit(74) // accepted, caller lost before the reply reached Runner
    },
  }
  const result = await reproduceFailure(runner, job, { kind: 'start', recovery, provider })
  console.log(JSON.stringify(result))
}

if (process.argv[2] === 'fixture-client') {
  await client(process.argv[3])
} else test('offline consumer recovers one lost turn and independently verifies the whole task', { timeout: 60_000 }, t => {
  const root = mkdtempSync(join(tmpdir(), 'runner-consumer-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pack = join(root, 'pack'), app = join(root, 'app')
  for (const dir of [pack, app, join(app, 'start'), join(app, 'work')]) mkdirSync(dir)
  const env = { PATH: process.env.PATH, HOME: root, npm_config_cache: join(root, 'cache'), npm_config_offline: 'true',
    npm_config_update_notifier: 'false' }
  function invoke(cwd: string, bin: string, args: string[], exit = 0) {
    const result = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 20_000 })
    assert.ifError(result.error)
    assert.equal(result.status, exit, result.stdout + result.stderr)
    return result.stdout
  }
  const emit = (source: string, out: string) =>
    writeFileSync(out, stripTypeScriptTypes(readFileSync(new URL(source, import.meta.url), 'utf8')))
  const exports: Record<string, string> = {}
  for (const name of ['attempt', 'session', 'recovery']) {
    exports['./' + name] = './' + name + '.mjs'
    emit('../src/' + name + '.ts', join(pack, name + '.mjs'))
  }
  write(join(pack, 'package.json'), { name: '@fixture/runner', version: '0.0.0', exports })
  const tar = invoke(pack, 'npm', ['pack', '--offline', '--ignore-scripts', '--silent']).trim()
  const file = join(pack, tar)
  write(join(app, 'package.json'), { private: true })
  invoke(app, 'npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--install-links', file])
  t.diagnostic('fixture @fixture/runner/{attempt,session,recovery} sha256=' + hash(readFileSync(file)))
  emit('./delegate.mts', join(app, 'delegate.mjs'))
  emit('./delegate.test.mts', join(app, 'client.mjs'))
  const path = (name: string) => join(app, name)
  const call = (action: string, exit = 0) => invoke(app, process.execPath, ['client.mjs', 'fixture-client', action], exit)
  const recover = () => JSON.parse(call('recover'))
  const git = (...args: string[]) => invoke(path('work'), 'git', args)
  git('init', '--quiet', '--template=', '--separate-git-dir=' + path('metadata'))
  writeFileSync(path('work/trim.test.mjs'), subject)
  git('add', 'trim.test.mjs')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'subject')
  const revision = git('rev-parse', 'HEAD').trim()
  writeFileSync(path('work/untracked'), 'preserve this')
  for (const file of ['trim.test.mjs', 'untracked', '.git']) copyFileSync(path('work/' + file), path('start/' + file))
  const job = { key: 'one', baseline: 'start', revision, deadlineMs: Date.now() + 30_000,
    route: 'local', account: 'fixture', model: 'test', role: 'worker', limitRef: 'test-only' }
  write(path('job'), { ...job, deadlineMs: Date.now() - 1 })
  assert.equal(JSON.parse(call('start')).kind, 'unverified')
  assert.ok(!existsSync(path('starts')))
  write(path('job'), job)
  call('start', 74)
  const receipt = read(path('receipt'))
  assert.equal(JSON.parse(call('start')).kind, 'recover')
  assert.equal(JSON.parse(call('offline')).kind, 'unverified')
  assert.equal(JSON.parse(call('status')).kind, 'unverified')
  assert.ok(!existsSync(path('reads')))
  const result = { kind: 'verified', attempt: receipt.binding.attempt, digest: hash('trim: failed\n') }
  assert.deepEqual(recover(), result)
  assert.deepEqual(recover(), result)
  assert.equal(readFileSync(path('reads'), 'utf8'), '11')
  assert.equal(JSON.parse(call('revoked')).kind, 'unverified')
  const refuse = () => assert.equal(recover().kind, 'unverified')
  for (const patch of [{ key: 'wrong' }, { model: 'new' }, { deadlineMs: job.deadlineMs + 1 }]) {
    write(path('job'), { ...job, ...patch })
    refuse()
  }
  write(path('job'), job)
  for (const patch of [{ turn: 2 }, { revision: 'other' }, { exit: 1 }, { exit: undefined },
    { outcome: 'turn-exception' }, { outputDigest: hash('wrong') }]) {
    write(path('receipt'), { ...receipt, ...patch })
    refuse()
  }
  write(path('receipt'), receipt)
  const observation = read(path('observation'))
  for (const patch of [{ attempt: 'another' }, { turn: 2 }, { revision: 'old' }, { subjectExit: 0 },
    { test: 'unrelated' }, { test: undefined }, { finishedMs: job.deadlineMs + 1 }]) {
    write(path('observation'), { ...observation, ...patch })
    refuse()
  }
  write(path('observation'), observation)
  for (const name of ['trim.test.mjs', 'untracked', 'extra']) {
    writeFileSync(path('work/' + name), 'changed')
    refuse()
    assert.equal(readFileSync(path('work/' + name), 'utf8'), 'changed')
    if (name === 'extra') rmSync(path('work/extra'))
    else copyFileSync(path('start/' + name), path('work/' + name))
  }
  chmodSync(path('work/untracked'), 0o755)
  refuse()
  copyFileSync(path('start/untracked'), path('work/untracked'))
  assert.deepEqual(recover(), result)
  const output = path('work/report.txt')
  writeFileSync(output, 'trim: failed\r\n')
  write(path('receipt'), { ...receipt, outputDigest: hash('trim: failed\r\n') })
  refuse()
  write(path('receipt'), receipt)
  rmSync(output)
  refuse()
  writeFileSync(path('elsewhere'), 'trim: failed\n')
  symlinkSync('../elsewhere', output)
  refuse()
  assert.equal(readFileSync(path('starts'), 'utf8'), '1')
  assert.equal(readFileSync(path('turns'), 'utf8'), '1')
  t.diagnostic('one start, one turn, repeatable authorized reads. Provider recovery remains unverified live.')
})
