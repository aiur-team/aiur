import { isDeepStrictEqual as same } from 'node:util'
import { submitIntake, type Desk, type Result, type Submission, type Ticket } from './submit.ts'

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

/** `filed` is saved right before a request is sent. Without it, no ticket can come from this step. */
type SavedStep = Step & { corrects?: NonNullable<Submission['corrects']>, conflicts: { ref: string, workKey: string }[], turn: number, proven?: string, ticket?: string, how?: 'new' | 'existing', why?: string, notice?: string, filed?: { by: string, grant?: number } }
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
  /** What is still open for requests of replaced versions that may have been sent. A ticket can exist for each of them. */
  unsettled: string[]
  /** Tickets that a replaced request was only matched to. Nothing saved shows that this request itself reached them. Records from before this field are here, too. */
  unproven?: string[]
  original?: Pick<Version, 'source' | 'revision' | 'part' | 'by' | 'atMs' | 'link' | 'quote'>[]
}
type Refused = { kind: 'denied' | 'unavailable' }
type Other = { part: string, kind: Piece['kind'] }[]
/** Only `saved` and `already saved` can be acknowledged. After a throw the result is not known. Send the same message again. */
export type Recorded = Refused | { kind: 'saved' | 'already saved' | 'different split', outcomes: Outcome[], other: Other } | { kind: 'no work', other: Other } |
  /** Nothing was saved. These words belong to no part, these outcomes are missing in the edit, or something newer is saved. `parts` needs the right to read the message. */
  { kind: 'skipped', text: string[] } | { kind: 'omitted', parts?: string[], outcomes: Outcome[] } | { kind: 'stale', outcomes: Outcome[] } | { kind: 'invalid', part?: string }
/**
 * `covered` confirms this version's steps. After `pending` or `conflict`, only keys in `ready` are confirmed.
 * Recheck the selected step at reservation. Coverage alone grants no authority to start.
 * `sides` shows disputes. Nothing was sent if the text is `not released`.
 */
export type Coverage = Refused | { kind: 'missing' } | { kind: 'covered' | 'stale' | 'withdrawn' | 'not released', outcome: Outcome } |
  { kind: 'pending', outcome: Outcome, ready: string[] } | { kind: 'conflict', outcome: Outcome, sides: Outcome[], ready: string[] }

type Now = Parameters<Parameters<OutcomeStore['transact']>[1]>[1]
const kinds = ['outcome', 'withdrawal', 'question', 'pasted', 'alert', 'comparison', 'context', 'elsewhere']
const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/**
 * The version since which this step asks for the same thing: the same needs and the same check. New words alone change nothing.
 * A version that filed nothing changed nothing for a ticket, so a return to the request before it is no change either.
 */
function since(versions: readonly Version[], at: number, workKey: string) {
  const asked = (version: Version | undefined) => {
    const step = version?.steps.find(step => step.workKey === workKey)
    return step && [version!.check, [...step.needs].sort()]
  }
  let first = at
  for (let i = at - 1; i >= 0; i--) {
    if (same(asked(versions[i]), asked(versions[at]))) first = i
    else if (versions[i].steps.some(step => step.filed || step.ticket)) break
  }
  return first + 1
}

/** What `submitIntake` must know if an earlier version filed this work key and asked for something else. */
function revision(ref: string, versions: readonly Version[], at: number, step: SavedStep): Submission['revised'] {
  const version = since(versions, at, step.workKey), sorted = (needs: readonly string[]) => [...needs].sort()
  const filed = versions.slice(0, version - 1).flatMap(({ steps }) => steps.filter(old => old.workKey === step.workKey && (old.filed || old.ticket)))
  return filed.length ? { command: command(ref, step.workKey), version, seen: filed.some(old => same(sorted(old.needs), sorted(step.needs))) } : undefined
}

/**
 * May a lost first request be linked to the ticket that its key found, without its own saved change? This is a guess and never proves who made the ticket.
 * Every other request of this outcome can have brought its name to the ticket. One is ruled out only if the ticket, as read once with its consumers, lacks
 * one of its exact needs. A request with another key counts only if another outcome uses this key or the ticket has a consumer that this ledger does not know.
 * An approved content is checked for its needs already.
 */
