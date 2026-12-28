/** @internal The session fields pinned by the first open. */
export const bindingFields = Object.freeze(['attempt', 'route', 'account', 'model', 'role'] as const)
type Identity = Record<typeof bindingFields[number], string> & { effort?: string, generation?: string, funding?: string }

/** @internal Copy only the pinned fields, including optional settings on coordinated or effort-bound attempts. */
export function copyBinding({ attempt, route, account, model, role, effort, generation, funding }: Identity): Identity {
  return { attempt, route, account, model, role, ...(effort !== undefined && { effort }),
    ...(generation !== undefined && { generation }), ...(funding !== undefined && { funding }) }
}

/** @internal Match the original session identity without deciding whether access is still allowed. */
export function sameBinding(left: Identity, right: Identity) {
  return bindingFields.every(field => left[field] === right[field]) &&
    left.effort === right.effort && left.generation === right.generation && left.funding === right.funding
}

/** @internal Immutable admission inputs shared with the receipt reader. */
export type Admission = { inputHash: string, revision: string, deadlineMs: number, limitRef: string }

/** @internal Preserve the SQLite tuple order so a reader can reconcile earlier admissions. */
export function encodeAdmission({ inputHash, revision, deadlineMs, limitRef }: Admission) {
  return JSON.stringify([inputHash, revision, deadlineMs, limitRef])
}
