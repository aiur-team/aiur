import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Binding } from './client.ts'
import { reconcileCall, type CallHost, type CallRecord, type CallTarget, type Journal } from './receipts.ts'
import { callDigest, receiveAction, type ActionBody, type ActionCall, type Receipt, type Receiver } from './receive.ts'

const box = { kind: 'local', host: 'box-a', instance: '3', boot: '8' } as const
const cloud = { kind: 'hosted', service: 'P', tenantRef: 'X', projectRef: 'Y', connectionRevision: '4' } as const
const body: ActionBody = { gateway: 'A', binding: box, project: 'game', op: 'project.pause', major: 1, payload: '{}', expectedGeneration: 'g4', key: 'k1', expiresMs: 200 }
const signed = (more: Partial<ActionBody> = {}, caller = 'ann'): ActionCall => { const call = { ...body, ...more }; return { ...call, digest: callDigest(caller, call) } }

/** A simulated durable store. fail breaks the next call of that name. */
function store() {
  const records = new Map<string, CallRecord>(), steps: string[] = [], broken = new Set<string>()
  const step = (name: string) => { steps.push(name); if (broken.has(name)) throw Error('disk full') }
  const journal: Journal = {
    async read(id) { step('read'); return structuredClone(records.get(id)) },
    async begin(id, record) { step('begin'); if (records.has(id)) return false; records.set(id, structuredClone(record)); return true },
    async finish(id, outcome) { step('finish'); records.get(id)!.outcome = structuredClone(outcome) },
  }
  return { records, steps, broken, journal }
}

/** A simulated caller, wire and machine A. The owner saves effect and receipt together, by caller, project and key. The machine uses the real receiver code. */
function world(more: Partial<CallHost> = {}) {
  const at = { now: 100, granted: true, generation: 'g4', boot: '8', major: 1, online: true, there: box as Binding, next: 'g5', paused: 0, sent: 0, looked: 0, proofs: new Map<string, Receipt>(),
    onSend() {}, onReply() {}, reply: undefined as unknown, find: undefined as unknown }
  const receiver: Receiver = {
    gateway: 'A', machine: () => ({ host: 'box-a', instance: '3', boot: at.boot }), permits: () => at.granted, generation: () => at.generation, now: () => at.now,
    async saved({ caller, project, key }) { return at.proofs.get(JSON.stringify([caller, project, key])) ?? null },
    handlers: () => ({ 'project.pause': { major: at.major, parse: JSON.parse, async apply(_, call, current) {
      const first = await receiver.saved(call)
      if (first) return first.digest === call.digest ? { receipt: first.receipt, applied: first.applied! } : 'conflict'
      const refused = current()
      if (refused) return refused
      at.paused++
      at.generation = at.next
      const { caller, project, key, digest } = call, receipt = 'r' + at.paused
      at.proofs.set(JSON.stringify([caller, project, key]), { caller, target: '["A","local","box-a","3"]', project, key, digest, receipt, applied: at.generation })
      return { receipt, applied: at.generation }
    } } }),
  }
  const target: CallTarget = {
    async identify() { if (!at.online) throw Error('offline'); return at.there },
    async send(caller, call) {
      at.sent++
      at.onSend()
      const answer = await receiveAction(caller, call, receiver)
      at.onReply()
      return at.reply === undefined ? answer : at.reply as Receipt
    },
    async find(caller, { project, key }) { at.looked++; return at.find === undefined ? at.proofs.get(JSON.stringify([caller, project, key])) ?? null : at.find as Receipt },
  }
  const memory = store()
  const host: CallHost = { permits: () => at.granted, now: () => at.now, journal: memory.journal, target, signal: new AbortController().signal, ...more }
  return { at, memory, host, receiver, ask: (call = signed(), caller = 'ann') => reconcileCall(caller, call, host) }
}
const lose = () => { throw Error('reply lost') }
const done = (call: ActionCall, receipt = 'r1') => ({ status: 'done', caller: 'ann', target: '["A","local","box-a","3"]', project: 'game', key: call.key, digest: call.digest, receipt, applied: 'g5' })
const unknown = (reason: string | null = null) => ({ status: 'unknown', reason })

