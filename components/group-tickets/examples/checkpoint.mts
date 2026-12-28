import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual, types } from 'node:util'
import { assess } from '../../group-testing/src/assess.ts'
import { latestChecks } from '../../pr-evidence-check/src/checks.ts'
import { isActiveCheck } from '../../pr-evidence-check/src/verify.ts'
import { planBranch, type BranchTask } from '../src/branch.ts'
import { assessPublication, type PublicationWindow } from '../src/publication.ts'

/** One approved handoff. Inputs pin the recipe, environment and external revisions. */
export type Milestone = Readonly<{
  op: string, task: BranchTask, checkout: string, parent: string, tree: string, paths: readonly string[]
  policy: string, inputs: string, upstream: string | null, pull: number | null
}>

export type Entry = { request: Milestone } & (
  { state: 'saving' } | { state: 'saved' | 'sending' | 'published', commit: string }
)

export type Publication = {
  base: string, capacity: boolean, batchReady: boolean, nowMs: number, window: PublicationWindow
  /** Idle covers all work on the PR head, including jobs outside the required checks. */
  review: null | 'unknown' | ({ pull: number, idle: boolean } & Pick<Parameters<typeof latestChecks>[0], 'required' | 'pages'>)
}

/**
 * Supply only under the supervisor's exclusive writer lock. Authenticate the repository,
 * claim and assignment independently. Fence those and every precondition through each
 * effect. Persist each record before returning. Supply op provenance only from receipts.
 */
export interface CheckpointHost {
  approved(effect: 'commit' | 'push'): Milestone | null
  checks(): Pick<Parameters<typeof assess>[0], 'required' | 'observations'>
  /** One current record per operation on this destination. Throw on missing or partial state. */
  records(): readonly Entry[]
  record(entry: Entry): undefined
  commit(request: Milestone, ref: string): undefined
  committed(op: string): string | null
  publication(commit: string): Publication
  remote(ref: string): { head: string, op: string | null } | null
  push(request: Milestone, ref: string, commit: string): undefined
}

/** Identity for existing authenticated test results, never a grant to act. */
export function checkpointDigest({ task, parent, tree, policy, inputs }: Milestone) {
  return createHash('sha256').update(JSON.stringify([
    task.repoId, task.issueId, task.generation, parent, tree, policy, inputs
  ])).digest('hex')
}

const oid = (s: string) => /^[0-9a-f]{40}$/.test(s) && !/^0+$/.test(s)

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.fsmonitor=false', ...args], { cwd, timeout: 5000, encoding: 'utf8', stdio: 'pipe',
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: '' } }).replace(/\n$/, '')
}

function checkoutMatches(root: string, ref: string, head: string) {
  return realpathSync(root) === root && git(root, 'rev-parse', '--show-toplevel') === root &&
    git(root, 'rev-parse', '--symbolic-full-name', 'HEAD') === ref &&
    git(root, 'symbolic-ref', '--no-recurse', 'HEAD') === ref &&
    git(root, 'rev-parse', 'HEAD') === head
}

function staged({ checkout, parent, tree, paths }: Milestone) {
  if (git(checkout, 'cat-file', '-t', tree) !== 'tree') return 'invalid tree'
  if (git(checkout, 'ls-files', '--unmerged', '-z')) return 'unmerged index'
  const dir = git(checkout, 'rev-parse', '--absolute-git-dir')
  const operations = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer']
  if (operations.some(name => existsSync(join(dir, name)))) return 'unfinished Git operation'
  if (git(checkout, 'diff', '--cached', '--raw', '-z', '--no-ext-diff', '--no-textconv',
    '--ita-invisible-in-index', '--ignore-submodules=none', tree, '--'))
    return 'staged tree changed'
  const names = git(checkout, 'diff-tree', '--name-only', '--no-renames', '--ignore-submodules=none',
    '--no-ext-diff', '--no-textconv', '-r', '-z', parent, tree)
  if (!names) return 'empty change'
  const files = names.slice(0, -1).split('\0')
  if (names.includes('\ufffd') || !isDeepStrictEqual(files.sort(), [...paths].sort())) return 'outside approved paths'
}

function passed(request: Milestone, host: CheckpointHost) {
  const result = assess({ ...host.checks(), digest: checkpointDigest(request) })
  return result !== 'invalid_evidence' && !result.failed.length && !result.unverified.length
}

function holdReason(request: Milestone, upstream: string, facts: Publication) {
  const { task, pull, policy } = request
  const { review, window, nowMs } = facts
  if (facts.base !== task.base) return 'base moved'
  if (facts.capacity !== true) return 'CI capacity'
  if (facts.batchReady !== true) return 'incomplete batch'
  if (review === 'unknown' || (review === null ? null : review.pull) !== pull) return 'review changed'
  const intent = { target: task.project + '/' + task.target, revision: policy, key: task.workKey }
  const fit = assessPublication(review
    ? { ...intent, kind: 'repair', pull: String(pull), head: upstream }
    : { ...intent, kind: 'publish' }, window, nowMs)
  if (fit.status !== 'fits') return 'publication ' + fit.status
  if (!review) return
  if (review.idle !== true) return 'active CI'
  const { required, pages } = review
  if (required.some(rule => rule.pr !== pull)) return 'wrong PR'
  const runs = latestChecks({ repo: task.project, head: upstream, required, pages })
  if (runs === 'invalidEvidence' || runs.some(run => !run.latest || run.unknown)) return 'unknown checks'
  // PR Check retains concurrent active attempts but drops superseded queue entries.
  if (runs.some(run => run.receipts.some(row => isActiveCheck(row.result)))) return 'active CI'
  if (runs.some(run => run.latest?.result !== 'failure' && run.latest?.result !== 'success')) return 'unknown checks'
  if (runs.every(run => run.latest?.result === 'success')) return 'green PR'
}

