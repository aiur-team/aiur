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

/**
 * The group check of one member's own commit, tested with every member before it. `result` is the host's word for it,
 * `missing` without a check and `unverified` for a success that does not fit the admission. It explains a hold and never earns credit.
 * `after` is the key of the first earlier member that holds this one.
 */
type Check = { commit?: string, result: string, after?: string }

type Resolution = {
  request: Submission, target: string, verifiedMembers: readonly Member[], unresolved: readonly Member[]
  check?: Check // Only for a group that landed as one commit per pull request.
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

/** Find the PR heads that each later commit of this history names, also in an incomplete report. @internal */
export function laterHeads(target: Target & { base: string }, read: LandingRead) {
  if (!reaches(target, read?.history) || !Array.isArray(read.mappings)) return []
  return read.history.path.slice(1).flatMap(row => {
    const members = read.mappings.filter(m => linked(target, row, m?.association))
      .flatMap((m: Mapping) => m.association.members.filter(member).map(({ pr, head }) => ({ pr, head })))
    return members.length ? [{ commit: row.commit, members }] : []
  })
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

// Separate single admissions that one native group can hold. Their order is the group order.
function together(plan: Submission, admissions?: readonly Submission[]): admissions is readonly Submission[] {
  if (plan.action !== 'merge_queue' || !Array.isArray(admissions) || admissions.length < 2 ||
      ![...admissions].every(a => a && valid(a) && a.action === 'merge_queue' && a.members.length === 1 &&
        a.repo === plan.repo && a.branch === plan.branch && a.base === plan.base && a.provider === plan.provider &&
        a.generation === plan.generation && a.policyRev === plan.policyRev && a.method === plan.method) ||
      !admissions.some(a => same(a, plan))) return false
  return [admissions.map(a => a.entry), admissions.map(a => a.members[0].pr), admissions.map(a => a.key)]
    .every(xs => new Set(xs).size === admissions.length)
}

function joinedGroup(plan: Submission, result: Commit, mappings: Mapping[], admissions?: readonly Submission[]) {
  if (!together(plan, admissions)) return false
  const members = admissions.map(a => a.members[0]), entries = admissions.map(a => a.entry)

  // The journal pins independent approvals. The host supplies the candidate and ordered associations.
  const rows = mappings.filter(m => same(m.test?.members, members) && admissions.some(a => same(m.test?.request, a)))
  const route = rows[0]?.test.route
  return route?.kind === 'group' && text(route.sha) && same(route.entries, entries) &&
    admissions.every(a => rows.some(m => same(m.test.request, a))) &&
    rows.every(m => same(m.test.route, route) && passed(m.test.request, result, m) && same(m.association.members, members))
}

/** A check that has not finished, or ended without a verdict. It is not green, and it says nothing against its commit. @internal */
export const undecided = (result?: string) =>
  ['queued', 'pending', 'in_progress', 'running', 'waiting', 'requested', 'cancelled', 'skipped', 'neutral'].includes(result!)

/** Do two reports put the same two entries in opposite order? A shorter or incomplete list is no contradiction. @internal */
export function reordered(a: readonly string[], b: readonly string[]) {
  const places = a.filter(entry => b.includes(entry)).map(entry => b.indexOf(entry))
  return places.some((place, i) => i > 0 && place < places[i - 1])
}

// What one association says about this base, also for a commit outside the path.
const about = (plan: Target & { base: string }, x?: Mapping['association']) =>
  x?.repo === plan.repo && x.branch === plan.branch && x.base === plan.base && text(x.commit) && Array.isArray(x.members)

/**
 * List what a report says about a group with one commit per pull request, also if the report is incomplete or contradicts itself.
 * @returns `names` has each commit with a PR that it names. `against` has each check that speaks against its own request and commit.
 * A missing or undecided result does not. `open` has each commit with a check that is not green, and `bare` each PR that is named without any check. `path` has the commits from the base. `orders` has every order of queue entries, and none for a shared landing. Its own rules decide.
 * @internal
 */
export function readFacts(plan: Submission, { history, mappings, admissions }: LandingRead) {
  if (!reaches(plan, history) || !Array.isArray(mappings)) return
  const { path } = history, rows: Mapping[] = mappings.filter((m: Mapping) => about(plan, m?.association))
  const place = (m: Mapping) => path.findIndex(row => row.commit === m.association.commit)
  const names = rows.flatMap(({ association: { commit, members } }) => members.filter(member).map(({ pr }) => ({ commit, pr })))
  const against = rows.flatMap(m => {
    const { request, result } = m.test ?? {}, { commit } = m.association, row = path[place(m)]
    if (!text(result) || undecided(result) || (result === 'success' && !request) || (row ? request && passed(request, row, m) : result === 'success')) return []
    return [{ commit, result: result === 'success' ? 'unverified' : result! }]
  })
  const open = [...new Set(rows.filter(({ test }) => test && test.result !== 'success').map(m => m.association.commit))]
  const bare = names.map(({ pr }) => pr).filter(pr => !rows.some(m => m.test && m.association.members.some(a => a?.pr === pr)))
  if (rows.some(m => place(m) === 0 && m.association.members.length > 1)) return { names, against, open, bare, path: path.map(row => row.commit), orders: [] }

  const ours = (a?: Submission) => a?.provider === plan.provider && a.generation === plan.generation && text(a.entry)
  const checks = rows.filter(m => place(m) >= 0 && ours(m.test?.request)).sort((a, b) => place(a) - place(b))
  // Entries on one commit have no order among themselves. A second commit for one entry is no second place.
  const single = checks.filter(m => same(m.association.members, m.test.request.members) &&
    !checks.some(other => place(other) === place(m) && other.test.request.entry !== m.test.request.entry))
  const lists = checks.map(({ test: { route } }) => route?.kind === 'group' && Array.isArray(route.entries) ? route.entries : [])
  // Before one of them has landed, the queue can still change its order.
  const group = Array.isArray(admissions) ? admissions.filter(ours) : []
  const listed = names.some(({ pr }) => group.some(a => Array.isArray(a.members) && a.members.some((m: Member) => m?.pr === pr))) ? group.map(a => a.entry!) : []
  const orders = [listed, [...new Set(single.map(m => m.test.request.entry!))], ...lists].map(order => order.filter(text))
  return { names, against, open, bare, path: path.map(row => row.commit), orders: orders.filter(order => order.length > 1) }
}

/**
 * Judge each listed member of a native group that landed as one commit per pull request.
 * Each commit must name only its own pull request, and its check every pull request up to it. A commit that names an earlier one too gives that one two commits, and proves neither.
 * A member is proven only at its own commit, by its own check, after every member before it.
 * @returns Nothing for any other landing, such as one shared squash, or without the original admissions.
 * @internal
 */
export function readChain(plan: Submission, read: LandingRead) {
  const facts = readFacts(plan, read), { history, mappings, admissions } = read
  if (!facts?.orders.length || !together(plan, admissions)) return
  const { names, orders } = facts, { path } = history
  const members = admissions.map(a => a.members[0]), entries = admissions.map(a => a.entry!)
  if (!path.some(({ commit }) => names.some(name => name.commit === commit && members.some(m => m.pr === name.pr)))) return
  const disputed = orders.some(a => orders.some(b => reordered(a, b)))
  let open = !disputed, after: string | undefined
  return admissions.map((request, i) => {
    const { pr } = members[i], result = path[i], at = mappings.filter((m: Mapping) => result && m?.association?.commit === result.commit)
    // A report that also proves the exit of this member contradicts itself.
    const own = !exitReceipt(request, read) && names.every(name => name.pr !== pr || name.commit === result?.commit) && at.length > 0 && at.every((m: Mapping) => {
      const { test, association } = m
      return linked(plan, result, association) && passed(request, result, m) && test.route.kind === 'group' && text(test.route.sha) &&
        same(test.members, members.slice(0, i + 1)) && same(test.route.entries, entries.slice(0, i + 1)) &&
        same(association.members, request.members)
    })
    open &&= own
    // Show what the report has for this member, a bad result first.
    const known: Mapping[] = mappings.filter((m: Mapping) => about(plan, m?.association) &&
      (same(m.association.members, request.members) || same(m.test?.request, request)))
    const results = known.map(m => m.test?.result).filter(text)
    const named = known.find(m => m.association.members.some(m => same(m, members[i]))), commit = own ? result.commit : named?.association.commit
    const check: Check = { ...(commit && { commit }), result: own ? 'success' : results.find(value => value !== 'success') ?? (results.length ? 'unverified' : 'missing'),
      ...(after && { after }) }
    if (!open && !disputed) after ??= request.key
    return { request, check, proven: open }
  })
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

  const step = readChain(request, read)?.find(item => same(item.request, request))
  if (step) {
    const { check, proven } = step, { commit } = check
    if (proven && commit) return { kind: 'landed', request, target, commit, verifiedMembers: request.members, unresolved: [], check }
    if (saved?.kind === 'left') return saved
    if (saved?.kind === 'uncertain' && saved.observed && saved.observed.commit !== commit) return saved
    return { ...unknown, check, ...(commit && { observed: { commit, members: request.members } }) }
  }

  // Without the list its first member can use its own evidence, but not against the rest of the same report.
  const facts = request.action === 'merge_queue' ? readFacts(request, read) : undefined
  if (facts?.orders.some(order => order.includes(request.entry!)) && (facts.orders.some(a => facts.orders.some(b => reordered(a, b))) ||
      facts.names.some(({ commit, pr }) => commit !== read.history.path[0]?.commit && request.members.some(m => m.pr === pr)))) return saved ?? unknown

  // Apart from such a group, only the first commit can have the exact approved parent. A later descendant cannot borrow its checks.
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