test('a repeat returns the one receipt, and other content under the same key is a conflict', async () => {
  const { at, memory, ask } = world(), call = signed()
  assert.deepEqual([await ask(), await ask(), at.paused, at.sent, at.looked], [done(call), done(call), 1, 1, 0])
  assert.equal(await ask(signed({ payload: '{"reason":"other"}' })), 'conflict')
  assert.equal(await ask(signed({ expiresMs: 900 })), 'conflict')
  assert.deepEqual([at.paused, at.sent, memory.steps.slice(0, 3)], [1, 1, ['read', 'begin', 'finish']])
  // The key belongs to one caller, target and project. Another one of these is another request, not a conflict.
  const others: [ActionCall, string][] = [[signed({}, 'bob'), 'bob'], [signed({ project: 'site' }), 'ann'], [signed({ gateway: 'B' }), 'ann'], [signed({ key: 'k2' }), 'ann']]
  for (const [other, caller] of others) assert.notEqual(await ask(other, caller), 'conflict')
  const race = world(), results = await Promise.all([race.ask(), race.ask(signed({ payload: '{"reason":"other"}' }))])
  assert.deepEqual([results[1], race.at.paused], ['conflict', 1])
  // Two copies at the same moment: one of them sends, and nobody reads the other one as a failure.
  const both = world(), answers = await Promise.all([both.ask(), both.ask()])
  assert.deepEqual([both.at.paused, both.at.sent], [1, 1])
  for (const answer of answers) assert.ok(typeof answer === 'object' && ['done', 'unknown'].includes(answer.status))
})

test('a lost reply is found once at the first owner, also after the deadline and a reboot', async () => {
  const { at, ask } = world(), call = signed()
  at.onReply = lose
  assert.deepEqual(await ask(), unknown())
  Object.assign(at, { now: 900, boot: '9' })
  assert.deepEqual([await ask(), await ask()], [done(call), done(call)])
  assert.deepEqual([at.paused, at.sent, at.looked], [1, 1, 1])
})

test('without proof of the owner the result stays unknown and nothing is sent again', async () => {
  const { at, ask } = world()
  at.onReply = lose
  await ask()
  at.proofs.clear()
  assert.deepEqual(await ask(), unknown())
  at.now = 900
  assert.deepEqual([await ask(), at.paused, at.sent], [unknown(), 1, 1])
})

test('a duplicate that loses the receipt during lookup cannot turn a completed pause into a refusal', async () => {
  for (const change of [{}, { boot: '9' }, { major: 2 }]) {
    for (const keep of [false, true]) {
      const { at, host, receiver, memory, ask } = world()
      const { send } = host.target, { saved } = receiver
      host.target.send = async (caller, call, signal) => {
        await send(caller, call, signal) // First reply lost. Only the duplicate reaches the caller.
        Object.assign(at, change, { now: call.expiresMs - 1 })
        receiver.saved = async key => {
          at.now = call.expiresMs
          if (!keep) at.proofs.clear()
          return saved(key)
        }
        return receiveAction(caller, call, receiver)
      }
      const receipt = done(signed())
      assert.deepEqual(await ask(), keep ? receipt : unknown('expired'))
      assert.deepEqual([...memory.records.values()][0].outcome, keep ? receipt : null)
      assert.deepEqual(await ask(), keep ? receipt : unknown())
      assert.deepEqual([at.sent, at.paused, at.looked], [1, 1, keep ? 0 : 1])
    }
  }
})

test('a caller who lost the grant learns nothing, and gets the receipt when it is back', async () => {
  const { at, memory, ask } = world(), call = signed()
  at.onReply = lose
  await ask()
  at.granted = false
  const steps = memory.steps.length
  assert.deepEqual([await ask(), memory.steps.length, at.looked], ['denied', steps, 0])
  // The grant ends while the owner looks. The answer is kept, not shown.
  at.granted = true
  const looking = world()
  looking.at.onReply = lose
  await looking.ask()
  const original = looking.host.target.find
  looking.host.target.find = async (...args) => { const found = await original(...args); looking.at.granted = false; return found }
  assert.equal(await looking.ask(), 'denied')
  looking.at.granted = true
  assert.deepEqual([await looking.ask(), looking.at.sent], [done(call), 1])
  assert.deepEqual([await ask(), at.sent], [done(call), 1])
})

test('a revoked caller cannot ask the owner again after an asynchronous wait', async () => {
  for (const wait of ['journal', 'identity']) {
    const { at, ask, host } = world()
    at.onReply = lose
    assert.deepEqual(await ask(), unknown())
    const { read } = host.journal, { identify } = host.target
    let identities = 0
    host.journal.read = async id => {
      const record = await read(id)
      if (wait === 'journal') at.granted = false
      return record
    }
    host.target.identify = async signal => {
      identities++
      const target = await identify(signal)
      if (wait === 'identity') at.granted = false
      return target
    }
    assert.equal(await ask(), 'denied')
    assert.deepEqual([identities, at.looked], [wait === 'journal' ? 0 : 1, 0])
    host.journal.read = read
    host.target.identify = identify
    at.granted = true
    assert.deepEqual([await ask(), at.paused, at.sent, at.looked], [done(signed()), 1, 1, 1])
  }
})

