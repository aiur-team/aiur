// Read what one person has to do in the Requests of one project: as Inbox links, and as one source of `runCheck`. Both come from one locked
// view, so they never disagree. It sends, answers and assigns nothing. Real: Request, Inbox and Triggers. The host supplies the view and the clock.
import { createHash } from 'node:crypto'
import { revisionCases, type Assignment, type CaseStore } from '../../attention-inbox/src/assignment.ts'
import { inbox, type CaseLink, type CasePage } from '../../attention-inbox/src/inbox.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { listWaits, type Wait, type WaitContext } from '../../request/request-service/waits.ts'
import type { Reading } from '../audit.ts'

/** `changes` are for a coordinator, `revisions` for the author or the new handler, and `requests` for the person whose answer blocks a step. */
export type RequestPart = Extract<CaseLink['source'], 'changes' | 'requests' | 'revisions'>
/** Name every part that this person needs. A part without a right makes the reading incomplete, so lost access never looks like an empty list. */
export type Audience = { project: string, actor: string, parts: readonly RequestPart[] }

/** Everything from one moment. `nowMs` is the clock of the audit store. List known losses in `requests.gaps`. */
export type RequestView = Pick<WaitContext, 'followUps' | 'signer'> & {
  project: string, actor: string, nowMs: number, requests: Project, routes: Map<string, Assignment>
  /** The present right of a login for this part of this project, also of an author or a handler. */
  allowed(login: string, part: RequestPart): boolean
}
/** Authenticate `actor` on every call and hold the lock of the Requests and their assignments while `read` runs. */
export type RequestHost = {
  transact<T>(project: string, actor: string, read: (view: RequestView) => T): T | 'forbidden' | 'unavailable'
}

type Page = CasePage | 'forbidden' | 'unavailable'
const all = { limit: Number.MAX_SAFE_INTEGER }

/**
 * What is compared for one wait. A reminder route that is lost or back, or another reminder time, is news. `reminderDue` also changes
 * when only the clock moves on, so it stays out.
 */
const waitDigest = ({ step, decision, route, remindAtMs }: Wait) => JSON.stringify([step, decision, route, remindAtMs])

/** The pages of the three parts, and what is compared for each wait. */
function readParts(audience: Audience, view: RequestView) {
  const { project, actor } = audience
  if (view.project !== project || view.actor !== actor) return 'unavailable'
  const { nowMs, requests, routes, followUps, signer } = view
  const authority = { project, transact: <T,>(_: string, run: (requests: Project, actor: string, now: number) => T) => run(requests, actor, nowMs) }
  const changes = request.changes(authority, all), revisions = request.revisions(authority, all)
  const waits = listWaits({ transact: (_, run) => run({ project, user: actor, nowMs, requests, followUps, signer }) })
  // An answer that is lost or damaged can hide work of another part: a wait ends with any saved answer. So one doubt counts for all three.
  const complete = [changes, revisions].every(page => typeof page !== 'string' && page.coverage.complete) &&
    typeof waits !== 'string' && waits.complete && waits.items.every(({ decision }) => decision !== 'incomplete')

  const store: CaseStore = { transact(link, decide) {
    const live = typeof revisions === 'string' ? undefined : revisions.items.find(({ reference }) => reference === link.object)
    return decide(routes, { actor, allowed: login => view.allowed(login, 'revisions'),
      current: { ...link, open: live !== undefined, revision: live?.revision ?? link.revision, author: live?.author } })
  } }
  const own = revisionCases(project, revisions, store)
  const pages: Record<RequestPart, Page> = {
    changes: typeof changes === 'string' ? 'unavailable' : { complete, items: changes.items.map(({ reference, revision }) =>
      ({ project, source: 'changes', object: reference, revision, open: true, createdMs: null })) },
    revisions: typeof own === 'string' ? own : { ...own, complete: complete && own.complete },
    requests: typeof waits === 'string' ? waits : { complete, items: waits.items.map(({ object, revision, createdMs }) =>
      ({ project, source: 'requests', object, revision, open: true, createdMs })) },
  }
  // Inbox leaves out a forbidden part without a gap. So lost access to one part is a gap, and only a person without any right is denied.
  const rights = audience.parts.filter(part => view.allowed(actor, part) === true)
  // The reader of revisions can refuse although the right is there now. That is a gap too.
  for (const part of audience.parts) if (!rights.includes(part) || pages[part] === 'forbidden') pages[part] = rights.length ? 'unavailable' : 'forbidden'
  return { nowMs, pages, waiting: new Map(typeof waits === 'string' ? [] : waits.items.map(wait => [wait.object, waitDigest(wait)])) }
}

/**
 * Run it through `requestCheck`, which gives each reading its own check.
 * Read once for each run and never keep the answer for another one. Open a link through its owner, and take it with `takeCase`, which needs a fresh read.
 * After an incomplete read `reading.items` is null, and `links` has the gaps and the rows that are still certain. Revision work has no rows then if
 * an answer is in doubt, because its reader gives none. Only a complete empty list has no items.
 * The ID of an item has its part, its reference and the revision of its Request. So another answer is another item, also if the count stays the same.
 */
export function readRequestSource(audience: Audience, host: RequestHost, name = 'requests'): { links: ReturnType<typeof inbox>, reading: Reading } {
  const { project, actor, parts } = audience
  let seen: ReturnType<typeof readParts> | 'forbidden'
  try { seen = host.transact(project, actor, view => readParts(audience, view)) } catch { seen = 'unavailable' }
  const show = (nowMs: number, readers: Parameters<typeof inbox>[1]) => inbox({ projects: [project], sources: parts, nowMs, ...all }, readers)
  // Without readers every part is a gap.
  if (typeof seen === 'string') return { links: seen === 'forbidden' ? 'denied' : show(0, {}), reading: { project, name, readMs: 0, items: null } }
  const { nowMs, pages, waiting } = seen
  const links = show(nowMs, { changes: () => pages.changes, revisions: () => pages.revisions, requests: () => pages.requests })
  const whole = links !== 'denied' && !links.gaps.length
  const items = whole ? links.rows.map(({ link: { source, object, revision } }) =>
    ({ id: JSON.stringify([source, object, revision]), digest: source === 'requests' ? waiting.get(object)! : object, by: 'request-service' })) : null
  return { links, reading: { project, name, readMs: nowMs, items } }
}

const known: readonly RequestPart[] = ['changes', 'requests', 'revisions']
const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

/**
 * Bind one check name to one reading, as `coverageCheck` of Queue does. A check keeps only the first complete receipt of a window, for every caller.
 * So two people, or two sets of parts of one person, need two checks, and another `run` name is not enough. The order of the parts does not matter.
 * @param registration - Stable name of the schedule of the host, never used again for another promise. Change it when the promise changes.
 * @returns The `check` to save with the source `requests`, and its reader. Nothing for a blank name, no part or an unknown one. The name grants no access.
 */
export function requestCheck({ project, actor, parts }: Audience, registration: string) {
  // `every` skips a place that was never filled. The copy has undefined there, which is no part.
  const given = Array.isArray(parts) ? Array.from<RequestPart>(parts) : []
  if (![registration, project, actor].every(text) || !given.length || !given.every(part => known.includes(part))) return
  const audience = Object.freeze({ project, actor, parts: Object.freeze(known.filter(part => given.includes(part))) })
  const check = 'requests-' + createHash('sha256').update(JSON.stringify(['open requests', 1, registration, project, actor, audience.parts])).digest('hex')
  return Object.freeze({ ...audience, check, read: (host: RequestHost) => readRequestSource(audience, host) })
}
