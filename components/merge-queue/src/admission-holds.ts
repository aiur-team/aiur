import type { QueueIntent } from './enqueue.ts'
import type { QueueRecord } from './resume.ts'

type Saved = QueueRecord['operations'] extends Map<string, infer Row> ? Row : never
type Target = Pick<QueueIntent, 'repo' | 'branch'>

/**
 * One unchanging, ordered snapshot of saved admissions for one target. The host checks the reader's access and owns the
 * identity: another set of records, another order or a restored older copy needs another `id`.
 */
export type HoldView = {
  id: string, target: Target
  /**
   * All records of this snapshot, the finished ones too. Leave it out if it is unknown. Then no page is ever complete.
   * It must come from the same snapshot. A record beyond it leaves the list open.
   */
  size?: number
  /**
   * Read at most `max` records that follow this key, or the first ones without a key. Never read the rest to answer.
   * Fewer than `max` is fine, also before the end. Return an empty list only if nothing follows this key.
   * Return undefined if the snapshot is gone, the key is not in it or a record cannot be returned. Never leave one out.
   */
  read(after: string | undefined, max: number): readonly (readonly [key: string, row: Pick<Saved, 'observation'>])[] | undefined
}

/** An admission without a confirmed entry or refusal. The key, target and ordered heads are its whole work reference. */
export type AdmissionHold = {
  key: string, target: Pick<QueueIntent, 'provider' | 'generation' | 'repo' | 'branch' | 'base' | 'policyRev'>
  members: QueueIntent['members'], state: 'pending' | 'uncertain'
  requestId?: string
  /** Named by a reply that did not confirm it. */
  entry?: string
  /** The record is saved before the request is sent. Only a saved request ID or entry shows that the provider answered. */
  submission: 'acknowledged' | 'may have been submitted'
  /** What the owner of recovery looks up before anything is sent again. Without an ID that is the original request. */
  check: 'request ID' | 'entry' | 'original request'
  /** The record has no time. */
  sinceMs: null
}

/**
 * One page. Only `complete` with no hold on any page means that no admission lacks its receipt in this snapshot.
 * It says nothing about landings. `examined` counts this page, and `seen` all pages up to this one.
 */
export type HoldPage = { snapshot: string, holds: AdmissionHold[], examined: number, seen: number, complete: boolean
  /** Pass it on unchanged for the next page. The last page is always empty: its read shows that nothing follows. The same one returns the same page again. */
  next?: string
  /**
   * Why the list stays incomplete. Only `size unknown` can come with `next`. After `snapshot changed`, start again without a cursor.
   * The holds before a `damaged record` are listed, and nothing behind it is. `seen` gives its place: the record after that many.
   * With `more records than size`, the size or the snapshot is wrong. What was read up to there is listed.
   */
  gap?: 'invalid request' | 'snapshot changed' | 'unreadable' | 'records missing' | 'damaged record' | 'size unknown' | 'more records than size'
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown, least: number): value is number => Number.isSafeInteger(value) && (value as number) >= least
const optional = (value: unknown) => value === undefined || text(value)

type Place = { id: string, repo: string, branch: string, size: number | null, seen: number, after: string }

function decode(cursor: string): Place | undefined {
  try {
    const [id, repo, branch, size, seen, after, ...more] = JSON.parse(cursor)
    if ([id, repo, branch, after].every(text) && !more.length && count(seen, 1) && (size === null || (count(size, 1) && seen <= size)))
      return { id, repo, branch, size, seen, after }
  } catch { /* Not one of these cursors. */ }
}

/** The hold of one record, null if its receipt is known, or undefined if the record cannot be trusted. */
function holdOf(key: string, row: Pick<Saved, 'observation'>, { repo, branch }: Target): AdmissionHold | null | undefined {
  const seen = row?.observation, intent = seen?.intent
  if (!text(key) || intent?.key !== key || intent.repo !== repo || intent.branch !== branch) return
  if (seen.kind === 'refused') return null
  if (seen.kind === 'queued') return text(seen.entry) ? null : undefined
  if (seen.kind !== 'pending' && seen.kind !== 'uncertain') return
  const { provider, generation, base, policyRev, members } = intent, { kind: state, requestId } = seen
  const entry = seen.kind === 'uncertain' ? seen.entry : undefined
  // As at admission, each pull request is named once. `every` skips a missing member, and a saved list can keep that hole.
  if (![provider, base, policyRev].every(text) || !count(generation, 1) || !optional(requestId) || !optional(entry) ||
      (state === 'pending' && !requestId) || !Array.isArray(members) || !members.length ||
      !Array.from(members).every(member => count(member?.pr, 1) && text(member.head)) ||
      new Set(members.map(member => member.pr)).size < members.length) return
  return { key, target: { provider, generation, repo, branch, base, policyRev }, members: members.map(({ pr, head }) => ({ pr, head })),
    state, ...(requestId && { requestId }), ...(entry && { entry }),
    submission: state === 'pending' ? 'acknowledged' : 'may have been submitted',
    check: requestId ? 'request ID' : entry ? 'entry' : 'original request', sinceMs: null }
}

/**
 * List the admissions whose receipt is pending or uncertain, one bounded page at a time. It makes one `read` and no other call.
 * It cannot look up, send or save anything. A landing, a contest or an exit neither adds a hold nor removes one.
 * @param limits - `visit` bounds the records that one call reads, and `rows` the holds that it returns. Both are at least 1.
 * @param cursor - `next` of the page before, for this snapshot, target and size only.
 */
export function admissionHolds(view: HoldView, { visit, rows }: { visit: number, rows: number }, cursor?: string): HoldPage {
  const { id, target: { repo, branch }, size } = view, known = count(size, 0) ? size : null
  const place = cursor === undefined ? undefined : decode(cursor)
  const holds: AdmissionHold[] = [], start = place?.seen ?? 0
  let examined = 0
  const stop = (gap: HoldPage['gap']): HoldPage => ({ snapshot: id, holds, examined, seen: start + examined, complete: false, gap })
  if (![id, repo, branch].every(text) || !count(visit, 1) || !count(rows, 1) || (cursor !== undefined && !place)) return stop('invalid request')
  if (place && (place.id !== id || place.repo !== repo || place.branch !== branch || place.size !== known)) return stop('snapshot changed')

  let page: ReturnType<HoldView['read']>
  try { page = view.read(place?.after, visit) } catch { return stop('unreadable') }
  if (view.id !== id) return stop('snapshot changed')
  if (!Array.isArray(page)) return stop('unreadable')
  const keys = new Set(page.map(item => item?.[0]))
  // More than asked for or a repeated record: this is not the page that follows.
  if (page.length > visit || keys.size < page.length || (place && keys.has(place.after))) return stop('unreadable')

  let last = place?.after
  for (const item of page) {
    const hold = holdOf(item?.[0], item?.[1], view.target)
    if (hold === undefined) return stop('damaged record')
    if (hold && holds.length === rows) break
    if (hold) holds.push(hold)
    last = item[0]
    examined++
  }
  const seen = start + examined
  if (known !== null && seen > known) return stop('more records than size')
  // Any record can have another one behind it, also where the size says that it is the last one.
  const complete = seen === known && !page.length
  if (!examined && !complete) return stop(known === null ? 'size unknown' : 'records missing')
  return { snapshot: id, holds, examined, seen, complete, ...(!complete && { next: JSON.stringify([id, repo, branch, known, seen, last]) }),
    ...(known === null && { gap: 'size unknown' as const }) }
}