test('a caller losing the journal race and grant cannot read the other copy', async () => {
  const { host, at, memory, ask } = world()
  const { begin } = host.journal
  host.journal.begin = async (...args) => {
    await begin(...args)
    at.granted = false
    return false
  }
  assert.deepEqual([await ask(), memory.steps, at.sent], ['denied', ['read', 'begin'], 0])
})

test('a replacement at the same address is never asked, and the first machine still has the receipt', async () => {
  const { at, ask } = world()
  at.onReply = lose
  await ask()
  for (const there of [{ ...box, host: 'box-b' }, { ...box, instance: '4' }, cloud]) {
    at.there = there
    assert.deepEqual([await ask(), at.looked, at.sent], [unknown('wrong-target'), 0, 1])
  }
  at.online = false
  assert.deepEqual([await ask(), at.looked], [unknown('offline'), 0])
  Object.assign(at, { online: true, there: box })
  assert.deepEqual([await ask(), at.paused], [done(signed()), 1])
})

test('a first call to a silent or wrong place, or after its deadline, sends and keeps nothing', async () => {
  const cases: [string, (at: ReturnType<typeof world>['at']) => void][] = [['offline', at => { at.online = false }], ['wrong-target', at => { at.there = { ...box, host: 'box-b' } }],
    ['expired', at => { at.now = 200 }], ['expired', at => { at.now = NaN }], ['denied', at => { at.granted = false }]]
  for (const [expected, change] of cases) {
    const { at, memory, ask } = world()
    change(at)
    assert.deepEqual([await ask(), at.sent, memory.records.size], [expected, 0, 0])
  }
  const { ask, memory } = world({ signal: AbortSignal.abort() })
  assert.deepEqual([await ask(), memory.records.size], ['cancelled', 0])
  assert.equal(await world().ask({ ...signed(), key: 'k2' }), 'invalid')
  // The checked copy is sent, also when the given object changes meanwhile.
  const later = world(), given = signed()
  later.host.target.identify = async () => { given.key = 'k9'; return box }
  assert.deepEqual([await later.ask(given), later.at.paused], [done(signed()), 1])
})

test('a queued receipt that arrives after the connection changed belongs to the first connection', async () => {
  const { at, memory, ask } = world(), call = signed({ binding: cloud })
  const queued = { caller: 'ann', target: '["A","hosted","P","X","Y","4"]', project: 'game', key: 'k1', digest: call.digest, receipt: 'job-7', applied: null }
  Object.assign(at, { there: cloud, reply: queued, find: queued })
  assert.deepEqual([await ask(call), await ask(call)], [{ status: 'queued', ...queued }, { status: 'queued', ...queued }])
  // Accepted is not done, so the record stays open.
  assert.equal([...memory.records.values()][0].outcome, null)
  at.there = { ...cloud, connectionRevision: '5' }
  assert.deepEqual([await ask(call), at.sent], [unknown('wrong-target'), 1])
  Object.assign(at, { there: cloud, find: { ...queued, applied: 'g5' } })
  assert.deepEqual([await ask(call), at.sent], [{ status: 'done', ...queued, applied: 'g5' }, 1])
})

test('only a receipt of exactly this request counts, from the reply and from the lookup', async () => {
  const right: Receipt = { caller: 'ann', target: '["A","local","box-a","3"]', project: 'game', key: 'k1', digest: signed().digest, receipt: 'r1', applied: 'g5' }
  const wrong = [{ caller: 'bob' }, { target: '["B","local","box-a","3"]' }, { project: 'site' }, { key: 'k2' },
    { digest: 'x' }, { receipt: '' }, { receipt: ' ' }, { receipt: 7 }, { applied: '' }, { applied: '\t' }, { applied: 7 }, { applied: undefined }]
  for (const odd of [...wrong.map(change => ({ ...right, ...change })), {}, 'paused']) {
    const { at, ask, memory } = world()
    Object.assign(at, { reply: odd, find: odd })
    assert.deepEqual([await ask(), await ask(), [...memory.records.values()][0].outcome], [unknown(), unknown(), null], JSON.stringify(odd))
  }
})

