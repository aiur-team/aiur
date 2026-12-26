type Member = { pr: number, head: string }
// Frozen when the change was admitted. key is the original submission.
export type Submission = { key: string, repo: string, branch: string, members: readonly Member[] }

// One trusted read of the host for this target. Read the queue first, then the
// PRs, then the history, so a landing during the read is not taken for an exit.
export type Observation = {
  repo: string, branch: string
  queue: { prs: readonly number[], complete: boolean } | null
  // The host's own merge record. commit is the merge or squash commit it names.
  pulls: readonly (Member & { repo: string, branch: string, state: 'open' | 'closed' | 'merged', draft: boolean, commit: string | null })[]
  // The target's first-parent history, oldest first. complete means it covers everything since submission.
  history: { rows: readonly Row[], complete: boolean }
  // Current required results for each tested tree. The provider may omit the members.
  tests: readonly { tree: string, passed: boolean, members: readonly Member[] | null }[]
  // Authenticated, frozen integration PRs. Never build these from a PR body or branch name.
  integrations: readonly (Member & { base: string, tree: string, members: readonly Member[] })[]
}
type Row = { commit: string, parent: string, tree: string }

// Repeated reads return the same key, so a caller can record each outcome once.
export type Outcome = Member & (
  | { status: 'landed', commit: string, through?: number, key: string }
  | { status: 'exited', reason: string, key: string }
  | { status: 'unresolved', reason: string })

const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0
const same = (a: unknown, b: unknown) => text(a) && a === b
const lists = (members: readonly Member[], { pr, head }: Member) => {
  const found = members.filter(m => m.pr === pr)
  return found.length === 1 && same(found[0].head, head)
}

// Find where the host says this PR landed, or explain what is missing.
function landed(change: Member, { repo, branch }: Submission, { pulls, history: { rows }, tests }: Observation): Row | string {
  const records = pulls.filter(p => p.repo === repo && p.pr === change.pr)
  if (records.length !== 1) return 'No single merge record for this PR'
  const [record] = records
  if (record.state !== 'merged') return 'Not recorded as merged'
  if (record.branch !== branch) return 'Merged into another branch'
  if (!same(record.head, change.head)) return 'Merged at another head'
  const at = rows.findIndex(row => same(row.commit, record.commit))
  if (at < 0) return 'Merge commit is not in the target history'
  // The landed tree must have passed. A later landed group that names this
  // PR also counts. A group that never landed does not.
  const passed = tests.some(({ tree, passed, members }) => passed === true && (same(tree, rows[at].tree)
    ? !members?.length || lists(members, change)
    : lists(members ?? [], change) && rows.slice(at).some(row => same(row.tree, tree))))
  return passed ? rows[at] : 'No passing result for the landed tree'
}

// Leaving the queue counts only with a complete queue and history and no sign of a landing.
function exit({ pr, head }: Member, { repo, branch }: Submission, { queue, pulls, history, tests }: Observation) {
  const records = pulls.filter(p => p.repo === repo && p.pr === pr)
  if (records.length !== 1 || !['open', 'closed'].includes(records[0].state) || queue?.complete !== true || queue.prs.includes(pr) ||
      history.complete !== true || tests.some(t => t.members?.some(m => m.pr === pr) && history.rows.some(row => same(row.tree, t.tree)))) return
  const [record] = records
  return record.state === 'closed' ? 'Closed without merging' : record.branch !== branch ? 'Target branch changed'
    : !same(record.head, head) ? 'Head changed' : record.draft ? 'Returned to draft' : 'Left the queue while open'
}

// Report each submitted PR on its own. This reads supplied facts only. It never
// submits again, closes a ticket or starts a repair.
export function confirmLanding(submission: Submission, seen: Observation): Outcome[] | 'invalid' {
  const { key, repo, branch, members } = submission
  if (![key, repo, branch].every(text) || !members.length || new Set(members.map(m => m.pr)).size !== members.length ||
      !members.every(m => Number.isSafeInteger(m.pr) && text(m.head)) || seen.repo !== repo || seen.branch !== branch) return 'invalid'
  return members.map(({ pr, head }): Outcome => {
    const member = { pr, head }
    const done = (row: Row, through?: number): Outcome => ({ ...member, status: 'landed', commit: row.commit,
      ...(through !== undefined && { through }), key: JSON.stringify([key, pr, 'landed', row.commit]) })
    let result = landed(member, submission, seen)
    if (typeof result !== 'string') return done(result)

    // The member's own PR may still be open when one integration PR carried it.
    const carriers = seen.integrations.filter(i => i.members.some(m => m.pr === pr))
    for (const carrier of carriers) {
      result = landed(carrier, submission, seen)
      if (typeof result === 'string') continue
      if (lists(carrier.members, member) && same(result.tree, carrier.tree) && same(result.parent, carrier.base)) return done(result, carrier.pr)
      result = 'Integration PR does not match its approved members, base or tree'
    }
    const reason = carriers.length ? undefined : exit(member, submission, seen)
    return reason ? { ...member, status: 'exited', reason, key: JSON.stringify([key, pr, 'exited']) }
      : { ...member, status: 'unresolved', reason: result }
  })
}
