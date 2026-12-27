import { prepare, type Observation } from '../src/profile.ts'
import { bindWorker, type Host as Launcher } from '../src/binding.ts'
import { finish, type Capacity, type Cleanup, type Tree, type TreeState } from '../src/cleanup.ts'

type Request = Parameters<typeof prepare>[0]
type Member = { id: string, markerSeen: boolean, observed: Observation }

/** Independent observations while the benign fixture and its helper are both running. */
export interface BuildReport {
  reader: string
  nowMs: number
  built: boolean
  inputsUnchanged: boolean
  worker: Member
  helper: Member
}

/**
 * Trusted disposable host only. Its start runs the harmless fixture, never a caller's command.
 * Mark simulated controls as such. All operations must settle within the host's own deadline.
 */
export interface DisposableHost extends Launcher {
  kind: 'native' | 'simulated'
  capacity: Capacity
  /** Check the executable, required native controls and a synthetic host-only environment marker. */
  probe(): Promise<{ observed: Observation | null, nowMs: number, markerPresent: boolean, prerequisite: boolean }>
  /** Read effective limits and marker visibility on both members under the original binding. */
  inspect(tree: Tree, worker: string): Promise<BuildReport>
  /** Cancel and seal this tree only. */
  stop(tree: Tree): Promise<void>
  /** Open an independent observer after cancellation, counting the entire tree. */
  reopen(tree: Tree): Promise<{ reader: string, tree: TreeState }>
}

type Qualification = {
  kind: 'qualified' | 'unsupported' | 'unqualified'
  reason: string
  report?: BuildReport
  cancelled?: boolean
  cleanup?: Cleanup
}

const named = (value: string) => typeof value === 'string' && value.trim().length > 0

function checkBuild(request: Request, worker: string, hash: string, since: number, report: BuildReport) {
  if (!named(report.reader) || !named(worker) || report.worker.id !== worker ||
      !named(report.helper.id) || report.helper.id === worker || report.nowMs < since) return 'wrong observation'
  if (report.built !== true || report.inputsUnchanged !== true) return 'fixture failed'
  for (const member of [report.worker, report.helper]) {
    if (member.markerSeen !== false) return 'host environment not isolated'
    const match = prepare(request, member.observed, report.nowMs)
    if (match.kind !== 'bound' || match.effectiveHash !== hash) return 'effective controls differ'
  }
}

async function cancel(tree: Tree, host: DisposableHost, inspector?: string) {
  let cancelled = false
  const cleanup = await finish(tree, {
    async stop(target) {
      await host.stop(target)
      cancelled = true
    },
    async observe(target) {
      const check = await host.reopen(target)
      return named(check.reader) && check.reader !== inspector ? check.tree : null
    },
  }, host.capacity)
  return { cancelled, cleanup }
}

/** Exercise one local binding and retain the observed controls, cancellation and cleanup result. */
export async function qualifyProfile(input: Request, attempt: string, host: DisposableHost): Promise<Qualification> {
  const request = structuredClone(input)
  if (request.target.kind !== 'local') return { kind: 'unsupported', reason: 'local host required' }
  const probe = await host.probe().catch(() => null)
  if (probe?.prerequisite !== true || probe.markerPresent !== true) {
    return { kind: 'unsupported', reason: 'missing host prerequisite or marker' }
  }
  const prepared = prepare(request, probe.observed, probe.nowMs)
  if (prepared.kind !== 'bound') return { kind: 'unsupported', reason: prepared.kind }
  const launch = await bindWorker({ request, attempt, prepared }, host)
  if (launch.kind !== 'started' && launch.kind !== 'uncertain') {
    return { kind: 'unsupported', reason: launch.kind }
  }

  const { host: machine, boot, grant } = request.target
  const tree = Object.freeze({ host: machine, boot, grant, binding: prepared.binding })
  let report: BuildReport | undefined
  let failure: string | undefined = 'start uncertain'
  if (launch.kind === 'started') {
    try {
      report = structuredClone(await host.inspect(tree, launch.worker))
      failure = checkBuild(request, launch.worker, launch.effectiveHash, probe.nowMs, report)
    } catch {
      failure = 'build observation unavailable'
    }
  }
  const evidence = await cancel(tree, host, report?.reader)
  const { cleanup } = evidence
  if (!evidence.cancelled || cleanup.kind !== 'observed' || !cleanup.treeEmpty || !cleanup.released) {
    failure = 'cancellation or cleanup unconfirmed'
  }
  if (host.kind !== 'native') failure ??= 'simulated host'
  return { kind: failure ? 'unqualified' : 'qualified', reason: failure ?? 'verified tree', report, ...evidence }
}
