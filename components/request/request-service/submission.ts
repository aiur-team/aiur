import type { Responder } from './respond.ts'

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
