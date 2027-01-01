import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { reserveAttempt } from './attempt.ts'
import { trackTurns, turnPause, type PauseTarget, type SentTurn, type TrackedProvider, type TurnControl, type TurnEvidence, type TurnSupport } from './pause.ts'
import { openSession, type Provider, type Saved } from './session.ts'
import { sessionStore } from './store.ts'

// Real SQLite, sessions and admissions. Simulated: the receiver, its transport, claim ownership, access and the clock.
const scope = { work: '42', generation: '5', child: 'build' }
type Access = 'control' | 'status' | undefined

function scripted() {
  const applied = new Map<string, TurnEvidence['state']>()
  const script = {
    /** The turn that really arrived, with the receiver's own name for it. */
    live: undefined as PauseTarget | undefined, finish: (_output = 'done') => {}, fail: () => {},
    effects: [] as string[], lookups: 0, turns: 0, applied,
    support: (target: PauseTarget): TurnSupport | undefined => ({ target, interrupt: true, resume: true }),
    /** What happens to a command on its way. The default applies it and loses the reply. */
    deliver: (apply: () => void): void => { apply(); throw Error('Reply lost') },
    evidence: (seen: TurnEvidence): TurnEvidence | undefined => seen,
    accept: (named: PauseTarget | undefined): PauseTarget | undefined => named, refuse: () => false,
    onSupport: () => {}, onObserve: () => {}, onReply: async () => {},
  }
  const receipts: Awaited<ReturnType<Provider['receipts']>>[number][] = []
  const provider: TrackedProvider = {
    get unsupported() { return script.refuse() ? ['guides' as const] : [] },
    async open() { return 'session' },
    async find() { return 'session' },
    async restrict(session, rules) { return { ...rules, session, revision: 'H1', role: 'code', model: 'test' } },
    async receipts() { return receipts },
    async deliver(session, step, { digest }, scope) { receipts.push({ session, step, digest, scope }) },
    turn(_session, _input, { sent }) {
      script.turns++
      script.live = sent && { ...sent, accepted: 'accepted-' + script.turns }
      return new Promise((resolve, reject) => {
        script.finish = (output = 'done') => resolve({ output, spent: '1' })
        script.fail = () => reject(Error('Lost'))
      })
    },
  }
  const apply = (operation: string, state: TurnEvidence['state']) => () => {
    script.effects.push(operation)
    applied.set(operation, state)
  }
  const control = {
    async accepted(_: SentTurn) { return script.accept(script.live) },
    async supports(target: PauseTarget) { script.onSupport(); return script.support(target) },
    async interrupt({ operation }: { operation: string }) { script.deliver(apply(operation, 'paused')) },
    async resume({ operation }: { operation: string }) { script.deliver(apply(operation, 'running')) },
    async observe(target: PauseTarget, operation: string) {
      script.lookups++
      script.onObserve()
      const state = applied.get(operation)
      return state && script.evidence({ target, operation, state })
    },
  }
  return { script, provider, control }
}

const guide = (body: string) => ({ body, digest: createHash('sha256').update(body).digest('hex') })
const A = guide('role'), B = guide('changed guide')

