import { isDeepStrictEqual as same } from 'node:util'
import { submitIntake, type Desk } from './submit.ts'

/** One change that needs a ticket. Both fields go to the tracker after a release. `workKey` names the wanted result in its project and never changes on a retry. */
export type Step = { workKey: string, needs: readonly string[] }
/** One step of another outcome. `of` is a part of the same message or the reference of a saved outcome. */
export type Rival = { of: string, workKey: string }
/** An outcome at the version that a person or an agent saw. */
export type Seen = { ref: string, version: number }
/**
 * One part of a message, as an agent or a person understood it. `quote` is copied from the message and stays private.
 * `part` is the name of this part in its message, also after an edit. `of` names an outcome of an earlier message.
 */
export type Piece = { part: string, quote: string } & (
  /** After a release, `summary` and `check` are for people who may not read the message. `check` says how the person will see the result. A step names in `conflicts` each step of another part, or of a saved outcome, that cannot be done together with it. */
  | { kind: 'outcome', summary: string, check: string, steps: readonly (Step & { conflicts?: readonly Rival[] })[], of?: Seen }
  /** The person no longer wants it. The quote can be empty if an edit removed the words. */
  | { kind: 'withdrawal', of?: Seen }
  /** Not work here. `elsewhere` is work for another project, which needs its own record there. */
  | { kind: 'question' | 'pasted' | 'alert' | 'comparison' | 'context' | 'elsewhere' })
/** One revision of a message with its split. The host has checked `source` and `by`. An edit has a higher revision and lists all parts again. `atMs` is when it was said, and `link` leads back to it. */
export type Message = { project: string, source: string, revision: number, by: string, atMs: number, link?: string, text: string, pieces: readonly Piece[] }

type SavedStep = Step & { conflicts: { ref: string, workKey: string }[], turn: number, ticket?: string, how?: 'new' | 'existing', why?: string, notice?: string, filed?: { by: string, grant?: number } }
type Version = { source: string, revision: number, part: string, by: string, quote: string, atMs: number, link?: string, summary: string, check: string, steps: SavedStep[], withdrawn: boolean, released?: { by: string, atMs: number } }
/** The private records of one project. A version is never removed or changed by a later one. */
export type Ledger = {
  /** `latest` is the highest revision seen, also if it had no work. The words of a message are kept only if it has work. */
  messages: Map<string, { latest: number, revisions: Message[], wrote: Map<string, Seen> }>
  outcomes: Map<string, { versions: Version[] }>
}
/** Private storage of the host. Run the decision once under a lock, save all of it before returning, and roll back on a throw. */
export interface OutcomeStore {
  transact<T>(project: string, decide: (ledger: Ledger, now: {
    ms: number
    /** The current right of this login in the project. */
    access: 'publish' | 'history' | 'denied' | 'unknown'
    /** May this login read the original words and who said them? */
    wording: boolean
    /** May this login decide which text leaves the private records? */
    release: boolean
    /** A new number, never used before in this project. */
    next(): string
  }) => T): T
}

/**
 * One outcome as this login may see it. Status and tickets are for everyone with access to the project. The summary, check, needs
 * and work keys appear after their release. `original` has the words of every version. Only the right to read them shows both without a release.
 */
export type Outcome = Seen & {
  summary?: string, check?: string, withdrawn: boolean, released: boolean
  /**
   * The ticket of each step. `pending` is not confirmed, and `why` says what is missing. `disputed` names the outcomes that the step conflicts with.
   * This is the last saved answer. Only `coverOutcome` says what is confirmed now.
   */
  steps: (Partial<Step> & { state: 'new' | 'existing' | 'pending', ticket?: string, why?: string, disputed?: string[], notice?: string, filed?: SavedStep['filed'] })[]
  /** Tickets of replaced versions. They can still ask for the old result. */
  earlier: string[]
  /** What is still open for steps of replaced versions. A ticket can exist for each of them. */
  unsettled: string[]
  original?: Pick<Version, 'source' | 'revision' | 'part' | 'by' | 'atMs' | 'link' | 'quote'>[]
}
type Refused = { kind: 'denied' | 'unavailable' }
type Other = { part: string, kind: Piece['kind'] }[]
/** Only `saved` and `already saved` can be acknowledged. After a throw the result is not known. Send the same message again. */
export type Recorded = Refused | { kind: 'saved' | 'already saved' | 'different split', outcomes: Outcome[], other: Other } | { kind: 'no work', other: Other } |
  /** Nothing was saved. These words belong to no part, these outcomes are missing in the edit, or something newer is saved. `parts` needs the right to read the message. */
  { kind: 'skipped', text: string[] } | { kind: 'omitted', parts?: string[], outcomes: Outcome[] } | { kind: 'stale', outcomes: Outcome[] } | { kind: 'invalid', part?: string }
