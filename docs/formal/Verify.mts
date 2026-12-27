// docs/spec/verify.md · docs/research/2026-12-26-proof-review/README.md · #9544
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'Verify',
  scope: 'Explain one approved four-case rule. Only the project and attempt selected by the trusted reader can contribute an example.',
  assumptions: [
    'Each plan revision denotes immutable subject, input digest, operation, environment and method pins. Changing any one requires a new revision even if the evidence kind stays the same.',
    'The project approves the statement, assumptions, domain, harness, producer and tool independently. A reader authenticates the report, input identities and display-safe trace references.',
    'PR Check selects the run-qualified observation and attempt before the rule comparison. Tests supplies its assessment. The Dashboard supplies current access and clears retired views.',
    'The permitted case is reachable with both grants. The controlled defect wrongly admits one grant. A detector must reject it for that reason.',
  ],
  invariants: [
    'A historical example cannot report a PR result. A different producer, changed plan or stale attempt contributes no trace or positive claim.',
    'One job can change its domain between attempts. A dispute within one earlier domain prevents a positive claim until that attempt has one canonical report.',
    'A positive display needs each approved input exactly once, an exercised witness, the intended failure of the broken variant and no unresolved premise.',
    'A real counterexample takes precedence over an intentional fault. Show scope, evidence kind, limits and relevant warnings even when native checks passed.',
  ],
  progress: 'When the trusted reader supplies a matching new result, the next projection explains it. Missing evidence stays visible without starting a checker.',
  exclusions: [
    'The finite example does not authenticate reports, choose attempts, assess required cases, establish general theorems, test code or decide landing. Live mount privacy and accessible rendering require separate tests.',
  ],
  tickets: { '#9544': 'Inspect the selected claim and its limits, preserving native warnings and the distinction between an actual failure and a deliberate negative control.' },
} as const

// One gate with two independent prerequisites. The labels represent input
// identities established by the trusted reader, not worker-provided row names.
const domain = ['neither', 'first', 'second', 'both'] as const
type Input = typeof domain[number]
type Plan = {
  project: 'factory' | 'product'
  producer: 'owner' | 'other'
  revision: 1 | 2
  rule: 'both' | 'either'
  kind: 'model' | 'bounded' | 'fixture'
  checker: 1 | 2
  harness: 1 | 2
  assumptions: 'independent' | 'coupled'
  domain: 'four' | 'two'
  outside: 'host' | 'storage'
}
type Observation = { observationId: 'run-1' | 'run-2' | 'other', attempt: 1 | 2 }
type Selection = (Observation & { view: 'history' | 'PR' }) | { view: 'PR', attempt: 'waiting' | 'unknown' }
type Report = Observation & {
  plan: Plan
  assessment: 'passed' | 'failed' | 'unverified' | 'invalid'
  inputs: readonly Input[], complete: boolean, witness: boolean
  control: 'rejected-first' | 'missed' | 'crashed'
  warning: 'none' | 'unreachable-helper' | 'unresolved-premise'
  violation?: Input
}
type Detail = {
  view: Selection['view'], claim: Plan, status: 'qualified' | 'violated' | 'unverified' | 'waiting'
  warnings: string[], covered?: number, path?: { kind: 'failure' | 'control', input: Input }
}
type Approved = Plan & { rule: 'both', assumptions: 'independent', domain: 'four' }
const rule: Approved = {
  project: 'factory', producer: 'owner', revision: 1, rule: 'both', kind: 'model',
  checker: 1, harness: 1, assumptions: 'independent', domain: 'four', outside: 'host',
}
const green: Report = {
  plan: rule, observationId: 'run-1', attempt: 1, assessment: 'passed', inputs: domain, complete: true,
  witness: true, control: 'rejected-first', warning: 'none',
}
const current = { view: 'PR', observationId: 'run-1', attempt: 1 } as const

export function decide(plan: Approved, selection: Selection, allowed: boolean, report?: Report): Detail | undefined {
  if (!allowed) return
  const warnings: string[] = []
  const result: Detail = { view: selection.view, claim: plan, warnings, status: 'unverified' }
  if (selection.attempt === 'waiting') return { ...result, status: 'waiting' }
  if (!report || selection.attempt !== report.attempt || selection.observationId !== report.observationId ||
      report.plan.project !== plan.project || report.plan.producer !== plan.producer) {
    return { ...result, warnings: ['matching report unavailable'] }
  }
  for (const field of Object.keys(plan) as (keyof Plan)[]) {
    if (plan[field] !== report.plan[field]) warnings.push(field + ' changed')
  }
  if (warnings.length) return result
  if (report.assessment === 'invalid') return { ...result, warnings: ['conflicting evidence'] }

  const covered = new Set(report.inputs)
  result.covered = covered.size
  if (report.warning !== 'none') warnings.push(report.warning)
  if (covered.size !== report.inputs.length) warnings.push('duplicate input')
  if (!report.complete || report.inputs.length !== domain.length || !domain.every(input => covered.has(input))) {
    warnings.push('incomplete domain')
  }
  if (!report.witness || !covered.has('both')) warnings.push('missing witness')
  if (report.control !== 'rejected-first') warnings.push('missing negative control')

  if (report.assessment === 'failed') {
    result.status = 'violated'
    if (report.violation && covered.has(report.violation)) result.path = { kind: 'failure', input: report.violation }
    else warnings.push('missing failure example')
    return result
  }
  if (report.violation) warnings.push('conflicting example')
  if (report.assessment === 'passed' && warnings.every(w => w === 'unreachable-helper')) {
    result.status = 'qualified'
    result.path = { kind: 'control', input: 'first' }
  }
  return result
}

