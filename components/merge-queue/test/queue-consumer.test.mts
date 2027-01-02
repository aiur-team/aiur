// Two candidates, lost replies and clients that disappear. The provider, target and test runner are simulated.
// A SQLite file is the shared record. Nothing is sent to GitHub, and nothing is merged.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import type { Admission } from '../src/admit.ts'
import type { QueueIntent, ReviewRequest } from '../src/enqueue.ts'
import type { LandingRead, Submission } from '../src/observe-landing.ts'
import { resumeProbes, resumeQueue, type FailedBatch, type Probe, type ProbeContext, type ProbeRunner, type QueueHost, type QueueRecord, type RecordStore } from './queue-consumer.mts'

const check = { name: 'test', producer: 'ci' }, target = { repo: 'o/r', branch: 'main', policyRev: 'P' }
/** A target snapshot at `base` for approved and tested pull requests. `tested` is the base of that evidence. */
function admission(base: string, prs: readonly number[], tested = base): Admission {
  return { ...target, base, current: true, protected: true, required: [check], writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false,
    members: prs.map(pr => {
      const revision = { ...target, base: tested, pr, head: 'h' + pr }
      return { pr, head: 'h' + pr, author: 'writer', internal: true, draft: false, carried: [], review: { ...revision, approved: true, independentHuman: true }, checks: [{ ...revision, ...check, result: 'success' }] }
    }) }
}
const ask = (key: string, base: string, prs: readonly number[], change: Partial<ReviewRequest> = {}, tested = base): ReviewRequest => ({ key, provider: 'native', generation: 1, authorized: true, paused: false,
  authorityRef: 'grant', proofRefs: ['approval', 'checks'], mode: 'automatic', method: 'squash', admission: admission(base, prs, tested), ...change })

/** The shared record. Each use opens the file again, as a new client on another host would. */
function shared(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'queue-consumer-')), file = join(root, 'record.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const first = new DatabaseSync(file), empty: QueueRecord = { operations: new Map(), probes: new Map() }
  first.exec('create table record (state blob not null)')
  first.prepare('insert into record values (?)').run(serialize(empty))
  first.close()
  return (): RecordStore => ({ transact(decide) {
    const db = new DatabaseSync(file, { timeout: 5000 })
    try {
      db.exec('begin immediate')
      const saved = deserialize(db.prepare('select state from record').get()!.state as Uint8Array) as QueueRecord, result = decide(saved)
      db.prepare('update record set state = ?').run(serialize(saved))
      db.exec('commit')
      return result
    } finally { db.close() }
  } })
}

/** A provider with one queue and one target. `lose` drops the reply after the write. */
function provider() {
  // The provider owns the writer generation. It never takes it from the request.
  const sim = { base: 'M', generation: 1, writers: ['native'] as Admission['writers'], hold: undefined as Promise<void> | undefined, lose: false, offline: false, entries: new Map<string, { intent: QueueIntent, entry: string }>(), sent: [] as string[], commits: [] as { parent: string, commit: string, tree: string }[],
    landed: new Map<string, string>(), left: new Set<string>(), proven: 9, reads: 0 }
  const host: QueueHost = {
    provider: 'native', atomic: true,
    async enqueue(intent, allowed) {
      // The provider compares the request with its own current state as it inserts.
      const live = ask(intent.key, sim.base, intent.members.map(m => m.pr), { generation: sim.generation })
      if (!allowed({ ...live, admission: { ...live.admission, writers: sim.writers } })) return { intent, kind: 'refused', complete: true }
      sim.sent.push(intent.key)
      const entry = 'E' + (sim.entries.size + 1)
      sim.entries.set(intent.key, { intent, entry })
      if (sim.lose) throw new Error('connection lost')
      return { intent, kind: 'queued', entry, complete: true }
    },
    async lookup(intent) {
      if (sim.offline) throw new Error('offline')
      const found = sim.entries.get(intent.key)
      return found && { intent: found.intent, kind: 'queued', entry: found.entry, complete: true }
    },
    async landing(request: Submission): Promise<LandingRead> {
      // `hold` delays the reply, not the reading.
      const { hold } = sim, read = found(request)
      await hold
      return read
    },
  }
  function found(request: Submission): LandingRead {
    sim.reads++
    if (sim.offline) throw new Error('offline')
    const from = sim.commits.findIndex(({ parent }) => parent === request.base), path = from < 0 ? [] : sim.commits.slice(from), tip = path.at(-1)?.commit ?? request.base
    const { repo, branch, base, entry } = request, members = request.members.slice(0, sim.proven), commit = sim.landed.get(request.key), history = { repo, branch, path, tip }
    if (sim.left.has(request.key)) return { history, mappings: [], exit: { request, tip, complete: true, active: [], open: true, removedWithoutLanding: true, reason: 'checks failed' } }
    if (!commit) return { history, mappings: [] }
    const route = { kind: 'group', sha: 'group-' + request.key, entries: members.map((_, i) => i ? entry + '-' + i : entry!) } as const
    return { history, mappings: [{ test: { request, members, tree: 'tree-' + commit, route, result: 'success', authorized: true }, association: { repo, branch, base, commit, members, route } }] }
  }
  const land = (key: string, commit: string) => { sim.commits.push({ parent: sim.base, commit, tree: 'tree-' + commit }); sim.landed.set(key, commit); sim.base = commit }
  return { sim, host, land }
}
const states = (lines: Awaited<ReturnType<typeof resumeQueue>>) => lines.map(({ key, state }) => key + ' ' + state)

test('a fresh client finds the lost entry, and the next candidate needs evidence for the new base', async t => {
  const store = shared(t), { sim, host, land } = provider(), one = ask('one', 'M', [1])
  sim.lose = true
  assert.deepEqual(await resumeQueue(store(), host, [one]), [{ key: 'one', members: [{ pr: 1, head: 'h1' }], state: 'uncertain', entry: undefined }])
  sim.lose = false
  // The first candidate lands before anybody has seen the reply. The second one was tested on the old base.
  land('one', 'S')
  const lines = await resumeQueue(store(), host, [ask('two', 'S', [2], {}, 'M')])
  const landed = { key: 'one', members: [{ pr: 1, head: 'h1' }], state: 'landed', entry: 'E1', commit: 'S' }
  assert.deepEqual(lines, [landed, { key: 'two', members: [{ pr: 2, head: 'h2' }], state: 'stale', reason: 'Reviewed revision or target changed' }])
  assert.deepEqual(sim.sent, ['one'])
  assert.deepEqual(states(await resumeQueue(store(), host, [ask('two', 'S', [2])])), ['one landed', 'two queued'])
  land('two', 'T')
  for (let i = 0; i < 3; i++) assert.deepEqual(await resumeQueue(store(), host, []), [landed, { key: 'two', members: [{ pr: 2, head: 'h2' }], state: 'landed', entry: 'E2', commit: 'T' }])
  // One read before the landing and one after it, for the second request. Finished work is not read again.
  assert.equal(sim.reads, 2)
  assert.deepEqual(sim.sent, ['one', 'two'])
})

