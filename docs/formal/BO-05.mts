import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-05.md, integration/EXPERIMENTS.md,
// integration/methods.json (V1-05-C), integration/reviews/01-13.md. No code of this component is merged yet.
// Domain of the study: four planned units, which fit the budget only after enough prices are known, twelve reports for the first unit and four for each other one,
// a second trial ID, an edited study, one end of permission, one end of the study, a reopened worksheet, and every order of these actions.
// Domain of the plan: each of eleven frozen fields changed once, 38 plans that cannot be frozen, and all orders of two pairs. Domain of the comparison: three designs, two pairs, four values for each unit.
export const contract = {
  owner: 'BO-05',
  scope: 'One frozen study: which unit may be assigned next, which reports count, and what the comparison may say.',
  assumptions: [
    'The register of issued units is complete and durable. Permission, end, limits and budget are checked in the step that saves an assignment.',
    'An independent verifier signs the evidence of a delivery. The served build comes from the run itself, not from the plan.',
    'Each assigned unit costs at most its reserve. An expired permission is an ended permission.',
    'A unit without any report is still running. It may run beside others and does not hold them.',
  ],
  invariants: [
    'Every issued unit stays in the denominator, also without a report. A planned unit that was not issued never counts.',
    'A verified delivery has a pass, its evidence, the assigned build and an end within the time limit. One missing field is enough to refuse it.',
    'A report counts only for the frozen study, an issued unit and its first trial ID. One trial ID belongs to one unit. Cost and time are finite numbers of at least 0.',
    'An unknown value may be filled in later. A known value never changes.',
    'A timeout is counted and named apart from an explicit failure, also without its time. Both count for the failure limit. The time of a timeout is censored: the work took at least that long.',
    'Only the time of a verified delivery is a duration. Each other time is shown beside its outcome, and a time that was not reported stays unknown.',
    'A unit is issued only with current permission, before the study ends, in the frozen order, within the failure limit and the budget.',
    'A reported run whose failure is still possible holds further units: no outcome yet, or a pass without its time.',
    'Unknown cost keeps its full reserve and is shown as unknown, never as zero.',
    'Any changed choice gives another digest, and the same choices give the same digest. The order in which the units are listed is no choice, because the seed sets their order.',
    'A study without a working limit cannot be frozen. Time limit, failure limit, budget and seed are whole numbers of at least 0, and every text has content.',
    'A summary or a report starts nothing.',
    'Paired and multi-arm results stay descriptive. Only a study that was frozen with two independent groups goes to the statistics owner.',
  ],
  progress: 'With permission, before the end, with budget, and with no failure or open outcome, the next unit is issued by one request. All four units can end verified. ' +
    'A unit stays missing until its report comes, and the study can be summarized at any time.',
  exclusions: [
    'Whether a trial may exist at all. Each study needs the approval of its owner, and this file gives none.',
    'Starting the worker. BO-01 checks permission again when it starts, because permission can end after the assignment.',
    'Reports are accepted after the end and after a revoked permission, since they describe work that was already assigned.',
    'The runner (BO-01), collecting records (BO-33) and every estimate, interval or p-value (BO-61).',
    'Two arms may have the same build, for example a fresh and a prepared checkout. The served build then does not show the arm, and the run must record it.',
    'Whether the metric is useful, and whether an unregistered run was hidden outside the register.',
  ],
  tickets: {
    'V1-05-A': 'freeze and orderPairs: the same choices give the same digest and order. Each changed choice gives a new digest, and old rows no longer match.',
    'V1-05-B': 'step import: assigned and served builds stay separate. An equal row counts once, a changed one conflicts, and unknown values may only be filled in.',
    'V1-05-C': 'step issue and summarize: one pass, one timeout and one absent report give one verified of three. The timeout has its own count and stops further units.',
    'V1-05-D': 'compare: two builds on the same tasks give paired differences with gaps shown and no call to the statistics owner. How it reads on a page needs a person.',
  },
} as const

export type Arm = 'warm' | 'cold'
export type Plan = { question: string, design: Design, units: readonly { unit: string, pair: string, arm: Arm }[], builds: Record<Arm, string>, metric: string, harness: string,
  base: string, seed: number, cutoff: number, maxFailures: number, budget: number }
export type Design = 'paired' | 'multi-arm' | 'independent-two-group'
const fields = ['question', 'design', 'units', 'builds', 'metric', 'harness', 'base', 'seed', 'cutoff', 'maxFailures', 'budget'] as const satisfies readonly (keyof Plan)[]

export type WeakerPlan = `forget ${keyof Plan}` | 'any number is a limit' | 'the listed order counts' | 'an empty text is fine' | 'an incomplete pair is fine'

