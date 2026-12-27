import type { Episode, Incidents, Signal } from './signal.ts'

type Scope = Pick<Signal, 'project' | 'resource' | 'origin' | 'topic' | 'streamGeneration'>
type Observation = Pick<Signal, 'sequence' | 'eventId' | 'evidenceRef'>
type Revision = Observation & { revision: string }

/** A monitor observation naming the opaque episode ID returned by recordSignal. */
export type Recovery = Scope & Observation & { code: string | null, episode: string } & (
  | { kind: 'recovered' }
  | { kind: 'deployed' | 'fix-verified', revision: string }
)

/**
 * Current grant and inclusive, contiguous interval from the trusted listener, independent of the event.
 * Include the observation under consideration and only positions already applied before it.
 */
export type Monitor = Scope & { authorized: boolean, from: number, through: number }

type History = Episode & {
  recovery?: Observation & { lastFailure: number }
  verification?: Revision & { deployment: Revision }
}

/** Save with the signal maps, retaining shared episode references and the latest deployment per resource and stream. */
export type RecoveryState = {
  episodes: Map<string, History[]>
  seen: Incidents['seen']
  deployments: Map<string, Revision>
  /** Earliest recovery for unresolved gaps, including observations received before the opening. */
  firstRecovery?: Map<string, number>
}

const named = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.isWellFormed()
const position = (v: number) => Number.isSafeInteger(v) && v > 0

function verify(target: History, check: Revision, deployment: Revision | undefined) {
  const { recovery, verification } = target
  if (target.active || !recovery || !deployment || deployment.revision !== check.revision) return 'gap'
  if (deployment.sequence <= recovery.lastFailure || check.sequence <= deployment.sequence ||
      check.sequence <= recovery.sequence) return 'gap'
  if (check.evidenceRef === deployment.evidenceRef || check.evidenceRef === recovery.evidenceRef) return 'gap'
  if (verification && verification.sequence >= check.sequence) return 'stale'
  target.verification = { ...check, deployment }
}

/**
 * Apply one trusted observation to the same history used by recordSignal. A gap never closes an incident.
 * Keep the earliest reported recovery across a gap so a later repetition cannot cover a newer failure.
 * @returns A scoped view with a notice key only on clearance, or the reason evidence was insufficient.
 */
export function applyRecovery(event: Recovery, state: RecoveryState, monitor: Monitor) {
  const { project, resource, code, origin, topic, streamGeneration, kind, sequence, eventId, evidenceRef, episode } = event
  const revision = kind === 'recovered' ? null : event.revision
  if ((kind !== 'recovered' && kind !== 'deployed' && kind !== 'fix-verified') ||
      ![project, resource, origin, topic, streamGeneration, eventId, evidenceRef, episode].every(named) ||
      (code !== null && !named(code)) || !position(sequence) || (kind !== 'recovered' && !named(revision))) return 'invalidSignal'
  if (monitor?.authorized !== true || monitor.project !== project || monitor.resource !== resource ||
      monitor.origin !== origin || monitor.topic !== topic || monitor.streamGeneration !== streamGeneration) return 'denied'

  const incident = JSON.stringify([project, resource, code]), stream = JSON.stringify([origin, topic, streamGeneration])
  const id = JSON.stringify([project, origin, topic, eventId])
  const content = JSON.stringify([kind, resource, code, episode, revision, evidenceRef])
  const known = state.seen.get(id)
  if (known && known.content !== content) return 'conflict'
  const target = state.episodes.get(incident)?.find(item => item.id === episode)
  const { from, through } = monitor
  const interval = position(from) && position(through) && from <= through
  const key = JSON.stringify([incident, stream, episode])
  const earliest = Math.min(sequence, state.firstRecovery?.get(key) ?? sequence)
  function gap() {
    if (kind === 'recovered') {
      state.firstRecovery ??= new Map()
      state.firstRecovery.set(key, earliest)
    }
    return 'gap' as const
  }
  if (!target) return state.seen.has(episode) ? 'gap' : gap()
  const view = (duplicate: boolean) => ({
    incident, episode, affectedRuns: target.runs.size, active: target.active, verifiedFix: !!target.verification,
    duplicate, noticeKey: !duplicate && kind === 'recovered' ? JSON.stringify(['recovered', episode]) : null,
  })
  if (known) return view(true)
  const line = target.positions.get(stream)
  if (!line || target.positions.size !== 1) return 'gap'
  if (kind === 'recovered') {
    // The first failure we saw may be a later copy. Retain earlier recoveries across that gap.
    if (!target.active || sequence === line.first) return 'stale'
    if (earliest <= line.latest) return gap()
  }
  if (!interval || from > line.first || through < sequence) return gap()
  const fact = { eventId, evidenceRef, sequence }
  if (kind === 'recovered') {
    state.firstRecovery?.delete(key)
    target.recovery = { ...fact, lastFailure: line.latest }
    line.latest = sequence
    target.active = false
  } else {
    const site = JSON.stringify([project, resource, origin, topic, streamGeneration])
    const deployed = state.deployments.get(site)
    const observed = { ...fact, revision: revision! }
    if (kind === 'deployed') {
      if (deployed && deployed.sequence >= sequence) return 'stale'
      state.deployments.set(site, observed)
    } else {
      const refused = verify(target, observed, deployed)
      if (refused) return refused
    }
  }
  state.seen.set(id, { content, episode: target })
  return view(false)
}
