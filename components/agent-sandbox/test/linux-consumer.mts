// Offline by default. See LINUX.md before using --disposable-host.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { finish, type Tree } from '../src/cleanup.ts'
import type { Observation, prepare } from '../src/profile.ts'
import { qualifyProfile, type DisposableHost } from './host-profile.mts'
import { daemon, sha256, type Features, type Live, type Member, type Recorded, type TreeCount } from './linux-observer.mts'
import { build } from './linux-worker.mts'

type Request = Parameters<typeof prepare>[0]
/** Run one program to completion, or reject. Every call has a time limit. */
export type Execute = (file: string, args: readonly string[]) => Promise<string>
export type Clock = { now(): number, sleep(ms: number): Promise<unknown> }

const execute: Execute = (file, args) => new Promise((done, fail) => {
  execFile(file, args, { encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' }, (error, stdout, stderr) => {
    if (!error) return done(stdout)
    // For the person at the disposable host. The result itself never contains this text.
    console.error(`${file} failed: ${(stderr.trim() || error.message).slice(0, 400)}`)
    fail(error)
  })
})
const wall: Clock = { now: Date.now, sleep }

export const marker = 'AIUR_DISPOSABLE_HOST_CHECK'
export const source = 'fixture build\n'
const caps = { memoryBytes: String(256 * 1024 * 1024), cpuMillis: 500, processes: 64 }
/** The whole job, the short control run, and how late the host may be in ending a tree. */
const times = { jobMs: 120_000, controlMs: 12_000, graceMs: 5_000 }
const file = (name: string) => resolve(import.meta.dirname, name)

/** The complete image except its input: Node, the libraries it has loaded and the worker. */
export function contents(): [from: string, to: string][] {
  const { sharedObjects } = process.report.getReport() as { sharedObjects: string[] }
  return [[process.execPath, '/runtime/node'], [file('linux-worker.mts'), '/runtime/worker.mts'],
    ...sharedObjects.filter(path => path.startsWith('/')).map((path): [string, string] => [path, path])]
}

/** Limits for a whole container. They hold for each process in it, however it was started. */
export function settings(name: string, image: string, user: string, endsAtMs: number) {
  return ['run', '--detach', '--rm', '--pull', 'never', '--name', name,
    '--memory', caps.memoryBytes, '--memory-swap', caps.memoryBytes, '--cpus', String(caps.cpuMillis / 1000),
    '--pids-limit', String(caps.processes), '--network', 'none', '--ipc', 'none', '--read-only',
    '--user', user, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--log-driver', 'json-file', '--log-opt', 'max-size=64k', image,
    // Without the flag, a signal from the same user would open a debugger in the supervisor.
    '/runtime/node', '--disable-sigusr1', '/runtime/worker.mts', 'supervisor', String(endsAtMs)]
}

/** Turn kernel readings into the controls they prove. Anything unproven keeps no tree-wide enforcement. */
export function observation(request: Request, binding: string, live: Live, member: Member, lateMs?: number): Observation {
  const [quota, period] = live.cpuMax.split(' ').map(Number)
  const latest = live.endsAtMs + times.graceMs, inTime = latest <= request.deadlineMs
  const closed = member.writable === 0 && member.hostPaths === 0
  const hardened = member.unprivileged && live.pidsMax === String(caps.processes)
  return {
    target: request.target, binding, expiresAtMs: request.deadlineMs,
    effective: {
      workspaceRef: request.workspaceRef, profileHash: hardened ? request.profileHash : 'unverified',
      access: closed ? 'read' : 'workspace', network: member.offline ? 'none' : 'approved',
      ...(live.memoryMax !== 'max' && { memoryBytes: live.memoryMax }),
      ...(quota && period && { cpuMillis: quota / period * 1000 }),
      // The tree may end before the requested deadline, never after it.
      deadlineMs: inTime ? request.deadlineMs : latest,
    },
    enforcement: {
      ...(closed && { access: 'tree' }), ...(member.offline && { network: 'tree' }),
      // A limit counts only once this host was seen to act on it.
      ...(live.swapMax === '0' && live.outOfMemory > 0 && { memoryBytes: 'tree' }),
      ...(live.throttled > 0 && { cpuMillis: 'tree' }),
      ...(inTime && member.bound && lateMs !== undefined && { deadlineMs: 'tree' }),
    },
  }
}

/** Keeps one reservation in memory. The first release stores the receipt and later ones return it. */
export function reservation(grant: string) {
  let receipt: Tree | null = null, count = 0
  return {
    get count() { return count },
    async released() { return receipt },
    async release(tree: Tree) {
      if (tree.grant !== grant) throw new Error('other grant')
      if (!receipt) { receipt = tree; count++ }
      return receipt
    },
  }
}

/** The flag states intent. The runner variables stop a run on a personal machine by mistake. */
export function optedIn(args: readonly string[], env: NodeJS.ProcessEnv, platform: string) {
  return args.join() === '--disposable-host' && platform === 'linux' &&
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
}

