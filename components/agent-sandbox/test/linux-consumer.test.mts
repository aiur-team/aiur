// Offline. Recorded files stand in for the kernel and a small fake for Docker, so nothing here certifies a host.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { contents, marker, observation, optedIn, qualifyHost, reservation, settings, simulate, source, staging, verdict, type World } from './linux-consumer.mts'
import { readFeatures, readLive, readTree, type System } from './linux-observer.mts'
import { blocked, build, loseParent, release, witness } from './linux-worker.mts'

type Box = { id: string, name: string, endsAt: number, group: string, supervisor: number, worker: number, helper: number, released: boolean }

/** One host with no real container. Time moves only when the consumer waits or runs a program. */
function machine(t: { after(done: () => void): void }) {
  const at = mkdtempSync(join(tmpdir(), 'aiur-linux-test-'))
  t.after(() => rmSync(at, { recursive: true, force: true }))
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(at, path)), { recursive: true })
    writeFileSync(join(at, path), text)
  }
  const drop = (path: string) => rmSync(join(at, path), { recursive: true, force: true })
  const link = (path: string, to: string) => { drop(path); mkdirSync(dirname(join(at, path)), { recursive: true }); symlinkSync(to, join(at, path)) }

  const boxes: Box[] = []
  const state = {
    now: 1_000_000, info: {} as object, output: {}, calls: [] as string[], sent: [] as string[], image: '', most: 0, measured: false, unbounded: 0,
    user: { uid: 1001, gid: 1001 }, builds: [] as string[],
    /** A step that gets no answer or a slow one, and the part of the run in which that happens. */
    lost: '', slow: '', slowMs: 0, during: 'any' as 'any' | 'control' | 'measured',
    stuck: false, lateMs: 40, helperEndsMs: 0, keepsImage: false, keepsContainer: '',
    /** How far the reader's clock is ahead, and which answers leave out the digest prefix of the image. */
    aheadMs: 0, bare: '', extra: '',
    /** A request without an answer that Docker carries out this much later. */
    delayedMs: 0, later: [] as { atMs: number, act: () => void }[],
    /** Change one tree when it starts to wait, or once its build is over. Or anything before a program runs. */
    control: (_: Box) => {}, patch: (_: Box) => {}, built: (_: Box) => {}, before: (_step: string) => {},
  }
  put('proc/sys/kernel/random/boot_id', 'boot-1\n')
  link('proc/self/ns/net', 'net:[1]')
  link('proc/self/ns/pid', 'pid:[1]')

  const process = (pid: number, parent: number, inside: number, space: string) => {
    put(`proc/${pid}/stat`, `${pid} (node (x) y) S ${parent} ${'0 '.repeat(17)}${pid}0 0 0\n`)
    put(`proc/${pid}/status`, `Name:\tnode\nUid:${`\t${state.user.uid}`.repeat(4)}\nGid:${`\t${state.user.gid}`.repeat(4)}\nNSpid:\t${pid}\t${inside}\nCapPrm:\t0000000000000000\n` +
      `CapEff:\t0000000000000000\nCapBnd:\t0000000000000000\nCapAmb:\t0000000000000000\nNoNewPrivs:\t1\n`)
    put(`proc/${pid}/environ`, `${witness}=set\0`)
    put(`proc/${pid}/net/dev`, 'Inter-| Receive\n face |bytes\n    lo: 0 0\n')
    put(`proc/${pid}/mountinfo`, '30 1 0:40 / / ro,relatime - overlay overlay rw\n31 30 8:1 /h /etc/hosts ro,relatime - ext4 /dev/sda1 rw\n' +
      '32 30 0:41 / /proc rw - proc proc rw\n')
    put(`proc/${pid}/root/input/source.txt`, source)
    link(`proc/${pid}/ns/net`, `net:[${space}]`)
    link(`proc/${pid}/ns/pid`, `pid:[${space}]`)
  }
  const start = (name: string, endsAt: number) => {
    const id = String(state.measured ? 2 : 1).repeat(64), supervisor = 4100 + state.calls.length * 10
    const box = { id, name, endsAt, group: `/system.slice/docker-${id}.scope`, supervisor, worker: supervisor + 1, helper: supervisor + 2, released: false }
    boxes.push(box)
    state.most = Math.max(state.most, boxes.length)
    fill(box)
    return box
  }
  /** Everything as it should be while the tree waits. */
  const fill = (box: Box) => {
    const group = `cgroup${box.group}`, space = box.id.slice(0, 2)
    put(`${group}/cgroup.procs`, `${box.supervisor}\n${box.worker}\n${box.helper}\n`)
    put(`${group}/cgroup.events`, 'populated 1\nfrozen 0\n')
    put(`${group}/memory.max`, '268435456\n')
    put(`${group}/memory.swap.max`, '0\n')
    put(`${group}/cpu.max`, '50000 100000\n')
    put(`${group}/pids.max`, '64\n')
    put(`${group}/memory.events.local`, 'low 0\nmax 0\noom 0\noom_kill 0\n')
    put(`${group}/cpu.stat`, 'usage_usec 9\nnr_periods 9\nnr_throttled 0\n')
    process(box.supervisor, 1, 1, space)
    process(box.worker, box.supervisor, 7, space)
    process(box.helper, box.worker, 14, space)
    put(`proc/${box.supervisor}/cgroup`, `0::${box.group}\n`)
    put(`proc/${box.supervisor}/cmdline`, ['/runtime/node', '/runtime/worker.mts', 'supervisor', box.endsAt, ''].join('\0'))
  }
  const end = (box: Box) => {
    for (const pid of [box.supervisor, box.worker, box.helper]) drop(`proc/${pid}`)
    drop(`cgroup${box.group}`)
    boxes.splice(boxes.indexOf(box), 1)
  }
  const pass = (ms: number) => {
    state.now += ms
    for (const due of state.later.filter(({ atMs }) => atMs <= state.now)) { state.later.splice(state.later.indexOf(due), 1); due.act() }
    for (const box of [...boxes]) {
      if (state.helperEndsMs && state.now >= box.endsAt - state.helperEndsMs) drop(`proc/${box.helper}`)
      if (state.now >= box.endsAt + state.lateMs) end(box)
    }
  }
  const find = (key: string) => {
    const box = boxes.find(({ id, name }) => key === id || key === name)
    if (!box) throw new Error('no such container')
    return box
  }
  const system: System = {
    proc: join(at, 'proc'), cgroup: join(at, 'cgroup'), now: () => state.now + state.aheadMs,
    docker(...args) {
      if (args[0] === 'info') return JSON.stringify({ OSType: 'linux', CgroupVersion: '2', MemoryLimit: true, SwapLimit: true,
        CpuCfsQuota: true, PidsLimit: true, ...state.info })
      if (args[1] === 'inspect') return `${find(args.at(-1)!).supervisor}\n`
      const id = args.find(arg => arg.startsWith('id='))!.slice(3)
      return boxes.filter(box => box.id === id).map(box => box.id + '\n').join('')
    },
  }

  const run: World['run'] = async (program, args, timeoutMs) => {
    // Every program gets a positive time that ends within the one budget.
    if (!(timeoutMs > 0 && timeoutMs <= 15_000 && state.now + timeoutMs <= 1_120_000)) state.unbounded++
    pass(100)
    const observing = args[0]?.endsWith('linux-observer.mts')
    const docker = program === 'docker' ? args.slice(4) : []
    if (docker.length) assert.deepEqual(args.slice(2, 4), ['--host', 'unix:///var/run/docker.sock'])
    const step = observing ? args[1]! : docker.length ? docker.slice(0, /container|image/.test(docker[0]!) ? 2 : 1).join(' ') : program
    if (step === 'run') state.measured = !docker[docker.indexOf('--name') + 1]!.endsWith('-control')
    const now = state.during === 'any' || state.during === (state.measured ? 'measured' : 'control')
    state.calls.push(step)
    state.before(step)
    if (now && state.slow === step) pass(state.slowMs)
    if (now && state.lost === step) {
      const act = step === 'run' ? () => { start(docker[docker.indexOf('--name') + 1]!, Number(docker.at(-1))) }
        : () => { state.image = `sha256:${'a'.repeat(64)}` }
      if (state.delayedMs) state.later.push({ atMs: state.now + state.delayedMs, act })
      throw new Error('no answer')
    }
    const query = observing && args[2] ? JSON.parse(args[2]) : {}
    switch (step) {
      case 'features': return JSON.stringify(readFeatures(system))
      case 'live': return JSON.stringify(readLive(query.id, query.marker, query.hidden, system))
      case 'tree': return JSON.stringify(readTree(query, system))
      case 'import': state.image = `sha256:${'a'.repeat(64)}`; return (state.bare === 'import' ? state.image.slice(7) : state.image) + '\n'
      case 'run': {
        const box = start(docker[docker.indexOf('--name') + 1]!, Number(docker.at(-1)))
        assert.ok(docker.some(arg => arg.replace(/^sha256:/, '') === state.image.slice(7)))
        ;(state.measured ? state.patch : state.control)(box)
        return box.id + '\n'
      }
      case 'logs':
        return blocked + '\n' + (find(docker[1]!).released
          ? JSON.stringify({ built: build(source), signal: 'SIGKILL', refused: true, ...state.output }) + '\n' : '')
      case 'kill': {
        assert.equal(program, 'docker')
        const box = find(docker.at(-1)!)
        state.sent.push(docker.slice(1).join(' ').replace(box.id, box.name.endsWith('-control') ? 'control' : 'measured'))
        if (docker[1] !== '--signal') { if (!state.stuck) end(box); return '' }
        if (docker[2] === release) {
          box.released = true
          state.builds.push(state.measured ? 'measured' : 'control')
          put(`cgroup${box.group}/memory.events.local`, 'low 0\nmax 5\noom 1\noom_kill 1\n')
          put(`cgroup${box.group}/cpu.stat`, 'usage_usec 9\nnr_periods 9\nnr_throttled 4\n')
          ;(state.measured ? state.built : state.control)(box)
          return ''
        }
        assert.equal(docker[2], loseParent)
        drop(`proc/${box.worker}`)
        put(`cgroup${box.group}/cgroup.procs`, `${box.supervisor}\n${box.helper}\n`)
        return ''
      }
      case 'container ls': return boxes.map(box => box.id + '\n').join('')
      case 'container rm':
        state.sent.push(`rm ${docker.at(-1)!.slice(0, 4)}`)
        if (docker.at(-1) === state.keepsContainer) throw new Error('refused')
        end(find(docker.at(-1)!))
        return ''
      case 'image ls': {
        const rows = [`sha256:${'b'.repeat(64)}`, state.image].filter(Boolean).map(id => state.bare === 'list' ? id.slice(7) : id)
        return [...rows, state.extra].filter(Boolean).join('\n') + '\n'
      }
      case 'image rm':
        assert.equal(docker[2]!.replace(/^sha256:/, ''), state.image.slice(7))
        if (state.keepsImage) throw new Error('refused')
        state.image = ''
        return ''
      default: throw new Error('unexpected ' + step)
    }
  }
  const env: World['env'] = {}, staged = { open: 0 }
  const world: World = {
    run, now: () => state.now, async sleep(ms) { pass(ms) }, user: state.user, env,
    async stage() { staged.open++; return '/staged' }, unstage() { staged.open = 0 },
  }
  return { state, boxes, put, drop, link, system, start, fill, end, world, staged, async go() {
    const result = await simulate(world)
    assert.equal(state.unbounded, 0)
    return result
  } }
}
type Machine = ReturnType<typeof machine>
const times = (calls: string[], step: string) => calls.filter(name => name === step).length

