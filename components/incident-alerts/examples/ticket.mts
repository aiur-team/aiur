import { inbox } from '../../attention-inbox/src/inbox.ts'
import { submitIntake, type Desk } from '../../group-intake/src/submit.ts'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeState, type IntakeStore } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import type { NoticeState } from '../src/notices.ts'
import { incidentTicket } from '../src/ticket.ts'

type Now = Parameters<Parameters<IntakeStore['transact']>[1]>[1]

/** A local tracker bound to the authenticated actor. Read Alerts and current rights under the same lock as each decision. */
export interface Local {
  readonly actor: string
  /** Save the decision atomically. A throw rolls back changes inside the decision. */
  transact<T>(project: string, decide: (tickets: IntakeState<RepositoryState>, now: Now,
    alerts: Readonly<NoticeState>, allowed: (resource: string) => boolean) => T): T
}

/** An explicit request by the lead, never part of observing a failure. */
export async function linkIncident({ project, episode, actor }: { project: string, episode: string, actor: string },
  store: Local, approve: Desk['approve']) {
  const denied = { kind: 'denied' } as const
  if (!actor?.trim() || actor !== store.actor) return denied
  const start = store.transact(project, (_, now, alerts, allowed) => {
    const opening = alerts.notices.get(episode)?.notice
    if (now.access !== 'publish' || typeof now.grant !== 'string' || !now.grant.trim() ||
        opening?.project !== project || allowed(opening.resource) !== true) return
    const view = incidentTicket(project, episode, alerts)
    if (view.kind === 'open') return { request: view.request, resource: view.resource, incident: opening.incident, grant: now.grant }
  })
  if (!start) return denied
  const { grant, resource, incident, request } = start
  const tickets: IntakeStore<RepositoryState> = { transact: (asked, decide) =>
    store.transact(asked, (state, now, alerts, allowed) => {
      const current = actor === store.actor && asked === project && now.grant === grant && allowed(resource) === true &&
        alerts.notices.get(episode)?.notice.incident === incident &&
        alerts.seen.get(episode)?.episode.active === true
      return decide(state, current ? now : { ...now, access: 'denied' })
    }) }
  const tracker = intakeTracker(tickets, {
    claim: input => claim(input, { transact: (asked, decide) =>
      tickets.transact(asked, ({ claims }, now) => input.action === 'acquire' && now.access !== 'publish'
        ? 'lost' : decide(claims, now.ms)) }),
    commit: commitEffect, close: closeIfCurrent,
  }, { id: actor, grant })
  // This invocation only recognizes the single pinned grant above.
  const active = () => tickets.transact(project, (_, now) => now.access === 'publish')
  const result = await submitIntake({ ...request, actor }, {
    tracker, tell: tracker.tell,
    grant: (who, asked) => who === actor && asked === project && active() ? 1 : undefined,
    covers: (needs, ticket) => ticket.consumers.includes(request.consumer) ? needs.filter(key => ticket.needs.includes(key)) : [],
    approve: async (proposal, review) => proposal.action === 'create' && await approve(proposal, review),
  })
  return active() ? result : denied
}

/** Filter before limiting either list. The request reader supplies the original creator time. */
export function attention(project: string, nowMs: number, limit: number, readers: Parameters<typeof inbox>[1]) {
  const query = { projects: [project], nowMs, limit }
  return {
    requests: inbox({ ...query, sources: ['requests'] }, readers),
    incidents: inbox({ ...query, sources: ['incidents'] }, readers),
  }
}