test('Verify · a changed domain does not clear competing reports for one prior attempt', () => {
  const latest: Report = { ...green, observationId: 'run-2', attempt: 2 }
  const selection = { view: 'PR', observationId: latest.observationId, attempt: latest.attempt } as const
  const projected = (history: Report[], currentOnly = false) => {
    const reports = history.filter(r => !currentOnly || r.plan.domain === rule.domain)
    const conflict = reports.some(a => reports.some(b =>
      a.attempt === b.attempt && a.plan.domain === b.plan.domain && a.observationId !== b.observationId))
    const selected = reports.find(r => r.observationId === selection.observationId)
    return decide(rule, selection, true, conflict && selected ? { ...selected, assessment: 'invalid' } : selected)
  }
  let checked = 0, hidden = 0
  for (const domain of ['two', 'four'] as const) for (const assessment of ['passed', 'failed'] as const) {
    const first = { ...green, plan: { ...rule, domain } }
    const rival: Report = { ...first, observationId: 'other', assessment }
    for (const [a, b] of [[first, rival], [rival, first]]) {
      for (const history of [[a, b, latest], [a, latest, b], [latest, a, b]]) {
        const result = projected(history)
        assert.equal(result?.status, 'unverified')
        assert.equal(result?.path, undefined)
        if (projected(history, true)?.status === 'qualified') hidden++
        checked++
      }
      assert.equal(projected([a, latest, a])?.status, 'qualified')
    }
  }
  assert.deepEqual({ checked, hidden }, { checked: 24, hidden: 12 })
})

test('Verify · keep historical success separate while the selected job waits, shrinks and recovers', () => {
  const old = decide(rule, { ...current, view: 'history' }, true, green)
  assert.equal(old?.view, 'history')
  assert.equal(old?.status, 'qualified')
  const rerun = { ...current, attempt: 2 } as const
  const otherRun = decide(rule, { ...current, observationId: 'run-2' }, true, green)
  assert.equal(otherRun?.status, 'unverified')
  assert.equal(otherRun?.path, undefined)
  assert.equal(decide(rule, { view: 'PR', attempt: 'waiting' }, true, green)?.status, 'waiting')
  assert.equal(decide(rule, rerun, true, green)?.status, 'unverified')
  const shrink: Report = { ...green, attempt: 2, plan: { ...rule, domain: 'two' }, inputs: ['neither', 'both'] }
  const short = decide(rule, rerun, true, shrink)
  assert.equal(short?.status, 'unverified')
  assert.ok(short?.warnings.includes('domain changed'))
  assert.equal(short?.path, undefined)
  const restored = decide(rule, rerun, true, { ...green, attempt: 2 })
  assert.equal(restored?.status, 'qualified')
  assert.deepEqual(restored?.path, { kind: 'control', input: 'first' })
})

test('Verify · no report data after revocation, a different producer, a changed pin or a disputed observation', () => {
  const failure = { ...green, assessment: 'failed', violation: 'second' } as const
  assert.equal(decide(rule, current, false, failure), undefined)
  const drift: Partial<Plan>[] = [
    { project: 'product' }, { producer: 'other' }, { revision: 2 }, { rule: 'either' },
    { kind: 'bounded' }, { checker: 2 }, { harness: 2 }, { assumptions: 'coupled' },
    { domain: 'two' }, { outside: 'storage' },
  ]
  for (const patch of drift) {
    const shown = decide(rule, current, true, { ...failure, plan: { ...rule, ...patch } })
    assert.equal(shown?.status, 'unverified')
    assert.equal(shown?.path, undefined)
    assert.equal(shown?.covered, undefined)
    assert.ok(shown?.warnings.length)
  }
  assert.equal(decide(rule, current, true, { ...failure, assessment: 'invalid' })?.path, undefined)
  assert.equal(decide(rule, current, true, { ...failure, assessment: 'passed' })?.status, 'unverified')
  assert.equal(decide(rule, current, true)?.status, 'unverified')
})

