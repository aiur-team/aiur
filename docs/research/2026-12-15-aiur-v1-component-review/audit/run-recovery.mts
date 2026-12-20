// BO-01 black-box fixture. The only signal target is a caller this test started.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(import.meta.url)
const expected = 'fixture output\n'
type Receipt = { attempt: string, pid: number, parent: number, code: number }

async function waitFor(path: string) {
  const deadline = Date.now() + 10_000
  while (!existsSync(path)) {
    assert(Date.now() < deadline, 'Timed out waiting for ' + path)
    await delay(20)
  }
}

// A synthetic worker, independent of Aiur. Publish complete files by rename.
function emit(name: string, data: object) {
  writeFileSync(name + '.tmp', JSON.stringify(data), { flag: 'wx' })
  renameSync(name + '.tmp', name)
}

async function worker(attempt: string, mode: string) {
  const identity = { attempt, pid: process.pid, parent: process.ppid }
  emit('started.json', identity)
  await waitFor('continue')
  if (mode === 'deliver') writeFileSync('artifact.txt', expected, { flag: 'wx' })
  process.once('exit', code => emit('terminal.json', { ...identity, code }))
}

// This checks the fixture's bytes independently of the worker's exit marker.
function inspect(dir: string, identity: Omit<Receipt, 'code'>) {
  const receipt: Receipt = JSON.parse(readFileSync(join(dir, 'terminal.json'), 'utf8'))
  assert.deepEqual(receipt, { ...identity, code: 0 })
  const artifact = join(dir, 'artifact.txt')
  const verified = existsSync(artifact) && readFileSync(artifact, 'utf8') === expected
  return { receipt, verified }
}

async function exercise(mode: 'deliver' | 'omit', phase: 'before' | 'after') {
  const attempt = randomUUID()
  const dir = mkdtempSync(join(tmpdir(), 'aiur-recovery-'))
  const caller = spawn(process.execPath, [script, 'caller', attempt, mode], {
    cwd: dir, stdio: ['ignore', 'ignore', 'inherit']
  })
  try {
    await once(caller, 'spawn')
    const started = join(dir, 'started.json')
    await waitFor(started)
    const identity = JSON.parse(readFileSync(started, 'utf8'))
    assert.equal(identity.attempt, attempt)
    assert.equal(identity.parent, caller.pid)
    assert(Number.isSafeInteger(identity.pid) && identity.pid !== caller.pid)
    const release = () => writeFileSync(join(dir, 'continue'), '', { flag: 'wx' })
    if (phase === 'after') {
      release()
      const observed = join(dir, 'observed.json')
      await waitFor(observed)
      assert.deepEqual(JSON.parse(readFileSync(observed, 'utf8')), {
        pid: identity.pid, code: 0, signal: null
      })
    }
    const exit = once(caller, 'exit')
    assert(caller.kill('SIGKILL'))
    assert.deepEqual(await exit, [null, 'SIGKILL'])
    if (phase === 'before') {
      assert(!existsSync(join(dir, 'terminal.json')))
      release()
    }
    await waitFor(join(dir, 'terminal.json'))

    const first = inspect(dir, identity)
    const replay = inspect(dir, identity)
    assert.deepEqual(replay, first)
    assert.equal(first.verified, mode === 'deliver')
    // Neither another attempt nor a different worker can supply this receipt.
    assert.throws(() => inspect(dir, { ...identity, attempt: randomUUID() }), assert.AssertionError)
    assert.throws(() => inspect(dir, { ...identity, pid: caller.pid }), assert.AssertionError)
    if (mode === 'deliver') {
      writeFileSync(join(dir, 'artifact.txt'), 'changed after completion')
      assert.equal(inspect(dir, identity).verified, false)
    }
    console.log(mode, 'caller killed', phase, 'worker exit, recovered code', first.receipt.code,
      'verified', first.verified, 'replay identical')
  } finally {
    if (caller.exitCode === null && caller.signalCode === null) caller.kill()
    rmSync(dir, { recursive: true, force: true })
  }
}

const [, , role, attempt, mode] = process.argv
if (role) {
  assert(basename(process.cwd()).startsWith('aiur-recovery-'))
  assert(attempt && (mode === 'deliver' || mode === 'omit'))
}
if (role === 'caller') {
  // A detached worker keeps running when the caller is killed.
  const child = spawn(process.execPath, [script, 'worker', attempt, mode], {
    detached: true, stdio: ['ignore', 'ignore', 'inherit']
  })
  const [code, signal] = await once(child, 'exit')
  emit('observed.json', { pid: child.pid, code, signal })
  await delay(10_000) // The harness can kill the caller before it returns a result.
} else if (role === 'worker') {
  await worker(attempt, mode)
} else {
  assert.equal(role, undefined, 'Run without arguments')
  await exercise('deliver', 'before')
  await exercise('omit', 'before')
  await exercise('omit', 'after')
}
