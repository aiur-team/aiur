import { createHash } from 'node:crypto'
import type { Project, Question } from './open.ts'
import type { Responder } from './respond.ts'
import { reviewHash } from './review.ts'

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

/** @internal The address of one revision and the retry key of its author. */
export const addressed = ({ request_id, key, revision }: Question) =>
  text(request_id) && text(key) && Number.isSafeInteger(revision) && revision >= 1

/** @internal The fingerprint of the options of an ordinary question. */
export const hashOptions = (options: Question['options']) => createHash('sha256').update(JSON.stringify(options)).digest('hex')

/**
 * @internal The one definition of a question that Request can open. Opening saves the returned fingerprint. A reader compares it
 * with the saved one. Undefined means that the contents are invalid.
 */
export function questionHash(project: string | undefined, input: Question) {
  const { question, evidenceHash, responder, options, blocking, requiredEffect, provisionalOption, review } = input
  if (!text(question) || !text(evidenceHash) || !text(responder?.user) ||
      (responder.executor !== undefined && !text(responder.executor)) ||
      !Array.isArray(options) || (!options.length && review === undefined) || ![...options].every(text) ||
      new Set(options).size !== options.length || typeof blocking !== 'boolean') return
  if (blocking) {
    if (!text(requiredEffect?.step) || !text(requiredEffect?.reason) || provisionalOption !== undefined) return
  } else if (requiredEffect !== undefined || !text(provisionalOption) || !options.includes(provisionalOption)) return
  return review === undefined ? hashOptions(options) : reviewHash(project, input)
}

/** @internal A receipt or notice that fits no saved revision means that one is lost or the record is damaged. */
export function lostQuestions({ history, receipts, notifications }: Project) {
  return new Set([...receipts.values(), ...notifications.values()]
    .filter(row => !row || !Number.isSafeInteger(row.revision) || row.revision <= 0 ||
      row.revision > (history.get(row.request_id)?.length ?? 0)).map(row => row?.request_id))
}

type Revision = NonNullable<ReturnType<Project['history']['get']>>[number]

/** @internal Any receipt after the opening witnesses a decision, even if its Command was lost. */
export function missingAnswers(project: Project) {
  const missing = new Set<Revision>()
  for (const records of [project.receipts, project.notifications]) {
    for (const { request_id, revision, receipt } of records.values()) {
      const row = project.history.get(request_id)?.[revision - 1]
      if (row && !row.command && !row.reviewCommand && receipt !== row.receipt?.receipt) missing.add(row)
    }
  }
  return missing
}

/** @internal A retained Command needs no search for orphaned receipts. */
export function missingAnswer(project: Project, entry: Revision, missing?: ReadonlySet<Revision>) {
  return !entry.command && !entry.reviewCommand && (missing ?? missingAnswers(project)).has(entry)
}

/** @internal A host callback can change a draft while checking access. Bind the submitted values first. */
export function snapshot<T>(input: T): T | undefined {
  try { return structuredClone(input) } catch { return undefined }
}

/** @internal Recheck the current responder before indexing either a write or a read. */
export function submissionKey(allowed: { user: string, executor?: string }, signer: Responder, key: string) {
  if (!allowed || !signer?.id) return
  const authorized = signer.kind === 'user' ? signer.id === allowed.user
    : signer.kind === 'executor' && signer.delegated === true && signer.id === allowed.executor
  if (!authorized) return
  return JSON.stringify(['respond', signer.kind, signer.id, key])
}