test('with two entries in the queue a new client sends neither again, and without proof nothing has landed', async t => {
  const store = shared(t), { sim, host, land } = provider(), both = [ask('one', 'M', [1]), ask('two', 'M', [2])]
  await resumeQueue(store(), host, both.slice(0, 1))
  sim.lose = true
  assert.deepEqual(states(await resumeQueue(store(), host, both.slice(1))), ['one queued', 'two uncertain'])
  sim.offline = true
  for (let i = 0; i < 2; i++) assert.deepEqual(states(await resumeQueue(store(), host, both)), ['one queued', 'two uncertain'])
  // While one reply is open, no other candidate starts.
  assert.deepEqual((await resumeQueue(store(), host, [ask('three', 'M', [3])])).at(-1), { key: 'three', members: [{ pr: 3, head: 'h3' }], state: 'blocked', reason: 'Reconcile the original queue request first' })
  sim.offline = false
  assert.deepEqual(states(await resumeQueue(store(), host, both)), ['one queued', 'two queued'])
  // Two readers see the same entries without a result. Each reports them, and nobody writes.
  for (const lines of await Promise.all([1, 2].map(() => resumeQueue(store(), host, [])))) assert.deepEqual(states(lines), ['one queued', 'two queued'])
  // A commit on the target from somebody else is not our landing.
  land('somebody', 'X')
  assert.deepEqual(states(await resumeQueue(store(), host, [])), ['one queued', 'two queued'])
  assert.deepEqual(sim.sent, ['one', 'two'])
})

test('a timer, a replayed event and a coordinator that wake together send once', async t => {
  const store = shared(t), { sim, host } = provider(), one = ask('one', 'M', [1])
  const found = await Promise.all([1, 2, 3].map(() => resumeQueue(store(), host, [one])))
  assert.deepEqual(sim.sent, ['one'])
  assert.ok(found.every(lines => lines.length === 1))
  assert.deepEqual(states(await resumeQueue(store(), host, [one])), ['one queued'])
})

test('an entry that left the queue did not land, stays in the record and frees its pull request', async t => {
  const store = shared(t), { sim, host } = provider(), one = ask('one', 'M', [1])
  await resumeQueue(store(), host, [one])
  assert.equal((await resumeQueue(store(), host, [ask('again', 'M', [1])])).at(-1)?.state, 'blocked', 'the first entry is still active')
  sim.left.add('one')
  const followUp = { key: JSON.stringify(['o/r', 'main', 'native', 1, 'one', 'E1']), reason: 'checks failed' }
  const left = { key: 'one', members: [{ pr: 1, head: 'h1' }], state: 'left', entry: 'E1', followUp }
  assert.deepEqual(await resumeQueue(store(), host, [one]), [left], 'the same key is never sent again')
  // Later reads cannot turn it into a landing, and a new key is a new operation.
  sim.left.clear()
  assert.deepEqual(await resumeQueue(store(), host, []), [left])
  assert.deepEqual(states(await resumeQueue(store(), host, [ask('again', 'M', [1])])), ['one left', 'again queued'])
  assert.deepEqual(sim.sent, ['one', 'again'])
  const [saved] = store().transact(({ operations }) => [...operations.values()])
  assert.deepEqual([saved.observation.kind, saved.request, saved.settlement?.kind], ['queued', one, 'left'])
})

test('only an exit for the exact journal entry releases its reservation', async t => {
  const store = shared(t), { sim, host } = provider(), again = ask('again', 'M', [1])
  await resumeQueue(store(), host, [ask('one', 'M', [1])])
  sim.left.add('one')
  type Exit = NonNullable<LandingRead['exit']>
  const cases: ((exit: Exit) => void)[] = [
    exit => { exit.complete = false },
    exit => { exit.active = ['E1'] },
    exit => { exit.tip = 'different' },
    exit => { exit.request = { ...exit.request, repo: 'other/repo' } },
    exit => { exit.request = { ...exit.request, generation: 2 } },
    exit => { exit.request = { ...exit.request, entry: 'E2' } },
    exit => { exit.request.proofRefs = ['changed while reading'] },
  ]
  for (const change of cases) {
    const observer = { ...host, async landing(request: Submission) {
      const result = await host.landing(request)
      assert.ok(result?.exit)
      change(result.exit)
      return result
    } }
    assert.deepEqual(states(await resumeQueue(store(), observer, [again])), ['one queued', 'again blocked'])
  }
  assert.deepEqual(sim.sent, ['one'])
  assert.deepEqual(states(await resumeQueue(store(), host, [])), ['one left'])
})

test('a failed membership read keeps its reservation while a neighboring PR lands', async t => {
  const store = shared(t), { host, land, sim } = provider()
  await resumeQueue(store(), host, [ask('one', 'M', [1]), ask('two', 'M', [2])])
  land('two', 'S')
  for (const failure of ['throw', 'reject']) {
    const observer = { ...host, landing(request: Submission) {
      if (request.key !== 'one') return host.landing(request)
      if (failure === 'throw') throw new Error('reader offline')
      return Promise.reject(new Error('reader offline'))
    } }
    const rows = await resumeQueue(store(), observer, [ask('retry', 'S', [1])])
    assert.deepEqual(states(rows), ['one queued', 'two landed', 'retry blocked'])
  }
  assert.deepEqual(sim.sent, ['one', 'two'])
})

test('a group with proof for one member is not finished, and a later lost read does not erase that proof', async t => {
  for (const left of [false, true]) {
    const store = shared(t), { sim, host, land } = provider(), later = ask('later', 'S', [3], { generation: 2 })
    await resumeQueue(store(), host, [ask('pair', 'M', [1, 2])])
    land('pair', 'S')
    sim.proven = 1
    assert.deepEqual(states(await resumeQueue(store(), host, [later])), ['pair partial', 'later blocked'])
    if (left) sim.left.add('pair')
    const held = left ? 'pair contested' : 'pair partial'
    assert.deepEqual(states(await resumeQueue(store(), host, [later])), [held, 'later blocked'])
    sim.left.clear()
    sim.proven = 0
    assert.deepEqual(states(await resumeQueue(store(), host, [later])), [held, 'later blocked'])
    sim.proven = 2
    sim.generation = 2
    assert.deepEqual(states(await resumeQueue(store(), host, [later])), left ? ['pair contested', 'later blocked'] : ['pair landed', 'later queued'])
  }
})