type Live = Awaited<ReturnType<typeof live>>
async function live(t: TestContext, { tracked = true, required = [] as typeof A[], before = undefined as ((w: Pick<Live, 'attempt' | 'client' | 'provider' | 'open'>) => Promise<unknown>) | undefined, admitted = true, generation = '5' as string | null } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'runner-pause-'))
  const file = join(folder, 'owner.db')
  const connections: DatabaseSync[] = []
  t.after(() => { for (const db of connections) db.close(); rmSync(folder, { recursive: true, force: true }) })
  const world = { now: 100, owner: '5', access: 'control' as Access }
  const connect = (mode: 'create' | 'reopen' = 'reopen') => {
    const db = new DatabaseSync(file, { timeout: 1000, readBigInts: true })
    connections.push(db)
    const sessions = { ...sessionStore(db, mode), owns: (_: string, generation: string) => generation === world.owner }
    return { db, sessions }
  }
  const first = connect('create')
  const intent = { key: 'build-42', intentDigest: 'approved', coordinated: scope }
  const reserved = reserveAttempt(intent, first.db)
  assert(typeof reserved === 'object')
  const { attempt } = reserved
  const payload = { inputHash: 'input', revision: 'H1', deadlineMs: 500, limitRef: 'offline' }
  const grant = { ...scope, attempt, owned: true, holdsClear: true, host: true, spend: true }
  if (admitted) assert.deepEqual(reserveAttempt(intent, first.db, { attempt, payload, grant }), { attempt, admitted: true })

  const { script, provider, control } = scripted()
  const tracker = trackTurns(provider, first)
  const open = ({ required: guides = required, deadlineMs = 500 } = {}) => openSession({
    binding: { attempt, ...(generation && { generation }), route: 'local', account: 'owner', model: 'test', role: 'code' },
    step: 'build', revision: 'H1', required: guides, optional: [], maxGuideBytes: 99, hosted: false, progressIntervalMs: 0,
    tools: { required: [], permitted: [] }, limits: { turns: 2, callsPerTurn: 1, deadlineMs, spendCap: 'offline' },
  }, tracked ? { ...provider, get unsupported() { return provider.unsupported }, async turn(...input) {
    const reply = await tracker.turn(...input)
    await script.onReply()
    return reply
  } } : provider, first.sessions, () => world.now)
  const client = (own: TurnControl | null = control) => turnPause({ ...connect(), now: () => world.now,
    access: () => world.access, ...(own && { control: own }) })
  await before?.({ attempt, client, provider, open })
  const session = await open()
  assert(session.kind === 'ready')
  const state = () => first.sessions.transact(attempt, saved => ({ result: saved as Saved }))
  /** Send a turn and wait until the receiver holds it. */
  const send = async (prompt = 'work', by: { turn: typeof session.turn } = session) => {
    const before = script.turns, reply = by.turn(prompt)
    while (script.turns === before) await new Promise(setImmediate)
    const found = await client().find(attempt)
    return { reply, target: found.kind === 'accepted' ? found.target : { ...named(), accepted: 'guess' } }
  }
  /** Runner's own names for the last counted turn. An undone turn and the next one can share them all. */
  const named = (): SentTurn => {
    const { handle, turns } = state()
    return { attempt, scope, worker: handle!, session: 'session', turn: turns }
  }
  const close = () => first.sessions.transact(attempt, saved => ({ result: undefined, save: { ...saved!, turnOpen: false } }))
  return { attempt, db: first.db, close, world, script, control, provider, session, state, named, send, client, open }
}

test('a paused turn resumes with the same session, limits and history as an uninterrupted one', async t => {
  const run = async (interrupted: boolean) => {
    const { send, client, state, session, script } = await live(t)
    const { reply, target } = await send()
    assert.deepEqual(script.live, target)
    assert.equal(target.accepted, 'accepted-1')
    const one = client(), two = client(), before = state()
    assert.deepEqual(await two.read(target), { kind: 'unpaused' })
    if (interrupted) {
      assert.deepEqual(await one.pause(target, 'p1'), { kind: 'paused', pause: 'p1' })
      assert.deepEqual(await two.read(target), { kind: 'paused', pause: 'p1' })
      assert.deepEqual(state(), before)
      assert.deepEqual(await session.turn('another'), { kind: 'stopped', reason: 'busy' })
      assert.equal(script.turns, 1)
      assert.deepEqual(await two.resume(target, 'p1', 'r1'), { kind: 'unpaused' })
      assert.deepEqual(script.effects, ['p1', 'r1'])
      // The old request is history. It finds its saved effect and never pauses again.
      assert.deepEqual(await one.pause(target, 'p1'), { kind: 'unpaused' })
      assert.deepEqual(await one.pause(target, 'p2'), { kind: 'paused', pause: 'p2' })
      assert.deepEqual(await one.resume(target, 'p1', 'r2'), { kind: 'conflict' })
      assert.deepEqual(await one.resume(target, 'p2', 'r1'), { kind: 'conflict' })
      assert.deepEqual(await one.resume(target, 'p2', 'r2'), { kind: 'unpaused' })
      assert.deepEqual(script.effects, ['p1', 'r1', 'p2', 'r2'])
    }
    script.finish()
    assert.deepEqual(await reply, { kind: 'done', output: 'done' })
    assert.deepEqual(await two.read(target), { kind: 'ended' })
    const second = await send()
    script.finish('more')
    assert.deepEqual(await second.reply, { kind: 'done', output: 'more' })
    assert.deepEqual(await session.turn('third'), { kind: 'stopped', reason: 'turns' })
    const { handle, binding: { attempt, ...binding }, ...rest } = state()
    assert(handle && attempt)
    return { ...rest, binding }
  }
  assert.deepEqual(await run(true), await run(false))
})

