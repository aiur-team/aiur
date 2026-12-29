// Separate reader for linux-consumer.mts. It reads the kernel and the local Docker daemon and changes nothing.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { witness } from './linux-worker.mts'

/** Always the daemon of this machine, whatever the caller's environment selects. */
export const daemon = ['--host', 'unix:///var/run/docker.sock'] as const

/** A process, told apart from a later one with the same number by its start time. */
export type Process = { pid: number, start: string }
export type Member = Process & {
  /** No capabilities and no way to gain any. */
  unprivileged: boolean
  /** Real, effective, saved and file identity, or `mixed` if they differ. */
  user: string
  markerSeen: boolean
  /** Only a loopback interface in a network namespace that differs from the host's. */
  offline: boolean
  /** Ends with the supervisor, because both share its process namespace. */
  bound: boolean
  /** Writable mounts that are not kernel or memory file systems. */
  writable: number
  /** Listed host paths that this process can reach. */
  hostPaths: number
}
/** One container run. The identity is the full value that the daemon assigned. */
export type Recorded = { id: string, group: string, members: Process[] }
export type Live = {
  reader: string, boot: string, nowMs: number, group: string
  memoryMax: string, swapMax: string, cpuMax: string, pidsMax: string
  /**
   * Events of this group alone: how often it hit its own cap, ran out of memory there, and lost a process.
   * Pressure on the whole host raises only the last one.
   */
  memory: { max: number, oom: number, killed: number }
  /** Periods in which the kernel held back the CPU. */
  throttled: number
  /** The deadline that the running supervisor was given. */
  endsAtMs: number
  inputHash: string
  supervisor: Process, worker: Member, helper: Member
}
export type TreeCount = {
  reader: string, boot: string, members: number, sealed: boolean
  /** When this reader began and finished reading. */
  fromMs: number, nowMs: number
  /** Which recorded processes are still alive, in the order they were given. */
  alive: boolean[]
}
export type Features = { boot: string, supported: boolean }

/** Where to read. Tests use a directory of recorded files. */
export type System = { proc: string, cgroup: string, now(): number, docker(...args: string[]): string }
const native: System = {
  proc: '/proc', cgroup: '/sys/fs/cgroup', now: Date.now,
  docker: (...args) => execFileSync('docker', [...daemon, ...args], { encoding: 'utf8', timeout: 5000 }),
}

const text = (path: string) => readFileSync(path, 'utf8').trim()
/** The kernel says that a file, process or group does not exist. Any other error means only that it was not read. */
function ifExists<T>(read: () => T): T | null {
  try { return read() } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ESRCH', 'ENODEV'].includes((error as NodeJS.ErrnoException).code ?? '')) return null
    throw error
  }
}
const present = (path: string) => ifExists(() => lstatSync(path)) !== null
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const pairs = (source: string, separator: string) => Object.fromEntries(source.split('\n').map(line => {
  const at = line.indexOf(separator)
  return [line.slice(0, at), line.slice(at + 1).trim()]
}))
const memoryOnly = new Set(['proc', 'sysfs', 'cgroup2', 'tmpfs', 'devtmpfs', 'devpts', 'mqueue'])

// The boot identity is hashed so that no record carries the machine's own value.
const bootOf = (system: System) => sha256(text(`${system.proc}/sys/kernel/random/boot_id`)).slice(0, 16)

/** Fields after the command name, which may itself hold spaces and brackets. */
function stat(system: System, pid: number) {
  const source = text(`${system.proc}/${pid}/stat`)
  const fields = source.slice(source.lastIndexOf(')') + 2).split(' ')
  if (!/^\d+$/.test(fields[19] ?? '')) throw new Error('process not readable')
  return { state: fields[0], parent: Number(fields[1]), start: fields[19]! }
}

function member(system: System, pid: number, supervisor: number, marker: string, hidden: readonly string[]): Member {
  const at = `${system.proc}/${pid}`
  const status = pairs(text(`${at}/status`), ':')
  const interfaces = text(`${at}/net/dev`).split('\n').slice(2).map(line => line.split(':')[0]!.trim())
  const mounts = text(`${at}/mountinfo`).split('\n').map(line => {
    const [mount, source] = line.split(' - '), fields = mount!.split(' ')
    return { point: fields[4], readOnly: fields[5]?.split(',').includes('ro'), type: source?.split(' ')[0] ?? '' }
  })
  const variables = text(`${at}/environ`).split('\0')
  // An empty reading would look like a clean one, so each must first show something that is known to be there.
  if (!mounts.some(({ point }) => point === '/') || !variables.some(entry => entry.startsWith(witness + '='))) {
    throw new Error('member not readable')
  }
  const one = (ids: string | undefined) => { const all = new Set(ids?.split(/\s+/)); return all.size === 1 ? [...all][0]! : 'mixed' }
  const space = (of: number | 'self', kind: 'net' | 'pid') => readlinkSync(`${system.proc}/${of}/ns/${kind}`)
  return {
    pid, start: stat(system, pid).start,
    unprivileged: status.NoNewPrivs === '1' &&
      ['CapPrm', 'CapEff', 'CapBnd', 'CapAmb'].every(set => /^0+$/.test(status[set] ?? '')),
    user: `${one(status.Uid)}:${one(status.Gid)}`,
    markerSeen: variables.some(entry => entry.startsWith(marker + '=')),
    offline: interfaces.join() === 'lo' && space(pid, 'net') !== space('self', 'net'),
    bound: space(pid, 'pid') === space(supervisor, 'pid') && space(pid, 'pid') !== space('self', 'pid'),
    writable: mounts.filter(({ readOnly, type }) => !readOnly && !memoryOnly.has(type)).length,
    hostPaths: hidden.filter(path => present(`${at}/root${path}`)).length,
  }
}

