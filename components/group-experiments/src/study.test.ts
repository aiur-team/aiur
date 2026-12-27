import assert from 'node:assert/strict'
import test from 'node:test'
import { defineStudy, type StudyPlan } from './study.ts'

// Synthetic references and planned units. There is no trial, approval or observed delivery.
const plan: StudyPlan = {
  question: 'Do warm checkouts deliver sooner?', design: 'paired', base: 'revision-A',
  specDigest: 'factory-protocol-v1', metric: 'time-to-verification/v1', harnessDigest: 'tests-v1',
  seed: 30, cutoffMs: 60_000, maxFailures: 0, budgetMicros: 0, stopRule: 'stop after first failure',
  units: [
    { unitId: 'u1', pairId: 'A', assigned: 'warm', expectedBuildDigest: 'w1' },
    { unitId: 'u2', pairId: 'A', assigned: 'cold', expectedBuildDigest: 'c1' },
    { unitId: 'u3', pairId: 'B', assigned: 'warm', expectedBuildDigest: 'w1' },
    { unitId: 'u4', pairId: 'B', assigned: 'cold', expectedBuildDigest: 'c1' },
  ],
}

function preview(input: StudyPlan) {
  const result = defineStudy(input)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('seed 30 reproduces both pairs after reopening. Replacing one acceptance test rejects the old rows', () => {
  const original = preview(plan)
  // Independently encoded study-v1 worksheet, checked with sha256sum.
  assert.equal(original.studyDigest, '531d3994cfec9f39d70056ff1606e30d2978c120cd5fc21c40d7a57d145a51d5')
  assert.deepEqual(original.order, ['u1', 'u2', 'u3', 'u4'])
  const saved = JSON.parse(JSON.stringify(original))
  const rows = saved.order.map((unitId: string) => ({ unitId, studyDigest: saved.studyDigest }))
  const reopened = { ...saved.plan, units: saved.plan.units.reverse() }
  assert.deepEqual(defineStudy(reopened, rows), original)
  const changed = { ...reopened, harnessDigest: 'tests-v2' }
  assert.notEqual(preview(changed).studyDigest, original.studyDigest)
  assert.equal(defineStudy(changed, rows), 'mismatchedSpec')
  assert.deepEqual(defineStudy(plan, rows), original)
})

test('pair order comes from the seed. All eight possible orders appear, each with two adjacent arms', () => {
  const seen = new Set<string>()
  for (let seed = 0; seed < 200; seed++) {
    const input = { ...plan, seed }
    const frozen = preview(input)
    const units = [plan.units[3], plan.units[1], plan.units[0], plan.units[2]]
    assert.deepEqual(preview({ ...input, units }), frozen)
    seen.add(frozen.order.join('/'))
  }
  const expected = new Set<string>()
  for (const a of ['u1/u2', 'u2/u1']) for (const b of ['u3/u4', 'u4/u3']) {
    expected.add(a + '/' + b)
    expected.add(b + '/' + a)
  }
  assert.deepEqual(seen, expected)
})

test('each frozen choice changes the digest even when the assignment order stays the same', () => {
  const original = preview(plan)
  const changes: Partial<StudyPlan>[] = [
    { question: 'Another question?' }, { design: 'multi-arm' }, { design: 'independent-two-group' },
    { specDigest: 'edited-prompt' },
    { metric: 'time-to-merge/v1' }, { harnessDigest: 'v2' }, { base: 'revision-B' },
    { rubricDigest: 'legibility-1' }, { seed: 31 }, { cutoffMs: 0 }, { maxFailures: 1 },
    { budgetMicros: 1 }, { stopRule: 'halt on quality gap' },
    { units: plan.units.slice(0, 2) },
    { units: plan.units.map(row => ({ ...row, unitId: row.unitId + '-new' })) },
    { units: plan.units.map(row => ({ ...row, pairId: row.pairId + '-new' })) },
    { units: plan.units.map(row => ({ ...row, assigned: row.assigned + '-new' })) },
    { units: plan.units.map(row => row.assigned === 'cold' ? { ...row, expectedBuildDigest: 'c2' } : row) },
  ]
  const digests = new Set([original.studyDigest])
  for (const change of changes) {
    const revised = { ...plan, ...change }
    const result = preview(revised)
    assert.match(result.studyDigest, /^[a-f0-9]{64}$/)
    assert.equal(defineStudy(revised, [result, original]), 'mismatchedSpec')
    digests.add(result.studyDigest)
  }
  assert.equal(digests.size, changes.length + 1)
  const multi = preview({ ...plan, design: 'multi-arm' })
  const independent = preview({ ...plan, design: 'independent-two-group' })
  assert.deepEqual(multi.order, independent.order)
  assert.equal(defineStudy(multi.plan, [independent]), 'mismatchedSpec')
})

test('a frozen worksheet owns each value. Property order and later mutations cannot change it', () => {
  const units = plan.units.map(row => ({ ...row }))
  const { units: _, ...settings } = plan
  const reordered = { units, ...settings }
  const frozen = preview(reordered)
  assert.deepEqual(frozen, preview(plan))
  assert.ok([frozen, frozen.plan, frozen.order, frozen.plan.units, ...frozen.plan.units].every(Object.isFrozen))
  units[0].pairId = 'changed'
  units.reverse()
  assert.deepEqual(frozen, preview(plan))
  assert.equal(Object.isFrozen(units), false)
  assert.deepEqual(Object.keys(frozen).sort(), ['order', 'plan', 'studyDigest'])
})

test('malformed limits, an incomplete pair or an unsupported field cannot define a study', () => {
  const [warm, cold] = plan.units
  for (const field of Object.keys(plan)) {
    const altered = { ...plan, [field]: undefined }
    assert.equal(defineStudy(altered), 'invalid', field)
  }
  for (const field of ['budgetMicros', 'maxFailures', 'cutoffMs', 'seed']) {
    for (const value of [0.5, -1, NaN, Infinity, 2 ** 53, '1']) assert.equal(defineStudy({ ...plan, [field]: value }), 'invalid')
  }
  for (const field of ['question', 'base', 'metric', 'specDigest', 'rubricDigest', 'harnessDigest', 'stopRule']) {
    assert.equal(defineStudy({ ...plan, [field]: ' ' }), 'invalid')
  }
  for (const change of [
    { design: 'other' }, { issue: true }, { units: [] }, { units: [warm] }, { units: [warm, warm] },
    { units: [warm, { ...cold, unitId: warm.unitId }] },
    { units: [warm, { ...cold, assigned: warm.assigned }] }, { units: [warm, { ...cold, pairId: 'B' }] },
    { units: [warm, { ...cold, arm: 'other' }] }, { units: [warm, { ...cold, unitId: '' }] },
    { units: [warm, { ...cold, expectedBuildDigest: '' }] }, { units: [warm, null] },
    { units: plan.units.map(row => row.unitId === 'u4' ? { ...row, assigned: 'extra' } : row) },
    { units: [warm, cold, { ...cold, unitId: 'extra' }] },
  ]) assert.equal(defineStudy({ ...plan, ...change } as StudyPlan), 'invalid')
  assert.equal(defineStudy(Object.create(plan)), 'invalid')
  assert.equal(defineStudy(plan, [{ studyDigest: '' }]), 'mismatchedSpec')
  assert.equal(defineStudy(plan, Array(1)), 'mismatchedSpec')
  assert.equal(typeof defineStudy({ ...plan, cutoffMs: 0, maxFailures: 0, budgetMicros: 0, seed: 0 }), 'object')
})

test('pin a legibility rubric before comparing clips. Abstentions and unrated rows stay with the original plan', () => {
  const clips = { ...plan, metric: 'legibility/v1', rubricDigest: 'contrast-v1' }
  const original = preview(clips)
  const observations = [
    { studyDigest: original.studyDigest, unitId: 'u1', rating: 'abstain' },
    { studyDigest: original.studyDigest, unitId: 'u2', rating: null },
  ]
  const before = structuredClone(observations)
  assert.deepEqual(defineStudy(clips, observations), original)
  const altered = { ...clips, rubricDigest: 'contrast-v2' }
  assert.equal(defineStudy(altered, observations), 'mismatchedSpec')
  assert.deepEqual(observations, before)
})

test('SIZE-23: optional guide and no guide share one build. Preserve the distinction without observing outcomes', () => {
  const units = ['guide', 'plain'].map(assigned => ({
    unitId: 'local/' + assigned, assigned, pairId: 'local-fix', expectedBuildDigest: 'same-build',
  }))
  const guide = { ...plan, units, specDigest: 'required-instructions-v1', metric: 'time-to-verification/v1' }
  const frozen = preview(guide)
  const prior = { studyDigest: frozen.studyDigest, deliveredHash: null, verificationMs: null, merged: true }
  assert.deepEqual(defineStudy(guide, [prior]), frozen)
  assert.equal(defineStudy({ ...guide, specDigest: 'new-mandatory-guide' }, [prior]), 'mismatchedSpec')
  assert.equal(defineStudy({ ...guide, metric: 'time-to-merge/v1' }, [prior]), 'mismatchedSpec')
})

test('three plans for a small local fix share one base, grader and total budget. Changing the grader breaks reuse', () => {
  const units = ['direct', 'one-repair', 'split'].map(assigned => ({
    unitId: 'fix/' + assigned, assigned, expectedBuildDigest: 'b1',
  }))
  const fix: StudyPlan = { ...plan, units, design: 'multi-arm', specDigest: 'single-file-repair-limit-1' }
  const frozen = preview(fix)
  assert.equal(frozen.plan.units.length, 3)
  assert.equal(frozen.plan.budgetMicros, 0)
  assert.equal(defineStudy({ ...fix, harnessDigest: 'grader-2' }, [frozen]), 'mismatchedSpec')
  const independent = preview({ ...fix, design: 'independent-two-group', units: units.slice(0, 2) })
  assert.deepEqual(independent.order.toSorted(), ['fix/direct', 'fix/one-repair'])
})

test('plain stored identities only. No executable reads and no inherited study can validate a row', () => {
  let calls = 0
  const getter = { get() { calls++; return 'edited' } }
  assert.equal(defineStudy(Object.defineProperty({ ...plan }, 'harnessDigest', getter)), 'invalid')
  assert.equal(defineStudy({ ...plan, units: Object.defineProperty([...plan.units], 0, getter) }), 'invalid')
  const frozen = preview(plan)
  assert.equal(defineStudy(plan, [Object.create(frozen)]), 'mismatchedSpec')
  assert.equal(defineStudy(plan, Object.defineProperty([frozen], 0, getter)), 'mismatchedSpec')
  assert.equal(defineStudy(plan, [Object.defineProperty({}, 'studyDigest', getter) as typeof frozen]), 'mismatchedSpec')
  assert.equal(calls, 0)
})
