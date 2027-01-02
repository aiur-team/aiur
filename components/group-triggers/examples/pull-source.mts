// Print what is due on the open V1 pull requests, and for which role. One pass, GET requests only.
// It saves, sends and wakes nothing, and it runs no code from a pull request. A person or a host decides when to run it.
import { createRequire } from 'node:module'
import type { Assignment } from '../../work-claims/examples/desk.mts'
import { gh, hosted, type Read } from '../../work-claims/examples/observed.mts'

const { classify } = createRequire(import.meta.url)('../../../scripts/review-pr.mjs')
const repo = 'aiur-team/aiur', repoId = '1241902373', root = 'repos/' + repo + '/', appId = 15368
const pageSize = 100, maxPages = 10
const states: readonly unknown[] = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING']

/** GitHub accounts are shared, so a role is known and the person is not. */
export type Due = { what: 'decide' | 'repair' | 'look at the check' | 'confirm candidate' | 'read again' | 'first review', role: 'owner' | 'writer' | 'lead' | 'reader' }
/** What GitHub reports for V1 verification on this head. Only `failed` was compared with its run and job. */
export type Check = 'success reported' | 'failure reported' | 'failed' | 'pending' | 'missing' | 'unclear'
/** What somebody posted for this head. `review` is false for a plain comment, which can be a request or a receipt. `by` is the login that GitHub gives, or null. An account is no proof of who wrote it or whether it counts. */
export type Candidate = { link: string, review: boolean, by: string | null, own: boolean }
/** What was read for one internal pull request. */
export type Facts = {
  draft: boolean, check: Check
  /** Nobody has confirmed what they say. `own` marks the account of the pull request. */
  candidates: Candidate[]
  /** Reviews and inline comments for other heads. Nothing here settles them. `heads` counts the different heads, and `lost` the ones whose commit GitHub no longer names. */
  earlier: { readings: number, heads: number, lost: number }
  /** Comments that do not name this head. */
  otherComments: number
}
/**
 * `unknown` gives the reason why nothing can be said. `compared` is false if the pass ended before its second look.
 * `named` is set if work of a maintainer goes to the owner only because it contains the word donate.
 */
export type Pull =
  | { number: number, head: string, due: Due[], facts?: Facts, named?: true, compared: boolean }
  | { number: number | null, head: string | null, unknown: string }
/** `complete` is false if anything is unknown. `reads` counts every request that was sent, also a refused one. */
export type Pass = { complete: boolean, reads: number, reason?: string, pulls: Pull[] }

type Row = Record<string, unknown>
/** The answer cannot be used. Only this pull request becomes unknown. */
class Unreadable extends Error {}
function need(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Unreadable(reason)
}

const record = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const at = (value: unknown, ...keys: string[]) => keys.reduce<unknown>((part, key) => record(part) ? part[key] : undefined, value)
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)

/** Count each request and stop at the first refusal or at the limit. Afterwards nothing is sent, also not by a caller that hides the error. */
export function counted(read: Read, limit: number) {
  const state: { reads: number, ended?: string } = { reads: 0 }
  const get: Read = async path => {
    if (!state.ended && state.reads >= limit) state.ended = 'the limit of ' + limit + ' reads was reached'
    if (state.ended) throw Error(state.ended)
    state.reads++
    try { return await read(path) } catch {
      // A provider error can quote private content.
      state.ended = 'GitHub refused a read'
      throw Error(state.ended)
    }
  }
  return { state, get }
}

/** Follow every full page. A repeated row means that the list moved while it was read. */
export async function all(get: Read, path: string): Promise<Row[]> {
  const rows: Row[] = [], seen = new Set<unknown>()
  for (let page = 1; page <= maxPages; page++) {
    const found = await get(root + path + (path.includes('?') ? '&' : '?') + 'per_page=' + pageSize + '&page=' + page)
    need(Array.isArray(found) && found.length <= pageSize && found.every(record), 'a list is not readable')
    for (const row of found) {
      const id = row.id ?? row.number
      need(positive(id) && !seen.has(id), 'a list is not readable')
      seen.add(id)
      rows.push(row)
    }
    if (found.length < pageSize) return rows
  }
  throw new Unreadable('a list is too long')
}

const openPulls = (get: Read) => all(get, 'pulls?state=open&base=v1&sort=created&direction=asc')
/**
 * Everything in the list that decides what is due and for whom, with the class that follows from it.
 * Checks are missing, because they do not change `updated_at`.
 */
