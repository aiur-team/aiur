import assert from 'node:assert/strict'
import test from 'node:test'
import { defineStudy, type StudyPlan } from '../src/study.ts'
import type { Trial, TrialSheet } from '../src/trials.ts'
import { renderStudy } from './report.mts'
import { validateFrozenDesign, type FrozenRequest } from '../../experiment-statistics/src/design.ts'

// Paper worksheet only. No pilot, worker, registry or file access.
function fixture(design: StudyPlan['design'] = 'paired', arms = ['cold', 'warm', 'cold', 'warm']) {
  const units = arms.map((assigned, index) => ({
    assigned, expectedBuildDigest: 'build-' + index, unitId: 'u' + index,
    ...(design === 'paired' && { pairId: index < 2 ? 'edit' : 'open' }),
  }))
  const study = defineStudy({ question: 'Time to verification?', design, specDigest: 'duration-method-1',
    base: 'fixture-v1', metric: 'time-to-verification/v1', harnessDigest: 'tests-v1', seed: 30, cutoffMs: 10,
    maxFailures: 0, budgetMicros: 500, stopRule: 'stop after first failure', units })
  assert.ok(typeof study === 'object')
  const project = 'scratch'
  const issued = units.map(unit => ({ ...unit, studyDigest: study.studyDigest, project, id: 'i/' + unit.unitId }))
  const trials: Trial[] = issued.map(({ id, project, studyDigest, assigned, unitId, expectedBuildDigest }, i) => ({
    id, project, studyDigest, unitId, source: 'direct', trialId: 'trial-' + i,
    served: assigned, servedBuildDigest: expectedBuildDigest, result: 'pass',
    elapsedMs: [2, 1, 4, 3][i], costMicros: '25', evidence: 'receipts/' + unitId + '.txt',
  }))
  return { study, issued, project, complete: true, trials }
}

test('reopen two pairs, show a missing cost and signed differences, never request an independent verdict', async () => {
  const sheet = fixture()
  sheet.trials[1] = { ...sheet.trials[1], costMicros: null }
  const raw = JSON.stringify(sheet)
  let calls = 0
  const analyze = () => { calls++; return 'unavailable' as const }
  const report = await renderStudy(sheet, { analyze })
  assert.ok(typeof report === 'object')
  assert.equal(report.method, 'descriptive')
  assert.deepEqual(report.pairs.map(p => [p.pairId, p.differenceMs]), [['edit', -1], ['open', -1]])
  assert.match(report.markdown, /warm − cold/)
  assert.match(report.markdown, /u1.*unknown.*receipts\/u1.txt/)
  assert.match(report.markdown, /4 of 4 issued/)
  assert.equal(report.summary.unknownCost, 1)
  assert.deepEqual(await renderStudy(JSON.parse(raw), { analyze }), report)
  assert.equal(JSON.stringify(sheet), raw)
  assert.equal(calls, 0)
})

test('changing the specification halts comparison even with the original ID', async () => {
  const sheet = fixture()
  const study = { ...sheet.study, plan: { ...sheet.study.plan, specDigest: 'replacement' } }
  assert.equal(await renderStudy({ ...sheet, study }), 'mismatchedSpec')
})

function independent() {
  const sheet = fixture('independent-two-group', ['A', 'B', 'A', 'B'])
  const spec = {
    experiment_id: 'duration-study', design: 'independent-two-group', assignments: { A: ['u0', 'u2'], B: ['u1', 'u3'] },
    cutoff_ms: 10, min_samples: 3, primary_metrics: ['time-to-verification/v1'],
    metrics: [{ id: 'time-to-verification/v1', kind: 'duration', unit: 'ms', direction: 'lower_is_better', method: 'sample median' }],
  } as const
  const calls: unknown[][] = [], references: string[] = []
  const ports = {
    readSpec(digest: string) {
      references.push(digest)
      return digest === 'duration-method-1' ? spec : undefined
    },
    analyze(plan: unknown, snapshot: unknown, request: FrozenRequest) {
      calls.push([plan, snapshot, request])
      return validateFrozenDesign(plan, snapshot, request)
    },
  }
  return { sheet, spec, calls, references, ports }
}

