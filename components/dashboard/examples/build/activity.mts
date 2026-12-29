import { activity, readout, type Ticket } from '../../../group-delivery/examples/activity.mts'
import type { Permit } from '../../../group-telemetry/examples/invocations.mts'
import type { ActivitySelection, ActivitySnapshot } from '../../src/build-ticket-activity.ts'

/**
 * On the trusted host, bind the Analytics subject to the exact selected opening and worker.
 * The predicate checks this viewer's current scope, including any child, usage and comparison grants.
 */
export function activitySnapshot(selection: ActivitySelection, ticket: Ticket, permits: Permit,
  baseline?: Ticket): ActivitySnapshot | null {
  const { key, viewer, revision, attempt } = selection
  const { context } = ticket
  if (!attempt || context.project !== key.project || context.ticket !== key.ticket || context.attempt !== attempt) return null
  const report = activity(ticket, permits, baseline)
  if (!report) return null
  return { selection: { key: { ...key }, viewer: { ...viewer }, revision, attempt }, report: readout(report) }
}
