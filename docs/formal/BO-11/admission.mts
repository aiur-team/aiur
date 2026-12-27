// Admission of an ordered list of pull requests to one branch.
type Revision = { repo: string, branch: string, base: string, policyRev: string, pr: number, head: string }
export type Member = { pr: number, head: string, author: string, internal: boolean, draft: boolean, carried: readonly number[] | null
  review: Revision & { approved: boolean, human: boolean, exception?: { author: string, attested: string, handedOff: string } }, checks: readonly (Revision & { name: string, producer: string, result: string })[] }
export type Admission = { current: boolean, repo: string, branch: string, base: string, policyRev: string, protected: boolean | null
  required: readonly { name: string, producer: string }[] | null
  writers: readonly string[] | null, enforced: boolean, actor: string, delegates: readonly string[], authorMayMerge: boolean, members: readonly Member[] }
export const rules = ['snapshot', 'identity', 'protection', 'required checks', 'check names', 'check listed twice', 'known writer', 'one writer', 'foreign writer', 'enforcement', 'members',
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
    // One refreshed reading of the target. Absent flags are not a permission.
    'snapshot': input.current === true,
    'identity': [repo, branch, base, policyRev, input.actor, ...(input.delegates ?? ['']), ...members.flatMap(m => [m.head, m.author])].every(text => text?.trim()) && all(m => Number.isSafeInteger(m.pr) && m.pr > 0),
    'protection': input.protected === true,
    'required checks': Boolean(required),
    'check names': (required ?? []).every(r => r?.name?.trim() && r.producer?.trim()),
    'check listed twice': new Set((required ?? []).map(r => JSON.stringify([r?.name, r?.producer]))).size === (required ?? []).length,
    'known writer': (writers ?? []).every(writer => writer === 'native' || writer === 'external'),
    'one writer': Boolean(writers) && writers!.length < 2,
    'foreign writer': !writers?.includes('external'),
    'enforcement': !writers?.length || input.enforced === true,
    'members': members.length > 0 && new Set(members.map(m => m.pr)).size === members.length,
    'reviewed revision': all(m => Boolean(m.review) && same(m.review, m)),
    'approval': all(m => {
      const exception = m.review?.exception
      const worker = m.review?.human === false && exception?.author === m.author &&
        exception?.attested === m.head && exception?.handedOff === m.head
      return is('approved', m.review?.approved === true) && (worker || is('human', m.review?.human === true && !exception))
    }),
    'outside work': all(m => is('internal', m.internal === true) && is('draft', m.draft === false)),
    'author': input.authorMayMerge === true || all(m => [input.actor, ...(input.delegates ?? [])].every(
      id => id?.trim().toLowerCase() !== m.author?.trim().toLowerCase())),
    'parents': all((m, before) => Boolean(m.carried) && m.carried!.every(pr => before.includes(pr))),
    'receipts': all(m => (required ?? []).every(r => {
      const own = (m.checks ?? []).filter(c => is('name', c.name === r?.name) && is('producer', c.producer === r?.producer))
      return own.length === 1 && same(own[0], m) && is('result', own[0].result === 'success')
    })),
  }
  const reason = rules.find(rule => rule !== ignore && !holds[rule])
  if (reason) return { is: reason === 'reviewed revision' ? 'stale' : 'blocked', reason }
  return { is: 'preview', path: writers?.length ? 'queue' : 'protected pull request for a person', members: members.map(m => m.pr + ':' + m.head) }
}

/** Each eligible native submission still needs its own merge grant and mode. */
export function submission(input: Admission, mode: 'human' | 'after_approval' | 'automatic', grant: boolean, countWorkerAsHuman = false) {
  const path = admit(input)
  if (!grant || path.is !== 'preview' || path.path !== 'queue' || mode === 'human') return false
  return mode === 'automatic' || countWorkerAsHuman || input.members.every(m => m.review.human)
}
