import { createHash } from 'node:crypto'
import type { readChecks } from './checks.ts'

// Descriptive check on saved local observations. No assignment, inference or rollout.
// The reference logs must be supplied again. A digest is not authentication.
type Run = ReturnType<typeof readChecks>
type Target = { subject: string, percent: number, createdMs: number, untilMs: number }
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

function series(runs: Run[], subject: string) {
  if (runs.length < 2 || runs.length > 24 || new Set(runs.map(r => r.capture)).size !== runs.length)
    throw Error('Use 2–24 distinct runs per revision')
  const { revision } = runs[0]
  let signature: string | undefined
  const timings = runs.map((run, i) => {
    if (!run.eligible || !run.endedMs || run.revision !== revision || run.environment.cache === 'unknown' ||
        (i > 0 && run.startedMs < runs[i - 1].endedMs!))
      throw Error('Require complete, chronological runs on one revision with declared cache state')
    const item = run.items.find(row => row.path === subject)
    const wall = subject === 'suite'
    const ms = wall ? run.durationMs : item?.durationMs
    if (!ms) throw Error('Missing timing')
    // Compare the preselected scope. The whole suite still has to pass.
    const inputs = (wall ? run.items : [item!]).map(t => [t.path, t.fingerprint, t.tests])
    const current = sha(JSON.stringify([run.runner, run.environment, inputs]))
    if (signature && current !== signature) throw Error('Different workloads or environments')
    signature = current
    return ms
  })
  return { revision, signature, timings }
}

/**
 * Serialize a timing target and bind it to recent, comparable baseline runs.
 * Keep the exact returned text and original logs for later comparison.
 */
export function freezeGoal(before: Run[], { subject, percent, createdMs, untilMs }: Target) {
  if (!Number.isFinite(percent) || percent <= 0 || percent >= 100 ||
      !Number.isSafeInteger(createdMs) || !Number.isSafeInteger(untilMs) || untilMs <= createdMs ||
      before.some(run => createdMs - run.startedMs > untilMs - createdMs ||
        run.endedMs === null || run.endedMs > createdMs)) throw Error('Invalid timing goal')
  const baseline = series(before, subject)
  return JSON.stringify({ version: 1, metric: subject === 'suite' ? 'component-checks/wall' : 'component-checks/file',
    unit: 'ms', direction: 'lower', guard: 'all-pass', subject, percent, createdMs, untilMs,
    baseline, sources: before.map(run => run.evidenceDigest) }, null, 2) + '\n'
}

/**
 * Compare observed timings against the saved target and original baseline.
 * Return `inconclusive` for changed evidence, reduced coverage or a range spanning the target.
 * The comparison describes these runs only and does not establish causation.
 */
export function checkGoal(text: string, before: Run[], after: Run[]) {
  const runs = { before: before.length, after: after.length }
  const inconclusive = (reason: string) => ({ outcome: 'inconclusive', runs, reason, minimumReductionPct: null } as const)
  try {
    const plan: Target = JSON.parse(text)
    if (freezeGoal(before, plan) !== text) return inconclusive('Goal or reference evidence changed')
    const digest = sha(text)
    if (after.length < before.length || after.some(r => r.goal !== digest || r.startedMs < plan.createdMs ||
      r.endedMs === null || r.endedMs > Math.min(plan.untilMs, Date.now()) || before.some(b => b.capture === r.capture)))
      return inconclusive('Missing, reused, unbound or out-of-window run')

    const left = series(before, plan.subject), right = series(after, plan.subject)
    if (left.revision === right.revision || left.signature !== right.signature)
      return inconclusive('Need distinct revisions and matching workloads and environments')

    if (plan.subject !== 'suite') {
      // Timing one unchanged file permits additions elsewhere, never a smaller test suite.
      const required = new Map<string, number>()
      for (const run of before) for (const item of run.items)
        required.set(item.path, Math.max(required.get(item.path) ?? 0, item.tests!))
      for (const run of after) {
        const coverage = new Map(run.items.map(t => [t.path, t.tests!]))
        for (const [path, count] of required)
          if ((coverage.get(path) ?? 0) < count) return inconclusive('Lost test coverage')
      }
    }
    const fastest = Math.min(...left.timings), slowest = Math.max(...left.timings)
    const minimumReductionPct = 100 * (fastest - Math.max(...right.timings)) / fastest
    const bestReductionPct = 100 * (slowest - Math.min(...right.timings)) / slowest
    const outcome = minimumReductionPct >= plan.percent ? 'met' : bestReductionPct < plan.percent ? 'missed' : 'inconclusive'
    return { outcome, runs, minimumReductionPct, bestReductionPct, targetPct: plan.percent, before: left,
      after: right, goal: digest, sources: after.map(run => run.evidenceDigest), interpretation:
        'Observed timings only. Hardware, omitted runs and when edits began are unverified.' }
  } catch {
    return inconclusive('Invalid goal, incomplete checks or inconsistent runs')
  }
}
