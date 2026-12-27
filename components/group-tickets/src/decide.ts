import { advice, type Intake } from './intake.ts'

type Step = {
  id: string
  paused?: string
  deferred?: string
  deferredUntilMs?: number
  /** Enumeration for this step at the current revision. Unknown delivery stays in the list as null. */
  prerequisiteCoverage?: 'complete' | 'partial' | 'stale' | 'unavailable' | 'unknown'
  prerequisites?: readonly { id: string, delivered: boolean | null }[]
  requests?: readonly { id: string, required: boolean, answered: boolean }[]
}
type Pull = {
  id: string
  head: string
  base: string
  state: 'checks' | 'review' | 'readyForReview' | 'merged'
  // step names the step that must change, as the owner of the ticket record says. It can unlock a repair
  // beside a pause, so never take it from the text of a comment. Leave it out when it is not known.
  finding?: { revision: string, head: string, base: string, actionable: boolean, handled: boolean, step?: string }
}

type Hold = { version: string, actor: string, reason: string }

function expired(deadline: number | undefined, now: number) {
  return deadline !== undefined && Number.isSafeInteger(deadline) && deadline >= 0 &&
    Number.isSafeInteger(now) && now >= deadline
}

/** Evidence for one ticket generation and revision, including holds and any target-wide pressure. */
export type Snapshot = {
  ref: string, revision: string, generation: string, scope: string, atMs: number
  /** Persisted controls are independent of tracker labels and per-step stops. */
  holds?: { pause?: Hold, block?: Hold, timed?: Hold & { untilMs: number, ownerExited: boolean } }
  evidence: {
    complete: boolean, closed: boolean, confirmedLaunch: boolean
    attempt: 'none' | 'queued' | 'unknown' | 'running' | 'waiting' | 'stopped'
    owner: 'free' | 'self' | 'other' | 'unknown'
    ready: boolean, automatic: boolean, granted: boolean, competingOffer: boolean
    labels: readonly string[], steps: readonly Step[], children: readonly (boolean | null)[]
    prs: readonly Pull[], proof: 'merged' | 'noChange' | 'cancelled' | null
    intake?: Intake
  }
}

type Cause = { step?: string, reason: string }
type Action = 'start' | 'attach' | 'requestReview' | 'repair' | 'close' | 'none'

/**
 * Preview the next ticket action without claiming work or changing the tracker.
 * @param snapshot - Use a single ticket revision. Intake uses its target's settings revision and
 * accepts the latest sampleIntake result or a verified summary. Check freshness before calling.
 * A zero window keeps the previous mode with reason "no fresh capacity". Even "normal" grants no start.
 * Time can clear only a timed deferral.
 * @returns An action, its reason and any gaps. A gap in one step's prerequisites stops only that step, so an
 * action can come with incomplete coverage. A step without a name or listed twice stops the whole ticket, and
 * no step is runnable until the list is repaired. Recheck authority before acting.
 */
