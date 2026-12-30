import { disputes, type Ledger, type Seen } from './outcomes.ts'

type Scope = { project: string, actor: string, grant: string }
type Status = 'invalid' | 'denied' | 'unavailable' | 'changed' | 'pending' | 'conflict' | 'ready'
type Binding = { workKey: string, ticket: string, generation: string, revision: string }

/** The released step and tracker incarnation the authorized caller intends to claim. */
export type Pickup = Scope & Seen & Binding

/**
 * Authoritative facts inside the claim transaction. Bind the current authenticated worker and grant.
 * The host resolves the ticket by this project's work key. Require full current records for both owners.
 * The link must include the current confirmed needs, consumers and lifecycle, never the write reply.
 */
export type PickupFacts = Scope & {
  access: 'publish' | 'history' | 'denied' | 'unknown'
  complete: boolean
  ledger: Ledger
  link: (Binding & {
    project: string, open: boolean, complete: boolean, consumers: readonly string[], needs: readonly string[]
  }) | null
}

const text = (s: string) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

/**
 * Recheck one confirmed creator step inside the claim owner's conditional write.
 * Use current, complete Intake records and a tracker link resolved by project and work key.
 * A ready result holds only inside this transaction. Work Claims still decides who may reserve.
 * @returns A reason to wait or ready, without returning any of the creator's words.
 */
export function checkPickup(wanted: Pickup, state: PickupFacts): Status {
  const { project, actor, grant, ref, version, workKey, ticket, generation, revision } = wanted
  if (![project, actor, grant, ref, workKey, ticket, generation, revision].every(text) ||
      !Number.isSafeInteger(version) || version < 1) return 'invalid'
  if (state.access === 'unknown') return 'unavailable'
  if (state.access !== 'publish' || project !== state.project || actor !== state.actor || grant !== state.grant) return 'denied'
  if (state.complete !== true) return 'unavailable'

  const { ledger, link } = state
  const versions = ledger.outcomes.get(ref)?.versions
  const current = versions?.at(-1)
  if (!current || versions?.length !== version || current.withdrawn !== false) return 'changed'
  if (!current.released) return 'pending'
  const step = current.steps.find(s => s.workKey === workKey)
  if (!step || step.ticket !== ticket || step.why !== undefined ||
      !(step.how === 'new' || step.how === 'existing')) return 'pending'
  if (disputes(ledger, ref, step).length) return 'conflict'

  if (link?.complete !== true || !Array.isArray(link.consumers) || !Array.isArray(link.needs)) return 'unavailable'
  if (link.project !== project || link.workKey !== workKey || link.ticket !== ticket || link.generation !== generation ||
      link.revision !== revision || link.open !== true) return 'changed'
  if (!link.consumers.includes(ref) || !step.needs.length || !step.needs.every(need => link.needs.includes(need))) return 'pending'
  return 'ready'
}
