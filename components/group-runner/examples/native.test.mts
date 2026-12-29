import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fixture, observer } from './fixture-io.mts'
import { reply, model } from './local-responses.mts'

function fresh(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'native-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const job = fixture(dir)
  const work = join(dir, 'work')
  const call = (tool: string, args: object = {}) => ({ threadId: 'a', turnId: 'b', tool, arguments: args })
  const run = observer(work, job, 'a', 'b')
  return { dir, work, job, run, call }
}

test('only the fixed failing test followed by the observed report can produce a publication', t => {
  const { dir, work, run, call } = fresh(t)
  assert.equal(statSync(dir).mode & 0o077, 0)
  assert.equal(run.publication(), undefined)
  assert.equal(run.use(call('run_trim')), 'trim: failed')
  assert.equal(run.publication(), undefined)
  assert.equal(run.use(call('write_report', { text: 'trim: failed\n' })), 'published')
  assert.equal(readFileSync(join(work, 'report.txt'), 'utf8'), 'trim: failed\n')
  const seen = run.publication()
  assert.equal(seen?.subjectExit, 1)
  assert.equal(seen?.test, 'trim')
  assert.match(seen!.digest, /^[0-9a-f]{64}$/)
  assert.equal(run.count(), 2)
  assert.throws(() => run.use(call('run_trim')))
})

test('another turn, arbitrary options, an expired grant, a changed test and premature publication fail closed', t => {
  const { work, job, call } = fresh(t)
  for (const bad of [call('shell'), call('run_trim', { path: 'other' }), call('write_report', { text: 'trim: failed\n' }),
    { ...call('run_trim'), turnId: 'other' }, { ...call('run_trim'), threadId: 'other' }]) {
    const run = observer(work, job, 'a', 'b')
    assert.throws(() => run.use(bad))
    assert.equal(run.count(), 0)
  }
  const late = observer(work, { ...job, deadlineMs: 0 }, 'a', 'b')
  assert.throws(() => late.use(call('run_trim')))
  writeFileSync(join(work, 'trim.test.mjs'), 'process.exitCode = 1')
  const changed = observer(work, job, 'a', 'b')
  assert.throws(() => changed.use(call('run_trim')))
  assert.equal(changed.count(), 0)
})

test('a plausible answer cannot replace the observed test result', t => {
  const { run, call } = fresh(t)
  run.use(call('run_trim'))
  assert.throws(() => run.use(call('write_report', { text: 'trim: passed\n' })))
  assert.equal(run.publication(), undefined)
})

test('the offline responder refuses another model, another action or a fourth request', () => {
  const body = { model, tools: [{ name: 'run_trim' }, { name: 'write_report' }] }
  assert.match(reply(body, 1), /run_trim/)
  assert.match(reply(body, 2), /write_report/)
  assert.match(reply(body, 3), /response.completed/)
  assert.throws(() => reply(body, 4))
  assert.throws(() => reply({ ...body, model: 'other' }, 1))
  assert.throws(() => reply({ model, tools: [...body.tools, { name: 'shell' }] }, 1))
})
