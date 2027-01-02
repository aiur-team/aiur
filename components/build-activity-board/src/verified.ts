import { projectPlanning, type PlanningRead } from './planning.ts'

// uncertain is a start without an answer. Neither value says that nobody works on the ticket.
const unproven = (launch: unknown) => launch === 'unknown' || launch === 'uncertain'

/**
 * @internal Until an approved view uses it. Read verified planning even if nobody can say which tickets have a worker.
 * This is no board. It has no sections and its kind is never `ready`, so the Build views refuse it.
 * @param read - The same pin and pages as `projectPlanning`. A control of another view is
 * refused. Its filters are ignored.
 * @returns Every ticket with its rank, holds and dependencies, or `unavailable` for every other gap. With activity
 * `unknown`, ready is null: never show that ticket as queued, idle or free. unknownActivity counts these, open and
 * closed apart. While one is above zero, a count of active tickets is only a lower bound. Activity null belongs to a
 * closed ticket whose launch is known. It does not say that its worker stopped.
 */
export function verifiedPlanning(read: PlanningRead) {
  try {
    const missing = new Set<string>()
    // projectPlanning checks everything else. Its answer for these tickets is replaced below, so none never leaves here.
    const data = read.tracker.data.map(row => {
      if (row.kind !== 'ok' || !unproven(row.values.launch)) return row
      missing.add(row.ref)
      return { ...row, values: { ...row.values, launch: 'none' } }
    })
    // Keep who asks, so a view from before stays refused. Drop only its filters.
    const control = read.control && { ...read.control, state: undefined, action: undefined }
    const board = projectPlanning({ ...read, control, tracker: { ...read.tracker, data } })
    if (board.kind !== 'ready' || !read.current) return { kind: 'unavailable' } as const
    const refs = new Map(read.current.members.map(({ id, ref }) => [id, ref]))
    const tickets = Object.values(board.sections).flat().map(row => {
      const { identity, title, epic, feature, lane, pauses, blockers, dependency, queueHeld = false, qpos, deps, wave, end, status, sec } = row
      const activity = missing.has(refs.get(row.id)!) ? 'unknown' as const : sec === 'hist' ? null : sec === 'now' ? 'active' as const : 'none' as const
      return { identity, title, epic, feature, lane, pauses, blockers, dependency, queueHeld, position: qpos, dependsOn: deps, wave,
        closed: end === undefined ? null : { end, status }, activity, ready: activity === 'none' ? row.pickup : null }
    })
    const { epoch, generation, ageMs, orderRevision, orderComplete, queueRevision } = board
    const unknown = tickets.filter(row => row.activity === 'unknown'), open = unknown.filter(row => !row.closed).length
    return { kind: 'planning', epoch, generation, ageMs, orderRevision, orderComplete, queueRevision,
      unknownActivity: { open, closed: unknown.length - open }, tickets } as const
  } catch {
    return { kind: 'unavailable' } as const
  }
}
