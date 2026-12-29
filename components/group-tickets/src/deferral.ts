import { isDeepStrictEqual } from 'node:util'
import { endKey, type Deferral, type DeferralEnd, type Snapshot } from './decide.ts'

type Target = Pick<Snapshot, 'scope' | 'ref' | 'generation'> & { actor: string }
type Priority = Deferral['priority']

/**
 * Hold one ticket, or one of its steps, until an exact end. `replaces` renews that version of a hold on the same scope.
 * Reuse the key for an exact retry. There is no hold without an end. A person's pause is a control of `reconcileTicket`.
 */
export type DeferRequest = Target & {
  key: string, revision: string, reason: string, reviewAtMs: number, end: DeferralEnd, step?: string, replaces?: string
}

/**
 * The stored request, the version that it created and, later, what ended this version and the rank that it had saved.
 * `settled` means that the queue recorded this version or a newer one as applied, so its rank is never proposed or saved again.
 */
export type DeferralReceipt = {
  intent: DeferRequest, version: string, ended?: { atMs: number, receipt: string, restore: Priority, settled?: true }
}

/** The queue's own record of the last proposal that it applied to this ticket. Only the queue writes it. */
export type AppliedRestore = Pick<Snapshot, 'scope' | 'ref' | 'generation'> & { version: string, decision: string }

/**
 * The locked record of one ticket incarnation, like `TicketJournal`. Keep one per scope, ref and generation, with its holds and
 * receipts, across restarts. A ticket that opens again gets a new generation and a new record. `priority` is read from the queue, which alone owns the order:
 * the current rank and the last decision about it. A person or a policy that sets a rank also gives it a new decision.
 * An automatic move keeps the old one. `applied` is a copy of the queue's record. Without it, the rank is proposed again at every
 * check, also if the ticket has it already.
 */
export type DeferralJournal = Omit<Snapshot, 'deferrals'> & {
  deferrals: readonly Deferral[], deferralReceipts: Map<string, DeferralReceipt>, priority: Priority & { applied?: AppliedRestore }
}

/** `defer` creates and renews holds. `end` clears a hold whose end was proven, and renews the hold of another person. */
type Grant = Target & { actions: readonly ('defer' | 'end')[], expiresAtMs: number }

/** Serialize the ticket record and the authenticated grant, with the rank as the queue shows it now. Sample atMs under the lock. */
export interface DeferralAuthority {
  /**
   * Apply once synchronously. Save the record, then return that decision. Give a never-used revision, or null if unsupported.
   * If the decision is `checked`, save its `nextCheckAtMs` in the same step. Later it could replace the first check of a new hold.
   */
  transact<T>(target: Target, apply: (current: DeferralJournal, grant: Grant | null, nextRevision: string | null) => T): T
}

/** How a check reads facts. An event and a catch-up use the same check, so an event itself proves nothing. */
export type DeferralSources = {
  /**
   * Ask the owner of releases, landings or answers whether this exact end has happened, also if something newer followed.
   * Return the owner's record with its receipt, or null for "not yet". Throw if it cannot be read, and enforce a timeout.
   * An answer counts only if its owner recorded it from an authorized person.
   */
  observe(end: DeferralEnd): Promise<{ end: DeferralEnd, receipt: string } | null>
  /** The longest time between two checks, five minutes by default. */
  catchUpMs?: number
}

type Refused = { status: 'withheld' | 'uncertain' }
type Waiting = { version: string, state: 'not yet' | 'unknown' }
/** A proposal for the queue. The version belongs to one ticket and generation. */
export type Restore = Priority & { version: string }
type Checked = { status: 'checked', ended: string[], waiting: Waiting[], restore?: Restore, nextCheckAtMs?: number }