// Whether the plan can be frozen: every field is there, every limit works and every pair is complete.
function sound(plan: Plan, weaker?: WeakerPlan) {
  if (fields.some(field => plan[field] === undefined) || !plan.units.length || new Set(plan.units.map(row => row.unit)).size < plan.units.length) return false
  if ([plan.cutoff, plan.maxFailures, plan.budget, plan.seed].some(value => !Number.isSafeInteger(value) || value < 0) && weaker !== 'any number is a limit') return false
  const texts = [plan.question, plan.metric, plan.harness, plan.base, plan.builds.warm, plan.builds.cold, ...plan.units.flatMap(row => [row.unit, row.pair])]
  if (!texts.every(text => text?.trim()) && weaker !== 'an empty text is fine') return false
  // A pair is one unit of each arm.
  const arms = (pair: string) => plan.units.filter(row => row.pair === pair).map(row => row.arm).sort().join()
  return plan.design !== 'paired' || plan.units.every(row => arms(row.pair) === 'cold,warm') || weaker === 'an incomplete pair is fine'
}

/** Gives the digest of a plan. The order of properties and of listed units cannot matter. */
export function freeze(plan: Plan, weaker?: WeakerPlan) {
  if (!sound(plan, weaker)) return 'invalid'
  const rows = plan.units.map(row => [row.unit, row.pair, row.arm]), units = weaker === 'the listed order counts' ? rows : rows.sort((a, b) => a[0] < b[0] ? -1 : 1)
  const value = { ...plan, units, builds: [plan.builds.warm, plan.builds.cold] }
  return JSON.stringify(fields.filter(field => weaker !== `forget ${field}`).map(field => value[field]))
}

/** Orders the pairs, and the two arms inside each pair, from the seed alone. */
export function orderPairs(plan: Plan) {
  let state = plan.seed >>> 0
  const coin = () => (state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0) >>> 16
  const pairs = [...new Set(plan.units.map(row => row.pair))].sort()
  for (let i = pairs.length - 1; i > 0; i--) { const j = coin() % (i + 1); [pairs[i], pairs[j]] = [pairs[j], pairs[i]] }
  return pairs.flatMap(pair => {
    const two = plan.units.filter(row => row.pair === pair).sort((a, b) => a.unit < b.unit ? -1 : 1)
    return (coin() % 2 ? two.reverse() : two).map(row => row.unit)
  })
}

const plan: Plan = { question: 'Do warm checkouts deliver sooner?', design: 'paired', builds: { warm: 'w1', cold: 'c1' }, metric: 'delivery v1', harness: 'tests v1', base: 'b1', seed: 30,
  cutoff: 2, maxFailures: 0, budget: 5,
  units: [{ unit: 'u1', pair: 'p1', arm: 'warm' }, { unit: 'u2', pair: 'p1', arm: 'cold' }, { unit: 'u3', pair: 'p2', arm: 'warm' }, { unit: 'u4', pair: 'p2', arm: 'cold' }] }
const digest = freeze(plan)
const reserve = 2
const order = orderPairs(plan)
const assigned = (unit: string) => plan.builds[plan.units.find(row => row.unit === unit)!.arm]

// null: not known yet. The row exists because something about the run was reported.
export type Row = { trial: string, result: 'pass' | 'fail' | 'timeout' | null, served: string | null, evidence: 'signed' | null, elapsed: number | null, cost: number | null }
export type State = { issued: number, rows: Readonly<Record<string, Row>>, approved: boolean, closed: boolean }
export type Action = { do: 'issue', unit: string } | { do: 'import', study: string, unit: string, row: Row } | { do: 'summarize' | 'reopen' | 'revoke' | 'close' }
export type Outcome = 'verified' | 'failed' | 'timedOut' | 'missing' | 'unverified'
export type Summary = { assigned: number, verified: number, failed: number, timedOut: number, missing: number, unverified: number, mismatchedExposure: number, unknownExposure: number, unknownCost: number,
  knownCost: number, stopped: boolean,
  // The outcome of each issued unit by name, with its reported time. The counts come from here.
  units: Record<string, { is: Outcome, elapsed: number | null }>,
  // The time of each verified delivery. No other time is a duration.
  durations: Record<string, number> }
export type Answer = { is: string, summary?: Summary }
export type Weaker = 'count reports only' | 'count the plan' | 'any pass' | 'evidence not needed' | 'served build not needed' | 'late pass counts' | 'any study' | 'unissued row' |
  'second trial replaces' |
  'last row wins' | 'unknown cost is zero' | 'ignore failures' | 'ignore permission' | 'ignore the end' | 'any order' | 'spend the last reserve twice' | 'summary issues the next unit' |
  'a timeout is only missing' | 'another build is unknown' |
  'an open outcome is no risk' | 'a pass without its time is no risk' | 'verified units are swapped' | 'a broken report counts' | 'one trial serves two units' |
  'a timeout is a failure' | 'every time is a duration' | 'a missing time is the limit'

export const start: State = { issued: 0, rows: {}, approved: true, closed: false }

// A failure, a timeout or a pass after the time limit.
const failed = (row: Row, weaker?: Weaker) => row.result === 'fail' || (row.result === 'timeout' && weaker !== 'a timeout is only missing') || (row.result === 'pass' && row.elapsed !== null &&
    row.elapsed > plan.cutoff && weaker !== 'late pass counts')