test('the offline statistics owner receives exactly one complete two-group duration sample', async () => {
  const { sheet, spec, calls, references, ports } = independent()
  const report = await renderStudy(sheet, ports)
  assert.ok(typeof report === 'object')
  assert.equal(report.method, 'statistics owner')
  assert.deepEqual(references, ['duration-method-1'])
  assert.deepEqual(calls, [[spec, {
    experiment_id: 'duration-study', groups: ['A', 'B'],
    metrics: { 'time-to-verification/v1': { kind: 'duration', rows: [
      { unit_id: 'u0', group: 'A', value: 2, censored: false },
      { unit_id: 'u1', group: 'B', value: 1, censored: false },
      { unit_id: 'u2', group: 'A', value: 4, censored: false },
      { unit_id: 'u3', group: 'B', value: 3, censored: false },
    ] } },
  }, { design: 'independent-two-group', family: ['time-to-verification/v1'] }]])
  assert.doesNotMatch(report.markdown, /winner|significant/i)
})

test('the third arm with no response stays in the report even if only two arms have observations', async () => {
  const sheet = fixture('multi-arm', ['A', 'B', 'C'])
  sheet.trials.pop()
  const { ports, references, calls } = independent()
  const report = await renderStudy(sheet, ports)
  assert.ok(typeof report === 'object')
  assert.equal(report.method, 'descriptive')
  assert.equal(report.summary.assigned, 3)
  assert.equal(report.summary.verified, 2)
  assert.match(report.markdown, /\| C \| 1 \| 1 \| 0 \| 0 \| 0 \| 1 \| 0 \|/)
  assert.deepEqual(report.gaps, ['u2'])
  assert.deepEqual([calls, references], [[], []])
})

test('history, partial registers, missing outcomes and withdrawals cannot submit surviving samples', async () => {
  const { sheet, ports, calls, references } = independent()
  const history = await renderStudy(sheet, { ...ports, history: true })
  assert.ok(typeof history === 'object')
  assert.match(history.markdown, /Before and after/)
  const incomplete: TrialSheet[] = [
    { ...sheet, complete: false },
    { ...sheet, issued: sheet.issued.slice(0, 3), trials: sheet.trials.slice(0, 3) },
    { ...sheet, trials: sheet.trials.slice(0, 3) },
  ]
  const patches: Partial<Trial>[] = [
    { result: 'missing' }, { result: 'fail' }, { result: 'timeout' }, { elapsedMs: null },
    { elapsedMs: 11 }, { served: null }, { servedBuildDigest: 'other' }, { servedBuildDigest: null },
    { served: 'B' }, { costMicros: null }, { costMicros: '501' }, { evidence: null },
  ]
  for (const change of patches) {
    incomplete.push({ ...sheet, trials: [{ ...sheet.trials[0], ...change }, ...sheet.trials.slice(1)] })
  }
  for (const input of incomplete) {
    const report = await renderStudy(input, ports)
    assert.ok(typeof report === 'object')
    assert.equal(report.summary.assigned, input.issued.length)
    assert.equal(report.method, 'descriptive')
    assert.match(report.markdown, /inconclusive/)
  }
  assert.deepEqual([calls, references], [[], []])
})

test('a changed statistics assignment, family or cutoff cannot pass a sample, and failure loses no evidence', async () => {
  const { sheet, spec, ports, calls } = independent()
  const moved = (assignments: Record<string, string[]>) => ({ assignments })
  for (const change of [
    { cutoff_ms: 11 }, { min_samples: 0 }, { experiment_id: '' },
    { primary_metrics: [] }, { primary_metrics: ['time-to-verification/v1', 'cost'] },
    moved({ A: ['u0'], B: ['u1', 'u3'] }),
    moved({ A: ['u0', 'u2', 'u0'], B: ['u1', 'u3'] }),
    moved({ A: ['u0', 'u1'], B: ['u2', 'u3'] }),
    moved({ A: ['u0', 'u2'], B: ['u1', 'u3'], C: [] }),
  ]) {
    const report = await renderStudy(sheet, { ...ports, readSpec: () => ({ ...spec, ...change }) })
    assert.ok(typeof report === 'object')
    assert.equal(report.method, 'descriptive')
  }
  assert.deepEqual(calls, [])
  for (const analyze of [() => 'unsupported_design', () => { throw Error('unavailable') }]) {
    const report = await renderStudy(sheet, { ...ports, analyze })
    assert.ok(typeof report === 'object')
    assert.equal(report.method, 'descriptive')
    assert.equal(report.summary.verified, 4)
    assert.match(report.markdown, /Statistics unavailable/)
  }
})