test('the same request from two machines has one effect and a different one waits', async t => {
  const { send, client, script } = await live(t)
  const { target } = await send()
  const one = client(), two = client()
  const both = await Promise.all([one.pause(target, 'p1'), two.pause(target, 'p1')])
  for (const answer of both) assert(['pausing', 'paused'].includes(answer.kind), answer.kind)
  assert.deepEqual(await two.pause(target, 'p2'), { kind: 'busy' })
  assert.deepEqual(await Promise.all([one.resume(target, 'p1', 'r1'), two.resume(target, 'p1', 'r2')]).then(
    all => all.map(answer => answer.kind).sort()), ['busy', 'unpaused'])
  assert.equal(script.effects.length, 2)
})

test('a request without evidence stays pending and is looked up, never repeated', async t => {
  const { send, client, script, world } = await live(t)
  const { target } = await send()
  const one = client(), two = client()
  let arrive = () => {}
  script.deliver = apply => { arrive = apply }
  assert.deepEqual(await one.pause(target, 'p1'), { kind: 'pausing', pause: 'p1' })
  script.applied.set('p1', 'running')
  assert.deepEqual(await two.pause(target, 'p1'), { kind: 'pausing', pause: 'p1' })
  assert.deepEqual(await two.resume(target, 'p1', 'r0'), { kind: 'busy' })
  script.applied.delete('p1')
  // Time alone turns a request neither into a pause nor into a stop.
  world.now = 600
  assert.deepEqual(await client(null).read(target), { kind: 'pausing', pause: 'p1' })
  assert.deepEqual(script.effects, [])
  arrive()
  assert.deepEqual(await two.read(target), { kind: 'paused', pause: 'p1' })

  world.now = 100
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'resuming', pause: 'p1', resume: 'r1' })
  script.applied.set('r1', 'paused')
  assert.deepEqual(await two.resume(target, 'p1', 'r1'), { kind: 'resuming', pause: 'p1', resume: 'r1' })
  assert.deepEqual(script.effects, ['p1'])
  arrive()
  assert.deepEqual(await two.read(target), { kind: 'unpaused' })
  // An acknowledged pause that nobody can confirm now is uncertain. It is not lost.
  script.deliver = apply => apply()
  assert.equal((await one.pause(target, 'p2')).kind, 'paused')
  assert.deepEqual(await client(null).read(target), { kind: 'uncertain' })
  script.onObserve = () => { throw Error('Offline') }
  assert.deepEqual(await two.read(target), { kind: 'uncertain' })
  script.onObserve = () => {}
  assert.deepEqual(await two.read(target), { kind: 'paused', pause: 'p2' })
})

test('the original deadline refuses both effects and keeps the pause readable', async t => {
  const { send, client, script, world } = await live(t)
  const { target } = await send()
  const one = client()
  world.now = 500
  assert.deepEqual(await one.pause(target, 'late'), { kind: 'expired' })
  world.now = 499
  assert.equal((await one.pause(target, 'p1')).kind, 'paused')
  world.now = 500
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'expired' })
  assert.deepEqual(await one.read(target), { kind: 'paused', pause: 'p1' })
  assert.deepEqual(script.effects, ['p1'])
})

test('only exact evidence for both controls offers a pause', async t => {
  const { send, client, script } = await live(t)
  const { reply, target } = await send()
  const one = client()
  const claims: ((target: PauseTarget) => TurnSupport | undefined)[] = [
    () => undefined, target => ({ target, interrupt: true, resume: false }), target => ({ target, interrupt: false, resume: true }),
    target => ({ target: { ...target, turn: 2 }, interrupt: true, resume: true }),
    () => { throw Error('Unknown') },
  ]
  for (const support of claims) {
    script.support = support
    assert.deepEqual(await one.pause(target, 'p1'), { kind: 'unsupported' })
  }
  assert.deepEqual(await client(null).pause(target, 'p1'), { kind: 'unsupported' })
  assert.deepEqual([script.effects, await one.read(target)], [[], { kind: 'unpaused' }])
  script.finish()
  assert.equal((await reply).kind, 'done')
  assert.deepEqual(await one.pause(target, 'p1'), { kind: 'ended' })

  // An untracked adapter, a missing admission and a session outside the claim all work as before.
  for (const options of [{ tracked: false }, { admitted: false }, { generation: null }]) {
    const plain = await live(t, options)
    const sent = await plain.send()
    assert.equal(plain.script.live, undefined)
    assert.deepEqual(await plain.client().pause(sent.target, 'p1'), { kind: 'unsupported' })
    plain.script.finish()
    assert.deepEqual(await sent.reply, { kind: 'done', output: 'done' })
    assert.deepEqual(plain.script.effects, [])
  }
})