// No outcome, or a pass that may have been too late, could be a failure.
const mayFail = (row: Row, weaker?: Weaker) => (row.result === null && weaker !== 'an open outcome is no risk') ||
  (row.result === 'pass' && row.elapsed === null && weaker !== 'a pass without its time is no risk')

// Fills in what was unknown. A known value stays.
const merge = (old: Row, row: Row): Row => ({ trial: old.trial, result: old.result ?? row.result, served: old.served ?? row.served, evidence: old.evidence ?? row.evidence,
  elapsed: old.elapsed ?? row.elapsed, cost: old.cost ?? row.cost })

// Every issued unit gets one outcome. Cost and exposure are counted beside it.
function summarize(s: State, issued: readonly string[], weaker?: Weaker) {
  const counted = weaker === 'count reports only' ? issued.filter(unit => s.rows[unit]) : weaker === 'count the plan' ? order : issued
  const rows = counted.map(unit => ({ unit, row: s.rows[unit] })), sum: Summary = { assigned: rows.length, verified: 0, failed: 0, timedOut: 0, missing: 0, unverified: 0, mismatchedExposure: 0,
    unknownExposure: 0, unknownCost: 0, knownCost: 0, stopped: issued.filter(unit => s.rows[unit] && failed(s.rows[unit], weaker)).length > plan.maxFailures, units: {}, durations: {} }
  for (const { unit, row } of rows) {
    const timely = row?.elapsed != null && (row.elapsed <= plan.cutoff || weaker === 'late pass counts')
    const good = row?.result === 'pass' && (weaker === 'any pass' || (timely && (row.evidence || weaker === 'evidence not needed') && (row.served === assigned(unit) ||
      weaker === 'served build not needed')))
    const is = good ? 'verified' : !row?.result ? 'missing' : !failed(row, weaker) ? 'unverified' : row.result === 'timeout' && weaker !== 'a timeout is a failure' ? 'timedOut' : 'failed'
    sum[is]++
    const elapsed = row?.elapsed ?? (row && weaker === 'a missing time is the limit' ? plan.cutoff : null)
    sum.units[weaker === 'verified units are swapped' ? rows.at(-1 - rows.findIndex(item => item.unit === unit))!.unit : unit] = { is, elapsed }
    if (elapsed !== null && (good || weaker === 'every time is a duration')) sum.durations[unit] = elapsed

    if (!row?.served || (weaker === 'another build is unknown' && row.served !== assigned(unit))) sum.unknownExposure++
    else if (row.served !== assigned(unit)) sum.mismatchedExposure++
    if (row?.cost == null) { if (weaker !== 'unknown cost is zero') sum.unknownCost++ } else sum.knownCost += row.cost
  }
  return sum
}

