// Admission of an ordered list of pull requests to one branch.
type Revision = { repo: string, branch: string, base: string, policyRev: string, pr: number, head: string }
export type Member = { pr: number, head: string, author: string, internal: boolean, draft: boolean, carried: readonly number[] | null
  review: Revision & { approved: boolean, human: boolean }, checks: readonly (Revision & { name: string, producer: string, result: string })[] }
export type Admission = { repo: string, branch: string, base: string, policyRev: string, protected: boolean | null
  required: readonly { name: string, producer: string }[] | null
  writers: readonly string[] | null, enforced: boolean, actor: string, delegates: readonly string[], authorMayMerge: boolean, members: readonly Member[] }
export const rules = ['identity', 'protection', 'required checks', 'one writer', 'foreign writer', 'enforcement', 'members',
  'reviewed revision', 'approval', 'outside work', 'author', 'parents', 'receipts'] as const

// The parts of a revision, of a receipt and of a review. Each one counts.
export const parts = ['repo', 'branch', 'base', 'policyRev', 'pr', 'head', 'name', 'producer', 'result', 'approved', 'human', 'internal', 'draft'] as const

/** The first rule that fails is the reason. ignore is for the negative control: one rule, or one part of a rule. */
export function admit(input: Admission, ignore?: typeof rules[number] | typeof parts[number]):
  { is: 'preview', path: string, members: string[] } | { is: 'stale' | 'blocked', reason: string } {
  const { repo, branch, base, policyRev, members, writers, required } = input
  const is = (part: typeof parts[number], holds: boolean) => holds || ignore === part
  const same = (r: Revision, m: Member) => is('repo', r.repo === repo) && is('branch', r.branch === branch) && is('base', r.base === base) &&
    is('policyRev', r.policyRev === policyRev) && is('pr', r.pr === m.pr) && is('head', r.head === m.head)
  const all = (rule: (m: Member, before: readonly number[]) => boolean) => members.every((m, i) => rule(m, members.slice(0, i).map(({ pr }) => pr)))
  const holds: Record<typeof rules[number], boolean> = {
    'identity': [repo, branch, base, policyRev, input.actor, ...members.flatMap(m => [m.head, m.author])].every(text => text.trim()) && all(m => Number.isSafeInteger(m.pr) && m.pr > 0),
    'protection': input.protected === true,
    'required checks': required !== null,
    'one writer': writers !== null && writers.length < 2,
    'foreign writer': !writers?.includes('external'),
    'enforcement': !writers?.length || input.enforced,
    'members': members.length > 0 && new Set(members.map(m => m.pr)).size === members.length,
    'reviewed revision': all(m => same(m.review, m)),
    'approval': all(m => is('approved', m.review.approved) && is('human', m.review.human)),
    'outside work': all(m => is('internal', m.internal) && is('draft', !m.draft)),
    'author': input.authorMayMerge || all(m => m.author !== input.actor && !input.delegates.includes(m.author)),
    'parents': all((m, before) => m.carried !== null && m.carried.every(pr => before.includes(pr))),
    'receipts': all(m => (required ?? []).every(({ name, producer }) => {
      const own = m.checks.filter(c => is('name', c.name === name) && is('producer', c.producer === producer))
      return own.length === 1 && same(own[0], m) && is('result', own[0].result === 'success')
    })),
  }
  const reason = rules.find(rule => rule !== ignore && !holds[rule])
  if (reason) return { is: reason === 'reviewed revision' ? 'stale' : 'blocked', reason }
  return { is: 'preview', path: writers?.length ? 'queue' : 'protected pull request for a person', members: members.map(m => m.pr + ':' + m.head) }
}
