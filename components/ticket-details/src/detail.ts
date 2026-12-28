/** One opening of one ticket. A reopened ticket has another generation, and another project can use the same number. */
export type TicketKey = { project: string, repository: string, ticket: string, generation: string }

/** An answer of one evidence owner for this viewer, or why there is none. The host has already checked access. */
export type Reading<T> =
  | { status: 'read', key: TicketKey, observedMs: number | null, value: T }
  | { status: 'denied' | 'missing' | 'stale' | 'unavailable' }

type HoldKind = { kind: 'paused' | 'blocked' | 'waiting', untilMs?: number }
/**
 * Something that stops work. Each one is released on its own. untilMs is only for a timed wait. For a restricted hold
 * this viewer may know that it exists, but not what it is, so its owner should leave out the rest.
 */
export type Hold = HoldKind & ({ restricted?: false, id: string, reason: string, release: string } | { restricted: true, id?: string, reason?: string, release?: string })
/** A step and the results it needs. producer is the only one whose result counts. met is null while nobody knows. */
export type Step = { id: string, needs: readonly { producer: string, milestone: string, met: boolean | null }[] }
/** A message to one worker attempt. Only a matching turn receipt establishes consumption. */
export type Reply = {
  id: string, attempt: string, worker: string, queued: boolean
  /** Include only for an observed endpoint receipt. Copy the enclosing reading time, not the event time. */
  endpoint?: { message: string, attempt: string, worker: string, observedMs: number } | null
  receipt?: { message: string, attempt: string, turn: string } | null
}

/** The separate evidence owners of one ticket. Leave out a source that was never asked. */
export type Sources = {
  lifecycle?: Reading<{ state: 'Open' | 'Active' | 'Done', revision: string, delivered?: boolean | null }>
  // Why the ticket may or may not be picked up. A ticket without admission is not on hold.
  admission?: Reading<{ admitted: boolean, reason: string }>
  holds?: Reading<readonly Hold[]>
  steps?: Reading<readonly Step[]>
  attempt?: Reading<{ id: string, worker: string, outcome: 'running' | 'failed' | 'stopped' | 'finished' | 'unknown' }>
  claim?: Reading<{ holder: string, acquiredMs: number | null, expiresMs: number | null }>
  pull?: Reading<{ number: number, head: string }>
  checks?: Reading<readonly { name: string, head: string, result: 'passed' | 'failed' | 'pending' }[]>
  review?: Reading<{ head: string, state: 'outstanding' | 'approved' | 'changesRequested' }>
  history?: Reading<{ attempts: readonly string[], gap: boolean }>
  replies?: Reading<readonly Reply[]>
  progress?: Reading<{ attempt: string, turn: string, text: string }>
}

/** What one source says. historical belongs to another opening of this ticket and describes nothing current. */
export type Section<T> =
  | { status: 'current' | 'historical', generation: string, observedMs: number | null, checkedAgoMs: number | null, value: T }
  | { status: 'denied' | 'missing' | 'stale' | 'unavailable' | 'unknown' }

const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const oneOf = (value: string, ...names: string[]) => names.includes(value)
const time = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const keys = ['project', 'repository', 'ticket', 'generation'] as const
const copyKey = ({ project, repository, ticket, generation }: TicketKey): TicketKey => ({ project, repository, ticket, generation })
/** Milliseconds since then. null when a time is missing or lies in the future, so an unknown age is never zero. */
const since = (then: number | null, atMs: number) => time(then) && then! <= atMs ? atMs - then! : null

/**
 * Show the evidence of one selected ticket side by side. No source changes what another one says.
 * The result has no actions. Ask the host for a grant, also when a claim names this viewer.
 * @param selected - The ticket and opening that the drawer shows.
 * @param atMs - The viewer's time in milliseconds since the Unix epoch.
 * @returns `invalid` when the selection has no full identity or time.
 */