function inferable({ outcomes }: Ledger, ref: string, at: number, { workKey, needs }: SavedStep, found: Ticket | 'content'): boolean {
  const { versions } = outcomes.get(ref)!, sent = (step: SavedStep) => !!(step.filed || step.ticket), sorted = (needs: readonly string[]) => [...needs].sort()
  const others = versions.flatMap(({ steps }, i) => steps.filter(step => sent(step) && (step.workKey !== workKey || since(versions, i, workKey) > at + 1)))
  if (found === 'content') return !others.some(other => other.workKey === workKey && same(sorted(other.needs), sorted(needs)))
  const shared = found.consumers.some(name => !outcomes.has(name)) ||
    [...outcomes].some(([name, { versions }]) => name !== ref && versions.some(({ steps }) => steps.some(step => step.workKey === workKey && sent(step))))
  return others.every(other => (other.workKey !== workKey && !shared) || other.needs.some(need => !found.needs.includes(need)))
}

/** Did this request itself reach this ticket? New words alone are the same request. A match of needs or names is no answer. */
function reached(versions: readonly Version[], at: number, { workKey }: SavedStep, ticket: string) {
  const first = since(versions, at, workKey)
  return versions.some(({ steps }, i) => steps.some(step => step.workKey === workKey && step.proven === ticket) && since(versions, i, workKey) === first)
}

/**
 * Can an earlier notice about this request still be missing? It was not confirmed, or a host was interrupted between the write and its answer.
 * The last answer counts, also if it came with other words. This says neither that a notice was lost nor that anybody had the ticket.
 */
function unresolved(versions: readonly Version[], at: number, { workKey }: SavedStep): 'not confirmed' | 'interrupted' | undefined {
  const sent = versions.slice(since(versions, at, workKey) - 1, at + 1).flatMap(({ steps }) => steps.filter(step => step.workKey === workKey && (step.ticket || step.filed))), last = sent.at(-1)
  // What the last answer left open stays so, also if a later write failed, in this version or in one with other words.
  return sent.findLast(step => step.ticket)?.notice === 'not confirmed' ? 'not confirmed' : last?.filed && last.why ? 'interrupted' : undefined
}

/** One step of one outcome. Another step can still ask for an older version. */
const command = (ref: string, workKey: string) => JSON.stringify(['outcome', ref, workKey])

/**
 * Is this change still what its step asks for? Answer `recorded` of the tracker storage with it, from the ledger in the same step.
 * undefined means that the Command is not a step of an outcome in this ledger, so its own owner must answer.
 */
export function outcomeRecorded({ outcomes }: Ledger, name: string, version: string): boolean | undefined {
  for (const [ref, { versions }] of outcomes) {
    const step = versions.flatMap(({ steps }) => steps).find(({ workKey }) => command(ref, workKey) === name)
    if (!step) continue
    const last = versions.at(-1)!, asked = last.steps.some(({ workKey }) => workKey === step.workKey)
    return !last.withdrawn && !!last.released && asked && String(since(versions, versions.length - 1, step.workKey)) === version
  }
}

/** The tracker key of the ticket that carries this saved step. A correction of finished work has its own key. */
export function stepKey(project: string, { workKey, corrects }: Pick<SavedStep, 'workKey' | 'corrects'>) {
  return JSON.stringify(corrects ? [project, 'correction', corrects.ref, corrects.command, corrects.revision] : [project, workKey])
}

/** Read or change the records with the access of now. */
function enter<T>(store: OutcomeStore, project: string, writing: boolean, step: (ledger: Ledger, now: Now) => T): T | Refused {
  return store.transact(project, (ledger, now) => {
    if (now.access === 'unknown') return { kind: 'unavailable' }
    if (now.access !== 'publish' && (writing || now.access !== 'history')) return { kind: 'denied' }
    return structuredClone(step(ledger, now))
  })
}

/** The other outcomes that dispute this step now. One side is enough, whichever message named it. */
export function disputes({ outcomes }: Ledger, ref: string, step: SavedStep) {
  const names = (one: SavedStep, name: string, workKey: string) => one.conflicts.some(rival => rival.ref === name && rival.workKey === workKey)
  return [...outcomes].filter(([name, { versions }]) => name !== ref && !versions.at(-1)!.withdrawn &&
    versions.at(-1)!.steps.some(other => names(step, name, other.workKey) || names(other, ref, step.workKey))).map(([name]) => name)
}

