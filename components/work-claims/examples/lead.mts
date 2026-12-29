import { isDeepStrictEqual as same } from 'node:util'
import { assignmentDigest, type Assignment, type openDesk } from './desk.mts'
import { freshReading, reportDigest, type Report } from './handoff.mts'
import { hosted, type Read } from './observed.mts'

/** The lead authenticates the sender and pins this ordinary PR independently of the return. */
export type Lead = { assignment: Assignment, holder: string, pr: number, author: number, branch: string, v1: string, head: string }
type Desk = Pick<ReturnType<typeof openDesk>, 'lookup'>

const hold = (reason: string) => ({ kind: 'hold', reason } as const)

// Require the complete, plain hosted return, even when the sender recomputed its digest.
function candidate({ assignment, branch, head }: Lead, value: unknown) {
  const report = (value as { report?: Report })?.report
  const paths = report?.committed?.paths
  if (!report || !Array.isArray(paths) || !paths.length || !same(paths, [...new Set(paths)].sort()) ||
      !paths.every(path => assignment.scopes.includes(path))) return
  const expected: Report = {
    kind: 'worker-handoff-v1', assignment: assignment.digest, base: assignment.base, branch, head,
    committed: { paths, outOfScope: 0 }, uncommitted: { inScope: 0, outOfScope: 0, hidden: 0 },
    upstreamReported: 'same', checksReported: [{ name: 'hosted', result: 'passed' }], helpersReported: 'stopped', open: [],
  }
  const digest = reportDigest(report)
  if (same(value, { report: expected, digest })) return { paths, digest }
}

/**
 * Compare one peer's private return after ordinary triage. A match grants nothing.
 * @param desk - The lead's own desk. Look up only the independently assigned operation.
 * @param read - Fresh GitHub metadata. For file pages supply filename, previous_filename and status only.
 * @returns The matching references. The checkout and helper states are still the worker's statements.
 */
export async function compareReturn(lead: Lead, returned: unknown, desk: Desk, read: Read, clock: () => number = Date.now) {
  try {
    const pinned = structuredClone(lead), saved = structuredClone(returned)
    const { assignment, holder, pr, author, branch, v1, head } = pinned
    if (assignment.holder !== holder || assignmentDigest(assignment) !== assignment.digest) return hold('different holder or assignment')
    const worker = candidate(pinned, saved)
    if (!worker) return hold('different or incomplete return')
    const start = clock()
    let last = start, stopped = false
    function current() {
      if (stopped || !same(desk.lookup(assignment.op), { assignment, status: 'acknowledged', live: true })) return false
      const now = clock()
      if (now < last || !freshReading(start, now)) return false
      last = now
      return true
    }
    // The hosted reader tolerates a missing check. The lead must stop on the first lost reading.
    const checked: Read = async path => {
      try {
        if (!current()) throw Error('stale assignment')
        return await read(path)
      } catch {
        stopped = true
        throw Error('comparison stopped')
      }
    }
    const found = await hosted({ assignment, branch, pr }, checked, { author, v1, head, paths: worker.paths })
    if (stopped) return hold('lost access or stale reading')
    if (found.kind === 'hold') return found
    if (found.verdict !== 'satisfied') return hold('hosted check did not pass')
    if (!current() || !same(pinned, lead) || !same(saved, returned)) return hold('assignment or return changed')
    return { kind: 'match', assignment: assignment.digest, reportDigest: worker.digest, pr, author, branch, v1, head,
      paths: worker.paths.length, hosted: 'passed', checkoutReported: 'clean', helpersReported: 'stopped' } as const
  } catch { return hold('unavailable desk, return or metadata') }
}