type ParentLoss = { parentGone: boolean, helperAlive: boolean, retained: boolean }
/** A qualified tree also needs the slot kept after parent loss, one release and nothing left on the host. */
export function verdict<K extends string>(kind: K, { parentGone, helperAlive, retained }: ParentLoss, once: boolean, removed: boolean) {
  return kind !== 'qualified' || parentGone && helperAlive && retained && once && removed ? kind : 'unqualified'
}

/**
 * Qualify one fixed worker and helper on this machine. Nothing runs unless `disposable` is true.
 * A replaced `run`, `clock` or `files` is a simulation and can never qualify a host.
 */
export async function consume({ disposable, run = execute, clock = wall, files, uid = process.getuid?.() ?? 0, gid = process.getgid?.() ?? 0 }: {
  disposable: boolean, run?: Execute, clock?: Clock, files?: ReturnType<typeof contents>, uid?: number, gid?: number
}) {
  const started = clock.now(), binding = randomBytes(16).toString('hex')
  const name = `aiur-sandbox-${binding}`, image = `aiur-sandbox:${binding}`
  const observe = async <T,>(mode: string, query = {}): Promise<T> =>
    JSON.parse(await run(process.execPath, [file('linux-observer.mts'), mode, JSON.stringify(query)]))
  const features = disposable && uid > 0 ? await observe<Features>('features').catch(() => null) : null
  const ready = features?.supported === true

  const boot = features?.boot ?? 'unknown', grant = `grant-${binding}`
  const request = {
    target: { kind: 'local', host: 'disposable-linux', boot, grant },
    workspaceRef: 'fixture-build', profileHash: sha256(settings('', '', '', 0).join('\n')),
    access: 'read', network: 'none', memoryBytes: caps.memoryBytes, cpuMillis: caps.cpuMillis,
    deadlineMs: started + times.jobMs,
  } as const satisfies Request
  const { target, ...effective } = request
  // What this host is asked to apply. The worker and helper are read again from the kernel once they run.
  const planned: Observation = {
    target, binding, expiresAtMs: request.deadlineMs, effective,
    enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
  }

  const work = mkdtempSync(join(tmpdir(), 'aiur-sandbox-')), config = join(work, 'config'), stage = join(work, 'image')
  // An empty client configuration keeps logins and proxy settings out.
  const docker = (...args: string[]) => run('docker', ['--config', config, ...daemon, ...args])
  const capacity = reservation(grant)
  let touched = false, usedBy: string | undefined, id = '', recorded: Recorded | undefined
  let live: Live | undefined, lateMs: number | undefined
  let parentLoss: ParentLoss = { parentGone: false, helperAlive: false, retained: false }

  /** Repeat a read until it is conclusive, at most `tries` times. */
  async function until<T>(tries: number, read: () => Promise<T>, done: (value: T) => boolean) {
    let value = await read()
    while (!done(value) && --tries > 0) {
      await clock.sleep(200)
      value = await read()
    }
    return value
  }
  /** Each call is a new process that shares no state with the last one. */
  const count = (of: Recorded) => observe<TreeCount | null>('tree', of)
  const empty = (seen: TreeCount | null) => seen !== null && seen.sealed && seen.members === 0
  const treeOf = (tree: Tree, seen: TreeCount) => ({ ...tree, boot: seen.boot, members: seen.members, sealed: seen.sealed })

  async function prepareImage() {
    mkdirSync(join(stage, 'input'), { recursive: true })
    mkdirSync(config)
    for (const [from, to] of files ?? contents()) {
      mkdirSync(dirname(join(stage, to)), { recursive: true })
      copyFileSync(from, join(stage, to))
      chmodSync(join(stage, to), 0o755)
    }
    writeFileSync(join(stage, 'input/source.txt'), source)
    await run('tar', ['--create', '--file', `${stage}.tar`, '--directory', stage, '--owner=0', '--group=0',
      '--numeric-owner', '--mode=u=rwX,go=rX', '.'])
    await docker('import', `${stage}.tar`, image)
  }
  async function launch(as: string, endsAtMs: number) {
    const given = (await docker(...settings(as, image, `${uid}:${gid}`, endsAtMs))).trim()
    if (!/^[0-9a-f]{64}$/.test(given)) throw new Error('no container identity')
    return given
  }
  /** Wait for the build, then read both processes from outside. */
  async function look(of: string) {
    const line = await until(100, () => docker('logs', of), text => text.endsWith('\n'))
    const seen = await observe<Live>('live', {
      id: of, marker, hidden: [import.meta.dirname, work, '/home', '/root', '/etc/passwd', '/run/docker.sock', '/var/run/docker.sock'],
    })
    const members = [seen.supervisor, seen.worker, seen.helper].map(({ pid, start }) => ({ pid, start }))
    return { result: JSON.parse(line), seen, found: { id: of, group: seen.group, members } }
  }
  /** Leave one complete tree alone past its deadline. Return how late it was gone, if it ended on time. */
  async function outlastDeadline() {
    const endsAtMs = clock.now() + times.controlMs
    const { found } = await look(await launch(`${name}-control`, endsAtMs))
    let whole = 0, gone = 0
    const last = await until((times.controlMs + 2 * times.graceMs) / 200, () => count(found), seen => {
      if (seen?.alive.every(Boolean)) whole = seen.nowMs
      if (seen?.members === 0) gone ||= seen.nowMs
      return empty(seen)
    })
    if (!empty(last)) throw new Error('control tree still present')
    return whole >= endsAtMs - 2000 && gone >= endsAtMs && gone <= endsAtMs + times.graceMs ? gone - endsAtMs : undefined
  }
  /** Remove both containers and the image. They have names that only this run uses. */
  async function clear() {
    const left = async () => {
      const lists = [await docker('container', 'ls', '--all', '--quiet', '--filter', `name=${name}`), await docker('image', 'ls', '--quiet', image)]
      const [containers = [], images = []] = lists.map(ids => ids.split('\n').filter(Boolean))
      return { containers, images }
    }
    try {
      const { containers, images } = await left()
      if (containers.length) await docker('container', 'rm', '--force', ...containers)
      if (images.length) await docker('image', 'rm', '--force', image)
      const after = await left()
      return after.containers.length + after.images.length === 0
    } catch { return false }
  }

  const host: DisposableHost = {
    kind: run === execute && clock === wall && !files ? 'native' : 'simulated',
    capacity,
    async probe() {
      return { observed: ready ? planned : null, nowMs: clock.now(), prerequisite: ready, markerPresent: marker in process.env }
    },
    async admit(_, decide) {
      const now = await observe<Features>('features')
      const observed = now.boot === boot && now.supported ? planned : null
      const { result, use } = decide({ observed, attempt: binding, nowMs: clock.now(), ...(usedBy && { usedBy }) })
      if (use) usedBy = use.attempt
      return result
    },
    async start() {
      touched = true
      await prepareImage()
      // The control tree is gone before the measured one starts, so the slot never holds two.
      lateMs = await outlastDeadline()
      id = await launch(name, request.deadlineMs - times.graceMs)
      return { worker: 'worker' }
    },
    async inspect(tree) {
      const { result, seen, found } = await look(id)
      live = seen
      recorded = found

      // End only the parent. Its helper is still there, so the reservation must hold.
      await run('kill', ['-KILL', String(seen.worker.pid)])
      const left = await until(20, () => count(found), now => now?.alive[1] === false)
      const early = await finish(tree, {
        async stop() {},
        async observe() { const now = await count(found); return now && treeOf(tree, now) },
      }, capacity)
      parentLoss = {
        parentGone: left?.alive[1] === false, helperAlive: left?.alive[2] === true,
        retained: early.kind === 'observed' && !early.treeEmpty && !early.released && capacity.count === 0,
      }

      const about = (role: string, member: Member) =>
        ({ id: role, markerSeen: member.markerSeen, observed: observation(request, binding, seen, member, lateMs) })
      return {
        reader: seen.reader, nowMs: seen.nowMs,
        built: result.built === build(source) && result.signal === 'SIGKILL',
        inputsUnchanged: result.refused === true && seen.inputHash === sha256(source),
        worker: about('worker', seen.worker), helper: about('helper', seen.helper),
      }
    },
    // Docker then removes the container by itself, which is the state that reopen waits for.
    async stop() { await docker('kill', id || name) },
    async reopen(tree) {
      const of = recorded
      if (!of) throw new Error('tree was never read')
      const seen = await until(25, () => count(of), empty)
      if (!seen) throw new Error('tree not readable')
      return { reader: seen.reader, tree: treeOf(tree, seen) }
    },
  }

  const before = process.env[marker]
  process.env[marker] = 'synthetic'
  let result, removed = true
  try {
    result = await qualifyProfile(request, binding, host)
  } finally {
    if (before === undefined) delete process.env[marker]
    else process.env[marker] = before
    if (touched) removed = await clear()
    rmSync(work, { recursive: true, force: true })
  }
  // Ask again as a caller that lost the reply would. The stored receipt answers without a second release.
  const tree = { host: target.host, boot, grant, binding }
  const replay = result.cleanup && await finish(tree, { async stop() {}, async observe() { return null } }, capacity)
  const once = replay?.kind === 'observed' && replay.released && capacity.count === 1
  const kind = verdict(result.kind, parentLoss, once, removed)
  return {
    kind, reason: kind === result.kind ? result.reason : 'parent loss, release or removal unconfirmed',
    host: host.kind, limits: { ...caps, ...times },
    ...(live && { observed: { outOfMemory: live.outOfMemory, throttled: live.throttled, deadlineLateMs: lateMs ?? null } }),
    ...(result.cleanup && { parentLoss, cancelled: result.cancelled, cleanup: result.cleanup.kind, releases: capacity.count, removed }),
    elapsedMs: clock.now() - started,
  }
}

if (import.meta.main) {
  const result = await consume({ disposable: optedIn(process.argv.slice(2), process.env, process.platform) })
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = { qualified: 0, unqualified: 1, unsupported: 2 }[result.kind]
}
