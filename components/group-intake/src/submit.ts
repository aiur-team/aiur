import { isDeepStrictEqual as same } from 'node:util'
import { proposalDigest, validateProposal, type Claim, type Proposal, type Review } from './intake-policy.ts'

/** What one agent asks for. `workKey` names the wanted result in its project, not the words of the request. */
export type Submission = { project: string, actor: string, workKey: string, consumer: string, needs: readonly string[]
  /** The Command was changed after this ticket was merged. The ticket stays Done, and the change gets one linked correction. */
  corrects?: { ref: string, command: string, revision: string }
  /** This consumer filed this key before and now wants something else. `command` names the step. `seen` means that the same needs were filed before, so they cannot name the change. */
  revised?: { command: string, version: number, seen: boolean } }
/** A changed step of an outcome, for the check in the write itself. `change` is its name, to save in `applied`. A new correction has it, too, marked as the first one. */
export type Revised = { command: string, revision: string, change?: string }
/** A change that was saved on `ref`, a duplicate that was closed into this ticket. It says who may have heard, and never that this ticket has the change. */
type Inherited = { ref: string, change: string }
/** One open ticket. A change that came with a key is saved together with that key. */
export type Ticket = { project: string, ref: string, revision: string, claim: Claim, needs: readonly string[], consumers: readonly string[], applied: readonly string[], inherited?: readonly Inherited[], corrects?: string }
/** `done` is the revision at which the merged original was seen. */
type Content = Pick<Submission, 'needs' | 'consumer'> & { corrects?: NonNullable<Submission['corrects']> & { done: string } }
/**
 * Creation evidence from the tracker. Read the approved request and its exact rendered text from
 * the original keyed record. Read `body` and `revision` from the current ticket, never from the write reply.
 */