test('a late pass, timeout and lost host show stopping reasons and the surviving receipts', async () => {
  const sheet = fixture()
  const late = { ...sheet.trials[1], elapsedMs: 11 }
  const timeout = { ...sheet.trials[2], result: 'timeout', elapsedMs: 15, evidence: null, costMicros: null } as const
  const report = await renderStudy({ ...sheet, trials: [late, sheet.trials[0], timeout, late] })
  assert.ok(typeof report === 'object')
  assert.match(report.markdown, /1 of 4 issued/)
  assert.match(report.markdown, /Stopped · failure limit exceeded/)
  assert.match(report.markdown, /u2.*timed out.*10.*unknown/)
  assert.match(report.markdown, /u3.*missing/)
  assert.match(report.markdown, /\[receipt\]\(receipts\/u0.txt\)/)
  assert.deepEqual(report.pairs.map(p => p.differenceMs), [null, null])
  assert.deepEqual(report.gaps.toSorted(), ['u1', 'u2', 'u3'])
})

test('conflicting receipts and foreign studies halt before calling the statistics owner', async () => {
  const { sheet, ports, calls } = independent()
  const extra = (change: Partial<Trial>) => ({ ...sheet, trials: [...sheet.trials, { ...sheet.trials[1], ...change }] })
  assert.equal(await renderStudy(extra({ evidence: 'replacement' }), ports), 'conflictingTrial')
  assert.equal(await renderStudy(extra({ studyDigest: 'unrelated' }), ports), 'mismatchedSpec')
  assert.equal(await renderStudy(extra({ project: 'elsewhere' }), ports), 'mismatchedSpec')
  assert.equal(await renderStudy(extra({ id: 'unissued' }), ports), 'notIssued')
  assert.deepEqual(calls, [])
})

test('one gap in a pair never manufactures a zero difference, even with a measured zero in the other arm', async () => {
  const sheet = fixture()
  const values = [null, 0, 1, 2]
  for (let mask = 0; mask < 256; mask++) {
    const elapsed = sheet.trials.map((_, i) => values[mask >> (2 * i) & 3])
    const trials = sheet.trials.map((row, i) => ({ ...row, elapsedMs: elapsed[i] }))
    const result = await renderStudy({ ...sheet, trials })
    assert.ok(typeof result === 'object')
    assert.equal(result.method, 'descriptive')
    assert.equal(result.summary.assigned, 4)
    for (const [i, pair] of result.pairs.entries()) {
      const cold = elapsed[2 * i], warm = elapsed[2 * i + 1]
      if (warm === null || cold === null) assert.equal(pair.differenceMs, null)
      else assert.equal(cold + pair.differenceMs!, warm)
    }
    assert.equal(result.pairs.length, 2)
    assert.deepEqual(result.gaps.toSorted(), elapsed.flatMap((t, i) => t === null ? ['u' + i] : []))
  }
})

test('a repeated task remains descriptive even when two groups are labeled independent', async () => {
  const { sheet, ports, calls, references } = independent()
  const plan = sheet.study.plan
  const units = plan.units.map((u, i) => ({ ...u, pairId: i < 2 ? 'edit' : 'open' }))
  const study = defineStudy({ ...plan, units })
  assert.ok(typeof study === 'object')
  const issued = sheet.issued.map((r, i) => ({ ...r, studyDigest: study.studyDigest, pairId: units[i].pairId }))
  const trials = sheet.trials.map(r => ({ ...r, studyDigest: study.studyDigest }))
  const report = await renderStudy({ ...sheet, study, issued, trials }, ports)
  assert.ok(typeof report === 'object')
  assert.equal(report.method, 'descriptive')
  const twoArms = fixture('multi-arm', ['A', 'B', 'A', 'B'])
  await renderStudy(twoArms, ports)
  assert.deepEqual([calls, references], [[], []])
})

test('reordered saved rows preserve the report and untrusted text cannot add a table row or remote image', async () => {
  const sheet = fixture()
  sheet.trials[0] = { ...sheet.trials[0], evidence: '![bad](https://example.invalid)\n| injected |' }
  sheet.trials[1] = { ...sheet.trials[1], evidence: '@someone #123 www.example.invalid' }
  const report = await renderStudy(sheet)
  assert.ok(typeof report === 'object')
  assert.doesNotMatch(report.markdown, /!\[bad\]|^\| injected|https:\/\/|www\.|@someone|#123/m)
  assert.match(report.markdown, /<code>&#64;someone &#35;123 www&#46;example\.invalid<\/code>/)
  const reversed = JSON.parse(JSON.stringify(sheet))
  reversed.study.plan.units.reverse()
  reversed.trials.reverse()
  reversed.issued.reverse()
  const replay = await renderStudy(reversed)
  assert.ok(typeof replay === 'object')
  assert.equal(replay.markdown, report.markdown)
})
