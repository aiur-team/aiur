import { isDeepStrictEqual as same } from 'node:util'
import { isActiveCheck, verify, type Inspection, type Receipt } from './verify.ts'

/** The workflow, event and exact ref that started a run. A pull request and a merge group can share a job name. */
export type Trigger = { workflow: string, event: string, ref: string }
/**
 * One required check. Add the trigger when only runs of that workflow and event count, and the pull request when
 * the result holds for that pull request only. Two of them can share a commit.
 */
export type CheckRule = { context: string, producer: string, pr?: number, trigger?: Trigger }
/** One recorded attempt. The host proves its source, and gives `order` only when it knows which attempt is newer. */
export type CheckRun = Omit<Receipt, 'kind' | 'digest'> & { trigger?: Partial<Trigger> }
/**
 * One page of attempts for the checked commit. `cursor` is what the reader asked for, and the first page has none.
 * `total` is the number of attempts in the whole listing, if the provider gives one.
 */
export type CheckPage = { runs: readonly CheckRun[], cursor?: string, next?: string, total?: number }

/** What is known about one required check. This is a report. It never permits a rerun or a merge. */
export type LatestCheck = {
  rule: CheckRule
  /** The newest attempt on this head. It is absent if there is none or if nobody can tell which one it is. */
  latest?: CheckRun
  unknown?: 'incomplete listing' | 'contradictory attempt' | 'attempt order' | 'source'
  /** Every attempt that can belong to this check, oldest first, also from other commits. */
  history: CheckRun[]
  /** The evidence for `verify`. An unknown attempt stays unknown there. */
  receipts: Receipt[]
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
// A run that does not say its source could belong here. Only another known source rules it out.
const may = (value: unknown, wanted: string) => !text(value) || value === wanted
const isNumber = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
const parts = ['workflow', 'event', 'ref'] as const

/** Copy the known fields in one order, so that equal runs have equal text. */
function copy({ repo, sha, context, producer, attempt, order, result, pr, scopeHash, policyRev, checkRef, descriptionRev, trigger }: CheckRun): CheckRun {
  const { workflow, event, ref } = trigger ?? {}
  return { repo, sha, context, producer, attempt, order, result, pr, scopeHash, policyRev, checkRef,
    ...(descriptionRev !== undefined && { descriptionRev }), ...(trigger && { trigger: { workflow, event, ref } }) }
}

/** The pages must form one chain from the first page to the end, and hold as many attempts as the provider counted. */
function whole(pages: readonly (CheckPage | null)[], runs: readonly CheckRun[]) {
  const byCursor = new Map(pages.map(page => [page?.cursor, page]))
  let page = byCursor.get(undefined), seen = 1
  while (page?.next !== undefined && seen <= pages.length) {
    page = byCursor.get(page.next)
    seen++
  }
  const totals = new Set(pages.flatMap(page => page?.total ?? []))
  const found = new Set(runs.map(run => JSON.stringify([run.repo, run.context, run.producer, run.attempt]))).size
  return Boolean(page) && seen === pages.length && (totals.size === 0 || totals.size === 1 && totals.has(found))
}

function newest(runs: readonly CheckRun[]): CheckRun | undefined {
  const orders = new Set(runs.map(run => run.order))
  if (runs.some(({ attempt, order }) => !text(attempt) || order !== undefined && !(Number.isSafeInteger(order) && order >= 0))) return
  if (runs.length > 1 && (orders.has(undefined) || orders.size < runs.length)) return
  return runs.reduce((last, run) => run.order! > last.order! ? run : last)
}

/**
 * Find the newest attempt of each required check on one commit. The order of the pages and rows does not matter.
 * An old success never stands in for a newer attempt that is queued, cancelled or unknown.
 * @param input - `head` is the exact commit, or the commit of the merge group. Give null for a page that was lost.
 * @returns One entry for each rule, or `invalidEvidence` if a rule is incomplete or listed twice.
 */
export function latestChecks({ repo, head, required, pages }: {
  repo: string, head: string, required: readonly CheckRule[], pages: readonly (CheckPage | null)[]
}): LatestCheck[] | 'invalidEvidence' {
  const rules = required.map(({ context, producer, pr, trigger }): CheckRule => ({ context, producer, ...(pr !== undefined && { pr }), ...(trigger && { trigger: { workflow: trigger.workflow, event: trigger.event, ref: trigger.ref } }) }))
  if (!text(repo) || !text(head) || !rules.length || new Set(rules.map(rule => JSON.stringify(rule))).size < rules.length ||
      rules.some(({ context, producer, pr, trigger }) => !text(context) || !text(producer) || pr !== undefined && !isNumber(pr) || trigger && !parts.every(part => text(trigger[part])))) return 'invalidEvidence'

  // The same page or row can arrive twice.
  const single = [...new Map(pages.map(page => [JSON.stringify(page), page])).values()]
  const runs = [...new Map(single.flatMap(page => page?.runs ?? []).map(copy).map(run => [JSON.stringify(run), run])).values()]
  const complete = whole(single, runs)

  return rules.map(rule => {
    const { context, producer, pr, trigger } = rule
    const named = runs.filter(run => may(run.repo, repo) && may(run.context, context) && may(run.producer, producer) &&
      (pr === undefined || !isNumber(run.pr) || run.pr === pr))
    const history = named.filter(run => !trigger || parts.every(part => may(run.trigger?.[part], trigger[part])))
      .sort((a, b) => (a.order ?? -1) - (b.order ?? -1) || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
    const current = history.filter(run => may(run.sha, head))
    const receipt = ({ trigger: _, ...run }: CheckRun): Receipt => ({ kind: 'check', ...run })
    const doubt = (unknown: LatestCheck['unknown']): LatestCheck =>
      ({ rule, unknown, history, receipts: [{ kind: 'check', repo, sha: head, context, producer, pr, attempt: 'unresolved', result: 'unresolved' }] })

    if (!complete) return doubt('incomplete listing')
    if (!current.length) return { rule, history, receipts: history.map(receipt) }
    // One attempt cannot have two sources. Look at the copies that another workflow or commit claims, too.
    if (current.some(run => named.some(other => other !== run && other.attempt === run.attempt))) return doubt('contradictory attempt')
    const latest = newest(current)
    if (!latest) return doubt('attempt order')
    const matches = (run: CheckRun) => run.repo === repo && run.sha === head && run.context === context &&
      run.producer === producer && (pr === undefined || run.pr === pr) &&
      (!trigger || parts.every(part => run.trigger?.[part] === trigger[part]))
    if (!matches(latest)) return doubt('source')
    // A rerun on older text can be newer than the check currently reading this description.
    const active = current.filter(run => run !== latest && text(run.descriptionRev) && matches(run) &&
      isActiveCheck(run.result))
    return { rule, latest, history, receipts: [receipt(latest), ...active.map(receipt)] }
  })
}

type Proposal = Pick<Inspection, 'repo' | 'pr' | 'head' | 'scopeHash' | 'policyRev'> & {
  targetRef: string, target: string, candidate: string, tree: string
}

/** The lead pins the submitted head, the original assignment and the proposed merge into the current target. */
export type CandidateCheck = Proposal & {
  assignedBase: string, context: string, producer: string, workflow: string, checkRef: string, attempt: string
}

type Checkout = Pick<CandidateCheck, 'repo' | 'pr' | 'head' | 'targetRef' | 'candidate' | 'tree' | 'context' | 'producer' | 'attempt'> & {
  trigger: Trigger, eventBase: string, parents: readonly string[]
}

/**
 * The host authenticates the project, workflow and unique run, attempt and job behind each attempt ID.
 * Supply plain records. Return null for unavailable evidence. Logs, uploads and worker claims are insufficient.
 */
export type CandidateReader = {
  /** Read the current PR, target tip, proposed Git object and complete checks on the submitted head afresh. */
  current(): Promise<Proposal & { parents: readonly string[], pages: readonly (CheckPage | null)[] } | null>
  /** Independently establish the object this attempt actually checked out. Include any conflicting observations. */
  tested(attempt: string): Promise<readonly Checkout[] | null>
}

const oid = (value: unknown): value is string => text(value) && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value)
const hold = (reason: string) => ({ kind: 'hold', reason } as const)

/**
 * Compare one passing pull request check with its tested merge. The event base is recorded separately.
 * @param pins - Independently approved identities, full Git IDs and the exact PR check to inspect.
 * @param reader - A trusted host observing the PR before and after it reads the immutable checkout evidence.
 * @returns Evidence as of the final read or a reason to hold. Neither result authorizes an action.
 */
export async function inspectCandidate(pins: CandidateCheck, reader: CandidateReader) {
  try {
    const { repo, pr, head, targetRef, target, candidate, tree, scopeHash, policyRev } = pins
    const { assignedBase, context, producer, workflow, checkRef, attempt } = pins
    const proposal = { repo, pr, head, targetRef, target, candidate, tree, scopeHash, policyRev }
    const saved = { ...proposal, assignedBase, context, producer, workflow, checkRef, attempt }
    if (![assignedBase, target, head, candidate, tree].every(oid) || new Set([target, head, candidate]).size !== 3 ||
        ![repo, targetRef, context, producer, workflow, checkRef, attempt, scopeHash, policyRev].every(text) ||
        !isNumber(pr) || !/^refs\/heads\/.+/.test(targetRef)) return hold('invalid pins')
    const trigger = { workflow, event: 'pull_request', ref: 'refs/pull/' + pr + '/merge' }
    const parents = [target, head]

    async function current() {
      const view = await reader.current()
      if (!view) return hold('unknown proposal')
      const { pages, ...revision } = view
      if (!same(revision, { ...proposal, parents })) return hold('different proposal')
      // The checkout names one unique job. Check every copy before latestChecks filters out other PRs.
      let pinned: CheckRun | undefined
      for (const page of pages) for (const run of page?.runs ?? []) {
        if ('kind' in run && run.kind !== 'check' || 'digest' in run) return hold('not a check')
        if (run.attempt !== attempt) continue
        const row = copy(run)
        if (pinned && !same(pinned, row)) return hold('contradictory attempt')
        pinned = row
      }
      const checks = latestChecks({ repo, head, pages, required: [{ context, producer, pr, trigger }] })
      if (checks === 'invalidEvidence') return hold('invalid check')
      const [{ latest, unknown, receipts }] = checks
      if (unknown) return hold(unknown)
      if (!latest || latest.attempt !== attempt) return hold('missing or superseded attempt')
      const report = verify({ repo, pr, head, scopeHash, policyRev, checksComplete: true, evidence: receipts,
        required: [{ kind: 'check', scope: 'pr', context, producer, checkRef }] })
      if (report === 'invalidEvidence' || !report.satisfied.length) return hold('no passing check in scope')
    }

    const before = await current()
    if (before) return before
    const bindings = await reader.tested(attempt)
    const eventBase = bindings?.[0]?.eventBase
    if (!Array.isArray(bindings) || bindings.length !== 1 || !oid(eventBase)) return hold('unknown checkout')
    if (!same(bindings[0], { repo, pr, head, targetRef, context, producer, trigger, attempt, candidate, tree, parents, eventBase }))
      return hold('different checkout')
    const after = await current()
    if (after) return after
    if (!same(saved, pins)) return hold('changed pins')
    return { kind: 'tested', ...saved, eventBase } as const
  } catch {
    return hold('unavailable evidence')
  }
}
