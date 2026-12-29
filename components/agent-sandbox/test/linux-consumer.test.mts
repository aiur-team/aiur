// Offline. Recorded files stand in for the kernel and a small fake for Docker, so nothing here certifies a host.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { consume, contents, marker, optedIn, reservation, settings, source, verdict, type Execute } from './linux-consumer.mts'
import { readFeatures, readLive, readTree, type System } from './linux-observer.mts'
import { build } from './linux-worker.mts'

type Box = { id: string, name: string, endsAt: number, group: string, supervisor: number, worker: number, helper: number }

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
    now: 1_000_000, uid: 1001, info: {} as object, output: {}, calls: [] as string[], images: 0, most: 0, measured: false,
    /** A step that gets no answer, a stop that does nothing, and a deadline that comes late or never. */
    lost: '', stuck: false, lateMs: 40, helperEndsEarly: false, keepsImage: false,
    /** Changes the readings of the measured tree, never those of the control tree. */
    patch: (_: Box) => {},
  }
  put('proc/sys/kernel/random/boot_id', 'boot-1\n')
  link('proc/self/ns/net', 'net:[1]')
  link('proc/self/ns/pid', 'pid:[1]')

  const process = (pid: number, parent: number, inside: number, space: string) => {
    put(`proc/${pid}/stat`, `${pid} (node (x) y) S ${parent} ${'0 '.repeat(17)}${pid}0 0 0\n`)
    put(`proc/${pid}/status`, `Name:\tnode\nUid:\t1001\t1001\t1001\t1001\nNSpid:\t${pid}\t${inside}\nCapPrm:\t0000000000000000\n` +
      `CapEff:\t0000000000000000\nCapBnd:\t0000000000000000\nCapAmb:\t0000000000000000\nNoNewPrivs:\t1\n`)
    put(`proc/${pid}/environ`, 'PATH=/usr/bin\0HOSTNAME=x\0')
    put(`proc/${pid}/net/dev`, 'Inter-| Receive\n face |bytes\n    lo: 0 0\n')
    put(`proc/${pid}/mountinfo`, '30 1 0:40 / / ro,relatime - overlay overlay rw\n31 30 8:1 /h /etc/hosts ro,relatime - ext4 /dev/sda1 rw\n' +
      '32 30 0:41 / /proc rw - proc proc rw\n')
    put(`proc/${pid}/root/input/source.txt`, source)
    link(`proc/${pid}/ns/net`, `net:[${space}]`)
    link(`proc/${pid}/ns/pid`, `pid:[${space}]`)
  }
  const start = (name: string, endsAt: number) => {
    const id = String(boxes.length + 1).repeat(64), supervisor = 4100 + state.calls.length * 10
    const box = { id, name, endsAt, group: `/system.slice/docker-${id}.scope`, supervisor, worker: supervisor + 1, helper: supervisor + 2 }
    boxes.push(box)
    const group = `cgroup${box.group}`
    put(`${group}/cgroup.procs`, `${box.supervisor}\n${box.worker}\n${box.helper}\n`)
    put(`${group}/cgroup.events`, 'populated 1\nfrozen 0\n')
    put(`${group}/memory.max`, '268435456\n')
    put(`${group}/memory.swap.max`, '0\n')
    put(`${group}/cpu.max`, '50000 100000\n')
    put(`${group}/pids.max`, '64\n')
    put(`${group}/memory.events`, 'low 0\noom 1\noom_kill 1\n')
    put(`${group}/cpu.stat`, 'usage_usec 9\nnr_periods 9\nnr_throttled 4\n')
    process(box.supervisor, 1, 1, id[0]!.repeat(2))
    process(box.worker, box.supervisor, 7, id[0]!.repeat(2))
    process(box.helper, box.worker, 14, id[0]!.repeat(2))
    put(`proc/${box.supervisor}/cgroup`, `0::${box.group}\n`)
    put(`proc/${box.supervisor}/cmdline`, ['/runtime/node', '/runtime/worker.mts', 'supervisor', endsAt, ''].join('\0'))
    state.most = Math.max(state.most, boxes.length)
    return box
  }
  const end = (box: Box) => {
    for (const pid of [box.supervisor, box.worker, box.helper]) drop(`proc/${pid}`)
    drop(`cgroup${box.group}`)
    boxes.splice(boxes.indexOf(box), 1)
  }
  const pass = (ms: number) => {
    state.now += ms
    for (const box of [...boxes]) {
      if (state.helperEndsEarly && state.now >= box.endsAt - 6000) drop(`proc/${box.helper}`)
      if (state.now >= box.endsAt + state.lateMs) end(box)
    }
  }
  const find = (key: string) => {
    const box = boxes.find(({ id, name }) => key === id || key === name)
    if (!box) throw new Error('no such container')
    return box
  }
  const system: System = {
    proc: join(at, 'proc'), cgroup: join(at, 'cgroup'), now: () => state.now,
    docker(...args) {
      if (args[0] === 'info') return JSON.stringify({ OSType: 'linux', CgroupVersion: '2', MemoryLimit: true, SwapLimit: true,
        CpuCfsQuota: true, PidsLimit: true, ...state.info })
      if (args[1] === 'inspect') return `${find(args.at(-1)!).supervisor}\n`
      const id = args.find(arg => arg.startsWith('id='))!.slice(3)
      return boxes.filter(box => box.id === id).map(box => box.id + '\n').join('')
    },
  }

  const run: Execute = async (program, args) => {
    pass(100)
    const observing = args[0]?.endsWith('linux-observer.mts')
    const docker = program === 'docker' ? args.slice(4) : []
    if (docker.length) assert.deepEqual(args.slice(2, 4), ['--host', 'unix:///var/run/docker.sock'])
    const step = observing ? args[1]! : docker.length ? docker.slice(0, /container|image/.test(docker[0]!) ? 2 : 1).join(' ') : program
    state.calls.push(step)
    if (state.lost === step && (state.measured || !['live', 'tree'].includes(step))) throw new Error('no answer')
    const query = observing && args[2] ? JSON.parse(args[2]) : {}
    switch (step) {
      case 'features': return JSON.stringify(readFeatures(system))
      case 'live': return JSON.stringify(readLive(query.id, query.marker, query.hidden, system))
      case 'tree': return JSON.stringify(readTree(query, system))
      case 'tar': return ''
      case 'import': state.images++; return 'sha256:1\n'
      case 'run': {
        const box = start(docker[docker.indexOf('--name') + 1]!, Number(docker.at(-1)))
        state.measured = !box.name.endsWith('-control')
        if (state.measured) state.patch(box)
        return box.id + '\n'
      }
      case 'logs':
        find(docker[1]!)
        return JSON.stringify({ built: build(source), signal: 'SIGKILL', refused: true, ...state.measured && state.output }) + '\n'
      case 'kill': {
        if (program === 'docker') { if (!state.stuck) end(find(docker[1]!)); return '' }
        const box = boxes.find(({ worker }) => String(worker) === args[1])!
        drop(`proc/${box.worker}`)
        put(`cgroup${box.group}/cgroup.procs`, `${box.supervisor}\n${box.helper}\n`)
        return ''
      }
      case 'container ls': return boxes.map(box => box.id + '\n').join('')
      case 'container rm': for (const id of docker.slice(3)) end(find(id)); return ''
      case 'image ls': return state.images ? '1\n' : ''
      case 'image rm': if (!state.keepsImage) state.images = 0; return ''
      default: throw new Error('unexpected ' + step)
    }
  }
  const clock = { now: () => state.now, async sleep(ms: number) { pass(ms) } }
  const files: ReturnType<typeof contents> = [[join(at, 'proc/sys/kernel/random/boot_id'), '/runtime/node']]
  return {
    state, boxes, put, drop, link, system, start, end,
    go: (disposable = true) => consume({ disposable, run, clock, files, uid: state.uid, gid: 1001 }),
  }
}
type Machine = ReturnType<typeof machine>
const times = (calls: string[], step: string) => calls.filter(name => name === step).length