test('a new writer generation starts only after every earlier operation is settled', async t => {
  const store = shared(t), { sim, host, land } = provider()
  await resumeQueue(store(), host, [ask('one', 'M', [1]), ask('two', 'M', [2])])
  land('one', 'S')
  const next = ask('three', 'S', [3], { generation: 2 })
  assert.deepEqual(states(await resumeQueue(store(), host, [next])), ['one landed', 'two queued', 'three blocked'])
  sim.left.add('two')
  // The provider has not handed over yet, so it refuses the new writer. A refusal is final for its key.
  assert.deepEqual(states(await resumeQueue(store(), host, [ask('early', 'S', [3], { generation: 2 })])), ['one landed', 'two left', 'early refused'])
  sim.generation = 2
  assert.deepEqual(states(await resumeQueue(store(), host, [next])), ['one landed', 'two left', 'early refused', 'three queued'])
  // The old writer comes back with its old generation.
  assert.equal((await resumeQueue(store(), host, [ask('late', 'S', [4])])).at(-1)?.state, 'blocked')
  // All work is settled now and the base is fresh. Only the provider still knows that generation 1 is over.
  land('three', 'T')
  assert.deepEqual(states(await resumeQueue(store(), host, [ask('late', 'T', [4])])).slice(-2), ['three landed', 'late refused'])
  assert.deepEqual([sim.sent, sim.entries.size], [['one', 'two', 'three'], 3])
})

test('a target without a queue writer gets a preview, and one with two writers or an unknown list is blocked', async t => {
  const cases = [[[], 'preview'], [['native', 'external'], 'blocked'], [['external'], 'blocked'], [null, 'blocked']] as const
  for (const [writers, state] of cases) {
    const store = shared(t), { sim, host } = provider(), one = ask('one', 'M', [1])
    assert.deepEqual(states(await resumeQueue(store(), host, [{ ...one, admission: { ...one.admission, writers } }])), ['one ' + state])
    store().transact(({ operations }) => assert.equal(operations.size, 0))
    // The writers changed after the request was prepared. The provider sees it as it inserts.
    sim.writers = writers
    assert.deepEqual(states(await resumeQueue(store(), host, [one])), ['one refused'])
    assert.deepEqual([sim.sent, sim.entries.size], [[], 0])
  }
})

function joinedRead(admissions: Submission[]): LandingRead {
  const members = admissions.flatMap(a => a.members)
  const route = { kind: 'group', sha: 'group', entries: ['E1', 'E2'] } as const
  const { repo, branch } = target, commit = 'S', tree = 'tree-S'
  return {
    history: { repo, branch, path: [{ parent: 'M', commit, tree }], tip: commit }, admissions,
    mappings: admissions.map(request => ({
      test: { request, members, tree, route, result: 'success', authorized: true },
      association: { repo, branch, base: 'M', commit, members, route },
    })),
  }
}

test('a group can land with exit status, while a contradictory receipt still holds the entire group', async t => {
  const store = shared(t), { sim, host } = provider()
  await resumeQueue(store(), host, [ask('one', 'M', [1]), ask('two', 'M', [2])])
  const admissions: Submission[] = []
  await resumeQueue(store(), { ...host, async landing(plan) { admissions.push(plan); return undefined } }, [])
  const observe = (request: Submission, removed: boolean) => resumeQueue(store(), {
    ...host, async landing(plan) {
      if (plan.key !== 'one') return
      return { ...joinedRead(admissions), exit: { request, tip: 'S', complete: true, active: [],
        open: removed, removedWithoutLanding: removed, reason: removed ? 'removed' : 'merged' } }
    },
  }, [])
  for (const item of admissions)
    assert.deepEqual(states(await observe(item, true)), ['one queued', 'two queued'])
  assert.deepEqual(states(await observe(admissions[0], false)), ['one landed', 'two landed'])
  assert.deepEqual(sim.sent, ['one', 'two'])
})

test('a verified exit can retain its old group and frees only its own admission', async t => {
  for (const grouped of [true, false]) {
    const store = shared(t), { sim, host } = provider()
    await resumeQueue(store(), host, [ask('one', 'M', [1]), ask('two', 'M', [2])])
    const admissions: Submission[] = []
    await resumeQueue(store(), { ...host, async landing(plan) { admissions.push(plan); return undefined } }, [])
    const observe = async (entries?: Submission[]) => resumeQueue(store(), {
      ...host, async landing(plan) {
        const read = await host.landing(plan)
        return read?.exit ? { ...read, admissions: entries } : read
      },
    }, [])
    sim.left.add('one')
    const changed = { ...admissions[1], proofRefs: ['different'] }
    assert.deepEqual(states(await observe([admissions[0], changed])), ['one queued', 'two queued'])
    assert.deepEqual(states(await observe([admissions[0], admissions[0]])), ['one queued', 'two queued'])
    assert.deepEqual(states(await observe([admissions[1]])), ['one queued', 'two queued'])
    assert.deepEqual(states(await observe([{ ...admissions[0], proofRefs: ['other'] }])), ['one queued', 'two queued'])
    const original = grouped ? admissions : undefined
    const first = await observe(original)
    assert.deepEqual(states(first), ['one left', 'two queued'])
    sim.left.add('two')
    const last = await observe(original)
    assert.deepEqual(states(last), ['one left', 'two left'])
    assert.deepEqual(first[0], last[0])
    assert.notEqual(last[0].followUp?.key, last[1].followUp?.key)
    assert.deepEqual(await observe(original), last)
    assert.deepEqual(sim.sent, ['one', 'two'])
  }
})

test('a target association holds a second submission even before its lost reply is recovered', async t => {
  for (const journal of [true, false]) for (const exit of ['absent', 'incomplete', 'complete']) {
    for (const lost of [true, false]) for (const left of [true, false]) {
      const store = shared(t), { sim, host } = provider()
      await resumeQueue(store(), host, [ask('one', 'M', [1])])
      sim.lose = lost
      await resumeQueue(store(), host, [ask('two', 'M', [2])])
      sim.lose = false
      const receipt = (one: Submission) => joinedRead([one,
        { ...one, key: 'two', entry: 'E2', members: [{ pr: 2, head: 'h2' }] }])
      const first = await resumeQueue(store(), {
        ...host, async lookup() { return undefined },
        async landing(one) {
          if (one.key !== 'one') return
          const read = receipt(one)
          if (!journal) delete read.admissions
          if (exit !== 'absent') read.exit = { request: one, tip: 'S', open: true, active: [],
            complete: exit === 'complete', removedWithoutLanding: true, reason: 'removed' }
          return { ...read, mappings: read.mappings.slice(0, 1) }
        },
      }, [])
      assert.deepEqual(states(first), ['one queued', lost ? 'two uncertain' : 'two queued'])
      if (lost) {
        const contradicted = await resumeQueue(store(), {
          ...host, async lookup(intent) { return { kind: 'refused', complete: true, intent } },
        }, [])
        assert.deepEqual(states(contradicted), ['one queued', 'two uncertain'])
      }
      if (left) sim.left.add('two')
      const next = await resumeQueue(store(), host, [ask('retry', 'M', [2])])
      assert.deepEqual(states(next), ['one queued', left ? 'two contested' : 'two queued', 'retry blocked'])
      const confirmed = await resumeQueue(store(), {
        ...host, async landing(one) { return one.key === 'one' ? receipt(one) : undefined },
      }, [])
      // The exit does not disprove the association. It withholds credit from the landing.
      assert.deepEqual(states(confirmed), left ? ['one contested', 'two contested'] : ['one landed', 'two landed'])
      assert.deepEqual(sim.sent, ['one', 'two'])
    }
  }
})

