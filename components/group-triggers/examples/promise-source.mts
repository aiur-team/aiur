// Read every open promise of a project as one source of `runCheck`. It sends nothing and changes no ticket.
// Real: Tickets and Triggers. The host supplies the project list, the read permissions and the clock.
import { createHash } from 'node:crypto'
import { decide } from '../../group-tickets/src/decide.ts'
import { recoverPromise, type PromiseGrant, type PromiseJournal } from '../../group-tickets/src/promises.ts'
import type { Reading } from '../audit.ts'

type Ticket = Omit<PromiseJournal, 'atMs'>
type Promised = PromiseJournal['promises'][number]
type Asked = Parameters<typeof recoverPromise>[0]

/**
 * One page of all tickets with saved promises, also closed ones. `revision` is the version of the whole list. It must change with every
 * change of a ticket, a promise, the list or a permission of this reader. Set `complete` only if this page has all its tickets with all
 * their saved links. If this reader may not see one of them, the page is not complete. `next` is null only on the last page.
 * Every ticket with an active promise needs its current report, a live attempt one with `stop: null`. No report means that it could not
 * be read. List the step of each active promise until the ticket has a proven end. Without both, nobody can tell whether the step is done or
 * was not read. So a ticket that somebody closed without a proof makes the source incomplete until its record is repaired, also while its step is listed.
 */
export type PromisePage = { project: string, revision: string, readMs: number, complete: boolean, tickets: readonly Ticket[], next: string | null }
export type PromiseHost = {
  /** Return null if the page cannot be read or is not allowed. */
  page(project: string, actor: string, cursor: string | null): Promise<PromisePage | null>
  /** The permission of this reader for exactly this promise, or null. */
  grant(asked: Asked): Promise<PromiseGrant | null>
  /** The version of the list now. */
  revision(project: string, actor: string): Promise<string | null>
  /** The clock of the host, the same as in the audit store. */
  nowMs(): number
}

const maxPages = 1000
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** All tickets of one version of the list, or null if any part is missing, torn or from elsewhere. */
async function readList(project: string, actor: string, host: PromiseHost) {
  const tickets: Ticket[] = [], refs = new Set<string>()
  let cursor: string | null = null, revision: string | undefined, readMs = Infinity, latestMs = -Infinity, pages = 0
  do {
    if (++pages > maxPages) return null
    // Copy it, because the host may change its own objects while the next page is read.
    const page: PromisePage | null = structuredClone(await host.page(project, actor, cursor))
    if (!page || page.project !== project || page.complete !== true || !text(page.revision) || !Number.isSafeInteger(page.readMs) || !Array.isArray(page.tickets)) return null
    if (page.revision !== (revision ??= page.revision)) return null
    readMs = Math.min(readMs, page.readMs)
    latestMs = Math.max(latestMs, page.readMs)
    for (const ticket of page.tickets) {
      if (ticket.scope !== project || !text(ticket.ref) || refs.has(ticket.ref)) return null
      refs.add(ticket.ref)
      tickets.push(ticket)
    }
    cursor = page.next
  } while (cursor !== null)
  return { tickets, revision, readMs, latestMs }
}

/** Nothing is left to do and the end is proven, also just before the ticket is closed or while that is held. Its link stays until its owner settles it. */
function ended(ticket: Ticket, atMs: number) {
  const { evidence } = ticket
  return decide({ ...ticket, atMs, evidence: { ...evidence, closed: true } }).delivered !== null && !evidence.steps.length
}

/**
 * Whether nothing that decides this promise is unknown. `recoverPromise` names only its first reason, so a gap can hide behind it. This covers
 * everything that it calls `coverage`, for lists without holes. It allows unread prerequisites of other steps, and one more state: a proven end without a step.
 * A closed ticket needs an end that `decide` accepts, also while the step is listed.
 */
function known(ticket: Ticket, atMs: number, { workKey }: Promised) {
  const { evidence, report, publishedHead } = ticket, steps = evidence.steps.filter(({ id }) => id === workKey)
  const { coverage, delivered } = decide({ ...ticket, atMs, evidence: { ...evidence, steps } })
  return report !== null && evidence.complete === true && (steps.length === 1 || ended(ticket, atMs)) && (evidence.closed === false || delivered !== null) && coverage.complete &&
    evidence.steps.every(({ id }) => text(id)) && new Set(evidence.steps.map(({ id }) => id)).size === evidence.steps.length &&
    evidence.children.every(child => typeof child === 'boolean') &&
    evidence.prs.every(({ id, head, base }) => [id, head, base].every(text)) &&
    [report.progress, report.branch, publishedHead].every(value => value === null || text(value))
}