test('evidence or a request for another turn changes nothing', async t => {
  const { send, client, script, world } = await live(t)
  const { reply, target } = await send()
  const one = client()
  const claim: PauseTarget = { ...target, scope: { ...scope, generation: '6' } }
  assert.deepEqual(await one.pause(claim, 'p0'), { kind: 'denied' })
  world.owner = '6'
  assert.deepEqual(await one.pause(claim, 'p0'), { kind: 'stale' })
  world.owner = '5'
  const others: PauseTarget[] = [{ ...target, scope: { ...scope, work: '43' } },
    { ...target, worker: 'other' }, { ...target, session: 'other' }, { ...target, accepted: 'other' }]
  for (const other of others) assert.deepEqual(await one.pause(other, 'p0'), { kind: 'stale' })
  assert.deepEqual(await one.pause({ ...target, turn: 2 }, 'p0'), { kind: 'unsupported' })
  assert.deepEqual(script.effects, [])

  const wrong: ((seen: TurnEvidence) => TurnEvidence)[] = [
    ...[...others, claim, { ...target, turn: 2 }, { ...target, attempt: 'other' }].map(other => (seen: TurnEvidence) => ({ ...seen, target: other })),
    seen => ({ ...seen, operation: 'p0' }),
  ]
  script.evidence = wrong[0]
  for (const change of wrong) {
    script.evidence = change
    assert.deepEqual(await one.pause(target, 'p1'), { kind: 'pausing', pause: 'p1' })
  }
  // The turn ends by itself. Its late acknowledgment must leave the next turn alone.
  script.evidence = seen => seen
  script.finish()
  assert.deepEqual(await reply, { kind: 'done', output: 'done' })
  const next = await send()
  assert.deepEqual(await one.pause(target, 'p1'), { kind: 'ended' })
  assert.deepEqual(await one.read(next.target), { kind: 'unpaused' })
  assert.deepEqual(await one.pause(next.target, 'p1'), { kind: 'conflict' })
  assert.deepEqual(script.effects, ['p1'])
})

test('an acknowledgment that arrives after the resume cannot pause the turn again', async t => {
  const { send, client, script, control } = await live(t)
  const { target } = await send()
  const gate = Promise.withResolvers<void>()
  const slow = client({ ...control, async observe(target, operation) {
    await gate.promise
    return { target, operation, state: 'paused' }
  } })
  const one = client()
  script.deliver = () => {}
  assert.equal((await one.pause(target, 'p1')).kind, 'pausing')
  const late = slow.read(target)
  script.applied.set('p1', 'paused')
  assert.equal((await one.read(target)).kind, 'paused')
  script.deliver = apply => apply()
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'unpaused' })
  // A second pause is only requested. The first one's acknowledgment says nothing about it.
  script.deliver = () => {}
  assert.equal((await one.pause(target, 'p2')).kind, 'pausing')
  gate.resolve()
  assert.deepEqual(await late, { kind: 'pausing', pause: 'p2' })
  assert.deepEqual(await one.read(target), { kind: 'pausing', pause: 'p2' })
})

test('a pause that another reader saved still needs the evidence of this read', async t => {
  for (const [seen, kind] of [['stopped', 'uncertain'], [undefined, 'uncertain'], ['paused', 'paused']] as const) {
    const { send, client, script, control } = await live(t)
    const { target } = await send()
    const one = client()
    const slow = (state: TurnEvidence['state'] | undefined) => {
      const gate = Promise.withResolvers<void>()
      const answer = client({ ...control, async observe(target, operation) {
        await gate.promise
        return state && { target, operation, state }
      } }).read(target)
      return () => { gate.resolve(); return answer }
    }
    script.deliver = () => {}
    assert.equal((await one.pause(target, 'p1')).kind, 'pausing')
    const late = slow(seen), old = slow('paused')
    script.applied.set('p1', 'paused')
    assert.equal((await one.read(target)).kind, 'paused')
    assert.equal((await late()).kind, kind)
    // Evidence for the first pause says nothing about the second one.
    script.deliver = apply => apply()
    assert.equal((await one.resume(target, 'p1', 'r1')).kind, 'unpaused')
    assert.equal((await one.pause(target, 'p2')).kind, 'paused')
    assert.deepEqual(await old(), { kind: 'uncertain' })
  }
})