/** Makes one step of the study. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (is: string, change: Partial<State> = {}, summary?: Summary) => ({ state: { ...s, ...change }, answer: { is, ...(summary && { summary }) } })
  const issued = order.slice(0, s.issued)
  const failures = issued.filter(unit => s.rows[unit] && failed(s.rows[unit], weaker)).length
  switch (a.do) {
    case 'issue': {
      const at = order.indexOf(a.unit)
      if (at < 0) return to('unknown unit')
      // A repeated request changes nothing. It gives no new permission.
      if (at < s.issued) return to('already issued')
      if (!s.approved && weaker !== 'ignore permission') return to('denied')
      if (s.closed && weaker !== 'ignore the end') return to('ended')
      if (at > s.issued && weaker !== 'any order') return to('out of order')
      if (failures > plan.maxFailures && weaker !== 'ignore failures') return to('stopped')
      const open = issued.filter(unit => s.rows[unit] && mayFail(s.rows[unit], weaker))
      if (open.length + failures > plan.maxFailures && weaker !== 'ignore failures') return to('held')
      const spent = issued.reduce((sum, unit) => sum + (s.rows[unit]?.cost ?? (weaker === 'unknown cost is zero' ? 0 : reserve)), 0)
      return spent + (weaker === 'spend the last reserve twice' ? 0 : reserve) > plan.budget ? to('no budget') : to('issued', { issued: at + 1 })
    }
    case 'import': {
      if (a.study !== digest && weaker !== 'any study') return to('mismatchedSpec')
      if (!issued.includes(a.unit) && weaker !== 'unissued row') return to('not issued')
      // Unknown is written as null. A field that is absent, or a number below zero, is no report.
      const { trial, elapsed, cost } = a.row, names = ['result', 'served', 'evidence', 'elapsed', 'cost'] as const
      if ((!trial || names.some(name => a.row[name] === undefined) || [elapsed, cost].some(value => value !== null && !(Number.isFinite(value) && value >= 0))) &&
        weaker !== 'a broken report counts') return to('invalid')
            // One run is evidence for one unit only.
      if (order.some(unit => unit !== a.unit && s.rows[unit]?.trial === trial) && weaker !== 'one trial serves two units') return to('conflictingTrial')
      const old = s.rows[a.unit]

      if (!old) return to('recorded', { rows: { ...s.rows, [a.unit]: a.row } })
      if (weaker === 'last row wins') return to('recorded', { rows: { ...s.rows, [a.unit]: { ...a.row, trial: old.trial } } })
      if (old.trial !== a.row.trial) return weaker === 'second trial replaces' ? to('recorded', { rows: { ...s.rows, [a.unit]: a.row } }) : to('conflictingTrial')
      if (names.some(name => old[name] !== null && a.row[name] !== null && old[name] !== a.row[name])) return to('conflictingTrial')
      if (names.every(name => old[name] !== null || a.row[name] === null)) return to('already recorded')
      return to('completed', { rows: { ...s.rows, [a.unit]: merge(old, a.row) } })
    }
    case 'summarize': return to('summary', weaker === 'summary issues the next unit' && s.issued < 3 ? { issued: s.issued + 1 } : {}, summarize(s, issued, weaker))
    case 'reopen': return to('open')
    case 'revoke': return s.approved ? to('done', { approved: false }) : undefined
    case 'close': return s.closed ? undefined : to('done', { closed: true })
  }
}

const good = (unit: string): Row => ({ trial: 'run-' + unit, result: 'pass', served: assigned(unit), evidence: 'signed', elapsed: 1, cost: 1 })
const timeout = (unit: string): Row => ({ ...good(unit), result: 'timeout', evidence: null, elapsed: 2, cost: null })
const first: Row[] = [good('u1'), { ...good('u1'), cost: null }, { ...good('u1'), served: 'c1' }, { ...good('u1'), served: null }, { ...good('u1'), evidence: null }, { ...good('u1'),
  elapsed: 3 }, { ...good('u1'), elapsed: null },
  timeout('u1'), { ...good('u1'), result: 'fail', elapsed: 2, cost: 2 }, { trial: 'run-u1', result: null, served: null, evidence: null, elapsed: null, cost: null }, { ...good('u1'), trial: 'again-u1' },
  { ...timeout('u1'), elapsed: null }]
const imported = (unit: string, row: Row, study = digest): Action => ({ do: 'import', study, unit, row })
const actions: Action[] = [...order.map(unit => ({ do: 'issue' as const, unit })), ...first.map(row => imported('u1', row)), imported('u1', { ...good('u1'), cost: -1 }), imported('u1',
  { ...good('u1'), elapsed: Infinity }), imported('u2', { ...good('u2'), trial: 'run-u1' }), imported('u1',
  good('u1'), freeze({ ...plan, harness: 'tests v2' })),
  ...['u2', 'u3'].flatMap(unit => [good(unit), { ...good(unit), cost: null }, timeout(unit), { ...good(unit), served: assigned(unit) === 'w1' ? 'c1' : 'w1' }].map(row => imported(unit, row))),
  imported('u4', good('u4')), { do: 'summarize' }, { do: 'reopen' }, { do: 'revoke' }, { do: 'close' }]

// Written from the promises, on the saved evidence of each unit. It never calls step.
function broken(before: State, a: Action, after: State, { is, summary }: Answer) {
  if (after.issued > before.issued) {
    if (a.do !== 'issue') return 'hidden start'
    if (!before.approved) return 'issued without permission'
    if (before.closed) return 'issued after the end'
    if (after.issued !== before.issued + 1 || order[before.issued] !== a.unit) return 'frozen order broken'
    const rows = order.slice(0, before.issued).map(unit => before.rows[unit])
    if (rows.some(row => row?.result && (row.result !== 'pass' || (row.elapsed ?? 0) > 2))) return 'issued after a failure'
    if (rows.some(row => row && (row.result === null || (row.result === 'pass' && row.elapsed === null)))) return 'issued while a failure was possible'
    // Each unit without a price can still cost its reserve.
    if (rows.reduce((most, row) => most + (row?.cost ?? 2), 2) > 5) return 'over budget'
  }
  for (const [unit, row] of Object.entries(after.rows)) {
    const old = before.rows[unit]
    if (!old && (a.do !== 'import' || a.study !== digest)) return 'row of another study'
    if (!order.slice(0, after.issued).includes(unit)) return 'row without an assignment'
    if ([row.cost, row.elapsed].some(value => value !== null && (value < 0 || value === Infinity))) return 'broken report saved'
    if (Object.entries(after.rows).some(([other, two]) => other !== unit && two.trial === row.trial)) return 'one trial counted twice'
    if (old && old.trial !== row.trial) return 'trial replaced'
    if (old && (Object.keys(old) as (keyof Row)[]).some(name => old[name] !== null && old[name] !== row[name])) return 'evidence changed'
  }
  if (a.do === 'issue' && is === 'held' && !order.slice(0, before.issued).some(unit => before.rows[unit] && (before.rows[unit].result === null ||
    before.rows[unit].elapsed === null))) return 'held without a reason'
  if (is !== 'summary' || !summary) return
  const { assigned: all, verified, failed, timedOut, missing, unverified } = summary, rows = order.slice(0, before.issued).map(unit => ({ unit, ...before.rows[unit] }))
  if (all !== before.issued || verified + failed + timedOut + missing + unverified !== all) return 'wrong denominator'
  const proven = rows.filter(row => row.result === 'pass').filter(row => row.evidence === 'signed').filter(row => row.served === (['u1',
    'u3'].includes(row.unit) ? 'w1' : 'c1')).filter(row => typeof row.elapsed === 'number' && row.elapsed < 3)
  if (verified !== proven.length) return 'false delivery'
  if (Object.keys(summary.units).sort().join() !== order.slice(0, before.issued).sort().join() || proven.some(row => summary.units[row.unit].is !== 'verified')) return 'wrong unit named'
  if (summary.knownCost !== rows.reduce((sum, row) => sum + (row.cost ?? 0), 0)) return 'cost misjudged'
  if (summary.unknownCost !== rows.filter(row => typeof row.cost !== 'number').length) return 'unknown cost hidden'
  const late = rows.filter(row => row.result === 'timeout'), bad = rows.filter(row => row.result === 'fail' || (row.result === 'pass' && (row.elapsed ?? 0) >= 3)).length
  if (summary.stopped !== bad + late.length > 0) return 'failure hidden'
  if (timedOut !== late.length || rows.some(row => (summary.units[row.unit].is === 'timedOut') !== late.includes(row))) return 'timeout mixed with a failure'
  if (failed !== bad) return 'failure hidden'
  if (rows.some(row => summary.units[row.unit].elapsed !== (row.elapsed ?? null))) return 'time invented or lost'
  // Counted by hand: a time is a duration only if that unit was delivered.
  if (JSON.stringify(Object.entries(summary.durations).sort()) !== JSON.stringify(proven.map(row => [row.unit, row.elapsed]).sort())) return 'time without a delivery used as a duration'
  if (missing !== rows.filter(row => row.result == null).length) return 'missing report hidden'
  if (summary.unknownExposure !== rows.filter(row => row.served == null).length || summary.mismatchedExposure !== rows.filter(row => row.served != null &&
    row.served !== assigned(row.unit)).length) return 'exposure hidden'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0, best = 0
  // Rows are keyed by unit, so the order of arrival is not a new state.
  const key = (s: State) => JSON.stringify([s.issued, s.approved, s.closed, ...order.map(unit => s.rows[unit] ?? 0)])
  for (const before of queue) for (const action of actions) {
    if (stopAt && found.has(stopAt)) break
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is)
    best = Math.max(best, next.answer.summary?.verified ?? 0)
    const fault = broken(before, action, next.state, next.answer), name = key(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, best, found: [...found].sort() }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers: answers.map(({ is }) => is), summary: answers.at(-1)!.summary }
}
const issue = (unit: string): Action => ({ do: 'issue', unit }), total: Action = { do: 'summarize' }

test('BO-05 allowed: three units, each verified on its own build', () => {
  const { summary, answers } = run([issue('u1'), imported('u1', good('u1')), issue('u2'), imported('u2', good('u2')), issue('u3'), imported('u3', good('u3')), total])
  assert.deepEqual([summary!.assigned, summary!.verified, summary!.knownCost, summary!.stopped], [3, 3, 3, false])
  assert.ok(!answers.includes('no budget'))
})

test('BO-05 refused: a pass, a timeout and an absent report are one of three, and the timeout stops the study', () => {
  const { summary, answers } = run([issue('u1'), imported('u1', good('u1')), imported('u1', good('u1')), issue('u2'), issue('u3'), imported('u2', timeout('u2')), issue('u4'), total])
  assert.deepEqual(answers.slice(1, 3).concat(answers[6]), ['recorded', 'already recorded', 'stopped'])
  assert.deepEqual(summary, { assigned: 3, verified: 1, failed: 0, timedOut: 1, missing: 1, unverified: 0, mismatchedExposure: 0, unknownExposure: 1, unknownCost: 2, knownCost: 1, stopped: true,
    units: { u1: { is: 'verified', elapsed: 1 }, u2: { is: 'timedOut', elapsed: 2 }, u3: { is: 'missing', elapsed: null } }, durations: { u1: 1 } })
  // Warm was assigned and cold was served.
  const other = run([issue('u1'), imported('u1', first[2]), total]).summary!
  assert.deepEqual([other.assigned, other.verified, other.mismatchedExposure], [1, 0, 1])
  assert.deepEqual(run([issue('u1'), imported('u1', good('u1'), 'other'), imported('u2', good('u2')), imported('u1', good('u1')), imported('u1', first[2]), imported('u1',
    first[10])]).answers.slice(1),
    ['mismatchedSpec', 'not issued', 'recorded', 'conflictingTrial', 'conflictingTrial'])
  for (const part of ['trial', 'result', 'served', 'evidence', 'elapsed', 'cost'] as const) assert.equal(run([issue('u1'), imported('u1', { ...good('u1'),
    [part]: undefined })]).answers[1], 'invalid', part)
  for (const bad of [{ elapsed: -1 }, { cost: NaN }, { cost: Infinity }, { elapsed: Infinity }]) assert.equal(run([issue('u1'), imported('u1', { ...good('u1'), ...bad })]).answers[1], 'invalid')
    assert.equal(run([issue('u9')]).answers[0], 'unknown unit')
  // The same trial ID on two units, with two served builds. The second one is refused in either order.
  const twice = [imported('u1', { ...good('u1'), trial: 'X' }), imported('u2', { ...good('u2'), trial: 'X' })]
  for (const [one, two] of [twice, [...twice].reverse()]) assert.deepEqual(run([issue('u1'), issue('u2'), one, two]).answers.slice(2), ['recorded', 'conflictingTrial'])
  // A pass exactly at the time limit is in time, and a cost of zero is known.
  const edge = run([issue('u1'), imported('u1', { ...good('u1'), elapsed: 2, cost: 0 }), issue('u2'), total])
  assert.deepEqual([edge.answers[2], edge.summary!.verified, edge.summary!.unknownCost], ['issued', 1, 1])
})

test('BO-05 regression: a timeout and a failure with the same time stay apart, and neither time is a duration', () => {
  const end = (result: 'fail' | 'timeout', elapsed: number | null, weaker?: Weaker) =>
    run([issue('u1'), imported('u1', { ...good('u1'), result, evidence: null, elapsed }), issue('u2'), total], weaker)
  for (const elapsed of [2, null]) {
    const failure = end('fail', elapsed), timeout = end('timeout', elapsed), names = ['assigned', 'verified', 'failed', 'timedOut', 'stopped', 'units', 'durations'] as const
    assert.deepEqual(names.map(name => failure.summary![name]), [1, 0, 1, 0, true, { u1: { is: 'failed', elapsed } }, {}])
    assert.deepEqual(names.map(name => timeout.summary![name]), [1, 0, 0, 1, true, { u1: { is: 'timedOut', elapsed } }, {}])
    // Both stop the study, because both count for the failure limit.
    assert.deepEqual([failure.answers[2], timeout.answers[2]], ['stopped', 'stopped'])
    assert.deepEqual(end('fail', elapsed, 'a timeout is a failure').summary, end('timeout', elapsed, 'a timeout is a failure').summary)
  }
})

test('BO-05 recovery: a reopened worksheet keeps the lost unit, and a late price completes its row', () => {
  const { answers, summary } = run([issue('u1'), issue('u2'), { do: 'reopen' }, issue('u2'), issue('u3'), imported('u1', first[1]), issue('u3'), imported('u1', good('u1')), issue('u3'),
    { do: 'reopen' }, total])
  assert.deepEqual(answers.slice(3), ['already issued', 'no budget', 'recorded', 'no budget', 'completed', 'issued', 'open', 'summary'])
  assert.deepEqual([summary!.assigned, summary!.verified, summary!.missing, summary!.unknownCost], [3, 1, 2, 2])
  // A pass without its time holds the study. The time arrives, and it was too late.
  const open: Action[] = [issue('u1'), imported('u1', first[6]), issue('u2'), imported('u1', first[5]), issue('u2')]
  assert.deepEqual(run(open).answers.slice(1), ['recorded', 'held', 'completed', 'stopped'])
  assert.equal(run(open.slice(0, 3), 'a pass without its time is no risk').answers.at(-1), 'issued')
  assert.deepEqual(run([issue('u1'), { do: 'revoke' }, issue('u2'), imported('u1', good('u1'))]).answers.slice(2), ['denied', 'recorded'])
})

test('BO-05 bounded: every order of assignments, reports, endings and summaries', () => {
  const { states, steps, answers, best, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps, best], [1_361, 43_553, 4])
  for (const outcome of ['issue issued', 'issue already issued', 'issue denied', 'issue ended', 'issue out of order', 'issue stopped', 'issue held', 'issue no budget', 'import recorded',
    'import completed', 'import invalid',
    'import already recorded', 'import conflictingTrial', 'import mismatchedSpec', 'import not issued', 'summarize summary']) assert.ok(answers.has(outcome), outcome)
})

test('BO-05 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'count reports only': 'wrong denominator', 'count the plan': 'wrong denominator', 'any pass': 'false delivery', 'evidence not needed': 'false delivery',
      'served build not needed': 'false delivery',
    'late pass counts': 'false delivery', 'any study': 'row of another study', 'unissued row': 'row without an assignment', 'second trial replaces': 'trial replaced',
      'last row wins': 'evidence changed',
    'unknown cost is zero': 'over budget', 'ignore failures': 'issued after a failure', 'ignore permission': 'issued without permission', 'ignore the end': 'issued after the end',
    'any order': 'frozen order broken', 'summary issues the next unit': 'hidden start', 'a timeout is only missing': 'failure hidden', 'another build is unknown': 'exposure hidden',
    'an open outcome is no risk': 'issued while a failure was possible', 'a pass without its time is no risk': 'issued while a failure was possible',
      'verified units are swapped': 'wrong unit named',
    'a broken report counts': 'broken report saved', 'one trial serves two units': 'one trial counted twice', 'spend the last reserve twice': 'over budget',
    'a timeout is a failure': 'timeout mixed with a failure', 'every time is a duration': 'time without a delivery used as a duration', 'a missing time is the limit': 'time invented or lost',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  assert.ok(explore('unknown cost is zero', 'unknown cost hidden').found.includes('unknown cost hidden'))
  // The visible harm: a machine is lost with its report, and one of two looks like all.
  const path: Action[] = [issue('u1'), issue('u2'), imported('u1', good('u1')), total]
  const rate = (weaker?: Weaker) => { const { verified, assigned: all } = run(path, weaker).summary!; return verified + ' of ' + all }
  assert.deepEqual([rate(), rate('count reports only')], ['1 of 2', '1 of 1'])
})

const [warm, cold] = plan.units
const changed: Partial<Plan>[] = [{ question: 'Other?' }, { design: 'multi-arm' }, { units: plan.units.slice(0, 2) }, { builds: { warm: 'w2', cold: 'c1' } }, { metric: 'delivery v2' },
  { harness: 'tests v2' }, { base: 'b2' }, { seed: 8 }, { cutoff: 3 }, { maxFailures: 1 }, { budget: 6 }]
const unsound: Partial<Plan>[] = [...(['cutoff', 'maxFailures', 'budget', 'seed'] as const).flatMap(name => [NaN, Infinity, -1, 0.5].map(value => ({ [name]: value }))),
  ...(['question', 'metric', 'harness', 'base'] as const).map(name => ({ [name]: ' ' })), { builds: { warm: '', cold: 'c1' } }, { units: [] }, { units: [warm, warm] }, { units: [warm] },
  { units: [warm, { ...cold, arm: 'warm' }] }, { units: [warm, { ...cold, unit: '' }] }, { units: [{ ...warm, pair: '' }, { ...cold, pair: '' }] },
  ...fields.map(name => ({ [name]: undefined }))]
// Judged by hand: which plans hold the same choices, which hold others, and which have no working limit.
function freezeAll(weaker?: WeakerPlan) {
  const found = new Set<string>(), first = freeze(plan, weaker)
  for (const units of [[...plan.units].reverse(), [plan.units[2], warm, plan.units[3], cold]]) if (freeze({ ...plan, units }, weaker) !== first) found.add('same choices, other digest')
  const digests = [first, ...changed.map(change => freeze({ ...plan, ...change }, weaker))]
  if (new Set(digests).size < digests.length || digests.includes('invalid')) found.add('changed choice, same digest')
  for (const change of unsound) if (freeze({ ...plan, ...change }, weaker) !== 'invalid') found.add('study without a working limit')
  return found
}

test('BO-05 bounded: each changed choice gives a new digest, and a seed gives one order', () => {
  assert.deepEqual([[...freezeAll()], changed.length, unsound.length], [[], 11, 38])
  assert.deepEqual(changed.map(change => Object.keys(change)[0]), fields)
  assert.equal(freeze(Object.fromEntries(Object.entries(plan).reverse()) as Plan), digest)
  // The weaker digest forgets one field. Then a changed study accepts the old rows.
  for (const field of fields) assert.ok(freezeAll(`forget ${field}`).has('changed choice, same digest'), field)
  for (const [weaker, fault] of Object.entries({ 'any number is a limit': 'study without a working limit', 'the listed order counts': 'same choices, other digest',
    'an empty text is fine': 'study without a working limit', 'an incomplete pair is fine': 'study without a working limit' })) assert.ok(freezeAll(weaker as WeakerPlan).has(fault), weaker)
  // Zero is a working limit, one build for both arms is allowed, and other designs need no pairs.
  for (const change of [{ maxFailures: 0, budget: 0, cutoff: 0, seed: 0 }, { builds: { warm: 'w1', cold: 'w1' } }, { design: 'multi-arm' as const,
    units: [warm] }]) assert.notEqual(freeze({ ...plan, ...change }), 'invalid')
  assert.deepEqual(order, orderPairs(plan))
  const orders = new Set<string>()
  for (let seed = 0; seed < 200; seed++) {
    const got = orderPairs({ ...plan, seed })
    assert.deepEqual(orderPairs({ ...plan, seed, units: [...plan.units].reverse() }), got)
    assert.deepEqual([[...got].sort(), got.slice(0, 2).every(unit => ['u1', 'u2'].includes(unit)) || got.slice(2).every(unit => ['u1', 'u2'].includes(unit))], [order, true])
    orders.add(got.join())
  }
  assert.equal(orders.size, 8)
})

// One measured value for each unit. null: no value was reported.
export type Comparison = 'halted' | 'invalid' | { method: 'descriptive' | 'statistics owner', pairs: { pair: string, difference: number | null }[], gaps: string[] }
export type WeakerReport = 'a gap is zero' | 'drop the gap' | 'every design goes to statistics' | 'ignore the study'
// The design comes from the frozen plan, never from the caller. Every planned unit has a value or null.
/** Compares the arms of one frozen study and shows every gap. */
export function compare(study: Plan, frozen: string, values: Readonly<Record<string, number | null>>, weaker?: WeakerReport): Comparison {
  if (freeze(study) !== frozen && weaker !== 'ignore the study') return 'halted'
  const names = study.units.map(row => row.unit).sort()
  if (freeze(study) === 'invalid' || Object.keys(values).sort().join() !== names.join() || names.some(name => values[name] !== null && !Number.isFinite(values[name]))) return 'invalid'
  const gaps = names.filter(name => values[name] === null)
  if (study.design === 'independent-two-group') return { method: 'statistics owner', pairs: [], gaps }
  const value = (pair: string, arm: Arm) => { const row = study.units.find(item => item.pair === pair && item.arm === arm); return (row &&
    values[row.unit]) ?? (weaker === 'a gap is zero' ? 0 : null) }
  const pairs = [...new Set(study.units.map(row => row.pair))].sort().map(pair => {
    const warm = value(pair, 'warm'), cold = value(pair, 'cold')
    return { pair, difference: warm === null || cold === null ? null : warm - cold }
  })
  return { method: weaker === 'every design goes to statistics' ? 'statistics owner' : 'descriptive',
    pairs: weaker === 'drop the gap' ? pairs.filter(row => row.difference !== null) : pairs, gaps: weaker === 'drop the gap' ? [] : gaps }
}

