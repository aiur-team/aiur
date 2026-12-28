import { planBranch, publishBranch, type BranchDestination, type BranchPlan, type BranchTask } from '../../group-tickets/src/branch.ts'
import { createReadyHost, type ReadyHost } from '../../workspace-prewarming/examples/ready.mts'
import type { Assignment } from '../../work-claims/examples/desk.mts'
import type { Host } from './team.mts'

type Job = Parameters<Host['workspace']>[0]
type TicketSetup = { slug: string, generation: string, path: string, scope: string, announce: boolean, deadlineMs: number }

/** One trusted project, host and snapshot of intended new work. Issuing a correction uses the existing PR host. */
export type LocalProject = {
  repo: string
  target: string
  remote?: string
  setup: ReadyHost
  tracker: BranchDestination
  tickets: ReadonlyMap<number, TicketSetup>
  /** A trusted single writer can supervise a GitHub action. Refuse uncertain outcomes. Recheck access through the write. */
  supervise?(next: 'create' | 'announce', task: BranchTask, plan: BranchPlan, assignment: Assignment): Promise<boolean>
}

function bind(job: Job, assignment: Assignment, project: string, target: string, ticket?: TicketSetup) {
  const { holder, repoId, workKey, generation: claimGeneration } = assignment
  if (!ticket || job.operation !== 'code' || holder !== job.worker || assignment.base !== job.base ||
      workKey !== String(job.number) || !job.scopes.includes(ticket.scope) || !assignment.scopes.includes(ticket.scope)) return
  const { generation, scope, slug, announce } = ticket
  return Object.freeze({
    project, repoId, issue: workKey, issueId: job.id, generation, scope, holder, workKey, claimGeneration,
    role: 'writer' as const, target, base: job.base, slug, announce,
  })
}

async function confirm(task: BranchTask, assignment: Assignment, tracker: BranchDestination,
  supervise: LocalProject['supervise'], current: () => boolean) {
  let result = publishBranch(task, tracker)
  if (result.status === 'confirmed') return true
  // Ordinary GitHub is not one transaction with Work Claims. Never repeat an unanswered request.
  for (const action of ['create', 'announce'] as const) {
    if (result.status !== 'supervised' || result.next !== action) continue
    if (!supervise || !current() || await supervise(action, task, result.plan, structuredClone(assignment)) !== true) return false
    if (!current()) return false
    result = publishBranch(task, tracker)
  }
  return result.status === 'supervised' && result.next === 'complete'
}

/**
 * Build one shared setup host for a batch. Check a ticket's branch before reserving a local folder.
 * @returns The workspace and publication steps for prepareTeam. A read-only review calls neither.
 */
export function localWriters(input: LocalProject): Pick<Host, 'workspace' | 'publish'> {
  const { repo, target, remote, setup, tracker, supervise } = input
  if (remote !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(remote)) throw Error('invalid remote')
  const source = remote ? 'refs/remotes/' + remote + '/' + target : 'refs/heads/' + target
  const project = setup.project, tickets = structuredClone(input.tickets)
  const prepare = createReadyHost(setup)
  return {
    async workspace(job, assignment, branch) {
      const ticket = tickets.get(job.number)
      const task = bind(job, assignment, project, target, ticket)
      if (!task || !ticket || planBranch(task)?.branch !== branch || setup.project !== project) return
      const result = await prepare({
        mode: 'managed', repo, path: ticket.path, revision: job.base, ref: source, branch,
        attempt: assignment.op, deadlineMs: Math.min(ticket.deadlineMs, assignment.expiresAtMs),
      })
      if (result.kind !== 'ready' || result.branch !== branch || result.path !== ticket.path) return
      return { ...result, base: result.head, branch, ready: true }
    },
    async publish(job, checkout, assignment, active) {
      const ticket = tickets.get(job.number)
      const task = bind(job, assignment, project, target, ticket)
      if (!task || !ticket || setup.project !== project || ticket.path !== checkout.path ||
          checkout.base !== job.base || planBranch(task)?.branch !== checkout.branch) return false
      const current = () => active() && setup.project === project && Date.now() < ticket.deadlineMs
      return current() && confirm(task, assignment, tracker, supervise, current)
    },
  }
}
