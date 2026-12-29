// Fill one worker's handoff with the hosted V1 check and the branch as GitHub shows them.
// Read only. Nobody types a result, and the report never accepts the work.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { inspectEvidence, type Proof } from '../../pr-evidence-check/examples/inspect-pr.mts'
import type { CheckRun } from '../../pr-evidence-check/src/checks.ts'
import type { Assignment } from './desk.mts'
import { handoff, type Evidence } from './handoff.mts'

// The identities that .github/workflows/v1.yml and CODEOWNERS use. A name alone proves nothing.
const repo = 'aiur-team/aiur', repoId = 1241902373, workflowId = 460898544, appId = 15368
const workflow = '.github/workflows/v1.yml', context = 'V1 verification', producer = 'github-actions'
const maintainers: readonly unknown[] = [1020682, 257914776]
const hold = (reason: string) => ({ kind: 'hold', reason } as const)

/** What the worker states. There is no field for a result. */
export type Input = { assignment: Assignment, branch: string, pr: number, helpers: Evidence['helpers'] }
/** One GET of the GitHub REST API. Reject when there is no complete answer. */
export type Read = (path: string) => Promise<unknown>

const conclusions: readonly unknown[] = ['success', 'failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'action_required', 'stale', 'startup_failure']
const sha = /^[a-f0-9]{40}$/

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const at = (value: unknown, ...keys: string[]) => keys.reduce<unknown>((part, key) => part && typeof part === 'object' ? (part as Record<string, unknown>)[key] : undefined, value)

function need(condition: unknown): asserts condition {
  if (!condition) throw new Error('GitHub gave no usable answer')
}

/** The conclusion of a finished row. Anything unfinished or unusual leaves the whole reading unknown. */
function outcome(row: unknown) {
  const result = at(row, 'conclusion')
  need(at(row, 'status') === 'completed' && conclusions.includes(result))
  return result as string
}

/** Two pull requests can share a commit. GitHub must link the row to exactly this one, with the same base. */
function belongs(row: unknown, pull: unknown) {
  const links = at(row, 'pull_requests')
  return Array.isArray(links) && links.length === 1 && at(links[0], 'number') === at(pull, 'number') &&
    ['head', 'base'].every(side => [['ref'], ['sha'], ['repo', 'id']].every(keys => at(links[0], side, ...keys) === at(pull, side, ...keys)))
}

async function list(read: Read, path: string, name: string): Promise<unknown[]> {
  const page = await read(path + 'per_page=100'), rows = at(page, name)
  need(Array.isArray(rows) && at(page, 'total_count') === rows.length)
  return rows
}

/** A branch that changes the hosted checks would write its own result. V1 can also change them after the assignment. Returns the common rules. */
async function sameRules(read: Read, commits: string[]) {
  const seen = new Set<string>()
  for (const commit of new Set(commits)) {
    const rows = await read('contents/.github?ref=' + commit)
    need(Array.isArray(rows) && rows.every(row => typeof at(row, 'path') === 'string' && sha.test(String(at(row, 'sha')))) &&
      rows.some(row => at(row, 'path') === '.github/workflows' && at(row, 'type') === 'dir'))
    seen.add(JSON.stringify(rows.map(row => [at(row, 'path'), at(row, 'sha')])))
  }
  need(seen.size === 1)
  return [...seen][0]
}

/** Every attempt of the V1 job for this pull request. The run, its job and the published check must tell the same story. */
async function attempts(read: Read, pull: unknown, head: string): Promise<CheckRun[]> {
  const runs = await list(read, 'actions/workflows/' + workflowId + '/runs?head_sha=' + head + '&', 'workflow_runs')
  need(runs.length <= 10)
  // GitHub can rerun an older run after a newer one. The run numbers then no longer give the order.
  const newest = Math.max(...runs.map(run => Number(at(run, 'run_number'))))
  const found: CheckRun[] = [], known = new Map<unknown, unknown>(), current: unknown[] = []
  for (const run of runs) {
    const id = at(run, 'id'), last = at(run, 'run_attempt'), number = at(run, 'run_number')
    need(positive(id) && positive(last) && last < 1000 && positive(number) && (last === 1 || number === newest) && belongs(run, pull))
    need(at(run, 'workflow_id') === workflowId && at(run, 'path') === workflow && at(run, 'event') === 'pull_request')
    need(at(run, 'head_sha') === head && at(run, 'head_branch') === at(pull, 'head', 'ref'))
    need(at(run, 'repository', 'id') === repoId && at(run, 'head_repository', 'id') === repoId)
    need(at(run, 'actor', 'id') === at(pull, 'user', 'id') && maintainers.includes(at(run, 'triggering_actor', 'id')))
    const jobs = (await list(read, 'actions/runs/' + id + '/jobs?filter=all&', 'jobs')).filter(job => at(job, 'name') === context)
    // One job for each attempt. If two share an attempt, latestChecks finds no order.
    need(jobs.length === last && positive(at(run, 'check_suite_id')))
    for (const job of jobs) {
      const attempt = at(job, 'run_attempt'), result = outcome(job)
      need(positive(at(job, 'id')) && !known.has(at(job, 'id')) && at(job, 'run_id') === id && at(job, 'head_sha') === head && at(job, 'head_branch') === at(pull, 'head', 'ref') && positive(attempt) && attempt <= last)
      need(at(job, 'check_run_url') === 'https://api.github.com/repos/' + repo + '/check-runs/' + at(job, 'id'))
      if (attempt === last) {
        need(outcome(run) === result)
        current.push(at(job, 'id'))
      }
      known.set(at(job, 'id'), at(run, 'check_suite_id') + ' ' + result)
      found.push({ repo, sha: head, context, producer, result, pr: Number(at(pull, 'number')),
        // These identities stay private. They only show whether the second reading saw the same run.
        attempt: [id, attempt, at(job, 'id'), at(run, 'check_suite_id'), at(run, 'triggering_actor', 'id')].join('.'), order: number * 1000 + attempt })
    }
  }

  // Another app or workflow can publish the same job name on this commit. Such a check belongs to no job above.
  const checks = await list(read, 'commits/' + head + '/check-runs?check_name=' + encodeURIComponent(context) + '&filter=all&', 'check_runs')
  need(checks.every(check => at(check, 'app', 'id') === appId && belongs(check, pull) && at(check, 'name') === context && at(check, 'head_sha') === head &&
    known.get(at(check, 'id')) === at(check, 'check_suite', 'id') + ' ' + outcome(check)))
  need(new Set(checks.map(check => at(check, 'id'))).size === checks.length)
  need(current.every(id => checks.some(check => at(check, 'id') === id)))
  return found
}

type Review = { author: number, v1: string, head: string, paths: readonly string[] }

// Use the trusted V1 policy for both observations. The worker command needs no triage module.
function triage(pull: unknown, files: unknown[] = []) {
  const require = createRequire(import.meta.url)
  const { classify } = require('../../../scripts/review-pr.mjs')
  return classify(pull, files)
}

// The reader supplies only the same three fields as the trusted triage command.
async function changedFiles(read: Read, pr: number, paths: readonly string[]) {
  const files: { filename: string, status: string }[] = []
  for (let page = 1; files.length < paths.length; page++) {
    const rows = await read('pulls/' + pr + '/files?per_page=100&page=' + page)
    need(Array.isArray(rows) && rows.length === Math.min(100, paths.length - files.length))
    for (const row of rows) {
      const filename = at(row, 'filename'), status = at(row, 'status')
      need(typeof filename === 'string' && (status === 'added' || status === 'modified') && at(row, 'previous_filename') == null)
      files.push({ filename, status })
    }
  }
  need(files.map(file => file.filename).sort().every((name, i) => name === paths[i]))
  return files
}

/** Pin the same supported repository and V1 check for a hosted report or a separate checkout observation. */
export function hostedSource({ assignment: { base: assigned, repoId: id }, branch, pr }: Omit<Input, 'helpers'>, lead?: Review) {
  if (id !== String(repoId)) return hold('the assignment is for another repository')
  if (typeof assigned !== 'string' || !sha.test(assigned)) return hold('the assigned base is not valid')
  if (!positive(pr)) return hold('the pull request number is not valid')
  // Only plain names go into a request path. Outside work uses the donate branches.
  if (typeof branch !== 'string' || !/^(?!donate\/)\w[\w-]*(?:[./][\w-]+)*$/.test(branch)) return hold('the branch name is not supported')
  if (lead && (!maintainers.includes(lead.author) || !lead.paths.length || lead.paths.length > 3000 ||
    !sha.test(lead.head) || !sha.test(lead.v1) || lead.head === assigned || lead.head === lead.v1)) return hold('unsupported review')
  return { kind: 'source', check: { repo, targetRef: 'refs/heads/v1', context, producer, workflow: String(workflowId) } } as const
}

/** Read the same hosted evidence for worker and lead. Only the lead also compares the PR file metadata. */
export async function hosted(input: Omit<Input, 'helpers'>, read: Read, lead?: Review) {
  const source = hostedSource(input, lead)
  if (source.kind === 'hold') return source
  const { assignment: { base: assigned }, branch, pr } = input
  const metadata: Read = path => read('repos/' + repo + '/' + path), ref = 'refs/heads/' + branch
  // A lead's adapter can refresh a cached PR or run during a later request. Keep each observation separate.
  const bound: Read = lead ? async path => structuredClone(await metadata(path)) : metadata
  const proof: Proof = { kind: 'check', context, producer, scope: 'commit' }
  const pulls: unknown[] = []
  let files: unknown[] = []
  let runs: CheckRun[] | null = null
  let discrepancy: { assignedBase: string, pullBase: string, v1: string, observedV1?: string } | undefined
  const found = await inspectEvidence({ repo, pr }, {
    async revision() {
      const pull = await bound('pulls/' + pr), head = at(pull, 'head', 'sha'), author = at(pull, 'user', 'id'), base = at(pull, 'base', 'sha')
      need(at(pull, 'number') === pr && at(pull, 'state') === 'open' && at(pull, 'base', 'ref') === 'v1' && at(pull, 'base', 'repo', 'id') === repoId)
      need(at(pull, 'head', 'repo', 'id') === repoId && at(pull, 'head', 'ref') === branch && typeof head === 'string' && sha.test(head) && typeof base === 'string' && sha.test(base))
      need(at(pull, 'user', 'type') === 'User' && maintainers.includes(author))
      if (lead) {
        need(author === lead.author && head === lead.head && at(pull, 'changed_files') === lead.paths.length)
        const route = triage(pull)
        need(route.target === 'v1' && route.origin === 'internal' && route.donate === false && route.autoMerge === 'off')
        if (base !== lead.v1) {
          discrepancy = { assignedBase: assigned, pullBase: base, v1: lead.v1 }
          return null
        }
        pulls.push(pull)
        const current = await bound('git/ref/heads/v1'), observedV1 = at(current, 'object', 'sha')
        need(at(current, 'ref') === 'refs/heads/v1' && at(current, 'object', 'type') === 'commit' && typeof observedV1 === 'string' && sha.test(observedV1))
        if (observedV1 !== base) {
          discrepancy = { assignedBase: assigned, pullBase: base, v1: lead.v1, observedV1 }
          return null
        }
      }
      const remote = await bound('git/ref/heads/' + branch)
      need(at(remote, 'ref') === ref && at(remote, 'object', 'sha') === head)
      if (lead) need(at(remote, 'object', 'type') === 'commit')
      const rules = await sameRules(bound, [assigned, base, head])
      runs = await attempts(bound, pull, head).catch(() => null)
      // The checks belong to the revision, so that a rerun or a move of V1 between the readings is a change.
      return { head, scopeHash: JSON.stringify([author, base, rules, runs]), policyRev: 'v1', required: [proof] }
    },
    async checks() {
      if (lead) files = await changedFiles(metadata, pr, lead.paths)
      return runs && [{ runs }]
    },
    uploads: async () => null,
    storage: { maxBytes: 0, open: async () => null },
  })
  if (discrepancy) {
    const reason = discrepancy.observedV1 ? 'the v1 ref differs from the pinned revision' : 'the pull request base differs from the pinned v1 revision'
    return { ...hold(reason), ...discrepancy }
  }
  if (found.kind === 'headChanged' || found.kind === 'requirementsChanged') return hold('the pull request or its check changed during the reading')
  if (found.kind !== 'report') return hold('GitHub does not confirm this open maintainer pull request, its branch and the assigned workflow')

  if (lead && (pulls.length !== 2 || !pulls.every(pull => triage(pull, files).scrutiny === 'ordinary'))) return hold('not an ordinary contribution')
  return { kind: 'hosted', head: found.head, verdict: found.proofs[0].verdict } as const
}

/**
 * Read one internal pull request twice and combine it with the worker's checkout.
 * An unclear check stays unknown in the report. An unclear pull request or any movement gives a hold.
 * @param checkout - The writer's trusted checkout, never one of an outside author.
 */
export async function observed({ assignment, branch, pr, helpers }: Input, checkout: string, read: Read, clock: () => number = Date.now): Promise<ReturnType<typeof handoff>> {
  const evidence: Evidence = { assignment, branch, helpers, upstream: null, checks: { hosted: null } }
  const local = handoff(evidence, checkout, clock)
  if (local.kind === 'hold') return local
  const target = { assignment: { ...assignment, base: local.report.base }, branch, pr }
  const ref = 'refs/heads/' + branch, observedAtMs = clock()
  const found = await hosted(target, read)
  if (found.kind === 'hold') return found
  const { head, verdict } = found, passed = verdict === 'satisfied'
  const result = handoff({ ...evidence, upstream: { repoId: assignment.repoId, ref, head, observedAtMs },
    checks: { hosted: passed || verdict === 'failed' ? { head, clean: true, passed } : null } } satisfies Evidence, checkout, clock)
  if (result.kind === 'hold') return result
  // The caller can still change its own object while GitHub answers.
  if (result.report.head !== local.report.head || result.report.assignment !== local.report.assignment) return hold('the checkout or the assignment changed during the report')
  return result.report.upstreamReported === 'same' ? result : hold('the branch on GitHub is not at this head, or the reading took too long')
}

/** Read a hosted metadata path from this repository. Keep patches inside gh, as in the trusted review command. */
export const gh: Read = async path => {
  need(path.startsWith('repos/' + repo + '/'))
  const args = ['api', '--hostname', 'github.com', '--method', 'GET', path]
  if (path.includes('/files?')) args.push('--jq', 'map({filename,previous_filename,status})')
  const result = await promisify(execFile)('gh', args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 })
  return JSON.parse(result.stdout)
}

if (import.meta.main) {
  const [file, branch, pr, checkout, helpers, ...extra] = process.argv.slice(2)
  let result: ReturnType<typeof handoff> = { kind: 'hold', reason: 'use ASSIGNMENT.json BRANCH PR CHECKOUT stopped|running' }
  // An error can quote private content or a provider answer.
  if (/^[1-9]\d*$/.test(pr) && (helpers === 'stopped' || helpers === 'running') && !extra.length) try {
    result = await observed({ assignment: JSON.parse(readFileSync(file, 'utf8')), branch, pr: Number(pr), helpers }, checkout, gh)
  } catch { result = { kind: 'hold', reason: 'the assignment is not readable' } }
  if (result.kind === 'report') {
    console.log(JSON.stringify({ report: result.report, digest: result.digest }))
    console.error('Report ready, open points: ' + result.report.open.length + '. The lead still checks the work and that the worker stopped.')
  } else {
    console.error('Hold. ' + result.reason + '. No report was made.')
    process.exitCode = 2
  }
}