const withheld = { status: 'withheld' } as const
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Decide once under the lock. Only a reply that equals this decision confirms that it was saved. */
function locked<T extends { status: string }>(input: Target, action: Grant['actions'][number], authority: DeferralAuthority,
  decide: (current: DeferralJournal, grant: Grant, next: string) => T): T | Refused {
  const { scope, ref, generation, actor } = input, target = { scope, ref, generation, actor }
  if (!Object.values(target).every(text)) return withheld
  let expected: T | Refused | undefined, calls = 0
  function apply(current: DeferralJournal, grant: Grant | null, next: string | null): T | Refused {
    if (calls++) throw Error('decided twice')
    const same = (found: Omit<Target, 'actor'>) => found.scope === scope && found.ref === ref && found.generation === generation
    const { atMs, revision, priority } = current
    const allowed = grant && same(current) && same(grant) && grant.actor === actor &&
      Array.isArray(grant.actions) && grant.actions.includes(action) &&
      time(atMs) && time(grant.expiresAtMs) && atMs < grant.expiresAtMs
    const readable = current.evidence.closed === false && text(revision) && time(priority?.rank) && text(priority.decision)
    // A used version could make an old request or fact fit a newer hold.
    const used = [revision, ...current.deferrals.map(({ version }) => version),
      ...[...current.deferralReceipts.values()].flatMap(({ version, intent }) => [version, intent.revision])]
    const answer = allowed && readable && text(next) && !used.includes(next) ? decide(current, grant, next) : withheld
    expected = structuredClone(answer)
    return answer
  }
  try {
    const reply = authority.transact(target, apply)
    calls++
    return expected && isDeepStrictEqual(reply, expected) ? expected : { status: 'uncertain' }
  } catch {
    calls++
    return { status: 'uncertain' }
  }
}

/**
 * The rank that should still return, from the newest ended hold under the current decision. First settle everything up to the
 * version that the queue recorded as applied. The rank that the queue shows now settles nothing, because an automatic move can
 * reach it by chance. Receipts of another generation never count, also if a host kept them.
 */
function restoring({ scope, ref, generation, deferralReceipts, priority }: DeferralJournal): Restore | undefined {
  const { applied, decision } = priority
  const past = [...deferralReceipts.values()].flatMap(({ version, intent, ended }) =>
    ended && intent.scope === scope && intent.ref === ref && intent.generation === generation ? [{ version, ended }] : [])
  const settle = (last: number) => { for (const { ended } of past.slice(0, last + 1)) ended.settled = true }
  if (applied?.scope === scope && applied.ref === ref && applied.generation === generation) {
    settle(past.findLastIndex(({ version, ended }) => version === applied.version && ended.restore.decision === applied.decision))
  }
  const last = past.findLastIndex(({ ended }) => !ended.settled && ended.restore.decision === decision)
  if (last < 0) return
  const { version, ended: { restore } } = past[last]
  return { version, ...restore }
}

/**
 * Read the one proposal that is valid now, and change nothing. There is none while a managed hold is open, once the queue
 * recorded it, or unless the ticket is known to be open. Pauses and other stops do not matter here. Admission checks them.
 * The queue compares a request with this in the same step in which it applies it. An older request can arrive at any time.
 */
export function currentProposal(current: DeferralJournal): Restore | undefined {
  // The input can come from a store, so a missing record counts as unknown.
  if (current.evidence?.closed === false && !current.deferrals.length) return restoring({ ...current, deferralReceipts: structuredClone(current.deferralReceipts) })
}

const fields = ['actor', 'end', 'generation', 'key', 'reason', 'ref', 'replaces', 'reviewAtMs', 'revision', 'scope', 'step']

/**
 * Start or renew one hold with an exact end. It stops no worker that already runs.
 * @returns The version of the hold. `recovered` is the saved result of the same request, also after the hold ended.
 */
export function deferTicket(request: DeferRequest, authority: DeferralAuthority): Refused | { status: 'held' | 'recovered', version: string } {
  let intent: DeferRequest
  try { intent = structuredClone(request) } catch { return withheld }
  const { key, revision, reason, reviewAtMs, end, step, replaces, actor } = intent
  if (!Object.keys(intent).every(field => fields.includes(field)) || !text(key) || !text(reason) || !time(reviewAtMs) || !endKey(end)) return withheld
  return locked(intent, 'defer', authority, (current, grant, next) => {
    const known = current.deferralReceipts.get(key)
    if (known) return isDeepStrictEqual(known.intent, intent) ? { status: 'recovered', version: known.version } : withheld
    const { deferrals, priority, evidence } = current, prior = deferrals.find(({ version }) => version === replaces)
    if (revision !== current.revision || reviewAtMs <= current.atMs) return withheld
    if (step !== undefined && !evidence.steps.some(({ id }) => id === step)) return withheld
    if (replaces !== undefined && (!prior || prior.step !== step || (prior.actor !== actor && !grant.actions.includes('end')))) return withheld
    // An earlier hold on this ticket still knows the rank from before the queue moved it, also if that rank never returned.
    const saved = deferrals.find(held => held.priority.decision === priority.decision)?.priority ?? restoring(current) ?? priority
    const { rank, decision } = saved
    const hold: Deferral = { version: next, actor, reason, reviewAtMs, end, priority: { rank, decision }, ...(step !== undefined && { step }) }
    current.deferrals = [...deferrals.filter(held => held !== prior), hold]
    current.deferralReceipts.set(key, { intent, version: next })
    current.revision = next
    return { status: 'held', version: next }
  })
}

