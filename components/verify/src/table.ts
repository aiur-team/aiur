import { isDeepStrictEqual } from 'node:util'
import type { Observation } from '../../group-testing/src/assess.ts'
import { caseFor, type Capture, type Plan } from './evidence.ts'

type Table<T> = {
  plan: Plan
  rows: readonly { label: string, input: T, expected: string }[]
  trace: Pick<Observation, 'observationId'|'attempt'|'evidence'|'order'>
  positive: string
  control: { label: string, wrong: string, run: (input: T) => string }
}

const valid = (value: unknown) => typeof value === 'string' && value.trim() && value.isWellFormed()

function catchesFault<T>(rows: Table<T>['rows'], positive: string, control: Table<T>['control']) {
  const { label, wrong, run: challenge } = control
  // A constant can hit the expected fault and even agree on the positive
  // row. The same control must preserve a correct answer unlike the fault.
  let hit = false, keptPositive = false, contrasted = false
  for (const row of rows) {
    const answer = challenge(structuredClone(row.input))
    if (!valid(answer)) return false
    if (row.label === label) hit = answer === wrong
    if (row.label === positive) keptPositive = answer === row.expected
    if (answer === row.expected && answer !== wrong) contrasted = true
  }
  return hit && keptPositive && contrasted
}

/**
 * Test a trusted decision against independent examples and a deliberately broken rule.
 * @throws If the declared domain, examples or control are invalid.
 */
export function checkTable<T>(table: Table<T>, run: (input: T) => string): Capture {
  const { plan, rows, trace, positive } = structuredClone({
    plan: table.plan, rows: table.rows, trace: table.trace, positive: table.positive,
  })
  const { label, wrong, run: challenge } = table.control
  const id = caseFor(plan)
  const control = rows.find(row => row.label === label)
  if (plan.method !== 'typescript' || rows.length !== plan.cases ||
      !rows.every(r => valid(r.label) && valid(r.expected)) ||
      new Set(rows.map(r => r.label)).size !== rows.length ||
      rows.some((row, i) => rows.slice(0, i).some(prior => isDeepStrictEqual(prior.input, row.input))) ||
      !control || !rows.some(r => r.label === positive && r.expected !== control.expected) || !valid(wrong) || control.expected === wrong) {
    throw Error('invalid table')
  }
  const result: Capture = {
    row: { ...trace, producer: plan.producer, digest: plan.digest, id, result: 'unknown' },
    complete: false, reachable: false, challenged: false, checked: 0,
  }
  let checked = 0
  try {
    for (const { input, label, expected } of rows) {
      const actual = run(structuredClone(input))
      if (!valid(actual)) return result
      result.checked = ++checked
      if (expected !== actual) {
        result.row.result = 'fail'
        result.failure = { input: label, expected, actual }
        return result
      }
      if (label === positive) result.reachable = true
    }
    result.complete = true
    result.challenged = catchesFault(rows, positive, { label, wrong, run: challenge })
    if (result.challenged && result.reachable) result.row.result = 'pass'
    return result
  } catch {
    // Crashed or missing checker. Never publish arbitrary error text.
    return result
  }
}
