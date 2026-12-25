type Target = { repo: string, branch: string, base: string, policyRev: string }
type Member = { pr: number, head: string }
type Revision = Target & Member
type Candidate = Member & {
  author: string, internal: boolean, draft: boolean
  review: Revision & { approved: boolean, independentHuman: boolean }
  checks: readonly (Revision & { name: string, result: string })[]
}

// Trusted adapter supplies one refreshed target snapshot, all actor principals,
// BO-14 decisions and BO-10 latest checks. Null means unknown, never an empty list.
export type Admission = Target & {
  current: boolean, protected: boolean, required: readonly string[] | null
  writers: readonly ('native' | 'external')[] | null, enforced: boolean
  actor: string, principals: readonly string[], allowAuthorMerge: boolean
  members: readonly Candidate[]
}

function blocked(reason: string) {
  return { kind: 'blocked', reason } as const
}

// A preview proves neither enqueue nor landing. Recheck at the destination.
export function admitLanding(input: Admission) {
  const { repo, branch, base, policyRev, members, writers, required, actor } = input
  if (input.current !== true || input.protected !== true || !required || !writers ||
      ![repo, branch, base, policyRev, actor, ...required].every(s => s?.trim()))
    return blocked('Need current target protection, writer inventory and evidence')
  if (writers.length > 1 || writers.length === 1 && !['native', 'external'].includes(writers[0]))
    return blocked('Cannot identify a single queue writer')
  if (writers.length && input.enforced !== true)
    return blocked('Queue cannot enforce the target rules through landing')
  if (!members.length || new Set(members.map(m => m.pr)).size !== members.length)
    return blocked('Need distinct ordered pull requests')

  for (const { pr, head, review, checks, draft, internal, author } of members) {
    if (!Number.isSafeInteger(pr) || pr < 1 || !head?.trim() || !author?.trim() || !review)
      return blocked('Missing candidate identity or review')
    const matches = (r: Revision) => r.repo === repo && r.branch === branch &&
      r.base === base && r.policyRev === policyRev && r.pr === pr && r.head === head
    if (!matches(review))
      return { kind: 'stale', pr, reason: 'Reviewed revision or target changed' } as const
    if (draft !== false || internal !== true || review.approved !== true || review.independentHuman !== true)
      return blocked('Independent human decision required for PR ' + pr)
    if (input.allowAuthorMerge !== true && (actor === author || input.principals.includes(author)))
      return blocked('Author or delegate cannot submit PR ' + pr)
    for (const name of required) {
      const receipts = checks.filter(c => c.name === name)
      if (receipts.length !== 1 || !matches(receipts[0]) || receipts[0].result !== 'success')
        return blocked('Need one current successful ' + name + ' receipt for PR ' + pr)
    }
  }

  return { kind: 'preview', path: writers[0] ?? 'protected PR for human review',
    repo, branch, base, policyRev, members: members.map(({ pr, head }) => ({ pr, head })) } as const
}
