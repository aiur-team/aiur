import { isDeepStrictEqual as same } from 'node:util'
import { proposalDigest, validateProposal, type Claim, type Proposal, type Review } from '../src/intake-policy.ts'

/** What one agent asks for. `workKey` names the wanted result in its project, not the words of the request. */
export type Submission = { project: string, actor: string, workKey: string, consumer: string, needs: readonly string[]
  /** The Command was changed after this ticket was merged. The ticket stays Done, and the change gets one linked correction. */
  corrects?: { ref: string, command: string, revision: string } }
/** One open ticket. A change that came with a key is saved together with that key. */
export type Ticket = { project: string, ref: string, revision: string, claim: Claim, needs: readonly string[], consumers: readonly string[], applied: readonly string[], corrects?: string }
type Content = Pick<Submission, 'needs' | 'consumer'> & { corrects?: string }
export type Tracker = {
  /** All open tickets of the project, or `complete: false`. */
  search(project: string): Promise<{ complete: boolean, tickets: readonly Ticket[] }>
  /** The ticket that was made or extended under this key, also after it is Done. null is a certain no. */
  resolve?(project: string, key: string): Promise<{ ref: string, done?: { needs: readonly string[] } } | null | 'unknown'>
  /** The current owner of a merged ticket, or null if it is not Done. */
  finished?(project: string, ref: string): Promise<{ claim: Claim } | null>
  /** Make at most one ticket for a key, whatever the content is. Without this the tracker cannot create safely. */
  create?(project: string, key: string, content: Content): Promise<{ kind: 'created' | 'exists', ref: string }>
  /** Add to a ticket only at this revision and owner. The change and the key of the request are saved in the same step. */
  extend(target: { project: string, ref: string, expectedRevision: string, claim: Claim }, change: string, content: Content, key: string): Promise<'extended' | 'stale'>
}
export type Desk = {
  tracker: Tracker
  /** The generation of the current grant of this actor, or undefined without one. */
  grant(actor: string, project: string): number | undefined
  /** Which of the needs this ticket covers. A person or a reviewer decides, not the similarity of words. */
  covers(needs: readonly string[], ticket: Ticket): string[]
  approve(proposal: Proposal, review: Review): Promise<boolean>
  /** Keeps one message for each key. */
  tell(message: { key: string, to: string, ref: string }): Promise<void>
}
export type Result = { kind: 'created' | 'extended' | 'already there', ref: string, notice?: 'sent' | 'not confirmed' } |
  { kind: 'held', key: string, why: 'no safe create' | 'outcome unknown' | 'search is not complete' | 'more than one match' | 'too many changes' | 'original is not done' | 'finished without this' } | { kind: 'not approved' | 'denied' }

class Denied extends Error {}

