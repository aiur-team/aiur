import type { DatabaseSync } from 'node:sqlite'
import { read } from '../../group-tracker/src/tracker.ts'
import { sameBinding } from './identity.ts'
import type { Binding, Saved, Store } from './session.ts'

type Target = { provider: string, instance: string, project: string, nativeId: string, generation: string }

/** An authenticated run observation, including the ticket assigned at launch. Never substitute a requested model. */
export type Observation = {
  binding: Binding, session: string, provider: string, run: string, ticket: Target
  model: { family: string, release: string } | null
}

type Attribution = Pick<Observation, 'provider' | 'run' | 'model'> & {
  project: string, ticket: string, attempt: string, version: 1
}

/** Share durable attempt state and one ledger across hosts. Historical usage has its own grant after the work claim ends. */
export type UsageHost = {
  sessions: Store
  ledger: DatabaseSync
  /** Supply assignAttempt from @aiur/group-usage/events directly. The caller cannot request a correction. */
  assign(record: Attribution, db: DatabaseSync, mode: 'initial'):
    { snapshot: string, duplicate: boolean } | 'invalid' | 'unavailable'
  /** Check access to this attempt first, then to its attribution in the named project. */
  permits(attempt: string, project?: string): boolean
  /** Read the original authenticated worker record. Null means no evidence. A null model is a known reporting gap. */
  observe(attempt: string): Promise<Observation | null>
  fetchPage: Parameters<typeof read>[1]
}

type Intent = NonNullable<Saved['usageIntent']>
type Hold = 'denied' | 'unavailable' | 'mismatch' | 'newAttempt'
/** The snapshot identifies the assignment receipt. Read later measurements at their own ledger position. */
export type UsageResult = { kind: Hold } | {
  kind: 'assigned', project: string, ticket: string, observed: boolean, snapshot: string, duplicate: boolean
}
const valid = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && value.isWellFormed()

function validate(attempt: string, observation: Observation): Hold | undefined {
  const { binding, session, provider, run, model, ticket } = observation
  if (binding.attempt !== attempt || ![attempt, session, provider, run, ticket.project, ticket.provider,
    ticket.instance, ticket.nativeId, ticket.generation].every(valid)) return 'mismatch'
  if (model === null) return
  if (!model || !valid(model.family) || !valid(model.release)) return 'mismatch'
  if (model.release !== binding.model) return 'newAttempt'
}

/**
 * Record a verified Runner attempt against its original tracker incarnation. Import this entry only for ticket accounting.
 * Retry after a lost answer with the same evidence. A replacement can recover even after the ticket reopens.
 * @returns A durable BO-22 receipt, a grant refusal, an identity conflict, a required new attempt or a retryable outage.
 */
export async function linkUsage(attempt: string, host: UsageHost): Promise<UsageResult> {
  let project: string | undefined
  const allowed = () => {
    try { return host.permits(attempt, project) === true } catch { return false }
  }
  const hold = (kind: Hold): UsageResult => ({ kind: allowed() ? kind : 'denied' })
  if (!valid(attempt) || !allowed()) return { kind: 'denied' }
  try {
    const evidence = structuredClone(await host.observe(attempt))
    if (!evidence) return hold('unavailable')
    const { binding, session, provider, run, model, ticket } = evidence
    project = ticket.project
    if (!allowed()) return { kind: 'denied' }
    const invalid = validate(attempt, evidence)
    if (invalid) return hold(invalid)
    const key = JSON.stringify([provider, run, ticket.provider, ticket.instance, project, ticket.nativeId, ticket.generation])
    const observed = JSON.stringify(model && [model.family, model.release])

    // A second host may win while we wait for the tracker. Compare again inside the commit.
    function intent(first?: Intent) {
      return host.sessions.transact<Intent | Hold | undefined>(attempt, saved => {
        if (!allowed()) return { result: 'denied' }
        if (!saved || saved.session !== session || !sameBinding(saved.binding, binding)) return { result: 'mismatch' }
        const old = saved.usageIntent
        if (old) {
          if (old.key !== key || (first && old.ticket !== first.ticket)) return { result: 'mismatch' }
          if (old.model !== observed) return { result: 'newAttempt' }
          return { result: old }
        }
        if (!first) return { result: undefined }
        return { result: first, save: { ...saved, usageIntent: first } }
      })
    }

    let sealed = intent()
    if (!sealed) {
      const { generation, provider, instance, nativeId } = ticket
      if (!allowed()) return { kind: 'denied' }
      const page = await read({ provider, instance, project, nativeId, fields: [] }, request => host.fetchPage(request))
      if (page.kind !== 'ok' || page.coverage.incarnation !== 'complete') return hold('unavailable')
      if (page.generation !== generation) return hold('mismatch')
      sealed = intent({ key, ticket: JSON.stringify([page.ref, page.generation]), model: observed })
    }
    if (!sealed || typeof sealed === 'string') return hold(sealed ?? 'unavailable')
    const ledger = host.ledger, assign = host.assign
    const observedModel = model && { family: model.family, release: model.release }
    if (!allowed()) return { kind: 'denied' }
    const receipt = assign({ project, provider, run, attempt, ticket: sealed.ticket, model: observedModel, version: 1 }, ledger, 'initial')
    if (!allowed()) return { kind: 'denied' }
    if (typeof receipt === 'string') return hold(receipt === 'invalid' ? 'mismatch' : 'unavailable')
    const { snapshot, duplicate } = receipt
    if (!valid(snapshot) || typeof duplicate !== 'boolean') return hold('unavailable')
    if (!allowed()) return { kind: 'denied' }
    return { kind: 'assigned', project, ticket: sealed.ticket, observed: model !== null, snapshot, duplicate }
  } catch { return hold('unavailable') }
}