/**
 * The key of the review or repair that Tickets names now, if it concerns this promise. It is only compared, never acted on. Tickets names one
 * for the whole ticket, so a second finding stays hidden while the first is open, and a change elsewhere shows here if it changes the decision.
 * A review concerns every promise of the ticket. So does a repair whose finding names no step, or one that is not listed, because nobody
 * knows whose it is. The repair of another listed step concerns only the promises of that step.
 */
function decision(ticket: Ticket, atMs: number, { workKey }: Promised) {
  const { evidence } = ticket, order = (row: unknown) => JSON.stringify(row)
  // Two pulls can have one ID. Then the order of the list must not pick the answer.
  const prs = evidence.prs.toSorted((a, b) => order(a) < order(b) ? -1 : 1), { action, key } = decide({ ...ticket, atMs, evidence: { ...evidence, prs } })
  if (key === undefined || action !== 'repair') return action === 'requestReview' ? key : undefined
  const others = new Set(evidence.steps.map(({ id }) => id).filter(id => id !== workKey))
  // The key ends with the pull and the revision of the finding. Without a match the repair counts for everybody.
  const chosen = evidence.prs.filter(({ id, base, head, finding }) => finding && key.endsWith(',' + JSON.stringify([id, base, head, finding.revision]).slice(1)))
  return chosen.length && chosen.every(({ finding }) => finding?.step !== undefined && others.has(finding.step)) ? undefined : key
}

/**
 * Read the source for `runCheck`. Every linked promise that was not withdrawn or replaced is one item, also after its ticket is closed. Its ID binds the ticket and its
 * generation, the outcome and its version, the work key and the attempt, so a correction is a new item even with the same work key.
 * Its digest also changes with the review or repair that Tickets names for it, so a new finding shows on an unchanged head.
 * `items` is null if anything is missing, withheld, stale or changed during the read. Only a complete empty list has no items.
 * Call it once for each run and never keep its answer for another one.
 */
export async function readPromiseSource({ project, actor, name = 'promises' }: { project: string, actor: string, name?: string }, host: PromiseHost): Promise<Reading> {
  let readMs = host.nowMs()
  const incomplete = (): Reading => ({ project, name, readMs, items: null })
  try {
    const list = await readList(project, actor, host)
    if (!list) return incomplete()
    readMs = list.readMs
    const open: { ticket: Ticket, promise: Promised, asked: Asked, grant: PromiseGrant | null }[] = []
    for (const ticket of list.tickets) for (const promise of ticket.promises) {
      if (promise.status === 'withdrawn' || promise.status === 'replaced') continue
      const { scope, ref, generation, outcome, version, workKey, attempt } = promise
      const asked = { scope, ref, generation, outcome, version, workKey, attempt, actor }
      open.push({ ticket, promise, asked, grant: structuredClone(await host.grant({ ...asked })) })
    }
    if (await host.revision(project, actor) !== list.revision) return incomplete()
    // From here on nothing waits. So every answer is about one version of the list and one time.
    const atMs = host.nowMs(), items: NonNullable<Reading['items']>[number][] = []
    // `runCheck` gets only the oldest time. So a page from the future must stop here.
    if (list.latestMs > atMs) return incomplete()
    if (list.tickets.some(({ evidence }) => evidence.granted !== true)) return incomplete()
    for (const { ticket, promise, asked, grant } of open) {
      const answer = recoverPromise(asked, { ...ticket, atMs }, grant && { ...grant, notify: false })
      if (answer.status === 'withheld' || !known(ticket, atMs, promise)) return incomplete()
      if (answer.status === 'unresolved' && answer.reason === 'stale') return incomplete()
      const { scope, ref, generation, outcome, version, workKey, attempt } = asked
      const pulls = answer.pulls.map(pull => JSON.stringify([pull.id, pull.head, pull.base])).sort(), next = decision(ticket, atMs, promise)
      items.push({ id: hash([scope, ref, generation, outcome, version, workKey, attempt]), digest: hash({ ...answer, pulls, proof: ticket.evidence.proof, ...(next !== undefined && { next }) }), by: 'tickets' })
    }
    return { project, name, readMs, items }
  } catch { return incomplete() }
}
