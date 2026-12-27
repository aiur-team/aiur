import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { finish } from '../../agent-sandbox/src/cleanup.ts'
import type { HostSample } from './admit.ts'
import { sampleHost } from './sample.ts'
import { reserveHost, type GrantTree, type HostAuthority, type HostReservation } from './grants.ts'

const GiB = 2 ** 30
const zero = { cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0 }
const host = { host: 'H', boot: 'b1' }
const sample: HostSample = { ...host, takenMs: 100, free: { ...zero, memoryBytes: 31 * GiB, pids: 30 }, used: [] }

function worker(id: string, project = 'P'): HostReservation {
  return {
    ...host, action: 'reserve', kind: 'worker', project, attempt: 'child-' + id, dispatch: '42/' + id,
    binding: 'tree-' + id, digest: 'build 42', need: { ...zero, pids: 1 },
  }
}

function machine(limit = 1) {
  const view: ReturnType<HostAuthority['current']> = {
    ...host, aliases: ['node', 'docker'], nowMs: 110, allowed: true, sample, maxAgeMs: 20, protect: zero,
    ceilings: [{ name: 'sessions', kind: 'worker', limit }, { name: 'builds', kind: 'step', limit: 1 }],
  }
  const owner: HostAuthority = {
    current: () => view,
    observe: tree => ({ ...tree, sealed: true, members: 0 }),
  }
  return { owner, view }
}

function file(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'host-grant-'))
  const handles = new Set<DatabaseSync>()
  const path = join(dir, 'host.db')
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function open() {
    const db = new DatabaseSync(path)
    handles.add(db)
    return db
  }
  return { path, open }
}

function granted(request: HostReservation, db: DatabaseSync, owner: HostAuthority): GrantTree {
  const result = reserveHost(request, db, owner)
  assert.equal(result.kind, 'granted')
  return result.tree
}

