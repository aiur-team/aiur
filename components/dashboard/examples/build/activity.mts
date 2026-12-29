import { isDeepStrictEqual } from 'node:util'
import { activity, readout, type GrantRevision, type Ticket } from '../../../group-delivery/examples/activity.mts'
import type { Permit } from '../../../group-telemetry/examples/invocations.mts'
import type { ActivitySelection, ActivitySnapshot } from '../../src/build-ticket-activity.ts'

function pin({ key, viewer, revision, attempt }: ActivitySelection) {
  const { project, repository, ticket, generation } = key
  const { actor, account, grant, grantRevision, instance } = viewer
  return { key: { project, repository, ticket, generation },
    viewer: { actor, account, grant, grantRevision, instance }, revision, attempt }
}

/**
 * On the trusted host, bind the Analytics subject to the exact selected opening and worker.
 * The predicate checks this viewer's current scope, including any child, usage and comparison grants.
 */
export function activitySnapshot(selection: ActivitySelection, ticket: Ticket, permits: Permit,
  baseline?: Ticket, revision?: GrantRevision): ActivitySnapshot | null {
  const selected = pin(selection)
  const { key, attempt } = selected
  const context = { ...ticket.context }
  if (!attempt || context.project !== key.project || context.ticket !== key.ticket || context.attempt !== attempt) return null
  let retired = false
  function current() {
    retired ||= !isDeepStrictEqual(selected, pin(selection)) || !isDeepStrictEqual(context, ticket.context)
    return !retired
  }
  const report = activity(ticket, c => current() && permits(c) === true && current(), baseline, revision)
  if (!report || !current()) return null
  return { selection: selected, report: readout(report) }
}
