// Open or recover the one invitation to read a returned draft, and show who owes the next check. It sends, starts, releases and merges nothing.
// Real: Request, the Inbox assignment, and the readers of Message Delivery and Runner. The host supplies the checked return, the rights, the clock and the lock.
// The ready inbox still skips drafts. This is another caller beside it.
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { takeCase, type Assignment } from '../../attention-inbox/src/assignment.ts'
import type { CaseLink, CasePage } from '../../attention-inbox/src/inbox.ts'
import type { recoverAttempt } from '../../group-runner/src/recovery.ts'
import type { reviewRound } from '../../group-workflow/round.ts'
import { readReceipt, type ReceiptSnapshot } from '../../message-delivery/receipts.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import type { FollowUp } from '../../request/request-service/waits.ts'

const fields = ['project', 'ticket', 'generation', 'claim', 'pull', 'base', 'head', 'audience', 'reader', 'grant'] as const
/** One verified return. `generation` is the one of the ticket, `claim` the one of its claim, and `grant` lets `reader` read this head. */
export type CheckedReturn = Readonly<Record<typeof fields[number], string>>
/** Why Workflow gives no round. Its own fixed words, never free text. */
type Refusal = Exclude<ReturnType<typeof reviewRound>, { status: 'ready' }>['reason']
/** Facts of other owners about one opening. Leave out what nobody proved. They are only shown, and a result ends the check. */
export type Evidence = {
  /** The saved invitation. Its `messageId` is the opening receipt. */
  delivery?: ReceiptSnapshot
  /** What Runner found under this key before the lock. The key is the opening receipt. */
  attempt?: { key: string, found: Awaited<ReturnType<typeof recoverAttempt>> }
  /** The opening receipt whose review result is saved. */
  result?: string
  /**
   * Why Workflow cannot take this round now. That is no result, and the lead has to resolve it, also before an answer or after a decline.
   * Pass `source` once the host has identified a draft whose formal review cannot start. Otherwise its reader owes a result that nobody can record.
   * The word alone proves no draft. Workflow also gives it for a closed pull request, a lost right, changed facts and incomplete data.
   * Do not pass on every hold, because some only mean wait, such as `stop` or `report`.
   * If the reason is not known, leave it out and claim nothing. An informal reading is never a `result`.
   */
  refused?: { opening: string, reason: Refusal }
}
/** Everything from one moment. `current` is a fresh reading by the owners of the pull request, ticket, claim and grant, never the return itself. */
export type HandoffView = {
  project: string, actor: string, nowMs: number, requests: Project, followUps: Map<string, FollowUp>, routes: Map<string, Assignment>
  current: CheckedReturn | null, grantUntilMs: number
  /** The present right of a login to lead reviews in this project. */
  mayLead(login: string): boolean
  evidence(opening: string): Evidence
}
/**
 * Authenticate `actor` on each call. Hold one lock over all stores of the view. Commit before the reply, and commit nothing if `run` throws.
 * A lost reply must throw, so the caller calls again.
 */
export type HandoffHost = { transact<T>(project: string, run: (view: HandoffView) => T): T | 'forbidden' | 'unavailable' }

/**
 * One step that is owed by `owner` for the newest opening. After a decline a person must decide on `another reader`, and nobody is asked instead. `overdue` follows the clock only, so it is also true if no reminder can reach the reader.
 */
type Next = { check: 'answer' | 'result' | 'another reader', overdue: boolean } | { check: 'refusal', overdue: boolean, refused: Refusal }
/** `reassign` means that the saved owner lost the right. An operator moves the case, and after an answer the Inbox cannot. */
export type Handoff = {
  status: 'opened' | 'recovered' | 'completed', request_id: string, revision: number, opening: string
  reader: string, owner: string, reassign: boolean, dueMs: number, grant: 'current' | 'expired'
  /** `consumed` is a proven read. A read, or a task that a turn accepted, is no answer. */
  delivery: Exclude<ReturnType<typeof readReceipt>, object> | Extract<ReturnType<typeof readReceipt>, object>['receipt']
  /** Request saves no time with an answer, so nobody can tell if it was in time. */
  answer: { choice: string, inTime: 'unknown' } | null
  started: 'started' | 'not started' | 'unknown', result: boolean, next: Next | null
}
type Held = { hold: string }

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Thrown inside the lock, so a refusal also undoes the steps before it. Request and the Inbox only return a word. */
class Refused extends Error {}
function refuse(reason: string): never { throw new Refused(reason) }

function decide<T extends object>(host: HandoffHost, project: string, run: (view: HandoffView) => T): T | Held {
  try {
    const answer = host.transact(project, view => view.project === project && time(view.nowMs) ? run(view) : refuse('unavailable'))
    return typeof answer === 'string' ? { hold: answer } : answer
  } catch (error) { return { hold: error instanceof Refused ? error.message : 'uncertain' } }
}