test('a journal row for another call is never returned or repaired in place', async () => {
  const { at, ask, memory } = world()
  const first = await ask(), [record] = memory.records.values()
  const writes = () => memory.steps.filter(step => step === 'finish').length
  for (const change of [{ caller: 'bob' }, { project: 'site' }, { target: 'B' }, { key: 'k2' }, { expiresMs: 300 }]) {
    const original = { ...record }
    Object.assign(record, change)
    assert.deepEqual([await ask(), at.looked, at.sent, writes()], [unknown(), 0, 1, 1])
    Object.assign(record, original)
  }
  assert.deepEqual([await ask(), writes()], [first, 1])
})

test('a mixed-up saved outcome requires a fresh receipt from the original owner', async () => {
  const { at, ask, memory } = world(), first = done(signed())
  assert.deepEqual(await ask(), first)
  const [record] = memory.records.values()
  for (const change of [{ caller: 'bob' }, { project: 'site' }, { target: 'B' }, { key: 'k2' },
    { digest: 'other' }, { receipt: ' ' }, { applied: ' ' }]) {
    record.outcome = { ...first, ...change, status: 'done' }
    at.find = null
    assert.deepEqual(await ask(), unknown())
    at.find = undefined
    assert.deepEqual(await ask(), first)
    assert.deepEqual(record.outcome, first)
    const reads = at.looked
    assert.deepEqual([await ask(), at.looked, at.sent, at.paused], [first, reads, 1, 1])
  }
})

test('a nonfinal refusal saved by mistake cannot hide the original pause', async () => {
  const { at, ask, memory } = world()
  at.onReply = lose
  assert.deepEqual(await ask(), unknown())
  const [record] = memory.records.values()
  for (const reason of ['invalid', 'wrong-target', 'not-selected', 'conflict'] as const) {
    record.outcome = { status: 'refused', reason }
    assert.deepEqual([await ask(), at.sent, at.paused], [done(signed()), 1, 1])
  }
})

test('a refusal is final only when no other copy can act later', async () => {
  for (const reason of ['new-boot', 'other-version', 'stale'] as const) {
    const { at, ask } = world()
    Object.assign(at, reason === 'new-boot' ? { boot: '9' } : reason === 'stale' ? { generation: 'g9' } : { major: 2 })
    assert.deepEqual([await ask(), await ask(), at.sent, at.looked, at.paused], [{ status: 'refused', reason }, { status: 'refused', reason }, 1, 0, 0])
  }
  // Another copy of the call reached the first machine, and its receipt is found.
  for (const reason of ['wrong-target', 'denied', 'expired', 'not-selected', 'invalid', 'conflict'] as const) {
    const { at, ask } = world()
    at.reply = reason
    assert.deepEqual([await ask(), await ask(), at.sent], [unknown(reason), done(signed()), 1])
  }
})

test('a stop after the record is saved sends nothing, and the key stays used', async () => {
  const changes: [string, (at: ReturnType<typeof world>['at'], end: AbortController) => void][] = [['expired', at => { at.now = 200 }], ['cancelled', (_, end) => end.abort()]]
  for (const [reason, change] of changes) {
    const end = new AbortController(), { at, memory, host, ask } = world({ signal: end.signal }), { begin } = memory.journal
    memory.journal.begin = async (...args) => { const own = await begin(...args); change(at, end); return own }
    assert.deepEqual([await ask(), at.sent], [{ status: 'refused', reason }, 0])
    assert.deepEqual([await reconcileCall('ann', signed(), { ...host, signal: new AbortController().signal }), at.sent], [{ status: 'refused', reason }, 0])
  }
  // The place changed or the grant ended while it was checked.
  const { at, host, ask, memory } = world()
  host.target.identify = async () => { at.granted = false; return box }
  assert.deepEqual([await ask(), at.sent, memory.records.size], ['denied', 0, 0])
})

test('a silent target ends with the signal, and its late answer is found later', async () => {
  const end = new AbortController(), slow = Promise.withResolvers<void>(), { at, host, ask } = world({ signal: end.signal }), { send } = host.target
  host.target.send = async (...args) => { const answer = await send(...args); end.abort(); await slow.promise; return answer }
  assert.deepEqual(await ask(), unknown())
  slow.resolve()
  assert.deepEqual([await ask(), at.looked], [unknown('offline'), 0])
  assert.deepEqual([await reconcileCall('ann', signed(), { ...host, signal: new AbortController().signal }), at.sent], [done(signed()), 1])
})

test('a broken store never starts a call, and never hides a receipt', async () => {
  for (const name of ['read', 'begin']) {
    const { at, memory, ask } = world()
    memory.broken.add(name)
    await assert.rejects(ask(), /disk full/)
    assert.equal(at.sent, 0)
  }
  const { at, memory, ask } = world()
  memory.broken.add('finish')
  assert.deepEqual([await ask(), await ask(), at.sent, at.looked], [done(signed()), done(signed()), 1, 1])
})

