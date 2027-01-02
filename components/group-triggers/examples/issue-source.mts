// Read all open issues of the repository once, as planning-refresh.mts and a refresh request (queue-refresh.mts) need them.
// An event or a remembered list can miss an issue. This reads every page again, so a new issue shows up without its event. Seeing it gives no scope, no claim and no start.
// The caller supplies the read and decides when to call. It writes, saves and retries nothing.
// Two equal lists are not a snapshot. The limits:
// - GitHub's times have whole seconds. A second edit within one second leaves the version as it was.
// - An issue that opens or changes after its page was read for the second time shows in the next call only.
// - A change that is over before the second list is not seen if it left every listed row as it was.
// - If GitHub leaves out the same rows both times, for example with the same short page, the answer is complete and wrong.
// - Rows that move between the pages can hide the same issue in both lists.
// - The blockers are read once. Exchanging one for another after that is not seen if the issue keeps its version and both numbers.
// - More than 1000 open rows, or one blocker in another repository, keep every answer incomplete.
import type { Inputs, Issue } from '../../group-queue/examples/planning-refresh.mts'
import type { Read } from '../../work-claims/examples/observed.mts'
import { all, counted } from './pull-source.mts'

type Row = Record<string, unknown>
/** `rows` is empty unless the answer is complete. `reads` counts every request that was sent, also a refused one. */
export type IssuePass = Inputs['issues'] & { reads: number, reason?: string }

function need(condition: unknown, reason: string): asserts condition {
  if (!condition) throw Error(reason)
}
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const here = (row: Row) => row.repository_url === 'https://api.github.com/repos/aiur-team/aiur'
const once = (rows: readonly { number: unknown }[]) => new Set(rows.map(({ number }) => number)).size === rows.length

type Stated = { total?: number, open?: number }
/** How many blockers GitHub states, all of them and the open ones. Undefined means that it did not say. That is not zero. */
function stated({ issue_dependencies_summary: summary }: Row): Stated {
  const [total, open] = ['total_blocked_by', 'blocked_by'].map(key => {
    const count = (summary as Row | null | undefined)?.[key] ?? undefined
    need(count === undefined || count === 0 || positive(count), 'a number of blockers is not readable')
    return count
  })
  need(total === undefined || open === undefined || open <= total, 'the numbers of blockers contradict each other')
  return { total, open }
}

/** Every open row, also pull requests. They share the pages with the issues, so only the whole list can show that it moved. */
async function openRows(get: Read) {
  const rows = (await all(get, 'issues?state=open&sort=created&direction=asc')).map(row => {
    const { id, number, updated_at: version } = row, pull = !!row.pull_request
    need(positive(id) && positive(number) && text(version) && row.state === 'open' && here(row), 'an issue is not readable')
    return { id, number, pull, version, blocked: stated(row) }
  })
  need(once(rows), 'an issue is listed twice')
  return rows
}

/** Read each page of blockers, unless GitHub says that there are none. An open one has to be in the list of open issues, and a closed one not. */
async function blockers(get: Read, number: number, { total, open }: Stated, listed: ReadonlySet<number>): Promise<Issue['needs']> {
  if (total === 0) return []
  const needs = (await all(get, 'issues/' + number + '/dependencies/blocked_by')).map(row => {
    need(here(row), 'a blocker is in another repository')
    need(positive(row.number) && (row.state === 'open' || row.state === 'closed'), 'a blocker is not readable')
    need(listed.has(row.number) === (row.state === 'open'), 'a blocker does not match the list')
    return { number: row.number, open: row.state === 'open' }
  })
  const agrees = (count: number | undefined, found: Issue['needs']) => count === undefined || count === found.length
  need(once(needs) && agrees(total, needs) && agrees(open, needs.filter(blocker => blocker.open)), 'the blockers do not match their number')
  return needs
}

/**
 * List everything open, read the blockers, list everything again and compare.
 * @param read - One GET of the GitHub REST API. It must reject when there is no complete answer.
 * @param limit - How many requests this call may send.
 * @returns Complete only if every page was read and both lists are equal. Otherwise keep the last planning page, the claims and the open requests as they are.
 */
export async function readIssues(read: Read, limit = 500): Promise<IssuePass> {
  const { state, get } = counted(read, limit)
  try {
    const first = await openRows(get), listed = new Set(first.map(({ number }) => number)), rows: Issue[] = []
    for (const { number, pull, version, blocked } of first) {
      if (!pull) rows.push({ number, revision: version, needs: await blockers(get, number, blocked, listed) })
    }
    const last = await openRows(get)
    need(JSON.stringify(first) === JSON.stringify(last), 'the list changed during the read')
    return { complete: true, rows, reads: state.reads }
  } catch (error) {
    // Only the fixed words of this file and pull-source.mts, never those of a provider.
    return { complete: false, rows: [], reads: state.reads, reason: (error as Error).message }
  }
}
