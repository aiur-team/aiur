import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect, type Plan } from '../src/evidence.ts'
import { checkTable } from '../src/table.ts'

const plan: Plan = {
  project: 'studio', subject: 'tickets', digest: 'r3', operation: 'release', environment: 'local-test',
  rule: 'Release a ticket only when both requirements are met', method: 'typescript',
  checker: 'node-24.22.3', harness: 'two-input-review-v1', producer: 'fixture',
  assumptions: 'Two boolean gates', bounds: 'All four pairs', cases: 4, outside: 'Live ticket transitions',
}
const rows = [
  { label: 'neither', input: [false,false], expected: 'hold' },
  { label: 'first only', input: [true,false], expected: 'hold' },
  { label: 'second only', input: [false,true], expected: 'hold' },
  { label: 'both', input: [true,true], expected: 'go' },
]
const good = (inputs: boolean[]) => inputs.every(Boolean) ? 'go' : 'hold'
const broken = (inputs: boolean[]) => inputs.some(Boolean) ? 'go' : 'hold'
const config = {
  plan, rows, trace: { observationId: 't1', attempt: 'a1', evidence: 'run-1' },
  positive: 'both', control: { label: 'first only', wrong: 'go', run: broken },
}
test('a frozen truth table and a deliberate defect exercise the same real decision', () => {
  const run = checkTable(config, good)
  assert.deepEqual([run.checked, inspect(plan, [run]).status], [4, 'passed'])
  const bad = inspect(plan, [checkTable(config, broken)])
  assert.equal(bad.status, 'failed')
  assert.deepEqual(bad.failure, { input: 'first only', expected: 'hold', actual: 'go' })
  assert.equal(bad.checked, 2)
})
test('a control must reproduce the fault and preserve a positive and a distinct correct answer', () => {
  const constant = () => 'go'
  const inverted = (input: boolean[]) => good(input) === 'go' ? 'hold' : 'go'
  const damaged = (input: boolean[]) => input[0] && input[1] ? 'other' : broken(input)
  for (const run of [constant, inverted, damaged]) {
    const capture = checkTable({ ...config, control: { ...config.control, run } }, good)
    assert.equal(capture.challenged, false)
    assert.equal(inspect(plan, [capture]).status, 'unverified')
  }
  const binary = { ...config, plan: { ...plan, cases: 2 }, rows: [rows[1], rows[3]] }
  assert.equal(checkTable({ ...binary, control: { ...config.control, run: constant } }, good).challenged, false)
  assert.equal(checkTable(config, good).challenged, true)
})

test('control target and label must identify a distinct fault before any execution', () => {
  const duplicate = rows.map((row, i) => i === 0 ? { ...row, label: rows[1].label } : row)
  for (const patch of [{ rows: duplicate }, { control: { ...config.control, wrong: 'hold' } }]) {
    let ran = false
    assert.throws(() => checkTable({ ...config, ...patch }, input => {
      ran = true
      return good(input)
    }), /invalid table/)
    assert.equal(ran, false)
  }
})

test('a missing control, a crash, an incomplete table or a repeated label cannot earn a pass', () => {
  for (const run of [good, () => 'other', () => { throw Error('no tool') }]) {
    const record = checkTable({ ...config, control: { ...config.control, run } }, good)
    assert.equal(inspect(plan, [record]).status, 'unverified')
    assert.notEqual(record.row.result, 'pass')
  }
  const crash = checkTable(config, () => { throw Error('private data') })
  assert.equal(inspect(plan, [crash]).status, 'unverified')
  assert.doesNotMatch(JSON.stringify(crash), /private data/)
  for (const invalid of [{ rows: rows.slice(1) }, { rows: [rows[1], ...rows.slice(1)] },
    { plan: { ...plan, method: 'theorem' as const } }, { positive: 'nowhere' }]) {
    assert.throws(() => checkTable({ ...config, ...invalid }, good), /invalid/)
  }
})

test('a missing control answer on a third row leaves the result unverified', () => {
  const incomplete = (input: boolean[]) => !input[0] && input[1] ? undefined : broken(input)
  const control = { ...config.control, run: incomplete as typeof broken }
  const report = checkTable({ ...config, control }, good)
  assert.equal(report.checked, rows.length)
  assert.equal(report.row.result, 'unknown')
  assert.equal(inspect(plan, [report]).status, 'unverified')
})

test('the subject cannot change the input used to challenge a correct control', () => {
  const edits = (input: boolean[]) => {
    const answer = good(input)
    if (input[0]) input.fill(true)
    return answer
  }
  const report = checkTable({ ...config, control: { ...config.control, run: good } }, edits)
  assert.equal(report.checked, rows.length)
  assert.equal(report.challenged, false)
  assert.equal(report.row.result, 'unknown')
})

test('the runner cannot rewrite the oracle or the held-out case while the check runs', () => {
  const input = structuredClone(rows)
  const capture = checkTable({ ...config, rows: input }, values => {
    input[1].expected = 'go'
    input[1].input.fill(true)
    return broken(values)
  })
  assert.equal(capture.row.result, 'fail')
  assert.equal(capture.failure?.expected, 'hold')
})

test('a second label on an existing input cannot stand in for the missing pair', () => {
  const incomplete = structuredClone(rows)
  incomplete[2].input = [...incomplete[0].input]
  let calls = 0
  assert.throws(() => checkTable({ ...config, rows: incomplete }, input => {
    calls++
    return good(input)
  }), /invalid table/)
  assert.equal(calls, 0)
})

test('a control crash precludes success but cannot erase a real failure', () => {
  const control = { ...config.control, run() { throw Error('unavailable') } }
  const failed = checkTable({ ...config, control }, broken)
  assert.equal(inspect(plan, [failed]).status, 'failed')
  assert.equal(failed.failure?.input, 'first only')
  assert.equal(failed.challenged, false)
})

test('the positive example and refusal must have distinct expected outcomes', () => {
  for (const positive of ['first only', 'neither']) {
    assert.throws(() => checkTable({ ...config, positive }, good), /invalid/)
  }
  const uniform = rows.map(row => ({ ...row, expected: 'hold' }))
  assert.throws(() => checkTable({ ...config, rows: uniform }, () => 'hold'), /invalid/)
})
