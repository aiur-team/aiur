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

/** The stored request, the version that it created and, later, what ended this version and which rank should return with it. */
export type DeferralReceipt = {
  intent: DeferRequest, version: string, ended?: { atMs: number, receipt: string, restore?: Priority }
}

/**
 * The locked ticket record. Keep the receipts across restarts. `priority` is read from the queue, which alone owns the order:
 * the current rank and the last decision about it. A person or a policy that sets a rank also gives it a new decision.
 * An automatic move keeps the old one.
 */
export type DeferralJournal = Omit<Snapshot, 'deferrals'> & {
  deferrals: readonly Deferral[], deferralReceipts: Map<string, DeferralReceipt>, priority: Priority
}

/** `defer` creates and renews holds. `end` clears a hold whose end was proven, and renews the hold of another person. */
type Grant = Target & { actions: readonly ('defer' | 'end')[], expiresAtMs: number }

/** Serialize the ticket record and the authenticated grant, with the rank as the queue shows it now. Sample atMs under the lock. */
export interface DeferralAuthority {
  /** Apply once synchronously. Save the record, then return that decision. Give a never-used revision, or null if unsupported. */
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
type Restore = Priority & { version: string }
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
    const allowed = grant && same(current) && same(grant) && grant.actor === actor && grant.actions.includes(action) &&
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

/** The rank that should return after the last hold, if nobody decided on the rank since then. The newest receipt has it. */
function restoring({ deferralReceipts, priority }: DeferralJournal): Restore | undefined {
  const last = [...deferralReceipts.values()].findLast(({ ended }) => ended?.restore?.decision === priority.decision)
  return last && { version: last.version, ...last.ended!.restore! }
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
 * @returns The ended versions. `restore` proposes the rank for the queue once no hold is left, until `priority` shows this rank
 * or a newer decision. Use its version as the key of the queue change, so that a repeated proposal moves the ticket only once.
 * Without `nextCheckAtMs` no hold is left.
 * After `uncertain` or `withheld`, check again within the same interval.
 */
export async function checkDeferrals(ticket: Target, { observe, catchUpMs = 300_000 }: DeferralSources, authority: DeferralAuthority): Promise<Checked | Refused> {
  if (!time(catchUpMs) || catchUpMs === 0) return withheld
  const read = locked(ticket, 'end', authority, ({ deferrals }) => ({ status: 'read', held: deferrals.map(({ version, end }) => ({ version, end })) }))
  if (!('held' in read)) return read
  const facts = new Map<string, { proof?: string }>()
  await Promise.all(read.held.map(async ({ version, end }) => {
    const wanted = endKey(end)
    if (!wanted || end.kind === 'date') return
    try {
      const found = await observe(structuredClone(end))
      if (!found) facts.set(version, {})
      else if (endKey(found.end) === wanted && text(found.receipt)) facts.set(version, { proof: found.receipt })
    } catch { /* No fact. The hold stays and shows as unknown. */ }
  }))
  return locked(ticket, 'end', authority, (current, _, next): Checked => {
    const { atMs, deferrals, priority } = current, ended: Deferral[] = [], waiting: Waiting[] = []
    let nextCheckAtMs = atMs + catchUpMs
    for (const hold of deferrals) {
      const { version, end } = hold, date = endKey(end) && end.kind === 'date' ? end.atMs : undefined
      // The facts are kept by version, so a fact for an older version never ends a renewed hold.
      const fact = date === undefined ? facts.get(version) : date <= atMs ? { proof: 'date' } : {}
      if (fact?.proof) {
        ended.push(hold)
        for (const receipt of current.deferralReceipts.values()) if (receipt.version === version) receipt.ended = { atMs, receipt: fact.proof }
      } else waiting.push({ version, state: fact ? 'not yet' : 'unknown' })
      if (date !== undefined && date > atMs) nextCheckAtMs = Math.min(nextCheckAtMs, date)
    }
    const result: Checked = { status: 'checked', ended: ended.map(({ version }) => version), waiting }
    if (ended.length) {
      current.deferrals = deferrals.filter(hold => !ended.includes(hold))
      current.revision = next
    }
    if (waiting.length) return { ...result, nextCheckAtMs }
    const last = ended.find(hold => hold.priority.decision === priority.decision)
    for (const { version, ended: end } of current.deferralReceipts.values()) if (end && last?.version === version) end.restore = { ...last.priority }
    const restore = restoring(current)
    return restore && restore.rank !== priority.rank ? { ...result, restore } : result
  })
}
