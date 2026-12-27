// Show branch health once, from recorded pages on stdin. No watcher runs and nothing is fetched.
import { readFileSync } from 'node:fs'
import { health } from '../src/health.ts'
import { observeTip, type Page, type Policy, type Reader } from '../src/observe.ts'

/** The provider's own answer about all required checks. It must name the exact tip and policy revision that it covers. */
export type NativeVerdict = { tip: string, policyRev: string, result: 'success' | 'failure' | 'pending' }
/** The branch reader. `native` is for a provider that gives its own verdict. */
export type BranchReader = Reader & { native?(repo: string, branch: string): Promise<NativeVerdict | null> }

/** One read of one tip. Only `pass` and `fail` are complete. */
export type Seen = { tip: string | null, verdict: string, reasons: string[], from: 'checks' | 'native', observedAt: string }
/** What is known now, and apart from it the last completed read before this one. The second is history, never a pass for now. */
export type BranchView = { repo: string, branch: string, current: Seen, lastCompleted: Seen & { ageMs: number | null } | null }

const summary = { kind: 'check', context: 'all required checks', producer: 'provider' } as const
const complete = (seen?: Seen | null) => Boolean(seen?.tip?.trim() && ['pass', 'fail'].includes(seen.verdict) && Date.parse(seen.observedAt) >= 0)

async function read(repo: string, branch: string, reader: Reader, from: Seen['from'], startedAtMs: number): Promise<Seen> {
  let tip: string | null = null
  const seen = await observeTip({ repo, branch }, {
    async tip(...at) { const found = await reader.tip(...at); tip = found ?? tip; return found },
    policy: (...at) => reader.policy(...at), page: (...at) => reader.page(...at), now: () => reader.now(),
  })
  // A failed read still shows which tip nobody could verify.
  const base = { from, observedAt: new Date(startedAtMs).toISOString() }
  if (seen.kind === 'tipChanged') return { tip: seen.to, verdict: 'unknown', reasons: ['The branch moved from ' + seen.from + ' during the read'], ...base }
  if (seen.kind !== 'observed') return { tip, verdict: 'unknown', reasons: [seen.kind === 'policyUnknown' ? 'Required check policy unavailable' : 'Branch tip unavailable'], ...base }
  const { verdict, reasons, observedAtMs } = health(seen.snapshot)
  // Without a required check a pass proves nothing about the code, so say that.
  const empty = seen.snapshot.required?.length === 0 ? ['No check is required on this branch'] : []
  return { tip: seen.snapshot.tip, verdict, reasons: [...reasons, ...seen.gaps, ...empty], from, observedAt: new Date(observedAtMs).toISOString() }
}

/** Use the provider's verdict only if tip and policy are the ones it names, before and after. */
async function readNative(repo: string, branch: string, reader: BranchReader, startedAtMs: number) {
  const answer = await reader.native?.(repo, branch).catch(() => null)
  if (!answer) return
  const seen = await read(repo, branch, {
    tip: (...at) => reader.tip(...at),
    async policy(...at) { return (await reader.policy(...at))?.revision === answer.policyRev ? { revision: answer.policyRev, required: [summary] } : null },
    async page() { return { rows: [{ ...summary, sha: answer.tip, attempt: 'verdict', result: answer.result }] } },
    now: () => startedAtMs,
  }, 'native', startedAtMs)
  return ['pass', 'fail', 'pending'].includes(seen.verdict) ? seen : undefined
}

/**
 * Read one branch once and show its current health apart from the last completed read.
 * This is a report. It never says that a change may land.
 * @param before - The view of an earlier call, if one was kept. A view of another branch is ignored.
 */
export async function showBranch({ repo, branch }: { repo: string, branch: string }, reader: BranchReader, before?: BranchView): Promise<BranchView> {
  const startedAtMs = reader.now()
  const current = await readNative(repo, branch, reader, startedAtMs) ?? await read(repo, branch, reader, 'checks', startedAtMs)
  const known = before?.repo === repo && before.branch === branch ? [before.current, before.lastCompleted].find(complete) : undefined
  if (!known) return { repo, branch, current, lastCompleted: null }
  const { tip, verdict, reasons, from, observedAt } = known, ageMs = Date.parse(current.observedAt) - Date.parse(observedAt)
  // A clock that went back gives no age.
  return { repo, branch, current, lastCompleted: { tip, verdict, reasons, from, observedAt, ageMs: ageMs >= 0 ? ageMs : null } }
}

/** One recorded read. A page, tip or policy that is not in the record could not be read. */
export type Recording = {
  repo: string, branch: string, atMs: number, tip?: string, policy?: Policy
  check?: Record<string, Page>, status?: Record<string, Page>, native?: NativeVerdict, before?: BranchView
}

/** Replay a recording through the same reader as a live source. The first page has the cursor ''. */
export function replay({ repo, branch, atMs, tip, policy, check, status, native, before }: Recording) {
  const pages = { check, status }
  return showBranch({ repo, branch }, {
    tip: async () => tip ?? null, policy: async () => policy ?? null, now: () => atMs, native: async () => native ?? null,
    page: async (kind, _, __, cursor = '') => pages[kind]?.[cursor] ?? null,
  }, before)
}

if (import.meta.main) {
  try {
    const input: Recording = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0)))
    if (![input.repo, input.branch].every(name => typeof name === 'string' && name.trim())) throw Error('no branch')
    // A check can have any name, so keep control and direction characters away from the terminal.
    console.log(JSON.stringify(await replay(input), null, 2).replace(/[\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
      char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')))
  } catch {
    console.error('Expected one recorded branch read as JSON on stdin.')
    process.exitCode = 1
  }
}