const processes = (path: string) => text(`${path}/cgroup.procs`).split('\n').filter(Boolean).map(Number)

/** Read the controls that the kernel applies to the worker and to its helper. Throws unless both are alive. */
export function readLive(id: string, marker: string, hidden: readonly string[], system = native): Live {
  const supervisor = Number(system.docker('container', 'inspect', '--format', '{{.State.Pid}}', id))
  const at = `${system.proc}/${supervisor}`, group = text(`${at}/cgroup`).replace(/^0::/, '')
  const path = system.cgroup + group, listed = processes(path)
  const child = (parent: number) => listed.filter(pid => stat(system, pid).parent === parent)
  const [worker, ...more] = child(supervisor), [helper] = worker ? child(worker) : []
  if (!id || !group.includes(id) || listed.length !== 3 || !worker || !helper || more.length) {
    throw new Error('worker and helper not both alive')
  }
  const command = readFileSync(`${at}/cmdline`, 'utf8').split('\0').filter(Boolean)
  // Only the first process of a namespace takes the others with it.
  if (command.at(-2) !== 'supervisor' || pairs(text(`${at}/status`), ':').NSpid?.split(/\s+/).at(-1) !== '1') {
    throw new Error('no supervisor')
  }
  const events = pairs(text(`${path}/memory.events.local`), ' ')
  const live = {
    reader: randomUUID(), boot: bootOf(system), group,
    memoryMax: text(`${path}/memory.max`), swapMax: text(`${path}/memory.swap.max`),
    cpuMax: text(`${path}/cpu.max`), pidsMax: text(`${path}/pids.max`),
    memory: { max: Number(events.max), oom: Number(events.oom), killed: Number(events.oom_kill) },
    throttled: Number(pairs(text(`${path}/cpu.stat`), ' ').nr_throttled),
    endsAtMs: Number(command.at(-1)),
    inputHash: sha256(readFileSync(`${system.proc}/${worker}/root/input/source.txt`, 'utf8')),
    supervisor: { pid: supervisor, start: stat(system, supervisor).start },
    worker: member(system, worker, supervisor, marker, hidden), helper: member(system, helper, supervisor, marker, hidden),
  }
  // A process that ended during the reading leaves empty places that look like missing paths.
  if (processes(path).join() !== listed.join() || [live.supervisor, live.worker, live.helper].some(({ pid, start }) => {
    const now = stat(system, pid)
    return now.start !== start || now.state === 'Z' || now.state === 'X'
  })) throw new Error('tree changed while it was read')
  return { ...live, nowMs: system.now() }
}

/**
 * Count what is left of one recorded run. An absent container alone proves nothing. Its group must be gone or
 * reported as unpopulated by the kernel, and the recorded processes must be gone too. Returns null if the readings disagree. Throws if anything is unreadable.
 */
export function readTree({ id, group, members }: Recorded, system = native): TreeCount | null {
  if (!/^[0-9a-f]{64}$/.test(id) || !group.includes(id) || members.length < 3) return null
  const fromMs = system.now()
  const known = system.docker('container', 'ls', '--all', '--no-trunc', '--filter', `id=${id}`, '--format', '{{.ID}}').trim()
  if (known !== '' && known !== id) return null
  const path = system.cgroup + group, listed = ifExists(() => processes(path))
  if (listed ? !listed.length && ifExists(() => pairs(text(`${path}/cgroup.events`), ' ').populated) !== '0' : present(path)) return null
  const alive = members.map(({ pid, start }) => {
    const now = ifExists(() => stat(system, pid))
    return now !== null && now.start === start && now.state !== 'Z' && now.state !== 'X'
  })
  return {
    reader: randomUUID(), boot: bootOf(system), fromMs, nowMs: system.now(), alive,
    members: Math.max(listed?.length ?? 0, alive.filter(Boolean).length),
    // The daemon never gives an identity twice. A removed container cannot start or take in a process.
    sealed: known === '',
  }
}

/** Read the required host features. This starts no container. */
export function readFeatures(system = native): Features {
  const info = JSON.parse(system.docker('info', '--format', '{{json .}}'))
  return {
    boot: bootOf(system),
    supported: info.OSType === 'linux' && info.CgroupVersion === '2' &&
      ['MemoryLimit', 'SwapLimit', 'CpuCfsQuota', 'PidsLimit'].every(name => info[name] === true),
  }
}

if (import.meta.main) {
  const [mode, query = '{}'] = process.argv.slice(2), asked = JSON.parse(query)
  const answer = mode === 'features' ? readFeatures()
    : mode === 'live' ? readLive(asked.id, asked.marker, asked.hidden)
      : mode === 'tree' ? readTree(asked) : null
  process.stdout.write(JSON.stringify(answer))
}