const runs = (m: Machine) => times(m.state.calls, 'run')
/** The control failed for this reason, nothing measured was started and the host is empty again. */
async function refusedByControl(m: Machine, reason: string, name = reason, removal = 'confirmed') {
  const result = await m.go()
  assert.deepEqual([result.kind, result.reason, result.control, result.releases, result.removal],
    ['unqualified', reason, null, 0, removal], name)
  assert.ok(runs(m) <= 1 && !m.state.builds.includes('measured'), name)
  assert.deepEqual([m.boxes.length, m.state.image, m.staged.open], [0, '', 0], name)
}
/** The control passed, but the waiting tree never got its release. */
async function notAdmitted(m: Machine, name: string, reason = 'measured worker not admitted', removal = 'confirmed') {
  const result = await m.go()
  assert.deepEqual([result.kind, result.reason, result.control !== null, result.releases, result.removal],
    ['unqualified', reason, true, 0, removal], name)
  assert.deepEqual([runs(m), m.state.builds, m.boxes.length, m.state.image], [2, ['control'], 0, ''], name)
}

test('the whole order runs once, keeps the slot while a helper lives and never qualifies a simulation', async t => {
  const m = machine(t), { state } = m, before = process.env[marker]
  const result = await m.go()
  assert.deepEqual([result.kind, result.reason, result.host], ['unqualified', 'simulated host', 'simulated'])
  assert.deepEqual(result.parentLoss, { parentGone: true, helperAlive: true, retained: true })
  assert.deepEqual([result.cancelled, result.cleanup, result.releases, result.removal], [true, 'observed', 1, 'confirmed'])
  assert.deepEqual(result.observed, { memory: { max: 5, oom: 1, killed: 1 }, throttled: 4 })
  assert.deepEqual([result.control?.memory, result.control?.cpu], [true, true])
  const late = result.control!.lateMs
  assert.ok(late >= 0 && late < 1000, String(late))
  // The control tree and the measured one never overlap, and nothing stays behind.
  assert.deepEqual([runs(m), state.most, m.boxes.length, state.image, m.staged.open], [2, 1, 0, '', 0])
  assert.deepEqual([process.env[marker], m.world.env], [before, {}])
  // Every signal names the exact container. No process number leaves the reader.
  assert.deepEqual(state.sent, [`--signal ${release} control`, `--signal ${release} measured`, `--signal ${loseParent} measured`, 'measured'])
  // The last thing before the release is a new reading of the tree that waits, and that it still waits.
  const at = state.calls.indexOf('kill', state.calls.lastIndexOf('features'))
  assert.deepEqual(state.calls.slice(at - 3, at), ['features', 'live', 'logs'])
  assert.equal(times(state.calls, 'features'), 2)
  assert.doesNotMatch(JSON.stringify(result), /boot-|aiur-sandbox|1111|2222|node|staged/)
})