function stamp(pull: Row) {
  const { draft, state, updated_at, title, body, labels, author_association } = pull
  const source = [['ref'], ['repo', 'id'], ['repo', 'full_name'], ['repo', 'fork']].map(keys => at(pull, 'head', ...keys))
  const names = Array.isArray(labels) ? labels.map(label => at(label, 'name')).sort() : labels
  // The class also names the head, the base and the target branch.
  return JSON.stringify([source, draft, state, updated_at, title, body, names, author_association,
    at(pull, 'user', 'id'), at(pull, 'user', 'type'), classify(pull, [])])
}

const orNull = (value: unknown, readable: (value: unknown) => boolean) => value === null || readable(value)
const text = (value: unknown): value is string => typeof value === 'string'

/**
 * Both lists need every field that `stamp` compares. A missing field is not null: GitHub says null for no text, a deleted account or a lost repository.
 * GitHub was asked for open work on V1. The row itself has to say so: state, base repository and target.
 */
const readable = (pull: Row) =>
  sha(at(pull, 'head', 'sha')) && text(at(pull, 'head', 'ref')) && typeof pull.draft === 'boolean' &&
  [pull.updated_at, pull.title, pull.author_association].every(text) && orNull(pull.body, text) && orNull(pull.auto_merge, record) &&
  Array.isArray(pull.labels) && pull.labels.every(label => text(at(label, 'name'))) &&
  orNull(pull.user, user => positive(at(user, 'id')) && text(at(user, 'type'))) &&
  orNull(at(pull, 'head', 'repo'), source => positive(at(source, 'id')) && text(at(source, 'full_name')) && typeof at(source, 'fork') === 'boolean') &&
  classify(pull, []).target === 'v1'

/** A login has only these characters. Anything else could move the cursor or fake a line. */
function signed(row: Row, author: unknown) {
  const login = at(row, 'user', 'login'), id = at(row, 'user', 'id')
  return { by: typeof login === 'string' && /^[a-z\d-]{1,39}(\[bot\])?$/i.test(login) ? login : null, own: positive(id) && id === author }
}

/** Posted words for this head, and the number for another one. Only the commit counts, never what the words say. */
async function readings(get: Read, number: number, head: string, author: unknown) {
  const listed = await all(get, 'pulls/' + number + '/reviews')
  need(listed.every(({ state }) => states.includes(state)), 'a review has no known state')
  need(listed.every(({ body }) => orNull(body, text)), 'a review is not readable')
  const comments = await all(get, 'issues/' + number + '/comments'), notes = await all(get, 'pulls/' + number + '/comments')
  // An unsubmitted review is visible only to its own login. Neither it nor its inline comments were posted.
  const unsent = new Set(listed.filter(({ state }) => state === 'PENDING').map(({ id }) => id)), known = new Set(listed.map(({ id }) => id))
  need(notes.every(({ pull_request_review_id: id }) => id === null || known.has(id)), 'an inline comment names no known review')
  const reviews = listed.filter(({ id }) => !unsent.has(id)), inline = notes.filter(row => !unsent.has(row.pull_request_review_id))
  const names = new RegExp('(?<![a-f0-9])' + head + '(?![a-f0-9])', 'i')
  // A reply to an inline comment creates an empty COMMENTED review on the newest head. Its inline comment has the real one.
  // An empty review with another state is a verdict, so it stays.
  const carriers = new Set(inline.map(row => row.pull_request_review_id))
  const carries = ({ id, state, body }: Row) => state === 'COMMENTED' && !String(body ?? '').trim() && carriers.has(id)
  const posted = [
    ...reviews.filter(row => !carries(row)).map(row => ({ row, link: '#pullrequestreview-' + row.id, commit: row.commit_id })),
    // GitHub carries an inline comment to a later head in `commit_id`. The original one says where it was written.
    ...inline.map(row => ({ row, link: '#discussion_r' + row.id, commit: row.original_commit_id })),
  ]
  // GitHub can lose the commit of an old review after a force push.
  need(posted.every(({ commit }) => commit === null || sha(commit)), 'a review names no commit')
  need(comments.every(({ body }) => typeof body === 'string' || body === null), 'a comment is not readable')
  const here = comments.filter(({ body }) => names.test(String(body)))
  const current = posted.filter(({ commit }) => commit === head), past = posted.filter(({ commit }) => commit !== head)
  const named = past.filter(({ commit }) => commit !== null)
  const shown = [...current.map(({ row, link }) => ({ row, link, review: true })), ...here.map(row => ({ row, link: '#issuecomment-' + row.id, review: false }))]
  return {
    candidates: shown.map(({ row, link, review }) => ({ link: 'https://github.com/' + repo + '/pull/' + number + link, review, ...signed(row, author) })),
    earlier: { readings: past.length, heads: new Set(named.map(({ commit }) => commit)).size, lost: past.length - named.length },
    otherComments: comments.length - here.length,
  }
}

