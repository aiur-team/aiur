// An offline example that joins the read policy and the quota ledger for one ticket.
// The host supplies GitHub, time, access and storage. Nothing here opens a connection.
import { classifyRead, type GhRequest } from '../src/access.ts'
import { admitCall, settleCall, type Admission, type Hints, type QuotaStore } from '../src/admission.ts'

export type Ticket = { repo: string, number: number, title: string, state: 'open' | 'closed' }
// A refusal or partial answer has no ticket, but its hints still count.
export type Reply = { ticket?: Ticket, hints: Hints }
export type Snapshot = { ticket: Ticket, validatedAtMs: number, generation: number }
type Attempt = Snapshot | { failed: string } | { cooldownUntilMs: number }

export type Host = {
  now(): number
  // Current access for this actor. visibilityRef names the GitHub host, account and grant revision.
  // generation rises when the ticket may have changed. Null means no access.
  access(actor: string, repo: string, issue: number): { visibilityRef: string, generation: number } | null
  // Leave gh out when no transport is configured. It must never retry on its own.
  gh?(request: GhRequest): Promise<Reply>
  budget: { store: QuotaStore } & Pick<Admission, 'quotaRef' | 'limits'>
  // Local evidence. It can outlive this process.
  snapshots: Map<string, Snapshot>
  // Reads now under way in this process.
  active: Map<string, { startedMs: number, attempt: Promise<Attempt> }>
}
export type Inspection = {
  repo: string, issue: number, actor: string
  // display costs nothing. refresh may share an answer. decision always needs its own.
  purpose: 'display' | 'refresh' | 'decision'
  op: string // One id for each possible call.
  maxAgeMs?: number // A caller can only tighten the refresh limit.
}
export type Inspected =
  | { kind: 'ok', ticket: Ticket, source: 'held' | 'live', validatedAtMs: number, ageMs: number, verdict?: Ticket['state'] }
  | { kind: 'deny' } | { kind: 'unavailable', reason: string } | { kind: 'cooldown', untilMs: number }

const refreshMs = 30_000, displayMs = 900_000

export async function inspectTicket(input: Inspection, host: Host): Promise<Inspected> {
  const { repo, issue, actor, purpose, op } = input
  const access = host.access(actor, repo, issue)
  const plan = classifyRead({ repo, purpose, visibilityRef: access?.visibilityRef ?? null, argv: ['api', 'repos/' + repo + '/issues/' + issue] })
  if (!access || plan.kind === 'deny') return { kind: 'deny' }
  const { visibilityRef, generation } = access
  const key = JSON.stringify([visibilityRef, repo, issue])

  // Access or the ticket can change while a read is under way, so check again for each reader.
  function deliver({ ticket, validatedAtMs, generation: read }: Snapshot, source: 'held' | 'live'): Inspected {
    const now = host.access(actor, repo, issue)
    if (now?.visibilityRef !== visibilityRef) return { kind: 'deny' }
    if (now.generation !== read) return { kind: 'unavailable', reason: 'The ticket changed during this read' }
    return { kind: 'ok', ticket, source, validatedAtMs, ageMs: host.now() - validatedAtMs, ...(purpose === 'decision' && { verdict: ticket.state }) }
  }
  function held(limitMs: number) {
    const saved = host.snapshots.get(key)
    const ageMs = saved ? host.now() - saved.validatedAtMs : -1
    return saved && saved.generation === generation && ageMs >= 0 && ageMs < limitMs ? saved : undefined
  }

  // A viewer sees held evidence with its age, or nothing. It never causes work.
  if (plan.kind === 'snapshot') {
    const saved = held(displayMs)
    return saved ? deliver(saved, 'held') : { kind: 'unavailable', reason: 'No held answer. Refresh to read GitHub' }
  }

  const limitMs = Math.min(input.maxAgeMs ?? refreshMs, refreshMs), flight = JSON.stringify([key, generation])
  const run = plan.run
  async function read(startedMs: number): Promise<Attempt> {
    if (!host.gh) return { failed: 'No GitHub transport' }
    const { store, quotaRef, limits } = host.budget
    const grant = admitCall({ quotaRef, op, actor, limits, pool: 'core', units: 1, background: false }, store)
    if (grant.kind === 'deferred') return { cooldownUntilMs: grant.untilMs }
    if (grant.kind !== 'admitted') return { failed: 'The call was not admitted: ' + grant.kind }
    const result = await run(host.gh)
    // A lost reply stays charged, because GitHub may have counted it.
    if (result.kind !== 'ok') return { failed: 'GitHub did not answer' }
    const { ticket, hints } = result.value
    settleCall({ quotaRef, op, hints }, store)
    if (!ticket || ticket.repo !== repo || ticket.number !== issue) return { failed: 'GitHub gave no complete answer for this ticket' }
    return { ticket, generation, validatedAtMs: startedMs }
  }

  let attempt: Attempt
  if (plan.kind === 'independent') attempt = await read(host.now())
  else {
    const saved = held(limitMs)
    if (saved) return deliver(saved, 'held')
    let shared = host.active.get(flight)
    if (!shared || !(host.now() - shared.startedMs < limitMs)) {
      const startedMs = host.now()
      shared = { startedMs, attempt: read(startedMs) }
      host.active.set(flight, shared)
    }
    attempt = await shared.attempt
    if (host.active.get(flight) === shared) host.active.delete(flight)
  }
  if ('failed' in attempt) return { kind: 'unavailable', reason: attempt.failed }
  if ('cooldownUntilMs' in attempt) return { kind: 'cooldown', untilMs: attempt.cooldownUntilMs }
  const answer = deliver(attempt, 'live')
  // Only a shared refresh feeds later readers, and an older read never replaces a newer one.
  const last = host.snapshots.get(key)
  if (plan.kind === 'shared' && answer.kind === 'ok' && (last?.validatedAtMs ?? 0) <= attempt.validatedAtMs)
    host.snapshots.set(key, attempt)
  return answer
}