function compareAll(weaker?: WeakerReport) {
  const found = new Set<string>(), numbers = [null, 0, 1, 2]
  let count = 0, full = 0
  for (const design of ['paired', 'multi-arm', 'independent-two-group'] as const) for (const changed of [false, true]) for (let n = 0; n < 256; n++) {
    count++
    const list = ['u1', 'u2', 'u3', 'u4'].map((_, i) => numbers[(n >> (2 * i)) & 3]), values = { u4: list[3], u2: list[1], u1: list[0], u3: list[2] }, study = { ...plan, design }
    const got = compare(changed ? { ...study, harness: 'tests v2' } : study, freeze(study), values, weaker)
    if (changed) { if (got !== 'halted') found.add('another study compared'); continue }
    assert.ok(typeof got === 'object')
    if ((got.method === 'statistics owner') !== (design === 'independent-two-group')) found.add('unsupported verdict')
    if (got.gaps.join() !== ['u1', 'u2', 'u3', 'u4'].filter((_, i) => list[i] === null).join()) found.add('gap hidden')
    if (design === 'independent-two-group') continue
    if (got.pairs.map(row => row.pair).join() !== 'p1,p2') { found.add('gap hidden'); continue }
    for (const [i, { difference }] of got.pairs.entries()) {
      const warm = list[2 * i], cold = list[2 * i + 1]
      if ((difference === null) !== (warm === null || cold === null)) found.add('invented difference')
      else if (difference !== null) { full++; if (cold! + difference !== warm) found.add('invented difference') }
    }
  }
  return { count, full, found }
}