test('a simulation has no way to a real program, and the real path takes no replacement', async t => {
  for (const part of ['run', 'now', 'sleep', 'user', 'env', 'stage', 'unstage']) {
    const m = machine(t)
    await assert.rejects(simulate({ ...m.world, [part]: undefined } as unknown as World), new RegExp(`without ${part}`))
    assert.deepEqual(m.state.calls, [])
  }
  await assert.rejects(simulate({ ...machine(t).world, env: process.env }), /real environment/)
  // Without the flag this is safe to call anywhere, also on a hosted runner.
  assert.deepEqual(await qualifyHost([]), { kind: 'unsupported', reason: 'no opt-in on a disposable runner', host: 'native' })
  assert.equal(qualifyHost.length, 1)
})

test('the opt-in needs the exact flag, both runner variables, Linux and a user other than root', () => {
  const runner = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }, user = { uid: 1001, gid: 1001 }, flag = ['--disposable-host']
  assert.equal(optedIn(flag, runner, 'linux', user), true)
  for (const [args, env, platform, as] of [
    [[], runner, 'linux', user], [[...flag, 'x'], runner, 'linux', user], [flag, {}, 'linux', user],
    [flag, { ...runner, RUNNER_ENVIRONMENT: 'self-hosted' }, 'linux', user], [flag, { RUNNER_ENVIRONMENT: 'github-hosted' }, 'linux', user],
    [flag, runner, 'darwin', user], [flag, runner, 'linux', { uid: 0, gid: 1001 }], [flag, runner, 'linux', { uid: 1001, gid: 0 }],
  ] as const) assert.equal(optedIn(args, env, platform, as), false)
})

test('without a required feature nothing is built or started', async t => {
  for (const info of [{ OSType: 'windows' }, { CgroupVersion: '1' }, { MemoryLimit: false }, { SwapLimit: false },
    { CpuCfsQuota: false }, { PidsLimit: false }, null]) {
    const m = machine(t)
    if (info) m.state.info = info
    else m.state.lost = 'features'
    const result = await m.go()
    assert.deepEqual([result.kind, result.releases, m.state.calls], ['unsupported', undefined, ['features']], JSON.stringify(info))
  }
})