/**
 * `covered` allows work on the whole outcome, for the version that was asked. After `pending` or `conflict`, only the steps whose work keys
 * are in `ready` may start. The others wait, and `sides` shows what disputes them. Nothing was sent if the text is `not released`.
 */
export type Coverage = Refused | { kind: 'missing' } | { kind: 'covered' | 'stale' | 'withdrawn' | 'not released', outcome: Outcome } |
  { kind: 'pending', outcome: Outcome, ready: string[] } | { kind: 'conflict', outcome: Outcome, sides: Outcome[], ready: string[] }

type Now = Parameters<Parameters<OutcomeStore['transact']>[1]>[1]
const kinds = ['outcome', 'withdrawal', 'question', 'pasted', 'alert', 'comparison', 'context', 'elsewhere']
const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/** Read or change the records with the access of now. */
function enter<T>(store: OutcomeStore, project: string, writing: boolean, step: (ledger: Ledger, now: Now) => T): T | Refused {
  return store.transact(project, (ledger, now) => {
    if (now.access === 'unknown') return { kind: 'unavailable' }
    if (now.access !== 'publish' && (writing || now.access !== 'history')) return { kind: 'denied' }
    return structuredClone(step(ledger, now))
  })
}

/** The other outcomes that dispute this step now. One side is enough, whichever message named it. */
function disputes({ outcomes }: Ledger, ref: string, step: SavedStep) {
  const names = (one: SavedStep, name: string, workKey: string) => one.conflicts.some(rival => rival.ref === name && rival.workKey === workKey)
  return [...outcomes].filter(([name, { versions }]) => name !== ref && !versions.at(-1)!.withdrawn &&
    versions.at(-1)!.steps.some(other => names(step, name, other.workKey) || names(other, ref, step.workKey))).map(([name]) => name)
}

function show(ledger: Ledger, ref: string, { wording }: Now): Outcome {
  const { versions } = ledger.outcomes.get(ref)!, { summary, check, withdrawn, steps, released } = versions.at(-1)!, open = wording || !!released
  const replaced = versions.slice(0, -1).flatMap(version => version.steps), tickets = new Set(replaced.flatMap(step => step.ticket ?? []))
  return {
    ref, version: versions.length, ...(open && { summary, check }), withdrawn, released: !!released,
    steps: steps.map(step => {
      const { workKey, needs, ticket, how, why, notice, filed } = step, disputed = disputes(ledger, ref, step)
      return { ...(open && { workKey, needs }), state: why || !how ? 'pending' : how, ...(ticket && { ticket }), ...(why && { why }), ...(notice && { notice }), ...(disputed.length && { disputed }), ...(wording && filed && { filed }) }
    }),
    earlier: [...tickets].filter(ticket => !steps.some(step => step.ticket === ticket)),
    unsettled: replaced.flatMap(({ why }) => why ?? []),
    ...(wording && { original: versions.map(({ source, revision, part, by, atMs, link, quote }) => ({ source, revision, part, by, atMs, ...(link !== undefined && { link }), quote })) }),
  }
}