export function projectDetail(selected: TicketKey, atMs: number, sources: Sources) {
  const key = copyKey(selected)
  if (!keys.every(name => text(key[name])) || !time(atMs)) return 'invalid'

  function section<T, V>(reading: Reading<T> | undefined, show: (value: T, current: boolean, observedMs: number | null) => V | undefined): Section<V> {
    if (!reading) return { status: 'unknown' }
    if (reading.status !== 'read') return { status: oneOf(reading.status, 'denied', 'missing', 'stale') ? reading.status : 'unavailable' }
    try {
      const { key: found, observedMs, value } = reading
      // Another ticket's answer is not shown at all, not even as history.
      if (keys.some(name => name !== 'generation' && found[name] !== key[name]) || !text(found.generation)) return { status: 'missing' }
      const current = found.generation === key.generation, shown = show(value, current, observedMs)
      if (shown !== undefined) return { status: current ? 'current' : 'historical', generation: found.generation,
        observedMs: time(observedMs) ? observedMs : null, checkedAgoMs: since(observedMs, atMs), value: shown }
    } catch { /* One broken answer must not take the other sections with it. */ }
    return { status: 'unavailable' }
  }
  const list = <T, V>(rows: readonly T[], show: (row: T) => V | undefined) => {
    const shown = Array.isArray(rows) ? rows.map(show) : [undefined]
    return shown.includes(undefined) ? undefined : shown as V[]
  }

  const lifecycle = section(sources.lifecycle, ({ state, revision, delivered }) => {
    if (!oneOf(state, 'Open', 'Active', 'Done') || !text(revision)) return
    // Closing a ticket is no proof that its change arrived.
    return { state, revision, ...(state === 'Done' && { delivery: delivered === true ? 'confirmed' as const : 'unknown' as const }) }
  })
  const pull = section(sources.pull, ({ number, head }) => time(number) && text(head) ? { number, head } : undefined)
  const head = pull.status === 'current' ? pull.value.head : null
  const assignment = section(sources.attempt, ({ id, worker, outcome }) =>
    [id, worker].every(text) && oneOf(outcome, 'running', 'failed', 'stopped', 'finished', 'unknown') ? { id, worker, outcome } : undefined)
  /** Does a result belong to the head that the pull request owner reported? Two owners can have looked at different times, so another head is not always an older one. */
  const appliesTo = (its: string, current: boolean) => !current || head === null ? 'unknown' as const : its === head ? 'currentHead' as const : 'otherHead' as const

  return {
    key, atMs,
    // Its owner reports another opening. Usually this selection is old. It can also be a slow reader, so do not reopen in a loop.
    lifecycle: lifecycle.status === 'historical' ? { status: 'stale' as const } : lifecycle,
    admission: section(sources.admission, ({ admitted, reason }, current) => text(reason) ? { admitted: current && admitted === true, reason } : undefined),
    holds: section(sources.holds, (rows, current) => list(rows, ({ id, kind, reason, release, untilMs, restricted }) => {
      // Without its words a hold is hidden or damaged. Only its owner can say that it is hidden.
      if ((restricted !== true && ![id, reason, release].every(text)) || !oneOf(kind, 'paused', 'blocked', 'waiting') || (untilMs !== undefined && !(kind === 'waiting' && time(untilMs)))) return
      // Only a timed wait ends by itself.
      const active = current && (untilMs === undefined || untilMs > atMs)
      return restricted === true ? { kind, active, restricted: true as const } : { id, kind, active, reason, release, ...(untilMs !== undefined && { untilMs }) }
    })),
    steps: section(sources.steps, (rows, current) => list(rows, ({ id, needs }) => {
      const waitsFor = list(needs, ({ producer, milestone, met }) => [producer, milestone].every(text) ? { producer, milestone, met: met === true || met === false ? met : null } : undefined)
      // This says only that the needed results exist. The holds still stand next to it.
      return text(id) && waitsFor ? { id, ready: current && waitsFor.every(need => need.met === true), waitsFor: waitsFor.filter(need => need.met !== true) } : undefined
    })),
    attempt: assignment,
    claim: section(sources.claim, ({ holder, acquiredMs, expiresMs }, current) => {
      if (!text(holder)) return
      const checked = sources.claim?.status === 'read' ? sources.claim.observedMs : null, seen = since(checked, atMs) !== null
      // A start may be missing. One after the check or after the limit is impossible, so nothing in this claim can be trusted.
      const possible = acquiredMs == null || (since(acquiredMs, seen ? checked! : atMs) !== null && !(time(expiresMs) && expiresMs! <= acquiredMs))
      const state = !current ? 'historical' as const : !possible || !time(expiresMs) ? 'unknown' as const : expiresMs! <= atMs ? 'expired' as const : seen ? 'valid' as const : 'unknown' as const
      // An old or expired claim names who had the work, not who has it.
      return { state, owner: state === 'valid' ? holder : null, lastHolder: holder, ageMs: since(acquiredMs, atMs), expiresMs: time(expiresMs) ? expiresMs : null }
    }),
    pull,
    checks: section(sources.checks, (rows, current) => list(rows, ({ name, head: its, result }) =>
      [name, its].every(text) && oneOf(result, 'passed', 'failed', 'pending') ? { name, result, head: its, appliesTo: appliesTo(its, current) } : undefined)),
    review: section(sources.review, ({ head: its, state }, current) =>
      text(its) && oneOf(state, 'outstanding', 'approved', 'changesRequested') ? { state, head: its, appliesTo: appliesTo(its, current) } : undefined),
    history: section(sources.history, ({ attempts, gap }) => {
      const shown = list(attempts, id => text(id) ? id : undefined)
      // Anything but a clear "no gap" is a gap.
      return shown && { attempts: shown, gap: gap !== false }
    }),
    replies: section(sources.replies, (rows, current, observedMs) => list(rows, reply => {
      const { id, attempt, worker, queued, receipt, endpoint } = reply
      if (![id, attempt, worker].every(text)) return
      if (assignment.status === 'current' && assignment.value.id === attempt && assignment.value.worker !== worker)
        return { id, attempt, worker, delivery: 'unknown' as const }
      if (receipt?.message === id && receipt.attempt === attempt && text(receipt.turn))
        return { id, attempt, worker, delivery: 'consumed' as const }
      if (current && endpoint?.message === id && endpoint.attempt === attempt && endpoint.worker === worker &&
          endpoint.observedMs === observedMs && since(observedMs, atMs) !== null)
        return { id, attempt, worker, delivery: 'delivered' as const }
      return { id, attempt, worker, delivery: queued === true ? 'queued' as const : 'unknown' as const }
    })),
    progress: section(sources.progress, ({ attempt, turn, text: said }) => [attempt, turn, said].every(text) ? { attempt, turn, text: said } : undefined),
  }
}

/** Independent sections for the ticket drawer. Every section can be missing while the others are known. */
export type Detail = Exclude<ReturnType<typeof projectDetail>, 'invalid'>
