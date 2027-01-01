import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Responder } from './respond.ts'
import { exact, intact, normalize, reviewHash, type Deck, type Review, type ReviewCommand } from './review.ts'
import { missingAnswer, missingAnswers, snapshot, submissionKey } from './submission.ts'

/** A revisioned choice with evidence, authorized responders and either a blocked step or a provisional option. */
export type Question = {
  request_id: string
  key: string
  revision: number
  question: string
  options: readonly string[]
  /** For a whole review, leave scalar options empty so older writers cannot answer it. */
  review?: Deck
  evidenceHash: string
  responder: { user: string, executor?: string }
  blocking: boolean
  provisionalOption?: string
  requiredEffect?: { step: string, reason: string }
}

type Receipt = { request_id: string, revision: number, receipt: string }
type Entry = {
  actor: string, input: Question, createdMs: number, optionsHash: string, receipt: Receipt
  reviewCommand?: ReviewCommand
  command?: { command_id: string, choice: string, responder: string, receipt: string }
}
/** One project’s request history, retry receipts, notification intents and known coverage gaps. */
export type Project = {
  history: Map<string, Entry[]>
  receipts: Map<string, Receipt>
  notifications: Map<string, Receipt>
  gaps: string[]
}

/**
 * Authenticate each call for one account and project. Commit the revision and notification intent together.
 * A keyed read needs the actor's current responder identity and delegation from this same transaction.
 */