test('Verify · show an early real failure over the deliberate defect. Keep warnings on a qualified check.', () => {
  const early = decide(rule, current, true, {
    ...green, assessment: 'failed', complete: false, inputs: ['second'], witness: false, violation: 'second',
  })
  assert.equal(early?.status, 'violated')
  assert.equal(early?.covered, 1)
  assert.deepEqual(early?.path, { kind: 'failure', input: 'second' })
  assert.ok(early?.warnings.includes('incomplete domain'))
  const warning = decide(rule, current, true, { ...green, warning: 'unreachable-helper' })
  assert.equal(warning?.status, 'qualified')
  assert.deepEqual(warning?.warnings, ['unreachable-helper'])
  assert.equal(warning?.claim.kind, 'model')
  assert.equal(warning?.claim.outside, 'host')
})

test('Verify · exhaust 2,304 projections of one selected report across all four-case subsets', () => {
  const positive: string[] = []
  let n = 0
  for (let mask = 0; mask < 16; mask++) {
    const inputs = domain.filter((_, index) => mask & (1 << index))
    for (const complete of [false, true]) for (const witness of [false, true]) {
      for (const control of ['rejected-first', 'missed', 'crashed'] as const) {
        for (const warning of ['none', 'unreachable-helper', 'unresolved-premise'] as const) {
          for (const assessment of ['passed', 'failed', 'unverified', 'invalid'] as const) {
            const shown = decide(rule, current, true, { ...green, inputs, complete, witness, control, warning, assessment })
            if (shown?.status === 'qualified') positive.push([mask, complete, witness, control, warning, assessment].join(' '))
            assert.equal(shown?.status === 'violated', assessment === 'failed')
            n++
          }
        }
      }
    }
  }
  assert.equal(n, 2_304)
  assert.deepEqual(positive, [
    '15 true true rejected-first none passed',
    '15 true true rejected-first unreachable-helper passed',
  ])
})

test('Verify · negative control: four reported runs can hide an untested combination', () => {
  const repeated: Report = { ...green, inputs: ['first', 'first', 'second', 'both'] }
  const check = (inspect: typeof decide) => {
    const shown = inspect(rule, current, true, repeated)
    assert.equal(shown?.status, 'unverified', 'Four rows must cover four different inputs')
    assert.equal(shown.covered, 3)
    assert.equal(shown.path, undefined)
  }
  check(decide)
  const countOnly: typeof decide = (plan, selection, allowed, report) =>
    decide(plan, selection, allowed, report?.inputs.length === 4 ? { ...report, inputs: domain } : report)
  assert.throws(() => check(countOnly), { code: 'ERR_ASSERTION', message: /four different inputs/ })
})

test('Verify · only the 24 permutations of the four distinct inputs qualify among 1,365 lists', () => {
  // Independent criterion: exactly one occurrence of each approved input.
  let lists = 0, accepted = 0
  function visit(inputs: Input[]) {
    const shown = decide(rule, current, true, { ...green, inputs })
    const onceEach = domain.every(need => inputs.filter(actual => actual === need).length === 1)
    assert.equal(shown?.status === 'qualified', onceEach, inputs.join(','))
    if (onceEach) accepted++
    lists++
    if (inputs.length < 5) for (const input of domain) visit([...inputs, input])
  }
  visit([])
  assert.equal(lists, 1_365)
  assert.equal(accepted, 24)
  const duplicate = [...domain, 'first'] as const
  assert.equal(new Set(duplicate).size, 4)
  const rejected = decide(rule, current, true, { ...green, inputs: duplicate })
  assert.equal(rejected?.status, 'unverified')
  assert.ok(rejected?.warnings.includes('duplicate input'))
  assert.equal(rejected?.path, undefined)
})

test('Verify · a selected failure survives missing or unobserved example input without inventing a path', () => {
  const failed: Report = {
    ...green, assessment: 'failed', inputs: ['second'], complete: false, violation: 'first',
    warning: 'unresolved-premise',
  }
  const check = (inspect: typeof decide) => {
    for (const violation of ['first', undefined] as const) {
      const result = inspect(rule, current, true, { ...failed, violation })
      assert.equal(result?.status, 'violated')
      assert.equal(result?.path, undefined, 'Failure path must have an observed input')
      assert.ok(result?.warnings.includes('missing failure example'))
      assert.ok(result.warnings.includes('unresolved-premise'))
    }
  }
  check(decide)
  const trustLabel: typeof decide = (plan, selection, allowed, report) => {
    const result = decide(plan, selection, allowed, report)
    if (result?.status === 'violated' && report?.violation) result.path = { kind: 'failure', input: report.violation }
    return result
  }
  assert.throws(() => check(trustLabel), { code: 'ERR_ASSERTION', message: /Failure path/ })
})