/**
 * Look up the end of every hold on a ticket and clear only the versions whose exact end was proven.
 * Call it after an event, after a restart and at `nextCheckAtMs`. A repeated call changes nothing. It never starts a worker.
 * @returns The ended versions. `restore` proposes the rank for the queue once no hold is left, until `priority` shows its version
 * as `applied` or a newer decision, also if the ticket already has this rank. A proposal is no delivery. The queue applies it only
 * while `currentProposal` equals it.
 * `nextCheckAtMs` is there while a hold or a proposal is open. It counts from the first look at the ticket and is never in the past.
 * After `uncertain` or `withheld`, check again within the same interval.
 */
export async function checkDeferrals(ticket: Target, sources: DeferralSources, authority: DeferralAuthority): Promise<Checked | Refused> {
  const { observe, catchUpMs = 300_000 } = sources
  if (!time(catchUpMs) || catchUpMs === 0) return withheld
  // The caller can change its object during the lookup, so both locks use this copy.
  const { scope, ref, generation, actor } = ticket, target = { scope, ref, generation, actor }
  const read = locked(target, 'end', authority, ({ atMs, deferrals }) => ({ status: 'read', atMs, held: deferrals.map(({ version, end }) => ({ version, end })) }))
  if (!('held' in read)) return read
  const facts = new Map<string, { wanted: string, proof?: string }>()
  await Promise.all(read.held.map(async ({ version, end }) => {
    const wanted = endKey(end)
    if (!wanted || end.kind === 'date') return
    try {
      const found = await observe.call(sources, structuredClone(end))
      if (!found) facts.set(version, { wanted })
      else if (endKey(found.end) === wanted && text(found.receipt)) facts.set(version, { wanted, proof: found.receipt })
    } catch { /* No fact. The hold stays and shows as unknown. */ }
  }))
  return locked(target, 'end', authority, (current, _, next): Checked => {
    const { atMs, deferrals } = current, ended: Deferral[] = [], waiting: Waiting[] = []
    // A slow lookup must not stretch the interval, also if the clock went back.
    let nextCheckAtMs = Math.max(atMs, Math.min(Number.MAX_SAFE_INTEGER, Math.min(read.atMs, atMs) + catchUpMs))
    for (const hold of deferrals) {
      const { version, end, priority: { rank, decision } } = hold, wanted = endKey(end)
      const date = wanted && end.kind === 'date' ? end.atMs : undefined, seen = facts.get(version)
      // A fact counts only for the version and the end that it was looked up for. A date needs no lookup, so a version that
      // replaced the hold in the meantime ends here too if its own date is over.
      const fact = date === undefined ? (seen?.wanted === wanted ? seen : undefined) : date <= atMs ? { proof: 'date' } : {}
      if (fact?.proof) {
        ended.push(hold)
        for (const receipt of current.deferralReceipts.values()) if (receipt.version === version) {
          receipt.ended = { atMs, receipt: fact.proof, restore: { rank, decision } }
        }
      } else waiting.push({ version, state: fact ? 'not yet' : 'unknown' })
      if (date !== undefined && date > atMs) nextCheckAtMs = Math.min(nextCheckAtMs, date)
    }
    const result: Checked = { status: 'checked', ended: ended.map(({ version }) => version), waiting }
    if (ended.length) {
      current.deferrals = deferrals.filter(hold => !ended.includes(hold))
      current.revision = next
    }
    if (waiting.length) return { ...result, nextCheckAtMs }
    const restore = restoring(current)
    return restore ? { ...result, restore, nextCheckAtMs } : result
  })
}
