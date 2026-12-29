// Offline by default. See LINUX.md before using --disposable-host.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { finish, type Tree } from '../src/cleanup.ts'
import { prepare, type Observation } from '../src/profile.ts'
import { qualifyProfile, type DisposableHost } from './host-profile.mts'
import { daemon, sha256, type Features, type Live, type Member, type Recorded, type TreeCount } from './linux-observer.mts'
import { blocked, build, loseParent, release } from './linux-worker.mts'

type Request = Parameters<typeof prepare>[0]
type Run = (file: string, args: readonly string[]) => Promise<string>
type User = { uid: number, gid: number }
/** Everything that this check can touch. A world is complete, so a missing part never falls back to the real one. */
export type World = {
  /** Run one program to completion within the time limit, or reject. */
  run(file: string, args: readonly string[], timeoutMs: number): Promise<string>
  now(): number
  sleep(ms: number): Promise<unknown>
  user: User
  env: Record<string, string | undefined>
  /** Write the image files and an empty client configuration, and return their directory. */
  stage(run: Run): Promise<string>
  unstage(): void
}

export const marker = 'AIUR_DISPOSABLE_HOST_CHECK'
export const source = 'fixture build\n'
const caps = { memoryBytes: String(256 * 1024 * 1024), cpuMillis: 500, processes: 64 }
const times = {
  /** One budget for everything. The last parts of it are kept for cancellation and removal. */
  totalMs: 120_000, cancelReserveMs: 35_000, clearReserveMs: 20_000, commandMs: 15_000,
  /** The control run, how late a tree may end, and the largest unseen gap before its deadline. */
  controlMs: 12_000, graceMs: 5_000, gapMs: 750,
  /** How old the control evidence may be at admission, and how long the last reading of the waiting tree may take. */
  controlFreshMs: 30_000, rereadMs: 1_500,
  /** How far the clock of a reader may differ from the one here. */
  skewMs: 250,
}
const file = (name: string) => resolve(import.meta.dirname, name)
const identity = /^[0-9a-f]{64}$/
/** Docker prints an image with or without `sha256:`. One form keeps two answers comparable. */
function digest(text: string) {
  const id = text.trim().replace(/^sha256:/, '')
  if (!identity.test(id)) throw new Error('no image identity')
  return `sha256:${id}`
}

/** The complete image except its input: Node, the libraries it has loaded and the worker. */
export function contents(): [from: string, to: string][] {
  const { sharedObjects } = process.report.getReport() as { sharedObjects: string[] }
  return [[process.execPath, '/runtime/node'], [file('linux-worker.mts'), '/runtime/worker.mts'],
    ...sharedObjects.filter(path => path.startsWith('/')).map((path): [string, string] => [path, path])]
}

/** Copy the image files into a new directory and pack them. Only the native world uses this. */
export function staging(files: ReturnType<typeof contents>): Pick<World, 'stage' | 'unstage'> {
  let work: string | undefined
  return {
    async stage(run) {
      work = mkdtempSync(join(tmpdir(), 'aiur-sandbox-'))
      const image = join(work, 'image')
      mkdirSync(join(image, 'input'), { recursive: true })
      mkdirSync(join(work, 'config'))
      for (const [from, to] of files) {
        mkdirSync(dirname(join(image, to)), { recursive: true })
        copyFileSync(from, join(image, to))
        chmodSync(join(image, to), 0o755)
      }
      writeFileSync(join(image, 'input/source.txt'), source)
      await run('tar', ['--create', '--file', join(work, 'image.tar'), '--directory', image, '--owner=0', '--group=0',
        '--numeric-owner', '--mode=u=rwX,go=rX', '.'])
      return work
    },
    unstage() { if (work) rmSync(work, { recursive: true, force: true }) },
  }
}

