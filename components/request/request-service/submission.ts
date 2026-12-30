import type { Project } from './open.ts'
import type { Responder } from './respond.ts'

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