/** Check a split without any stored state: its shape, and that no word of the message was passed over. */
function unusable({ project, source, revision, by, atMs, text: whole, pieces }: Message): Recorded | undefined {
  if (![project, source, by, whole].every(text) || !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(atMs) || atMs < 0 || !pieces.length || new Set(pieces.map(({ part }) => part)).size !== pieces.length) return { kind: 'invalid' }
  const rest = whole.split('')
  const ends = new Map<string, number>()
  let from = 0
  for (const piece of pieces) {
    const { part, quote, kind } = piece, wrong = { kind: 'invalid', part } as const
    if (!text(part) || !kinds.includes(kind) || (!text(quote) && kind !== 'withdrawal')) return wrong
    // Quotes come in the order of the message. Two different ones can share words. The same words again are the next occurrence.
    from = whole.indexOf(quote, Math.max(from, ends.get(quote) ?? 0))
    if (from < 0) return wrong
    ends.set(quote, from + quote.length)
    rest.fill('\n', from, from + quote.length)
    if (piece.kind !== 'outcome') continue
    const { summary, check, steps } = piece
    if (!text(summary) || !text(check) || !steps.length || new Set(steps.map(({ workKey }) => workKey)).size !== steps.length || !steps.every(({ workKey, needs }) => text(workKey) && needs.length && needs.every(text))) return wrong
  }
  const skipped = rest.join('').split(/\n+/).map(line => line.trim()).filter(line => /[\p{L}\p{N}]/u.test(line))
  if (skipped.length) return { kind: 'skipped', text: skipped }
}

/**
 * Save all outcomes of one message in one step, before anybody answers it. The same message again changes nothing.
 * An edit or a later message replaces only the outcomes that it names, and the replaced words stay.
 */
export function recordOutcomes(message: Message, store: OutcomeStore): Recorded {
  // From here on only this copy counts.
  const input: Message = JSON.parse(JSON.stringify(message)), problem = unusable(input)
  if (problem) return problem
  const { project, source, revision, by, atMs, link, pieces } = input
  return enter<Recorded>(store, project, true, (ledger, now) => {
    const { messages, outcomes } = ledger, kept = messages.get(source), last = kept?.revisions.at(-1), wrote = new Map(kept?.wrote)
    const other = (list: readonly Piece[]) => !now.wording ? [] : list.filter(({ kind }) => kind !== 'outcome' && kind !== 'withdrawal').map(({ part, kind }) => ({ part, kind }))
    const all = (refs: Iterable<string>) => [...new Set(refs)].map(ref => show(ledger, ref, now)), mine = () => all([...wrote.values()].map(({ ref }) => ref))
    const known = kept?.revisions.find(item => item.revision === revision)
    if (known) return { kind: same(known, input) ? 'already saved' : 'different split', outcomes: mine(), other: other(known.pieces) }
    if (kept && revision < kept.latest) return { kind: 'stale', outcomes: mine() }
    const asks = pieces.filter(piece => piece.kind === 'outcome' || piece.kind === 'withdrawal'), targets = asks.map(({ part, of }) => wrote.get(part)?.ref ?? of?.ref)
    if (!last && !asks.length) {
      messages.set(source, { latest: revision, revisions: [], wrote })
      return { kind: 'no work', other: other(pieces) }
    }
    const lost = [...wrote].filter(([, { ref }]) => !targets.includes(ref) && !outcomes.get(ref)!.versions.at(-1)!.withdrawn)
    if (lost.length) return { kind: 'omitted', ...(now.wording && { parts: lost.map(([part]) => part) }), outcomes: all(lost.map(([, { ref }]) => ref)) }

    // Everything is checked before the first change.
    const changed = asks.filter(piece => !wrote.has(piece.part) || !same(piece, last!.pieces.find(({ part }) => part === piece.part)))
    const old: string[] = []
    for (const [i, piece] of asks.entries()) {
      const { part, kind, of } = piece, target = wrote.get(part) ?? of, invalid = { kind: 'invalid', part } as const
      // An unchanged part keeps its outcome, so no other part can take it.
      if (target ? !outcomes.has(target.ref) || targets.indexOf(target.ref) !== i || (of && of.ref !== target.ref) : kind === 'withdrawal') return invalid
      if (!changed.includes(piece)) continue
      if (kind === 'outcome' && piece.steps.some(step => step.conflicts?.some(({ of, workKey }) => {
        const beside = asks.find(other => other.part === of), steps = beside ? beside.kind === 'outcome' && beside.steps : outcomes.get(of)?.versions.at(-1)!.steps
        return of === part || of === target?.ref || !steps || !steps.some(other => other.workKey === workKey)
      }))) return invalid
      if (target && outcomes.get(target.ref)!.versions.length !== target.version) old.push(target.ref)
    }
    if (old.length) return { kind: 'stale', outcomes: all(old) }

    // A new name for a withdrawn part replaces the old name.
    for (const [part, { ref }] of wrote) if (targets.includes(ref) && !asks.some(ask => ask.part === part)) wrote.delete(part)
    for (const { part, of } of changed) wrote.set(part, wrote.get(part) ?? of ?? { ref: 'O' + now.next(), version: 0 })
    for (const piece of changed) {
      const { part, quote } = piece, { ref } = wrote.get(part)!, versions = outcomes.get(ref)?.versions ?? []
      const content = piece.kind === 'withdrawal' ? { ...structuredClone(versions.at(-1)!), withdrawn: true } : {
        summary: piece.summary, check: piece.check, steps: piece.steps.map(({ workKey, needs, conflicts = [] }) => ({ workKey, needs, turn: 0, conflicts: conflicts.map(({ of, workKey }) => ({ ref: wrote.get(of)?.ref ?? of, workKey })) })), withdrawn: false,
      }
      versions.push({ ...content, source, revision, part, by, quote, atMs, link })
      outcomes.set(ref, { versions })
      wrote.set(part, { ref, version: versions.length })
    }
    messages.set(source, { latest: revision, revisions: [...kept?.revisions ?? [], input], wrote })
    return { kind: 'saved', outcomes: mine(), other: other(pieces) }
  })
}