/** Limits for a whole container. They hold for each process in it, however it was started. */
export function settings(name: string, image: string, { uid, gid }: User, endsAtMs: number) {
  return ['run', '--detach', '--rm', '--pull', 'never', '--name', name,
    '--memory', caps.memoryBytes, '--memory-swap', caps.memoryBytes, '--cpus', String(caps.cpuMillis / 1000),
    '--pids-limit', String(caps.processes), '--network', 'none', '--ipc', 'none', '--read-only',
    '--user', `${uid}:${gid}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--log-driver', 'json-file', '--log-opt', 'max-size=64k', image,
    // Without the flag, a signal from the same user would open a debugger in the supervisor.
    '/runtime/node', '--disable-sigusr1', '/runtime/worker.mts', 'supervisor', String(endsAtMs)]
}

const workspace = (inputHash: string) => `fixture-${inputHash}`
const profile = (processes: string, unprivileged: boolean, user: string) => sha256(JSON.stringify({ processes, unprivileged, user }))
/** What this host was seen to do with a limit, which a value alone cannot show. */
export type Proof = { memory: boolean, cpu: boolean, lateMs: number }
/** The tree itself hit its own cap after `before`. A process lost to pressure on the whole host is not enough. */
export const actedOnMemory = (before: Live, after: Live) =>
  before.memory.oom === 0 && before.memory.killed === 0 &&
  after.memory.max > before.memory.max && after.memory.oom > 0 && after.memory.killed > 0

/**
 * Turn kernel readings into the controls they prove. No value is copied from the request except its identity.
 * `asked` is the end that was requested for this tree. The proof may come from the control tree, the values never do.
 */
export function observation(request: Request, binding: string, live: Live, member: Member, asked: number, proof: Proof): Observation {
  const [quota, period] = live.cpuMax.split(' ').map(Number)
  const closed = member.writable === 0 && member.hostPaths === 0
  return {
    target: request.target, binding, expiresAtMs: request.deadlineMs,
    effective: {
      workspaceRef: workspace(live.inputHash), profileHash: profile(live.pidsMax, member.unprivileged, member.user),
      access: closed ? 'read' : 'workspace', network: member.offline ? 'none' : 'approved',
      ...(live.memoryMax !== 'max' && { memoryBytes: live.memoryMax }),
      ...(quota && period && { cpuMillis: quota / period * 1000 }),
      // A supervisor that was given another end moves the observed deadline by the same amount.
      deadlineMs: request.deadlineMs + live.endsAtMs - asked,
    },
    enforcement: {
      ...(closed && { access: 'tree' }), ...(member.offline && { network: 'tree' }),
      // A limit counts only once this host was seen to act on it.
      ...(live.swapMax === '0' && proof.memory && { memoryBytes: 'tree' }),
      ...(proof.cpu && { cpuMillis: 'tree' }),
      ...(member.bound && proof.lateMs >= 0 && proof.lateMs <= times.graceMs && { deadlineMs: 'tree' }),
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
export function optedIn(args: readonly string[], env: World['env'], platform: string, { uid, gid }: User) {
  return args.join() === '--disposable-host' && platform === 'linux' && uid > 0 && gid > 0 &&
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
}

type ParentLoss = { parentGone: boolean, helperAlive: boolean, retained: boolean }
/** A qualified tree also needs the slot kept after parent loss, one release and nothing left on the host. */
export function verdict<K extends string>(kind: K, { parentGone, helperAlive, retained }: ParentLoss, once: boolean, removed: boolean) {
  return kind !== 'qualified' || parentGone && helperAlive && retained && once && removed ? kind : 'unqualified'
}

/** Why the control run failed. Any other error is reported without its text. */
class ControlFault extends Error {}
/** One tree that waits for its release, as it was read then. */
type Held = { id: string, asked: number, seen: Live, recorded: Recorded }

async function exercise(kind: DisposableHost['kind'], world: World) {
  const started = world.now(), end = started + times.totalMs, binding = randomBytes(16).toString('hex')
  const name = `aiur-sandbox-${binding}`, controlName = `${name}-control`, tag = `aiur-sandbox:${binding}`
  // Work must stop early enough to leave time for cancellation, and cancellation for removal.
  let limit = end - times.cancelReserveMs
  const run: Run = async (program, args) => {
    const left = Math.min(times.commandMs, limit - world.now())
    if (left <= 0) throw new Error('time budget spent')
    const answer = await world.run(program, args, left)
    if (world.now() > limit) throw new Error('late answer')
    return answer
  }
  const observe = async <T,>(mode: string, query = {}): Promise<T> =>
    JSON.parse(await run(process.execPath, [file('linux-observer.mts'), mode, JSON.stringify(query)]))
  /** Take a reading only if its own times fall into the time that passed here. */
  async function timed<T extends { fromMs?: number, nowMs: number } | null>(mode: string, query: object) {
    const before = world.now(), seen = await observe<T>(mode, query)
    if (seen && !((seen.fromMs ?? seen.nowMs) >= before - times.skewMs && seen.nowMs <= world.now() + times.skewMs)) {
      throw new ControlFault('reader clock differs')
    }
    return seen
  }
  /** Repeat a read until it is conclusive, at most `tries` times. */
  async function until<T>(tries: number, read: () => Promise<T>, done: (value: T) => boolean) {
    let value = await read()
    while (!done(value) && --tries > 0) {
      await world.sleep(100)
      value = await read()
    }
    return value
  }

  const features = await observe<Features>('features').catch(() => null)
  const boot = features?.boot || 'unknown', grant = `grant-${binding}`
  const treeEnd = end - times.clearReserveMs
  const request = {
    target: { kind: 'local', host: 'disposable-linux', boot, grant },
    workspaceRef: workspace(sha256(source)), profileHash: profile(String(caps.processes), true, `${world.user.uid}:${world.user.gid}`),
    access: 'read', network: 'none', memoryBytes: caps.memoryBytes, cpuMillis: caps.cpuMillis,
    deadlineMs: treeEnd + times.graceMs,
  } as const satisfies Request

  const capacity = reservation(grant)
  let work: string | undefined, imageId = '', fault: string | undefined, usedBy: string | undefined
  let control: { proof: Proof, atMs: number } | undefined, measured: Held | undefined, live: Live | undefined
  let parentLoss: ParentLoss = { parentGone: false, helperAlive: false, retained: false }
  /** Requests to create something that got no clear answer. Docker may still act on them later. */
  const unresolved = new Set<string>()
  /** Full identities that Docker gave in its answers, with the tree that was read for each. */
  const trees = new Map<string, Recorded | null>()

  const docker = (...args: string[]) => {
    if (!work) throw new Error('no client configuration')
    // An empty client configuration keeps logins and proxy settings out.
    return run('docker', ['--config', join(work, 'config'), ...daemon, ...args])
  }
  async function launch(as: string, endsAtMs: number) {
    unresolved.add(as)
    const id = (await docker(...settings(as, imageId, world.user, endsAtMs))).trim()
    if (!identity.test(id)) throw new Error('no container identity')
    trees.set(id, null)
    unresolved.delete(as)
    return id
  }
  /** Each call is a new process that shares no state with the last one. Another boot invalidates the reading. */
  async function count(of: Recorded) {
    const seen = await timed<TreeCount | null>('tree', of)
    if (seen && seen.boot !== boot) throw new ControlFault('another boot')
    return seen
  }
  const empty = (seen: TreeCount | null) => seen !== null && seen.sealed && seen.members === 0
  /** Read the kernel's view of one tree now. */
  async function read(id: string) {
    const seen = await timed<Live>('live', {
      id, marker, hidden: [import.meta.dirname, work, '/home', '/root', '/etc/passwd', '/run/docker.sock', '/var/run/docker.sock'],
    })
    if (seen.boot !== boot) throw new ControlFault('another boot')
    const members = [seen.supervisor, seen.worker, seen.helper].map(({ pid, start }) => ({ pid, start }))
    return { seen, recorded: { id, group: seen.group, members } }
  }
  /** Read a tree that waits. The output is read last, so a build that began meanwhile would show. */
  async function readBlocked(id: string) {
    const now = await read(id)
    if (await docker('logs', id) !== blocked + '\n') throw new ControlFault('tree did not wait')
    return now
  }
  /** Start one complete tree that builds nothing yet, and read it. */
  async function hold(as: string, asked: number) {
    const id = await launch(as, asked)
    await until(100, () => docker('logs', id), text => text.endsWith('\n'))
    const now = await readBlocked(id)
    trees.set(id, now.recorded)
    return { id, asked, ...now }
  }
  /** Let exactly this container build. */
  const letGo = ({ id }: Held) => docker('kill', '--signal', release, id)
  const sameTree = (a: Recorded, b: Recorded) => JSON.stringify(a) === JSON.stringify(b)
  /** Wait for the build, then read the same processes again. */
  async function look(held: Held) {
    const text = await until(100, () => docker('logs', held.id), lines => lines.split('\n').length === 3)
    const { seen, recorded } = await read(held.id)
    if (!sameTree(recorded, held.recorded)) throw new ControlFault('another tree')
    const result = JSON.parse(text.split('\n')[1]!)
    return {
      seen, memory: actedOnMemory(held.seen, seen), cpu: seen.throttled > 0,
      built: result.built === build(source) && result.signal === 'SIGKILL',
      inputsUnchanged: result.refused === true && seen.inputHash === sha256(source),
    }
  }
  /** Both members under the same requested controls, or null. */
  function bound(seen: Live, asked: number, proof: Proof) {
    const { worker, helper } = seen
    if (worker.markerSeen !== false || helper.markerSeen !== false) return null
    const [observed, other] = [worker, helper].map(member => observation(request, binding, seen, member, asked, proof))
    const [first, second] = [observed!, other!].map(each => prepare(request, each, world.now()))
    return first!.kind === 'bound' && second!.kind === 'bound' && first!.effectiveHash === second!.effectiveHash ? observed! : null
  }

  /** Watch one tree that nobody touches. Every reading before the deadline must be whole. Return how late it was gone. */
  async function outlast(of: Recorded, asked: number, inspector: string) {
    let whole = 0
    for (;;) {
      const seen = await count(of)
      if (seen?.reader === inspector) throw new ControlFault('no independent reader')
      if ((seen?.nowMs ?? world.now()) < asked) {
        if (!seen || seen.sealed || seen.members !== 3 || !seen.alive.every(Boolean)) {
          throw new ControlFault('control tree not whole until its deadline')
        }
        whole = seen.fromMs
      } else {
        if (whole < asked - times.gapMs) throw new ControlFault('control deadline not watched closely')
        if (seen && empty(seen)) return seen.nowMs - asked
        if (world.now() > asked + times.graceMs) throw new ControlFault('control tree outlived its deadline')
      }
      await world.sleep(100)
    }
  }
  /** Prove every control on a tree of its own. Nothing here is taken from what was asked. */
  async function runControl() {
    work = await world.stage(run)
    unresolved.add(tag)
    imageId = digest(await docker('import', join(work, 'image.tar'), tag))
    unresolved.delete(tag)
    const held = await hold(controlName, world.now() + times.controlMs)
    // The settings must be right before the build too. Whether the host acts on them shows only afterwards.
    if (!bound(held.seen, held.asked, { memory: true, cpu: true, lateMs: 0 })) throw new ControlFault('control settings not observed')
    await letGo(held)
    const { seen, memory, cpu, built, inputsUnchanged } = await look(held)
    if (!built || !inputsUnchanged) throw new ControlFault('control build failed')
    const proof = { memory, cpu, lateMs: await outlast(held.recorded, held.asked, seen.reader) }
    if (!bound(seen, held.asked, proof)) throw new ControlFault('control limits not observed')
    return { proof, atMs: world.now() }
  }

  /**
   * Remove exactly what Docker said that it created. A name or tag alone identifies nothing, so a request
   * without a clear answer is left alone and reported as unknown. Its tree still ends at its own deadline.
   */
  async function clear() {
    limit = end
    // One failed removal must not prevent the next one. Only the last look decides.
    const attempt = async (removal: () => Promise<unknown>) => { await removal().catch(() => {}) }
    const listed = async (kind: 'container' | 'image') =>
      (await docker(kind, 'ls', '--all', '--no-trunc', '--quiet')).split('\n').filter(Boolean).map(id => {
        if (kind === 'image') return digest(id)
        if (!identity.test(id)) throw new Error('no container identity')
        return id
      })
    try {
      const gone = await until(10, async () => {
        const containers = (await listed('container')).filter(id => trees.has(id))
        for (const id of containers) await attempt(() => docker('container', 'rm', '--force', id))
        const images = (await listed('image')).filter(id => id === imageId)
        for (const id of images) await attempt(() => docker('image', 'rm', id))
        return containers.length + images.length === 0
      }, Boolean)
      if (!gone) return 'incomplete'
      for (const tree of trees.values()) if (!tree || !empty(await until(5, () => count(tree), empty))) return 'unknown'
      return unresolved.size ? 'unknown' : 'confirmed'
    } catch { return 'unknown' }
  }

  const host: DisposableHost = {
    kind, capacity,
    async probe() {
      let observed: Observation | null = null
      if (features?.supported === true) {
        try {
          control = await runControl()
          // The measured tree waits from here on. Its own values decide, never those of the control tree.
          measured = await hold(name, treeEnd)
          observed = bound(measured.seen, treeEnd, control.proof)
        } catch (error) {
          fault = error instanceof ControlFault ? error.message : `${control ? 'measured' : 'control'} evidence unavailable`
        }
      }
      return { observed, nowMs: world.now(), prerequisite: observed !== null, markerPresent: marker in world.env }
    },
    async admit(_, decide) {
      // The last look before the release: this host, and the very tree that waits.
      const now = await observe<Features>('features'), before = world.now()
      const { seen, recorded } = await readBlocked(measured!.id), nowMs = world.now()
      const valid = now.supported && now.boot === boot && sameTree(recorded, measured!.recorded) &&
        nowMs - control!.atMs <= times.controlFreshMs && nowMs - before <= times.rereadMs
      const observed = valid ? bound(seen, treeEnd, control!.proof) : null
      const { result, use } = decide({ observed, attempt: binding, nowMs, ...(usedBy && { usedBy }) })
      if (use) usedBy = use.attempt
      return result
    },
    async start() {
      await letGo(measured!)
      return { worker: 'worker' }
    },
    async inspect(tree) {
      const of = measured!.recorded, { seen, memory, cpu, built, inputsUnchanged } = await look(measured!)
      live = seen
      // Its own memory and CPU events count here. Only the deadline is known from the control tree.
      const proof = { memory, cpu, lateMs: control!.proof.lateMs }

      // Only the supervisor ends its own worker. The helper is still there, so the reservation must hold.
      await docker('kill', '--signal', loseParent, of.id)
      const left = await until(20, () => count(of), now => now?.alive[1] === false)
      const early = await finish(tree, {
        async stop() {},
        async observe() { return stateOf(tree, await count(of)) },
      }, capacity)
      parentLoss = {
        parentGone: left?.alive[1] === false, helperAlive: left?.alive[2] === true,
        retained: early.kind === 'observed' && !early.treeEmpty && !early.released && capacity.count === 0,
      }

      const about = (role: string, member: Member) => ({
        id: role, markerSeen: member.markerSeen, observed: observation(request, binding, seen, member, treeEnd, proof),
      })
      return { reader: seen.reader, nowMs: seen.nowMs, built, inputsUnchanged, worker: about('worker', seen.worker), helper: about('helper', seen.helper) }
    },
    // Docker then removes the container by itself, which is the state that reopen waits for.
    async stop() {
      limit = end - times.clearReserveMs
      await docker('kill', measured!.id)
    },
    async reopen(tree) {
      const seen = await until(25, () => count(measured!.recorded), empty)
      if (!seen) throw new Error('tree not readable')
      return { reader: seen.reader, tree: stateOf(tree, seen)! }
    },
  }
  const stateOf = (tree: Tree, seen: TreeCount | null) =>
    seen && { ...tree, boot: seen.boot, members: seen.members, sealed: seen.sealed }

  const before = world.env[marker]
  world.env[marker] = 'synthetic'
  let result, removal: 'confirmed' | 'incomplete' | 'unknown' = 'confirmed'
  try {
    result = await qualifyProfile(request, binding, host)
  } finally {
    if (before === undefined) delete world.env[marker]
    else world.env[marker] = before
    if (work) removal = await clear()
    try { world.unstage() } catch { removal = 'incomplete' }
  }
  // Ask again as a caller that lost the reply would. The stored receipt answers without a second release.
  const tree = { host: request.target.host, boot, grant, binding }
  const replay = result.cleanup && await finish(tree, { async stop() {}, async observe() { return null } }, capacity)
  const once = replay?.kind === 'observed' && replay.released && capacity.count === 1
  // The control passed, but the waiting tree was not as asked. It was removed without ever building.
  if (control && !result.cleanup) fault ??= 'measured worker not admitted'
  const final = fault ? 'unqualified' : verdict(result.kind, parentLoss, once, removal === 'confirmed')
  return {
    kind: final, reason: fault ?? (final === result.kind ? result.reason : 'parent loss, release or removal unconfirmed'),
    host: kind, limits: { ...caps, ...times }, control: control?.proof ?? null,
    ...(live && { observed: { memory: live.memory, throttled: live.throttled } }),
    ...(result.cleanup && { parentLoss, cancelled: result.cancelled, cleanup: result.cleanup.kind }),
    ...(work && { releases: capacity.count, removal }), elapsedMs: world.now() - started,
  }
}

/** Exercise the order in a world of fakes. It has no path to a real program and can never qualify a host. */
export async function simulate(world: World) {
  for (const part of ['run', 'now', 'sleep', 'user', 'env', 'stage', 'unstage'] as const) {
    if (!world[part]) throw new TypeError(`simulation without ${part}`)
  }
  if (world.env === process.env) throw new TypeError('simulation with the real environment')
  return exercise('simulated', world)
}

/** The only path to real programs. It takes nothing but the arguments and checks the opt-in itself. */
export async function qualifyHost(args: readonly string[]) {
  const user = { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 }
  if (!optedIn(args, process.env, process.platform, user)) {
    return { kind: 'unsupported', reason: 'no opt-in on a disposable runner', host: 'native' } as const
  }
  return exercise('native', {
    run: (program, given, timeout) => new Promise((done, fail) => {
      execFile(program, given, { encoding: 'utf8', timeout, killSignal: 'SIGKILL' }, (error, stdout, stderr) => {
        if (!error) return done(stdout)
        // For the person at the disposable host. The result itself never contains this text.
        console.error(`${program} failed: ${(stderr.trim() || error.message).slice(0, 400)}`)
        fail(error)
      })
    }),
    // Cannot jump. If the host clock does, the readings disagree with it and prove nothing.
    now: () => Math.floor(performance.timeOrigin + performance.now()),
    sleep, user, env: process.env, ...staging(contents()),
  })
}

if (import.meta.main) {
  const result = await qualifyHost(process.argv.slice(2))
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = { qualified: 0, unqualified: 1, unsupported: 2 }[result.kind]
}
