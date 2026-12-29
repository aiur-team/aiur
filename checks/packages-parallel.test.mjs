import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { checkConsumers, waitForInstall } from '../scripts/packages/installs.mts'

test('a child that handles termination and exits zero still fails after close', async () => {
  for (const interrupt of ['signal', 'abort']) {
    const stop = new AbortController()
    const run = promisify(execFile)(process.execPath, ['-e', `
      process.once('SIGTERM', () => setTimeout(() => process.exit(0), 50))
      setTimeout(() => process.exit(2), 5000)
      process.stdout.write('ready')
    `], { signal: stop.signal })
    let closed = false
    run.child.once('close', () => { closed = true })
    run.child.stdout.once('data', () => interrupt === 'signal' ? run.child.kill() : stop.abort())
    await assert.rejects(waitForInstall(run), interrupt === 'signal' ? /terminated/ : { name: 'AbortError' })
    assert.equal(closed, true, 'wait before removing the private directory')
    assert.equal(run.child.exitCode, 0)
  }
})

test('a later install may finish first, but its checks and compiler inputs stay in order', async () => {
  const first = Promise.withResolvers()
  const starts = [], checks = []
  const pending = checkConsumers(['a', 'b', 'c'], async name => {
    starts.push(name)
    if (name === 'a') await first.promise
    return 'project-' + name
  }, (name, dir) => checks.push([name, dir]), 2)
  await new Promise(resolve => setImmediate(resolve))
  const outstanding = starts.slice(), checked = checks.slice()
  first.resolve()
  await pending
  assert.deepEqual(outstanding, ['a', 'b'])
  assert.deepEqual(checked, [])
  assert.deepEqual(starts, ['a', 'b', 'c'])
  assert.deepEqual(checks, [['a', 'project-a'], ['b', 'project-b'], ['c', 'project-c']])
})

test('wait for the other active child before cleanup, even if starting one install throws', async () => {
  const seen = [], failed = new Error('no archive')
  await assert.rejects(async () => {
    try {
      await checkConsumers(['missing', 'active', 'next'], name => {
        seen.push(name)
        if (name === 'missing') throw failed
        return new Promise(resolve => setImmediate(() => {
          seen.push('closed')
          resolve('project-' + name)
        }))
      }, () => assert.fail('unverified install'), 2)
    } finally { seen.push('cleanup') }
  }, error => error === failed)
  assert.deepEqual(seen, ['missing', 'active', 'closed', 'cleanup'])
})

test('one processor stays serial and a failed install or check stops the next project', async () => {
  for (const failure of ['install', 'check']) {
    const seen = []
    await assert.rejects(checkConsumers(['a', 'b', 'c'], async name => {
      seen.push('start ' + name)
      if (name === 'b' && failure === 'install') throw new Error('missing archive')
      return 'project-' + name
    }, (name, dir) => {
      if (name === 'b') throw new Error('wrong files')
      seen.push(dir)
    }, 1), failure === 'install' ? /missing archive/ : /wrong files/)
    assert.deepEqual(seen, ['start a', 'project-a', 'start b'])
  }
})

test('a large host never starts more than three installs and all projects keep their own path', async () => {
  const rows = ['a', 'b', 'c', 'd', 'e']
  for (const cores of [1, 2, 3, 64]) {
    let peak = 0, active = 0
    const seen = []
    await checkConsumers(rows, async id => {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return 'private-' + id
    }, (id, path) => seen.push([id, path]), cores)
    assert.equal(peak, cores === 64 ? 3 : cores)
    assert.deepEqual(seen, rows.map(id => [id, 'private-' + id]))
  }
})

test('empty selection runs nothing and invalid capacity cannot skip a selected package', async () => {
  await checkConsumers([], assert.fail, assert.fail)
  for (const invalid of [0, -1, NaN, 1.5]) {
    await assert.rejects(checkConsumers(['only'], assert.fail, assert.fail, invalid), /processor count/)
  }
})

test('a rejected child does not let a faster successful sibling report a verified batch', async () => {
  const closed = [], checked = []
  await assert.rejects(checkConsumers(['ok', 'fail', 'slow', 'next'], async name => {
    if (name === 'slow') await new Promise(resolve => setImmediate(resolve))
    closed.push(name)
    if (name === 'fail') throw new Error('not installed')
    return name
  }, name => checked.push(name), 3), /not installed/)
  assert.deepEqual(closed, ['ok', 'fail', 'slow'])
  assert.deepEqual(checked, [])
})