export type CreationReadback = {
  project: string, key: string, ref: string, revision: string, complete: boolean
  approved: { content: Content, body: string }
  body: string
  /** The saved changes of this ticket. Without them, no revised request can be confirmed. */
  applied?: readonly string[]
}
/** The tracker port. `group-tracker/submission` fills it. A missing optional operation means that this tracker cannot prove it. */
export type Tracker = {
  /** All open tickets of the project, or `complete: false`. `inherited` is optional, also in `resolve`. List the duplicate that is farthest away first. */
  search(project: string): Promise<{ complete: boolean, tickets: readonly Ticket[] }>
  /** The ticket that was made or extended under this key, also after it is Done. null is a certain no. Without `applied`, a finished ticket cannot confirm a revised request. */
  resolve?(project: string, key: string): Promise<{ ref: string, done?: { needs: readonly string[], applied?: readonly string[], inherited?: readonly Inherited[] } } | null | 'unknown'>
  /**
   * Required on every host if creation acknowledges a reference before the ticket body is confirmed.
   * Reserve the key conditionally before sending. Guard extensions against concurrent reservations.
   * Resolve a reserved key even after reply loss or a missing or wrong body.
   * Return null for an unreadable body. Set the port to null on capability loss.
   * Omit only when the destination saves the approved content, key and reference in one transaction.
   */
  readCreation?: ((project: string, key: string, ref: string) => Promise<CreationReadback | null>) | null
  /**
   * The owner of a ticket now, or null if it has none. It is also asked about a finished ticket whose notice can still be missing.
   * Answer null there, too, if nobody has it. After an error the outcome stays unknown.
   */
  owner(project: string, ref: string): Promise<Claim>
  /** The current owner and the revision of a merged ticket, or null if it is not Done. */
  finished?(project: string, ref: string): Promise<{ claim: Claim, revision: string } | null>
  /**
   * Make at most one ticket for a key, whatever the content is. Without this the tracker cannot create safely.
   * A correction is saved only if its original and its Command are still the ones named, read in the same step. This is true for `extend`, too.
   * `revised` is no part of the content. Save its `change` in `applied`. Without that, the request extends its own new ticket once.
   * In the step of the write, refuse it as 'stale' if the owner says that it is not current. Say 'unknown' if a correction cannot be confirmed.
   */
  create?(project: string, key: string, content: Content, revised?: Revised): Promise<{ kind: 'created' | 'exists', ref: string } | { kind: 'busy' | 'stale' | 'unknown' }>
  /** Add to a ticket only at this revision and owner. The change and the key of the request are saved in the same step. */
  extend(target: { project: string, ref: string, expectedRevision: string, claim: Claim }, change: string, content: Content, key: string, revised?: Revised): Promise<'extended' | 'stale' | 'busy' | 'unknown'>
}
/** `key` names the notice. `owned` is the ticket whose claim makes `to` its recipient, and `ref` is what the notice is about. */
export type Notice = { project: string, key: string, to: string, generation: string, owned: string, ref: string }
/** What one host brings. Nothing here is remembered between two hosts. */
export type Desk = {
  tracker: Tracker
  /** Is this still the last recorded answer of the changed Command? Without this no correction is made. */
  recorded?(project: string, change: { command: string, revision: string }): Promise<boolean>
  /** The generation of the current grant of this actor, or undefined without one. */
  grant(actor: string, project: string): number | undefined
  /** Which of the needs this ticket covers. A person or a reviewer decides, not the similarity of words. */
  covers(needs: readonly string[], ticket: Ticket): string[]
  approve(proposal: Proposal, review: Review): Promise<boolean>
  /**
   * Keep one message per key. Check the sender's grant and recipient's access at enqueue.
   * Return 'stale' for a new owner and 'unavailable' for a recipient without confirmed access.
   * 'sent' means that the notice is saved. It is no proof that anybody received it.
   * The first notice of a changed correction brings `other`, the key of the second one. A change that a closed duplicate had brings the key of its notice there.
   * `earlier` has the keys of further notices about this same change. They come only from saved changes, and the tracker decides which one this person got.
   * Pass both on to the tracker, or one person can hear twice.
   */
  tell(message: Notice & { other?: string, earlier?: readonly string[] }): Promise<'sent' | 'stale' | 'unavailable'>
  /**
   * The same for one of several notices about one change. `other` is the key of another one, and `earlier` has the rest. Decide both in the sink of `tell`, each in one transaction
   * that also reads the others. If one of them went to the same person about the same ticket, save on it that it settles this key, too, and answer
   * 'sent' without a second notice. A settled key never reaches a later holder. An open one can still reach the holder of now, once.
   * Without this entry the worker of a changed correction is not told, and the answer is 'not confirmed'.
   */
  tellOnce?(message: Notice & { other: string, earlier?: readonly string[] }): Promise<'sent' | 'stale' | 'unavailable'>
}
/** Where the request ended. `held` names what a person or a later run must settle, and nothing is sent again before that. */
export type Result = { kind: 'created' | 'extended' | 'already there', ref: string, notice?: 'sent' | 'not confirmed' } |
  { kind: 'held', key: string, why: 'no safe create' | 'outcome unknown' | 'search is not complete' | 'more than one match' | 'too many changes' | 'original is not done' | 'finished without this' | 'command is not current' | 'another request is running' } | { kind: 'not approved' | 'denied' }

class Denied extends Error {}

