import { admitLanding, type Admission } from './admit.ts'

// One operation, bound when the review was accepted. Reuse the same values to recover it.
export type Intent = {
  key: string, repo: string, branch: string, base: string, policyRev: string
  pr: number, head: string, generation: string // generation is the current claim on this PR
}
// key is present only if the provider can tie the entry to this operation.
export type Entry = { id: string, repo: string, branch: string, pr: number, head: string, key?: string }
export type Reply = { entry?: Entry | null, requestId?: string, refused?: string, errors?: readonly unknown[] }
export interface QueueClient {
  // Conditions the destination itself checks during the write, not in an earlier read.
  enforces: readonly string[]
  // Enqueue only. The client must never merge directly or bypass a rule.
  submit(intent: Intent): Promise<Reply>
  // An independent read of every entry for this PR. complete is false if any page is missing.
  find(intent: Intent): Promise<{ entries: readonly Entry[], complete: boolean }>
}
type State = { kind: 'sent' } | { kind: 'pending', requestId: string } | { kind: 'queued', entry: string } | { kind: 'refused', reason: string }
export type Operation = { intent: Intent, state: State }
// One durable, exclusive record per target, shared by every host. Save all of decide's changes or throw.
export interface Store {
  transact<T>(target: { repo: string, branch: string }, decide: (operations: Map<string, Operation>) => T): T
}
export type Enqueued =
  | { kind: 'queued', key: string, entry: string, head: string } // Waiting in the queue. This is no proof of landing.
  | { kind: 'pending', key: string, requestId: string }
  | { kind: 'refused' | 'blocked' | 'stale' | 'unsupported' | 'conflict' | 'unavailable', key: string, reason: string }
  | { kind: 'uncertain', key: string } // Keep the key and look again. Never submit or merge another way.

const guards = ['head', 'base', 'policyRev', 'generation', 'hold']
const fields = ['key', 'repo', 'branch', 'base', 'policyRev', 'pr', 'head', 'generation'] as const
const same = (a: Intent, b: Intent, names: readonly (keyof Intent)[] = fields) => names.every(name => a[name] === b[name])

export async function enqueueReviewed({ intent, admission }: { intent: Intent, admission: Admission }, queue: QueueClient, store: Store): Promise<Enqueued> {
  const { key, repo, branch, pr, head } = intent, target = { repo, branch }
  const stop = (kind: Extract<Enqueued, { reason: string }>['kind'], reason: string) => ({ kind, key, reason }) as const
  const show = (state: State): Enqueued => state.kind === 'queued' ? { kind: 'queued', key, entry: state.entry, head }
    : state.kind === 'sent' ? { kind: 'uncertain', key } : { ...state, key }
  if (fields.some(name => name !== 'pr' && !intent[name]?.trim())) return stop('blocked', 'Incomplete operation')

  let known: { stop: Enqueued } | { state: State } | 'send'
  try {
    known = store.transact(target, operations => {
      // Recovery comes first. A later base, policy or pause must not hide a write that may have happened.
      const saved = operations.get(key)
      if (saved) return same(saved.intent, intent) ? { state: saved.state } : { stop: stop('conflict', 'This key belongs to another revision') }
      if (guards.some(guard => !queue.enforces.includes(guard))) return { stop: stop('unsupported', 'The queue cannot enforce every condition. Observe only') }
      const plan = admitLanding(admission)
      if (plan.kind !== 'preview') return { stop: stop(plan.kind, plan.reason) }
      if (plan.path !== 'native') return { stop: stop('unsupported', 'No queue. Prepare a protected PR for human review') }
      const [member] = plan.members
      if (plan.members.length !== 1 || !same({ ...intent, repo: plan.repo, branch: plan.branch, base: plan.base, policyRev: plan.policyRev, pr: member.pr, head: member.head }, intent))
        return { stop: stop('stale', 'The admitted revision differs from this operation') }
      for (const { intent: other, state } of operations.values()) {
        if (state.kind === 'sent' || state.kind === 'pending') return { stop: stop('blocked', 'Reconcile operation ' + other.key + ' first') }
        if (same(other, intent, state.kind === 'queued' ? ['pr', 'head'] : ['pr', 'head', 'base', 'policyRev', 'generation']))
          return { stop: stop('blocked', 'Already ' + state.kind + ' by operation ' + other.key) }
      }
      operations.set(key, { intent: { ...intent }, state: { kind: 'sent' } })
      return 'send'
    })
  } catch { return stop('unavailable', 'Could not save the operation. Nothing was sent') }

  const save = (state: State): Enqueued => {
    try {
      store.transact(target, operations => { operations.set(key, { intent: { ...intent }, state }) })
      return show(state)
    } catch { return { kind: 'uncertain', key } }
  }
  const matches = (entry: Entry) => entry.id?.trim() && entry.repo === repo && entry.branch === branch && entry.pr === pr && entry.head === head
  const look = async () => {
    const found = await queue.find(intent).catch(() => null)
    if (!found || found.complete !== true) return null
    return { none: !found.entries.length, entry: found.entries.length === 1 ? found.entries[0] : undefined }
  }

  if (known !== 'send') {
    if ('stop' in known) return known.stop
    if (known.state.kind === 'queued' || known.state.kind === 'refused') return show(known.state)
    const entry = (await look())?.entry
    return entry && matches(entry) && entry.key === key ? save({ kind: 'queued', entry: entry.id }) : show(known.state)
  }

  const reply = await queue.submit(intent).catch(() => null)
  const { entry, requestId, refused, errors } = reply ?? {}
  const clean = reply && !errors?.length && !refused
  if (clean && entry && matches(entry) && (entry.key === undefined || entry.key === key)) return save({ kind: 'queued', entry: entry.id })
  if (clean && !entry && requestId?.trim()) return save({ kind: 'pending', requestId })

  // The reply is unclear, or a refusal may hide an entry. One independent read can settle it.
  const seen = await look()
  if (seen?.entry && matches(seen.entry) && (seen.entry.key === key || (seen.entry.key === undefined && seen.entry.id === entry?.id)))
    return save({ kind: 'queued', entry: seen.entry.id })
  return refused && !entry && !errors?.length && seen?.none ? save({ kind: 'refused', reason: refused }) : { kind: 'uncertain', key }
}
