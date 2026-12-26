type Step = {
  id: string
  paused?: string
  deferred?: string
  deferredUntilMs?: number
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

// The target owner supplies stable place IDs and verified sample history.
// No ticket event alone can clear a target-wide stop.
type Intake = {
  target: string, revision: string, previous: 'normal' | 'finish' | 'stop'
  places: readonly string[], window: number, conflicts: number
  complete: boolean, calmSamples: number, stalled: boolean, progress: boolean
  baseIncident: boolean, overdue: boolean, arrivalsAheadTwice: boolean
}

/** Evidence for one ticket generation and revision, including holds and any target-wide pressure. */
export type Snapshot = {
  ref: string, revision: string, generation: string, scope: string, atMs: number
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

function advice(s: Intake) {
  const count = new Set(s.places).size
  const { target, revision, window: w, conflicts } = s
  if (!s.complete) return { target, revision, mode: s.previous, reasons: ['incomplete history'] }
  const severe = count > Math.ceil(2.65 * w) || conflicts > Math.ceil(1.05 * w)
  // stalled includes non-falling counts and the policy's full no-progress interval.
  if (severe && !s.progress && (s.stalled || s.previous === 'stop')) {
    return { target, revision, mode: 'stop', reasons: ['severe pressure without progress'] }
  }
  const reasons = []
  if (count > w) reasons.push('above window')
  if (conflicts > Math.ceil(.45 * w)) reasons.push('conflicts')
  if (s.baseIncident) reasons.push('base incident')
  if (s.overdue) reasons.push('overdue action')
  if (s.arrivalsAheadTwice && count >= Math.ceil(w / 2)) reasons.push('arrivals ahead')
  if (s.previous === 'stop' || (s.previous === 'finish' &&
      (s.calmSamples < 2 || conflicts > Math.ceil(.2 * w)))) reasons.push('recovery pending')
  return { target, revision, mode: reasons.length ? 'finish' : 'normal', reasons }
}

type Cause = { step?: string, reason: string }
type Action = 'start' | 'attach' | 'requestReview' | 'repair' | 'close' | 'none'

/**
 * Preview the next ticket action without claiming work or changing the tracker.
 * @param snapshot - Use a single revision. Time can clear only a timed deferral.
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
  if (e.labels.includes('aiur:paused')) pauses.push({ reason: 'aiur:paused' })
  if (e.labels.includes('aiur:blocked')) blockers.push({ reason: 'aiur:blocked' })
  const held = pauses.length > 0 || blockers.length > 0
  // Only the gaps up to here concern the whole ticket.
  const uncertain = gaps.length > 0
  for (const step of e.steps) {
    const before = pauses.length + blockers.length
    if (step.paused) pauses.push({ step: step.id, reason: step.paused })
    const expired = step.deferredUntilMs !== undefined && atMs >= step.deferredUntilMs
    if (step.deferred && !expired) blockers.push({ step: step.id, reason: step.deferred })
    for (const dep of step.prerequisites ?? []) {
      if (dep.delivered !== true) blockers.push({ step: step.id, reason: 'prerequisite:' + dep.id })
      if (dep.delivered === null) gaps.push('prerequisite:' + dep.id)
    }
    for (const q of step.requests ?? []) {
      if (q.required && !q.answered) blockers.push({ step: step.id, reason: 'request:' + q.id })
    }
    if (!held && distinct && before === pauses.length + blockers.length) runnable.push(step.id)
  }

  const pending = e.prs.filter(pr => pr.state !== 'merged')
  const finished = !gaps.length && !pending.length && !e.steps.length &&
    e.children.every(child => child === true) &&
    (e.proof === 'noChange' || (e.proof === 'merged' && e.prs.length > 0))
  const delivered = !e.closed ? null : e.proof === 'cancelled' ? false : finished ? true : null

  function result(action: Action, reason: string, ...identity: string[]) {
    return { phase, delivered, pauses, blockers, runnable, action, reason,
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
    for (const pr of pending) {
      const f = pr.finding
      if (e.attempt === 'waiting' && f?.actionable && !f.handled && f.head === pr.head && f.base === pr.base) {
        if (independent(f.step)) return result('repair', 'current finding', pr.id, pr.base, pr.head, f.revision)
        withheld = true
      }
    }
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