/** All outcomes of a project that nobody withdrew, whoever recorded them. With a source, all outcomes of that message for the reply. */
export function readOutcomes(project: string, store: OutcomeStore, source?: string): Refused | { kind: 'outcomes', outcomes: Outcome[] } {
  return enter(store, project, false, (ledger, now) => {
    const refs = source === undefined ? ledger.outcomes.keys() : [...ledger.messages.get(source)?.wrote.values() ?? []].map(({ ref }) => ref)
    return { kind: 'outcomes' as const, outcomes: [...new Set(refs)].map(ref => show(ledger, ref, now)).filter(({ withdrawn }) => source !== undefined || !withdrawn) }
  })
}

/**
 * Allow exactly this text of one version to leave the private records. The host gives the right to decide it, and no other right includes it.
 * A person or an approved policy reads the text for names and other private details. A correction needs its own release.
 */
export function releaseOutcome({ project, ref, version, by, summary, check, steps }: Seen & { project: string, by: string, summary: string, check: string, steps: readonly Step[] }, store: OutcomeStore): Refused | { kind: 'missing' } | { kind: 'released' | 'stale' | 'different text', outcome: Outcome } {
  return enter<ReturnType<typeof releaseOutcome>>(store, project, true, (ledger, now) => {
    if (!now.release) return { kind: 'denied' }
    const versions = ledger.outcomes.get(ref)?.versions, current = versions?.at(-1)
    if (!versions || !current) return { kind: 'missing' }
    const right = same({ summary, check, steps: steps.map(({ workKey, needs }) => [workKey, needs]) }, { summary: current.summary, check: current.check, steps: current.steps.map(({ workKey, needs }) => [workKey, needs]) })
    if (versions.length === version && right) current.released ??= { by, atMs: now.ms }
    return { kind: versions.length !== version ? 'stale' : right ? 'released' : 'different text', outcome: show(ledger, ref, now) }
  })
}

/**
 * Confirm a ticket for every step before connected work starts. Each step goes through `submitIntake` with its saved work key,
 * so a repeat looks the key up before it sends anything. A missing grant or an unknown result stays saved as pending.
 * The desk uses the grant of `actor` as it is now, never the one of the person or login that recorded the outcome.
 *
 * The version, its release and its disputes are checked with that grant right before and after each tracker call. The host must send
 * the call at once. A change that lands while the tracker already handles a call cannot stop it. Its ticket is then listed under `earlier`.
 */