test('a replacement cannot start beside a paused turn and the original can still resume', async t => {
  const { send, client, script, state, session, open } = await live(t)
  const { reply, target } = await send()
  const one = client()
  assert.equal((await one.pause(target, 'p1')).kind, 'paused')
  assert.deepEqual(await open(), { kind: 'uncertain' })
  assert.deepEqual([state().turnOpen, state().turns, state().handle, script.turns], [true, 1, target.worker, 1])
  assert.deepEqual(await one.read(target), { kind: 'paused', pause: 'p1' })
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'unpaused' })
  script.finish()
  // The reopening retired its caller, as it does without a pause.
  assert.deepEqual(await reply, { kind: 'done', retired: true })
  assert.deepEqual(await session.turn('more'), { kind: 'stopped', reason: 'stale' })
  const replacement = await open()
  assert.equal(replacement.kind, 'ready')
  assert.deepEqual(await one.pause(target, 'p2'), { kind: 'ended' })
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'ended' })
  assert.deepEqual(script.effects, ['p1', 'r1'])
})

test('current rights are checked before the effect and before the answer', async t => {
  const { send, client, script, world } = await live(t)
  const { target } = await send()
  const one = client(), denied = { kind: 'denied' }
  for (const access of ['status', undefined] as const) {
    world.access = access
    assert.deepEqual(await one.pause(target, 'p1'), denied)
  }
  world.access = 'control'
  // The right or the claim goes away while the receiver answers the support question.
  script.onSupport = () => { world.access = 'status' }
  assert.deepEqual(await one.pause(target, 'p1'), denied)
  world.access = 'control'
  script.onSupport = () => { world.owner = '6' }
  assert.deepEqual(await one.pause(target, 'p1'), denied)
  script.onSupport = () => {}
  assert.deepEqual(await one.pause(target, 'p1'), denied)
  // Losing a right is never a pause.
  assert.deepEqual([script.effects, await one.read(target)], [[], { kind: 'unpaused' }])

  world.owner = '5'
  script.onObserve = () => { world.access = undefined }
  assert.deepEqual(await one.pause(target, 'p1'), denied)
  const lookups = script.lookups
  assert.deepEqual(await one.read(target), denied)
  assert.equal(script.lookups, lookups)
  script.onObserve = () => {}
  world.access = 'control'
  world.owner = '6'
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), denied)
  world.access = 'status'
  assert.deepEqual(await one.read(target), { kind: 'paused', pause: 'p1' })
  assert.deepEqual(script.effects, ['p1'])
})

test('a refused operation returns to the earlier state and only stop evidence is a stop', async t => {
  const { send, client, script, state } = await live(t)
  const { reply, target } = await send()
  const one = client()
  script.deliver = () => {}
  script.applied.set('p1', 'refused')
  assert.deepEqual(await one.pause(target, 'p1'), { kind: 'unpaused' })
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'conflict' })
  script.applied.set('p2', 'paused')
  assert.equal((await one.pause(target, 'p2')).kind, 'paused')
  script.applied.set('r2', 'refused')
  // The refusal says nothing about p2. Only a lookup of p2 itself can confirm it.
  assert.deepEqual(await one.resume(target, 'p2', 'r2'), { kind: 'uncertain' })
  assert.deepEqual(await one.resume(target, 'p2', 'r2'), { kind: 'paused', pause: 'p2' })
  // The end of a paused turn without its resume is a contradiction, not a completion.
  script.applied.set('p2', 'ended')
  assert.deepEqual(await one.read(target), { kind: 'uncertain' })
  script.applied.set('p2', 'stopped')
  assert.deepEqual(await one.read(target), { kind: 'stopped' })
  script.finish()
  assert.deepEqual(await reply, { kind: 'uncertain' })
  assert.deepEqual([state().turnOpen, await one.read(target)], [true, { kind: 'stopped' }])
  assert.deepEqual(await one.resume(target, 'p2', 'r3'), { kind: 'stopped' })
})

