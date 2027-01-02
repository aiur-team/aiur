// Carry the open starts of one project over a restart, for one viewer. It starts, retries, wakes and admits nothing.
// The saved record is a place in a pass and no journal. Without it, the next pass reads everything again.
import { createHash, randomUUID } from 'node:crypto'
import { addPage, beginPass, findAttempt, readAttempt, showOpenAttempts, type Gap, type Kept, type ListHost, type Mark, type Open, type Page } from './attempt-attention.mts'

/** One record of the host, private to it, for one project and one viewer. It names record keys. */
export type Place = {
  /** The whole saved text, or undefined if nothing was saved yet. Throw if that cannot be said. */
  read(): string | undefined
  /** Replace the text at once and as a whole, but only if it is still `before`. Throw if nobody knows whether it was replaced. */
  replace(before: string | undefined, after: string): boolean
}

export type SourceGap = Gap | 'the pass is not finished' | 'the records changed since the last pass' | 'more open attempts than the limit'
/** An attempt opens once and has no revision of its own, so an open one is revision 1. No record says since when. */
export type SourceItem = { object: string, revision: 1, open: true, createdMs: null, status: Open['status'] }
/**
 * Complete means no gap. Only then an empty list says that nothing waits.
 * Limit: a settled attempt is not asked about again. The owner had answered when it was read, so later damage to its saved session shows
 * only when a new pass reads it. An open attempt of an earlier page is unresolved without a gap if its admission record is damaged, or if
 * the access was away when it was asked about and is back now. At the latest, the next page that reads the record corrects this.
 */
export type SourcePage = { complete: boolean, gaps: SourceGap[], items: SourceItem[] } | 'forbidden' | 'unavailable'

/** What the last finished pass said. Without a gap it holds as long as the owner names the same history and state. */
type Finished = { history?: string, state?: string, gaps: Gap[], open: Open[] }
/**
 * One text holds both, so the page of one request can never meet the mark of another. Each save has its own name. Otherwise two equal results
 * would be one text, and a late request could not see that another one has saved.
 */
type Saved = { save: string, project: string, viewer: string, last?: Finished, pass?: { mark: Mark, kept: Kept } }

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const encode = (saved: Saved) => { const body = JSON.stringify(saved); return digest(body) + '\n' + body }
/** Undefined for no or a damaged text. Then a new pass begins, and nothing is complete before its end. */
function decode(text: string | undefined) {
  const body = text?.slice(65) ?? ''
  return text?.slice(0, 65) === digest(body) + '\n' ? JSON.parse(body) as Saved : undefined
}
const plain = ({ attempt, coordinated, status }: Open): Open => ({ attempt, ...coordinated && { coordinated }, status })

/**
 * Read one more page of at most `limit` records, save the place, and return what Inbox can ask for at once. While a new pass runs, the
 * answer of the last one stays. An open attempt of an earlier page is asked about again before it is shown. So one call asks about at most
 * twice `limit` attempts, and a late one about at most three times `limit`.
 * @returns A reader without waiting, because Inbox does not wait. It asks for the access and for the owner's state when it is called.
 */
