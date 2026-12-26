/** @internal The session fields pinned by the first open. */
export const bindingFields = Object.freeze(['attempt', 'route', 'account', 'model', 'role'] as const)
type Identity = Record<typeof bindingFields[number], string>

/** @internal Match the original session identity without deciding whether access is still allowed. */
export function sameBinding(left: Identity, right: Identity) {
  return bindingFields.every(field => left[field] === right[field])
}

/** @internal Immutable admission inputs shared with the receipt reader. */
export type Admission = { inputHash: string, revision: string, deadlineMs: number, limitRef: string }

/** @internal Preserve the SQLite tuple order so a reader can reconcile earlier admissions. */
export function encodeAdmission({ inputHash, revision, deadlineMs, limitRef }: Admission) {
  return JSON.stringify([inputHash, revision, deadlineMs, limitRef])
}
