import { isDeepStrictEqual as same } from 'node:util'
import { submitIntake, type Desk } from './submit.ts'

/** One change that needs a ticket. Both fields go to the tracker after a release. `workKey` names the wanted result in its project and never changes on a retry. */
export type Step = { workKey: string, needs: readonly string[] }
/** An outcome at the version that a person or an agent saw. */
export type Seen = { ref: string, version: number }
/**
 * One part of a message, as an agent or a person understood it. `quote` is copied from the message and stays private.
 * `part` is the name of this part in its message, also after an edit. `of` names an outcome of an earlier message.
 */
export type Piece = { part: string, quote: string } & (
  /** After a release, `summary` and `check` are for people who may not read the message. `check` says how the person will see the result. `conflicts` names outcomes, or parts of this message, that cannot be true together with this one. */
  | { kind: 'outcome', summary: string, check: string, steps: readonly Step[], conflicts?: readonly string[], of?: Seen }
  /** The person no longer wants it. The quote can be empty if an edit removed the words. */
  | { kind: 'withdrawal', of?: Seen }
  /** Not work here. `elsewhere` is work for another project, which needs its own record there. */
  | { kind: 'question' | 'pasted' | 'alert' | 'comparison' | 'context' | 'elsewhere' })
/** One revision of a message with its split. The host has checked `source` and `by`. An edit has a higher revision and lists all parts again. `atMs` is when it was said, and `link` leads back to it. */
export type Message = { project: string, source: string, revision: number, by: string, atMs: number, link?: string, text: string, pieces: readonly Piece[] }

type SavedStep = Step & { turn: number, ticket?: string, how?: 'new' | 'existing', why?: string, notice?: string, filed?: { by: string, grant?: number } }
type Version = { source: string, revision: number, part: string, by: string, quote: string, atMs: number, link?: string, summary: string, check: string, steps: SavedStep[], conflicts: string[], withdrawn: boolean, released?: { by: string, atMs: number } }
/** The private records of one project. A version is never removed or changed by a later one. */
export type Ledger = {
  messages: Map<string, { revisions: Message[], wrote: Map<string, Seen> }>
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
  summary?: string, check?: string, withdrawn: boolean, released: boolean, conflicts: string[]
  /** The ticket of each step. `pending` is not confirmed, and `why` says what is missing. */
  steps: (Partial<Step> & { state: 'new' | 'existing' | 'pending', ticket?: string, why?: string, notice?: string, filed?: SavedStep['filed'] })[]
  /** Tickets of replaced versions. They can still ask for the old result. */
  earlier: string[]
  original?: Pick<Version, 'source' | 'revision' | 'part' | 'by' | 'atMs' | 'link' | 'quote'>[]
}
type Refused = { kind: 'denied' | 'unavailable' }
type Other = { part: string, kind: Piece['kind'] }[]
/** Only `saved` and `already saved` can be acknowledged. After a throw the result is not known. Send the same message again. */
export type Recorded = Refused | { kind: 'saved' | 'already saved' | 'different split', outcomes: Outcome[], other: Other } | { kind: 'no work', other: Other } |
  /** Nothing was saved. These words belong to no part, these parts are missing in the edit, or something newer is saved. */
  { kind: 'skipped', text: string[] } | { kind: 'omitted', parts: string[], outcomes: Outcome[] } | { kind: 'stale', outcomes: Outcome[] } | { kind: 'invalid', part?: string }
/** Work may start only after `covered`, and only for the version that was asked. Nothing was sent if the text is `not released`. */
export type Coverage = Refused | { kind: 'missing' } | { kind: 'covered' | 'stale' | 'withdrawn' | 'not released', outcome: Outcome } | { kind: 'conflict', sides: Outcome[] } |
  { kind: 'pending', outcome: Outcome, why: { workKey: string, why: string }[] }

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

function show({ outcomes }: Ledger, ref: string, { wording }: Now): Outcome {
  const { versions } = outcomes.get(ref)!, { summary, check, withdrawn, conflicts, steps, released } = versions.at(-1)!, mine = steps.map(step => step.ticket), open = wording || !!released
  return {
    ref, version: versions.length, ...(open && { summary, check }), withdrawn, released: !!released, conflicts,
    steps: steps.map(({ workKey, needs, turn, how, filed, ...step }) => ({ ...(open && { workKey, needs }), ...step, state: step.why || !how ? 'pending' : how, ...(wording && filed && { filed }) })),
    earlier: [...new Set(versions.flatMap(version => version.steps.flatMap(step => step.ticket ?? [])))].filter(ticket => !mine.includes(ticket)),
    ...(wording && { original: versions.map(({ source, revision, part, by, atMs, link, quote }) => ({ source, revision, part, by, atMs, ...(link !== undefined && { link }), quote })) }),
  }
}