const scratch = { ...zero, diskBytes: 4 * GiB, pids: 1 }
const volume = (checkout: string, diskPool?: string, nowMs = 100) => sampleHost({ checkout, cgroup: null }, {
  clock: () => ({ ...host, nowMs }),
  machine: () => ({ ...zero, pids: 12, descriptors: 10 }),
  statfs: () => ({ bavail: 1048576n, bsize: 4096n, diskPool }),
})

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`reserve and release once with SQLite returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const callerRead = () => db.prepare('SELECT 1 AS n').get()
    const before = callerRead()
    const { owner, view } = machine()
    view.sample = volume('/project', 'shared')
    const a = { ...worker('A'), need: scratch }, b = { ...worker('B', 'Q'), need: scratch }
    const tree = granted(a, db, owner)
    assert.deepEqual(reserveHost(a, db, owner), { kind: 'receipt', tree })
    assert.equal(reserveHost({ ...a, digest: 'changed' }, db, owner).kind, 'conflict')
    assert.deepEqual(reserveHost(b, db, owner), {
      kind: 'held', holds: [
        { hold: 'full', resource: 'sessions', open: 1, limit: 1 },
        { hold: 'pressure', resource: 'diskBytes', left: 0, need: scratch.diskBytes },
      ],
    })
    assert.equal(db.prepare('SELECT grant FROM host_grants').all().length, 1)

    const release = { ...tree, action: 'release' } as const
    const unsealed = { ...owner, observe: () => ({ ...tree, sealed: false, members: 0 }) }
    assert.equal(reserveHost(release, db, unsealed).kind, 'unknown')
    db.exec("CREATE TRIGGER fail_close BEFORE UPDATE ON host_grants BEGIN SELECT RAISE(ABORT, 'write failed'); END")
    assert.equal(reserveHost(release, db, owner).kind, 'unknown')
    assert.deepEqual(reserveHost(a, db, owner), { kind: 'receipt', tree })
    assert.equal(db.prepare('SELECT * FROM host_disk_releases').all().length, 0)
    db.exec('DROP TRIGGER fail_close')
    assert.deepEqual(reserveHost(release, db, owner), { kind: 'released', tree })
    assert.deepEqual(reserveHost(release, db, owner), { kind: 'ended', tree })
    assert.deepEqual(reserveHost(a, db, owner), { kind: 'ended', tree })
    assert.deepEqual(reserveHost(b, db, owner), {
      kind: 'held', holds: [{ hold: 'unknown', resource: 'diskBytes', reason: 'refresh disk sample after release' }],
    })
    view.nowMs = 111
    view.sample = volume('/project', 'shared', view.nowMs)
    granted(b, db, owner)
    assert.deepEqual(callerRead(), before)
  })
}

test('only the sampled storage budget separates disk commitments across host aliases and restart', t => {
  const { owner, view } = machine(2), { open } = file(t), one = open()
  const a = { ...worker('A'), host: 'node', need: scratch }
  const b = { ...worker('B', 'Q'), host: 'docker', need: scratch, diskPool: 'client claim' }
  view.sample = volume('/project', 'left')
  const tree = granted(a, one, owner)
  one.close()
  const two = open()
  for (const pool of ['left', undefined, '', 'left ']) {
    view.sample = volume('/alias', pool)
    assert.deepEqual(reserveHost(b, two, owner), {
      kind: 'held', holds: [{ hold: 'pressure', resource: 'diskBytes', left: 0, need: scratch.diskBytes }],
    })
  }
  view.sample = volume('/project', 'right')
  assert.deepEqual(reserveHost(a, two, owner), { kind: 'receipt', tree })
  granted(b, two, owner)
  view.sample = volume('/third', 'other')
  assert.deepEqual(reserveHost({ ...worker('C'), need: scratch }, two, owner), {
    kind: 'held', holds: [{ hold: 'full', resource: 'sessions', open: 2, limit: 2 }],
  })
  assert.equal(reserveHost({ ...tree, action: 'release' }, two, owner).kind, 'released')
  view.sample = volume('/alias', 'right')
  assert.equal(reserveHost({ ...worker('C'), need: scratch }, two, owner).kind, 'held')
  view.sample = volume('/alias', 'left')
  assert.equal(reserveHost({ ...worker('C'), need: scratch }, two, owner).kind, 'held')
  view.nowMs = 111
  view.sample = volume('/alias', 'left', view.nowMs)
  granted({ ...worker('C'), need: scratch }, two, owner)
})

test('a grant made before storage identities stays shared, even after its receipt is read', t => {
  const { owner, view } = machine(2), { open } = file(t), one = open()
  const a = { ...worker('A'), need: scratch }
  view.sample = volume('/project')
  const tree = granted(a, one, owner)
  one.exec('DROP TABLE IF EXISTS host_grant_disks')
  one.close()
  const two = open()
  view.sample = volume('/project', 'left')
  assert.deepEqual(reserveHost(a, two, owner), { kind: 'receipt', tree })
  view.sample = volume('/elsewhere', 'right')
  assert.equal(reserveHost({ ...worker('B'), need: scratch }, two, owner).kind, 'held')
})

test('a failed disk record cannot leave a live grant behind', t => {
  const { owner, view } = machine(2), db = file(t).open()
  view.sample = volume('/project', 'left')
  const tree = granted({ ...worker('A'), need: scratch }, db, owner)
  db.exec("CREATE TRIGGER reject_pool BEFORE INSERT ON host_grant_disks BEGIN SELECT RAISE(ABORT, 'disk'); END")
  const b = { ...worker('B'), need: scratch }
  view.sample = volume('/elsewhere', 'right')
  assert.equal(reserveHost(b, db, owner).kind, 'unknown')
  assert.deepEqual(db.prepare('SELECT grant FROM host_grants').all().map(row => row.grant), [tree.grant])
  db.exec('DROP TRIGGER reject_pool')
  granted(b, db, owner)
})

test('bounded: disk work needs a reading after every possibly shared release', () => {
  const pools = ['left', 'right', undefined]
  const possible = (name?: string) => name ? [name] : ['left', 'right']
  let cases = 0
  for (const first of pools) for (const second of pools) for (const target of pools) {
    for (const taken of [102, 103, 104, 107, 108]) {
      const db = new DatabaseSync(':memory:')
      try {
        const { owner, view } = machine()
        const releases = [{ pool: first, time: 103 }, { pool: second, time: 107 }]
        for (const { pool, time } of releases) {
          view.nowMs = time
          view.sample = volume('/project', pool, time - 1)
          const tree = granted({ ...worker(String(time)), host: 'node', need: scratch }, db, owner)
          view.sample = null
          assert.equal(reserveHost({ ...tree, action: 'release' }, db, owner).kind, 'released')
        }
        view.nowMs = 108
        view.sample = volume('/alias', target, taken)
        const next = reserveHost({ ...worker('next', 'Q'), host: 'docker', need: scratch }, db, owner)
        const safe = possible(target).every(disk => releases.every(({ pool, time }) =>
          taken > time || !possible(pool).includes(disk)))
        assert.equal(next.kind, safe ? 'granted' : 'held', JSON.stringify({ first, second, target, taken }))
        cases++
      } finally {
        db.close()
      }
    }
  }
  assert.equal(cases, 135)
})

test('disk release leaves light work eligible and a reboot starts a separate clock', t => {
  const { owner, view } = machine(), db = file(t).open()
  view.sample = volume('/project')
  const tree = granted({ ...worker('A'), need: scratch }, db, owner)
  assert.equal(reserveHost({ ...tree, action: 'release' }, db, owner).kind, 'released')
  const light = granted(worker('review'), db, owner)
  view.nowMs = 112
  assert.equal(reserveHost({ ...light, action: 'release' }, db, owner).kind, 'released')
  view.sample = volume('/project', 'left', 111)
  const pending = granted({ ...worker('B'), need: scratch }, db, owner)
  view.boot = 'b2'
  view.nowMs = 1
  view.sample = { ...sample, boot: 'b2', takenMs: 1, free: scratch, diskPool: 'left' }
  const next = { ...worker('C'), need: scratch, boot: 'b2' }
  assert.equal(reserveHost(next, db, owner).kind, 'held')
  assert.equal(reserveHost({ ...pending, action: 'settle' }, db, owner).kind, 'released')
  granted(next, db, owner)
})

test('the post-exit clock must still belong to the authorized host and boot', t => {
  const { owner, view } = machine(), db = file(t).open()
  view.sample = volume('/project', 'left')
  const a = { ...worker('A'), need: scratch }
  const tree = granted(a, db, owner)
  const command = { ...tree, host: 'node', action: 'release' } as const
  for (const change of [{ allowed: false }, { boot: 'other' }, { host: 'other' }, { aliases: [] }, { nowMs: 109 }, { nowMs: NaN }]) {
    let checked = false
    owner.current = () => checked ? { ...view, ...change } : view
    owner.observe = item => {
      checked = true
      return { ...item, sealed: true, members: 0 }
    }
    assert.equal(reserveHost(command, db, owner).kind, 'allowed' in change ? 'denied' : 'conflict')
    checked = false
    assert.deepEqual(reserveHost(a, db, owner), { kind: 'receipt', tree })
  }
})

test('the disk refresh requirement commits together with closing the grant', t => {
  const { owner, view } = machine(), db = file(t).open()
  view.sample = volume('/project', 'left')
  const a = { ...worker('A'), need: scratch }
  const tree = granted(a, db, owner)
  const release = { ...tree, action: 'release' } as const
  for (const effect of ['INSERT ON host_disk_releases', 'UPDATE ON host_grants']) {
    db.exec(`CREATE TRIGGER skip_write BEFORE ${effect} BEGIN SELECT RAISE(IGNORE); END`)
    assert.equal(reserveHost(release, db, owner).kind, 'unknown')
    assert.deepEqual(reserveHost(a, db, owner), { kind: 'receipt', tree })
    assert.deepEqual(db.prepare('SELECT * FROM host_disk_releases').all(), [])
    db.exec('DROP TRIGGER skip_write')
  }
  assert.equal(reserveHost(release, db, owner).kind, 'released')
  assert.equal(reserveHost({ ...worker('B'), need: scratch }, db, owner).kind, 'held')
})

test('independent connections share one slot, recover after reply loss and release only once', t => {
  const { open } = file(t)
  const one = open(), two = open(), { owner } = machine()
  const a = worker('A'), b = worker('B', 'Q')
  const tree = granted({ ...a, host: 'docker' }, one, owner)
  one.close()
  assert.equal(reserveHost({ ...b, host: 'node' }, two, owner).kind, 'held')
  const reopened = open()
  assert.deepEqual(reserveHost(a, reopened, owner), { kind: 'receipt', tree })
  for (const changed of [
    { digest: 'other' }, { attempt: 'other' }, { binding: 'other' }, { project: 'other' }, { need: { ...zero, pids: 2 } },
  ]) assert.equal(reserveHost({ ...a, ...changed }, two, owner).kind, 'conflict')
  const release = { ...tree, action: 'release' } as const
  assert.deepEqual(reserveHost(release, two, owner), { kind: 'released', tree })
  granted(b, reopened, owner)
  assert.deepEqual(reserveHost(release, reopened, owner), { kind: 'ended', tree })
  assert.equal(reserveHost(a, two, owner).kind, 'ended')
  assert.equal(reserveHost(worker('C'), two, owner).kind, 'held')
})

type View = ReturnType<HostAuthority['current']>

// Each instance opens the same file before the start signal. Successful replies lose their grant IDs.
async function race(t: TestContext, path: string, instances: { jobs: HostReservation[], view: View }[]) {
  const signal = new Int32Array(new SharedArrayBuffer(4))
  const code = `import { DatabaseSync } from 'node:sqlite'
    import { parentPort, workerData } from 'node:worker_threads'
    import { reserveHost } from ${JSON.stringify(new URL('./grants.ts', import.meta.url).href)}
    const { signal, path, jobs, view } = workerData
    const db = new DatabaseSync(path, { timeout: 5000 })
    parentPort.postMessage('ready')
    Atomics.wait(signal, 0, 0, 10000)
    const replies = jobs.map(job => {
      const answer = reserveHost(job, db, {current: () => view, observe: () => null})
      return answer.kind === 'granted' ? 'lost' : answer.kind
    })
    db.close()
    parentPort.postMessage(replies)`
  const workers = instances.map(instance => new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)), {
    workerData: { signal, path, ...instance },
  }))
  t.after(async () => { await Promise.all(workers.map(w => w.terminate())) })
  await Promise.all(workers.map(w => once(w, 'message')))
  const replies = workers.map(w => once(w, 'message').then(([results]): string[] => results))
  Atomics.store(signal, 0, 1)
  Atomics.notify(signal, 0)
  return (await Promise.all(replies)).flat()
}

test('sixteen children for one ticket race through two local instances for four host slots', async t => {
  const { path, open } = file(t)
  const { owner, view } = machine(4)
  const instances = ['node', 'docker'].map(host => ({
    view, jobs: Array.from({ length: 8 }, (_, i) => ({ ...worker(host + i), host })),
  }))
  const replies = await race(t, path, instances)
  assert.equal(replies.filter(r => r === 'lost').length, 4)
  assert.equal(replies.filter(r => r === 'held').length, 12)
  const jobs = instances.flatMap(i => i.jobs), db = open()
  const winners = jobs.filter((_, i) => replies[i] === 'lost')
  const receipts = winners.map(job => {
    const receipt = reserveHost(job, db, owner)
    assert.equal(receipt.kind, 'receipt')
    return receipt.tree
  })
  assert.equal(new Set(receipts.map(r => r.grant)).size, 4)
  assert.equal(reserveHost(worker('late'), db, owner).kind, 'held')
  assert.equal(reserveHost({ ...receipts[0], action: 'release' }, db, owner).kind, 'released')
  granted(worker('late'), db, owner)
  assert.equal(reserveHost(worker('extra'), db, owner).kind, 'held')
  for (const [index, job] of winners.entries()) {
    assert.deepEqual(reserveHost(job, db, owner), { kind: index === 0 ? 'ended' : 'receipt', tree: receipts[index] })
  }
})

function child(session: HostReservation, tree: GrantTree, id: string): Extract<HostReservation, { kind: 'step' }> {
  return {
    ...session, kind: 'step', dispatch: 'step-' + id, binding: 'tool-' + id, parent: tree.grant,
    invocation: id, need: { ...zero, memoryBytes: 4 * GiB },
  }
}

test('with both sessions full, two projects race for one build increment and recover the lost receipt', async t => {
  const { open, path } = file(t), db = open()
  const { owner, view } = machine(2)
  const sessions = ['A', 'B'].map(project => worker(project, project))
  const instances = sessions.map(job => {
    const tree = granted(job, db, owner)
    const parent = { ...tree, attempt: job.attempt, live: true, expiresAtMs: 111 }
    return { jobs: [child(job, tree, job.project)], view: { ...view, parent } }
  })
  const replies = await race(t, path, instances)
  assert.deepEqual(replies.slice().sort(), ['held', 'lost'])
  const [winner, loser] = ['lost', 'held'].map(result => instances[replies.indexOf(result)])
  const renewed = open()
  const receipt = reserveHost(winner.jobs[0], renewed, owner)
  assert.equal(receipt.kind, 'receipt')
  assert.equal(reserveHost(worker('third'), db, owner).kind, 'held')
  for (const session of sessions) assert.equal(reserveHost(session, db, owner).kind, 'receipt')
  view.parent = loser.view.parent
  assert.equal(reserveHost(loser.jobs[0], db, owner).kind, 'held')
  assert.equal(reserveHost({ ...receipt.tree, action: 'release' }, renewed, owner).kind, 'released')
  granted(loser.jobs[0], db, owner)
  for (const session of sessions) assert.equal(reserveHost(session, db, owner).kind, 'receipt')
})

test('a child cannot rebind an invocation or borrow a foreign, expired or abandoned session', t => {
  const db = file(t).open(), { owner, view } = machine(2)
  const session = worker('one'), tree = granted(session, db, owner), job = child(session, tree, 'run')
  const other = granted(worker('two'), db, owner)
  const current = { ...tree, attempt: session.attempt, live: true, expiresAtMs: 120 }
  for (const parent of [undefined, { ...current, live: false }, { ...current, expiresAtMs: view.nowMs },
    { ...current, grant: other.grant }, { ...current, attempt: 'other' }, { ...current, binding: 'other' }]) {
    view.parent = parent
    assert.equal(reserveHost(job, db, owner).kind, 'conflict')
  }
  view.parent = current
  for (const changed of [{ parent: other.grant }, { project: 'Q' }, { boot: 'gone' }, { attempt: 'child-two' }]) {
    assert.equal(reserveHost({ ...job, ...changed }, db, owner).kind, 'conflict')
  }
  const tool = granted(job, db, owner)
  assert.equal(reserveHost({ ...job, parent: other.grant }, db, owner).kind, 'conflict')
  assert.equal(reserveHost({ ...tool, action: 'release' }, db, owner).kind, 'released')
  assert.equal(reserveHost({ ...job, dispatch: 'new', binding: 'different' }, db, owner).kind, 'conflict')
})

test('a lost reservation answer remains discoverable after restart on another boot', t => {
  const { open } = file(t)
  const { owner, view } = machine()
  const db = open()
  const request = worker('missing')
  reserveHost(request, db, owner)
  db.close()

  const restarted = open()
  view.boot = 'b2'
  view.sample = { ...sample, boot: 'b2' }
  const next = { ...worker('new'), boot: 'b2' }
  assert.equal(reserveHost(next, restarted, owner).kind, 'held')
  view.allowed = false
  assert.equal(reserveHost(request, restarted, owner).kind, 'denied')
  view.allowed = true
  const found = reserveHost(request, restarted, owner)
  assert.equal(found.kind, 'receipt')
  assert.equal(found.tree.boot, 'b1')
  assert.equal(reserveHost({ ...found.tree, action: 'settle' }, restarted, owner).kind, 'released')
  assert.equal(reserveHost(request, restarted, owner).kind, 'ended')
  assert.equal(reserveHost(next, restarted, owner).kind, 'granted')
})

test('boot replacement holds old occupancy until settlement and stale release never frees the new grant', t => {
  const { open } = file(t), db = open(), { owner, view } = machine()
  const old = granted(worker('prior'), db, owner)
  assert.equal(reserveHost({ ...old, action: 'settle' }, db, owner).kind, 'conflict')
  view.boot = 'b2'
  view.sample = { ...sample, boot: 'b2' }
  const next = { ...worker('next'), boot: 'b2', binding: old.binding }
  assert.deepEqual(reserveHost(worker('prior'), db, owner), { kind: 'receipt', tree: old })
  assert.equal(reserveHost(worker('unused'), db, owner).kind, 'conflict')
  assert.equal(reserveHost(next, db, owner).kind, 'held')
  assert.equal(reserveHost({ ...old, action: 'release' }, db, owner).kind, 'conflict')
  assert.equal(reserveHost({ ...old, action: 'settle' }, db, owner).kind, 'released')
  const current = granted(next, open(), owner)
  const stale = { ...current, boot: old.boot, action: 'release' } as const
  assert.equal(reserveHost(stale, db, owner).kind, 'conflict')
  const third = { ...worker('third'), boot: 'b2' }
  assert.equal(reserveHost(third, db, owner).kind, 'held')
  assert.equal(reserveHost({ ...current, action: 'release' }, db, owner).kind, 'released')
  assert.equal(reserveHost({ ...current, action: 'release' }, db, owner).kind, 'ended')
  granted(third, db, owner)
})

test('a missing, unsealed or mismatched observation cannot release an exact grant', t => {
  const db = file(t).open(), { owner, view } = machine()
  const tree = granted(worker('A'), db, owner)
  const release = { ...tree, action: 'release' } as const
  view.sample = null
  for (const patch of [{ sealed: false }, { members: 1 }, { boot: 'new' }, { grant: 'wrong' },
    { binding: 'other' }, { host: 'other' }, { members: -1 }, { members: NaN }]) {
    owner.observe = () => ({ ...tree, sealed: true, members: 0, ...patch })
    assert.equal(reserveHost(release, db, owner).kind, 'unknown')
  }
  owner.observe = () => null
  assert.equal(reserveHost(release, db, owner).kind, 'unknown')
  assert.equal(reserveHost(worker('A'), db, owner).kind, 'receipt')
  owner.observe = () => ({ ...tree, members: 0, sealed: true })
  assert.equal(reserveHost(release, db, owner).kind, 'released')
  assert.equal(reserveHost(worker('B'), db, owner).kind, 'held')
  view.sample = sample
  granted(worker('B'), db, owner)
})

test('keep the grant after launcher loss until a real local helper exits and the tree is sealed', async t => {
  const { open } = file(t), { owner } = machine(), first = open()
  const tree = granted(worker('A'), first, owner)
  const helper = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] })
  t.after(() => { helper.stdin.end() })
  await once(helper, 'spawn')
  first.close()
  const db = open()
  // Controlled one-helper fixture. Sealing and process attribution are supplied by the sandbox owner.
  owner.observe = grant => ({ ...grant, sealed: true, members: helper.exitCode === null ? 1 : 0 })
  const cleanup = () => finish(tree, { stop: async () => {}, observe: async grant => owner.observe(grant) }, {
    released: async () => null,
    async release(grant) {
      const result = reserveHost({ ...grant, action: 'release' }, db, owner)
      assert.equal(result.kind, 'released')
      return result.tree
    },
  })
  assert.deepEqual(await cleanup(), { kind: 'observed', ...host, binding: tree.binding, treeEmpty: false, released: false })
  assert.equal(reserveHost(worker('B'), db, owner).kind, 'held')
  const exited = once(helper, 'exit')
  helper.stdin.end()
  assert.deepEqual(await exited, [0, null])
  assert.deepEqual(await cleanup(), { kind: 'observed', ...host, binding: tree.binding, treeEmpty: true, released: true })
  granted(worker('B'), db, owner)
})

test('one host transaction charges only the unseen part, including partial use', () => {
  for (let measured = 0; measured <= 4; measured++) for (let demand = 1; demand <= 7; demand++) {
    const db = new DatabaseSync(':memory:')
    try {
      const { owner, view } = machine(2)
      view.protect = { ...zero, memoryBytes: GiB }
      const tree = granted({ ...worker('first'), need: { ...zero, memoryBytes: 4 * GiB } }, db, owner)
      view.sample = {
        ...sample, free: { ...zero, memoryBytes: 7 * GiB },
        used: measured ? [{ grant: tree.grant, amounts: { ...zero, memoryBytes: measured * GiB } }] : [],
      }
      const next = reserveHost({ ...worker('next'), need: { ...zero, memoryBytes: demand * GiB } }, db, owner)
      // At most 7 + measured GiB was available before the resident worker and operator reserve.
      assert.equal(next.kind, 4 + 1 + demand <= 7 + measured ? 'granted' : 'held')
    } finally {
      db.close()
    }
  }
})

test('one shared physical budget binds all aliases under the current ceilings and pressure', t => {
  const { open } = file(t), db = open()
  const { view, owner } = machine(2)
  const heavy = { ...worker('build', 'A'), need: { ...zero, memoryBytes: 16 * GiB } }
  const tree = granted({ ...heavy, host: 'node' }, db, owner)
  const other = { ...worker('repair', 'B'), host: 'docker', need: heavy.need }
  assert.equal(reserveHost(other, db, owner).kind, 'held')
  assert.equal(reserveHost({ ...worker('seed', 'C'), need: heavy.need }, open(), owner).kind, 'held')
  view.ceilings = [{ name: 'sessions', kind: 'worker', limit: 1 }]
  const light = { ...worker('review', 'B'), host: 'docker' }
  assert.equal(reserveHost(light, open(), owner).kind, 'held')
  view.ceilings = [{ name: 'sessions', kind: 'worker', limit: 2 }]
  granted(light, db, owner)
  assert.equal(reserveHost({ ...worker('3'), host: 'remote' }, db, owner).kind, 'conflict')
  assert.equal(reserveHost(worker('3'), open(), owner).kind, 'held')
  assert.deepEqual(reserveHost(heavy, open(), owner), { kind: 'receipt', tree })
})

test('busy, unavailable, unapproved and stale states cannot reserve or release a slot', t => {
  const { open } = file(t), one = open(), two = open(), { view, owner } = machine()
  const request = worker('child')
  one.exec('BEGIN IMMEDIATE')
  assert.equal(reserveHost(request, one, owner).kind, 'busy')
  assert.equal(reserveHost(request, two, owner).kind, 'busy')
  one.exec('ROLLBACK')
  const current = owner.current
  owner.current = () => { throw Error('host unavailable') }
  assert.equal(reserveHost(request, two, owner).kind, 'unknown')
  owner.current = current
  view.allowed = false
  assert.equal(reserveHost(request, one, owner).kind, 'denied')
  view.allowed = true
  for (const reading of [null, { ...sample, boot: 'old' }, { ...sample, takenMs: 1 }]) {
    view.sample = reading
    assert.equal(reserveHost(request, two, owner).kind, 'held')
  }
  view.sample = sample
  const tree = granted(request, two, owner)
  view.allowed = false
  assert.equal(reserveHost({ ...tree, action: 'release' }, one, owner).kind, 'denied')
  assert.equal(reserveHost(request, one, owner).kind, 'denied')
  view.allowed = true
  assert.equal(reserveHost(worker('other'), one, owner).kind, 'held')
})

test('read the current launcher grant and sample only after taking the shared write lock', t => {
  const { open } = file(t), first = open(), peer = open(), { view, owner } = machine()
  const competing: string[] = []
  let descriptors = 0, pids = 30
  const local: HostAuthority = {
    ...owner,
    current() {
      const measured = sampleHost({ checkout: '/work', cgroup: null }, {
        clock: () => ({ ...host, nowMs: view.nowMs }),
        machine() {
          competing.push(reserveHost(worker('peer'), peer, owner).kind)
          return { ...zero, pids, descriptors }
        },
        statfs: () => ({ bavail: 100n, bsize: 4096n }),
      })
      return { ...view, sample: measured, allowed: measured?.launcher === 'ready' }
    },
  }
  const job = worker('A')
  assert.equal(reserveHost(job, first, local).kind, 'denied')
  descriptors = 4
  pids = 0
  assert.equal(reserveHost(job, first, local).kind, 'held')
  pids = 1
  granted(job, first, local)
  assert.deepEqual(competing, ['busy', 'busy', 'busy'])
  assert.equal(reserveHost(worker('peer'), peer, owner).kind, 'held')
})

test('reject invalid identities, demands and duplicate live session attempts', t => {
  const db = file(t).open(), { owner } = machine(3)
  const job = worker('A')
  for (const bad of [
    { dispatch: '' }, { binding: 'x\0y' }, { digest: '  ' }, { attempt: '\ud800' },
    { need: zero }, { need: { ...zero, pids: -1 } }, { need: { ...zero, cpuMillis: 0.5 } },
    { need: { ...zero, pids: Number.MAX_SAFE_INTEGER + 1 } },
  ]) assert.equal(reserveHost({ ...job, ...bad }, db, owner).kind, 'conflict')
  granted(job, db, owner)
  assert.equal(reserveHost({ ...worker('B'), attempt: job.attempt }, db, owner).kind, 'conflict')
  assert.equal(reserveHost({ ...worker('B'), binding: job.binding }, db, owner).kind, 'conflict')
})
