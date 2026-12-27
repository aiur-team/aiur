import { projectAction, type ProjectInstance, type ProjectRegistry } from './context.ts'

type Control = Extract<Parameters<typeof projectAction>[0], { key: string }>
type Target = Omit<ProjectInstance, 'generation'>
type Current = ProjectInstance & { paused: boolean, applied: string, pending: string | null }

/** One instance's local admission switch, settings references and completed operations. */
export type GenerationState = Target & {
  generation: string
  paused: boolean
  applied: string
  pending: string | null
  receipts: Map<string, { facts: string, generation: string }>
}

type Result =
  | 'ambiguous' | 'unknown-project' | 'stale' | 'denied' | 'conflict'
  | { kind: 'invalid-settings', current: Current }
  | { kind: 'applied' | 'receipt', generation: string, current: Current }

type Transaction = {
  /** Authenticated identity for the same caller as the locked registry view. */
  actor: string
  registry: ProjectRegistry
  /** Return the mutable record for exactly this host, project and instance. */
  read(target: Target): GenerationState | undefined
  /** Check immutable settings against this instance's installed options before swapping the reference. */
  validate(scope: ProjectInstance, revision: string): boolean
  /** Supply a fresh generation never previously used by this instance. */
  nextGeneration(scope: ProjectInstance): string
  /** Retire only unused reservations for the superseded generation, never uncertain or running attempts. */
  releaseUnused(scope: ProjectInstance): void
}

/** Run one synchronous decision under the host control lock. */
export interface GenerationStore {
  /** Commit state, receipts and releases together before replying. Roll back on a decision error. */
  transact(host: string, decide: (transaction: Transaction) => Result): Result
}

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function current({ host, project, instance, generation, paused, applied, pending }: GenerationState): Current {
  return { host, project, instance, generation, paused, applied, pending }
}

function accepted(transaction: Transaction, scope: ProjectInstance, revision: string) {
  try {
    return transaction.validate(scope, revision) === true
  } catch {
    // A parser from an older build can throw on an unknown option.
    return false
  }
}

/**
 * Apply one project control or recover its original receipt under the caller's current grant.
 * @param input - A keyed change with an explicit project and explicit or prebound instance.
 * @param store - Serialize against launches and controls. Outside holds belong to their own owners.
 * @returns The original operation generation alongside today's state, or a refusal.
 */
export function changeGeneration(input: Control, store: GenerationStore): Result {
  const command = { ...input }
  const { host, project, action, expectedGeneration, settingsRevision, key } = command
  if (!named(host) || !named(key) || !named(expectedGeneration) || !['pause', 'resume', 'reload'].includes(action) ||
      (action === 'reload' ? !named(settingsRevision) : settingsRevision !== undefined)) return 'denied'

  return store.transact(host, transaction => {
    const { actor, registry } = transaction
    if (!named(actor)) return 'denied'
    const facts = (instance: string) => JSON.stringify([host, project, instance, actor, action, expectedGeneration, settingsRevision])
    function read(instance: string) {
      const row = transaction.read({ host, project, instance })
      if (row?.host === host && row.project === project && row.instance === instance) return row
    }
    function lookup(row: GenerationState): Result | undefined {
      const saved = row.receipts.get(key)
      if (!saved) return
      return saved.facts === facts(row.instance)
        ? { kind: 'receipt', generation: saved.generation, current: current(row) }
        : 'conflict'
    }

    return projectAction<Result>(command, registry, scope => {
      const row = read(scope.instance)
      if (!row || row.generation !== scope.generation) return 'stale'
      const known = lookup(row)
      if (known) return known
      const previous = Object.freeze({ host, project, instance: scope.instance, generation: scope.generation })
      const valid = settingsRevision === undefined || accepted(transaction, previous, settingsRevision)
      const next = valid ? transaction.nextGeneration(previous) : undefined
      let result: Result = 'stale'
      scope.receive(row, () => {
        if (!valid && settingsRevision !== undefined) {
          row.pending = settingsRevision
          result = { kind: 'invalid-settings', current: current(row) }
          return
        }
        if (!next || !named(next) || next === previous.generation) return
        transaction.releaseUnused(previous)
        if (settingsRevision !== undefined) {
          row.applied = settingsRevision
          row.pending = null
        } else row.paused = action === 'pause'
        row.generation = next
        row.receipts.set(key, { facts: facts(scope.instance), generation: next })
        result = { kind: 'applied', generation: next, current: current(row) }
      })
      return result
    }, original => {
      const row = read(original.instance)
      return row && lookup(row)
    })
  })
}
