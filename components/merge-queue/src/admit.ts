type Target = { repo: string, branch: string, base: string, policyRev: string }
type Member = { pr: number, head: string }
type Revision = Target & Member
type Check = { name: string, producer: string }
type Review = Revision & {
  approved: boolean, independentHuman: boolean
  // Hosts with an existing independent human receipt can keep using it. An exception needs BO-14's full decision.
  decision?: {
    source: string, author: string, provenance: string, queued: boolean, mode: 'required' | 'off'
    reviewer?: string, attestedHead?: string, handoffHead?: string
    modelReview?: { key: string, writers: readonly string[] } // BO-14 evidence and authenticated writers
  }
}
type Candidate = Member & {
  author: string, internal: boolean, draft: boolean
  review: Review
  checks: readonly (Revision & Check & { result: string })[]
  carried: readonly number[] | null // other open PRs whose commits this head contains
}

/** One current target snapshot with the caller’s principals, queue writers, reviews and latest checks. Null lists mean unknown. */
export type Admission = Target & {
  current: boolean, protected: boolean, required: readonly Check[] | null
  writers: readonly ('native' | 'external')[] | null, enforced: boolean
  actor: string, principals: readonly string[], allowAuthorMerge: boolean
  members: readonly Candidate[]
}

function reviewed(review: Review, author: string, queued: boolean) {
  if (review.approved !== true) return false
  if (!('decision' in review)) return review.independentHuman === true
  const decision = review.decision
  if (!decision || decision.provenance !== 'internal' || decision.author !== author ||
      typeof decision.queued !== 'boolean' || (queued && !decision.queued) ||
      typeof decision.source !== 'string' || !decision.source.trim()) return false
  if ('modelReview' in decision) {
    const model = decision.modelReview
    if (typeof model?.key !== 'string' || !model.key.trim() || !Array.isArray(model.writers) ||
        !Array.from(model.writers).every(id => typeof id === 'string' && id.trim())) return false
  }
  if (decision.mode === 'off') return review.independentHuman === false && decision.reviewer === undefined &&
    decision.attestedHead === review.head && decision.handoffHead === review.head
  return decision.mode === 'required' && review.independentHuman === true &&
    decision.attestedHead === undefined && decision.handoffHead === undefined &&
    typeof decision.reviewer === 'string' && !!decision.reviewer.trim() &&
    decision.reviewer.trim().toLowerCase() !== author.trim().toLowerCase()
}

function blocked(reason: string) {
  return { kind: 'blocked', reason } as const
}

function orderProblem(members: readonly Candidate[]) {
  if (!Array.isArray(members) || !members.length) return blocked('Need distinct ordered pull requests')
  const earlier = new Set<number>()
  for (const member of members) {
    if (!member) return blocked('Need distinct ordered pull requests')
    const { pr, carried } = member
    if (!Number.isSafeInteger(pr) || pr < 1 || earlier.has(pr)) return blocked('Need distinct ordered pull requests')
    if (!Array.isArray(carried) || carried.some(parent => !earlier.has(parent)))
      return blocked('Unknown or unselected parent work in PR ' + pr)
    earlier.add(pr)
  }
}

/**
 * Preview whether an ordered PR batch has current approvals and checks.
 * Use authenticated account IDs for authors, the actor and all accounts it acts for.
 * @returns A native queue or human review path, stale review evidence or a blocker. Recheck before landing.
 */
export function admitLanding(input: Admission) {
  const { repo, branch, base, policyRev, members, writers, required, actor } = input
  if (input.current !== true || input.protected !== true || !Array.isArray(required) || !Array.isArray(writers) ||
      ![repo, branch, base, policyRev, actor, ...required.flatMap(r => [r?.name, r?.producer])].every(s => s?.trim()))
    return blocked('Need current target protection, writer inventory and evidence')
  // One receipt must not count for two entries. The list itself needs a correction.
  if (new Set(required.map(r => JSON.stringify([r.name, r.producer]))).size !== required.length)
    return blocked('Target lists the same required check twice')
  if (writers.length > 1 || writers.length === 1 && !['native', 'external'].includes(writers[0]))
    return blocked('Cannot identify a single queue writer')
  if (writers[0] === 'external')
    return blocked('An external queue owns landing. Observe only')
  if (writers.length && input.enforced !== true)
    return blocked('Queue cannot enforce the target rules through landing')
  const invalid = orderProblem(members)
  if (invalid) return invalid

  if (!Array.isArray(input.principals) || input.principals.some(id => typeof id !== 'string' || !id.trim()))
    return blocked('Need the full list of accounts the actor represents')
  const submitters = new Set([actor, ...input.principals].map(id => id.trim().toLowerCase()))
  const parents: Record<number, number[]> = {}
  for (const { pr, head, review, checks, carried, draft, internal, author } of members) {
    if (!head?.trim() || !author?.trim() || !review)
      return blocked('Missing candidate identity or review')
    const matches = (r: Revision) => r.repo === repo && r.branch === branch &&
      r.base === base && r.policyRev === policyRev && r.pr === pr && r.head === head
    if (!matches(review))
      return { kind: 'stale', pr, reason: 'Reviewed revision or target changed' } as const
    if (draft !== false || internal !== true || !reviewed(review, author, writers[0] === 'native'))
      return blocked('Ineligible PR or incomplete review evidence for PR ' + pr)
    const authors = [author, ...(review.decision?.modelReview?.writers ?? [])]
    if (input.allowAuthorMerge !== true && authors.some(id => submitters.has(id.trim().toLowerCase())))
      return blocked('Author or delegate cannot submit PR ' + pr)
    if (carried?.length) parents[pr] = [...new Set(carried)].sort((a, b) => a - b)
    for (const { name, producer } of required) {
      const receipts = checks.filter(c => c.name === name && c.producer === producer)
      if (receipts.length !== 1 || !matches(receipts[0]) || receipts[0].result !== 'success')
        return blocked('Need one current successful ' + name + ' receipt for PR ' + pr)
    }
  }

  return { kind: 'preview', path: writers.length ? 'native' : 'protected PR for human review',
    repo, branch, base, policyRev, members: members.map(({ pr, head }) => ({ pr, head })),
    ...(Object.keys(parents).length ? { parents } : {}) } as const
}

