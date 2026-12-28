// Fill one worker's handoff with the hosted V1 check and the branch as GitHub shows them.
// Read only. Nobody types a result, and the report never accepts the work.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { inspectEvidence, type Proof } from '../../pr-evidence-check/examples/inspect-pr.mts'
import type { CheckRun } from '../../pr-evidence-check/src/checks.ts'
import type { Assignment } from './desk.mts'
import { handoff, type Evidence } from './handoff.mts'

// The identities that .github/workflows/v1.yml and CODEOWNERS use. A name alone proves nothing.
const repo = 'aiur-team/aiur', repoId = 1241902373, workflowId = 460898544, appId = 15368
const workflow = '.github/workflows/v1.yml', context = 'V1 verification', producer = 'github-actions'
const maintainers: readonly unknown[] = [1020682, 257914776]

/** What the worker states. There is no field for a result. */
export type Input = { assignment: Assignment, branch: string, pr: number, helpers: Evidence['helpers'] }
/** One GET of the GitHub REST API. Reject when there is no complete answer. */
export type Read = (path: string) => Promise<unknown>

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const at = (value: unknown, ...keys: string[]) => keys.reduce<unknown>((part, key) => part && typeof part === 'object' ? (part as Record<string, unknown>)[key] : undefined, value)
const outcome = (row: unknown) => at(row, 'status') === 'completed' ? at(row, 'conclusion') : at(row, 'status')

function need(condition: unknown): asserts condition {
  if (!condition) throw new Error('GitHub gave no usable answer')
}

async function list(read: Read, path: string, name: string): Promise<unknown[]> {
  const page = await read(path + 'per_page=100'), rows = at(page, name)
  need(Array.isArray(rows) && at(page, 'total_count') === rows.length)
  return rows
}

/** Every attempt of the V1 job on this head. The run, its job and the published check must tell the same story. */
async function attempts(read: Read, head: string, base: string, author: unknown): Promise<CheckRun[]> {
  // A branch that changes the hosted checks would write its own result.
  const rules = async (ref: string) => {
    const rows = await read('contents/.github?ref=' + ref)
    need(Array.isArray(rows) && rows.length && rows.every(row => at(row, 'path') && at(row, 'sha')))
    return JSON.stringify(rows.map(row => [at(row, 'path'), at(row, 'sha')]))
  }
  need(await rules(base) === await rules(head))

  const runs = await list(read, 'actions/workflows/' + workflowId + '/runs?head_sha=' + head + '&', 'workflow_runs')
  need(runs.length <= 10)
  const found: CheckRun[] = [], known = new Map<unknown, unknown>(), current: unknown[] = []
  for (const run of runs) {
    const id = at(run, 'id'), last = at(run, 'run_attempt'), number = at(run, 'run_number'), event = at(run, 'event'), ref = at(run, 'head_branch')
    need(positive(id) && positive(last) && last < 1000 && positive(number) && typeof event === 'string' && typeof ref === 'string')
    need(at(run, 'workflow_id') === workflowId && at(run, 'path') === workflow && at(run, 'head_sha') === head)
    need(at(run, 'repository', 'id') === repoId && at(run, 'head_repository', 'id') === repoId)
    need(at(run, 'actor', 'id') === author && maintainers.includes(at(run, 'triggering_actor', 'id')))
    const jobs = (await list(read, 'actions/runs/' + id + '/jobs?filter=all&', 'jobs')).filter(job => at(job, 'name') === context)
    const tries = jobs.map(job => at(job, 'run_attempt'))
    need(tries.includes(last) && new Set(tries).size === tries.length)
    for (const job of jobs) {
      const attempt = at(job, 'run_attempt'), result = outcome(job)
      need(positive(at(job, 'id')) && at(job, 'run_id') === id && at(job, 'head_sha') === head && positive(attempt) && attempt <= last && typeof result === 'string')
      if (attempt === last) {
        need(outcome(run) === result)
        current.push(at(job, 'id'))
      }
      known.set(at(job, 'id'), result)
      found.push({ repo, sha: head, context, producer, attempt: id + '.' + attempt, order: number * 1000 + attempt, result, trigger: { workflow, event, ref } })
    }
  }

  // Another app or workflow can publish the same job name on this commit. Such a check belongs to no job above.
  const checks = await list(read, 'commits/' + head + '/check-runs?check_name=' + encodeURIComponent(context) + '&filter=all&', 'check_runs')
  need(checks.every(check => at(check, 'app', 'id') === appId && at(check, 'name') === context && at(check, 'head_sha') === head &&
    known.has(at(check, 'id')) && known.get(at(check, 'id')) === outcome(check)))
  need(current.every(id => checks.some(check => at(check, 'id') === id)))
  return found
}

