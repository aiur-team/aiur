// Ask the owner of the queue page for a fresh page after a change in the repository, and find again what no event reported.
// Real: Repository Events, Triggers and the SQLite file of feedback-inbox.mts. The host supplies the clock, the reads and the publisher.
// It has no timer and no listener. The host calls it:
// 1. Give `receiveChange` to `deliver` of the sweep. Hooks go through `record` into the same sweep, so one landing is one request.
// 2. Call `refreshQueue` after each sweep and after a restart. Without an open request it reads nothing.
// 3. At each checkpoint call it with a tick. It then reads everything, also if every hook was missed. An error leaves the tick and the requests open.
// An event is only a reason to read. What is published comes from that read, and only the same read can close a request.
import { observe, type Observation } from '../../repository-mirror/observe.ts'
import type { Reading } from '../audit.ts'
import { dueWindow } from '../windows.ts'
import type { Inbox, openInbox } from './feedback-inbox.mts'

/** `open` has the newest known change of each object that no successful refresh has shown yet. `tick` is the open checkpoint. */
export type RefreshInbox = Inbox & { refresh: { open: Map<string, Observation>, tick: string | null } }
type Store<S extends RefreshInbox> = ReturnType<typeof openInbox<S>>

/** One queue page. `base` is the branch that its work starts from, such as `refs/heads/v1`. `sources` names everything that the page depends on, also the claims. */
export type Queue = Pick<Observation, 'repoId' | 'scope' | 'visibility'> & { base: string, sources: readonly string[] }

/** The page as it stands. `evidence` was given to `publish` for exactly this revision, or is null if someone else wrote it. `held` forbids a new page, as in a trial. */
export type Page = { revision: string, evidence: string | null, held: boolean }
/**
 * One complete new read. A source that moved meanwhile, or has a page missing, has `items: null`. The digests cover all that the page shows
 * and nothing that the publisher itself writes. Put the version of each pull request and issue into its digest. Otherwise a change that is undone
 * looks like no change, and a slower refresh can still publish it.
 * `seen` has each asked object once, as this read found it and as Repository Events would save it, also if it is deleted.
 * The limit: a read that is behind the page can put older facts back. A closed request does not open again, so they stay until the next tick.
 */
export type Read = { readings: readonly Reading[], seen: readonly Observation[] }

/** Limit the time of each call. An error is the same as no answer, and the next call starts again. */
export type RefreshHost<R extends Read> = {
  nowMs(): number
  page(): Promise<Page | null>
  read(asked: readonly Observation[]): Promise<R>
  /**
   * Publish exactly these facts with their `evidence`, only over `revision`. Under your own lock check the base, the claims, the hold and the branch of the page again.
   * Return the page as it stands then, or null if anything differs.
   */
  publish(read: R, order: { evidence: string, revision: string }): Promise<Page | null>
}

function objectOf(change: Observation) {
  let object = ''
  observe(change, key => { object = key; return null })
  return object
}

/**
 * For `deliver` of the sweep. True means saved, or nothing that the page depends on, such as another branch. So the branch of the page itself never asks for a refresh.
 * An event of another project or without an identity is refused. It then stays undelivered in the sweep, and only a tick still finds later changes.
 */
export function receiveChange<S extends RefreshInbox>(inbox: Store<S>, queue: Queue, change: Observation) {
  const object = objectOf(change), { kind, objectId } = change
  if (!object || (['repoId', 'scope', 'visibility'] as const).some(key => change[key] !== queue[key])) return false
  if (kind === 'branch' ? objectId !== queue.base : kind !== 'pullRequest' && kind !== 'issue') return true
  return inbox.change(({ refresh: { open } }) => {
    const known = open.get(object)
    if (!known || !shows(known, change)) open.set(object, change)
    return true
  })
}

/** Whether `known` is this change or a later one. */
function shows(known: Observation, change: Observation) {
  // A fresh look at a branch cannot say where it came from. Only the same head counts, because commits alone have no order.
  const answer = observe(change, () => change.kind === 'branch' ? { ...known, before: change.before, forced: change.forced } : known)
  return typeof answer !== 'string' && ['duplicate', 'older'].includes(answer.action)
}

/**
 * Give the page at most one refresh. A request closes only if the page has the facts of this read, and the read shows that change or a later one.
 * So a change during the refresh stays open for the next call, and after a lost answer the next call finds the page already there.
 * @param tick - The name of a checkpoint, used only once. It closes with the first complete refresh that started after it.
 * @returns `open` is the number of requests that are left. The next call reads again for them. Do not loop on it, because a request can wait for a later event.
 */
export async function refreshQueue<S extends RefreshInbox, R extends Read>(inbox: Store<S>, queue: Queue, host: RefreshHost<R>, tick?: string) {
  const asked = inbox.change(({ refresh }) => { refresh.tick = tick ?? refresh.tick; return refresh })
  const say = (status: 'quiet' | 'current' | 'published' | 'refused' | 'held' | 'incomplete', gap: string[] = []) => ({ status, gap, open: inbox.read().refresh.open.size })
  if (asked.tick === null && !asked.open.size) return say('quiet')
  // The page comes first. If someone publishes newer facts after that, this refresh cannot replace them.
  const startMs = host.nowMs(), page = await host.page()
  if (!page) return say('incomplete', ['page'])
  const read = await host.read([...asked.open.values()]), nowMs = host.nowMs()
  const sources = queue.sources.map(name => {
    const [own, other] = read.readings.filter(reading => reading.name === name)
    const fresh = own && !other && own.project === queue.scope && own.readMs >= startMs && own.readMs <= nowMs
    return { name, items: fresh ? own.items : null }
  })
  const due = dueWindow({ enabled: true, nowMs, sources, ignoreBy: new Set(), held: page.held, checkpoint: { windowUtcMs: 0, evidence: page.evidence ?? 'none' } })
  if (due === 'held') return say(due)
  if (typeof due === 'string' && due !== 'unchanged') throw Error(due)
  if (typeof due !== 'string') {
    if (due.gap) return say('incomplete', due.gap)
    const { evidence } = due, after = await host.publish(read, { evidence, revision: page.revision })
    if (after?.evidence !== evidence) return say('refused')
  }
  const seen = new Map(read.seen.map(row => [objectOf(row), row]))
  inbox.change(({ refresh }) => {
    for (const [object, change] of refresh.open) if (seen.has(object) && shows(seen.get(object)!, change)) refresh.open.delete(object)
    if (refresh.tick === asked.tick) refresh.tick = null
  })
  return say(due === 'unchanged' ? 'current' : 'published')
}