test('BO-05 bounded: every pair of values is compared, or its gap is shown', () => {
  const { count, full, found } = compareAll()
  assert.deepEqual([[...found], count, full], [[], 1_536, 576])
  assert.deepEqual(compare(plan, digest, { u1: 1, u2: null, u3: 2, u4: 1 }), { method: 'descriptive', pairs: [{ pair: 'p1', difference: null }, { pair: 'p2', difference: 1 }], gaps: ['u2'] })
  // A caller cannot turn a paired study into one with independent groups, leave a unit out or add one.
  assert.equal(compare({ ...plan, design: 'independent-two-group' }, digest, { u1: 1, u2: 1, u3: 1, u4: 1 }), 'halted')
  for (const values of [{}, { u1: 1, u2: 1, u3: 1 }, { u1: 1, u2: 1, u3: 1, u4: 1, u5: 1 }, { u1: 1, u2: 1, u3: 1, u4: NaN }] as Record<string, number>[]) assert.equal(compare(plan,
    digest, values), 'invalid')
})

test('BO-05 negative control: each weaker comparison claims too much', () => {
  for (const [weaker, fault] of Object.entries({ 'a gap is zero': 'invented difference', 'drop the gap': 'gap hidden', 'every design goes to statistics': 'unsupported verdict',
    'ignore the study': 'another study compared' } satisfies Record<WeakerReport, string>)) assert.ok(compareAll(weaker as WeakerReport).found.has(fault), weaker)
})
