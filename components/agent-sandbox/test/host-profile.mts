import { bindWorker, type Host as StartHost } from '../src/binding.ts'
import { finish, type Capacity, type Cleanup, type Tree, type TreeState } from '../src/cleanup.ts'
import { prepare, type Observation } from '../src/profile.ts'

type Request = Parameters<typeof prepare>[0]
export type Report = { role: 'worker' | 'helper', env: Record<string, string> }
export type Seen = TreeState & { memoryBytes: string | null, cpuMillis: number | null }
// One disposable host. Use synthetic inputs only, never a real task or credential.
export interface ProfileHost extends StartHost {
  // live means the operating system applied the limits. Anything else is simulated.
  evidence: 'live' | 'simulated'
  // Native controls this host lacks. Look only. Never install, elevate or start anything.
  missing(): Promise<readonly string[]>
  inspect(): Promise<{ observed: Observation | null, nowMs: number }>
  // What the benign worker and its helper saw of their own environment.
  reports(worker: string): Promise<readonly Report[]>
  stop(tree: Tree): Promise<void>
  // A new reader each time, independent of the launcher and its exit status.
  observer(): { read(tree: Tree): Promise<Seen | null> }
  capacity: Capacity
  pause(): Promise<void>
}
export type Verdict =
  | { kind: 'unsupported', fields: readonly string[] }
  | { kind: 'qualified' | 'unqualified', reasons: string[], limits: Pick<Seen, 'memoryBytes' | 'cpuMillis' | 'members'> | null, cleanup: Cleanup }
  | { kind: 'notStarted', reason: string }

// Try one benign worker and helper under a declared profile and judge only what was observed.
// marker is a harmless value present in the launcher's environment.
export async function qualifyProfile({ request, attempt, marker }: { request: Request, attempt: string, marker: string }, host: ProfileHost): Promise<Verdict> {
  if (request.target.kind !== 'local' || !marker) return { kind: 'notStarted', reason: 'invalid request' }
  const missing = await host.missing().catch(() => ['prerequisites unreadable'])
  if (missing.length) return { kind: 'unsupported', fields: missing }
  const view = await host.inspect().catch(() => null)
  const prepared = prepare(request, view?.observed ?? null, view?.nowMs ?? 0)
  if (prepared.kind === 'unsupported') return prepared
  if (prepared.kind !== 'bound') return { kind: 'notStarted', reason: prepared.kind }

  const bound = await bindWorker({ request, prepared, attempt }, host)
  if (bound.kind === 'unsupported') return bound
  if (bound.kind !== 'started' && bound.kind !== 'uncertain') return { kind: 'notStarted', reason: bound.kind }

  // Something may be running from here on, so every path below ends in cleanup.
  const { host: name, boot, grant } = request.target, tree = { host: name, boot, grant, binding: prepared.binding }
  const same = (seen: Seen | null) => seen && (['host', 'boot', 'grant', 'binding'] as const).every(part => seen[part] === tree[part]) ? seen : null
  const observe = async () => same(await host.observer().read(tree).catch(() => null))
  const reasons: string[] = []
  let limits: Seen | null = null
  if (bound.kind === 'uncertain') reasons.push('start unconfirmed')
  else {
    const reports = await host.reports(bound.worker).catch(() => [])
    for (const role of ['worker', 'helper'] as const) {
      const own = reports.filter(report => report.role === role)
      if (!own.length) reasons.push(role + ' did not report')
      if (own.some(({ env }) => JSON.stringify(env).includes(marker))) reasons.push('host environment reached the ' + role)
    }
    limits = await observe()
    // An accepted flag is not a limit. Read what applies to the whole tree.
    if (!limits) reasons.push('limits unreadable')
    else {
      if (limits.memoryBytes === null || BigInt(limits.memoryBytes) > BigInt(request.memoryBytes!)) reasons.push('memory cap not effective')
      if (limits.cpuMillis === null || limits.cpuMillis > request.cpuMillis!) reasons.push('CPU cap not effective')
      if (limits.members < 2) reasons.push('helper outside the tree')
    }
  }

  let cleanup: Cleanup = { kind: 'cleanupUnknown', binding: tree.binding }
  for (let tries = 0; tries < 20; tries++) {
    cleanup = await finish(tree, { stop: target => host.stop(target), observe }, host.capacity)
    if (cleanup.kind === 'observed' && cleanup.released) break
    await host.pause()
  }
  if (cleanup.kind !== 'observed' || !cleanup.released) reasons.push('cleanup unconfirmed')
  if (host.evidence !== 'live') reasons.push('simulated host')
  return { kind: reasons.length ? 'unqualified' : 'qualified', reasons, cleanup,
    limits: limits && { memoryBytes: limits.memoryBytes, cpuMillis: limits.cpuMillis, members: limits.members } }
}
