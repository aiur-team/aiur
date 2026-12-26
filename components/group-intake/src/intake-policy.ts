import { createHash } from 'node:crypto'

/** A confirmed holder, null for a verified vacancy or unknown if the lookup failed. */
export type Claim = { holder: string, generation: string } | null | 'unknown'
/** The project, revision and claim state seen when reviewing a work item. */
export type Observed = { project: string, ref: string, revision: string, claim?: Claim }
/** Work searched for overlaps and whether the result covers the entire requested scope. */
export type Lookup<T extends Observed = Observed> = { scope: readonly string[], complete: boolean, candidates: readonly T[] }
/** The intended change to one project and the needs it should address. */
export type Proposal = {
  project: string // the only place this proposal can write
  action: 'create' | 'extend' | 'split' | 'consolidate'
  needs: readonly string[]
  target?: string
  reason?: string // why the work is distinct from a reviewed match
}
/** A reviewer’s overlap findings bound to the exact proposal and actor. */
export type Review = {
  proposalDigest: string
  actor: string
  // overlap lists the needs a reviewer found already covered by that ticket.
  lookup: Lookup<Observed & { overlap: readonly string[] }>
}
/** Evidence that the candidate, ownership, proposal or actor changed after review. */
export type Change = { ref: string, project: string, what: 'added' | 'removed' | 'revision' | 'claim' } | { what: 'proposal' | 'actor' }
/** Whether the reviewed proposal still applies or needs fresh evidence, clarification or correction. */
export type Verdict =
  // Still a preview. The tracker must enforce expectedRevision during the edit.
  | { kind: 'current', action: Proposal['action'], project: string, target?: { ref: string, expectedRevision: string, claim: Claim } }
  | { kind: 'incomplete', missing: string[] }
  | { kind: 'stale', changes: Change[] }
  | { kind: 'reasonRequired', matches: string[] }
  | { kind: 'invalid', problem: 'proposal' | 'target' }

const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const key = ({ project, ref }: { project: string, ref: string }) => JSON.stringify([project, ref])

/** Identify the reviewed proposal independently of need order. The actor and tracker state are checked separately. */
export function proposalDigest({ project, action, needs, target, reason }: Proposal) {
  return createHash('sha256').update(JSON.stringify([project, action, [...needs].sort(), target ?? null, reason ?? null])).digest('hex')
}

/**
 * Compare the proposal, actor, ticket revisions and claim generations with fresh lookup results.
 * A current preview grants no write. The tracker must still enforce the target revision during the edit.
 */
export function validateProposal({ proposal, actor, review, fresh }: {
  proposal: Proposal, actor: string, review: Review, fresh: Lookup
}): Verdict {
  const { project, action, target, reason, needs } = proposal
  if (!text(project) || !text(actor) || !needs.length || !needs.every(text) ||
      !['create', 'extend', 'split', 'consolidate'].includes(action) || (action === 'create') !== (target === undefined))
    return { kind: 'invalid', problem: 'proposal' }

  const missing = new Set<string>()
  function index<T extends Observed>(name: string, lookup: Lookup<T>) {
    if (!lookup.complete) missing.add(name + ' search')
    if (!lookup.scope.includes(project)) missing.add(name + ' scope ' + project)
    const found = new Map<string, T>()
    for (const candidate of lookup.candidates) {
      const { project, ref, revision, claim } = candidate
      // Name only the gap. The caller did not ask for this project.
      if (!text(project) || !lookup.scope.includes(project)) {
        missing.add(name + ' ticket outside scope')
        continue
      }
      if (!text(ref) || !text(revision) || found.has(key(candidate))) missing.add(name + ' ticket ' + ref)
      if (claim !== null && !(typeof claim === 'object' && text(claim.holder) && text(claim.generation))) missing.add(name + ' owner of ' + ref)
      found.set(key(candidate), candidate)
    }
    return found
  }
  const before = index('reviewed', review.lookup), now = index('current', fresh)
  for (const scope of review.lookup.scope) if (!fresh.scope.includes(scope)) missing.add('current scope ' + scope)
  if (missing.size) return { kind: 'incomplete', missing: [...missing] }

  const changes: Change[] = []
  if (proposalDigest(proposal) !== review.proposalDigest) changes.push({ what: 'proposal' })
  if (actor !== review.actor) changes.push({ what: 'actor' })
  for (const [id, { ref, project, revision, claim }] of now) {
    const old = before.get(id)
    if (!old) changes.push({ ref, project, what: 'added' })
    else {
      if (old.revision !== revision) changes.push({ ref, project, what: 'revision' })
      // The same holder can return under a later generation.
      const owner = (value?: Claim) => value && typeof value === 'object' ? JSON.stringify([value.holder, value.generation]) : ''
      if (owner(old.claim) !== owner(claim)) changes.push({ ref, project, what: 'claim' })
    }
  }
  for (const [id, { ref, project }] of before) if (!now.has(id)) changes.push({ ref, project, what: 'removed' })
  if (changes.length) return { kind: 'stale', changes }

  if (target === undefined) {
    const matches = review.lookup.candidates.filter(candidate => candidate.overlap.length).map(candidate => candidate.ref)
    return matches.length && !text(reason) ? { kind: 'reasonRequired', matches } : { kind: 'current', action, project }
  }
  // Like V0, a listed ticket that covers none of the needs is not a match.
  const id = key({ project, ref: target }), chosen = now.get(id)
  if (!chosen || !before.get(id)?.overlap.length) return { kind: 'invalid', problem: 'target' }
  return { kind: 'current', action, project, target: { ref: target, expectedRevision: chosen.revision, claim: chosen.claim! } }
}
