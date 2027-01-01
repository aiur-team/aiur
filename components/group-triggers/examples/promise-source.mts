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
 * One page of all tickets with saved promises that this reader may see, also settled ones. `revision` is the version of the whole list.
 * It must change with every change of a ticket, a promise or the list. Set `complete` only if this page has all its tickets with all
 * their saved links. `next` is null only on the last page.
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
  const tickets: Ticket[] = [], cursors = new Set<string>(), refs = new Set<string>()
  let cursor: string | null = null, revision: string | undefined, readMs = Infinity
  do {
    // Copy it, because the host may change its own objects while the next page is read.
    const page: PromisePage | null = structuredClone(await host.page(project, actor, cursor))
    if (!page || page.project !== project || page.complete !== true || !text(page.revision) || !Number.isSafeInteger(page.readMs) || !Array.isArray(page.tickets)) return null
    if (page.revision !== (revision ??= page.revision)) return null
    readMs = Math.min(readMs, page.readMs)
    for (const ticket of page.tickets) {
      if (ticket.scope !== project || !text(ticket.ref) || refs.has(ticket.ref)) return null
      refs.add(ticket.ref)
      tickets.push(ticket)
    }
    cursor = page.next
    if (cursor !== null && (cursors.has(cursor) || cursors.size >= maxPages)) return null
    if (cursor !== null) cursors.add(cursor)
  } while (cursor !== null)
  return { tickets, revision, readMs }
}

/** Whether nothing that decides this promise is unknown. `recoverPromise` names only its first reason, so a gap can hide behind it. */
function known(ticket: Ticket, atMs: number, { workKey }: Promised) {
  const { evidence, report, publishedHead } = ticket, steps = evidence.steps.filter(({ id }) => id === workKey)
  return report !== null && steps.length === 1 && decide({ ...ticket, atMs, evidence: { ...evidence, steps } }).coverage.complete &&
    evidence.prs.every(({ id, head, base }) => [id, head, base].every(text)) &&
    [report.progress, report.branch, publishedHead].every(value => value === null || text(value))
}

/**
 * Read the source for `runCheck`. Every open promise is one item, also if its outcome is not settled. Its ID binds the ticket and its
 * generation, the outcome and its version, the work key and the attempt, so a correction is a new item even with the same work key.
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
    // From here on nothing waits. So every answer is about one version and one time.
    const atMs = host.nowMs(), items: NonNullable<Reading['items']>[number][] = []
    if (list.tickets.some(({ evidence }) => evidence.granted !== true)) return incomplete()
    for (const { ticket, promise, asked, grant } of open) {
      const answer = recoverPromise(asked, { ...ticket, atMs }, grant && { ...grant, notify: false })
      if (answer.status === 'withheld' || !known(ticket, atMs, promise)) return incomplete()
      if (answer.status === 'unresolved' && ['stale', 'coverage'].includes(answer.reason)) return incomplete()
      const { scope, ref, generation, outcome, version, workKey, attempt } = asked
      const pulls = answer.pulls.toSorted((a, b) => a.id < b.id ? -1 : 1)
      items.push({ id: hash([scope, ref, generation, outcome, version, workKey, attempt]), digest: hash({ ...answer, pulls }), by: 'tickets' })
    }
    return { project, name, readMs, items }
  } catch { return incomplete() }
}