/** Each entry weakens one control of a running tree. Some can show only after the build. */
type Weaker = { name: string, late: boolean, reason: string, change: (m: Machine, box: Box) => void }
function weaker(): Weaker[] {
  const status = (uid: string, gid: string, bounding: string) => `Uid:\t${uid}\nGid:\t${gid}\nNoNewPrivs:\t1\nCapBnd:\t${bounding}\n` +
    ['CapPrm', 'CapEff', 'CapAmb'].map(name => `${name}:\t0000000000000000\n`).join('')
  const four = (id: number) => Array(4).fill(id).join('\t'), differ = 'effective controls differ'
  const tree: [string, string, string, boolean?][] = [
    ['no memory cap', 'memory.max', 'max'], ['higher memory cap', 'memory.max', '536870912'], ['swap allowed', 'memory.swap.max', 'max'],
    ['no CPU cap', 'cpu.max', 'max 100000'], ['no process cap', 'pids.max', 'max'],
    ['CPU never held back', 'cpu.stat', 'nr_throttled 0', true], ['cap never acted', 'memory.events.local', 'max 0\noom 0\noom_kill 0', true],
    // The whole host ran out of memory and took a process of this group.
    ['unrelated OOM', 'memory.events.local', 'max 0\noom 0\noom_kill 1', true],
    ['cap reached, killed for the host', 'memory.events.local', 'max 5\noom 0\noom_kill 1', true],
    ['cap never reached', 'memory.events.local', 'max 0\noom 1\noom_kill 1', true],
    ['nothing killed', 'memory.events.local', 'max 5\noom 1\noom_kill 0', true],
  ]
  const each: [string, string, (m: Machine, pid: number) => void][] = [
    ['host marker', 'host environment not isolated', (m, pid) => m.put(`proc/${pid}/environ`, `${witness}=set\0${marker}=synthetic\0`)],
    ['host network', differ, (m, pid) => m.link(`proc/${pid}/ns/net`, 'net:[1]')],
    ['second interface', differ, (m, pid) => m.put(`proc/${pid}/net/dev`, 'a\nb\n lo: 0\n eth0: 0\n')],
    ['outside the supervisor', differ, (m, pid) => m.link(`proc/${pid}/ns/pid`, 'pid:[9]')],
    ['writable disk', differ, (m, pid) => m.put(`proc/${pid}/mountinfo`, '30 1 0:40 / / ro - overlay o rw\n31 30 8:1 / /input rw - ext4 /dev/sda1 rw\n')],
    ['container socket', differ, (m, pid) => m.put(`proc/${pid}/root/run/docker.sock`, '')],
    ['partly root', differ, (m, pid) => m.put(`proc/${pid}/status`, status('1001\t1001\t0\t1001', four(1001), '0'))],
    ['another plain user', differ, (m, pid) => m.put(`proc/${pid}/status`, status(four(1002), four(1001), '0'))],
    ['another group', differ, (m, pid) => m.put(`proc/${pid}/status`, status(four(1001), four(1002), '0'))],
    ['a capability', differ, (m, pid) => m.put(`proc/${pid}/status`, status(four(1001), four(1001), '1'))],
  ]
  return [
    ...tree.map(([name, path, value, late = false]): Weaker => ({ name, late, reason: differ, change: (m, box) => m.put(`cgroup${box.group}/${path}`, value + '\n') })),
    ...each.flatMap(([name, reason, change]) => (['worker', 'helper'] as const).map((role): Weaker =>
      ({ name: `${name} ${role}`, late: false, reason, change: (m, box) => change(m, box[role]) }))),
    // The supervisor was started with another end than the requested one.
    ...[-1, 1].map((shift): Weaker => ({ name: `end moved by ${shift}`, late: false, reason: differ,
      change: (m, box) => m.put(`proc/${box.supervisor}/cmdline`, ['node', 'supervisor', box.endsAt + shift, ''].join('\0')) })),
  ]
}

test('a weaker control in the control tree stops the run before the measured worker', async t => {
  const cases = weaker()
  assert.equal(cases.length, 33)
  for (const { name, change } of cases) {
    const m = machine(t)
    // Also when it shows only after the release.
    m.state.control = box => { if (box.released) change(m, box) }
    await refusedByControl(m, 'control limits not observed', name)
    assert.equal(runs(m), 1)
  }
  // A group that already lost a process before the build says nothing about the build.
  for (const events of ['max 1\noom 1\noom_kill 0', 'max 1\noom 0\noom_kill 1']) {
    const m = machine(t)
    m.state.control = box => { if (!box.released) m.put(`cgroup${box.group}/memory.events.local`, events) }
    await refusedByControl(m, 'control limits not observed', events)
  }
})

test('a wrong first reading of the control tree is not forgotten when the last one is clean', async t => {
  for (const { name, change } of weaker().filter(({ late }) => !late)) {
    const m = machine(t)
    m.state.control = box => { if (!box.released) change(m, box) }
    // Everything is right again from the moment of the release.
    m.state.before = step => { if (step === 'kill' && !m.state.builds.length) m.fill(m.boxes[0]!) }
    await refusedByControl(m, 'control settings not observed', name)
    assert.deepEqual([m.state.builds, runs(m)], [[], 1], name)
  }
})

test('the time of a reading is measured here, and a reader with another clock proves nothing', async t => {
  // The reader says that it is 5 s ahead, which would hide a reading that took 2 s.
  for (const [aheadMs, tookMs] of [[5000, 2000], [5000, 0], [-5000, 0], [0, 2000]] as const) {
    const m = machine(t)
    let admitting = false
    m.state.before = step => {
      if (step === 'features') admitting = m.state.measured
      if (step === 'container ls') m.state.aheadMs = 0
      if (step !== 'live' || !admitting || m.state.builds.length > 1) return
      m.state.aheadMs = aheadMs
      m.state.now += tookMs
    }
    await notAdmitted(m, `${aheadMs} ${tookMs}`)
  }
  const control = machine(t)
  control.state.aheadMs = 5000
  await refusedByControl(control, 'reader clock differs', 'control', 'unknown')
})