test('a joined landing pins every admission and settles the group together, even with concurrent observers', async t => {
  for (const other of ['active', 'changed proof', 'left', 'landed elsewhere', 'same commit', 'partial', 'missing journal', 'partial then left', 'missing journal then left']) {
    const store = shared(t), { sim, host, land } = provider()
    await resumeQueue(store(), host, [ask('one', 'M', [1]), ask('two', 'M', [2])])
    const admissions: Submission[] = []
    await resumeQueue(store(), { ...host, async landing(plan) { admissions.push(plan); return undefined } }, [])
    assert.equal(admissions.length, 2)
    // Both the supplied admissions and the host mappings repeat this substitution.
    if (other === 'changed proof') admissions[1].proofRefs = ['replacement']
    const read = joinedRead(admissions)
    if (other.startsWith('partial') || other.startsWith('missing journal')) {
      const incomplete = { ...read, mappings: read.mappings.slice(0, 1),
        admissions: other.startsWith('partial') ? admissions : undefined }
      await resumeQueue(store(), { ...host, async landing({ key }) { return key === 'one' ? incomplete : undefined } }, [])
      const left = other.endsWith('then left')
      if (left) sim.left.add('two')
      const replay = await resumeQueue(store(), host, [ask('retry', 'M', [2])])
      assert.deepEqual(states(replay), ['one queued', left ? 'two contested' : 'two queued', 'retry blocked'], other)
      sim.left.clear()
    }
    const lines = await resumeQueue(store(), { ...host, async landing({ key }) {
      if (key !== 'one') return
      if (other === 'left') sim.left.add('two')
      if (other === 'landed elsewhere' || other === 'same commit') land('two', other === 'same commit' ? 'S' : 'T')
      await resumeQueue(store(), host, [])
      return read
    } }, [])
    const expected = other === 'changed proof' ? ['one queued', 'two queued']
      // The group reports a landing for work that already left, or that landed as another commit.
      : other.endsWith('left') || other === 'landed elsewhere' ? ['one contested', 'two contested'] : ['one landed', 'two landed']
    assert.deepEqual(states(lines), expected, other)
    sim.offline = true
    assert.deepEqual(await resumeQueue(store(), host, []), lines, other)
    assert.deepEqual(sim.sent, ['one', 'two'])
  }
})

test('two observers disagree on one operation, and the later reply contests the first receipt without replacing it', async t => {
  for (const late of ['landed', 'left']) {
    const store = shared(t), { sim, host, land } = provider()
    await resumeQueue(store(), host, [ask('one', 'M', [1])])
    const happen = (what: string) => { if (what === 'landed') { sim.left.clear(); land('one', 'S') } else { sim.landed.clear(); sim.left.add('one') } }
    let release = () => {}
    sim.hold = new Promise<void>(done => { release = done })
    // The slow observer has already read its answer, but the reply is still on its way.
    happen(late)
    const reads = sim.reads, slow = resumeQueue(store(), host, [])
    while (sim.reads === reads) await new Promise(setImmediate)
    sim.hold = undefined
    const first = late === 'landed' ? 'left' : 'landed'
    happen(first)
    assert.deepEqual(states(await resumeQueue(store(), host, [])), ['one ' + first])
    release()
    const [line] = await slow
    assert.deepEqual([line.state, line.contest?.receipt, line.contest?.exit?.reason], ['contested', first, 'checks failed'])
    assert.deepEqual(await resumeQueue(store(), host, []), [line])
    assert.equal(store().transact(({ operations }) => operations.get('one')?.settlement?.kind), first)
  }
})

const F = 'test: login times out'
/** A runner that remembers its results. `verdict` decides a test: true, or the failure that it finds. `lose` drops the reply after the start. */
function lab(verdict: (prs: number[], attempt: 1 | 2) => boolean | string) {
  const sim = { lose: false, blind: false, started: [] as string[] }, done = new Map<string, { probe: Probe, result: 'passed' | 'failed', failure?: string }>()
  const runner: ProbeRunner = {
    async find(key) { if (sim.blind) throw new Error('offline'); return done.get(key) },
    async start(key, probe) {
      const prs = probe.group.map(m => m.pr), { attempt = 1 } = probe, end = verdict(prs, attempt)
      sim.started.push(prs.join('+') + (attempt === 2 ? ' again' : ''))
      done.set(key, { probe, ...(end === true ? { result: 'passed' } : { result: 'failed', failure: end || F }) })
      if (sim.lose) throw new Error('connection lost')
      return done.get(key)
    },
  }
  return { sim, runner, done }
}
const four = admission('M', [1, 2, 3, 4]), group = (...prs: number[]) => prs.map(pr => ({ pr, head: 'h' + pr }))
const context: ProbeContext = { provider: 'native', entry: 'E9', generation: 1, inputs: 'lock-1', recipe: 'ci-1', environment: 'linux-1', trustRef: 'isolated-1' }
const red: FailedBatch = { admission: four, context, failure: F }, calm = async () => ({ ...red, baseHealthy: true })
type Report = Awaited<ReturnType<typeof resumeProbes>>
const name = (part: { pr: number }[] | Report['batch']) => part.map(m => m.pr).join('+')
/** The parts that failed twice in the same way, and who saw it. */
const sure = ({ confirmed }: Report) => confirmed.map(row => name(row.group) + ' ' + row.by).join(', ')
/** Every attempt with its end, and what stays open. */
const told = ({ kind, results, unresolved }: Report) => [kind, results.map(row => name(row.group) + '#' + row.attempt + ' ' + row.result).join(', '), unresolved.map(row => name(row.group) + ': ' + row.reason).join(', ')]

test('a lost probe reply is recovered by key, and two passing halves of a failing batch allow nothing', async t => {
  const store = shared(t), { sim, runner } = lab(prs => !(prs.includes(2) && prs.includes(3))), failed = [group(1, 2, 3, 4)]
  sim.lose = sim.blind = true
  const first = { ...runner, find: async () => undefined }
  assert.deepEqual(await resumeProbes(store(), first, red, calm, failed, 2), { kind: 'waiting', results: [], unresolved: [group(1, 2), group(3, 4)].map(group => ({ group, reason: 'not finished' })), confirmed: [], batch: group(1, 2, 3, 4) })
  // Nobody can see the result yet. That is no reason for a second start.
  for (let i = 0; i < 2; i++) assert.equal((await resumeProbes(store(), runner, red, calm, failed, 2)).kind, 'waiting')
  assert.deepEqual(sim.started, ['1+2'])
  sim.lose = sim.blind = false
  const report = await resumeProbes(store(), runner, red, calm, failed, 2)
  assert.deepEqual(report, { kind: 'done', results: [{ group: group(1, 2), attempt: 1, result: 'passed' }, { group: group(3, 4), attempt: 1, result: 'passed' }],
    unresolved: [{ group: group(1, 2, 3, 4), reason: 'interaction' }], confirmed: [], batch: group(1, 2, 3, 4) })
  // Saved results need no runner.
  sim.blind = true
  assert.deepEqual(await resumeProbes(store(), runner, red, calm, failed, 2), report)
  assert.deepEqual(sim.started, ['1+2', '3+4'])
  // The parts passed, but the batch has no passing check. Admission still refuses it.
  const { host, sim: queue } = provider(), all = ask('all', 'M', [1, 2, 3, 4])
  all.admission = { ...four, members: four.members.map(m => ({ ...m, checks: m.checks.map(row => ({ ...row, result: 'failure' })) })) }
  assert.equal((await resumeQueue(store(), host, [all])).at(-1)?.state, 'blocked')
  assert.deepEqual(queue.sent, [])
})