type ReadyQueue = Omit<Admission, 'members'> & {
  members: readonly (Candidate & { readyAtMs: number })[]
}

function prefix(input: ReadyQueue, cap: number) {
  const check = (length: number) => admitLanding({ ...input, members: input.members.slice(0, length) })
  let stop = Math.min(cap, input.members.length)
  const all = check(stop)
  if (all.kind === 'preview' || stop <= 1) return all

  // A longer prefix cannot clear a failed member. Never skip ahead in the queue.
  let best = check(1)
  if (best.kind !== 'preview') return best
  while (best.members.length + 1 < stop) {
    const count = Math.floor((best.members.length + stop) / 2)
    const next = check(count)
    if (next.kind === 'preview') best = next
    else stop = count
  }
  return best
}

const milliseconds = (value: number) => Number.isSafeInteger(value) && value >= 0

/**
 * Preview the longest compatible prefix on one target. Never enqueue, grant permission or infer a landing.
 * @param input - Current queue order with the original proven ready time of each head, retained across restarts.
 * @param timing - One effective project and host cap. Supply the observation time and optional grouping window
 * in milliseconds. Omit maxWaitMs to proceed immediately, even for one member.
 * @returns Native timing advice or a human review path. Refresh admission and authority at the protected write.
 */
export function previewBatch(input: ReadyQueue, timing: { cap: number, nowMs: number, maxWaitMs?: number }) {
  const { cap, nowMs, maxWaitMs = 0 } = timing
  if (!Number.isSafeInteger(cap) || cap < 1 || !milliseconds(nowMs) || !milliseconds(maxWaitMs))
    return blocked('Need a positive batch cap and bounded times')
  const invalid = orderProblem(input.members)
  if (invalid) return invalid
  const plan = prefix(input, cap)
  if (plan.kind !== 'preview') return plan
  if (plan.path !== 'native') return { ...plan, path: plan.path, timing: 'review' } as const

  let oldestReadyAtMs = nowMs, lastReadyAtMs = 0
  for (let i = 0; i < plan.members.length; i++) {
    const { readyAtMs } = input.members[i]
    if (!milliseconds(readyAtMs) || readyAtMs > nowMs) return blocked('Need a proven ready time for every member')
    oldestReadyAtMs = Math.min(oldestReadyAtMs, readyAtMs)
    lastReadyAtMs = Math.max(lastReadyAtMs, readyAtMs)
  }
  const deadline = oldestReadyAtMs + maxWaitMs
  if (!milliseconds(deadline)) return blocked('Grouping deadline is out of range')
  const dueAtMs = plan.members.length === cap ? Math.min(deadline, lastReadyAtMs) : deadline
  return { ...plan, path: plan.path, timing: nowMs < dueAtMs ? 'wait' : 'available', oldestReadyAtMs, dueAtMs } as const
}

/**
 * Plan smaller test batches while the approved base stays healthy and the batch stays unchanged.
 * @param failed - Ordered groups that repeated the same failure on identical inputs.
 * @param budget - Total probes allowed. Each split requires two.
 * @returns Ordered halves to test. A split across a stack stays unresolved and consumes no probes.
 */
export function planProbes(frozen: ReturnType<typeof admitLanding>, now: ReturnType<typeof admitLanding>,
  failed: readonly (readonly Member[])[], budget: number, baseHealthy: boolean) {
  const probes: (readonly Member[])[] = []
  if (baseHealthy !== true || now.kind !== 'preview' || JSON.stringify(now) !== JSON.stringify(frozen)) return probes
  const key = (group: readonly Member[]) => JSON.stringify(group.map(m => [m.pr, m.head]))
  const reproduced = new Set(failed.map(key))
  const groups: (readonly Member[])[] = [now.members]
  const { parents } = now
  for (const group of groups) {
    if (group.length < 2 || !(budget >= 2) || !reproduced.has(key(group))) continue
    const mid = Math.floor(group.length / 2)
    const halves = [group.slice(0, mid), group.slice(mid)]
    if (parents) {
      // Admission places parents first, so only the right half can lose one.
      const right = new Set(halves[1].map(member => member.pr))
      if (halves[1].some(member => parents[member.pr]?.some(pr => !right.has(pr)))) continue
    }
    budget -= 2
    probes.push(...halves)
    groups.push(...halves)
  }
  return probes
}
