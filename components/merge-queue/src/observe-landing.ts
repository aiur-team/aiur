import { isDeepStrictEqual as same } from 'node:util'

type Member = { pr: number, head: string }
type Target = { repo: string, branch: string }
type Commit = { parent: string, commit: string, tree: string }

/** Original approved intent. A protected PR may have no queue entry. Keep member order and proof references. */
export type Submission = Target & {
  action: 'merge_queue' | 'external' | 'protected_pr'
  key: string, provider: string, entry?: string, generation: number, base: string, policyRev: string
  authorityRef: string, proofRefs: readonly string[], method: 'merge' | 'squash' | 'rebase', members: readonly Member[]
}

type Route = { kind: 'direct' } | { kind: 'group', sha: string, entries: readonly string[] } |
  { kind: 'integration', change: Member }
type Candidate = { request: Submission, members: readonly Member[], tree: string, route: Route }

/** Host-authenticated association and independent protected checks. Composition is a separate reconstruction. */
export type Mapping = {
  test: Candidate & { result: string, authorized: boolean }
  association: Target & { base: string, commit: string, members: readonly Member[], route: Route }
  composition?: Candidate
}

/** Ordered target ancestry from the approved base to this tip. An exit needs positive provider history too. */
export type LandingRead = {
  history: Target & { path: readonly Commit[], tip: string }
  mappings: readonly Mapping[]
  /** Original journal records, in group order, when the host groups separate admissions. */
  admissions?: readonly Submission[]
  exit?: {
    request: Submission, tip: string, complete: boolean, active: readonly string[],
    open: boolean, removedWithoutLanding: boolean, reason: string
  }
}

type Resolution = {
  request: Submission, target: string, verifiedMembers: readonly Member[], unresolved: readonly Member[]
} & (
  | { kind: 'landed' | 'partial', commit: string }
  | { kind: 'left', followUp: { key: string, reason: string } }
  | { kind: 'uncertain', observed?: { commit: string, members: readonly Member[] } }
)

const text = (value: unknown) => typeof value === 'string' && Boolean(value.trim())
const member = (row: Member) => Number.isSafeInteger(row?.pr) && row.pr > 0 && text(row.head)

function valid(plan: Submission) {
  const { members, proofRefs, generation, entry } = plan
  return Number.isSafeInteger(generation) && generation > 0 && (entry === undefined || text(entry)) &&
    ['merge_queue', 'external', 'protected_pr'].includes(plan.action) && (plan.action !== 'merge_queue' || text(entry)) &&
    ['merge', 'squash', 'rebase'].includes(plan.method) && Array.isArray(proofRefs) && proofRefs.length > 0 &&
    [plan.repo, plan.branch, plan.base, plan.provider, plan.key, plan.policyRev, plan.authorityRef, ...proofRefs].every(text) &&
    Array.isArray(members) && members.length > 0 && [...members].every(member) &&
    new Set(members.map(m => m.pr)).size === members.length
}

function reaches(plan: Target & { base: string }, history: LandingRead['history']) {
  if (history?.repo !== plan.repo || history.branch !== plan.branch || !Array.isArray(history.path)) return false
  let parent = plan.base
  const seen = new Set([parent])
  for (const row of history.path) {
    if (row?.parent !== parent || !text(row.commit) || !text(row.tree) || seen.has(row.commit)) return false
    seen.add(row.commit)
    parent = row.commit
  }
  return parent === history.tip
}

function linked(plan: Target & { base: string }, result: Commit, association: Mapping['association']) {
  return association?.repo === plan.repo && association.branch === plan.branch &&
    association.base === plan.base && association.commit === result.commit && Array.isArray(association.members)
}

/**
 * Find PR heads named by the target even if a submitter is missing its queue receipt.
 * @returns A reason to hold a retry. Only confirmLanding can establish delivery.
 */
export function observedHeads(target: Target & { base: string }, read: LandingRead) {
  if (!reaches(target, read?.history) || !Array.isArray(read.mappings)) return
  const result = read.history.path[0]
  if (!result) return
  const members = read.mappings.filter(m => linked(target, result, m?.association))
    .flatMap((m: Mapping) => m.association.members.filter(member).map(({ pr, head }) => ({ pr, head })))
  if (members.length) return { commit: result.commit, members }
}

function passed(plan: Submission, result: Commit, { test, association }: Mapping) {
  return test?.authorized === true && test.result === 'success' && same(test.request, plan) &&
    test.tree === result.tree && same(test.route, association.route)
}

function proves(plan: Submission, result: Commit, mapping: Mapping) {
  if (!passed(plan, result, mapping)) return false
  const { test, association, composition } = mapping
  const { route, members } = test
  if (plan.action === 'merge_queue' && route?.kind !== 'group') return false
  if (!same(members, plan.members) &&
      !(members?.length === 1 && plan.members.some(m => same(members[0], m)))) return false
  switch (route?.kind) {
    case 'direct':
      return members.length === 1 && same(association.members, members)
    case 'group':
      return text(route.sha) && Array.isArray(route.entries) && [...route.entries].every(text) &&
        route.entries.length === members.length && new Set(route.entries).size === members.length &&
        plan.entry === route.entries[0] && same(association.members, members)
    case 'integration':
      return member(route.change) && plan.members.every(m => m.pr !== route.change.pr) &&
        same(association.members, [route.change]) && same(composition,
          { request: plan, members, tree: result.tree, route })
    default: return false
  }
}