test('a failing half is split further within the budget, and survivors are tested together again', async t => {
  const store = shared(t), { sim, runner } = lab(prs => !prs.includes(3)), all = [group(1, 2, 3, 4)]
  // Each test counts alone. One half uses the last test, and the other one stays open, so this is not done.
  assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, all, 1)), ['spent', '1+2#1 passed', '3+4: not finished'])
  assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, all, 4)), ['spent', '1+2#1 passed, 3+4#1 failed, 3+4#2 failed, 3#1 failed', '3: not finished, 4: not finished'])
  const deeper = await resumeProbes(store(), runner, red, calm, all, 6)
  assert.deepEqual(told(deeper), ['done', '1+2#1 passed, 3+4#1 failed, 3+4#2 failed, 3#1 failed, 3#2 failed, 4#1 passed', ''])
  assert.deepEqual([deeper.batch, sim.started], [group(1, 2, 3, 4), ['1+2', '3+4', '3+4 again', '3', '3 again', '4']])
  assert.deepEqual(sure(deeper), '3+4 tests, 3 tests')
  // After an earlier landing, 1, 2 and 4 need one combined test on the new base, in the old order.
  const { host, land, sim: queue } = provider()
  queue.base = 'N'
  assert.equal((await resumeQueue(store(), host, [ask('rest', 'N', [1, 2, 4], {}, 'M')])).at(-1)?.state, 'stale')
  assert.deepEqual((await resumeQueue(store(), host, [ask('rest', 'N', [1, 2, 4])])).at(-1), { key: 'rest', members: group(1, 2, 4), state: 'queued', entry: 'E1' })
  // Passing parts are no proof. Only the test of the whole new group, on the new base, makes it landed.
  const saved = store()
  land('rest', 'R')
  for (const proven of [0, 1, 2]) {
    queue.proven = proven
    assert.deepEqual(states(await resumeQueue(saved, host, [])), ['rest ' + (proven ? 'partial' : 'queued')])
  }
  queue.proven = 3
  assert.deepEqual(states(await resumeQueue(saved, host, [])), ['rest landed'])
})

test('a failing half fails once more before its sibling, and a recovered first test is not that confirmation', async t => {
  // 1 and 4 fail alone. Two tests are left, and the reply of the first one is lost after its save.
  const store = shared(t), { sim, runner } = lab(prs => !prs.includes(1) && !prs.includes(4)), failed = [group(1, 2, 3, 4)]
  sim.lose = true
  assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, failed, 2)), ['waiting', '', '1+2: not finished, 3+4: not finished'])
  sim.lose = false
  // The reopened client finds the first result by its key. Then it starts the second test on purpose.
  const spent = ['spent', '1+2#1 failed, 1+2#2 failed', '3+4: not finished, 1: not finished, 2: not finished']
  for (let i = 0; i < 3; i++) assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, failed, 2)), spent)
  assert.deepEqual(sim.started, ['1+2', '1+2 again'])
  store().transact(({ probes, operations }) => assert.deepEqual([[...probes.values()].map(({ probe, started, result, failure }) => [probe.attempt, started, result, failure]), operations.size],
    [[[undefined, true, 'failed', F], [2, true, 'failed', F]], 0]))
  // With a higher limit the same record goes on, and both single changes are confirmed.
  const all = await resumeProbes(store(), runner, red, calm, failed, 10)
  assert.deepEqual([all.kind, all.unresolved], ['done', []])
  assert.deepEqual(sim.started, ['1+2', '1+2 again', '3+4', '3+4 again', '1', '1 again', '2', '3', '4', '4 again'])
  // Without a limit that allows a test nothing starts, and the reader sees what is open.
  const none = lab(() => false), idle = shared(t)
  for (const budget of [0, NaN]) for (const report of await Promise.all([1, 2].map(() => resumeProbes(idle(), none.runner, red, calm, failed, budget))))
    assert.deepEqual(told(report), ['spent', '', '1+2: not finished, 3+4: not finished'])
  assert.deepEqual(none.sim.started, [])
})

