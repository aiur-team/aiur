/** A failure observation with its affected resource, evidence and proposed response. */
export type Signal = {
  kind: 'failure'
  project: string
  // What failed, such as one account, runner pool or repository.
  resource: string
  // The confirmed cause in its normal form. null when only an exit code is known.
  code: string | null
  // Where the event was read. Sequences count up within one stream generation.
  origin: string, topic: string, streamGeneration: string, sequence: number
  eventId: string
  run: string | null
  owner: string, nextAction: string
  evidenceRef: string
}
/** An incident’s active state, affected runs, responsible owner and progress through each event stream. */
export type Episode = {
  id: string, active: boolean, runs: Set<string>, owner: string, nextAction: string
  // The first and latest sequence of each stream. A verified recovery sets
  // active to false and moves latest to its own sequence.
  // Only the opening stream tracks the latest distinct failure. Zero means none, absent means unknown.
  positions: Map<string, { first: number, latest: number, latestOther?: number }>
}
/**
 * Episode history and deduplication records saved together. Replays are recognized while their IDs are
 * retained.
 */
export type Incidents = {
  episodes: Map<string, Episode[]>
  seen: Map<string, { content: string, episode: Episode }>
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function includeOpening(episode: Episode, stream: string, sequence: number) {
  const line = episode.positions.get(stream)
  if (!episode.active || !line) return
  // Older snapshots can reveal a gap but cannot rule out another failure at the copy's position.
  if (line.latestOther === undefined && episode.positions.size > 1) return
  line.first = Math.min(line.first, sequence)
  if (line.latestOther !== undefined) line.latest = Math.min(line.latest, Math.max(sequence, line.latestOther))
}

/**
 * Group a failure by project, resource and cause, returning a notice key only for a new episode.
 * Commit both maps together. Late failures covered by recovery cannot reopen an episode.
 */
export function recordSignal(signal: Signal, { episodes, seen }: Incidents) {
  const { kind, project, resource, code, origin, topic, streamGeneration, sequence, eventId, run, owner, nextAction, evidenceRef } = signal
  // Missing data or a claimed recovery never opens or clears an episode here.
  if (kind !== 'failure') return 'notFailure'
  if (![project, resource, code === null ? 'unknown' : code, origin, topic, streamGeneration, eventId, run === null ? 'none' : run, owner, nextAction, evidenceRef].every(text) ||
      !Number.isSafeInteger(sequence) || sequence < 1) return 'invalidSignal'

  const incident = JSON.stringify([project, resource, code]), event = JSON.stringify([project, origin, topic, eventId])
  const view = ({ id, runs, active }: Episode, isNew: boolean, duplicate: boolean) =>
    // The notice key is the episode, so sending again after a crash repeats the same notice.
    ({ incident, episode: id, affectedRuns: runs.size, active, duplicate, noticeKey: isNew ? id : null })

  // A republished event can get a new sequence, so the position is not compared.
  const content = JSON.stringify([resource, code, run, evidenceRef]), known = seen.get(event)
  const stream = JSON.stringify([origin, topic, streamGeneration])
  if (known) {
    if (known.content !== content) return 'conflict'
    // A copy can arrive before the opening it repeats. Recovery must cover the earlier position too.
    if (known.episode.id === event) includeOpening(known.episode, stream, sequence)
    return view(known.episode, false, true)
  }

  const history = episodes.get(incident) ?? []
  // A late delivery from before a recovery belongs to the closed episode. It
  // neither opens the incident again nor counts in a newer episode.
  if (history.some(({ active, positions }) => !active && sequence <= (positions.get(stream)?.latest ?? 0))) return 'stale'
  const current = history.find(({ active }) => active)

  const episode: Episode = current ?? { id: event, active: true, runs: new Set(), owner, nextAction, positions: new Map() }
  const line = episode.positions.get(stream)
  if (!line || sequence >= line.latest) Object.assign(episode, { owner, nextAction })
  if (line) {
    line.first = Math.min(line.first, sequence)
    line.latest = Math.max(line.latest, sequence)
    if (line.latestOther !== undefined) line.latestOther = Math.max(line.latestOther, sequence)
  } else {
    const start = { first: sequence, latest: sequence }
    episode.positions.set(stream, current ? start : { ...start, latestOther: 0 })
  }
  if (run !== null) episode.runs.add(run)
  if (!current) episodes.set(incident, [...history, episode])
  seen.set(event, { content, episode })
  return view(episode, !current, false)
}