/** The name of the Request, its step at this head, and the digest of what the reader accepts. A renewed grant is no other work, so it is not in the digest. */
function work(checked: CheckedReturn) {
  const { ticket, pull, head } = checked, accepted = fields.filter(field => field !== 'grant').map(field => checked[field])
  return { id: JSON.stringify(['review handoff', ticket, pull]), step: JSON.stringify(['read draft', pull, head]),
    evidence: createHash('sha256').update(JSON.stringify(accepted)).digest('hex') }
}

/** The first field in which the return differs from the present facts. */
function stale(checked: CheckedReturn, { current }: HandoffView) {
  if (!current) return 'unavailable'
  const other = fields.find(field => checked[field] !== current[field])
  return other && 'stale ' + other
}

/** An unknown time is no permission. */
const granted = ({ nowMs, grantUntilMs }: Pick<HandoffView, 'nowMs' | 'grantUntilMs'>) => time(grantUntilMs) && nowMs < grantUntilMs

type Requests = Pick<HandoffView, 'project' | 'requests' | 'actor' | 'nowMs'>
const authority = ({ project, requests, actor, nowMs }: Requests) => ({ project,
  transact: <T,>(_: string, run: (requests: Project, actor: string, now: number, signer: { kind: 'user', id: string }) => T) => run(requests, actor, nowMs, { kind: 'user', id: actor }) })

/** The newest revision, or undefined if there is none. */
function newest(view: Requests, id: string) {
  const rows = view.requests.history.get(id)
  if (!rows?.length) return
  const question = request.read(authority(view), id)
  if (typeof question === 'string') refuse(question)
  const { command, responder } = question
  if (command && command.responder !== responder.user) refuse('unavailable')
  return { question, opening: rows.at(-1)!.receipt.receipt }
}

function invite(view: HandoffView, back: CheckedReturn, revision: number) {
  const { id, step, evidence } = work(back), { pull, head, reader } = back
  const receipt = request.open(authority(view), {
    request_id: id, revision, key: JSON.stringify([id, revision]), evidenceHash: evidence, responder: { user: reader },
    question: 'Will you read draft ' + pull + ' at ' + head + '?', options: ['accept', 'decline'],
    blocking: true, requiredEffect: { step, reason: 'A returned draft waits for its reader' },
  })
  if (typeof receipt === 'string') refuse(receipt)
}

/**
 * Open the invitation for a checked return, or recover the one that is there. The caller becomes the owner of the next check only if nobody is.
 * A push makes another revision of the same Request. The older ones stay readable and are never due again.
 * @param dueMs - When the reader's answer and then the result must be there. Used only if no due time is saved.
 * @returns The saved state, or a hold that changed nothing. After `uncertain` call again with the same return.
 */
export function openHandoff(host: HandoffHost, checked: CheckedReturn, dueMs: number): Handoff | Held {
  const back = structuredClone(checked)
  if (!fields.every(field => text(back[field])) || !time(dueMs)) return { hold: 'invalid' }
  return decide(host, back.project, view => {
    const { actor, nowMs, followUps, routes } = view, { id, step, evidence } = work(back), grant = granted(view) ? 'current' : 'expired'
    if (view.mayLead(actor) !== true) refuse('forbidden')
    const old = stale(back, view)
    if (old) refuse(old)
    let found = newest(view, id), status: Handoff['status'] = 'recovered'
    if (found?.question.requiredEffect?.step === step && found.question.responder.user !== back.reader) refuse('another reader')
    if (found?.question.evidenceHash !== evidence) {
      if (grant === 'expired') refuse('expired grant')
      if (dueMs <= nowMs) refuse('invalid')
      invite(view, back, (found?.question.revision ?? 0) + 1)
      found = newest(view, id)!
      status = 'opened'
    }
    const { question: { revision, command }, opening } = found!

    // Complete what is missing, and never replace what is there.
    if (!followUps.has(opening)) {
      followUps.set(opening, { kind: 'review', route: 'unknown', remindAtMs: dueMs })
      if (status === 'recovered') status = 'completed'
    }
    const due = followUps.get(opening)!.remindAtMs
    if (!time(due)) refuse('due time')
    const link: CaseLink = { project: back.project, source: 'requests', object: id, revision }
    const owned = () => [...routes.values()].find(row => isDeepStrictEqual(row.link, link))
    // A case that is older than its Request belongs to lost history, so a new opening never adopts it.
    if (!owned() || status === 'opened') {
      const taken = takeCase({ link, key: opening }, { transact: (_, take) => take(routes, { actor, allowed: login => view.mayLead(login), current: { ...link, open: !command } }) })
      if (typeof taken === 'string') refuse('owner: ' + taken)
      if (status === 'recovered') status = 'completed'
    }
    const { handler: owner } = owned()!
    return { status, request_id: id, revision, opening, reader: back.reader, owner, reassign: view.mayLead(owner) !== true, dueMs: due, grant,
      ...owed(view, found!, due) }
  })
}