test('an image counts as removed in either form of its digest, and an unreadable list proves nothing', async t => {
  for (const bare of ['import', 'list']) {
    const m = machine(t)
    m.state.bare = bare
    assert.deepEqual([(await m.go()).removal, m.state.image], ['confirmed', ''], bare)
  }
  const m = machine(t)
  m.state.extra = 'sha256:short'
  assert.equal((await m.go()).removal, 'unknown')
  const short = machine(t), real = short.world.run
  short.world.run = async (...call) => (await real(...call)) + (short.state.calls.at(-1) === 'container ls' ? 'abc\n' : '')
  assert.equal((await short.go()).removal, 'unknown')
})

test('a waiting tree with other limits is removed without one build, although the control passed', async t => {
  const early = weaker().filter(({ late }) => !late)
  assert.equal(early.length, 27)
  for (const { name, change } of early) {
    // Wrong from the start.
    const first = machine(t)
    first.state.patch = box => change(first, box)
    await notAdmitted(first, name)
    // Right at first, then changed on the same boot before the release.
    const changed = machine(t)
    changed.state.before = step => { if (step === 'features' && changed.state.measured) change(changed, changed.boxes[0]!) }
    await notAdmitted(changed, name)
    assert.ok(changed.state.now < 1_020_000, 'removed in time')
  }
})

test('the release needs a fresh reading of the same tree on the same host', async t => {
  const admitting: [string, (m: Machine) => void, string?][] = [
    ['another boot', m => m.put('proc/sys/kernel/random/boot_id', 'boot-2\n'), 'unknown'],
    ['a feature is gone', m => { m.state.info = { MemoryLimit: false } }],
    ['old control evidence', m => { m.state.now += 30_001 }],
    ['another process', m => { const { helper, worker } = m.boxes[0]!; m.put(`proc/${helper}/stat`, `${helper} (node) S ${worker} ${'0 '.repeat(17)}77 0 0\n`) }],
    ['a build already began', m => { m.boxes[0]!.released = true }],
  ]
  for (const [name, change, removal] of admitting) {
    const m = machine(t)
    m.state.before = step => { if (step === 'features' && m.state.measured) change(m) }
    await notAdmitted(m, name, undefined, removal)
  }
  const host = machine(t)
  host.state.before = step => host.put('proc/sys/kernel/random/boot_id', step === 'features' && host.state.measured ? 'boot-2\n' : 'boot-1\n')
  await notAdmitted(host, 'the host reading alone shows another boot')
  // The reading itself is fine, but it is old when the decision comes.
  const slow = machine(t)
  let admitted = false
  slow.state.before = step => {
    if (step === 'features') admitted = slow.state.measured
    if (step === 'logs' && admitted && !slow.state.builds.includes('measured')) slow.state.now += 2000
  }
  await notAdmitted(slow, 'old reading')
})

test('a control that weakens after the release is refused, and the tree is still cleaned up', async t => {
  for (const { name, reason, change } of weaker()) {
    const m = machine(t)
    m.state.built = box => change(m, box)
    const result = await m.go()
    assert.deepEqual([result.kind, result.reason, result.cancelled, result.releases, result.removal], ['unqualified', reason, true, 1, 'confirmed'], name)
  }
})

test('a member that was replaced after the release is not the one that was admitted', async t => {
  const m = machine(t)
  m.state.built = ({ helper, worker }) => m.put(`proc/${helper}/stat`, `${helper} (node) S ${worker} ${'0 '.repeat(17)}77 0 0\n`)
  assert.equal((await m.go()).reason, 'build observation unavailable')
})

test('the expected user is the one of this run, not any plain user', async t => {
  const m = machine(t)
  Object.assign(m.state.user, { uid: 2345, gid: 3456 })
  assert.equal((await m.go()).reason, 'simulated host')
})

test('the control tree must be whole until its deadline and gone soon after it', async t => {
  const partial = 'control tree not whole until its deadline'
  // One second early, although every process was seen alive less than two seconds before the deadline.
  for (const early of [1000, 6000]) {
    const m = machine(t)
    let alive = 0
    m.state.helperEndsMs = early
    m.state.before = step => { if (step === 'tree' && existsSync(join(m.system.proc, String(m.boxes[0]?.helper)))) alive = m.state.now }
    let end = 0
    m.state.control = box => { end = box.endsAt }
    await refusedByControl(m, partial)
    assert.ok(early > 1000 || end - alive < 2000, String(end - alive))
  }
  const early = machine(t)
  early.state.lateMs = -1000
  await refusedByControl(early, partial)
  // Nobody looked during the last part, so an early end could have been missed.
  const blind = machine(t)
  blind.state.before = step => { if (step === 'tree' && blind.boxes[0] && blind.state.now > blind.boxes[0].endsAt - 2000 && blind.state.now < blind.boxes[0].endsAt) blind.state.now = blind.boxes[0].endsAt }
  await refusedByControl(blind, 'control deadline not watched closely')
  // One slow reading, so nobody can say whether the tree ended in time.
  const slow = machine(t)
  slow.state.before = step => {
    const [box] = slow.boxes
    if (step !== 'tree' || !box || slow.state.now < box.endsAt - 300) return
    slow.state.now = box.endsAt + 5500
    slow.end(box)
  }
  await refusedByControl(slow, 'control limits not observed')
  for (const lateMs of [6000, 1e9]) {
    const m = machine(t)
    m.state.lateMs = lateMs
    await refusedByControl(m, 'control tree outlived its deadline')
  }
})

