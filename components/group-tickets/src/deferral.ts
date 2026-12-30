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
 * An older version could also set it on a newer hold, so without a position it needs proof from the applied one.
 * `position` counts the receipts of this ticket incarnation in the order in which they were saved, from 1. Older ones have none.
 * `copied` means that its rank came from an open hold without a proven rank: an older one, one with a lost receipt, or another copy.
 * Its place in the order is known, but the rank may have returned already.
 * The order of the map means nothing, because a store can reload it by key.
 * `rebuilt` means that a hold ended while its receipt was missing. The check wrote this one from the hold, with an empty `revision`,
 * because the original request is lost. Its rank stays unclear until the owner of the record replaces it, or a new decision counts.
 * It reserves no key. A new hold with its key moves it to a free one.
 */
export type DeferralReceipt = { intent: DeferRequest, version: string, position?: number, copied?: true, ended?: Ended, rebuilt?: true }
type Ended = { atMs: number, receipt: string, restore: Priority, settled?: true }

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
/** `unclear` has the versions to compare with the queue: ended holds whose rank may have returned already, and an applied one without a receipt. */
type Checked = { status: 'checked', ended: string[], waiting: Waiting[], restore?: Restore, unclear?: string[], nextCheckAtMs?: number }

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

type Incarnation = Pick<Snapshot, 'scope' | 'ref' | 'generation'>
const sameTicket = (a: Incarnation, b: Incarnation) => a.scope === b.scope && a.ref === b.ref && a.generation === b.generation
/** The receipts of this incarnation. Those of another one never count, also if a host kept them. */
const receiptsOf = (current: DeferralJournal) => [...current.deferralReceipts.values()].filter(({ intent }) => sameTicket(intent, current))
// The largest number is no position, so the next one never overflows.
const place = ({ position }: DeferralReceipt) => time(position) && position > 0 && position < Number.MAX_SAFE_INTEGER ? position : undefined
const spare = (receipts: ReadonlyMap<string, DeferralReceipt>, key: string): string => receipts.has(key) ? spare(receipts, key + '+') : key
const highest = (receipts: readonly DeferralReceipt[]) => receipts.reduce((most, receipt) => Math.max(most, place(receipt) ?? 0), receipts.length)

/**
 * The order in which the receipts were saved, as far as it is proven. Their positions can prove it, or a link: a request names the
 * version of another receipt as the revision that it read or the hold that it renews, also through other receipts. A clock proves
 * nothing, because it can go back. `clash` means that the evidence about a relevant receipt contradicts itself, or that a version
 * on two receipts makes a link to it ambiguous. The time grows with the square of the number of receipts.
 */
function evidence(receipts: readonly DeferralReceipt[], relevant: (receipt: DeferralReceipt) => boolean) {
  const taken = new Set(receipts.map(place)), named: Map<string | undefined, DeferralReceipt[]> = Map.groupBy(receipts, ({ version }) => version)
  // The receipts without a position fill the free ones, in an order that only their links can show. A rebuilt receipt, or a position
  // above their number, means that a receipt got lost, and so does a renewal of an unknown version. Then the free ones prove nothing.
  const gap = highest(receipts) > receipts.length ||
    receipts.some(({ rebuilt, intent: { replaces } }) => rebuilt || (replaces !== undefined && !named.has(replaces)))
  const free = gap ? [] : receipts.map((_, i) => i + 1).filter(at => !taken.has(at)), [first = 0] = free, last = free.at(-1) ?? Infinity
  const placed = (a: DeferralReceipt, b: DeferralReceipt) => {
    const from = place(a), to = place(b)
    return from !== undefined ? from < (to ?? first) : to !== undefined && last < to
  }
  function linked(b: DeferralReceipt) {
    const found = new Set<DeferralReceipt>(), look = [b]
    // A version on two receipts names both, so the map order never picks one.
    for (const { intent } of look) for (const version of [intent.revision, intent.replaces]) for (const receipt of named.get(version) ?? []) {
      if (!found.has(receipt)) { found.add(receipt); look.push(receipt) }
    }
    return found
  }
  const clash = receipts.some(b => {
    const before = [...linked(b)], other = receipts.filter(a => a !== b)
    return (relevant(b) && other.some(a => place(a) !== undefined && place(a) === place(b))) ||
      ((relevant(b) || before.some(relevant)) && other.some(a => a.version === b.version)) ||
      before.some(a => (relevant(a) || relevant(b)) && (a === b || placed(b, a)))
  })
  return { clash, older: (a: DeferralReceipt, b: DeferralReceipt) => placed(a, b) || linked(b).has(a) }
}

