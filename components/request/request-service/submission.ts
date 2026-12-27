import type { Responder } from './respond.ts'

/** @internal Recheck the current responder before indexing either a write or a read. */
export function submissionKey(allowed: { user: string, executor?: string }, signer: Responder, key: string) {
  const authorized = signer.kind === 'user' ? signer.id === allowed.user
    : signer.kind === 'executor' && signer.delegated === true && signer.id === allowed.executor
  if (!authorized || !signer.id) return
  return JSON.stringify(['respond', signer.kind, signer.id, key])
}