export async function readAttemptSource({ project, limit = 200 }: { project: string, limit?: number }, host: ListHost, place: Place): Promise<() => SourcePage> {
  function ask<T>(question: () => T) { try { return question() } catch { return } }
  const { viewer } = host, listed = () => ask(() => host.list(project)) === true
  const name = () => { const now = ask(() => host.history(project)); return now?.trim() ? now : undefined }
  const view = () => { const now = ask(() => host.view(project)); return now?.state?.trim() ? now : undefined }
  const unavailable = () => listed() ? 'unavailable' as const : 'forbidden' as const
  /** The saved text and what it says. The record of somebody else is never used and never replaced. */
  function load() {
    const text = place.read(), saved = decode(text)
    if (saved && (saved.project !== project || saved.viewer !== viewer)) throw Error('Not the place of this project and viewer')
    return { text, saved }
  }
  let before: ReturnType<typeof load>
  try { before = load() } catch { return unavailable }

  const { mark, kept: earlier } = before.saved?.pass ?? beginPass(project, viewer), state = view()?.state, history = name(), pages: Page[] = []
  const result = await showOpenAttempts({ project, limit, mark }, host, page => { pages.push(page) })
  if (result === 'withheld') return unavailable
  const [page] = pages, kept = addPage(earlier, page), now: Saved = { save: randomUUID(), project, viewer, last: before.saved?.last, ...result.next && { pass: { mark: result.next, kept } } }
  if (!result.next) {
    const prior = now.last, gaps = new Set(kept.gaps)
    if (!history) gaps.add('the owner cannot vouch for the records')
    else if (prior?.history && prior.history !== history) gaps.add('the history was replaced')
    // Without a gap the owner vouches that these records are all there is, so an attempt that they do not hold open is dropped.
    // After a gap it can also be hidden or lost, so it stays until a pass without one.
    const open = new Map([...gaps.size ? prior?.open ?? [] : [], ...kept.open].map(one => [one.attempt, plain(one)]))
    // A complete pass had one state from its begin to its end, and this one was read in between.
    now.last = { history: history ?? prior?.history, state, gaps: [...gaps], open: [...open.values()] }
  }

  /** Ask about each attempt that `current` has not just read, at most `limit` of them. */
  async function present(saved: Saved, current: readonly Open[], gaps: readonly Gap[]) {
    const { last, pass } = saved, rows: Open[] = [], settled = new Set<string>(), unreadable = new Set<string>(), fresh = new Map(current.map(one => [one.attempt, one.status]))
    // The newest read comes first. An older pass only adds what the newer ones do not have.
    const all = new Map([...current, ...pass?.kept.open ?? [], ...last?.open ?? []].map(one => [one.attempt, plain(one)]))
    let asked = 0, more = false
    for (const [attempt, one] of all) {
      if (rows.length === limit) { more = true; break }
      let status = fresh.get(attempt)
      if (!status) {
        if (asked === limit) { more = true; continue }
        asked++
        // Cautious also if the access is away just now, or if the record is gone.
        status = 'Start not resolved'
        const known = findAttempt(project, attempt, host)
        if (known) await readAttempt(known, host, (now, unread) => {
          status = now
          if (unread) unreadable.add(attempt)
        })
      }
      if (['Admitted, no confirmed start', 'Opening saved, not confirmed', 'Start not resolved'].includes(status)) rows.push({ ...one, status })
      else settled.add(attempt)
    }
    const open = (list: Kept['open']) => list.filter(one => !settled.has(one.attempt))
    if (last) last.open = open(last.open)
    if (pass) pass.kept.open = open(pass.kept.open)

    return (): SourcePage => {
      if (!listed()) return 'forbidden'
      const seen = view(), found = new Set<SourceGap>(gaps), items: SourceItem[] = [], history = name(), replaced = !!history && !!last?.history && history !== last.history
      const same = !!last && history === last.history && !!seen && seen.state === last.state
      if (more) found.add('more open attempts than the limit')
      for (const gap of [...last?.gaps ?? [], ...pass?.kept.gaps ?? []]) found.add(gap)
      if (replaced) found.add('the history was replaced')
      else if (last?.history && history && seen && !same) found.add('the records changed since the last pass')
      // A finished pass without a gap still holds while nothing was admitted. Otherwise the next one has to reach its end first.
      if (!last || (pass && (last.gaps.length || !same))) found.add('the pass is not finished')
      if (!history || !seen) found.add('the owner cannot vouch for the records')
      if (seen && seen.fromStart !== true) found.add('earlier records are missing')
      for (const { attempt, coordinated, status } of rows) {
        // A clear no is silent, as on the page. Any other answer can hide an open attempt.
        let access: unknown
        try { access = host.access(project, attempt, coordinated?.generation) } catch { access = null }
        if (access === 'status' || access === 'result') {
          items.push({ object: attempt, revision: 1, open: true, createdMs: null, status })
          // No page has to say this, because only this question saw it. Without the access, nobody hears of it.
          if (unreadable.has(attempt)) found.add('a record is unreadable')
        } else if (access !== undefined) found.add('the owner cannot vouch for the records')
      }
      return { complete: !found.size, gaps: [...found], items }
    }
  }

  const own = page.again ? page.gaps : [], reader = await present(now, page.open, own)
  let lost = false
  try { if (place.replace(before.text, encode(now))) return reader } catch { lost = true }
  // Another request may have saved meanwhile, and then this result is late. Show what that one knows, and ask again, because these answers are older.
  let newer: ReturnType<typeof load>
  try { newer = load() } catch { return unavailable }
  // Without a reply only the record can say who has saved. It is the one from before, so the next request reads the same page again, or it is this one.
  if (lost && (newer.text === before.text || newer.saved?.save === now.save)) return reader
  return newer.saved ? present(newer.saved, [], own) : unavailable
}