test('the whole order runs once, keeps the slot while a helper lives and never qualifies a simulation', async t => {
  const { state, boxes, go } = machine(t)
  const before = process.env[marker]
  const result = await go()
  assert.deepEqual([result.kind, result.reason, result.host], ['unqualified', 'simulated host', 'simulated'])
  assert.deepEqual(result.parentLoss, { parentGone: true, helperAlive: true, retained: true })
  assert.deepEqual([result.cancelled, result.cleanup, result.releases, result.removed], [true, 'observed', 1, true])
  assert.deepEqual([result.observed?.outOfMemory, result.observed?.throttled], [1, 4])
  const late = result.observed!.deadlineLateMs!
  assert.ok(late >= 0 && late < 1000, String(late))
  // The control tree and the measured one never overlap, and nothing stays behind.
  assert.deepEqual([times(state.calls, 'run'), state.most, boxes.length, state.images], [2, 1, 0, 0])
  assert.equal(process.env[marker], before)
  // The record holds counts and limits only.
  assert.doesNotMatch(JSON.stringify(result), new RegExp(`${tmpdir()}|boot|aiur-sandbox|1111|2222|node`))
})

test('without the opt-in, a plain user or a required feature nothing starts', async t => {
  const closed = machine(t)
  assert.equal((await closed.go(false)).kind, 'unsupported')
  assert.deepEqual(closed.state.calls, [])
  const root = machine(t)
  root.state.uid = 0
  assert.equal((await root.go()).kind, 'unsupported')
  assert.deepEqual(root.state.calls, [])

  for (const info of [{ OSType: 'windows' }, { CgroupVersion: '1' }, { MemoryLimit: false }, { SwapLimit: false },
    { CpuCfsQuota: false }, { PidsLimit: false }, null]) {
    const { state, go } = machine(t)
    if (info) state.info = info
    else state.lost = 'features'
    const result = await go()
    assert.deepEqual([result.kind, result.releases, state.calls], ['unsupported', undefined, ['features']], JSON.stringify(info))
  }

  const runner = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  assert.equal(optedIn(['--disposable-host'], runner, 'linux'), true)
  for (const [args, env, platform] of [
    [[], runner, 'linux'], [['--disposable-host', 'x'], runner, 'linux'], [['--disposable-host'], {}, 'linux'],
    [['--disposable-host'], { ...runner, RUNNER_ENVIRONMENT: 'self-hosted' }, 'linux'],
    [['--disposable-host'], { RUNNER_ENVIRONMENT: 'github-hosted' }, 'linux'], [['--disposable-host'], runner, 'darwin'],
  ] as const) assert.equal(optedIn(args, env, platform), false)
})