/**
 * Read what GitHub reports for this head. It costs one request and proves no result.
 * Two pull requests can share a commit, so a check counts only if it names exactly this one.
 * A check without a name, or with several, could belong here. It makes the answer unclear, also next to a green one.
 */
async function reported(get: Read, number: number, head: string): Promise<Check> {
  const answer = await get(root + 'commits/' + head + '/check-runs?check_name=V1%20verification&filter=latest&per_page=100')
  const listed = at(answer, 'check_runs')
  if (!Array.isArray(listed) || at(answer, 'total_count') !== listed.length) return 'unclear'
  const only = (run: unknown): unknown => {
    const names = at(run, 'pull_requests')
    return Array.isArray(names) && names.length === 1 ? names[0] : undefined
  }
  const elsewhere = (run: unknown) => positive(at(only(run), 'number')) && at(only(run), 'number') !== number
  const runs = listed.filter(run => !elsewhere(run))
  if (!runs.length) return 'missing'
  if (!runs.every(run => at(only(run), 'number') === number && at(only(run), 'head', 'sha') === head)) return 'unclear'
  if (!runs.every(run => at(run, 'app', 'id') === appId && at(run, 'name') === 'V1 verification' && at(run, 'head_sha') === head)) return 'unclear'
  if (runs.some(run => at(run, 'status') !== 'completed')) return 'pending'
  const results = runs.map(run => at(run, 'conclusion'))
  if (results.every(result => result === 'success')) return 'success reported'
  return results.includes('failure') ? 'failure reported' : 'unclear'
}

/** A repair needs the full reading of Work Claims, which compares the run, its job and the check for this pull request. */
async function confirmed(get: Read, pull: Row, number: number, head: string): Promise<Check> {
  // `hosted` uses only these two fields of an assignment.
  const assignment = { base: at(pull, 'base', 'sha'), repoId } as Assignment
  const found = await hosted({ assignment, branch: String(at(pull, 'head', 'ref')), pr: number }, get)
  if (found.kind !== 'hosted' || found.head !== head) return 'unclear'
  return found.verdict === 'failed' ? 'failed' : found.verdict === 'satisfied' ? 'success reported' : 'unclear'
}

function dueFor({ draft, check, candidates, earlier }: Facts): Due[] {
  if (draft) return []
  const due: Due[] = []
  if (check === 'failed') due.push({ what: 'repair', role: 'writer' })
  else if (check !== 'success reported') due.push({ what: 'look at the check', role: 'lead' })
  if (candidates.length) due.push({ what: 'confirm candidate', role: 'lead' })
  // A comment alone does not show that anybody read this head.
  if (!candidates.some(({ review }) => review)) due.push({ what: earlier.readings ? 'read again' : 'first review', role: 'reader' })
  return due
}

/** Only work of a maintainer on a branch of this repository is read further. Everything else belongs to the owner. */
function routed(pull: Row) {
  const { origin, internalAuthor, donate } = classify(pull, []), own = origin === 'internal' && internalAuthor === true
  return { internal: own && donate === false, ...(own && donate !== false && { named: true as const }) }
}

async function inspect(get: Read, pull: Row, number: number): Promise<Pull> {
  const head = at(pull, 'head', 'sha')
  need(sha(head) && typeof pull.draft === 'boolean' && readable(pull), 'the pull request is not readable')
  const { internal, ...note } = routed(pull)
  if (!internal) return { number, head, due: [{ what: 'decide', role: 'owner' }], ...note, compared: false }
  const posted = await readings(get, number, head, at(pull, 'user', 'id'))
  let check = await reported(get, number, head)
  // A draft shows facts only, so a closer look at its check would change nothing.
  if (check === 'failure reported' && !pull.draft) check = await confirmed(get, pull, number, head)
  const facts = { draft: pull.draft, check, ...posted }
  return { number, head, due: dueFor(facts), facts, compared: false }
}