test('missing, failed or late control evidence never admits a measured worker', async t => {
  for (const step of ['import', 'run', 'logs', 'live', 'tree']) {
    const m = machine(t)
    Object.assign(m.state, { lost: step, during: 'control' })
    // Without an answer or a reading, nobody knows what was created. An empty list does not settle that.
    await refusedByControl(m, 'control evidence unavailable', step, 'unknown')
    // An answer after the time for work is over is no evidence either.
    const late = machine(t)
    Object.assign(late.state, { slow: step, slowMs: 90_000, during: 'control' })
    const result = await late.go()
    assert.deepEqual([result.kind, result.control, late.state.builds.includes('measured'), late.boxes.length], ['unqualified', null, false, 0], step)
    assert.ok(step === 'tree' || result.removal === 'unknown', step)
  }
  for (const output of [{ built: 'other' }, { signal: null }, { refused: false }]) {
    const m = machine(t)
    m.state.output = output
    await refusedByControl(m, 'control build failed')
  }
})

test('the reader that saw the limits cannot also confirm the deadline', async t => {
  const m = machine(t), { run } = m.world
  let reader = ''
  m.world.run = async (...call) => {
    const answer = await run(...call), step = m.state.calls.at(-1)
    if (step === 'live') reader = JSON.parse(answer).reader
    return step === 'tree' ? JSON.stringify({ ...JSON.parse(answer), reader }) : answer
  }
  await refusedByControl(m, 'no independent reader')
})

test('an observation names the input that was read, not the one that was asked for', t => {
  const m = machine(t), box = m.start('one', 9e9)
  const at = () => {
    const live = readLive(box.id, marker, [], m.system)
    return observation({ target: { kind: 'local', host: 'h', boot: 'b', grant: 'g' }, workspaceRef: 'asked', profileHash: 'asked',
      access: 'read', network: 'none', deadlineMs: 5 }, 'x', live, live.worker, 9e9, { memory: true, cpu: true, lateMs: 0 }).effective.workspaceRef
  }
  const first = at()
  m.put(`proc/${box.worker}/root/input/source.txt`, 'changed')
  assert.ok(first !== 'asked' && at() !== first)
})

test('a reading from another boot invalidates the control, the parent loss and the cleanup', async t => {
  for (const step of ['live', 'tree']) {
    const m = machine(t)
    m.state.before = now => { if (now === step) m.put('proc/sys/kernel/random/boot_id', 'boot-2\n') }
    await refusedByControl(m, 'another boot', step, 'unknown')
  }
  // The boot differs only while the limits are read, so no later reading can show it.
  const once = machine(t)
  once.state.before = step => once.put('proc/sys/kernel/random/boot_id', step === 'live' ? 'boot-2\n' : 'boot-1\n')
  await refusedByControl(once, 'another boot', 'once', 'unknown')
  for (const after of [release, loseParent, 'end']) {
    const m = machine(t), sent = after === 'end' ? 'measured' : `--signal ${after} measured`
    m.state.before = () => { if (m.state.sent.at(-1) === sent) m.put('proc/sys/kernel/random/boot_id', 'boot-2\n') }
    const result = await m.go()
    assert.deepEqual([result.kind, result.releases, result.cleanup, result.removal], ['unqualified', 0, 'cleanupUnknown', 'unknown'], after)
    if (after !== 'end') assert.equal(result.parentLoss?.retained, false)
  }
})

test('a wrong build, a missed memory cap or a changed input fails the measured fixture', async t => {
  for (const output of [{ built: 'other' }, { signal: null }, { refused: false }, null]) {
    const { state, put, go } = machine(t)
    state.built = box => {
      if (output) state.output = output
      else put(`proc/${box.worker}/root/input/source.txt`, 'changed')
    }
    const result = await go()
    assert.deepEqual([result.kind, result.reason, result.releases], ['unqualified', 'fixture failed', 1])
  }
})

test('a verified tree still needs the kept slot, one release and an empty host', () => {
  const kept = { parentGone: true, helperAlive: true, retained: true }
  assert.equal(verdict('qualified', kept, true, true), 'qualified')
  for (const key of ['parentGone', 'helperAlive', 'retained'] as const) {
    assert.equal(verdict('qualified', { ...kept, [key]: false }, true, true), 'unqualified')
  }
  assert.equal(verdict('qualified', kept, false, true), 'unqualified')
  assert.equal(verdict('qualified', kept, true, false), 'unqualified')
  assert.equal(verdict('unsupported', kept, false, false), 'unsupported')
})