function joinedGroup(plan: Submission, result: Commit, mappings: Mapping[], admissions?: readonly Submission[]) {
  if (plan.action !== 'merge_queue' || !Array.isArray(admissions) || admissions.length < 2 ||
      ![...admissions].every(a => a && valid(a) && a.action === 'merge_queue' && a.members.length === 1 &&
        a.repo === plan.repo && a.branch === plan.branch && a.base === plan.base && a.provider === plan.provider &&
        a.generation === plan.generation && a.policyRev === plan.policyRev && a.method === plan.method) ||
      !admissions.some(a => same(a, plan))) return false
  const members = admissions.map(a => a.members[0]), entries = admissions.map(a => a.entry)
  if ([entries, members.map(m => m.pr), admissions.map(a => a.key)].some(xs => new Set(xs).size !== admissions.length))
    return false

  // The journal pins independent approvals. The host supplies the candidate and ordered associations.
  const rows = mappings.filter(m => same(m.test?.members, members) && admissions.some(a => same(m.test?.request, a)))
  const route = rows[0]?.test.route
  return route?.kind === 'group' && text(route.sha) && same(route.entries, entries) &&
    admissions.every(a => rows.some(m => same(m.test.request, a))) &&
    rows.every(m => same(m.test.route, route) && passed(m.test.request, result, m) && same(m.association.members, members))
}

function exitReceipt(plan: Submission, read: LandingRead) {
  const { exit } = read
  if (plan.entry && exit?.complete === true && exit.removedWithoutLanding === true && exit.open === true &&
      text(exit.reason) && same(exit.request, plan) && exit.tip === read.history.tip &&
      Array.isArray(exit.active) && [...exit.active].every(text) && !exit.active.includes(plan.entry))
    return { key: JSON.stringify([plan.repo, plan.branch, plan.provider, plan.generation, plan.key, plan.entry]),
      reason: exit.reason }
}

// The reader supplies current results. If they disagree on one candidate, it needs a fresh read.
function confirmedGroups(request: Submission, result: Commit, mappings: Mapping[]) {
  const rejected = mappings.filter(m => same(m.test?.request, request) && !proves(request, result, m))
  return mappings.filter(m => proves(request, result, m) &&
    !rejected.some(r => same(m.test.route, r.test.route) && same(m.test.members, r.test.members)))
    .map(m => m.test.members)
}

function resolve(request: Submission, read: LandingRead, prior?: Resolution): Resolution {
  const target = request.branch
  const unknown = { kind: 'uncertain', request, target, verifiedMembers: [], unresolved: request.members } as const
  if (!valid(request)) return unknown
  const saved = same(prior?.request, request) ? prior : undefined
  if (saved?.kind === 'landed') return saved
  if (!reaches(request, read?.history) || !Array.isArray(read.mappings)) return saved ?? unknown
  const followUp = exitReceipt(request, read)
  if (followUp) {
    if (saved?.kind === 'partial') return saved
    if ((saved?.kind === 'uncertain' && saved.observed) || read.mappings.some(m =>
      same(m?.test?.request, request) || !Array.isArray(m?.association?.members) ||
      m.association.members.some((x: Member) => request.members.some(y => same(x, y)))))
      return saved?.kind === 'uncertain' ? saved : unknown
    return { ...unknown, kind: 'left', followUp }
  }

  // Only the first commit can have the exact approved parent. A later descendant cannot borrow its checks.
  const result = read.history.path[0]
  if (result && (!saved || !('commit' in saved) || result.commit === saved.commit)) {
    const mappings: Mapping[] = read.mappings.filter(m => linked(request, result, m?.association))
    const verified = confirmedGroups(request, result, mappings)
    if (verified.some(group => same(group, request.members)) || joinedGroup(request, result, mappings, read.admissions))
      return { kind: 'landed', request, target, commit: result.commit, verifiedMembers: request.members, unresolved: [] }
    if (saved?.kind === 'partial') return saved
    if (verified.length && verified.every(group => same(group, verified[0])))
      return { kind: 'partial', request, target, commit: result.commit, verifiedMembers: verified[0],
        unresolved: request.members.filter(m => m.pr !== verified[0][0].pr) }
    if (mappings.length) {
      const previous = saved?.kind === 'uncertain' && saved.observed
      if (previous && previous.commit !== result.commit) return saved
      const members = request.members.filter(m => previous && previous.members.some(item => same(m, item)) ||
        mappings.some(row => row.association.members.some(item => same(m, item))))
      const integration = mappings.some(({ test, association }) => test?.route?.kind === 'integration' &&
        same(test.request, request) && same(association.members, [test.route.change]))
      if (members.length || integration) return { ...unknown, observed: { commit: result.commit, members } }
    }
  }

  return saved ?? unknown
}

/**
 * Establish what landed without authorizing any retry, tracker edit or release.
 * @param prior - Only a trusted saved result from this observer. Keep confirmed evidence across incomplete reads.
 * @returns Confirmed members, unresolved work, or a stable follow-up key for a verified queue exit.
 */
export function confirmLanding(request: Submission, read: LandingRead, prior?: Resolution): Resolution {
  return structuredClone(resolve(request, read, prior))
}