test('a second test that is lost, asked twice or answered with the first result is not started again', async t => {
  const store = shared(t), { sim, runner, done } = lab(prs => !prs.includes(1)), failed = [group(1, 2, 3, 4)]
  const waiting = ['waiting', '1+2#1 failed', '1+2: not finished, 3+4: not finished']
  const cut: ProbeRunner = { ...runner, async start(key, probe) { const reply = await runner.start(key, probe); if (probe.attempt) throw new Error('connection lost'); return reply } }
  assert.deepEqual(told(await resumeProbes(store(), cut, red, calm, failed, 9)), waiting)
  // The runner gives the finished first result for the second key. That is the same test once more.
  const first = [...done.values()][0]
  assert.deepEqual(told(await resumeProbes(store(), { ...runner, find: async () => first }, red, calm, failed, 9)), waiting)
  assert.deepEqual(sim.started, ['1+2', '1+2 again'])
  assert.equal((await resumeProbes(store(), runner, red, calm, failed, 9)).kind, 'done')
  // Two clients at once share the second test and the limit.
  const both = shared(t), busy = lab(() => false)
  for (let i = 0; i < 4; i++) await Promise.all([1, 2].map(() => resumeProbes(both(), busy.runner, red, calm, failed, 3)))
  assert.deepEqual(busy.sim.started, ['1+2', '1+2 again', '3+4'])
  // A slow reply says something else than the result that another client has saved meanwhile. The saved one stays.
  const late = shared(t), slow: ProbeRunner = { ...runner, async find(key, probe) {
    if (name(probe.group) !== '1+2' || probe.attempt) return runner.find(key, probe)
    late().transact(({ probes }) => { probes.set(key, { probe, started: true, result: 'failed', failure: F }) })
    return { probe, result: 'passed' }
  } }
  for (const client of [slow, runner]) assert.match(told(await resumeProbes(late(), client, red, calm, failed, 9))[1], /^1\+2#1 failed, 1\+2#2 failed/)
})

test('a second end that differs, another failure or an unnamed one leaves the half open and goes on to its sibling', async t => {
  const failed = [group(1, 2, 3, 4)], open = (reason: string) => '1+2: ' + reason
  const cases: [string, (prs: number[], attempt: 1 | 2) => boolean | string, string][] = [
    ['did not repeat', (prs, attempt) => !prs.includes(1) || attempt === 2, '1+2#1 failed, 1+2#2 passed, 3+4#1 passed'],
    ['other failure', (prs, attempt) => !prs.includes(1) || (attempt === 2 ? 'runner lost' : F), '1+2#1 failed, 1+2#2 failed, 3+4#1 passed'],
    // Two equal failures are still not the failure of the batch.
    ['other failure', prs => !prs.includes(1) || 'runner lost', '1+2#1 failed, 3+4#1 passed'],
    ['failure unknown', prs => !prs.includes(1) || ' ', '1+2#1 failed, 3+4#1 passed'],
  ]
  for (const [reason, verdict, results] of cases) {
    const { sim, runner } = lab(verdict)
    assert.deepEqual(told(await resumeProbes(shared(t)(), runner, red, calm, failed, 9)), ['done', results, open(reason)])
    assert.equal(sim.started.length, results.split(', ').length)
  }
  // Without the failure of the batch there is nothing to compare, so no test starts.
  const { sim, runner } = lab(() => false), unnamed = { ...red, failure: undefined }
  assert.equal((await resumeProbes(shared(t)(), runner, unnamed, async () => ({ ...unnamed, baseHealthy: true }), failed, 9)).kind, 'observe')
  // A change between the two tests stops the second one.
  let reads = 0
  const moved = async () => ({ ...red, ...(++reads > 1 && { admission: admission('N', [1, 2, 3, 4]) }), baseHealthy: true })
  assert.equal((await resumeProbes(shared(t)(), runner, red, moved, failed, 9)).kind, 'changed')
  assert.deepEqual(sim.started, ['1+2'])
})

test('a part that the host saw fail twice starts no test and takes no place in the limit', async t => {
  const root = group(1, 2, 3, 4), left = group(1, 2), rows = (store: RecordStore) => store.transact(({ probes }) => [...probes.values()].map(({ probe }) => name(probe.group)))
  // The last test goes to the other half. If that one fails, it still needs its second test.
  for (const [cause, end, open] of [[1, 'passed', ''], [3, 'failed', '3+4: not finished, ']] as const) {
    const store = shared(t), { sim, runner } = lab(prs => !prs.includes(cause)), asked: string[] = []
    const watched: ProbeRunner = { ...runner, find(key, probe) { asked.push(name(probe.group)); return runner.find(key, probe) } }
    for (let i = 0; i < 2; i++) {
      const report = await resumeProbes(store(), watched, red, calm, [root, left], 1)
      assert.deepEqual([told(report), sure(report)], [['spent', '3+4#1 ' + end, open + '1: not finished, 2: not finished'], '1+2 host'])
    }
    // The record and the runner know nothing of the half that the host settled.
    assert.deepEqual([sim.started, rows(store()), asked.includes('1+2')], [['3+4'], ['3+4'], false])
  }
  // A single change that the host confirmed is settled too, and the rest needs only two tests.
  const { sim, runner } = lab(prs => !prs.includes(1)), single = await resumeProbes(shared(t)(), runner, red, calm, [root, left, group(1)], 2)
  assert.deepEqual([told(single), sure(single), sim.started], [['done', '3+4#1 passed, 2#1 passed', ''], '1+2 host, 1 host', ['3+4', '2']])
  // Also behind a part that did not get a test, what the host settled is not open.
  const idle = lab(() => false)
  for (const [half, open] of [[left, '3+4: not finished, 1: not finished, 2: not finished'], [group(3, 4), '1+2: not finished, 3: not finished, 4: not finished']] as const) {
    const none = await resumeProbes(shared(t)(), idle.runner, red, calm, [root, half], 0)
    assert.deepEqual([told(none), sure(none), idle.sim.started], [['spent', '', open], name(half) + ' host', []])
  }
})

test('the word of the host about another head or another order skips no test and takes no place in the limit', async t => {
  const root = group(1, 2, 3, 4), left = group(1, 2), one = group(1), before = (part: typeof root) => part.map((m, i) => i ? m : { ...m, head: 'old' })
  // The batch stays the same. Only the list of the host differs. 1 alone is the cause.
  const cases: [typeof root[], number, string[], string, string][] = [
    // The right head: the half is settled, and the only test goes to the other half.
    [[left], 1, ['3+4'], '1+2 host', '1: not finished, 2: not finished'],
    // An old head: the half needs its own two tests first.
    [[before(left)], 1, ['1+2'], '', '1+2: not finished, 3+4: not finished'],
    [[before(left)], 2, ['1+2', '1+2 again'], '1+2 tests', '3+4: not finished, 1: not finished, 2: not finished'],
    [[group(2, 1)], 1, ['1+2'], '', '1+2: not finished, 3+4: not finished'],
    // The same for a single change, with the right half beside it.
    [[left, one], 2, ['3+4', '2'], '1+2 host, 1 host', ''],
    [[left, before(one)], 2, ['3+4', '1'], '1+2 host', '1: not finished, 2: not finished'],
    [[left, before(one)], 4, ['3+4', '1', '1 again', '2'], '1+2 host, 1 tests', ''],
  ]
  for (const [listed, budget, started, by, open] of cases) {
    const { sim, runner } = lab(prs => !prs.includes(1)), report = await resumeProbes(shared(t)(), runner, red, calm, [root, ...listed], budget)
    assert.deepEqual([sim.started, sure(report), told(report)[2], report.kind], [started, by, open, open ? 'spent' : 'done'])
    assert.deepEqual(report.batch, root)
  }
})

test('saved tests of a part that the host confirmed are kept, and one that speaks against the host leaves it open', async t => {
  const root = group(1, 2, 3, 4), left = group(1, 2), { repo, branch, policyRev } = target
  type Row = { result?: 'passed' | 'failed', failure?: string }
  const passed: Row = { result: 'passed' }, failed: Row = { result: 'failed', failure: F }, other: Row = { result: 'failed', failure: 'runner lost' }
  const cases: [Row[], string, string, string][] = [
    [[failed], '1+2#1 failed, ', '', '1+2 host'], [[failed, failed], '1+2#1 failed, 1+2#2 failed, ', '', '1+2 host'], [[{ result: 'failed' }], '1+2#1 failed, ', '', '1+2 host'],
    [[passed], '1+2#1 passed, ', '1+2: contradicted', ''], [[other], '1+2#1 failed, ', '1+2: contradicted', ''],
    [[failed, passed], '1+2#1 failed, 1+2#2 passed, ', '1+2: contradicted', ''], [[failed, other], '1+2#1 failed, 1+2#2 failed, ', '1+2: contradicted', ''],
  ]
  for (const [saved, results, open, by] of cases) {
    const store = shared(t), { sim, runner } = lab(prs => !prs.includes(1))
    store().transact(({ probes }) => saved.forEach((row, i) => {
      const probe: Probe = { repo, branch, base: 'M', policyRev, required: [check], context, batch: root, group: left, ...(i && { attempt: 2 as const }) }
      probes.set(JSON.stringify(probe), { probe, started: true, ...row })
    }))
    const report = await resumeProbes(store(), runner, red, calm, [root, left], saved.length + 1)
    // The saved tests count, so one is left. A half that is in doubt is not split.
    assert.deepEqual([told(report), sure(report)], [[open ? 'done' : 'spent', results + '3+4#1 passed', open || '1: not finished, 2: not finished'], by])
    assert.deepEqual(sim.started, ['3+4'])
  }
  // A saved start without an end is still one open test, and nothing else starts beside it.
  const store = shared(t), { sim, runner } = lab(() => false)
  sim.lose = true
  const unseen = { ...runner, find: async () => undefined }
  for (const list of [[root], [root, left]]) assert.equal((await resumeProbes(store(), unseen, red, calm, list, 9)).kind, 'waiting')
  assert.deepEqual(sim.started, ['1+2'])
  sim.lose = false
  // When its result is found, it agrees with the host, and no second test is needed.
  assert.equal(sure(await resumeProbes(store(), runner, red, calm, [root, left], 11)), '1+2 host, 3+4 tests, 1 tests, 2 tests, 3 tests, 4 tests')
  assert.ok(!sim.started.includes('1+2 again'))
})

test('a saved result that speaks against the host in the middle of a run stops its split', async t => {
  const root = group(1, 2, 3, 4), left = group(1, 2), { repo, branch, policyRev } = target
  // The batch is looked at before every test: for 1+2, 3+4, 1 and 1 again. An older client saves a pass for 1+2 at one of these looks.
  for (const [look, started] of [[2, ['3+4']], [3, ['3+4']], [4, ['3+4', '1']]] as const) {
    const store = shared(t), { sim, runner } = lab(prs => !prs.includes(1))
    let looks = 0
    const report = await resumeProbes(store(), runner, red, async () => {
      if (++looks === look) store().transact(({ probes }) => {
        const probe: Probe = { repo, branch, base: 'M', policyRev, required: [check], context, batch: root, group: left }
        probes.set(JSON.stringify(probe), { probe, started: true, result: 'passed' })
      })
      return calm()
    }, [root, left], 9)
    assert.deepEqual([told(report), sure(report)], [['done', '1+2#1 passed, 3+4#1 passed', '1+2: contradicted'], ''])
    assert.deepEqual(sim.started, started)
  }
})

test('a receipt from before the second test stays a first result, and a stack is not split', async t => {
  const store = shared(t), { sim, runner } = lab(() => false), { repo, branch, policyRev } = target
  const probe: Probe = { repo, branch, base: 'M', policyRev, required: [check], context, batch: group(1, 2, 3, 4), group: group(1, 2) }
  store().transact(({ probes }) => { probes.set(JSON.stringify(probe), { probe, started: true, result: 'failed' }) })
  // It names no failure, so it confirms nothing. It still counts, and it is not repeated.
  assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, [group(1, 2, 3, 4)], 3)), ['spent', '1+2#1 failed, 3+4#1 failed, 3+4#2 failed', '1+2: failure unknown, 3: not finished, 4: not finished'])
  assert.deepEqual(sim.started, ['3+4', '3+4 again'])
  // The host confirmed that half itself. Then the old receipt is enough for the split.
  assert.deepEqual(told(await resumeProbes(store(), runner, red, calm, [group(1, 2, 3, 4), group(1, 2)], 3))[2], '1: not finished, 2: not finished, 3: not finished, 4: not finished')
  // 2 is built on 1. That half failed twice, and its parts cannot be tested apart.
  const stack = { ...red, admission: { ...four, members: four.members.map(m => m.pr === 2 ? { ...m, carried: [1] } : m) } }, built = lab(prs => !prs.includes(2))
  assert.deepEqual(told(await resumeProbes(shared(t)(), built.runner, stack, async () => ({ ...stack, baseHealthy: true }), [group(1, 2, 3, 4)], 9)), ['done', '1+2#1 failed, 1+2#2 failed, 3+4#1 passed', '1+2: not split'])
})