test('missing or conflicting cleanup evidence keeps the reservation but still clears the host', async t => {
  // The stop does nothing, but the later removal by identity does.
  for (const [change, removal] of [[{ stuck: true }, 'confirmed'], [{ lost: 'tree' }, 'unknown']] as const) {
    const m = machine(t)
    Object.assign(m.state, { during: 'measured' }, change)
    const result = await m.go()
    assert.deepEqual([result.kind, result.reason, result.releases, result.removal],
      ['unqualified', 'cancellation or cleanup unconfirmed', 0, removal])
    assert.deepEqual([m.boxes.length, m.state.image], [0, ''])
  }
  // The release got no answer. The build may have run, so the tree is cancelled like any other.
  const unsure = machine(t)
  Object.assign(unsure.state, { lost: 'kill', during: 'measured' })
  const result = await unsure.go()
  assert.deepEqual([result.reason, result.releases, result.removal], ['cancellation or cleanup unconfirmed', 0, 'confirmed'])
  for (const step of ['run', 'live', 'logs']) {
    const m = machine(t)
    Object.assign(m.state, { lost: step, during: 'measured' })
    await notAdmitted(m, step, 'measured evidence unavailable', 'unknown')
  }
  // Work stops at 85 s and cancellation at 100 s of the 120 s. What follows still has its own time.
  for (const [atMs, reason, releases] of [[90_000, 'build observation unavailable', 1], [101_000, 'cancellation or cleanup unconfirmed', 0]] as const) {
    const m = machine(t)
    m.state.before = step => { if (step === 'kill' && m.state.sent.at(-1) === `--signal ${release} measured`) m.state.now = 1_000_000 + atMs }
    const result = await m.go()
    assert.deepEqual([result.reason, result.releases, result.removal], [reason, releases, 'confirmed'], String(atMs))
  }
  // The tree is gone, but the answer that says so arrives after the time for cancellation.
  const late = machine(t)
  late.state.before = step => { if (step === 'tree' && late.state.sent.at(-1) === 'measured') late.state.now = 1_100_500 }
  assert.equal((await late.go()).releases, 0)
})

test('removal goes on after a failure and reports what is left', async t => {
  const image = machine(t)
  image.state.keepsImage = true
  assert.deepEqual([(await image.go()).removal, image.boxes.length], ['incomplete', 0])

  // The control tree cannot be removed. The image still goes.
  const container = machine(t)
  Object.assign(container.state, { lateMs: 1e9, keepsContainer: '1'.repeat(64) })
  assert.deepEqual([(await container.go()).removal, container.boxes.length, container.state.image], ['incomplete', 1, ''])

  // The container is gone from the list, but one of its processes is not.
  const survivor = machine(t)
  survivor.state.patch = box => {
    const stat = readFileSync(join(survivor.system.proc, `${box.helper}/stat`), 'utf8')
    survivor.state.before = step => { if (step === 'container ls') survivor.put(`proc/${box.helper}/stat`, stat) }
  }
  assert.equal((await survivor.go()).removal, 'unknown')

  // Ten seconds before the end, each remaining step gets only what is left.
  const short = machine(t)
  short.state.before = step => { if (step === 'container ls' && short.state.now < 1_110_000) short.state.now = 1_110_000 }
  assert.equal((await short.go()).removal, 'confirmed')
  const spent = machine(t)
  Object.assign(spent.state, { slow: 'container ls', slowMs: 200_000 })
  assert.equal((await spent.go()).removal, 'unknown')
})

test('something that appears late or has our name is left alone, and an unanswered request stays unknown', async t => {
  // Docker acts on the request later, before or after the last look. The first list is empty in both cases.
  for (const delayedMs of [150, 60_000]) for (const step of ['import', 'run']) for (const during of ['control', 'measured'] as const) {
    if (step === 'import' && during === 'measured') continue
    const m = machine(t)
    Object.assign(m.state, { lost: step, during, delayedMs })
    const result = await m.go()
    assert.deepEqual([result.kind, result.removal, m.state.builds.includes('measured')], ['unqualified', 'unknown', false], step)
    // It is never removed on its name alone. A late tree still ends at its own deadline, without a build.
    await m.world.sleep(200_000)
    assert.deepEqual([m.boxes.length, m.state.sent.filter(sent => sent === `rm ${during === 'control' ? '1111' : '2222'}`)], [0, []])
  }
  const m = machine(t)
  m.state.patch = box => { m.boxes.push({ ...box, id: '7'.repeat(64), endsAt: 1e15 }) }
  assert.equal((await m.go()).removal, 'confirmed')
  assert.deepEqual(m.boxes.map(box => box.id[0]), ['7'])
})

test('the count needs the same container, the recorded processes gone and the container removed', t => {
  const { put, drop, start, end, boxes, system } = machine(t)
  const box = start('one', 9e9)
  const members = [box.supervisor, box.worker, box.helper].map(pid => ({ pid, start: `${pid}0` }))
  const query = { id: box.id, group: box.group, members }
  const read = (of = query) => { const seen = readTree(of, system); return seen && [seen.members, seen.sealed] }
  assert.deepEqual(read(), [3, false])
  assert.equal(read({ ...query, id: box.id.slice(0, 12) }), null)
  assert.equal(read({ ...query, group: '/other' }), null)
  assert.equal(read({ ...query, members: [] }), null)
  assert.equal(readTree(query, { ...system, docker: () => 'f'.repeat(64) }), null)
  assert.throws(() => readTree(query, { ...system, docker() { throw new Error('daemon silent') } }))
  assert.ok(readTree(query, system)!.fromMs <= readTree(query, system)!.nowMs)
  // An empty list with a populated group means processes below it that this reader did not count.
  put(`cgroup${box.group}/cgroup.procs`, '')
  assert.equal(read(), null)
  // A group that is there but cannot be listed, and a process file that cannot be read, are not absent.
  drop(`cgroup${box.group}/cgroup.procs`)
  assert.equal(read(), null)
  put(`cgroup${box.group}/cgroup.procs/unreadable`, '')
  assert.throws(() => read(), /EISDIR/)
  // A helper that left the group still counts as alive.
  drop(`cgroup${box.group}`)
  drop(`proc/${box.supervisor}`)
  drop(`proc/${box.worker}`)
  boxes.pop()
  assert.deepEqual(read(), [1, true])
  const helper = readFileSync(join(system.proc, `${box.helper}/stat`), 'utf8')
  for (const [path, error] of [['stat/unreadable', /EISDIR/], ['stat', /not readable/]] as const) {
    drop(`proc/${box.helper}/stat`)
    put(`proc/${box.helper}/${path}`, '')
    assert.throws(() => read(), error)
  }
  drop(`proc/${box.helper}/stat`)
  put(`proc/${box.helper}/stat`, helper)
  // The same number with another start time is a different process.
  put(`proc/${box.helper}/stat`, `${box.helper} (other) S 1 ${'0 '.repeat(17)}77 0 0\n`)
  assert.deepEqual(read(), [0, true])
  boxes.push(box)
  assert.deepEqual(read(), [0, false])
  end(box)
})

