import { readOutcomes, type Ledger, type Outcome, type OutcomeStore, type Seen } from './outcomes.ts'

/** Where people use a result, in the names of the agreed end in Tickets. */
export type Place = { target: string, cohort: string }
type Step = Seen & { workKey: string }
/** The proof that Tickets saved when one step met its live promise. It has the shape of `Earned` in `@aiur/group-tickets/acceptance`. */
export type Proof = {
  scope: string, ref: string, generation: string, outcome: string, version: number, workKey: string
  at: number, observedMs: number, receipt: string, end: Place & { kind: 'live', branch: string, check: string }
}

/** What an agent or a person decided after reading both reports and the old check. Similar words alone are `unsure`. */
export type Judgement = { kind: 'reminder' } | { kind: 'new ask' } | { kind: 'unsure' } |
  /**
   * The new report is saved as an outcome of its own, so its words and its check stay. `missed` is the place where the fault shows now.
   * `proof` is the one that was compared. Keep it for a retry, and decide again before you name a newer one.
   */
  { kind: 'same fault', report: Seen & { project: string }, missed: Place, proof: Pick<Proof, 'ref' | 'generation' | 'at' | 'observedMs'> }

/**
 * One repeat, in references only. `key` names the proof that turned out too narrow. `checkEarned` of Tickets makes the same key for the same proof,
 * so every report, reader, retry and both checks share one. The agreed check and its receipt can be private, so Tickets finds them by the key.
 *
 * The signal contains no failure time or revision for the missed place. Tickets decides whether to repair from the independent observation and all saved proofs.
 */
export type Signal = {
  key: string, project: string
  original: Step & { ticket: string, generation: string }
  report: Seen
  passed: Place & { at: number, observedMs: number }
  missed: Place
}

type Reason = 'not confirmed' | 'other project' | 'same report' | 'original changed' | 'report changed' | 'not released' | 'not settled' | 'in conflict' |
  'no proof' | 'proof unknown' | 'proof does not match' | 'proof changed' | 'report before proof' | 'same place' | 'place not supported' | 'support unknown'
/** Intake's comparison. A signal alone authorizes neither a repair nor a priority change. */
export type Repeat = { kind: 'denied' | 'unavailable' } | { kind: 'new ask' } |
  /** Answer the person with this. It is no failure. */
  { kind: 'status', outcome: Outcome } |
  /** Intake cannot link the reports. An independent observation can still be checked by Tickets. */
  { kind: 'held', why: Reason } |
  /** `raise` reflects priority when read. Only an open, confirmed `repair` and a fresh Build Queue decision permit a raise. */
  { kind: 'repeat', signal: Signal, raise: true } | { kind: 'repeat', signal: Signal, raise: false, why: 'held' | 'ordered' | 'unknown' }

/**
 * The records of Intake and the facts of the other owners, read under one lock. Recheck rights, evidence and priority
 * with each effect. Save the repair and the increase separately by key. Roll back on a throw.
 */