/** Bring one request to one ticket. Every write follows a fresh search, and an unknown create is never sent again. */
export async function submitIntake(input: Submission, desk: Desk): Promise<Result> {
  // From here on only this copy counts.
  const { project, actor, workKey, consumer, needs, corrects } = structuredClone(input), { tracker } = desk
  const grant = desk.grant(actor, project), key = JSON.stringify(corrects ? [project, 'correction', corrects.ref, corrects.command, corrects.revision] : [project, workKey])
  const check = () => { if (grant === undefined || desk.grant(actor, project) !== grant) throw new Denied() }
  /** Check the grant before each step, and before anything that it found is used. */
  async function ask<T>(step: () => Promise<T>) {
    check()
    try { return await step() } finally { check() }
  }
  const held = (why: Extract<Result, { kind: 'held' }>['why']): Result => ({ kind: 'held', key, why })
  const change = JSON.stringify([key, consumer, [...needs].sort()]), content = { needs, consumer, ...(corrects && { corrects: corrects.ref }) }
  /** The merged ticket as it is now, or null if it is not Done. */
  const original = () => ask(async () => await tracker.finished?.(project, corrects!.ref) ?? null)
  async function tellOwner(ref: string, own: Claim) {
    // Whoever has the merged work at this moment hears about a correction, once for each change of the Command.
    const claim = corrects ? (await original())?.claim : own
    if (!claim || claim === 'unknown') return {}
    const { holder } = claim
    return { notice: await ask(() => desk.tell({ key: corrects ? key : JSON.stringify([ref, change]), to: holder, ref }).then(() => 'sent' as const, () => 'not confirmed' as const)) }
  }
  /** A ticket with the same work key is about the same result, so it covers these needs by definition. */
  async function look(made?: string) {
    const { complete, tickets } = await ask(() => tracker.search(project))
    return { scope: [project], complete, candidates: tickets.map(ticket => ({ ...ticket, overlap: ticket.ref === made || (corrects && ticket.corrects === corrects.ref) ? [...needs] : corrects ? [] : desk.covers(needs, ticket) })) }
  }
  try {
    if (corrects) {
      if (!await original()) return held('original is not done')
    }
    for (let round = 0; round < 3; round++) {
      // The key finds a ticket that an earlier host made, also when the search does not list it yet.
      const made = tracker.resolve ? await ask(() => tracker.resolve!(project, key)) : null
      if (made === 'unknown') return held('outcome unknown')
      // The work of this request is already merged. New needs are not in it.
      if (made?.done && !needs.every(need => made.done!.needs.includes(need))) return held('finished without this')
      if (made?.done) return { kind: 'already there', ref: made.ref, ...await tellOwner(made.ref, null) }
      const lookup = await look(made?.ref), matches = lookup.candidates.filter(ticket => ticket.overlap.length)
      if (!lookup.complete || (made && !matches.some(ticket => ticket.ref === made.ref))) return held('search is not complete')
      if (matches.length > 1) return held('more than one match')
      const [match] = matches
      // Without its own key on the ticket, this request would make a second one after the merge. Then it extends, which saves the key.
      if (match && (made || match.applied.includes(change)) && match.consumers.includes(consumer) && desk.covers(needs, match).length === needs.length) {
        // The first host can be gone before it told the owner. The sink knows the key.
        return { kind: 'already there', ref: match.ref, ...((corrects || match.applied.includes(change)) && await tellOwner(match.ref, match.claim)) }
      }
      if (!match && !tracker.create) return held('no safe create')
      const proposal: Proposal = { project, action: match ? 'extend' : 'create', needs, ...(match && { target: match.ref }) }
      const review: Review = { proposalDigest: proposalDigest(proposal), actor, lookup }
      if (await ask(() => desk.approve(structuredClone(proposal), structuredClone(review))) !== true) return { kind: 'not approved' }
      const verdict = validateProposal({ proposal, actor, review, fresh: await look(made?.ref) })
      if (verdict.kind === 'incomplete') return held('search is not complete')
      // Something changed since the yes. Start again and ask again.
      if (verdict.kind !== 'current') continue
      if (!verdict.target) {
        const answer = await ask(() => tracker.create!(project, key, content).catch(() => undefined))
        if (answer?.kind === 'created') return { kind: 'created', ref: answer.ref, ...await tellOwner(answer.ref, null) }
        if (answer) continue
        // The reply is lost. The tracker can say what happened to this key. A second create is never the way to find out.
        const found = tracker.resolve && await ask(() => tracker.resolve!(project, key).catch(() => 'unknown' as const))
        if (!found || found === 'unknown') return held('outcome unknown')
        continue
      }
      const { ref, expectedRevision, claim } = verdict.target
      const answer = await ask(() => tracker.extend({ project, ref, expectedRevision, claim }, change, content, key).catch(() => undefined))
      if (answer === 'extended') return { kind: 'extended', ref, ...await tellOwner(ref, claim) }
    }
    return held('too many changes')
  } catch (error) {
    if (error instanceof Denied) return { kind: 'denied' }
    // A failed read says nothing about the ticket.
    return held('outcome unknown')
  }
}

/** Run every submission at the same time, each on its own host, and name the tickets that they ended in. */
export async function compareProposals(submissions: readonly { input: Submission, desk: Desk }[]) {
  const results = await Promise.all(submissions.map(({ input, desk }) => submitIntake(input, desk)))
  return { results, refs: [...new Set(results.flatMap(result => 'ref' in result ? [result.ref] : []))] }
}

export type Row = { key: string, text: string }
export type Page = { revision: string, state: 'open' | 'closed', rows: readonly Row[] }
export type Shelf = {
  read(ref: string): Promise<Page>
  /** Keep a row once for each key. */
  copy(ref: string, row: Row): Promise<void>
  /** Close the source only if both tickets still have these revisions, in one step. */
  close(source: { ref: string, expectedRevision: string }, survivor: { ref: string, expectedRevision: string }): Promise<'closed' | 'source changed' | 'survivor changed'>
}

/** Move the context of a confirmed duplicate. The source stays open until the survivor was read back with every row. */
export async function transferContext(source: string, survivor: string, shelf: Shelf): Promise<'closed' | 'source changed' | 'survivor changed' | 'interrupted' | 'survivor is closed' | 'conflict'> {
  if (source === survivor) return 'conflict'
  try {
    const from = await shelf.read(source), before = await shelf.read(survivor)
    if (from.state === 'closed') return 'closed'
    if (before.state === 'closed') return 'survivor is closed'
    const has = (page: Page, row: Row) => page.rows.some(other => same(other, row))
    for (const row of from.rows) if (!has(before, row)) await shelf.copy(survivor, row)
    const after = await shelf.read(survivor)
    if (after.state === 'closed') return 'survivor is closed'
    // Another text under the same key was there first. A person decides which one is right.
    if (!from.rows.every(row => has(after, row))) return 'conflict'
    return await shelf.close({ ref: source, expectedRevision: from.revision }, { ref: survivor, expectedRevision: after.revision })
  } catch {
    return 'interrupted'
  }
}