/** Bring one request to one ticket. Every write follows a fresh search, and an unknown create is never sent again. */
export async function submitIntake(input: Submission, desk: Desk): Promise<Result> {
  // From here on only this copy counts.
  const { project, actor, workKey, consumer, needs, corrects, ...asked } = structuredClone(input), { tracker } = desk, revised = corrects ? undefined : asked.revised
  const grant = desk.grant(actor, project), key = JSON.stringify(corrects ? [project, 'correction', corrects.ref, corrects.command, corrects.revision] : [project, workKey])
  const check = () => { if (grant === undefined || desk.grant(actor, project) !== grant) throw new Denied() }
  /** Check the grant before each step, and before anything that it found is used. */
  async function ask<T>(step: () => Promise<T>) {
    check()
    try { return await step() } finally { check() }
  }
  const held = (why: Extract<Result, { kind: 'held' }>['why']): Result => ({ kind: 'held', key, why })
  const name = (key: string) => JSON.stringify([key, consumer, [...needs].sort(), ...(asked.revised?.seen ? [asked.revised.version] : [])]), change = name(key)
  /** A new correction is saved under this name. Its worker reads it at pickup, so it is no news for them. */
  const first = JSON.stringify(['first', change])
  /** Only a revised request has it, so other callers and trackers see the calls that they know. */
  const guard: [] | [Revised] = asked.revised ? [{ command: asked.revised.command, revision: String(asked.revised.version), change: corrects ? first : change }] : []
  /** The merged ticket as it is now, or null if it is not Done. */
  const original = () => ask(async () => await tracker.finished?.(project, corrects!.ref) ?? null)
  type Saved = { applied?: readonly string[], inherited?: readonly Inherited[] }
  /** The keys of the notices about this change for the workers of the closed duplicates on which it was saved, the first one first. Whether anybody got them is for the tracker to say. */
  const origins = ({ inherited = [] }: Saved) => inherited.filter(one => one.change === change).map(one => JSON.stringify([one.ref, change]))
  /** Must the worker of this ticket hear? Not about a correction that was new on this ticket, but after a change, or if Intake wrote it to a survivor. */
  const reached = (ticket: Saved) => !!ticket.applied?.includes(change)
  /** The key of a correction leads here, but this ticket does not show the request itself. It can have come from a closed duplicate. */
  const lacks = (ticket: Saved) => !!corrects && !!asked.revised && !ticket.applied?.some(one => one === change || one === first)
  async function tellOwner(ref: string, changed: boolean, from: readonly string[] = []): Promise<{ notice?: 'sent' | 'not confirmed' }> {
    const own = JSON.stringify([ref, change])
    // A person who heard of this change on the duplicate hears nothing more. Another one does.
    if (!corrects) return tellHolder(ref, own, ref, from)
    if (!changed || !asked.revised) return tellHolder(ref, key, corrects.ref)
    // This change reached a correction that somebody may already make. One person can have both tickets and then hears once.
    // The merged ticket names a correction for good, so its worker has one duty there. After a close, the worker of the survivor has one of their own.
    // That one names every notice about this change. An older sink reads only the first name, so that is the one that this person most likely got.
    const before = JSON.stringify([corrects.ref, change]), first = await tellHolder(ref, key, corrects.ref, from.length ? [before, ...from, own] : [before])
    const second = !from.length ? await tellHolder(ref, before, ref, [key]) : await tellHolder(ref, own, ref, [...await both(ref) ? [key, before] : [before, key], ...from])
    return first.notice === 'not confirmed' ? first : { ...first, ...second }
  }
  /** Does one person have the merged ticket and this one? */
  async function both(ref: string) {
    const [worker, lead] = [await ask(() => tracker.owner(project, ref)), (await original())?.claim]
    return !!worker && !!lead && worker !== 'unknown' && lead !== 'unknown' && worker.holder === lead.holder
  }
  async function tellHolder(ref: string, key: string, owned = ref, [other, ...earlier]: readonly string[] = []) {
    // Whoever has the merged work at this moment hears about a correction, once for each change of the Command.
    for (let round = 0; round < 3; round++) {
      const claim = owned !== ref ? (await original())?.claim : await ask(() => tracker.owner(project, ref))
      // Only null says that nobody has it. An answer without a claim says nothing.
      if (claim === 'unknown' || (claim === undefined && asked.revised)) break
      if (!claim) return {}
      const { holder, generation } = claim, message = { project, key, to: holder, generation, owned, ref }, more = earlier.length ? { earlier } : {}
      // An older sink cannot say whether this person already heard of the change. It gets the first notice only.
      if (corrects && other && !desk.tellOnce && owned === ref) break
      const answer = await ask(() => (other && desk.tellOnce ? desk.tellOnce({ ...message, other, ...more }) : desk.tell({ ...message, ...(other && { other }), ...more })).catch(() => undefined))
      if (answer === 'sent') return { notice: answer }
      if (answer !== 'stale') break
    }
    return { notice: 'not confirmed' as const }
  }
  /** An older answer of the Command must not become work. What was already made for it is still found. */
  const current = async () => !corrects || await ask(async () => await desk.recorded?.(project, { command: corrects.command, revision: corrects.revision }) === true)
  const readCreation = tracker.readCreation, resolve = tracker.resolve?.bind(tracker)
  const locate = () => resolve ? ask(() => resolve(project, key)) : null
  async function confirm(ref: string, content: Content, kind: 'created' | 'already there'): Promise<Result> {
    if (!readCreation || !ref?.trim()) return held('outcome unknown')
    const row = await ask(() => readCreation.call(tracker, project, key, ref))
    if (!row || row.complete !== true || !row.revision?.trim() ||
        row.project !== project || row.key !== key || row.ref !== ref ||
        !same(row.approved?.content, content) || typeof row.body !== 'string' ||
        !row.body.trim() || row.body !== row.approved.body || (asked.revised && !row.applied) || (revised && !row.applied?.includes(change))) return held('outcome unknown')
    if (corrects && (!await current() || (await original())?.revision !== content.corrects?.done))
      return held('command is not current')
    return { kind, ref, ...(corrects && await tellOwner(ref, !!row.applied?.includes(change))) }
  }
  // A peer can reserve this key during search or approval. Do not extend its unverified ticket.
  async function appeared(content: Content) {
    const found = await locate()
    if (found === 'unknown') return held('outcome unknown')
    if (found) return confirm(found.ref, content, 'already there')
  }
  /** A ticket with the same work key is about the same result, so it covers these needs by definition, and no other one counts. */
  async function look(made?: string) {
    const { complete, tickets } = await ask(() => tracker.search(project))
    return { scope: [project], complete, candidates: tickets.map(ticket => ({ ...ticket, overlap: (made ? ticket.ref === made : corrects && ticket.corrects === corrects.ref) ? [...needs] : made || corrects ? [] : desk.covers(needs, ticket) })) }
  }
  try {
    if ('readCreation' in tracker && (!resolve || typeof readCreation !== 'function')) return held('no safe create')
    for (let round = 0; round < 3; round++) {
      const merged = corrects && await original()
      if (corrects && !merged) return held('original is not done')
      if (corrects && asked.revised) {
        // Read after the revision that the write compares. The original can have been opened, changed and merged again.
        const plain = JSON.stringify([project, workKey]), kept = resolve ? await ask(() => resolve(project, plain)) : null
        if (!kept || kept === 'unknown' || !kept.done?.applied) return held('outcome unknown')
        if (kept.ref === corrects.ref && kept.done.applied.includes(name(plain))) return { kind: 'already there', ref: kept.ref }
      }
      const content: Content = { needs, consumer, ...(corrects && merged && { corrects: { ...corrects, done: merged.revision } }) }
      // The key finds a ticket that an earlier host made, also when the search does not list it yet.
      const made = await locate()
      if (made === 'unknown') return held('outcome unknown')
      if (made && readCreation) return await confirm(made.ref, content, 'already there')
      // The work of this request is already merged. New needs are not in it.
      if (made?.done && !needs.every(need => made.done!.needs.includes(need))) return held('finished without this')
      if (made?.done && revised && !made.done.applied) return held('outcome unknown')
      if (made?.done && revised && !made.done.applied!.includes(change)) return held('finished without this')
      // A correction counts only if the finished ticket shows it itself. Its key, needs and consumer can come from a duplicate.
      if (made?.done && corrects && asked.revised && !made.done.applied) return held('outcome unknown')
      if (made?.done && lacks(made.done)) return held('finished without this')
      // The change is saved, but the notice can have been lost before the merge. Its key is the same one, so a saved notice is never repeated.
      if (made?.done) return { kind: 'already there', ref: made.ref, ...((corrects || revised) && await tellOwner(made.ref, reached(made.done), origins(made.done))) }
      const lookup = await look(made?.ref), matches = lookup.candidates.filter(ticket => ticket.overlap.length)
      if (!lookup.complete || (made && !matches.some(ticket => ticket.ref === made.ref))) return held('search is not complete')
      if (matches.length > 1) return held('more than one match')
      const [match] = matches
      if (match && readCreation) {
        const prior = await appeared(content)
        if (prior) return prior
      }
      // Without its own key on the ticket, this request would make a second one after the merge. Then it extends, which saves the key.
      if (match && ((made && !revised && !lacks(match)) || match.applied.includes(change)) && match.consumers.includes(consumer) && desk.covers(needs, match).length === needs.length) {
        // The first host can be gone before it told the owner. The sink knows the key.
        return { kind: 'already there', ref: match.ref, ...((corrects || match.applied.includes(change)) && await tellOwner(match.ref, reached(match), origins(match))) }
      }
      if (!match && !tracker.create) return held('no safe create')
      if (!await current()) return held('command is not current')
      const proposal: Proposal = { project, action: match ? 'extend' : 'create', needs, ...(match && { target: match.ref }) }
      const review: Review = { proposalDigest: proposalDigest(proposal), actor, lookup }
      if (await ask(() => desk.approve(structuredClone(proposal), structuredClone(review))) !== true) return { kind: 'not approved' }
      const verdict = validateProposal({ proposal, actor, review, fresh: await look(made?.ref) })
      if (verdict.kind === 'incomplete') return held('search is not complete')
      // Something changed since the yes. Start again and ask again.
      if (verdict.kind !== 'current') continue
      if (!await current()) return held('command is not current')
      if (readCreation) {
        const prior = await appeared(content)
        if (prior) return prior
      }
      if (!verdict.target) {
        const answer = await ask(() => tracker.create!(project, key, structuredClone(content), ...guard).catch(() => undefined))
        if (readCreation && (!answer || answer.kind === 'created' || answer.kind === 'exists')) {
          const found = await locate()
          if (!found || found === 'unknown' || (answer && found.ref !== answer.ref)) return held('outcome unknown')
          return await confirm(found.ref, content, answer?.kind === 'created' ? 'created' : 'already there')
        }
        if (answer?.kind === 'created') return { kind: 'created', ref: answer.ref, ...(corrects && await tellOwner(answer.ref, false)) }
        if (answer?.kind === 'busy') return held('another request is running')
        if (answer?.kind === 'unknown') return held('outcome unknown')
        // It exists already, or the Command or the original changed. Look again.
        if (answer) continue
        // The reply is lost. The tracker can say what happened to this key. A second create is never the way to find out.
        const found = await locate()
        if (!found || found === 'unknown') return held('outcome unknown')
        continue
      }
      const { ref, expectedRevision, claim } = verdict.target
      const answer = await ask(() => tracker.extend({ project, ref, expectedRevision, claim }, change, content, key, ...guard).catch(() => undefined))
      if (answer === 'extended') return { kind: 'extended', ref, ...await tellOwner(ref, true, match && origins(match)) }
      if (answer === 'busy') return held('another request is running')
      if (answer === 'unknown') return held('outcome unknown')
    }
    return held('too many changes')
  } catch (error) {
    if (error instanceof Denied) return { kind: 'denied' }
    // A failed read says nothing about the ticket.
    return held('outcome unknown')
  }
}

