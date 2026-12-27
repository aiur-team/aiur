import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { resolveAction, type ActionJob } from './action.ts'
import { verifyPreview, type PreviewEvidence, type PreviewFile } from './receipt.ts'

const target = { gateway: 'G', instance: 'B', boot: '1' }
const action = 'preview.capture'
const project = 'game'
const buildDigest = 'sha256:' + '1'.repeat(64)
const otherBuild = 'sha256:' + '2'.repeat(64)
const limits = { cpuMillis: 1000, memoryBytes: 500, diskBytes: 100, pids: 20, seconds: 60 }
const dimensions = { width: 640, height: 480 }
function resolve(): ActionJob {
  const result = resolveAction({ project, action, target, recipeRevision: 'r3', buildDigest, inputs: dimensions }, {
    target, grants: [{ project, action, target }], builds: [{ project, digest: buildDigest }], ceiling: limits,
    recipes: [{ project, action, revision: 'r3', viewport: dimensions, needs: limits }],
  })
  if (typeof result === 'string' || 'invalid' in result) assert.fail('preview must resolve')
  return result
}

const job = resolve()
const artifact = { ref: 'preview.png', digest: 'sha256:122416a7202838164e5f46e15d4713582ff1ab8fadd5d754f4c8f01421dc8379' }
const receipt: PreviewEvidence = {
  project, target, buildDigest, jobId: 'J', termination: 'exited', exitCode: 0,
  survivingChildren: 0, cleanup: 'complete', artifacts: [artifact],
}
const file: PreviewFile = {
  jobId: 'J', target, buildDigest, ref: 'preview.png',
  bytes: new Uint8Array([99, 65, 0, 66, 10, 10, 88]).subarray(1, 6),
}

test('only the exact bytes of this build and bound job produce the public success receipt', () => {
  assert.deepEqual(verifyPreview(job, 'J', receipt, file), { jobId: 'J', exitCode: 0, artifacts: [artifact] })
  assert.equal(verifyPreview(job, 'J', receipt, { ...file, buildDigest: otherBuild }), 'invalid')
  assert.equal(verifyPreview(job, 'J', receipt, { ...file, bytes: file.bytes.subarray(0, 4) }), 'invalid')
  assert.equal(verifyPreview(job, 'J', receipt, { ...file, bytes: new Uint8Array([65, 0, 67, 10, 10]) }), 'invalid')
  assert.equal(verifyPreview(job, 'J', receipt, null), 'invalid')
})

test('a timeout with a surviving child is a cleanup failure regardless of the exit code', () => {
  for (const exitCode of [null, 0, 1]) {
    const result = { ...receipt, exitCode, termination: 'timeout', survivingChildren: 1 }
    assert.equal(verifyPreview(job, 'J', result, file), 'cleanup failed')
  }
})

test('a delivery acknowledgment, another job, project or boot and ambiguous files cannot establish success', () => {
  for (const foreign of [{ ...target, gateway: 'H' }, { ...target, boot: '2' }, { ...target, instance: 'A' }]) {
    assert.equal(verifyPreview(job, 'J', { ...receipt, target: foreign }, file), 'invalid')
    assert.equal(verifyPreview(job, 'J', receipt, { ...file, target: foreign }), 'invalid')
  }
  assert.equal(verifyPreview(job, 'other', receipt, file), 'invalid')
  assert.equal(verifyPreview(job, 'J', receipt, { ...file, jobId: 'other' }), 'invalid')
  assert.equal(verifyPreview(job, 'J', receipt, { ...file, ref: 'other' }), 'invalid')
  assert.equal(verifyPreview(job, 'J', { jobId: 'J', delivered: true }, file), 'invalid')
  const accessor = Object.defineProperty([], '0', { get: () => assert.fail('cannot execute artifact metadata') })
  assert.equal(verifyPreview(job, 'J', { ...receipt, artifacts: accessor }, file), 'invalid')
  for (const change of [
    { project: 'different' }, { jobId: 'other' }, { buildDigest: otherBuild }, { artifacts: [] },
    { artifacts: [artifact, artifact] }, { artifacts: [{ ...artifact, digest: otherBuild }] },
    { artifacts: [{ ...artifact, ref: '   ' }] }, { artifacts: [{ ...artifact, buildDigest: otherBuild }] },
  ]) assert.equal(verifyPreview(job, 'J', { ...receipt, ...change }, file), 'invalid')
})