export interface RepeatStore {
  transact<T>(project: string, decide: (ledger: Ledger, now: Parameters<Parameters<OutcomeStore['transact']>[1]>[1] & {
    /** The newest proof of this step, also while it is open again. Null means that Tickets has none. */
    proof(step: { outcome: string, version: number, workKey: string }): Proof | null | 'unknown'
    /** Does the project promise this result in that place? Null if nobody knows. */
    supported(place: Place): boolean | null
    /** `held` for a hold, and `ordered` if the operator placed this ticket. */
    priority(ticket: { ref: string, generation: string }): 'open' | 'held' | 'ordered' | 'unknown'
  }) => T): T
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const held = (why: Reason) => ({ kind: 'held', why }) as const

/** Is the proof whole, and about exactly this step on its ticket? */
function fits({ scope, ref, generation, outcome, version, workKey, at, observedMs, receipt, end }: Proof, project: string, original: Step, ticket: string, ms: number) {
  return scope === project && ref === ticket && outcome === original.ref && version === original.version && workKey === original.workKey &&
    count(at) && count(observedMs) && observedMs <= ms && end?.kind === 'live' && [generation, receipt, end.branch, end.check, end.target, end.cohort].every(text)
}

/**
 * Tell a confirmed repeat of a fixed fault from a reminder, a new ask and an unclear match. It writes nothing. Call it again at each effect.
 * The meaning is decided before by an agent or a person. This only checks that the decision still fits the saved reports, the proof and the rights of now.
 */
export function findRepeat(request: { project: string, original: Step & { project: string }, judged: Judgement }, store: RepeatStore): Repeat {
  // From here on only this copy counts.
  const { project, original, judged } = structuredClone(request)
  return store.transact<Repeat>(project, (ledger, now) => {
    const shown = readOutcomes(project, { transact: (_, decide) => decide(ledger, now) })
    if (shown.kind !== 'outcomes') return shown
    if (judged.kind === 'new ask') return { kind: 'new ask' }
    if (judged.kind !== 'reminder' && judged.kind !== 'same fault') return held('not confirmed')
    if (original.project !== project) return held('other project')
    if (judged.kind === 'reminder') {
      const outcome = shown.outcomes.find(({ ref }) => ref === original.ref)
      return outcome ? { kind: 'status', outcome } : held('original changed')
    }

    if (now.access !== 'publish') return { kind: 'denied' }
    const { report, missed, proof: compared } = judged
    if (report.project !== project) return held('other project')
    if (report.ref === original.ref) return held('same report')
    const [old, fresh] = [original, report].map(seen => shown.outcomes.find(({ ref, version }) => ref === seen.ref && version === seen.version))
    if (!old) return held('original changed')
    if (!fresh) return held('report changed')
    if (!old.released) return held('not released')
    const step = old.steps.find(({ workKey }) => workKey === original.workKey)
    if (!step) return held('original changed')
    if (step.state === 'pending' || !step.ticket) return held('not settled')
    if ([step, ...fresh.steps].some(({ disputed }) => disputed)) return held('in conflict')

    const { ref, version, workKey } = original, proof = now.proof({ outcome: ref, version, workKey })
    if (proof === null) return held('no proof')
    if (!proof || proof === 'unknown') return held('proof unknown')
    if (!fits(proof, project, original, step.ticket, now.ms)) return held('proof does not match')
    const { generation, at, observedMs, end: { target, cohort } } = proof
    if (compared?.ref !== step.ticket || compared.generation !== generation || compared.at !== at || compared.observedMs !== observedMs) return held('proof changed')
    // Words from before the proof can be about the fault that it settled.
    if (!ledger.outcomes.get(report.ref)!.versions.every(({ atMs }) => atMs > observedMs && atMs <= now.ms)) return held('report before proof')
    if (!missed || !text(missed.target) || !text(missed.cohort)) return held('support unknown')
    // Tickets checks a proven place again by itself.
    if (missed.target === target && missed.cohort === cohort) return held('same place')
    const supported = now.supported({ target: missed.target, cohort: missed.cohort })
    if (supported !== true) return held(supported === false ? 'place not supported' : 'support unknown')

    const signal: Signal = {
      key: JSON.stringify(['regression', JSON.stringify([project, step.ticket, generation, ref, version, workKey]), at, observedMs]), project,
      original: { ref, version, workKey, ticket: step.ticket, generation }, report: { ref: report.ref, version: report.version },
      passed: { at, observedMs, target, cohort }, missed: { target: missed.target, cohort: missed.cohort },
    }
    const rank = now.priority({ ref: step.ticket, generation })
    return rank === 'open' ? { kind: 'repeat', signal, raise: true } : { kind: 'repeat', signal, raise: false, why: rank === 'held' || rank === 'ordered' ? rank : 'unknown' }
  })
}