type Returning = { restore?: Restore, unclear?: string[], settled: Ended[] }

/**
 * The rank that should still return, from the newest ended hold under the current decision. The version that the queue recorded as
 * applied settles itself and all older ones. The rank that the queue shows now settles nothing, because an automatic move can
 * reach it by chance. If the receipt of an owed hold or of the applied version is lost, or the history cannot show which version is the
 * newest and that it is newer than the applied one, return the versions to reconcile and guess nothing. Any other receipt that is
 * known to be lost only stops the free places from proving an order. A link proves only which hold was saved first. The older
 * version could apply the first of two overlapping holds, so beside an applied one, only a hold with a position and its own rank is a new one.
 * Holds under another decision do not matter.
 * This changes nothing. The caller saves `settled`.
 */
function restoring(current: DeferralJournal): Returning {
  const { applied, decision } = current.priority, receipts = receiptsOf(current)
  const relevant = ({ ended }: DeferralReceipt) => ended?.restore.decision === decision
  const mark = applied && sameTicket(applied, current) && applied.decision === decision ? applied : undefined
  const [match, ...more] = receipts.filter(({ version }) => version === mark?.version), last = match && !more.length && relevant(match) ? match : undefined
  // The queue records only a version that it read here, so without its one receipt a part of the history is lost.
  const lost = mark && !last ? [mark.version] : []
  // An older version could settle a newer rank by the order of its map. So an applied version must prove each settled one again.
  // Without one, only a position shows that this version settled it.
  const waiting = receipts.flatMap(receipt => receipt.ended && relevant(receipt) && (last || !receipt.ended.settled || !place(receipt)) ? [{ receipt, ended: receipt.ended }] : [])
  if (!waiting.length && !lost.length) return { settled: [] }
  const { clash, older } = evidence(receipts, relevant)
  const done = waiting.filter(({ receipt }) => last && (receipt === last || (!clash && older(receipt, last)))), open = waiting.filter(row => !done.includes(row))
  const settled = done.map(({ ended }) => ended)
  if (!open.length && !lost.length) return { settled }
  const newest = open.length ? open.reduce((best, row) => older(best.receipt, row.receipt) ? row : best) : undefined
  const clear = newest && !clash && !lost.length && open.every(row => !row.receipt.rebuilt && !row.ended.settled && (row === newest || older(row.receipt, newest.receipt))) &&
    (!last || (place(newest.receipt) !== undefined && !newest.receipt.copied && older(last, newest.receipt)))
  return clear ? { settled, restore: { version: newest.receipt.version, ...newest.ended.restore } }
    : { settled: [], unclear: [...new Set([...open.map(({ receipt }) => receipt.version), ...lost])] }
}

/**
 * Read the one proposal that is valid now, and change nothing. There is none while a managed hold is open, once the queue
 * recorded it, while the ticket is not known to be open, or if the order of its ended holds is unclear. Pauses and other stops do
 * not matter here. Admission checks them.
 * The queue compares a request with this in the same step in which it applies it. An older request can arrive at any time.
 */
export function currentProposal(current: DeferralJournal): Restore | undefined {
  // The input can come from a store, so a missing record counts as unknown.
  if (current.evidence?.closed === false && !current.deferrals.length) return structuredClone(restoring(current).restore)
}

