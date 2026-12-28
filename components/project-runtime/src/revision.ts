import { execFile } from 'node:child_process'
import { devNull } from 'node:os'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { projectAction, type ProjectInstance, type ProjectRegistry } from './context.ts'

/** Exact loaded commit versus the approved local integration ref. Age measures time since this build was made. */
export type RunningRevision = Readonly<{
  target: ProjectInstance
  revision: string | null
  ageMs: number | null
  branch: string | null
  tip: string | null
  status: 'current' | 'ahead' | 'behind' | 'diverged' | 'unknown'
  ahead: number | null
  behind: number | null
}>

/** Trusted, bounded local mirror observation. Supply the absolute Git directory and an exact heads or remote ref. */
export type RevisionHistory = Readonly<{
  target: ProjectInstance, gitDir: string, ref: string, tip: string,
  complete: boolean, observedMs: number, validUntilMs: number
}>

/** The owner supplies the current inspector, a clock and a snapshot for this instance. Never accept a repository from the viewer. */
export type RevisionHost = {
  registry: ProjectRegistry
  /** Trusted wall time in Unix milliseconds. */
  nowMs(): number
  /** Current authorized local history, or null when it cannot be read. */
  history(target: ProjectInstance): RevisionHistory | null
}

const commit = (value: unknown): value is string => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value) && !/^0+$/.test(value)
const time = (ms: unknown): ms is number => typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0

/**
 * Capture once when starting this generation. A checkout update cannot change the recorded revision.
 * @param target - The running host, project, instance and generation.
 * @param stamp - Build metadata loaded by this process, with build time in Unix milliseconds. Never substitute HEAD.
 * @returns A frozen copy. Missing or malformed metadata stays unknown.
 */
export function captureRunningRevision(target: ProjectInstance, stamp: { revision: string, builtAtMs: number | null } | null) {
  const { host, project, instance, generation } = target
  const revision = commit(stamp?.revision) ? stamp.revision : null
  const builtAtMs = revision && time(stamp?.builtAtMs) ? stamp.builtAtMs : null
  return Object.freeze({ target: Object.freeze({ host, project, instance, generation }), revision, builtAtMs })
}

const execute = promisify(execFile)
const maxChanges = 65_536

// Only a preselected local Git directory. No implicit repository discovery, replacement objects or downloads.
async function git(dir: string, ...args: string[]) {
  const { stdout, stderr } = await execute('git', ['--git-dir=.', '--no-optional-locks', ...args], {
    cwd: dir, encoding: 'utf8', timeout: 2_000, killSignal: 'SIGKILL', maxBuffer: 512,
    env: { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, GIT_ALLOW_PROTOCOL: '',
      GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' },
  })
  return stderr ? '' : stdout.trim()
}

function branchName(ref: string) {
  // Require refs/heads/main or refs/remotes/origin/main, never HEAD or a revision expression.
  const name = /^refs\/(?:heads|remotes\/[a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-][a-zA-Z0-9_./-]*)$/.exec(ref)?.[1]
  if (!name || name === 'HEAD' || name.includes('..') || name.includes('//')) return null
  return name
}

function fresh(read: RevisionHistory, now: number) {
  return read.complete === true && time(now) && time(read.observedMs) && time(read.validUntilMs) &&
    read.observedMs <= now && now < read.validUntilMs
}

async function compare(revision: string, { gitDir: dir, ref, tip }: RevisionHistory) {
  const branch = branchName(ref)
  if (!branch || !isAbsolute(dir) || !commit(tip) || tip.length !== revision.length) return null
  const atTip = async () => await git(dir, 'show-ref', '--verify', '--hash', ref) === tip
  if (!await atTip() || await git(dir, 'rev-parse', '--is-shallow-repository') !== 'false') return null
  if (await git(dir, 'cat-file', '-t', revision) !== 'commit' || !commit(await git(dir, 'merge-base', revision, tip))) return null
  const counts = await git(dir, 'rev-list', '--left-right', '--count', '--max-count=' + (maxChanges + 1), revision + '...' + tip, '--')
  if (!/^\d+\s+\d+$/.test(counts)) return null
  const [ahead, behind] = counts.split(/\s+/).map(Number)
  if (ahead + behind > maxChanges || !await atTip()) return null
  const status: RunningRevision['status'] = ahead ? behind ? 'diverged' : 'ahead' : behind ? 'behind' : 'current'
  return { branch, tip, status, ahead, behind }
}

/**
 * Read the loaded commit independently of the checkout. A comparison is local and never proves traffic or deployment.
 * @param boot - The immutable observation captured for this process generation.
 * @param host - Current inspection grant, trusted time and the same complete mirror observation before and after the read.
 * @returns Null on a replaced or inaccessible target. Unknown history has no counts, including shallow or oversized
 * comparisons. Age is null for an absent, invalid or future build time.
 */
export async function readRunningRevision(boot: ReturnType<typeof captureRunningRevision>, host: RevisionHost): Promise<RunningRevision | null> {
  const { target, revision, builtAtMs } = boot
  const scope = projectAction({ ...target, action: 'inspect' }, host.registry, value => value)
  if (typeof scope === 'string') return null
  const current = (source: ProjectInstance) => scope.receive(source, () => {})
  if (!current(target)) return null
  let comparison = null
  let now: number | undefined
  try {
    now = host.nowMs()
    const first = revision && current(target) ? structuredClone(host.history(target)) : null
    if (first && revision && fresh(first, now) && current(first.target)) {
      const counts = await compare(revision, first)
      if (!current(target)) return null
      const same = counts && isDeepStrictEqual(host.history(target), first)
      const end = host.nowMs()
      if (same && end >= now && fresh(first, end)) comparison = counts
      now = end
    }
  } catch {
    // A failed local read gives no evidence about main. The loaded stamp is independent.
  }
  if (!current(target)) return null
  const ageMs = time(now) && builtAtMs !== null && builtAtMs <= now ? now - builtAtMs : null
  const unknown = { status: 'unknown', branch: null, tip: null, ahead: null, behind: null } as const
  return Object.freeze({ target, revision, ageMs, ...(comparison ?? unknown) })
}