/** Check a split without any stored state: its shape, and that no word of the message was passed over. */
function unusable({ project, source, revision, by, atMs, text: whole, pieces }: Message): Recorded | undefined {
  if (![project, source, by, whole].every(text) || !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(atMs) || atMs < 0 || !pieces.length || new Set(pieces.map(({ part }) => part)).size !== pieces.length) return { kind: 'invalid' }
  const rest = whole.split('')
  let from = 0
  for (const piece of pieces) {
    const { part, quote, kind } = piece, wrong = { kind: 'invalid', part } as const
    if (!text(part) || !kinds.includes(kind) || (!text(quote) && kind !== 'withdrawal')) return wrong
    // Quotes come in the order of the message. Two of them can share words.
    from = whole.indexOf(quote, from)
    if (from < 0) return wrong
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
    if (last && revision < last.revision) return { kind: 'stale', outcomes: mine() }
    const asks = pieces.filter(piece => piece.kind === 'outcome' || piece.kind === 'withdrawal'), named = new Set(asks.map(({ part }) => part))
    if (!kept && !asks.length) return { kind: 'no work', other: other(pieces) }
    const parts = [...wrote].filter(([part, { ref }]) => !named.has(part) && !outcomes.get(ref)!.versions.at(-1)!.withdrawn).map(([part]) => part)
    if (parts.length) return { kind: 'omitted', parts, outcomes: mine() }

    // Everything is checked before the first change.
    const changed = asks.filter(piece => !wrote.has(piece.part) || !same(piece, last!.pieces.find(({ part }) => part === piece.part)))
    const taken = new Set<string>(), old: string[] = []
    for (const piece of changed) {
      const { part, kind, of } = piece, target = wrote.get(part) ?? of, invalid = { kind: 'invalid', part } as const
      if (target ? !outcomes.has(target.ref) || taken.has(target.ref) || (of && of.ref !== target.ref) : kind === 'withdrawal') return invalid
      if (kind === 'outcome' && piece.conflicts?.some(name => name === part || name === target?.ref || !(named.has(name) || outcomes.has(name)))) return invalid
      if (!target) continue
      taken.add(target.ref)
      if (outcomes.get(target.ref)!.versions.length !== target.version) old.push(target.ref)
    }
    if (old.length) return { kind: 'stale', outcomes: all(old) }

    for (const { part, of } of changed) wrote.set(part, wrote.get(part) ?? of ?? { ref: 'O' + now.next(), version: 0 })
    for (const piece of changed) {
      const { part, quote } = piece, { ref } = wrote.get(part)!, versions = outcomes.get(ref)?.versions ?? []
      const content = piece.kind === 'withdrawal' ? { ...structuredClone(versions.at(-1)!), withdrawn: true } : {
        summary: piece.summary, check: piece.check, steps: piece.steps.map(({ workKey, needs }) => ({ workKey, needs, turn: 0 })), withdrawn: false,
        conflicts: [...new Set((piece.conflicts ?? []).map(name => named.has(name) ? wrote.get(name)!.ref : name))],
      }
      versions.push({ ...content, source, revision, part, by, quote, atMs, link })
      outcomes.set(ref, { versions })
      wrote.set(part, { ref, version: versions.length })
    }
    messages.set(source, { revisions: [...kept?.revisions ?? [], input], wrote })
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
 */
export async function coverOutcome({ project, ref, version, actor }: Seen & { project: string, actor: string }, store: OutcomeStore, desk: Desk): Promise<Coverage> {
  /** Why this version must not go on, read in the same step as its records. */
  function stop(ledger: Ledger, now: Now): Coverage | undefined {
    const { outcomes } = ledger, versions = outcomes.get(ref)?.versions
    if (!versions) return { kind: 'missing' }
    const current = versions.at(-1)!, outcome = show(ledger, ref, now)
    if (versions.length !== version) return { kind: 'stale', outcome }
    if (current.withdrawn) return { kind: 'withdrawn', outcome }
    if (!current.released) return { kind: 'not released', outcome }
    // One side is enough, whichever message named the conflict.
    const against = [...outcomes].filter(([name, item]) => { const side = item.versions.at(-1)!; return !side.withdrawn && (current.conflicts.includes(name) || side.conflicts.includes(ref)) })
    if (against.length) return { kind: 'conflict', sides: [outcome, ...against.map(([name]) => show(ledger, name, now))] }
  }
  const begun = enter<Coverage | { kind: 'begun', steps: SavedStep[] }>(store, project, true, (ledger, now) => {
    const halt = stop(ledger, now)
    if (halt) return halt
    const { steps } = ledger.outcomes.get(ref)!.versions[version - 1]
    // Saved before the first request, so a host that is lost now leaves a visible gap.
    for (const step of steps) if (!step.ticket) step.why = 'not confirmed'
    return { kind: 'begun', steps }
  })
  if (begun.kind !== 'begun') return begun

  const open: { workKey: string, why: string }[] = []
  for (const [i, { workKey, needs, turn }] of begun.steps.entries()) {
    const grant = desk.grant(actor, project)
    // Without a lookup by key, a lost reply could never be settled.
    const result = desk.tracker.resolve ? await submitIntake({ project, actor, workKey, needs, consumer: ref }, desk) : { kind: 'held', why: 'no safe create' } as const
    const answer = enter<Coverage | undefined>(store, project, true, (ledger, now) => {
      // This is the version that was asked, also if a newer one exists by now.
      const step = ledger.outcomes.get(ref)!.versions[version - 1].steps[i]
      let why: string | undefined
      if (!('ref' in result)) {
        why = result.kind === 'held' ? result.why : result.kind === 'denied' ? 'no grant' : result.kind
        // A failed look says nothing about a ticket that was confirmed before.
        if (!step.ticket) step.why = why
      } else if (step.ticket && step.ticket !== result.ref && step.turn !== turn) step.why = why = 'tickets disagree'
      else {
        if (step.ticket !== result.ref) Object.assign(step, { how: result.kind === 'created' ? 'new' : 'existing', filed: { by: actor, grant } })
        Object.assign(step, { ticket: result.ref, turn: step.turn + 1, notice: result.notice })
        delete step.why
      }
      if (why) open.push({ workKey, why })
      const halt = stop(ledger, now), outcome = show(ledger, ref, now)
      // The last answer is read together with its save. Before that, only a stop ends the loop.
      if (halt || i + 1 < begun.steps.length) return halt
      return open.length ? { kind: 'pending', outcome, why: open } : { kind: 'covered', outcome }
    })
    if (answer) return answer
  }
  throw new Error('An outcome without steps was saved')
}
