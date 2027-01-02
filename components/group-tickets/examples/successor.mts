// Show what a successor still needs before it continues. Read only. It assigns, sends, starts and releases nothing.
import { isDeepStrictEqual as same } from 'node:util'
import { readReceipt, type Direction, type ReceiptSnapshot } from '../../message-delivery/receipts.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import type { openDesk } from '../../work-claims/examples/desk.mts'
import type { PromiseJournal } from '../src/promises.ts'

type Claimed = ReturnType<ReturnType<typeof openDesk>['lookup']>
/**
 * Made up for this example. No owner on V1 saves such a row, and nothing here is a protocol.
 * It says that exactly this answer went out as exactly this message, for this successor, attempt and published head. IDs that happen to match say nothing.
 */
export type ExampleAnswerLink = { request: string, revision: number, answer: string, successor: string, attempt: string, head: string | null, delivery: Direction }
/** Facts of the owners for one ticket step, held together by the host for one authorized reader. */
export type SuccessorView = {
  project: string, actor: string, nowMs: number, step: string
  /** The names of this ticket's work at the desk. They come from the lead and never from the deliveries below. */
  work: { repoId: string, workKey: string }
  /** The ticket with the new attempt and its report. */
  journal: PromiseJournal
  /** Made up as well. The step's owner says at this ticket revision whether `requests` has every question, also if it has none. */
  questions: { step: string, revision: string, complete: boolean } | null
  /** What the desk says about the old and the new delivery. */
  old: Claimed, next: Claimed
  requests: Project
  /** Every saved link of this ticket, also old ones. Null if they could not be read completely. */
  links: readonly ExampleAnswerLink[] | null
  delivery(message: Direction): ReceiptSnapshot | null
}
/** `owedBy` is null after the answer. `late` means that the successor read it after its deadline. It still has the answer. */
type Question = { id: string, revision: number, owedBy: string | null, state: 'waiting' | 'answered', received: boolean | 'unknown', late: boolean }
/** `unknown` means that a fact is missing or contradicts another one. `not ready` means that only the named things are open. `ready` permits nothing. */
export type Successor = { status: 'ready' | 'not ready' | 'unknown', why: string[], questions: Question[], repairs: { finding: string, pull: string, head: string }[] }

/** What is missing in the chain from the old worker over the claim to the new attempt. */
function takeover({ old, next, work, journal }: SuccessorView) {
  const why: string[] = [], { attempt, report, evidence } = journal
  const own = (row: NonNullable<Claimed>) => row.assignment.repoId === work.repoId && row.assignment.workKey === work.workKey
  // An ended lease or returned evidence proves no stop. Only the lead's release or reconciliation says it.
  if (old?.status !== 'released' && old?.status !== 'reconciled') why.push('the old worker may still run')
  if (!old || !next?.live || next.status !== 'acknowledged' || !own(old) || !own(next) ||
      BigInt(next.assignment.generation) <= BigInt(old.assignment.generation)) why.push('the new claim is not confirmed')
  else if (!attempt || report?.attempt !== attempt || report.claimGeneration !== next.assignment.generation ||
      (['scope', 'ref', 'generation', 'revision'] as const).some(field => report[field] !== journal[field])) why.push('the new attempt is not linked to its claim')
  // Facts of the ticket that contradict the takeover.
  else if (report.stop !== null || !['queued', 'running', 'waiting'].includes(evidence.attempt)) why.push('the new attempt may have stopped')
  if (evidence.owner !== 'self') why.push('the ticket names another owner, or none')
  if (evidence.competingOffer !== false) why.push('another offer for this ticket is open, or nobody knows')
  return why
}

