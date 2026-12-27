import { readFileSync, statfsSync } from 'node:fs'
import { posix } from 'node:path'
import { diskPoolId, type HostSample, type Limit } from './admit.ts'

type Target = {
  checkout: string
  /** Highest applicable cgroup v2 directory through the worker leaf, inclusive. Null means no further limits. */
  cgroup: { root: string, leaf: string } | null
}

/** Trusted, local observations. Do not combine clocks or counters from different machines. */
export interface SampleSource {
  /** Monotonic milliseconds shared by this physical host on this boot. */
  clock(): { host: string, boot: string, nowMs: number }
  /** Fresh usable machine allowances. Descriptors are the launcher's own margin after protecting recovery. */
  machine(): { cpuMillis: Limit, memoryBytes: Limit, pids: Limit, descriptors: Limit }
  /** Read one cgroup file. Missing required values stay unknown. Defaults to the local filesystem. */
  read?(path: string): string | undefined
  /**
   * Blocks available to this user on the target volume. Native statfs leaves diskPool unknown.
   * Supply a boot-stable pool only when distinct IDs guarantee disjoint capacity across all aliases.
   */
  statfs?(checkout: string): { bavail: bigint, bsize: bigint, diskPool?: string }
}

type Observation = HostSample & {
  checkout: string
  ageMs: number
  launcher: 'ready' | 'descriptor-exhaustion' | 'unknown'
}

function probe<T>(read: () => T): T | undefined {
  try { return read() } catch { return undefined }
}

const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0
const named = (s: unknown) => typeof s === 'string' && s.trim() !== ''
const limit = (n: unknown): Limit => n === 'unlimited' || count(n) ? n : null
const decimal = (s?: string): Limit => s === 'max' ? 'unlimited' : s && /^\d+$/.test(s) ? limit(Number(s)) : null

function tightest(a: Limit, b: Limit): Limit {
  if (a === null || b === null) return null
  if (a === 'unlimited') return b
  return b === 'unlimited' ? a : Math.min(a, b)
}

function remaining(cap: Limit, current?: string): Limit {
  if (cap === 'unlimited') return cap
  const used = decimal(current)
  return cap !== null && count(used) ? Math.max(0, cap - used) : null
}

function quota(line?: string): Limit {
  const [amount, period, extra] = line?.split(/\s+/) ?? []
  const n = decimal(amount), interval = decimal(period)
  if (extra !== undefined || !count(interval) || interval === 0 || n === null) return null
  return n === 'unlimited' ? n : limit(Number(BigInt(n) * 1000n / BigInt(interval)))
}

// The effective set at the leaf already reflects inherited restrictions.
function cpus(line?: string): Limit {
  if (!line) return null
  let previous = -1, total = 0
  for (const range of line.split(',')) {
    const [a, b = a, extra] = range.split('-')
    const first = decimal(a), last = decimal(b)
    if (extra !== undefined || !count(first) || !count(last) || first <= previous || first > last) return null
    total += last - first + 1
    previous = last
  }
  return limit(total * 1000)
}

function disk(checkout: string, source: SampleSource) {
  const stats = probe(() => source.statfs ? source.statfs(checkout) : statfsSync(checkout, { bigint: true }))
  if (!stats || typeof stats.bavail !== 'bigint' || typeof stats.bsize !== 'bigint' ||
      stats.bavail < 0n || stats.bsize <= 0n) return { diskBytes: null }
  const diskBytes = limit(Number(stats.bavail * stats.bsize))
  const diskPool = diskBytes !== null && 'diskPool' in stats ? diskPoolId(stats.diskPool) : undefined
  return { diskBytes, diskPool }
}

/**
 * Read a checkout-specific sample for admit. It grants no slot or cleanup permission.
 * @param target - Verified checkout and complete worker hierarchy. Hidden ancestors require host-supplied bounds.
 * @param source - Read current local counters synchronously. Optional pressure signals cannot establish recovery.
 * @returns Null across clock or boot changes. Otherwise ageMs is collection time, takenMs its start.
 * Check launcher separately before spawning. No measured use is attributed to a grant by this sampler.
 */
export function sampleHost(target: Target, source: SampleSource): Observation | null {
  const { checkout, cgroup } = target
  const start = probe(() => source.clock())
  if (!start || !count(start.nowMs) || !named(start.host) || !named(start.boot) || !named(checkout)) return null
  const { host, boot, nowMs: takenMs } = start
  const machine = probe(() => source.machine())
  let cpuMillis = limit(machine?.cpuMillis), memoryBytes = limit(machine?.memoryBytes), pids = limit(machine?.pids)
  if (cgroup !== null) {
    if (!cgroup || !named(cgroup.root) || !named(cgroup.leaf)) return null
    const { root, leaf } = cgroup
    if (![root, leaf].every(path => posix.isAbsolute(path) && posix.resolve(path) === path)) return null
    if (posix.relative(root, leaf).split('/')[0] === '..') return null
    const read = (path: string) => probe(() => (source.read ? source.read(path) : readFileSync(path, 'utf8'))?.trim())
    cpuMillis = tightest(cpuMillis, cpus(read(posix.join(leaf, 'cpuset.cpus.effective'))))
    for (let dir = leaf; ; dir = posix.dirname(dir)) {
      const file = (name: string) => read(posix.join(dir, name))
      cpuMillis = tightest(cpuMillis, quota(file('cpu.max')))
      const memory = tightest(decimal(file('memory.high')), decimal(file('memory.max')))
      memoryBytes = tightest(memoryBytes, remaining(memory, file('memory.current')))
      pids = tightest(pids, remaining(decimal(file('pids.max')), file('pids.current')))
      if (dir === root) break
    }
  }
  const { diskBytes, diskPool } = disk(checkout, source)
  const end = probe(() => source.clock())
  if (!end || end.host !== host || end.boot !== boot || !count(end.nowMs) || end.nowMs < takenMs) return null
  const descriptors = limit(machine?.descriptors)
  return {
    host, boot, takenMs, ageMs: end.nowMs - takenMs, checkout, used: [],
    ...(diskPool && { diskPool }),
    free: { cpuMillis, memoryBytes, pids, diskBytes },
    launcher: descriptors === null ? 'unknown' : descriptors === 0 ? 'descriptor-exhaustion' : 'ready',
  }
}