/** One thing that a survivor must keep: free context, such as a decision, with a stable key, or a typed field of the ticket. */
export type Row = { kind: 'context', key: string, text: string } | { kind: 'need' | 'consumer' | 'corrects', text: string }
/** The context of one ticket at one revision. `survivor` is the ticket that took over when this one was closed as a duplicate. */
export type Page = { revision: string, state: 'open' | 'closed', claim: Claim, rows: readonly Row[], survivor?: string }
/** What a person or a reviewer approved: exactly these revisions, and this owner of the survivor. The source must have no owner. */
export type Transfer = { source: { ref: string, revision: string }, survivor: { ref: string, revision: string, claim: Claim } }
type TransferStop = 'source changed' | 'source is owned' | 'survivor changed' | 'conflict'
/** Access to two tickets of one project for a confirmed duplicate. */
export type Shelf = {
  read(ref: string): Promise<Page>
  /**
   * Keep one row of the source in the survivor, once for each kind and key. In the same step, both tickets must be as approved.
   * Check for conflicting rows across both tickets before each copy. Require an idle, unclaimed source.
   * The only other change that a survivor may have is a row that this same transfer copied before.
   */
  copy(transfer: Transfer, row: Row): Promise<'saved' | TransferStop>
  /** Close the source under the same condition, in one step. */
  close(transfer: Transfer): Promise<'closed' | TransferStop>
}