export function decide(snapshot: Snapshot) {
  const { ref, generation, scope, atMs, evidence: e } = snapshot
  const phase = e.closed ? 'closed' : e.confirmedLaunch ? 'in_progress' : 'open'
  const pauses: Cause[] = []
  const blockers: Cause[] = []
  const gaps: string[] = []
  const runnable: string[] = []
  if (!e.complete) gaps.push('incomplete snapshot')
  if (e.owner === 'unknown') gaps.push('ownership')
  if (e.attempt === 'unknown') gaps.push('attempt')
  if (e.children.includes(null)) gaps.push('child delivery')
  const names = e.steps.map(step => step.id)
  const distinct = names.every(name => name?.trim()) && new Set(names).size === names.length
  if (!distinct) gaps.push('step identity')
  // Match the two reserved names in any ASCII case. Preserve the original labels for tracker edits.
  if (e.labels.some(label => /^aiur:paused$/i.test(label))) pauses.push({ reason: 'aiur:paused' })
  if (e.labels.some(label => /^aiur:blocked$/i.test(label))) blockers.push({ reason: 'aiur:blocked' })
  const { pause, block, timed } = snapshot.holds ?? {}
  if (pause) pauses.push({ ...pause })
  if (block) blockers.push({ ...block })
  const waiting = timed && !expired(timed.untilMs, atMs)
  if (waiting) pauses.push({ ...timed })
  const held = pauses.length > 0 || blockers.length > 0
  // Only the gaps up to here concern the whole ticket.
  const uncertain = gaps.length > 0
  for (const step of e.steps) {
    const before = pauses.length + blockers.length
    if (step.paused) pauses.push({ step: step.id, reason: step.paused })
    if (step.deferred && !expired(step.deferredUntilMs, atMs)) blockers.push({ step: step.id, reason: step.deferred })
    const needs = step.prerequisites
    const listed = Array.isArray(needs) && Array.from(needs).every(dep => typeof dep?.id === 'string' && dep.id.trim())
    if (distinct && (step.prerequisiteCoverage !== 'complete' || !listed)) {
      blockers.push({ step: step.id, reason: 'prerequisites not enumerated' })
      gaps.push('prerequisites:' + step.id)
    }
    for (const dep of listed ? needs : []) {
      if (dep.delivered !== true) blockers.push({ step: step.id, reason: 'prerequisite:' + dep.id })
      if (typeof dep.delivered !== 'boolean') gaps.push('prerequisite:' + dep.id)
    }
    for (const q of step.requests ?? []) {
      if (q.required && !q.answered) blockers.push({ step: step.id, reason: 'request:' + q.id })
    }
    if (!held && distinct && before === pauses.length + blockers.length) runnable.push(step.id)
  }

  const pending = e.prs.filter(pr => pr.state !== 'merged').sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const finished = !gaps.length && !pending.length && !e.steps.length &&
    e.children.every(child => child === true) &&
    (e.proof === 'noChange' || (e.proof === 'merged' && e.prs.length > 0))
  const delivered = !e.closed ? null : e.proof === 'cancelled' ? false : finished ? true : null

  function result(action: Action, reason: string, ...identity: string[]) {
    return { phase, delivered, pauses, blockers, runnable, action, reason,
      ...(waiting && timed.ownerExited ? { orphaned: timed.version } : {}),
      coverage: { complete: !gaps.length, gaps },
      eligible: e.closed || held || !e.granted || e.owner === 'other' ? false
        : action !== 'none' ? true : gaps.length ? null : false,
      // A label or comment changes the ticket revision, but it is still the same operation.
      key: action === 'none' ? undefined : JSON.stringify([scope, ref, generation, action, ...identity]),
      intake: e.intake && advice(e.intake) }
  }

  if (e.closed) return result('none', 'already closed')
  if (held) return result('none', 'ticket held')
  if (uncertain) return result('none', 'reconcile missing evidence')
  if (!e.granted || e.owner === 'other') return result('none', 'ownership or permission required')
  if (e.attempt === 'queued') return result('none', 'await launch confirmation')
  if (pending.length) {
    if (e.owner !== 'self' || !e.confirmedLaunch) return result('none', 'recover PR owner')
    // While a person pauses any step, a repair needs a listed step that is not paused.
    // An unlisted name can be misspelled, so it proves nothing.
    const paused = e.steps.some(step => step.paused)
    const independent = (id?: string) => !paused || e.steps.some(step => step.id === id && !step.paused)
    let withheld = false
    let preview: Pull | undefined
    for (const pr of pending) {
      const f = pr.finding
      if (e.attempt === 'waiting' && f?.actionable && !f.handled && f.head === pr.head && f.base === pr.base) {
        if (!independent(f.step)) withheld = true
        else if (f.step && runnable.includes(f.step)) return result('repair', 'current finding', pr.id, pr.base, pr.head, f.revision)
        else preview ??= pr
      }
    }
    // Preserve a repair preview for an unscoped or waiting finding. It cannot authorize a turn.
    if (preview) return result('repair', 'current finding', preview.id, preview.base, preview.head, preview.finding!.revision)
    // An open finding on this head needs a fix first, even if only the base moved.
    const ready = pending.find(pr => pr.state === 'readyForReview' &&
      !(pr.finding?.actionable && !pr.finding.handled && pr.finding.head === pr.head))
    return ready ? result('requestReview', 'checks passed', ready.id, ready.base, ready.head)
      : result('none', withheld ? 'repair waits for a paused step' : 'await checks or review')
  }
  if (e.steps.length && !runnable.length) return result('none', 'all remaining steps held')
  if (e.attempt === 'running' || e.attempt === 'waiting') {
    return e.confirmedLaunch && e.owner === 'self' && runnable.length
      ? result('attach', 'resume current attempt', runnable[0]) : result('none', 'reconcile attempt')
  }
  if (finished) return result('close', 'delivery verified')
  if (e.confirmedLaunch || e.attempt !== 'none' || e.prs.length || e.proof !== null) {
    return result('none', 'reconcile prior work')
  }
  if (!e.automatic || !e.ready || e.competingOffer || !runnable.length) return result('none', 'pickup deferred')
  return result('start', 'ready for admission', runnable[0])
}
