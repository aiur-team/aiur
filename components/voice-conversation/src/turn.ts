type Owner = Readonly<{ account: string, project: string, actor: string }>

/**
 * Host-authenticated scope and current authority for this event. Use the project incarnation as project.
 * Only attest a gesture for the exact reviewed input. Service availability is required for submission.
 */
export type VerifiedActor = Owner & Readonly<{
  permitted: boolean
  origin: 'client' | 'provider' | 'passive'
  gesture?: 'confirm' | 'discard'
  serviceAvailable?: boolean
}>

/** One version of committed words. Use a resolved target ID or null while the target is ambiguous. */
export type Draft = Readonly<{
  turnId: string
  version: number
  text: string
  target: string | null
  requestId?: string
  requestRev?: number
  evidenceHash?: string
  choice?: string
}>

/** Keep one serialized state per scoped turn. Pending preserves the tuple for the Request owner. */
export type Turn = Readonly<{ owner: Owner, draft: Draft }> & (
  | { readonly phase: 'editing' | 'interrupted' | 'discarded' }
  | { readonly phase: 'pending', readonly operationId: string }
)

/** Corrections replace an exact preview with its next version, even if only the target changed. */
export type TurnEvent =
  | { kind: 'draft' | 'confirm' | 'discard', draft: Draft }
  | { kind: 'correct', from: Draft, to: Draft }
  | { kind: 'interrupt', turnId: string, version: number }

type Transition =
  | 'denied' | 'stale' | 'ambiguous' | 'offline'
  | { state: Turn, effect: 'stop' | 'preview' | 'none' }
  | { state: Extract<Turn, { phase: 'pending' }>, effect: 'submit', operationId: string }

function present(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function snapshot(input: Draft): Draft | undefined {
  if (!input) return
  const { turnId, version, text, target, requestId, requestRev, evidenceHash, choice } = input
  if (!present(turnId) || !Number.isSafeInteger(version) || version < 1 || !present(text)) return
  if (target !== null && !present(target)) return
  const words = { turnId, version, text, target }
  if ([requestId, requestRev, evidenceHash, choice].every(value => value === undefined)) {
    return Object.freeze(words)
  }
  if (!present(requestId) || !present(evidenceHash) || !present(choice) ||
      requestRev === undefined || !Number.isSafeInteger(requestRev) || requestRev < 1) return
  return Object.freeze({ ...words, requestId, requestRev, evidenceHash, choice })
}

function matches(draft: Draft, other: Draft): boolean {
  return !!other && draft.turnId === other.turnId && draft.version === other.version &&
    draft.target === other.target && draft.text === other.text && draft.choice === other.choice &&
    draft.requestId === other.requestId && draft.requestRev === other.requestRev &&
    draft.evidenceHash === other.evidenceHash
}

/**
 * Apply one authenticated event. No audio or Command is sent here.
 * @param state - Start with null. Serialize events and never reuse a turn ID within its owner scope.
 * @param actor - Fresh host evidence for this event, separate from provider or client payloads.
 * @returns Persist the returned state before acting. A refusal leaves the last state in force.
 */
export function advanceTurn(state: Turn | null, event: TurnEvent, actor: VerifiedActor): Transition {
  const { account, project, actor: id } = actor
  if (actor.permitted !== true || ![account, project, id].every(present)) return 'denied'
  const owner = Object.freeze({ account, project, actor: id })
  if (!state) {
    if (event.kind !== 'draft') return 'stale'
    const draft = snapshot(event.draft)
    if (draft?.version !== 1) return 'stale'
    return { state: Object.freeze({ owner, draft, phase: 'editing' }), effect: 'preview' }
  }

  const { phase } = state
  if (account !== state.owner.account || project !== state.owner.project || id !== state.owner.actor) return 'denied'
  const draft = snapshot(state.draft)
  if (!draft || phase === 'discarded') return 'stale'

  if (event.kind === 'interrupt') {
    if (event.turnId !== draft.turnId || event.version !== draft.version) return 'stale'
    if (phase === 'pending') {
      return { state: Object.freeze({ owner, draft, phase, operationId: state.operationId }), effect: 'stop' }
    }
    return {
      state: Object.freeze({ owner, draft, phase: 'interrupted' }),
      effect: phase === 'interrupted' ? 'none' : 'stop',
    }
  }
  if (phase === 'pending' || event.kind === 'draft') return 'stale'

  if (event.kind === 'correct') {
    if (!matches(draft, event.from)) return 'stale'
    const next = snapshot(event.to)
    if (!next || next.turnId !== draft.turnId || next.version !== draft.version + 1) return 'stale'
    return {
      state: Object.freeze({ owner, draft: next, phase: 'editing' }),
      effect: phase === 'editing' ? 'stop' : 'preview',
    }
  }

  if (!matches(draft, event.draft)) return 'stale'
  if (actor.origin !== 'client' || actor.gesture !== event.kind) return 'denied'
  if (event.kind === 'discard') {
    return {
      state: Object.freeze({ owner, draft, phase: 'discarded' }),
      effect: phase === 'editing' ? 'stop' : 'none',
    }
  }
  if (event.kind !== 'confirm' || phase !== 'editing') return 'stale'
  if (draft.target === null || !draft.requestId) return 'ambiguous'
  if (actor.serviceAvailable !== true) return 'offline'

  const operationId = JSON.stringify(['voice', account, project, id, draft.turnId, draft.version])
  return {
    state: Object.freeze({ owner, draft, phase: 'pending', operationId }),
    effect: 'submit', operationId,
  }
}
