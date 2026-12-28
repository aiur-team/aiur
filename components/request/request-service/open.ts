import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Responder } from './respond.ts'
import { submissionKey } from './submission.ts'

/** A revisioned choice with evidence, authorized responders and either a blocked step or a provisional option. */
export type Question = {
  request_id: string
  key: string
  revision: number
  question: string
  options: readonly string[]
  evidenceHash: string
  responder: { user: string, executor?: string }
  blocking: boolean
  provisionalOption?: string
  requiredEffect?: { step: string, reason: string }
}

type Receipt = { request_id: string, revision: number, receipt: string }
type Entry = {
  actor: string, input: Question, createdMs: number, optionsHash: string, receipt: Receipt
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
    'evidenceHash', 'responder', 'blocking', 'provisionalOption', 'requiredEffect'])
  if (question.responder) question.responder = pick(question.responder, ['user', 'executor'])
  if (question.requiredEffect) {
    question.requiredEffect = pick(question.requiredEffect, ['step', 'reason'])
  }
  return question
}

function hashOptions(options: Question['options']) {
  return createHash('sha256').update(JSON.stringify(options)).digest('hex')
}

function open(authority: Authority, raw: Question) {
  const input = bound(raw)
  return authority.transact('request:open', (project, actor, now) => {
    const { request_id, revision, key, options, requiredEffect, provisionalOption } = input
    if (!text(actor) || !text(request_id) || !text(key) || !Number.isSafeInteger(revision) ||
        revision < 1) return 'invalid'
    const history = project.history.get(request_id) ?? []
    const retryKey = JSON.stringify([actor, key])
    const original = project.receipts.get(retryKey)
    if (original) {
      const prior = history[revision - 1]
      return prior?.actor === actor && isDeepStrictEqual(prior.input, input)
        ? structuredClone(original) : 'conflict'
    }
    if (project.gaps.length) return 'unavailable'
    if (revision <= history.length) return 'conflict'
    if (revision !== history.length + 1) return 'stale'
    if (!text(input.question) || !text(input.evidenceHash) || !text(input.responder?.user) ||
        (input.responder.executor !== undefined && !text(input.responder.executor)) ||
        !Array.isArray(options) || !options.length || ![...options].every(text) ||
        new Set(options).size !== options.length || typeof input.blocking !== 'boolean') return 'invalid'
    if (input.blocking) {
      if (!text(requiredEffect?.step) || !text(requiredEffect?.reason) ||
          provisionalOption !== undefined) return 'invalid'
    } else if (requiredEffect !== undefined || !text(provisionalOption) ||
               !options.includes(provisionalOption)) return 'invalid'

    const optionsHash = hashOptions(options)
    const receipt = { request_id, revision, receipt: randomUUID() }
    history.push({ actor, input: structuredClone(input), createdMs: now, optionsHash, receipt })
    project.history.set(request_id, history)
    project.receipts.set(retryKey, receipt)
    project.notifications.set(receipt.receipt, structuredClone(receipt))
    return structuredClone(receipt)
  })
}

type Submission = { choice: string, key: string }

function matches(project: Project, entry: Entry, signer: Responder, query: Submission) {
  if (!query || Object.keys(query).length !== 2 || !Object.hasOwn(query, 'choice') || !Object.hasOwn(query, 'key')) return false
  const { key, choice } = query
  const { input, command } = entry
  if (!command || !text(command.receipt) || !text(command.command_id)) return false
  if (command.responder !== signer.id || command.choice !== choice || !text(choice) || !text(key)) return false
  if (!text(input.evidenceHash) || !Array.isArray(input.options) || !input.options.includes(choice)) return false
  if (entry.optionsHash !== hashOptions(input.options)) return false
  const index = submissionKey(input.responder, signer, key)
  if (!index) return false
  const saved = project.receipts.get(index)
  return saved?.request_id === input.request_id && saved.revision === input.revision && saved.receipt === command.receipt
}

function read(authority: Authority, id: string, revision?: number, query?: Submission) {
  return authority.transact('request:read', (project, actor, _now, signer) => {
    if (project.gaps.length) return 'unavailable'
    const history = project.history.get(id)
    const entry = revision === undefined ? history?.at(-1) : history?.[revision - 1]
    if (!entry) return 'unavailable'
    const { key, ...question } = entry.input
    const result: { submission?: 'matched' | 'unknown' } = {}
    if (query !== undefined) {
      const pinned = id === question.request_id && revision === question.revision
      result.submission = pinned && signer && signer.id === actor && matches(project, entry, signer, query)
        ? 'matched' : 'unknown'
    }
    const { optionsHash, command } = entry
    return structuredClone({ ...question, optionsHash, ...(command !== undefined && { command }), ...result })
  })
}

function list(authority: Authority, { limit, cursor }: {
  unresolved?: true, limit: number, cursor?: string
}) {
  return authority.transact('request:read', project => {
    if (!Number.isSafeInteger(limit) || limit < 1) return 'invalid'
    const items: { request_id: string, revision: number, createdMs: number }[] = []
    let next: string | undefined
    for (const id of [...project.history.keys()].sort()) {
      if (cursor !== undefined && id <= cursor) continue
      const entry = project.history.get(id)!.at(-1)
      if (!entry) return 'unavailable'
      if (entry.command) continue
      if (items.length === limit) {
        next = items.at(-1)!.request_id
        break
      }
      items.push({ request_id: id, revision: entry.input.revision, createdMs: entry.createdMs })
    }
    return { items, ...(next !== undefined && { next }), coverage: { complete: !project.gaps.length, gaps: [...project.gaps] } }
  })
}

/**
 * Open a request revision, read a decision or list unresolved requests.
 * To check a lost reply, pass the revision and original { choice, key } to read. Only a matched submission
 * confirms this caller's answer. Reading a past answer never approves the current revision.
 * Incomplete project history makes latest and pinned reads unavailable. Lists report coverage gaps
 * and matching retries still recover the original opening receipt.
 */
export const request = { open, read, list }
