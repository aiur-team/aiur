import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import type { Assignment } from './desk.mts'
import { handoff, reportDigest, type Report } from './handoff.mts'

type Lead = { assignment: Assignment, branch: string, approvedBase: string, head: string }
type Returned = { report: Report, digest: string }

const hold = (reason: string) => ({ kind: 'hold', reason } as const)
const oid = (value: string) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)

function reader(cwd: string) {
  return (...args: string[]) => {
    const { error, status, stdout, stderr } = spawnSync('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args], {
      cwd, timeout: 10_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
    })
    if (error || status !== 0 || stderr.length) throw Error('Incomplete history')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout)
  }
}

function disjoint(update: string, scopes: readonly string[], count: number) {
  // With rename detection off, each raw pair is one header and one NUL-terminated path.
  const pairs = update.split('\0')
  if (pairs.length !== 2 * count + 1) return false
  for (let i = 0; i < count; i++) {
    const [before, after] = pairs[2 * i].slice(1).split(' ')
    if (!['100644', '100755'].includes(after) || before !== '000000' && before !== after) return false
    const path = pairs[2 * i + 1]
    if (scopes.some(scope => path === scope || path.startsWith(scope + '/') || scope.startsWith(path + '/'))) return false
  }
  return true
}

function matches(git: ReturnType<typeof reader>, { assignment, approvedBase, head }: Lead, count: number) {
  const { base, scopes } = assignment, range = base + '..' + head
  const diff = (from: string, to: string, format: string) => git('diff-tree', '-r', '-z', '--no-renames', '--no-abbrev',
    '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', format, from, to, '--')
  const assigned = (from: string, to: string) => diff(from, to, '--name-only').split('\0').every(path => !path || scopes.includes(path))

  // A shallow boundary before the assignment is irrelevant. One inside the interval loses evidence.
  const parents = new Map<string, string[]>()
  for (const row of git('rev-list', '--parents', range, '--').trimEnd().split('\n')) {
    const [commit, ...links] = row.split(' ')
    if (!links.length) return false
    parents.set(commit, links)
  }
  if (git('rev-list', '--objects', '--no-object-names', '--missing=print', range, '--').includes('?')) return false

  // A change to an assigned file can have been reverted before the two branches met.
  if (git('rev-list', '--full-history', '--max-count=1', base + '..' + approvedBase, '--', ...scopes)) return false
  const update = diff(base, approvedBase, '--raw')
  if (!disjoint(update, scopes, count)) return false

  let at = head, merged = false
  while (at !== base) {
    const [first, ...rest] = parents.get(at) ?? []
    if (!first) return false
    if (!rest.length) {
      if (!assigned(first, at)) return false
    } else {
      if (merged || rest.length !== 1 || rest[0] !== approvedBase) return false
      // Require the same paths, old and new blob IDs and modes, with no merge-only edits.
      if (git('merge-base', '--all', first, approvedBase) !== base + '\n' || diff(first, at, '--raw') !== update) return false
      merged = true
    }
    at = first
  }
  return merged && assigned(approvedBase, head)
}

/**
 * Explain only the excess count in an unchanged worker report. No point is closed.
 * @param lead - The lead's original assignment, exact branch, approved newer base and independently pinned return head.
 * @param returned - The private output of handoff or observed, including its digest.
 * @param checkout - The trusted, quiescent work checkout. No checkout or journal writes.
 */
export function inherited(lead: Lead, returned: Returned, checkout: string) {
  try {
    const { assignment, branch, approvedBase, head } = lead, { report, digest } = returned
    const { base } = assignment
    if (!oid(base) || !oid(head) || !oid(approvedBase) || approvedBase === base ||
      report.kind !== 'worker-handoff-v1' || reportDigest(report) !== digest || report.assignment !== assignment.digest ||
      report.base !== base || report.branch !== branch || report.head !== head) return hold('different assignment or return')
    const { outOfScope } = report.committed
    if (!Number.isSafeInteger(outOfScope) || outOfScope <= 0 || !Array.isArray(report.open) ||
      !report.open.includes('committed outside the assignment')) return hold('no excess to explain')
    const git = reader(checkout)
    if (git('symbolic-ref', '--no-recurse', 'HEAD') !== 'refs/heads/' + branch + '\n' ||
      git('rev-parse', '--verify', 'HEAD') !== head + '\n') return hold('different checkout')
    if (!matches(git, lead, outOfScope)) return hold('history needs review')
    const pending = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer']
    const state = readdirSync(git('rev-parse', '--absolute-git-dir').slice(0, -1))
    if (pending.some(name => state.includes(name))) return hold('unfinished Git operation')
    const current = handoff({ assignment, branch, checks: {}, helpers: null, upstream: null }, checkout)
    if (current.kind === 'hold' || current.report.head !== head || !same(current.report.committed, report.committed) ||
      !same(current.report.uncommitted, report.uncommitted) || current.report.uncommitted.inScope ||
      current.report.uncommitted.outOfScope || current.report.uncommitted.hidden) return hold('changed or uncertain checkout')
    return { kind: 'inherited', assignment: assignment.digest, base, branch, approvedBase, head, reportDigest: digest, outOfScope } as const
  } catch { return hold('incomplete return or Git history') }
}

function run([file, branch, approvedBase, head, saved, checkout, ...extra]: string[]) {
  if (!checkout || extra.length) return hold('use ASSIGNMENT.json BRANCH APPROVED_BASE HEAD RETURN.json CHECKOUT')
  try {
    const assignment = JSON.parse(readFileSync(file, 'utf8'))
    return inherited({ assignment, branch, approvedBase, head }, JSON.parse(readFileSync(saved, 'utf8')), checkout)
  } catch { return hold('unreadable assignment or return') }
}

if (import.meta.main) {
  const result = run(process.argv.slice(2))
  if (result.kind === 'inherited') {
    console.log(JSON.stringify(result))
    console.error('Only the excess count is explained. Keep the original report for independent review.')
  } else {
    console.error('Hold. ' + result.reason + '.')
    process.exitCode = 2
  }
}