/**
 * Read one internal pull request twice and combine it with the worker's checkout.
 * An unclear check stays unknown in the report. An unclear pull request or any movement gives a hold.
 * @param checkout - The writer's trusted checkout, never one of an outside author.
 */
export async function observed({ assignment, branch, pr, helpers }: Input, checkout: string, read: Read, clock: () => number = Date.now): Promise<ReturnType<typeof handoff>> {
  const hold = (reason: string) => ({ kind: 'hold', reason } as const)
  const evidence: Evidence = { assignment, branch, helpers, upstream: null, checks: { hosted: null } }
  const local = handoff(evidence, checkout, clock)
  if (local.kind === 'hold') return local
  if (assignment.repoId !== String(repoId)) return hold('the assignment is for another repository')
  if (!positive(pr)) return hold('the pull request number is not valid')
  // Only plain names go into a request path. Outside work uses the donate branches.
  if (!/^(?!donate\/)\w[\w-]*(?:[./][\w-]+)*$/.test(branch)) return hold('the branch name is not supported')

  const bound: Read = path => read('repos/' + repo + '/' + path), ref = 'refs/heads/' + branch, observedAtMs = clock()
  const proof: Proof = { kind: 'check', context, producer, scope: 'commit', trigger: { workflow, event: 'pull_request', ref: branch } }
  let runs: CheckRun[] | null = null
  const found = await inspectEvidence({ repo, pr }, {
    async revision() {
      const pull = await bound('pulls/' + pr), head = at(pull, 'head', 'sha'), author = at(pull, 'user', 'id')
      need(at(pull, 'number') === pr && at(pull, 'state') === 'open' && at(pull, 'base', 'ref') === 'v1' && at(pull, 'base', 'repo', 'id') === repoId)
      need(at(pull, 'head', 'repo', 'id') === repoId && at(pull, 'head', 'ref') === branch && typeof head === 'string' && /^[a-f0-9]{40}$/.test(head))
      need(at(pull, 'user', 'type') === 'User' && maintainers.includes(author))
      const remote = await bound('git/ref/heads/' + branch)
      need(at(remote, 'ref') === ref && at(remote, 'object', 'sha') === head)
      runs = await attempts(bound, head, assignment.base, author).catch(() => null)
      // The checks belong to the revision, so that a rerun between the two readings is a change.
      return { head, scopeHash: JSON.stringify([author, runs]), policyRev: 'v1', required: [proof] }
    },
    checks: async () => runs && [{ runs }],
    uploads: async () => null,
    storage: { maxBytes: 0, open: async () => null },
  })
  if (found.kind === 'headChanged' || found.kind === 'requirementsChanged') return hold('the pull request or its check changed during the reading')
  if (found.kind !== 'report') return hold('GitHub does not confirm this open maintainer pull request and its branch')

  const { head, proofs: [{ verdict }] } = found, passed = verdict === 'satisfied'
  const result = handoff({ ...evidence, upstream: { repoId: assignment.repoId, ref, head, observedAtMs },
    checks: { hosted: passed || verdict === 'failed' ? { head, clean: true, passed } : null } } satisfies Evidence, checkout, clock)
  return result.kind === 'report' && result.report.head !== local.report.head ? hold('the checkout changed during the report') : result
}

const gh: Read = async path => JSON.parse((await promisify(execFile)('gh', ['api', '--hostname', 'github.com', '--method', 'GET', path],
  { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 })).stdout)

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