const fields = ['actor', 'end', 'generation', 'key', 'reason', 'ref', 'replaces', 'reviewAtMs', 'revision', 'scope', 'step']

/**
 * Start or renew one hold with an exact end. It stops no worker that already runs.
 * @returns The version of the hold. `recovered` is the saved result of the same request, also after the hold ended.
 * `uncertain` also means that nobody can show which rank the hold must keep. Then nothing was saved, and `checkDeferrals` names the versions.
 */
export function deferTicket(request: DeferRequest, authority: DeferralAuthority): Refused | { status: 'held' | 'recovered', version: string } {
  let intent: DeferRequest
  try { intent = structuredClone(request) } catch { return withheld }
  const { key, revision, reason, reviewAtMs, end, step, replaces, actor } = intent
  if (!Object.keys(intent).every(field => fields.includes(field)) || !text(key) || !text(reason) || !time(reviewAtMs) || !endKey(end)) return withheld
  return locked(intent, 'defer', authority, (current, grant, next): Refused | { status: 'held' | 'recovered', version: string } => {
    const known = current.deferralReceipts.get(key)
    if (known && !known.rebuilt) return isDeepStrictEqual(known.intent, intent) ? { status: 'recovered', version: known.version } : withheld
    const { deferrals, priority, evidence } = current, prior = deferrals.find(({ version }) => version === replaces)
    if (revision !== current.revision || reviewAtMs <= current.atMs) return withheld
    if (step !== undefined && !evidence.steps.some(({ id }) => id === step)) return withheld
    if (replaces !== undefined && (!prior || prior.step !== step || (prior.actor !== actor && !grant.actions.includes('end')))) return withheld
    // An earlier hold on this ticket still knows the rank from before the queue moved it, also if that rank never returned.
    const open = deferrals.find(held => held.priority.decision === priority.decision), found = open ? undefined : restoring(current)
    if (found?.unclear) return { status: 'uncertain' }
    for (const ended of found?.settled ?? []) ended.settled = true
    const { rank, decision } = open?.priority ?? found?.restore ?? priority
    const hold: Deferral = { version: next, actor, reason, reviewAtMs, end, priority: { rank, decision }, ...(step !== undefined && { step }) }
    current.deferrals = [...deferrals.filter(held => held !== prior), hold]
    // An older version could save a used rank in a hold without a position, and a lost receipt cannot rule that out. A copy says so.
    const receipts = receiptsOf(current), proven = !open || receipts.some(receipt => receipt.version === open.version && place(receipt) && !receipt.copied)
    if (known) current.deferralReceipts.set(spare(current.deferralReceipts, key), known)
    current.deferralReceipts.set(key, { intent, version: next, position: highest(receipts) + 1, ...(!proven && { copied: true }) })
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
 * `unclear` replaces it if the saved history cannot show which rank still has to return. Someone must compare it with the queue.
 * `nextCheckAtMs` is there while a hold, a proposal or an unclear history is open. It counts from the first look at the ticket and is never in the past.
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
        const done = { atMs, receipt: fact.proof, restore: { rank, decision } }, own = receiptsOf(current).filter(receipt => receipt.version === version)
        for (const receipt of own) receipt.ended = done
        if (!own.length) {
          // The hold is the last evidence of its rank, so keep it when the hold goes.
          const { actor, reason, reviewAtMs, step } = hold
          const key = spare(current.deferralReceipts, 'rebuilt ' + version)
          const intent = { scope, ref, generation, actor, key, revision: '', reason, reviewAtMs, end, ...(step !== undefined && { step }) }
          current.deferralReceipts.set(key, { intent, version, ended: done, rebuilt: true })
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
    const { restore, unclear, settled } = restoring(current)
    for (const ended of settled) ended.settled = true
    return { ...result, ...(restore && { restore, nextCheckAtMs }), ...(unclear && { unclear, nextCheckAtMs }) }
  })
}