test('a refused resume keeps the pause on record but does not confirm it', async t => {
  for (const [now, expected] of [['paused', { kind: 'paused', pause: 'p1' }], [undefined, { kind: 'uncertain' }], ['stopped', { kind: 'stopped' }]] as const) {
    const { send, client, script } = await live(t)
    const { target } = await send()
    const one = client(), sent: string[] = []
    assert.equal((await one.pause(target, 'p1')).kind, 'paused')
    script.deliver = () => { sent.push('r1') }
    script.applied.set('r1', 'refused')
    if (now) script.applied.set('p1', now)
    else script.applied.delete('p1')
    assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'uncertain' })
    assert.deepEqual(await client().read(target), expected)
    assert.deepEqual(await one.resume(target, 'p1', 'r1'), expected)
    assert.deepEqual([sent, script.effects], [['r1'], ['p1']])
    // The saved pause outlasts the gap. Its receiver can confirm it later and a new resume is possible.
    if (now === 'stopped') continue
    script.applied.set('p1', 'paused')
    assert.deepEqual(await one.read(target), { kind: 'paused', pause: 'p1' })
    script.deliver = apply => apply()
    assert.deepEqual(await one.resume(target, 'p1', 'r2'), { kind: 'unpaused' })
  }
})

test('an adapter that returns an interrupted turn cannot open the next one', async t => {
  const { send, client, script, state, session } = await live(t)
  const { reply, target } = await send()
  const one = client()
  assert.equal((await one.pause(target, 'p1')).kind, 'paused')
  script.finish('partial')
  assert.deepEqual(await reply, { kind: 'uncertain' })
  assert.deepEqual([state().turnOpen, state().turns], [true, 1])
  assert.deepEqual(await session.turn('next'), { kind: 'stopped', reason: 'busy' })
  assert.deepEqual(await one.read(target), { kind: 'paused', pause: 'p1' })

  // A turn that fails on its own stays open and uncertain, as it does without a pause.
  const other = await live(t)
  const lost = await other.send()
  assert.equal((await other.client().pause(lost.target, 'p1')).kind, 'paused')
  other.script.fail()
  assert.deepEqual(await lost.reply, { kind: 'uncertain' })
  assert.equal(other.state().turnOpen, true)
})

test('a turn that ends with a request in flight is complete and never paused', async t => {
  for (const observed of [false, true]) {
    const { send, client, script } = await live(t)
    const { reply, target } = await send()
    const one = client()
    script.deliver = () => {}
    assert.equal((await one.pause(target, 'p1')).kind, 'pausing')
    if (observed) {
      script.applied.set('p1', 'ended')
      assert.deepEqual(await one.read(target), { kind: 'ended' })
    }
    // The worker has replied and the session has not saved it yet.
    script.onReply = async () => { assert.deepEqual(await one.read(target), { kind: 'ended' }) }
    script.finish()
    assert.deepEqual(await reply, { kind: 'done', output: 'done' })
    script.applied.set('p1', 'paused')
    assert.deepEqual(await one.read(target), { kind: 'ended' })
    assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'ended' })
  }
})

test('a turn closed by another writer is never paused', async t => {
  const { send, client, script, close } = await live(t)
  const { target } = await send()
  const one = client()
  assert.equal((await one.pause(target, 'p1')).kind, 'paused')
  close()
  assert.deepEqual(await one.read(target), { kind: 'uncertain' })
  assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'uncertain' })

  const other = await live(t)
  const sent = await other.send()
  other.close()
  assert.deepEqual(await other.client().pause(sent.target, 'p1'), { kind: 'ended' })
  const next = await other.send()
  assert.deepEqual(await other.client().pause(sent.target, 'p2'), { kind: 'ended' })
  assert.deepEqual(await other.client().read(next.target), { kind: 'unpaused' })
  assert.deepEqual([script.effects, other.script.effects], [['p1'], []])
})

test('invalid targets and a store on another connection have no effect', async t => {
  const { send, script, control, world, client } = await live(t)
  const { target } = await send()
  const one = client()
  for (const bad of [{ ...target, turn: 0 }, { ...target, attempt: '' }, { ...target, accepted: '' }, { ...target, scope: { ...scope, child: '' } }])
    assert.deepEqual(await one.pause(bad, 'p1'), { kind: 'stale' })
  assert.deepEqual(await one.pause(target, ''), { kind: 'stale' })
  const journal = new DatabaseSync(':memory:')
  t.after(() => journal.close())
  const split = turnPause({ db: journal, now: () => world.now, access: () => 'control', control,
    sessions: { owns: () => true, transact: (_, decide) => decide(undefined).result } })
  assert.deepEqual(await split.pause(target, 'p1'), { kind: 'uncertain' })
  journal.exec('BEGIN')
  assert.deepEqual(await split.pause(target, 'p1'), { kind: 'uncertain' })
  assert.deepEqual(script.effects, [])
})