test('each weaker control on the worker or the helper is refused, and the tree is still cleaned up', async t => {
  const status = (uid: string, bounding: string) => `Uid:\t${uid}\t1001\t1001\t1001\nNoNewPrivs:\t1\nCapBnd:\t${bounding}\n` +
    ['CapPrm', 'CapEff', 'CapAmb'].map(name => `${name}:\t0000000000000000\n`).join('')
  const differ = 'effective controls differ'
  const tree: [string, string, string][] = [
    ['no memory cap', 'memory.max', 'max'], ['higher memory cap', 'memory.max', '536870912'],
    ['swap allowed', 'memory.swap.max', 'max'], ['cap never acted', 'memory.events', 'oom 0\noom_kill 0'],
    ['no CPU cap', 'cpu.max', 'max 100000'], ['CPU never held back', 'cpu.stat', 'nr_throttled 0'], ['no process cap', 'pids.max', 'max'],
  ]
  const each: [string, string, (m: Machine, pid: number) => void][] = [
    ['host marker', 'host environment not isolated', (m, pid) => m.put(`proc/${pid}/environ`, `A=1\0${marker}=synthetic\0`)],
    ['host network', differ, (m, pid) => m.link(`proc/${pid}/ns/net`, 'net:[1]')],
    ['second interface', differ, (m, pid) => m.put(`proc/${pid}/net/dev`, 'a\nb\n lo: 0\n eth0: 0\n')],
    ['outside the supervisor', differ, (m, pid) => m.link(`proc/${pid}/ns/pid`, 'pid:[9]')],
    ['writable disk', differ, (m, pid) => m.put(`proc/${pid}/mountinfo`, '31 30 8:1 / /input rw - ext4 /dev/sda1 rw\n')],
    ['container socket', differ, (m, pid) => m.put(`proc/${pid}/root/run/docker.sock`, '')],
    ['root user', differ, (m, pid) => m.put(`proc/${pid}/status`, status('0', '0'))],
    ['a capability', differ, (m, pid) => m.put(`proc/${pid}/status`, status('1001', '1'))],
  ]
  let checked = 0
  const check = async (name: string, reason: string, change: (m: Machine, box: Box) => void) => {
    const m = machine(t)
    m.state.patch = box => change(m, box)
    const result = await m.go()
    assert.deepEqual([result.kind, result.reason, result.cancelled, result.releases, result.removed], ['unqualified', reason, true, 1, true], name)
    assert.equal(times(m.state.calls, 'run'), 2)
    checked++
  }
  for (const [name, path, text] of tree) await check(name, differ, (m, box) => m.put(`cgroup${box.group}/${path}`, text + '\n'))
  for (const [name, reason, change] of each) {
    for (const role of ['worker', 'helper'] as const) await check(`${name} ${role}`, reason, (m, box) => change(m, box[role]))
  }
  // The supervisor was started with an end after the requested deadline.
  await check('late end', differ, (m, box) => m.put(`proc/${box.supervisor}/cmdline`, ['node', 'supervisor', box.endsAt + 1, ''].join('\0')))
  assert.equal(checked, 24)
})