/** Only previously saved checkpoints for this assignment may sit above the remote tip. */
function batch(request: Milestone, records: readonly Entry[]) {
  let tip = request.parent
  const seen = new Set<string>()
  while (tip !== request.upstream) {
    const prior = records.find(row => row.state === 'saved' && row.commit === tip)?.request
    if (!prior || seen.has(tip) || !isDeepStrictEqual(prior.task, request.task) ||
        prior.checkout !== request.checkout || prior.upstream !== request.upstream ||
        prior.pull !== request.pull || prior.policy !== request.policy) return false
    seen.add(tip)
    tip = prior.parent
  }
  return true
}

const held = (reason: string, commit?: string) =>
  ({ status: 'held', reason, ...(commit && { commit }) } as const)

function synchronous(reply: unknown) {
  // Observe a refused promise's rejection without starting a lazy thenable.
  if (types.isPromise(reply)) void Promise.prototype.then.call(reply, undefined, () => {})
  return reply === undefined
}

function recorded(host: CheckpointHost, expected: Entry) {
  try {
    if (!synchronous(host.record(structuredClone(expected)))) return false
    const current = host.records().filter(row => row.request.op === expected.request.op)
    return isDeepStrictEqual(current, [expected])
  } catch {
    return false
  }
}

/** Call again with the identical milestone to reconcile a missing reply. Never resubmit it. */
export function checkpoint(input: Milestone, host: CheckpointHost) {
  const request = structuredClone(input)
  const { task, op, checkout, parent, tree, upstream } = request
  const plan = planBranch(task)
  if (!plan || !op.trim() || !request.inputs.trim() || !request.policy.trim() ||
      !oid(parent) || !oid(tree)) return held('invalid milestone')
  const { ref } = plan
  let entry: Entry | undefined
  try {
    const records = host.records()
    if (new Set(records.map(row => row.request.op)).size !== records.length) return held('ambiguous journal')
    entry = records.find(row => row.request.op === op)
    if (entry && !isDeepStrictEqual(entry.request, request)) return held('operation changed')
    if (entry?.state === 'published') return { status: 'published', commit: entry.commit } as const
    if (records.some(row => row.request.op !== op && (row.state === 'saving' || row.state === 'sending')))
      return held('reconcile previous operation')
    if (!entry) {
      if (!isDeepStrictEqual(host.approved('commit'), request)) return held('commit approval')
      if (!checkoutMatches(checkout, ref, parent)) return held('checkout changed')
      const reason = staged(request)
      if (reason) return held(reason)
      if (!passed(request, host)) return held('local checks')
      entry = { request, state: 'saving' }
      if (!recorded(host, entry)) return held('unconfirmed journal')
      if (!synchronous(host.commit(request, ref))) return held('unconfirmed commit')
    }
    if (entry.state === 'saving') {
      const commit = host.committed(op)
      if (!commit || !oid(commit) || !checkoutMatches(checkout, ref, commit) ||
          git(checkout, 'show', '-s', '--format=%P %T', commit) !== parent + ' ' + tree)
        return held('unconfirmed commit')
      entry = { request, state: 'saved', commit }
      if (!recorded(host, entry)) return held('unconfirmed journal', commit)
    }
    const { commit } = entry
    if (entry.state === 'saved') {
      if (!upstream || !oid(upstream) || host.remote(ref)?.head !== upstream) return held('expected remote head', commit)
      if (!batch(request, records)) return held('unverified local history', commit)
      if (!checkoutMatches(checkout, ref, commit)) return held('checkout changed', commit)
      if (!passed(request, host)) return held('local checks', commit)
      const reason = holdReason(request, upstream, host.publication(commit))
      if (reason) return held(reason, commit)
      if (!isDeepStrictEqual(host.approved('push'), request)) return held('push approval', commit)
      entry = { request, state: 'sending', commit }
      if (!recorded(host, entry)) return held('unconfirmed journal', commit)
      if (!synchronous(host.push(request, ref, commit))) return held('unconfirmed push', commit)
    }
    const dest = host.remote(ref)
    if (dest?.head !== commit || dest.op !== op) return held('unconfirmed push', commit)
    if (!recorded(host, { request, state: 'published', commit })) return held('unconfirmed journal', commit)
    return { status: 'published', commit } as const
  } catch {
    if (entry?.state === 'saving') return held('unconfirmed commit')
    if (entry?.state === 'sending') return held('unconfirmed push', entry.commit)
    return held('Git or host unavailable', entry?.commit)
  }
}