test('a request from an undone turn leaves the next turn with the same number alone', async t => {
  for (const undo of ['receiver', 'deadline'] as const) for (const prior of [false, true]) {
    const name = undo + (prior ? ', after a turn' : ''), w = await live(t, { required: [A] })
    const { script, world, state, client, attempt } = w, one = client(), two = client(), number = prior ? 2 : 1
    if (prior) { const { reply } = await w.send(); script.finish(); assert.equal((await reply).kind, 'done') }
    // A handle with less time than the attempt can lose its turn and leave time for the next one.
    const brief = undo === 'deadline' ? await w.open({ deadlineMs: 200 }) : w.session
    assert(brief.kind === 'ready')
    const before = state()
    let old: SentTurn | undefined, early: Promise<unknown>[] = []
    const reached = () => {
      if (old || !state().turnOpen) return false
      old = w.named()
      early = [one.find(attempt), one.pause({ ...old, accepted: 'guess' }, 'old')]
      return true
    }
    if (undo === 'receiver') script.refuse = reached
    // Runner also reads the clock inside its own decision, before the count is saved.
    else Object.defineProperty(world, 'now', { get: () => old || (!w.db.isTransaction && reached()) ? 200 : 100, configurable: true })
    assert.deepEqual(await brief.turn('never sent'), { kind: 'stopped', reason: undo }, name)
    Object.defineProperty(world, 'now', { value: 100, writable: true })
    assert.deepEqual(await Promise.all(early), [{ kind: 'unsupported' }, { kind: 'unsupported' }], name)
    // The count and the guides of the turn before are back, or their absence.
    assert.deepEqual([state().turns, state().turnGuides, script.turns], [number - 1, before.turnGuides, number - 1], name)

    const next = undo === 'deadline' ? await w.open() : w.session
    assert(next.kind === 'ready')
    const { target, reply } = await w.send('other work', next)
    // Control: everything that Runner knows can be the same. Only the receiver's identity differs.
    assert.deepEqual(w.named(), { ...old, worker: target.worker }, name)
    assert.equal(target.worker === old!.worker, undo === 'receiver', name)
    const guides = { turn: number, digests: [A.digest] }, { accepted: _, ...bare } = { ...target }
    for (const stale of [old, { ...old, accepted: 'guess' }, bare, { ...bare, accepted: 'guess' }] as PauseTarget[]) {
      assert.deepEqual(await one.pause(stale, 'old'), { kind: 'stale' }, name)
      assert.deepEqual(await two.read(stale), { kind: 'stale' }, name)
    }
    assert.deepEqual([script.effects, await two.read(target)], [[], { kind: 'unpaused' }], name)
    // The right request works once, also when the second client repeats it.
    for (const client of [one, two]) assert.deepEqual(await client.pause(target, 'p1'), { kind: 'paused', pause: 'p1' }, name)
    assert.deepEqual(await one.resume({ ...old!, accepted: 'guess' }, 'p1', 'old'), { kind: 'stale' }, name)
    assert.deepEqual([script.effects, state().turnGuides], [['p1'], guides], name)
    // Another opening with other guides is refused and leaves those of the paused turn.
    assert.deepEqual(await w.open({ required: [B] }), { kind: 'uncertain' }, name)
    for (const client of [one, two]) assert.deepEqual(await client.resume(target, 'p1', 'r1'), { kind: 'unpaused' }, name)
    script.finish()
    assert.deepEqual(await reply, { kind: 'done', retired: true }, name)
    assert.deepEqual([script.effects, script.turns, state().turns, state().turnGuides], [['p1', 'r1'], number, number, guides], name)
  }
})