test('a machine that lost its store before the deadline returns the first receipt and acts only once', async () => {
  // g4 stays g4 for an operation that changes no generation, so only the owner's receipt can stop a second effect.
  for (const next of ['g5', 'g4']) {
    const { at, memory, ask } = world(), call = signed()
    at.next = next
    const first = { ...done(call), applied: next }
    assert.deepEqual(await ask(), first)
    memory.records.clear()
    assert.deepEqual([await ask(), at.paused, at.sent], [first, 1, 2])
    memory.records.clear()
    // The receiver knows that the key has other content. The sender cannot call this final.
    assert.deepEqual([await ask(signed({ payload: '{"reason":"other"}' })), at.paused], [unknown('conflict'), 1])
  }
})

test('caller and machine both keep the call: a second delivery on the wire changes nothing', async () => {
  const far = world(), near = world(), onWire = (result: Awaited<ReturnType<typeof reconcileCall>>) =>
    typeof result === 'string' ? result as 'denied' : 'reason' in result ? result.reason as 'stale' ?? 'unknown' : result
  near.host.target = { identify: async () => box, find: far.host.target.find,
    async send(caller, call) { await reconcileCall(caller, call, far.host); return onWire(await reconcileCall(caller, call, far.host)) } }
  assert.deepEqual([await near.ask(), far.at.paused, far.at.sent], [{ ...done(signed()) }, 1, 1])
})

test('real process: a machine that is killed after the pause gives the first receipt after its restart', t => {
  const root = mkdtempSync(join(tmpdir(), 'gateway-receipts-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // Files and processes are real. The project owner and the identity of the machine are simulated.
  const script = `
    import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
    import { createHash } from 'node:crypto'
    import { reconcileCall } from ${JSON.stringify(import.meta.resolve('./receipts.ts'))}
    import { receiveAction } from ${JSON.stringify(import.meta.resolve('./receive.ts'))}
    const [mode, input] = process.argv.slice(1), call = JSON.parse(input), box = { host: 'box-a', instance: '3', boot: mode === 'die' ? '8' : '9' }
    const load = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
    const save = (file, value) => { writeFileSync(file + '.new', JSON.stringify(value)); renameSync(file + '.new', file) }
    const name = id => createHash('sha256').update(id).digest('hex') + '.json'
    const journal = {
      read: async id => load(name(id)),
      begin: async (id, record) => { try { writeFileSync(name(id), JSON.stringify(record), { flag: 'wx' }); return true } catch (error) { if (error.code === 'EEXIST') return false; throw error } },
      finish: async (id, outcome) => save(name(id), { ...load(name(id)), outcome }),
    }
    const receiver = { gateway: 'A', machine: () => box, permits: () => true, generation: () => load('owner')?.applied ?? 'g4', now: () => 100, saved: async () => load('owner') ?? null, handlers: () => ({ 'project.pause': { major: 1, parse: JSON.parse,
      async apply(_, { caller, project, key, digest }, current) {
        const refused = current()
        if (refused) return refused
        appendFileSync('pauses', 'x')
        save('owner', { caller, target: '["A","local","box-a","3"]', project, key, digest, receipt: 'r1', applied: 'g5' })
        if (mode === 'die') process.kill(process.pid, 'SIGKILL')
        return load('owner')
      } } }) }
    const target = { identify: async () => ({ kind: 'local', ...box }), send: (caller, call) => receiveAction(caller, call, receiver),
      find: async (caller, { key, digest }) => { const found = load('owner'); return found?.key === key && found.digest === digest ? found : null } }
    console.log(JSON.stringify(await reconcileCall('ann', call, { permits: () => true, now: () => 100, journal, target, signal: new AbortController().signal })))`
  const run = (mode: string, call: ActionCall) => spawnSync(process.execPath, ['--input-type=module', '-e', script, mode, JSON.stringify(call)], { cwd: root, encoding: 'utf8', timeout: 20_000 })
  const call = signed(), killed = run('die', call)
  assert.deepEqual([killed.signal, killed.stdout], ['SIGKILL', ''], killed.stderr)
  for (let i = 0; i < 2; i++) {
    const { stdout, stderr } = run('again', call)
    assert.ok(stdout, stderr)
    assert.deepEqual(JSON.parse(stdout), done(call))
  }
  assert.equal(JSON.parse(run('again', signed({ payload: '{"x":1}' })).stdout), 'conflict')
  assert.equal(readFileSync(join(root, 'pauses'), 'utf8'), 'x')
})
