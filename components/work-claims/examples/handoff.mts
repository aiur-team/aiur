// Report one worker's checkout and evidence for the lead's returnEvidence call.
// Read only and offline. The report repeats what the worker says and never accepts the work.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { assignmentDigest, type Assignment } from './desk.mts'

const maxAgeMs = 600_000
const commit = /^[a-f0-9]{40}$/

/** One finished check. Clean means that it ran without uncommitted changes, for example on a hosted runner. */
type Check = { head: string, clean: boolean, passed: boolean }
/**
 * What the worker gathered. Keep this file private, because the assignment names the journal.
 * Give null for anything that was not done or read. Upstream is the head that the server returned for this branch.
 */
export type Evidence = {
  assignment: Assignment, branch: string, helpers: 'stopped' | 'running' | null
  upstream: { head: string, observedAtMs: number } | null, checks: Record<string, Check | null>
}
/** Names outside the assignment appear as counts only. Open lists each point that the lead cannot take as done. */
export type Report = {
  kind: 'worker-handoff-v1', assignment: string, base: string, branch: string, head: string
  committed: { paths: string[], outOfScope: number }
  uncommitted: { inScope: number, outOfScope: number, hidden: number }
  upstreamReported: 'same' | 'different' | 'unknown'
  checksReported: { name: string, result: 'passed' | 'failed' | 'unknown' }[]
  helpersReported: 'stopped' | 'running' | 'unknown'
  open: string[]
}
type Result = { kind: 'hold', reason: string } | { kind: 'report', report: Report, digest: string }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const hold = (reason: string): Result => ({ kind: 'hold', reason })
const rows = (output: string) => output.split('\0').filter(Boolean)

function trusted(value: unknown): value is Assignment {
  return record(value) && typeof value.base === 'string' && commit.test(value.base) &&
    Array.isArray(value.scopes) && value.scopes.length > 0 && value.scopes.every(scope => typeof scope === 'string') &&
    value.digest === assignmentDigest(value as Assignment)
}

// Ignore user configuration, optional index writes and any monitor command named by the checkout.
function reader(checkout: string) {
  return (...args: string[]) => execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args], {
    cwd: checkout, encoding: 'utf8', timeout: 10_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  })
}

function observe(git: ReturnType<typeof reader>, scopes: readonly string[]) {
  return {
    top: git('rev-parse', '--show-toplevel').trimEnd(), store: git('rev-parse', '--absolute-git-dir'),
    ref: git('symbolic-ref', 'HEAD').trimEnd(), head: git('rev-parse', '--verify', 'HEAD^{commit}').trimEnd(),
    status: rows(git('status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=none')).map(row => row.slice(3)),
    // An ignore rule must not hide a new file that the assignment names.
    untracked: rows(git('ls-files', '--others', '-z', '--', ...scopes)),
    // Git reports no edits for entries marked assume-unchanged or skip-worktree.
    hidden: rows(git('ls-files', '-v', '-z')).filter(row => /^(S|[a-z]) /.test(row)).length,
  }
}

function upstreamState(value: unknown, head: string, now: number) {
  if (!record(value) || typeof value.head !== 'string' || !commit.test(value.head) || typeof value.observedAtMs !== 'number') return 'unknown'
  const age = now - value.observedAtMs
  if (!(age >= 0 && age < maxAgeMs)) return 'unknown'
  return value.head === head ? 'same' : 'different'
}

function checkState(value: unknown, head: string) {
  if (!record(value) || value.head !== head || value.clean !== true || typeof value.passed !== 'boolean') return 'unknown'
  return value.passed ? 'passed' : 'failed'
}

/**
 * Read one known maintainer checkout and combine it with the worker's evidence.
 * @param value - Parsed evidence. A wrong assignment, branch or check name gives a hold. Other gaps become unknown.
 * @param checkout - The top folder of the checkout. It never appears in the report.
 * @returns A report with its SHA-256 for returnEvidence, or a hold when the checkout cannot be identified.
 */
export function handoff(value: unknown, checkout: string, clock: () => number = Date.now): Result {
  if (!record(value) || !trusted(value.assignment)) return hold('the assignment does not match its digest')
  const { assignment, branch, checks } = value
  if (typeof branch !== 'string' || !record(checks) || !Object.keys(checks).every(name => /^[\w.:-]{1,64}$/.test(name)))
    return hold('the branch or a check name is not valid')
  const { base, scopes } = assignment
  let seen: ReturnType<typeof observe>, changed: string[]
  try {
    const git = reader(checkout)
    seen = observe(git, scopes)
    if (seen.top !== realpathSync.native(checkout)) return hold('this is not the top folder of a checkout')
    if (seen.ref !== 'refs/heads/' + branch) return hold('the checkout is on another branch')
    git('merge-base', '--is-ancestor', base, seen.head)
    changed = rows(git('diff-tree', '-r', '-z', '--name-only', '--no-renames', base, seen.head))
    if (!same(observe(git, scopes), seen)) return hold('the checkout changed during the report')
  } catch { return hold('Git cannot confirm the branch, the head and the assigned base') }

  const { head, hidden } = seen
  const inside = (path: string) => scopes.includes(path)
  const pending = [...new Set([...seen.status, ...seen.untracked])]
  const committed = { paths: changed.filter(inside).sort(), outOfScope: changed.filter(path => !inside(path)).length }
  const uncommitted = { inScope: pending.filter(inside).length, outOfScope: pending.filter(path => !inside(path)).length, hidden }
  const upstreamReported = upstreamState(value.upstream, head, clock())
  const checksReported = Object.keys(checks).sort().map(name => ({ name, result: checkState(checks[name], head) } as const))
  const helpersReported = value.helpers === 'stopped' || value.helpers === 'running' ? value.helpers : 'unknown'
  const open = [
    !changed.length && 'no committed change', committed.outOfScope > 0 && 'committed outside the assignment',
    pending.length > 0 && 'uncommitted changes', hidden > 0 && 'files hidden from Git status',
    upstreamReported !== 'same' && 'upstream ' + upstreamReported, !checksReported.length && 'no checks',
    ...checksReported.map(({ name, result }) => result !== 'passed' && 'check ' + name + ' ' + result),
    helpersReported !== 'stopped' && 'helpers ' + helpersReported,
  ].filter(entry => entry !== false)
  const report: Report = {
    kind: 'worker-handoff-v1', assignment: assignment.digest, base, branch, head,
    committed, uncommitted, upstreamReported, checksReported, helpersReported, open,
  }
  return { kind: 'report', report, digest: reportDigest(report) }
}

/** Recompute the reference from a received report before recording it. */
export function reportDigest(report: Report) {
  return createHash('sha256').update(JSON.stringify(report)).digest('hex')
}

function read(file: string): unknown {
  // A parser or file error can quote private content.
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return }
}

if (import.meta.main) {
  const [file, checkout, ...extra] = process.argv.slice(2)
  const result = file && checkout && !extra.length ? handoff(read(file), checkout) : hold('use EVIDENCE.json CHECKOUT')
  if (result.kind === 'report') {
    console.log(JSON.stringify({ report: result.report, digest: result.digest }))
    console.error('Report ready, open points: ' + result.report.open.length + '. The lead still checks the work and that the worker stopped.')
  } else {
    console.error('Hold. ' + result.reason + '. No report was made.')
    process.exitCode = 2
  }
}