test('only the identity that the receiver gives to the accepted turn can name it', async t => {
  const { send, client, script, control, named, attempt, world } = await live(t)
  const one = client(), two = client(), name = script.accept
  // The acceptance is lost, or the answer is about another turn. Nobody can pause yet.
  const unclear: typeof name[] = [() => undefined, () => { throw Error('Offline') }, seen => seen && { ...seen, accepted: ' ' },
    ...[{ turn: 2 }, { session: 'other' }, { worker: 'other' }, { attempt: 'other' }, { scope: { ...scope, work: '43' } }]
      .map(change => (seen: PauseTarget | undefined) => seen && { ...seen, ...change })]
  script.accept = unclear[0]
  const first = await send()
  for (const accept of unclear) {
    script.accept = accept
    assert.deepEqual(await one.find(attempt), { kind: 'uncertain' })
    assert.deepEqual(await one.pause({ ...named(), accepted: 'accepted-1' }, 'p0'), { kind: 'stale' })
  }
  const { accepted: _, ...without } = control
  for (const own of [null, without as TurnControl]) assert.deepEqual(await client(own).find(attempt), { kind: 'unsupported' })
  world.access = undefined
  assert.deepEqual(await one.find(attempt), { kind: 'denied' })
  world.access = 'control'
  // The receiver names it later. A different name that arrives after that changes nothing.
  const late = Promise.withResolvers<PauseTarget>(), slow = client({ ...control, accepted: () => late.promise }).find(attempt)
  const earlier = Promise.withResolvers<PauseTarget>(), slower = client({ ...control, accepted: () => earlier.promise }).find(attempt)
  script.accept = name
  const target = { ...named(), accepted: 'accepted-1' }
  for (const reader of [one, two]) assert.deepEqual(await reader.find(attempt), { kind: 'accepted', target })
  late.resolve({ ...target, accepted: 'changed' })
  assert.deepEqual(await slow, { kind: 'uncertain' })
  assert.deepEqual(await two.find(attempt), { kind: 'accepted', target })
  script.finish()
  assert.equal((await first.reply).kind, 'done')
  assert.deepEqual(await one.find(attempt), { kind: 'idle' })

  // A receiver that gives the next turn the same name is no evidence, and neither is its late answer about the first turn.
  script.accept = seen => seen && { ...seen, accepted: 'accepted-1' }
  await send()
  assert.deepEqual(await one.find(attempt), { kind: 'uncertain' })
  earlier.resolve(target)
  assert.deepEqual(await slower, { kind: 'uncertain' })
  script.accept = name
  const found = await two.find(attempt)
  assert.deepEqual(found, { kind: 'accepted', target: { ...named(), accepted: 'accepted-2' } })
  assert.deepEqual(await one.pause(target, 'p1'), { kind: 'ended' })
  assert.deepEqual(script.effects, [])
})

test('a session ID that arrives late changes neither a pause nor the turn that it belongs to', async t => {
  for (const when of ['before', 'during', 'after'] as const) for (const id of ['session', 'other']) {
    const gate = Promise.withResolvers<string>(), name = when + ', ' + id
    let first: Promise<unknown> | undefined
    const w = await live(t, { async before({ attempt, client, provider, open }) {
      provider.open = () => gate.promise
      first = open()
      // Without a session there is no turn to pause.
      assert.deepEqual(await client().find(attempt), { kind: 'unsupported' })
      assert.deepEqual(await client().pause({ attempt, scope, worker: 'w', session: id, turn: 1, accepted: 'guess' }, 'p0'), { kind: 'unsupported' })
    } })
    const { script, state, client } = w, one = client(), { target, reply } = await w.send(), saved = state()
    const arrive = async (at: typeof when) => {
      if (at !== when) return
      gate.resolve(id)
      assert.deepEqual(await first, { kind: 'uncertain' }, name)
      assert.deepEqual(state(), saved, name)
    }
    await arrive('before')
    assert.deepEqual(await one.pause({ ...target, session: 'other' }, 'p0'), { kind: 'stale' }, name)
    assert.deepEqual(await one.pause(target, 'p1'), { kind: 'paused', pause: 'p1' }, name)
    await arrive('during')
    assert.deepEqual(await client().read(target), { kind: 'paused', pause: 'p1' }, name)
    assert.deepEqual(await one.resume(target, 'p1', 'r1'), { kind: 'unpaused' }, name)
    await arrive('after')
    script.finish()
    assert.deepEqual(await reply, { kind: 'done', output: 'done' }, name)
    assert.deepEqual([script.effects, script.turns, state().session], [['p1', 'r1'], 1, 'session'], name)
  }

  // Nobody else knew the session. The late ID alone makes the next opening and its pause possible.
  const w = await live(t, { async before({ attempt, client, provider, open }) {
    const gate = Promise.withResolvers<string>()
    provider.open = () => gate.promise
    provider.find = async () => null
    const first = open()
    assert.deepEqual(await open(), { kind: 'uncertain' })
    gate.resolve('session')
    assert.deepEqual(await first, { kind: 'uncertain' })
    assert.deepEqual(await client().find(attempt), { kind: 'unsupported' })
  } })
  const { target } = await w.send()
  assert.deepEqual(await w.client().pause(target, 'p1'), { kind: 'paused', pause: 'p1' })
})