test('a zero exit cannot override cancellation, an observed signal or incomplete cleanup', () => {
  for (const termination of ['signaled', 'timeout', 'cancelled']) {
    assert.equal(verifyPreview(job, 'J', { ...receipt, termination }, file), 'failed')
  }
  for (const change of [
    { termination: 'running' }, { termination: undefined }, { exitCode: '0' }, { exitCode: null },
    { exitCode: -1 }, { exitCode: 0.5 }, { cleanup: 'unknown' }, { signal: 'SIGKILL' },
    { survivingChildren: -1 }, { survivingChildren: undefined }, { survivingChildren: '0' },
  ]) assert.equal(verifyPreview(job, 'J', { ...receipt, ...change }, file), 'invalid')
  assert.equal(verifyPreview(job, 'J', { ...receipt, cleanup: 'failed' }, file), 'cleanup failed')
  assert.equal(verifyPreview(job, 'J', { ...receipt, termination: 'running', exitCode: null }, null), 'pending')
})

test('all 144 combinations of evidence from the bounded receipt model give one success', () => {
  const files = [file, { ...file, bytes: new Uint8Array([65]) }, null]
  const expected = [
    ['success', 'invalid', 'invalid'],
    ['failed', 'failed', 'failed'],
    ['pending', 'pending', 'pending'],
  ]
  let checked = 0
  let successes = 0
  for (let bits = 0; bits < 16; bits++) {
    const identity = {
      jobId: bits & 1 ? 'other' : 'J',
      target: bits & 2 ? { ...target, boot: '2' } : target,
      buildDigest: bits & 4 ? otherBuild : buildDigest,
      survivingChildren: bits & 8 ? 1 : 0,
    }
    for (const [i, exitCode] of [0, 1, null].entries()) {
      const termination = exitCode === null ? 'running' : 'exited'
      for (const [j, supplied] of files.entries()) {
        const result = verifyPreview(job, 'J', { ...receipt, ...identity, exitCode, termination }, supplied)
        const actual = typeof result === 'string' ? result : 'success'
        assert.equal(actual, bits & 7 ? 'invalid' : bits & 8 ? 'cleanup failed' : expected[i][j])
        if (actual === 'success') successes++
        checked++
      }
    }
  }
  assert.deepEqual([checked, successes], [144, 1])
})

test('a fixed local producer exits zero. A changed file on disk fails without starting another producer', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'host-preview-'))
  try {
    const path = join(directory, 'preview.png')
    const producer = spawn(process.execPath, ['-e',
      'require("node:fs").writeFileSync("preview.png", Buffer.from([65,0,66,10,10]), {flag:"wx"})',
    ], { cwd: directory, stdio: 'ignore', timeout: 10_000 })
    assert.deepEqual(await once(producer, 'close'), [0, null])
    const evidence = { ...receipt, exitCode: producer.exitCode }
    const read = () => verifyPreview(job, 'J', evidence, { ...file, bytes: readFileSync(path) })
    assert.deepEqual(read(), { jobId: 'J', exitCode: 0, artifacts: [artifact] })
    writeFileSync(path, file.bytes.subarray(0, 4))
    assert.equal(read(), 'invalid')
    assert.deepEqual(readFileSync(path), Buffer.from([65, 0, 66, 10]))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the local job deadline expires while its child is still waiting for input', async () => {
  const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], {
    stdio: ['pipe', 'ignore', 'ignore'], timeout: 10_000,
  })
  const closed = once(child, 'close')
  try {
    await once(child, 'spawn')
    await once(AbortSignal.timeout(10), 'abort')
    const alive = child.exitCode === null && child.signalCode === null
    assert.ok(alive)
    const timedOut = { ...receipt, termination: 'timeout', exitCode: null, survivingChildren: Number(alive) }
    assert.equal(verifyPreview(job, 'J', timedOut, file), 'cleanup failed')
  } finally {
    child.stdin.end()
    await closed
  }
  assert.equal(child.exitCode, 0)
})
