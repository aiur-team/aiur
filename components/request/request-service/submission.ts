import type { Responder } from './respond.ts'

/** @internal Recheck the current responder before indexing either a write or a read. */
export function submissionKey(allowed: { user: string, executor?: string }, signer: Responder, key: string) {
  if (!allowed || !signer?.id) return
  const authorized = signer.kind === 'user' ? signer.id === allowed.user
    : signer.kind === 'executor' && signer.delegated === true && signer.id === allowed.executor
  if (!authorized) return
  return JSON.stringify(['respond', signer.kind, signer.id, key])
}