/**
 * Read all open pull requests of V1 once and say what is due for each.
 * @param read - One GET of the GitHub REST API. It must reject when there is no complete answer. Nothing is tried again.
 * @param limit - How many requests this pass may send.
 * @returns One line for each pull request. What cannot be read completely, or changed meanwhile, is unknown.
 */
export async function pullPass(read: Read, limit = 500): Promise<Pass> {
  const { state, get } = counted(read, limit)
  const why = (error: unknown) => state.ended ?? (error instanceof Unreadable ? error.message : 'the answer is not readable')
  const end = (pulls: Pull[], reason?: string): Pass => ({
    complete: !reason && pulls.every(pull => !('unknown' in pull)), reads: state.reads, ...(reason && { reason }), pulls })
  let first: Row[]
  try { first = await openPulls(get) } catch (error) { return end([], 'The list of pull requests is unknown, ' + why(error) + '.') }

  const unknown = (row: Row, reason: string): Pull => {
    const { number } = row, head = at(row, 'head', 'sha')
    return { number: positive(number) ? number : null, head: sha(head) ? head : null, unknown: positive(number) ? reason : 'the pull request has no number' }
  }
  const pulls: Pull[] = []
  for (const row of first) {
    // After a refusal nothing can be compared any more, so outside work that needs no read of its own is unknown as well.
    if (state.ended || !positive(row.number)) { pulls.push(unknown(row, state.ended ?? '')); continue }
    try {
      const pull = await inspect(get, row, row.number)
      // `hosted` turns a refused read into an unclear check. The pass has ended all the same.
      pulls.push(state.ended && 'facts' in pull ? unknown(row, state.ended) : pull)
    } catch (error) { pulls.push(unknown(row, why(error))) }
  }

  let last: Row[]
  try { last = await openPulls(get) }
  catch (error) { return end(pulls, 'The pull requests were not compared a second time, ' + why(error) + '.') }
  const again = new Map(last.map(row => [row.number, row])), known = new Set(first.flatMap(({ id, number }) => ['#' + number, 'id ' + id]))
  return end([
    ...pulls.map((pull, i): Pull => {
      if ('unknown' in pull) return pull
      const row = again.get(pull.number)
      return row && readable(row) && stamp(row) === stamp(first[i]) ? { ...pull, compared: true } : unknown(first[i], 'it changed during the read')
    }),
    ...last.filter(({ id, number }) => !known.has(positive(number) ? '#' + number : 'id ' + id)).map(row => unknown(row, 'it was opened during the read')),
  ])
}

/** Print the pass for a person, without a word from a pull request. */
export function report({ complete, reads, reason, pulls }: Pass) {
  const lines = pulls.flatMap(pull => {
    const name = (pull.number === null ? 'no number' : '#' + pull.number) + ' ' + (pull.head ?? 'no head')
    if ('unknown' in pull) return [name + ' · UNKNOWN for the lead: ' + pull.unknown]
    const { due, facts } = pull, late = pull.compared ? '' : ' · not compared a second time'
    const what = due.map(row => row.what + ' (' + row.role + ')').join(', ') || 'draft, facts only'
    if (!facts) return [name + ' · ' + what + (pull.named ? ' · internal, but its title, text, labels or branch contain the word donate' : '') + late]
    const { check, candidates, earlier, otherComments } = facts
    return [name + ' · ' + what + ' · check ' + check + ' · earlier readings ' + earlier.readings + ' on heads ' + earlier.heads +
      (earlier.lost ? ', without a commit ' + earlier.lost : '') + ' · other comments ' + otherComments + late,
      ...candidates.map(({ link, by, own }) => '  candidate, unconfirmed: ' + link + ' · by ' + (by ?? 'unknown login') + (own ? ', also the author of the pull request' : ''))]
  })
  return [...lines, ...(reason ? [reason] : []), (complete ? 'Complete' : 'PARTIAL') + ' · pull requests ' + pulls.length + ' · reads ' + reads].join('\n')
}

if (import.meta.main) {
  if (process.argv.length > 2) {
    console.error('Use it without arguments.')
    process.exitCode = 2
  } else {
    const result = await pullPass(gh)
    console.log(report(result))
    if (!result.complete) process.exitCode = 2
  }
}