function show(ledger: Ledger, ref: string, { wording }: Now): Outcome {
  const { versions } = ledger.outcomes.get(ref)!, { summary, check, withdrawn, steps, released } = versions.at(-1)!, open = wording || !!released
  const replaced = versions.slice(0, -1).flatMap(version => version.steps), guessed = new Set(versions.slice(0, -1).flatMap(({ steps }, at) => steps.flatMap(step => step.ticket && !reached(versions, at, step, step.ticket) ? step.ticket : []))), tickets = new Set(replaced.flatMap(step => step.ticket ?? []))
  return {
    ref, version: versions.length, ...(open && { summary, check }), withdrawn, released: !!released,
    steps: steps.map(step => {
      const { workKey, needs, ticket, how, why, notice, filed } = step, disputed = disputes(ledger, ref, step)
      return { ...(open && { workKey, needs }), state: why || !how ? 'pending' : how, ...(ticket && { ticket }), ...(why && { why }), ...(notice && { notice }), ...(disputed.length && { disputed }), ...(wording && filed && { filed }) }
    }),
    earlier: [...tickets].filter(ticket => !steps.some(step => step.ticket === ticket)),
    unsettled: replaced.flatMap(({ why, filed }) => filed && why ? why : []),
    ...(guessed.size && { unproven: [...guessed] }),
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
    // Quotes come in the order of the message, and each word belongs to one of them.
    from = whole.indexOf(quote, from)
    if (from < 0) return wrong
    rest.fill('\n', from, from += quote.length)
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
 *
 * Another split of a saved revision is refused. A revision without work is the exception: only its number was kept, so it can still be saved with work.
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
        const at = asks.findIndex(other => other.part === of), beside = asks[at], steps = beside ? beside.kind === 'outcome' && beside.steps : outcomes.get(of)?.versions.at(-1)!.steps
        // A name for a part and for another saved outcome could mean either.
        return of === part || of === target?.ref || (beside && outcomes.has(of) && targets[at] !== of) || !steps || !steps.some(other => other.workKey === workKey)
      }))) return invalid
      if (target && outcomes.get(target.ref)!.versions.length !== target.version) old.push(target.ref)
    }
    if (old.length) return { kind: 'stale', outcomes: all(old) }

    // A new name for a withdrawn part replaces the old name.
    for (const [part, { ref }] of wrote) if (targets.includes(ref) && !asks.some(ask => ask.part === part)) wrote.delete(part)
    for (const { part, of } of changed) wrote.set(part, wrote.get(part) ?? of ?? { ref: 'O' + now.next(), version: 0 })
    for (const piece of changed) {
      const { part, quote } = piece, { ref } = wrote.get(part)!, versions = outcomes.get(ref)?.versions ?? []
      // A withdrawal has no steps and no release. Tickets and open requests stay with the version that sent them.
      const content = piece.kind === 'withdrawal' ? { summary: versions.at(-1)!.summary, check: versions.at(-1)!.check, steps: [], withdrawn: true } : {
        summary: piece.summary, check: piece.check, steps: piece.steps.map(({ workKey, needs, conflicts = [] }) => ({ workKey, needs, turn: 0, conflicts: conflicts.map(({ of, workKey }) => ({ ref: asks.some(ask => ask.part === of) ? wrote.get(of)!.ref : of, workKey })) })), withdrawn: false,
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
 * What a worker on this ticket must build now. A corrected ticket keeps its earlier needs, and only the ledger knows which ones are still asked for.
 * `current` has each outcome that confirmed this ticket, with its check. A need is `superseded` only if a saved result shows that the replaced request itself
 * reached this ticket, and if no unproven or unanswered request may still ask for it. A need that a current request of any outcome asks for is never `superseded`,
 * on whatever ticket that request is, because a transfer copies needs before their consumer. Everything else is `unknown`: also a correction that is not released
 * or confirmed, a disputed step, or a request by somebody outside this ledger. Settle these before work on them.
 * Pass the ticket as the tracker shows it, read in the same step as its claim. The answer removes nothing.
 *
 * Records from before this rule have no such result, so their needs stay `unknown`. Each consumer name must mean one outcome for all writers. If somebody else
 * uses the name of an outcome for the same need, nothing can tell the two requests apart.
 */
export function readTicketNeeds(project: string, ticket: { ref: string, needs: readonly string[], consumers: readonly string[] }, store: OutcomeStore): Refused |
  { kind: 'needs', current: (Seen & { check: string, needs: readonly string[] })[], superseded: string[], unknown: string[] } {
  return enter(store, project, false, ledger => {
    const current: (Seen & { check: string, needs: readonly string[] })[] = [], replaced = new Set<string>(), open = new Set<string>()
    let settled = true
    for (const ref of new Set(ticket.consumers)) {
      const versions = ledger.outcomes.get(ref)?.versions, last = versions?.at(-1)
      if (!versions || !last || (!last.withdrawn && !last.released)) { settled = false; continue }
      for (const step of last.steps) {
        if (!step.ticket || step.why || disputes(ledger, ref, step).length || (step.ticket === ticket.ref && !step.needs.every(need => ticket.needs.includes(need)))) settled = false
        else if (step.ticket === ticket.ref) current.push({ ref, version: versions.length, check: last.check, needs: step.needs })
      }
    }
    // Every request in the ledger can be the reason for a need, not only those of the consumers. A duplicate transfer copies needs before it moves the rest.
    for (const { versions } of ledger.outcomes.values()) {
      const { withdrawn, released: decided } = versions.at(-1)!
      versions.forEach(({ steps, released }, at) => steps.forEach(step => {
        const here = step.ticket === ticket.ref, old = at + 1 < versions.length, unanswered = step.why || !step.ticket ? step.filed : here && !reached(versions, at, step, ticket.ref)
        // A released request that is current, or whose correction is not decided, still asks for its needs, on whatever ticket it is.
        if ((released && (!old || (!withdrawn && !decided))) || unanswered) step.needs.forEach(need => open.add(need))
        else if (old && here) step.needs.forEach(need => replaced.add(need))
      }))
    }
    const rest = ticket.needs.filter(need => !current.some(({ needs }) => needs.includes(need)))
    const superseded = settled ? rest.filter(need => replaced.has(need) && !open.has(need)) : []
    return { kind: 'needs' as const, current, superseded, unknown: rest.filter(need => !superseded.includes(need)) }
  })
}

/** The same object with some members replaced. It also works for a frozen object or a class with private fields. */
function over<T extends object>(target: T, changes: Partial<T>): T {
  return new Proxy({} as T, { has: (_, name) => name in target, get(_, name) {
    const value = Reflect.get(name in changes ? changes : target, name)
    return typeof value === 'function' ? value.bind(target) : value
  } })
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
  /** What this call found for each step. Nothing that was saved before counts as confirmed now. */
  const checked = new Map<number, { ticket?: string, grant?: number, why?: string }>()
  /** Why this version must not go on, read in the same step as its records. */
  function stop(ledger: Ledger, now: Now): Coverage | undefined {
    const versions = ledger.outcomes.get(ref)?.versions
    if (!versions) return { kind: 'missing' }
    const { withdrawn, released } = versions.at(-1)!, outcome = show(ledger, ref, now)
    if (versions.length !== version) return { kind: 'stale', outcome }
    if (withdrawn) return { kind: 'withdrawn', outcome }
    if (!released) return { kind: 'not released', outcome }
  }
  /** The step, if it may still use the grant. A newer version never lends its release to this one. */
  function live(ledger: Ledger, now: Now, i: number) {
    const step = stop(ledger, now) ? undefined : ledger.outcomes.get(ref)!.versions.at(-1)!.steps[i]
    return step && !disputes(ledger, ref, step).length ? step : undefined
  }

  /** The tracker with a record of what it showed. The checks after a call use these same answers. */
  function watch(tracker: Desk['tracker']) {
    const keys = new Map<string, Awaited<ReturnType<NonNullable<Desk['tracker']['resolve']>>>>(), pages: Awaited<ReturnType<Desk['tracker']['search']>>[] = []
    const readbacks: Awaited<ReturnType<NonNullable<Desk['tracker']['readCreation']>>>[] = [], { resolve, readCreation, finished } = tracker
    /** The last answer about the holder of each ticket that was asked for. Only null says that nobody has it. */
    const holders = new Map<string, Awaited<ReturnType<Desk['tracker']['owner']>> | undefined>()
    return { keys, pages, readbacks, holders, tracker: over(tracker, {
      async owner(where, name) { const claim = await tracker.owner(where, name); holders.set(name, claim); return claim },
      ...(finished && { async finished(where, name) { const found = await finished.call(tracker, where, name); holders.set(name, found?.claim); return found } }),
      async search(where) { const page = await tracker.search(where); pages.push(page); return page },
      ...(resolve && { async resolve(where, key) { const found = await resolve.call(tracker, where, key); keys.set(key, found); return found } }),
      ...(readCreation && { async readCreation(where, key, name) { const row = await readCreation.call(tracker, where, key, name); readbacks.push(row); return row } }),
    }) }
  }
  type Answers = Omit<ReturnType<typeof watch>, 'tracker'>
  /** The one row of this ticket on the last page. It must name this outcome. */
  function rowOf(ticket: string, { pages }: Answers) {
    const page = pages.at(-1), rows = page?.complete === true ? page.tickets.filter(row => row.ref === ticket) : []
    return rows.length === 1 && rows[0].project === project && rows[0].consumers.includes(ref) ? rows[0] : undefined
  }
  /** `submitIntake` saves a change of this request under this name. */
  const changeName = (key: string, { needs }: SavedStep, revised: Submission['revised']) => JSON.stringify([key, ref, [...needs].sort(), ...(revised?.seen ? [revised.version] : [])])
  /**
   * Does the answer show that this request itself reached the ticket? Its own create or extend answered, or its own change is saved there. The key of a correction alone can lead to the survivor of its ticket.
   * An approved content names needs and an outcome but no version, so it shows nothing here. A request that was never sent has saved nothing.
   */
  function proof(step: SavedStep, revised: Submission['revised'], result: Extract<Result, { ref: string }>, seen: Answers) {
    if (result.kind !== 'already there') return true
    const corrects = step.corrects?.ref === result.ref ? undefined : step.corrects, key = stepKey(project, { workKey: step.workKey, ...(corrects && { corrects }) }), found = seen.keys.get(key)
    if (!step.filed || !found || found === 'unknown' || found.ref !== result.ref) return false
    // A new correction is saved under the marked name.
    const change = changeName(key, step, revised), row = seen.readbacks.at(-1)
    const names = [change, ...(corrects ? [JSON.stringify(['first', change])] : [])]
    return [found.done?.applied, row?.key === key && row.ref === result.ref ? row.applied : undefined, rowOf(result.ref, seen)?.applied].some(applied => applied?.some(one => names.includes(one)))
  }

  /**
   * Is an earlier open notice settled by this answer? Only if the notice is saved and no ticket that was asked for is without a holder.
   * After an interruption a write counts as the first one only if the tracker lists the changes of closed duplicates and this one is not there. Without the list nobody knows.
   * `submitIntake` answers `not confirmed` after an unclear read. A new ticket, or the first write of this change, has no earlier notice.
   */
  function closed(open: 'not confirmed' | 'interrupted', result: Extract<Result, { ref: string }>, revised: Submission['revised'], step: SavedStep, { pages, holders }: Answers) {
    if (result.kind === 'created') return true
    if (result.kind === 'extended' && open === 'interrupted') {
      const row = pages.at(-1)?.tickets.find(one => one.ref === result.ref), name = changeName(stepKey(project, step), step, revised)
      if (row?.inherited && !row.inherited.some(({ change }) => change === name)) return true
    }
    return result.notice === 'sent' && ![result.ref, step.corrects?.ref].some(ref => ref !== undefined && holders.get(ref) === null)
  }

  /**
   * Look for the tickets of sent requests that must not be sent again: of replaced, withdrawn and disputed steps.
   * Without an approval `submitIntake` only reads, and it accepts no ticket that does not name this outcome.
   */
  async function lookBack() {
    const { resolve } = desk.tracker
    const open = enter(store, project, true, ledger => (ledger.outcomes.get(ref)?.versions ?? []).flatMap(({ steps }, at, { length }) => steps.flatMap((step, i) =>
      step.filed && step.why && (at + 1 < length || disputes(ledger, ref, step).length) ? { at, i, workKey: step.workKey, needs: step.needs, turn: step.turn, corrects: step.corrects, revised: revision(ref, ledger.outcomes.get(ref)!.versions, at, step) } : [])))
    if (!resolve || !Array.isArray(open)) return
    const reader = over(desk, {
      approve: async () => false, tell: async () => 'unavailable', tellOnce: async () => 'unavailable',
      grant: (name, where) => enter(store, project, true, () => true) === true ? desk.grant(name, where) : undefined,
      // A finished ticket does not say for whom it was made.
      tracker: over(desk.tracker, { async resolve(where, key) { const found = await resolve.call(desk.tracker, where, key); return found && found !== 'unknown' && found.done ? 'unknown' : found } }),
    })
    for (const { at, i, workKey, needs, turn, corrects, revised } of open) {
      const { tracker, ...seen } = watch(reader.tracker), key = stepKey(project, { workKey, ...(corrects && { corrects }) })
      const found = await submitIntake({ project, actor, workKey, needs, consumer: ref, ...(corrects ? { corrects } : revised && { revised }) }, over(reader, { tracker }))
      const led = seen.keys.get(key)
      // The key and the page must show the same ticket. Otherwise a later look decides.
      if ('ref' in found && led && led !== 'unknown' && led.ref === found.ref) enter(store, project, true, ledger => {
        const step = ledger.outcomes.get(ref)!.versions[at].steps[i]
        // Another host settled it in the meantime, and its answer is newer.
        if (step.turn !== turn) return
        // Its own saved change comes first. Read the ledger again for a guess, because another step can have been sent during the search.
        const proven = proof(step, revised, found, seen), row = 'readCreation' in tracker ? 'content' : rowOf(found.ref, seen)
        if (!corrects && !revised && !proven && !(row && inferable(ledger, ref, at, step, row))) return
        // A look tells nobody, so a notice about a change is still open.
        Object.assign(step, { ticket: found.ref, how: 'existing', turn: turn + 1, ...((corrects || revised) && { notice: 'not confirmed' }), ...(proven && { proven: found.ref }) })
        delete step.why
      })
    }
  }

  /** The finished ticket of this work key or correction, read under one grant. */
  async function finishedTicket(step: Pick<SavedStep, 'workKey' | 'corrects'>, { tracker, grant }: Desk) {
    const before = grant(actor, project)
    if (before === undefined) return
    const found = await tracker.resolve!(project, stepKey(project, step)).catch(() => 'unknown' as const)
    return grant(actor, project) === before && found && found !== 'unknown' && found.done ? found.ref : undefined
  }

  await lookBack()
  for (let i = 0; ; i++) {
    const grant = desk.grant(actor, project)
    const next = enter<Coverage | { kind: 'step', step: SavedStep, revised: Submission['revised'], open: ReturnType<typeof unresolved>, from?: string } | { kind: 'view', outcome: Outcome, sides: Outcome[] }>(store, project, true, (ledger, now) => {
      const halt = stop(ledger, now)
      if (halt) return halt
      const step = ledger.outcomes.get(ref)!.versions.at(-1)!.steps[i]
      if (step) {
        // The last linked correction of this step, in this version or an earlier one. Its worker gets the next change, too.
        const { versions } = ledger.outcomes.get(ref)!, last = versions.findLast(({ steps }) => steps.some(({ workKey, corrects }) => corrects && workKey === step.workKey))
        return { kind: 'step', step, revised: revision(ref, versions, version - 1, step), open: unresolved(versions, version - 1, step), from: last?.steps.find(({ workKey }) => workKey === step.workKey)!.corrects!.ref }
      }
      const outcome = show(ledger, ref, now), against = new Set(outcome.steps.flatMap(({ disputed }) => disputed ?? []))
      return { kind: 'view', outcome, sides: [...against].map(name => show(ledger, name, now)) }
    })
    if (next.kind === 'view') {
      // One view decides the answer. A step counts only if this call confirmed the saved ticket, under the grant as it is after that read.
      const { outcome, sides } = next, last = desk.grant(actor, project)
      for (const [at, step] of outcome.steps.entries()) {
        const seen = checked.get(at)
        if (!seen || seen.ticket !== step.ticket || seen.grant !== last) Object.assign(step, { state: 'pending', why: seen?.why ?? step.why ?? 'not confirmed' })
      }
      const ready = outcome.steps.filter(({ state, disputed }) => state !== 'pending' && !disputed).map(({ workKey }) => workKey!)
      if (sides.length) return { kind: 'conflict', outcome, sides, ready }
      return ready.length < outcome.steps.length ? { kind: 'pending', outcome, ready } : { kind: 'covered', outcome }
    }
    if (next.kind !== 'step') return next
    const { tracker, ...seen } = watch(desk.tracker), { revised, open, from } = next, { workKey, needs, turn } = next.step, { create, extend } = desk.tracker
    /** Save that a request goes out, so a lost host leaves a visible gap. Then send it at once. */
    const send = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => async (...args: A) => {
      const marked = enter(store, project, true, (ledger, now) => {
        const step = live(ledger, now, i)
        return !!step && !!Object.assign(step, { filed: { by: actor, grant }, why: 'not confirmed' })
      })
      // The grant can end while this host waits for the records.
      if (marked !== true || desk.grant(actor, project) !== grant) throw new Error('This step may not be sent now')
      return call.apply(desk.tracker, args)
    }
    /** Only the grant from the start of this step counts. Without one, `submitIntake` stops before its first call. */
    const pinned: Desk['grant'] = (name, where) => {
      const may = enter(store, project, true, (ledger, now) => !!live(ledger, now, i)) === true
      return may && desk.grant(name, where) === grant ? grant : undefined
    }
    const bound = over(desk, { grant: pinned, recorded: async (_, { command, revision }) =>
      enter(store, project, true, (ledger, now) => !!live(ledger, now, i) && outcomeRecorded(ledger, command, revision) === true) === true, tracker: over(tracker, { extend: send(extend), ...(create && { create: send(create) }) }) })
    // Without a lookup by key, a lost reply could never be settled.
    let result: Result = desk.tracker.resolve ? await submitIntake({ project, actor, workKey, needs, consumer: ref, ...(revised && { revised }) }, bound) : { kind: 'held', key: workKey, why: 'no safe create' }
    const passed = new Set<string>()
    let prior: SavedStep['corrects']
    while (revised && result.kind === 'held' && result.why === 'finished without this') {
      // The ticket is finished and stays so. The change gets one linked correction, which every wording of it shares.
      // If that one was closed as a duplicate and its survivor is finished without the change, the survivor gets one in turn.
      const done = prior || !from ? await finishedTicket({ workKey, ...(prior && { corrects: prior }) }, bound) : from, corrects = done && { ref: done, command: revised.command, revision: String(revised.version) }
      if (!corrects || passed.has(corrects.ref)) break
      passed.add(corrects.ref)
      if (enter(store, project, true, (ledger, now) => { const step = live(ledger, now, i); return !!step && !!Object.assign(step, { corrects }) }) !== true) break
      result = await submitIntake({ project, actor, workKey, needs, consumer: ref, corrects, revised }, bound)
      prior = corrects
    }
    const kept = enter(store, project, true, (ledger, now) => {
      const step = live(ledger, now, i)
      if (!step) return false
      if (!('ref' in result)) {
        const why = result.kind === 'held' ? result.why : result.kind === 'denied' ? 'no grant' : result.kind
        checked.set(i, { why })
        // A failed look says nothing about a ticket that was confirmed before.
        if (!step.ticket) step.why = why
      } else if (step.ticket && step.ticket !== result.ref && step.turn !== turn) step.why = 'tickets disagree'
      else {
        if (step.ticket !== result.ref) step.how = result.kind === 'created' ? 'new' : 'existing'
        checked.set(i, { ticket: result.ref, grant })
        // An earlier open notice stays visible until it is settled. Applied and told are two things.
        Object.assign(step, { ticket: result.ref, turn: step.turn + 1, notice: open && !closed(open, result, revised, step, seen) ? 'not confirmed' : result.notice, ...(proof(step, revised, result, seen) && { proven: result.ref }) })
        delete step.why
        // The original has the change after all, so no correction carries this step.
        if (step.corrects?.ref === result.ref) delete step.corrects
      }
      return true
    })
    // The step was stopped. Its request can have arrived.
    if (kept !== true) await lookBack()
  }
}