export async function coverOutcome({ project, ref, version, actor }: Seen & { project: string, actor: string }, store: OutcomeStore, desk: Desk): Promise<Coverage> {
  const failed = new Map<number, string>()
  /** Why this version must not go on, read in the same step as its records. */
  function stop(ledger: Ledger, now: Now): Coverage | undefined {
    const versions = ledger.outcomes.get(ref)?.versions
    if (!versions) return { kind: 'missing' }
    const { withdrawn, released } = versions.at(-1)!, outcome = show(ledger, ref, now)
    if (versions.length !== version) return { kind: 'stale', outcome }
    if (withdrawn) return { kind: 'withdrawn', outcome }
    if (!released) return { kind: 'not released', outcome }
  }
  const saved = (ledger: Ledger, i: number) => ledger.outcomes.get(ref)!.versions[version - 1].steps[i]
  /** May this step still use the grant? A newer version never lends its release to this one. */
  const allowed = (i: number) => enter<boolean>(store, project, true, (ledger, now) => !stop(ledger, now) && !disputes(ledger, ref, saved(ledger, i)).length) === true

  /** Look up what became of requests that must not be sent again: of replaced, withdrawn and disputed steps. This only reads the tracker. */
  async function lookBack() {
    const open = enter(store, project, true, ledger => (ledger.outcomes.get(ref)?.versions ?? []).flatMap(({ steps, withdrawn }, at, { length }) => steps.flatMap((step, i) =>
      step.why && (at + 1 < length || withdrawn || disputes(ledger, ref, step).length) ? { at, i, workKey: step.workKey } : [])))
    if (!Array.isArray(open)) return
    for (const { at, i, workKey } of open) {
      // The key of `submitIntake` for an ordinary request.
      const found = await (async () => await desk.tracker.resolve?.(project, JSON.stringify([project, workKey])))().catch(() => 'unknown' as const)
      if (found === undefined || found === 'unknown') continue
      enter(store, project, true, ledger => {
        const step = ledger.outcomes.get(ref)!.versions[at].steps[i]
        // Another host settled it in the meantime.
        if (!step.why) return
        // A request that is still under way can arrive later, so this stays open.
        if (!found) step.why = 'not found'
        else {
          Object.assign(step, { ticket: found.ref, how: 'existing' })
          delete step.why
        }
      })
    }
  }

  await lookBack()
  for (let i = 0; ; i++) {
    const next = enter<Coverage | { kind: 'step', step: SavedStep } | { kind: 'disputed' }>(store, project, true, (ledger, now) => {
      const halt = stop(ledger, now)
      if (halt) return halt
      const step = saved(ledger, i)
      if (step) {
        if (disputes(ledger, ref, step).length) return { kind: 'disputed' }
        // Saved before the request, so a host that is lost now leaves a visible gap.
        if (!step.ticket) step.why = 'not confirmed'
        return { kind: 'step', step }
      }
      // One view decides the answer. An older confirmation does not hide that this run could not repeat it.
      const outcome = show(ledger, ref, now)
      for (const [at, why] of failed) Object.assign(outcome.steps[at], { state: 'pending', why })
      const ready = outcome.steps.filter(({ state, disputed }) => state !== 'pending' && !disputed).map(({ workKey }) => workKey!)
      const against = [...new Set(outcome.steps.flatMap(({ disputed }) => disputed ?? []))]
      if (against.length) return { kind: 'conflict', outcome, sides: against.map(name => show(ledger, name, now)), ready }
      return ready.length < outcome.steps.length ? { kind: 'pending', outcome, ready } : { kind: 'covered', outcome }
    })
    if (next.kind === 'disputed') continue
    if (next.kind !== 'step') return next
    const { workKey, needs, turn } = next.step, grant = desk.grant(actor, project)
    const bound: Desk = Object.assign(Object.create(desk), { grant: (name: string, where: string) => allowed(i) ? desk.grant(name, where) : undefined })
    // Without a lookup by key, a lost reply could never be settled.
    const result = desk.tracker.resolve ? await submitIntake({ project, actor, workKey, needs, consumer: ref }, bound) : { kind: 'held', why: 'no safe create' } as const
    const halted = !allowed(i)
    enter(store, project, true, ledger => {
      // This is the version that was asked, also if a newer one exists by now.
      const step = saved(ledger, i)
      if (!('ref' in result)) {
        // After a stop, nobody knows yet whether the request arrived.
        const why = halted ? 'not confirmed' : result.kind === 'held' ? result.why : result.kind === 'denied' ? 'no grant' : result.kind
        failed.set(i, why)
        // A failed look says nothing about a ticket that was confirmed before.
        if (!step.ticket) step.why = why
      } else if (step.ticket && step.ticket !== result.ref && step.turn !== turn) step.why = 'tickets disagree'
      else {
        if (step.ticket !== result.ref) Object.assign(step, { how: result.kind === 'created' ? 'new' : 'existing', filed: { by: actor, grant } })
        Object.assign(step, { ticket: result.ref, turn: step.turn + 1, notice: result.notice })
        delete step.why
      }
    })
    if (halted) await lookBack()
  }
}