/** What is known and still owed for one opening. The single handoff and the list both use it, so they never disagree. */
function owed(view: Pick<HandoffView, 'evidence' | 'nowMs'>, { question, opening }: NonNullable<ReturnType<typeof newest>>, due: number | null) {
  const { command, responder } = question, evidence = view.evidence(opening)
  const facts = show(evidence, opening, responder.user)
  const answer = command ? { choice: command.choice, inTime: 'unknown' } as const : null
  const overdue = due !== null && view.nowMs >= due
  const refused = evidence.refused?.opening === opening ? evidence.refused.reason : undefined
  let next: Next | null = { check: 'result', overdue }
  if (command?.choice === 'accept' && facts.result) next = null
  else if (refused) next = { check: 'refusal', overdue, refused }
  else if (!command) next = { check: 'answer', overdue }
  else if (command.choice !== 'accept') next = { check: 'another reader', overdue }
  return { ...facts, answer, next }
}

/** Present facts of several returns, all from one moment. */
export type OwedView = Omit<HandoffView, 'current' | 'grantUntilMs'> & {
  /** A fresh reading of each return by its owners, as in `HandoffView`. */
  returns: readonly { current: CheckedReturn, grantUntilMs: number }[]
  /** Only if the owners vouch that no current return of this project is missing. False if the list was cut. */
  complete: boolean
}
type OwedReview = { ticket: string, pull: string, head: string, grant: Handoff['grant'] } & (
  /** `unknown` lacks a saved due time or owner. */
  | { state: 'pending' | 'unknown', link: CaseLink, owner: string | null, reassign: boolean, dueMs: number | null, next: Next }
  /** No saved invitation is for these facts, or they contradict each other. So nothing can be linked. */
  | { state: 'superseded' | 'not opened' | 'contradictory' })
export type OwedReviews = {
  items: OwedReview[]
  /** The same rows for `inbox`, without the reasons. `forbidden` if `actor` has no right here. */
  page: CasePage | 'forbidden' | 'unavailable'
  /** Nobody records a head that came and went without an invitation. This also holds for an empty page. */
  unseenPushes: 'unknown'
}

/** Each return once, by the name of its Request. Two different readings of one return stay together. */
function grouped(returns: OwedView['returns']) {
  const groups = new Map<string, OwedView['returns'][number][]>()
  for (const one of returns) {
    const { id } = work(one.current), same = groups.get(id) ?? []
    if (!same.some(other => isDeepStrictEqual(other, one))) groups.set(id, [...same, one])
  }
  return groups
}

/**
 * Read what `actor` has to do for these returns. It opens, answers, moves and sends nothing. Call it under the lock of the view.
 * - The reader sees an own answer or result that is due, while the grant is current.
 * - The owner sees every open step. Other leads see it only if no owner is saved or the owner lost the right.
 * - Every lead sees a return that has no invitation for its present facts. It has no link, so it makes the page incomplete.
 *
 * `inbox` takes one page for each source, so the host joins this one with the page of the ordinary waits.
 * `readRequestSource` in `request-source.mts` builds its page alone and does not show these rows yet.
 * `listWaits` still shows the reader the question until it is answered, also if Workflow refused or the grant is over.
 */