test('clients with different failure lists share one saved budget, and a new recipe does not renew it', async t => {
  const store = shared(t), { sim, runner } = lab(() => false), root = group(1, 2, 3, 4)
  assert.equal((await resumeProbes(store(), runner, red, calm, [root, group(1, 2)], 3)).kind, 'spent')
  assert.deepEqual(sim.started, ['3+4', '3+4 again', '1'])
  // The other client knows only the right half as failed. It gets the last test for the left one, and the saved ones agree with its host.
  const other = await resumeProbes(store(), runner, red, calm, [root, group(3, 4)], 4)
  assert.deepEqual([told(other), sure(other)], [['spent', '1+2#1 failed, 3+4#1 failed, 3+4#2 failed', '1+2: not finished, 3: not finished, 4: not finished'], '3+4 host'])
  const recipe = { ...red, context: { ...context, recipe: 'ci-2' } }
  assert.equal((await resumeProbes(store(), runner, recipe, async () => ({ ...recipe, baseHealthy: true }), [root], 4)).kind, 'spent')
  // A limit of five adds exactly one test. Twelve are enough for two tests of all six parts.
  assert.equal((await resumeProbes(store(), runner, red, calm, [root, group(3, 4)], 5)).kind, 'spent')
  assert.deepEqual(sim.started.slice(4), ['1+2 again'])
  const all = await resumeProbes(store(), runner, red, calm, [root], 12)
  assert.deepEqual([all.kind, all.results.length, all.unresolved, sim.started.length, new Set(sim.started).size], ['done', 12, [], 12, 12])
  // Another base, order or target is another batch.
  for (const admission of [{ ...four, base: 'N' }, { ...four, branch: 'next' }, { ...four, repo: 'o/other' }]) {
    const next = { ...red, admission: { ...admission, members: four.members.map(m => ({ ...m, review: { ...m.review, repo: admission.repo, branch: admission.branch, base: admission.base }, checks: m.checks.map(row => ({ ...row, repo: admission.repo, branch: admission.branch, base: admission.base })) })) } }
    const count: number = sim.started.length
    await resumeProbes(store(), runner, next, async () => ({ ...next, baseHealthy: true }), [root], 2)
    assert.equal(sim.started.length, count + 2)
  }
  const pair = { ...red, admission: admission('M', [1, 2]) }, before: number = sim.started.length
  await resumeProbes(store(), runner, pair, async () => ({ ...pair, baseHealthy: true }), [group(1, 2)], 2)
  assert.deepEqual(sim.started.slice(before), ['1', '1 again'])
  // A result that was already there costs nothing.
  const free = lab(() => true), empty = shared(t), found: ProbeRunner = { ...free.runner, find: async (_, probe) => ({ probe, result: 'passed' }) }
  assert.equal((await resumeProbes(empty(), found, red, calm, [root], 2)).kind, 'done')
  assert.deepEqual([(await resumeProbes(shared(t)(), free.runner, red, calm, [root, group(1, 2)], 3)).kind, free.sim.started], ['done', ['3+4', '1', '2']])
  assert.deepEqual([(await resumeProbes(shared(t)(), free.runner, red, calm, [root, group(3, 4)], 3)).kind, free.sim.started.slice(3)], ['done', ['1+2', '3', '4']])
})