/** Whether the successor got this answer, or why nobody can tell. */
function received({ links, next, journal: { attempt, publishedHead }, delivery }: SuccessorView, asked: Pick<ExampleAnswerLink, 'request' | 'revision' | 'answer'>): { receipt: string, missed: boolean } | string {
  if (!links) return 'the links are not readable'
  const rows = links.filter(({ answer }) => answer === asked.answer), to = { successor: next?.assignment.holder, attempt, head: publishedHead }
  if (!rows.length) return 'no link from the answer to a message'
  const mine = rows.filter(row => row.attempt === to.attempt && row.successor === to.successor)
  if (!mine.length) return 'the link is for another attempt'
  const [link, ...more] = mine.filter(row => row.head === to.head)
  if (!link) return 'the link is for another head'
  const { request, revision, answer, delivery: message } = link
  if (more.some(row => !same(row, link)) || !same({ request, revision, answer }, asked) || message.targetAttempt !== attempt || message.recipient !== to.successor ||
      // One message carries one answer, and one revision of a question has one.
      links.some(row => !same(row, link) && (same(row.delivery, message) || (row.request === request && row.revision === revision && row.answer !== answer)))) return 'the links contradict each other'
  const snapshot = delivery(message), shown = snapshot ? readReceipt(message, snapshot) : 'unavailable'
  if (typeof shown === 'string' || shown.receipt === 'unknown') return 'the delivery receipt is ' + (typeof shown === 'string' ? shown : shown.receipt)
  return shown
}

/** Read one step for the worker that took it over. The host authenticates the reader and holds all facts at one moment. */
export function readSuccessor(view: SuccessorView): Successor {
  const { project, actor, nowMs, journal, step, requests, questions: coverage } = view, { evidence, publishedHead, revision } = journal
  const unknown = takeover(view), open: string[] = [], questions: Question[] = []
  const authority = { project, transact: <T,>(_: string, run: (requests: Project, actor: string, now: number) => T) => run(requests, actor, nowMs) }
  const ask = (id: string) => {
    const found = request.read(authority, id)
    return typeof found !== 'string' && found.requiredEffect?.step === step ? found : undefined
  }

  const rows = evidence.steps.filter(({ id }) => id === step), list = rows.length === 1 ? rows[0].requests : undefined
  // Also an answered question counts, because nobody checked yet who got the answer.
  const listed = (id: string) => list?.some(row => row.id === id && row.required)
  const hidden = requests.gaps.length > 0 || [...requests.history.keys()].some(id => typeof request.read(authority, id) === 'string' || (ask(id)?.blocking && !listed(id)))
  if (evidence.complete !== true || !list || coverage?.complete !== true || coverage.step !== step || coverage.revision !== revision) unknown.push('nobody says that the list of questions is complete')
  else if (hidden) unknown.push('Request has a question that the list leaves out, or cannot be read')
  for (const { id } of (list ?? []).filter(({ required }) => required)) {
    const found = ask(id)
    if (!found) { unknown.push('question ' + id + ' is not readable for this step'); continue }
    // A whole review is saved apart from a single choice.
    const { revision, responder, command, reviewCommand } = found, answer = command ?? reviewCommand
    if (!answer) {
      questions.push({ id, revision, owedBy: responder.user, state: 'waiting', received: false, late: false })
      open.push('question ' + id + ' waits for an answer')
      continue
    }
    const got = received(view, { request: id, revision, answer: answer.receipt }), read = typeof got !== 'string' && got.receipt === 'consumed'
    questions.push({ id, revision, owedBy: null, state: 'answered', received: typeof got === 'string' ? 'unknown' : read, late: read && got.missed })
    if (typeof got === 'string') unknown.push('answer to ' + id + ': ' + got)
    else if (!read) open.push('the successor has not received the answer to ' + id + ', the delivery receipt is ' + got.receipt)
  }

  const repairs: Successor['repairs'] = []
  for (const { id, head, base, finding } of evidence.prs) {
    if (head !== publishedHead) unknown.push('the published head is not the head of ' + id)
    if (!finding?.actionable || finding.handled || (finding.step !== undefined && finding.step !== step)) continue
    if (finding.head !== head || finding.base !== base) unknown.push('the head changed since finding ' + finding.revision)
    repairs.push({ finding: finding.revision, pull: id, head: finding.head })
  }
  return { status: unknown.length ? 'unknown' : open.length ? 'not ready' : 'ready', why: [...unknown, ...open], questions, repairs }
}
