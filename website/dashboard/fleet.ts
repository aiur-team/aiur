import { buildFleet, type FleetSample } from '../../components/vendor/v1/dashboard/src/build-fleet.ts'
import type { BuildStamp, BuildView } from '../../components/vendor/v1/dashboard/src/build.ts'
import type { RunReads } from '../../components/vendor/v1/dashboard/src/build-readings.ts'
import type { Ticket } from '../src/build-order/model'

const examples = [
  { id: 9064, role: 'Runner', gateway: 'Studio', phase: 'waiting', progress: [85, 85, 85] },
  { id: 9112, role: 'Sandbox', gateway: 'Cloud', phase: 'running', progress: [46, 65, 85] },
  { id: 9187, role: 'Analytics', gateway: 'Studio', phase: 'running', progress: [20, 36, 65] },
] as const

// Only the sample agents see assignments. The board, counts, holds and graph stay on the public plan.
export function exampleFleet(rows: Ticket[], stamp: BuildStamp, now: number) {
  const { project, repository, grant, expiresAtMs } = stamp
  const selected = examples.filter(e => rows.some(r => r.n === e.id && r.state !== 'done'))
  const assignments = selected.map(({ id, gateway }) => ({
    gateway, ticket: String(id), generation: 'public-' + id, work: 'task-' + id,
    run: 'sample-' + id, attempt: 'example-' + id,
  }))
  const data: FleetSample = {
    stamp, expiresAtMs, asOfMs: now, staleMs: 120_000, partial: false, missing: [], assignments,
    sources: [...new Set(selected.map(e => e.gateway))].map(gateway => ({ project, gateway })),
    rows: assignments.map(({ work, attempt, gateway }, i) => ({
      project, work, activity: { kind: selected[i].phase }, conflictingChildren: [],
      source: { connected: true, fresh: true, observedMs: now - 3_000, gateway },
      children: [{ gateway, attempt, role: selected[i].role, observedMs: now - 3_000, stopAckMs: null }],
    })),
  }

  let turn = 0
  const runs: RunReads = {
    pin(identity) {
      if (identity.repository !== repository || identity.grant !== grant) return null
      const match = assignments.find(a => a.ticket === identity.id && a.generation === identity.generation)
      return match ? { ...match, through: turn + 1 } : null
    },
    read(key) {
      const i = assignments.findIndex(a => a.attempt === key.attempt && a.run === key.run)
      if (i < 0 || key.through !== turn + 1) return null
      const { phase, progress } = selected[i]
      return {
        stamp, expiresAtMs, key, startedAtMs: now - (21 - 3 * i) * 60_000,
        source: {
          position: key.through, coverage: 'complete', freshness: 'fresh', phase, exit: null,
          progress: { percent: progress[turn], observedMs: now - 3_000, freshness: 'fresh' },
        },
      }
    },
  }
  const panels = buildFleet(() => data, runs)
  function show(view: BuildView, draw: typeof panels.workers) {
    const { board } = view
    const now = board.sections.plan.filter(r => selected.some(e => String(e.id) === r.id))
      .map(r => ({ ...r, sec: 'now' as const }))
    draw({ ...view, board: { ...board, sections: { ...board.sections, now } } })
  }
  return {
    workers: (view: BuildView) => show(view, panels.workers),
    status: (view: BuildView) => show(view, panels.status),
    percent(id: number) { return selected.find(e => e.id === id)?.progress[turn] },
    advance() { turn = (turn + 1) % 3 },
    get frame() { return turn },
  }
}