test('a batch without a complete context is only observed', async t => {
  const { sim, runner } = lab(() => true)
  for (const name of Object.keys(context)) for (const value of [undefined, ' ', 0]) {
    const unnamed = { ...red, context: { ...context, [name]: value } } as FailedBatch
    assert.equal((await resumeProbes(shared(t)(), runner, unnamed, async () => ({ ...unnamed, baseHealthy: true }), [group(1, 2, 3, 4)], 2)).kind, 'observe')
  }
  assert.deepEqual(sim.started, [])
})

test('a changed head, base, order, rule or base health stops the probes and withdraws their results', async t => {
  const changed: Admission[] = [admission('N', [1, 2, 3, 4]), admission('M', [2, 1, 3, 4]), admission('M', [1, 2, 3]), { ...four, required: [] }, { ...four, writers: ['external'] },
    { ...four, members: four.members.map(m => m.pr === 3 ? { ...m, head: 'new' } : m) }]
  const cases = [...changed.map(next => async () => ({ ...red, admission: next, baseHealthy: true })), async () => ({ ...red, baseHealthy: false }), async () => ({ ...red, failure: 'other', baseHealthy: true }),
    ...Object.keys(context).map(name => async () => ({ ...red, context: { ...context, [name]: name === 'generation' ? 2 : 'other' }, baseHealthy: true })), async () => { throw new Error('offline') }]
  for (const next of cases) {
    const store = shared(t), { sim, runner } = lab(() => true)
    let reads = 0
    // The change arrives after the first test.
    assert.deepEqual(await resumeProbes(store(), runner, red, () => ++reads > 1 ? next() : calm(), [group(1, 2, 3, 4)], 2), { kind: 'changed', results: [], unresolved: [{ group: group(1, 2, 3, 4), reason: 'not finished' }], confirmed: [], batch: group(1, 2, 3, 4) })
    assert.deepEqual(sim.started, ['1+2'])
  }
})

test('an existing result is reused only for identical inputs, and without isolation nothing is started', async t => {
  const store = shared(t), { sim, runner, done } = lab(() => true), failed = [group(1, 2, 3, 4)]
  assert.deepEqual(await resumeProbes(store(), undefined, red, calm, failed, 2), { kind: 'observe', results: [], unresolved: [{ group: group(1, 2, 3, 4), reason: 'not finished' }], confirmed: [], batch: group(1, 2, 3, 4) })
  // The provider has already tested the first half. The second reply is for another base.
  const probe: Probe = { ...target, base: 'M', required: [check], context, batch: group(1, 2, 3, 4), group: group(1, 2) }, native: ProbeRunner = { ...runner,
    async find(key, wanted) { return wanted.group[0].pr === 1 ? { probe, result: 'passed' } : done.get(key) ?? { probe: { ...wanted, base: 'old' }, result: 'passed' } } }
  assert.equal((await resumeProbes(store(), native, red, calm, failed, 2)).kind, 'done')
  assert.deepEqual(sim.started, ['3+4'])
  // A cancelled test has no result.
  const cancelled: ProbeRunner = { find: async (_, probe) => ({ probe, result: 'cancelled' as 'passed' }), start: async () => undefined }
  assert.equal((await resumeProbes(shared(t)(), cancelled, red, calm, failed, 2)).kind, 'waiting')
  // Two clients at once start each test once.
  const other = shared(t), busy = lab(() => true)
  await Promise.all([1, 2].map(() => resumeProbes(other(), busy.runner, red, calm, failed, 2)))
  assert.equal((await resumeProbes(other(), busy.runner, red, calm, failed, 2)).kind, 'done')
  assert.deepEqual(busy.sim.started, ['1+2', '3+4'])
})

test('single entries, single entries with probes and one combined entry land the same work in every order of arrival', async t => {
  type Way = 'alone' | 'advice' | 'combined'
  /** Two approved changes arrive. If they clash, each passes alone and every state with both fails. */
  async function deliver(way: Way, arrivals: number[], clash: boolean, landsFirst: boolean) {
    const store = shared(t), { sim, host, land } = provider(), { sim: tests, runner } = lab(() => true), on: number[] = []
    // Fresh evidence for the target as it is now.
    const offer = async (...prs: number[]) => {
      const red = clash && new Set([...on, ...prs]).size === 2, request = ask(prs.join('+') + '@' + sim.base, sim.base, prs)
      if (red) request.admission = { ...request.admission, members: request.admission.members.map(m => ({ ...m, checks: m.checks.map(row => ({ ...row, result: 'failure' })) })) }
      return (await resumeQueue(store(), host, [request])).at(-1)!
    }
    const settle = ({ key, state, members }: Awaited<ReturnType<typeof offer>>) => { if (state === 'queued') { land(key, 'S' + sim.commits.length); on.push(...members.map(m => m.pr)) } }
    if (way === 'advice' && clash) {
      const both = admission(sim.base, arrivals), all = both.members.map(({ pr, head }) => ({ pr, head }))
      assert.deepEqual((await resumeProbes(store(), runner, { admission: both, context, failure: F }, async () => ({ admission: both, context, failure: F, baseHealthy: true }), [all], 2)).results.map(({ result }) => result), ['passed', 'passed'])
    }
    if (way === 'combined') settle(await offer(...arrivals))
    else if (landsFirst) for (const pr of arrivals) settle(await offer(pr))
    else {
      // Both arrive before the first one lands. After the landing, the second one needs evidence for the new base.
      const [first, second] = arrivals, waiting = ask('early ' + second, sim.base, [second])
      settle(await offer(first))
      assert.equal((await resumeQueue(store(), host, [{ ...waiting, admission: { ...waiting.admission, base: sim.base } }])).at(-1)?.state, 'stale')
      settle(await offer(second))
    }
    const lines = await resumeQueue(store(), host, [])
    assert.ok(lines.every(({ state, members }) => state === 'landed' && members.length))
    return { landed: lines.flatMap(({ members }) => members.map(m => m.pr)), sent: sim.sent.length, tests: tests.started.length }
  }
  for (const arrivals of [[1, 2], [2, 1]]) for (const landsFirst of [true, false]) {
    assert.deepEqual(await deliver('alone', arrivals, false, landsFirst), { landed: arrivals, sent: 2, tests: 0 })
    assert.deepEqual(await deliver('advice', arrivals, false, landsFirst), { landed: arrivals, sent: 2, tests: 0 }, 'without a failure there is nothing to test')
    assert.deepEqual(await deliver('combined', arrivals, false, landsFirst), { landed: arrivals, sent: 1, tests: 0 })
    // With a clash the first one still lands alone. Probes only explain why. A combined entry holds both back.
    assert.deepEqual(await deliver('alone', arrivals, true, landsFirst), { landed: [arrivals[0]], sent: 1, tests: 0 })
    assert.deepEqual(await deliver('advice', arrivals, true, landsFirst), { landed: [arrivals[0]], sent: 1, tests: 2 })
    assert.deepEqual(await deliver('combined', arrivals, true, landsFirst), { landed: [], sent: 0, tests: 0 })
  }
})