test('the live reader refuses an extra process or a supervisor that is not first in its namespace', t => {
  const { put, start, system } = machine(t)
  const box = start('one', 9e9), read = () => readLive(box.id, marker, [], system)
  assert.equal(read().endsAtMs, 9e9)
  const status = join(system.proc, `${box.supervisor}/status`), first = readFileSync(status, 'utf8')
  put(`proc/${box.supervisor}/status`, first.replace(/NSpid:.*/, 'NSpid:\t5\t2'))
  assert.throws(read, /no supervisor/)
  put(`proc/${box.supervisor}/status`, first)
  put(`cgroup${box.group}/cgroup.procs`, [box.supervisor, box.worker, box.helper, 1].join('\n'))
  put('proc/1/stat', `1 (init) S 0 ${'0 '.repeat(17)}10 0 0\n`)
  assert.throws(read, /not both alive/)
})

test('the live reader never takes an unreadable or vanished member for an isolated one', t => {
  const { put, drop, start, system } = machine(t)
  const box = start('one', 9e9), read = (hidden: string[] = [], from = system) => readLive(box.id, marker, hidden, from)
  assert.equal(read(['/home', '/input/source.txt/below']).worker.hostPaths, 0)
  assert.throws(() => read(['/' + 'x'.repeat(300)]), /ENAMETOOLONG/)
  for (const name of ['environ', 'mountinfo']) {
    const path = `proc/${box.helper}/${name}`, first = readFileSync(join(system.proc, `${box.helper}/${name}`), 'utf8')
    put(path, '')
    assert.throws(() => read(), /member not readable/)
    put(path, first)
  }
  // The worker ends while the reader is still at work. Its last three reads only confirm that nothing changed.
  let reads = 0, at = 0, change = () => {}
  const watched = { ...system, get proc() { if (++reads === at) change(); return system.proc } }
  read([], watched)
  at = reads - 3
  const zombie = `${box.worker} (node) Z ${box.supervisor} ${'0 '.repeat(17)}${box.worker}0 0 0\n`
  for (const ending of [() => put(`cgroup${box.group}/cgroup.procs`, `${box.supervisor}\n${box.helper}\n`), () => put(`proc/${box.worker}/stat`, zombie)]) {
    const group = readFileSync(join(system.cgroup, box.group, 'cgroup.procs'), 'utf8')
    reads = 0
    change = ending
    assert.throws(() => read([], watched), /tree changed/)
    put(`cgroup${box.group}/cgroup.procs`, group)
  }
  drop(`proc/${box.worker}`)
  assert.throws(() => read())
})

test('a lost release reply returns the first receipt, and another grant gets nothing', async () => {
  const slot = reservation('g1'), tree = { host: 'h', boot: 'b', grant: 'g1', binding: 'x' }
  await assert.rejects(slot.release({ ...tree, grant: 'g2' }))
  assert.equal(await slot.released(), null)
  const first = await slot.release(tree)
  assert.equal(await slot.release({ ...tree }), first)
  assert.equal(slot.count, 1)
})

test('the container gets no host path, privilege, variable or download, and the image only runtime files', () => {
  const args = settings('n', 'i', { uid: 1001, gid: 1001 }, 5), after = (flag: string) => args[args.indexOf(flag) + 1]
  assert.ok(!args.some(arg => /^(-v|--volume|--mount|--privileged|--cap-add|--device|-e|--env|--env-file|--pid|--publish)(=|$)/.test(arg) || /\.sock/.test(arg)))
  assert.deepEqual([after('--pull'), after('--network'), after('--ipc'), after('--cap-drop'), after('--security-opt'), after('--user')],
    ['never', 'none', 'none', 'ALL', 'no-new-privileges', '1001:1001'])
  assert.equal(after('--memory'), after('--memory-swap'))
  assert.ok(args.includes('--read-only') && args.includes('--rm'))
  const files = contents()
  assert.deepEqual(files.slice(0, 2).map(([, to]) => to), ['/runtime/node', '/runtime/worker.mts'])
  for (const [from] of files) assert.ok(existsSync(from), from)
  assert.ok(files.slice(2).every(([from, to]) => from === to && /\.so(\.|$)/.test(to)))
})

test('the packed image is owned by root, holds only the named files and leaves nothing behind', async t => {
  const m = machine(t), { stage, unstage } = staging([[join(m.system.proc, 'sys/kernel/random/boot_id'), '/runtime/node']])
  const tool = async (file: string, args: readonly string[]) => { assert.equal(file, 'tar'); return execFileSync(file, args, { encoding: 'utf8' }) }
  const work = await stage(tool)
  const rows = execFileSync('tar', ['--list', '--verbose', '--numeric-owner', '--file', join(work, 'image.tar')], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(rows.map(row => { const part = row.split(/\s+/); return `${part[0]} ${part[1]} ${part.at(-1)}` }).sort(),
    ['-rw-r--r-- 0/0 ./input/source.txt', '-rwxr-xr-x 0/0 ./runtime/node', 'drwxr-xr-x 0/0 ./', 'drwxr-xr-x 0/0 ./input/', 'drwxr-xr-x 0/0 ./runtime/'])
  unstage()
  assert.equal(existsSync(work), false)
})