export interface Authority {
  /** Required for reading or opening a whole review. */
  readonly project?: string
  transact<T>(permission: 'request:open' | 'request:read',
    decide: (project: Project, actor: string, now: number, signer?: Responder) => T): T | 'forbidden' | 'unavailable'
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

// Keep known fields only. A field set to undefined equals a missing field.
function pick<T>(value: T, keys: readonly string[]): T {
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(keys.map(key => [key, (value as Record<string, unknown>)[key]])
    .filter(([, item]) => item !== undefined)) as T
}

function bound(input: Question) {
  const question = pick(input ?? {}, ['request_id', 'key', 'revision', 'question', 'options',
    'evidenceHash', 'responder', 'blocking', 'provisionalOption', 'requiredEffect', 'review'])
  if (question.responder) question.responder = pick(question.responder, ['user', 'executor'])
  if (question.requiredEffect) {
    question.requiredEffect = pick(question.requiredEffect, ['step', 'reason'])
  }
  return question
}

function hashOptions(options: Question['options']) {
  return createHash('sha256').update(JSON.stringify(options)).digest('hex')
}

/** Whether the saved options still match their saved hash, and the choice is one of them. */
function offered({ input: { options }, optionsHash }: Entry, choice: string) {
  // Opening takes text only. Anything else could also fail while it is hashed.
  return Array.isArray(options) && [...options].every(text) && options.includes(choice) && hashOptions(options) === optionsHash
}

function open(authority: Authority, raw: Question) {
  const input = snapshot(bound(raw))
  if (!input || ['mode', 'cards', 'labels'].some(field => Object.hasOwn(raw ?? {}, field))) return 'invalid'
  return authority.transact('request:open', (project, actor, now) => {
    const { request_id, revision, key, options, requiredEffect, provisionalOption } = input
    if (!text(actor) || !text(request_id) || !text(key) || !Number.isSafeInteger(revision) ||
        revision < 1) return 'invalid'
    const history = project.history.get(request_id) ?? []
    const retryKey = JSON.stringify([actor, key])
    const original = project.receipts.get(retryKey)
    if (original) {
      const prior = history[revision - 1]
      if (prior?.input.review && !intact(authority.project, prior)) return 'unavailable'
      return prior?.actor === actor && isDeepStrictEqual(prior.input, input)
        ? structuredClone(original) : 'conflict'
    }
    if (project.gaps.length) return 'unavailable'
    if (revision <= history.length) return 'conflict'
    if (revision !== history.length + 1) return 'stale'
    if (!text(input.question) || !text(input.evidenceHash) || !text(input.responder?.user) ||
        (input.responder.executor !== undefined && !text(input.responder.executor)) ||
        !Array.isArray(options) || (!options.length && input.review === undefined) || ![...options].every(text) ||
        new Set(options).size !== options.length || typeof input.blocking !== 'boolean') return 'invalid'
    if (input.blocking) {
      if (!text(requiredEffect?.step) || !text(requiredEffect?.reason) ||
          provisionalOption !== undefined) return 'invalid'
    } else if (requiredEffect !== undefined || !text(provisionalOption) ||
               !options.includes(provisionalOption)) return 'invalid'

    const optionsHash = input.review === undefined ? hashOptions(options) : reviewHash(authority.project, input)
    if (!optionsHash) return 'invalid'
    const receipt = { request_id, revision, receipt: randomUUID() }
    history.push({ actor, input: structuredClone(input), createdMs: now, optionsHash, receipt })
    project.history.set(request_id, history)
    project.receipts.set(retryKey, receipt)
    project.notifications.set(receipt.receipt, structuredClone(receipt))
    return structuredClone(receipt)
  })
}

type Submission = { choice: string, key: string } | { review: Review, optionsHash: string, key: string }

function matches(project: Project, entry: Entry, signer: Responder, query: Submission) {
  if (!query || typeof query !== 'object' || !text(query.key)) return false
  if ('review' in query) {
    const { input, reviewCommand: saved } = entry
    if (!exact(query, ['review', 'key', 'optionsHash']) || !input.review || !saved ||
        saved.responder !== signer.id || query.optionsHash !== entry.optionsHash) return false
    const index = submissionKey(input.responder, signer, query.key)
    const receipt = index && project.receipts.get(index)
    return !!receipt && receipt.request_id === input.request_id && receipt.revision === input.revision &&
      receipt.receipt === saved.receipt && isDeepStrictEqual(saved.review, normalize(input.review, query.review))
  }
  if (Object.keys(query).length !== 2 || !Object.hasOwn(query, 'choice') || !Object.hasOwn(query, 'key')) return false
  const { key, choice } = query
  const { input, command } = entry
  if (!command || !text(command.receipt) || !text(command.command_id)) return false
  if (command.responder !== signer.id || command.choice !== choice || !text(choice) || !text(key)) return false
  if (!text(input.evidenceHash) || !offered(entry, choice)) return false
  const index = submissionKey(input.responder, signer, key)
  if (!index) return false
  const saved = project.receipts.get(index)
  return saved?.request_id === input.request_id && saved.revision === input.revision && saved.receipt === command.receipt
}

function read(authority: Authority, id: string, revision?: number, submitted?: Submission) {
  const query = snapshot(submitted)
  return authority.transact('request:read', (project, actor, _now, signer) => {
    if (project.gaps.length) return 'unavailable'
    const history = project.history.get(id)
    const entry = revision === undefined ? history?.at(-1) : history?.[revision - 1]
    if (!entry || missingAnswer(project, entry)) return 'unavailable'
    if ((entry.input.review !== undefined || entry.reviewCommand !== undefined) &&
        (entry.input.request_id !== id || entry.input.revision !== (revision ?? history!.length) ||
         !intact(authority.project, entry))) return 'unavailable'
    const { key, ...question } = entry.input
    const result: { submission?: 'matched' | 'unknown' } = {}
    if (submitted !== undefined) {
      const pinned = id === question.request_id && revision === question.revision
      result.submission = query && pinned && signer && signer.id === actor && matches(project, entry, signer, query)
        ? 'matched' : 'unknown'
    }
    const { optionsHash, command, reviewCommand } = entry
    return structuredClone({ ...question, optionsHash, ...(command !== undefined && { command }),
      ...(reviewCommand !== undefined && { reviewCommand }), ...result })
  })
}

type Paging = { limit: number, cursor?: string }
type Page<T> = { items: T[], next?: string, coverage: { complete: boolean, gaps: string[] } }
type PageError = 'unavailable' | 'forbidden' | 'invalid'

/** Work owed to a blocking decision. The reference identifies one exact answer, preview and step in its project. */
export type RevisionWork = {
  reference: string, request_id: string, revision: number, author: string,
  command_id: string, evidenceHash: string, step: string
}

function page<T extends { request_id: string }>(authority: Authority, { limit, cursor }: Paging,
  select: (entry: Entry) => T | undefined, partial?: (project: Project) => boolean): Page<T> | PageError {
  return authority.transact('request:read', project => {
    if (!Number.isSafeInteger(limit) || limit < 1) return 'invalid'
    const items: T[] = []
    let next: string | undefined
    for (const id of [...project.history.keys()].sort()) {
      if (cursor !== undefined && id <= cursor) continue
      const entry = project.history.get(id)!.at(-1)
      if (!entry || entry.input.request_id !== id) return 'unavailable'
      const item = select(entry)
      if (item === undefined) continue
      if (items.length === limit) {
        next = items.at(-1)!.request_id
        break
      }
      items.push(item)
    }
    const complete = !project.gaps.length && !partial?.(project)
    return { items, ...(next !== undefined && { next }), coverage: { complete, gaps: [...project.gaps] } }
  })
}

function list(authority: Authority, query: Paging & { unresolved?: true }) {
  return page(authority, query, entry => {
    const { input, command, createdMs, reviewCommand } = entry
    if (input.review !== undefined || reviewCommand !== undefined) {
      if (reviewCommand && intact(authority.project, entry)) return
    } else if (command) return
    return { request_id: input.request_id, revision: input.revision, createdMs }
  })
}

// A provisional choice follows delivery correction. An exact blocking choice, a revise verdict or an explicit
// request to review again returns work to its author. Notes and ratings alone do not.
// A damaged answer could owe work too, so check the whole project on every page.
function revisions(authority: Authority & { readonly project: string }, query: Paging):
  PageError | (Page<RevisionWork> & { project: string, after?: string }) {
  const project = authority.project
  if (!text(project) || (query.cursor !== undefined && !text(query.cursor))) return 'invalid'
  const result = page<RevisionWork>(authority, query, entry => {
    const { input, actor, reviewCommand } = entry
    const saved = intact(project, entry) ? reviewCommand : undefined
    const command = input.review !== undefined || reviewCommand !== undefined
      ? (saved?.review.verdict === 'revise' || saved?.review.reviewAgain) && saved
      : entry.command?.choice === 'revise' && offered(entry, 'revise') && entry.command
    if (!input.blocking || !command || !input.requiredEffect) return
    const { request_id, revision, evidenceHash, requiredEffect: { step } } = input
    const work = { request_id, revision, author: actor, command_id: command.command_id, evidenceHash, step }
    const reference = createHash('sha256').update(JSON.stringify([project, work, command.responder, command.receipt])).digest('hex')
    return { reference, ...work }
  }, state => {
    const missing = missingAnswers(state)
    return [...state.history.values()].some(rows => {
      const entry = rows.at(-1)
      if (!entry) return false
      const { input, command, reviewCommand } = entry
      // A saved choice that its question never offered may hide work, or ask for work that nobody decided.
      if (input.blocking && command && !offered(entry, command.choice)) return true
      return ((input.review !== undefined || reviewCommand !== undefined) && !intact(project, entry)) ||
        (input.blocking && missingAnswer(state, entry, missing))
    })
  })
  if (typeof result === 'string') return result
  if (result.coverage.gaps.length) return 'unavailable'
  return { project, ...result, ...(query.cursor !== undefined && { after: query.cursor }) }
}

/** A current answer that differs from the provisional option. It names no person and approves nothing. */
export type ProvisionalChange = {
  reference: string, request_id: string, revision: number, command_id: string, evidenceHash: string, choice: string
}
/**
 * One read of the project. Only a complete page without after or next is the whole list, and only for that moment:
 * the list can change between two pages while total stays the same. total is a count, never the next limit.
 */
export type ChangePage = {
  project: string, items: ProvisionalChange[], total: number, after?: string, next?: string
  coverage: { complete: boolean }
}

// Every receipt after the opening must belong to the one saved answer. Anything else is unclear, never "no change".
function changed(project: string, id: string, rows: Entry[], receipts: Receipt[], notices: Receipt[]) {
  const entry = rows.at(-1), input = entry?.input
  if (!entry || !input || input.request_id !== id || input.revision !== rows.length) return 'unclear'
  const { command, optionsHash } = entry
  const { options, provisionalOption, requiredEffect, responder, evidenceHash, revision } = input
  if (input.blocking === true) {
    return provisionalOption === undefined && text(requiredEffect?.step) && text(requiredEffect.reason) ? undefined : 'unclear'
  }
  if (input.blocking !== false || input.review !== undefined || requiredEffect !== undefined || entry.reviewCommand !== undefined ||
      !text(evidenceHash) || !Array.isArray(options) || hashOptions(options) !== optionsHash ||
      !text(provisionalOption) || !options.includes(provisionalOption)) return 'unclear'
  const later = (row: Receipt) => row.receipt !== entry.receipt?.receipt
  const answers = receipts.filter(later), told = notices.filter(later)
  if (command === undefined) return answers.length || told.length ? 'unclear' : undefined
  if (!text(command?.command_id) || !text(command.receipt) || !options.includes(command.choice) ||
      !text(command.responder) || ![responder?.user, responder?.executor].includes(command.responder) ||
      !answers.length || [...answers, ...told].some(row => row.receipt !== command.receipt)) return 'unclear'
  if (command.choice === provisionalOption) return
  const work = { request_id: id, revision, command_id: command.command_id, evidenceHash, choice: command.choice }
  const evidence = [project, work, command.responder, command.receipt]
  return { reference: createHash('sha256').update(JSON.stringify(evidence)).digest('hex'), ...work }
}

// Check the whole project on every page, so a doubtful row beyond the cut still makes this page partial.
function changes(authority: Authority & { readonly project: string }, { limit, cursor }: Paging): ChangePage | PageError {
  const name = authority.project
  if (!text(name) || (cursor !== undefined && !text(cursor)) || !Number.isSafeInteger(limit) || limit < 1) return 'invalid'
  return authority.transact('request:read', project => {
    const revision = (row?: Receipt) => JSON.stringify([row?.request_id, row?.revision])
    const receipts = Map.groupBy(project.receipts.values(), revision)
    const notices = Map.groupBy(project.notifications.values(), revision)
    const found: ProvisionalChange[] = []
    // A receipt that fits no revision in this history means one is lost or the receipt is damaged.
    const fits = (row?: Receipt) => !!row && Number.isSafeInteger(row.revision) && row.revision > 0 &&
      row.revision <= (project.history.get(row.request_id)?.length ?? 0)
    const lost = new Set([...project.receipts.values(), ...project.notifications.values()]
      .filter(row => !fits(row)).map(row => row?.request_id))
    let complete = !project.gaps.length && !lost.size
    for (const id of [...project.history.keys()].sort()) {
      if (lost.has(id)) continue
      const rows = project.history.get(id)!, key = JSON.stringify([id, rows.length])
      const item = changed(name, id, rows, receipts.get(key) ?? [], notices.get(key) ?? [])
      if (item === 'unclear') complete = false
      else if (item) found.push(item)
    }
    const rest = cursor === undefined ? found : found.filter(item => item.request_id > cursor)
    const items = rest.slice(0, limit)
    return { project: name, items, total: found.length, ...(cursor !== undefined && { after: cursor }),
      ...(rest.length > limit && { next: items.at(-1)!.request_id }), coverage: { complete } }
  })
}

/**
 * Open a request revision, read a decision or list unresolved requests.
 * revisions lists pending author work using the authenticated authority's project. A replacement returns to list.
 * Its coverage is incomplete while the newest answer to any blocking question is lost, is a damaged review, or is a
 * choice that does not match the saved options and their hash. Intact work stays listed.
 * changes lists current answers that differ from their provisional option, so a missed notice cannot hide one.
 * To check a lost reply, pass the revision and original { choice, key } or { review, optionsHash, key } to read. Only a matched submission
 * confirms this caller's answer. Reading a past answer never approves the current revision.
 * Incomplete project history makes latest and pinned reads unavailable. Lists report coverage gaps
 * and matching retries still recover the original opening receipt.
 */
export const request = { open, read, list, revisions, changes }