/** Carry out one approved transfer, or go on with it. A ticket that changed in another way needs a new approval. The source stays open until the survivor was read back with every row. */
export async function transferContext(approved: Transfer, shelf: Shelf): Promise<'closed' | TransferStop | 'interrupted' | 'survivor is closed' | 'closed for another reason'> {
  const transfer = structuredClone(approved), source = transfer.source.ref, survivor = transfer.survivor.ref
  if (source === survivor) return 'conflict'
  try {
    const from = await shelf.read(source), before = await shelf.read(survivor)
    // A closed source alone proves no transfer. It can be merged, or its context can be in another ticket.
    if (from.state === 'closed') return from.survivor === survivor ? 'closed' : 'closed for another reason'
    if (before.state === 'closed') return 'survivor is closed'
    const has = (page: Page, row: Row) => page.rows.some(other => same(other, row))
    for (const row of from.rows) {
      const answer = has(before, row) ? 'saved' : await shelf.copy(transfer, row)
      if (answer !== 'saved') return answer
    }
    const after = await shelf.read(survivor)
    if (after.state === 'closed') return 'survivor is closed'
    // Another text under the same key was there first. A person decides which one is right.
    if (!from.rows.every(row => has(after, row))) return 'conflict'
    return await shelf.close(transfer)
  } catch {
    return 'interrupted'
  }
}