export function owedReviews(view: OwedView): OwedReviews {
  const { project, actor, nowMs, requests, followUps, routes } = view
  const items: OwedReview[] = [], rows: CasePage['items'][number][] = [], groups = grouped(view.returns)
  const answerOf = (page: OwedReviews['page']): OwedReviews => ({ items, page, unseenPushes: 'unknown' })
  const lead = view.mayLead(actor) === true
  // Without a clock nobody knows if the grant is over, so the reader gets `unavailable` and not `forbidden`.
  const reads = ({ current, grantUntilMs }: OwedView['returns'][number]) =>
    current.reader === actor && (!time(nowMs) || granted({ nowMs, grantUntilMs }))
  // A return that the host did not list can still wait for the reader of a saved invitation.
  const invited = () => [...requests.history].some(([id, entries]) =>
    !groups.has(id) && entries.at(-1)?.input.responder.user === actor && id.startsWith('["review handoff",'))
  if (!lead && !view.returns.some(reads) && !(view.complete !== true && invited())) return answerOf('forbidden')
  if (!time(nowMs)) return answerOf('unavailable')

  let complete = view.complete === true && !requests.gaps.length
  for (const [id, same] of groups) {
    const reader = same.some(reads)
    if (!lead && !reader) continue
    const { current: back, grantUntilMs } = same[0]!
    const { ticket, pull, head } = back, grant = granted({ nowMs, grantUntilMs }) ? 'current' as const : 'expired' as const
    const base = { ticket, pull, head, grant }
    if (same.length > 1) {
      if (lead) items.push({ ...base, state: 'contradictory' })
      complete = false
      continue
    }
    let found: ReturnType<typeof newest>
    try {
      if (back.project !== project || !fields.every(field => text(back[field]))) refuse('invalid')
      found = newest(view, id)
    } catch {
      complete = false
      continue
    }
    if (found?.question.evidenceHash !== work(back).evidence) {
      if (!lead) continue
      items.push({ ...base, state: found ? 'superseded' : 'not opened' })
      complete = false
      continue
    }

    const { question: { revision }, opening } = found, link: CaseLink = { project, source: 'requests', object: id, revision }
    const saved = followUps.get(opening)?.remindAtMs, dueMs = time(saved) ? saved : null
    const owner = [...routes.values()].find(row => isDeepStrictEqual(row.link, link))?.handler ?? null
    const reassign = owner !== null && view.mayLead(owner) !== true
    const { next } = owed(view, found, dueMs)
    if (!next) continue
    const own = reader && (next.check === 'answer' || next.check === 'result')
    const leads = lead && (owner === null || owner === actor || reassign)
    if (!own && !leads) continue
    const known = dueMs !== null && owner !== null
    if (!known) complete = false
    items.push({ ...base, state: known ? 'pending' : 'unknown', link, owner, reassign, dueMs, next })
    rows.push({ ...link, open: true, createdMs: requests.history.get(id)!.at(-1)!.createdMs })
  }
  return answerOf({ complete, items: rows })
}

/** Each fact counts only for this opening. Anything else, such as one of an older revision at the same head, is unknown. */
function show({ delivery, attempt, result }: Evidence, opening: string, reader: string): Pick<Handoff, 'delivery' | 'started' | 'result'> {
  const own = delivery?.origin.messageId === opening && delivery.origin.recipient === reader
  const receipt = own ? readReceipt(delivery.origin, delivery) : 'unknown'
  const found = attempt?.key === opening && attempt.found !== 'uncertain' ? attempt.found.disposition : undefined
  return { delivery: typeof receipt === 'string' ? receipt : receipt.receipt, result: result === opening,
    started: !found ? 'unknown' : found === 'Started' || found === 'Terminal' ? 'started' : 'not started' }
}

/** `current` is false for an answer that was saved earlier and counts for no present head. */
export type Answered = { revision: number, choice: string, receipt: string, current: boolean }

/**
 * Save the reader's explicit answer to the invitation that the reader saw. The return is checked again in the lock that saves it.
 * @param answer - `opening` is the opening receipt of that invitation, never one that is looked up when the answer arrives. Repeat all three
 * after a lost reply. That shows the saved answer before any check for a new one, also after a push.
 */
export function answerHandoff(host: HandoffHost, checked: CheckedReturn, answer: { choice: 'accept' | 'decline', key: string, opening: string }): Answered | Held {
  const back = structuredClone(checked), { choice, key, opening } = answer
  if (!fields.every(field => text(back[field])) || !text(key) || !text(opening)) return { hold: 'invalid' }
  return decide(host, back.project, view => {
    const { id, evidence } = work(back), found = newest(view, id)
    if (!found) refuse('unavailable')
    const { revision: last, evidenceHash } = found.question
    const revision = view.requests.history.get(id)!.findIndex(({ receipt }) => receipt.receipt === opening) + 1
    if (!revision) refuse('unknown opening')
    const saved = request.read(authority(view), id, revision, { choice, key })
    if (typeof saved === 'object' && saved.submission === 'matched') {
      // `openHandoff` keeps a saved answer after a renewed grant. Only a new answer needs the present one.
      const counts = !!view.current && work(view.current).evidence === evidenceHash
      return { revision, choice, receipt: saved.command!.receipt, current: revision === last && counts }
    }
    const old = stale(back, view) ?? (evidenceHash === evidence ? undefined : 'not opened')
    if (old) refuse(old)
    // The same head can come back. A decision on its earlier invitation is not one on this.
    if (revision !== last) refuse('older opening')
    if (!granted(view)) refuse('expired grant')
    const command = answers.respond({ project: view.project, transact: (_, run) => run(view.requests, { kind: 'user', id: view.actor }) }, { request_id: id, revision, choice, key })
    return typeof command === 'string' ? refuse(command) : { revision, choice, receipt: command.receipt, current: true }
  })
}