test('a tree that ends early or late leaves the deadline unproven, and one that stays stops the run', async t => {
  for (const lateMs of [-6000, 6000, 40]) {
    const { state, go } = machine(t)
    state.lateMs = lateMs
    // On time, but a helper that was gone before the deadline proves nothing about it.
    state.helperEndsEarly = lateMs === 40
    const result = await go()
    assert.deepEqual([result.reason, result.observed?.deadlineLateMs, result.releases], ['effective controls differ', null, 1], String(lateMs))
  }
  const { state, boxes, go } = machine(t)
  state.lateMs = 1e9
  const result = await go()
  assert.deepEqual([result.kind, result.releases, result.removed], ['unqualified', 0, true])
  assert.deepEqual([times(state.calls, 'run'), boxes.length], [1, 0])
})

test('a wrong build, a missed memory cap or a changed input fails the fixture', async t => {
  for (const output of [{ built: 'other' }, { signal: null }, { refused: false }, null]) {
    const { state, put, go } = machine(t)
    if (output) state.output = output
    else state.patch = box => put(`proc/${box.worker}/root/input/source.txt`, 'changed')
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
  const cases: [string, (m: Machine) => void][] = [
    ['tree survives the stop', m => { m.state.stuck = true }],
    ['tree cannot be read', m => { m.state.lost = 'tree' }],
    ['tree was never recorded', m => { m.state.lost = 'live' }],
    ['image build failed', m => { m.state.lost = 'import' }],
    ['start got no answer', m => { m.state.lost = 'run' }],
  ]
  for (const [name, change] of cases) {
    const m = machine(t)
    change(m)
    const result = await m.go()
    assert.deepEqual([result.kind, result.reason, result.releases, result.removed],
      ['unqualified', 'cancellation or cleanup unconfirmed', 0, true], name)
    assert.deepEqual([m.boxes.length, m.state.images], [0, 0], name)
    assert.ok(times(m.state.calls, 'run') <= 2)
  }
  const { state, go } = machine(t)
  state.keepsImage = true
  assert.equal((await go()).removed, false)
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
  // An empty list with a populated group means processes below it that this reader did not count.
  put(`cgroup${box.group}/cgroup.procs`, '')
  assert.equal(read(), null)
  // A helper that left the group still counts as alive.
  drop(`cgroup${box.group}`)
  drop(`proc/${box.supervisor}`)
  drop(`proc/${box.worker}`)
  boxes.pop()
  assert.deepEqual(read(), [1, true])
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

test('a lost release reply returns the first receipt, and another grant gets nothing', async () => {
  const slot = reservation('g1'), tree = { host: 'h', boot: 'b', grant: 'g1', binding: 'x' }
  await assert.rejects(slot.release({ ...tree, grant: 'g2' }))
  assert.equal(await slot.released(), null)
  const first = await slot.release(tree)
  assert.equal(await slot.release({ ...tree }), first)
  assert.equal(slot.count, 1)
})

test('the container gets no host path, privilege, variable or download, and the image only runtime files', () => {
  const args = settings('n', 'i', '1001:1001', 5), after = (flag: string) => args[args.indexOf(flag) + 1]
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
