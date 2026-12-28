// One approved proposal through the installed owners: intake (BO-08), work claims (BO-03), the tracker write (BO-07), closure (BO-09) and Request (BO-15).
// The storage of the tracker, the clock, the accounts, the approval and the sink of notices are simulated. The storage only keeps bytes and knows no rule.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeOwners, type IntakeState, type IntakeStore, type IntakeTicket } from '../../group-tracker/src/submission.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { submitIntake, transferContext, type CreationReadback, type Desk, type Result, type Submission, type Transfer } from '../src/submit.ts'

type State = IntakeState<RepositoryState>
type Bytes = { state: State, count: number, busy: Set<string> }
type Host = { actor: string, stop?: number, lost?: boolean }
const project = 'combat', minute = 60_000
const contact: Submission = { project, actor: 'ann', workKey: 'contact-marker', consumer: 'fighting', needs: ['marker'] }
const sound: Submission = { ...contact, actor: 'ben', consumer: 'audio', needs: ['marker', 'sample event'] }
const change = (revision: string, needs: string[], actor = 'ann'): Submission => ({ ...contact, actor, needs, corrects: { ref: 'T1', command: 'layout', revision } })

function world() {
  const start: Bytes = { state: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } }, count: 0, busy: new Set() }
  const history: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const w = {
    bytes: serialize(start), ms: 1000, blind: false, access: new Map<string, 'publish' | 'history' | 'denied'>([['ann', 'publish'], ['ben', 'publish'], ['cid', 'publish'], ['dee', 'publish']]), grants: new Map([['ann', 1], ['ben', 1], ['cid', 1], ['dee', 1]]),
    canReceive: (holder: string, _ref: string): boolean | null => w.grants.has(holder) && ['publish', 'history'].includes(w.access.get(holder) ?? 'denied'),
    asked: [] as string[], before: new Map<string, () => void>(),
    saved: () => deserialize(w.bytes) as Bytes,
    /** What the tracker knows at the moment of a step. `busy` lists tickets with an attempt or a pull request. */
    now: (saved: Bytes, actor: string) => ({ ms: w.ms, access: w.access.get(actor) ?? 'denied', grant: String(w.grants.get(actor)), idle: (ref: string): boolean | null => !saved.busy.has(ref), next: () => String(++saved.count),
      canReceive: w.canReceive,
      recorded: (command: string, revision: string): boolean | null => w.blind ? null : w.recorded(actor, command, revision) }),
    /** The answer of a Command as its real owner has it now. */
    recorded(actor: string, command: string, revision: string): boolean | null {
      const now = request.read({ transact: (_, decide) => decide(history, actor, w.ms) }, command)
      return typeof now === 'object' && String(now.revision) === revision && !!now.command
    },
    edit(step: (saved: Bytes) => void) { const saved = w.saved(); step(saved); w.bytes = serialize(saved) },
    /** One host. It stops at its save number `stop`: before the save, or after it and before the reply. */
    host({ actor, stop = Infinity, lost = false }: Host) {
      let saves = 0
      function keep<T>(step: (saved: Bytes) => T): T {
        if (saves >= stop) throw new Error('host is gone')
        const saved = w.saved(), result = step(saved), next = serialize(saved)
        if (!next.equals(w.bytes)) {
          if (++saves < stop || lost) w.bytes = next
          if (saves >= stop) throw new Error('host is gone')
        }
        return result
      }
      const store: IntakeStore<RepositoryState> = { transact: (_, decide) => keep(saved => decide(saved.state, w.now(saved, actor))) }
      const leases = { transact: (_: string, decide: Parameters<Parameters<typeof claim>[1]['transact']>[1]) => store.transact(project, ({ claims }, { ms }) => decide(claims, ms)) }
      const owners: IntakeOwners<RepositoryState> = { claim: input => claim(input, leases), commit: commitEffect, close: closeIfCurrent }
      const installed = intakeTracker(store, owners, { id: actor, grant: String(w.grants.get(actor)) }, minute), visit = <A extends unknown[], R>(name: string, step: (...args: A) => R) => (...args: A) => { const act = w.before.get(name); w.before.delete(name); act?.(); return step(...args) }
      const desk: Desk = {
        tracker: { ...installed, create: visit('create', installed.create), extend: visit('extend', installed.extend), owner: visit('owner', installed.owner) },
        grant: name => name === actor ? w.grants.get(actor) : undefined,
        recorded: visit('recorded', async (_: string, { command, revision }: { command: string, revision: string }) => w.recorded(actor, command, revision) === true),
        covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
        async approve({ action }) { w.asked.push(action); return true },
        tell: visit('tell', installed.tell),
      }
      return { desk, shelf: installed.shelf(project), installed, leases, saves: () => saves }
    },
    submit: (input: Submission, stop?: number, lost?: boolean) => submitIntake(input, w.host({ actor: input.actor, stop, lost }).desk),
    /** A worker takes the ticket with an ordinary claim. */
    take(ref: string, holder: string) {
      const got = claim({ repoId: project, workKey: ref, scopes: ['code'], holder, op: ref + ' taken by ' + holder, expectedGeneration: '0', ttlMs: 60 * minute, action: 'acquire' }, w.host({ actor: holder }).leases)
      assert.equal(typeof got, 'object')
    },
    hand(ref: string, holder: string, nextHolder: string) {
      const expectedGeneration = w.saved().state.claims.leases.get(ref)!.generation
      assert.equal(typeof changeHolder({ repoId: project, workKey: ref, scopes: ['code'], holder, nextHolder, op: ref + ' to ' + nextHolder, expectedGeneration, ttlMs: 60 * minute, action: 'transfer' }, w.host({ actor: holder }).leases), 'object')
    },
    merge(ref: string) { w.edit(({ state }) => { state.tickets.get(ref)!.open = false }) },
    /** The person records an answer. A second revision replaces the first one. */
    command(revision: number) {
      const input = { request_id: 'layout', revision, key: 'ask-' + revision, question: 'Which marker?', options: ['soft', 'none'], evidenceHash: 'h' + revision, responder: { user: 'kim' }, blocking: true as const, requiredEffect: { step: 'marker', reason: 'look' } }
      assert.equal(typeof request.open({ transact: (_, decide) => decide(history, 'writer', w.ms) }, input as unknown as Parameters<typeof request.open>[1]), 'object')
    },
    answer(revision: number) { assert.equal(typeof answers.respond({ transact: (_, decide) => decide(history, { kind: 'user', id: 'kim' }) }, { request_id: 'layout', revision, choice: 'soft', key: 'yes-' + revision }), 'object') },
    tickets: () => [...w.saved().state.tickets].map(([ref, { open, needs, consumers, corrects }]) => [ref, open, needs.join('+'), consumers.join('+'), ...(corrects ? [corrects] : [])].join(' ')),
    told: () => [...w.saved().state.notices.values()].map(({ to, ref }) => to + ' ' + ref),
    /** Tickets, request keys and notices. The claims of finished requests differ by how often a host stopped. */
    outcome: () => { const { state: { tickets, keys, notices } } = w.saved(); return { tickets: [...tickets].map(([ref, { revision, generation, ...rest }]) => [ref, rest]), keys, notices } },
  }
  return w
}
type World = ReturnType<typeof world>

test('two callers for one missing result end in one ticket, and the worker who has it hears once', async () => {
  const w = world()
  const both = await Promise.all([w.submit(contact), w.submit(sound)])
  assert.deepEqual([both.map(({ kind }) => kind), w.tickets()], [['created', 'extended'], ['T1 true marker+sample event fighting+audio']])
  // Nobody has the ticket yet. After a claim, the worker hears about the next change.
  assert.deepEqual(w.told(), [])
  w.take('T1', 'cid')
  assert.deepEqual(await w.submit({ ...contact, consumer: 'replay', needs: ['marker', 'time'] }), { kind: 'extended', ref: 'T1', notice: 'sent' })
  assert.deepEqual(await w.submit({ ...contact, consumer: 'replay', needs: ['marker', 'time'] }), { kind: 'already there', ref: 'T1', notice: 'sent' })
  assert.deepEqual([w.told(), w.tickets()], [['cid T1'], ['T1 true marker+sample event+time fighting+audio+replay']])
  // The request keys are free again, and the claim of the worker was not touched.
  const { leases } = w.saved().state.claims
  assert.deepEqual([...leases].filter(([, lease]) => lease.expiresAtMs > w.ms).map(([key, { holder }]) => [key, holder]), [['T1', 'cid']])
})

/** Each case prepares the project and then sends one request. The last part is what the project must show after it. */
const cases: [string, (w: World) => Promise<void>, Submission, string[], string[]][] = [
  ['a new ticket', async () => {}, contact, ['open marker fighting'], []],
  ['an extension', async w => { await w.submit(contact); w.take('T1', 'cid') }, sound, ['open marker+sample event fighting+audio'], ['cid']],
  ['a correction', async w => { await w.submit(contact); w.take('T1', 'cid'); w.merge('T1'); w.command(1); w.answer(1) }, change('1', ['soft marker']), ['done marker fighting', 'open soft marker fighting T1'], ['cid']],
  ['a second correction', async w => { await w.submit(contact); w.take('T1', 'cid'); w.merge('T1'); w.command(1); w.answer(1); await w.submit(change('1', ['soft marker'])); w.command(2); w.answer(2) }, change('2', ['no marker']), ['done marker fighting', 'open soft marker+no marker fighting T1'], ['cid', 'cid']],
]

test('a host that is lost at any save is replaced, and tickets and notices are the same as without the loss', async () => {
  for (const [name, prepare, input, tickets, told] of cases) {
    const whole = world()
    await prepare(whole)
    const first = whole.host({ actor: input.actor })
    await submitIntake(input, first.desk)
    assert.ok(first.saves() >= 3, name)
    assert.deepEqual([whole.tickets().map(line => line.replace(/^\S+ true/, 'open').replace(/^\S+ false/, 'done')), whole.told().map(line => line.split(' ')[0])], [tickets, told], name)
    for (let stop = 1; stop <= first.saves(); stop++) for (const lost of [false, true]) {
      const w = world(), at = [name, stop, lost ? 'after' : 'before'].join(' ')
      await prepare(w)
      const cut = await w.submit(input, stop, lost)
      assert.ok(cut.kind === 'held' || 'ref' in cut, at)
      const next = await w.submit(input)
      assert.ok('ref' in next, at)
      assert.deepEqual(w.outcome(), whole.outcome(), at)
      // A third one changes nothing.
      await w.submit(input)
      assert.deepEqual(w.outcome(), whole.outcome(), at)
    }
  }
})

test('the merge or a new owner comes before the replacement: the same correction, no second one, and the owner of now hears', async () => {
  for (const [name, prepare, input] of cases.slice(1)) {
    const whole = world()
    await prepare(whole)
    const first = whole.host({ actor: input.actor })
    await submitIntake(input, first.desk)
    for (let stop = 1; stop <= first.saves(); stop++) for (const lost of [false, true]) for (const merged of [false, true]) {
      const w = world(), at = [name, stop, lost, merged].join(' ')
      await prepare(w)
      await w.submit(input, stop, lost)
      const already = w.told(), written = String(w.tickets()) === String(whole.tickets()), ref = [...whole.saved().state.tickets.keys()].at(-1)!
      w.hand('T1', 'cid', 'dee')
      if (merged && written) w.merge(ref)
      const next = await w.submit(input), quiet = merged && written && name === 'an extension'
      assert.equal(Object(next).ref, ref, at)
      assert.deepEqual(w.tickets().map(line => line.replace(/ (true|false) /, ' ')), whole.tickets().map(line => line.replace(/ (true|false) /, ' ')), at)
      // One notice for this change. It goes to the first owner if it was already saved. A merged ordinary ticket needs none.
      const mine = already.length === whole.told().length ? already : quiet ? already : [...already, 'dee ' + ref]
      assert.deepEqual(w.told(), mine, at)
    }
  }
})

test('a fresh process recovers a merged correction after a lost extension reply', async t => {
  const phase = process.env.AIUR_INTAKE_PHASE
  if (phase !== 'extend' && phase !== 'resume') {
    function run(stage: string, input?: Buffer) {
      const child = spawnSync(process.execPath, ['--test', '--test-isolation=none', '--test-reporter=tap',
        '--test-name-pattern=^' + t.name + '$', import.meta.filename], {
        env: { AIUR_INTAKE_PHASE: stage }, input, stdio: ['pipe', 'pipe', 'pipe', 'pipe'], timeout: 15_000,
      })
      assert.equal(child.status, 0, String(child.stdout) + child.stderr)
      assert.match(String(child.stdout), /^# pass 1$/m)
      return child.output[3]
    }
    const saved = run('extend')
    assert.ok(saved?.length)
    run('resume', saved)
    return
  }

  const w = world(), [, prepare, input] = cases[3]
  if (phase === 'extend') {
    await prepare(w)
    // The claim and the keyed extension commit. The first host loses the second reply.
    assert.equal((await w.submit(input, 2, true)).kind, 'held')
    assert.equal(w.told().length, 1)
    writeFileSync(3, w.bytes)
    return
  }

  w.bytes = readFileSync(0)
  const ref = [...w.saved().state.tickets.keys()].at(-1)!
  w.merge(ref)
  w.hand('T1', 'cid', 'dee')
  const before = w.saved().state
  assert.deepEqual(before.tickets.get(ref)?.needs, ['soft marker', 'no marker'])
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await w.submit(input), { kind: 'already there', ref, notice: 'sent' })
    assert.deepEqual([w.saved().state.tickets, w.saved().state.keys, w.asked], [before.tickets, before.keys, []])
    assert.deepEqual(w.told(), ['cid ' + ref, 'dee ' + ref])
  }
})

test('the tracker write answers alone, too: a repeat is found, and a failed save is never a success', async () => {
  const w = world(), { installed } = w.host({ actor: 'ann' }), content = { needs: ['marker'], consumer: 'fighting' }, target = (claim = null) => ({ project, ref: 'T1', expectedRevision: revision(), claim }), revision = () => w.saved().state.tickets.get('T1')!.revision
  // The save of the change fails once, and this host goes on.
  let fail = false
  const store: IntakeStore<RepositoryState> = { transact: (_, decide) => { const saved = w.saved(), result = decide(saved.state, w.now(saved, 'ann')); if (fail) throw new Error('disk is full'); w.bytes = serialize(saved); return result } }
  const weak = (after: () => void) => intakeTracker(store, { claim: input => { const got = claim(input, w.host({ actor: 'ann' }).leases); after(); return got }, commit: commitEffect, close: closeIfCurrent }, { id: 'ann', grant: '1' }, minute)
  await assert.rejects(weak(() => { fail = true }).create(project, 'k', content), { message: 'not written' })
  fail = false
  assert.deepEqual([w.tickets(), await installed.resolve(project, 'k')], [[], null])
  assert.deepEqual([await installed.create(project, 'k', content), await installed.create(project, 'k', { ...content, needs: ['other'] })], [{ kind: 'created', ref: 'T1' }, { kind: 'exists', ref: 'T1' }])
  // Access that ends after the claim shows nothing, also not what exists.
  await assert.rejects(weak(() => { w.access.set('ann', 'denied') }).create(project, 'k', content), { message: 'not written' })
  w.access.set('ann', 'publish')
  w.ms += minute
  const first = target()
  assert.equal(await installed.extend(first, 'c', { needs: ['time'], consumer: 'audio' }, 'k2'), 'extended')
  assert.notEqual(revision(), first.expectedRevision)
  const now = revision()
  assert.deepEqual([await installed.extend(first, 'c', { needs: ['time'], consumer: 'audio' }, 'k2'), revision()], ['extended', now])
  w.merge('T1')
  assert.equal(await installed.extend(target(), 'd', content, 'k3'), 'stale')
  assert.deepEqual((await installed.search(project)).tickets, [])
})

test('an owner that changes during the write stops it, and the next try reads the new one', async () => {
  const w = world()
  await w.submit(contact)
  w.take('T1', 'cid')
  w.before.set('extend', () => { w.hand('T1', 'cid', 'dee') })
  assert.deepEqual([await w.submit(sound), w.asked, w.told()], [{ kind: 'extended', ref: 'T1', notice: 'sent' }, ['create', 'extend', 'extend'], ['dee T1']])
  // The owner changes after the write. The notice goes to the one who has the ticket now.
  w.before.set('owner', () => { w.hand('T1', 'dee', 'cid') })
  await w.submit({ ...contact, consumer: 'replay' })
  assert.deepEqual(w.told(), ['dee T1', 'cid T1'])
  // The same holder with a new claim is a new owner, too, and an expired claim is none.
  const target = { project, ref: 'T1', expectedRevision: w.saved().state.tickets.get('T1')!.revision, claim: { holder: 'cid', generation: '1' } }, { installed } = w.host({ actor: 'ann' })
  assert.equal(await installed.extend(target, 'c', { needs: [], consumer: 'x' }, 'k'), 'stale')
  assert.equal(await installed.extend({ ...target, expectedRevision: 'r0', claim: { holder: 'cid', generation: '3' } }, 'c', { needs: [], consumer: 'x' }, 'k'), 'stale')
  assert.deepEqual(await installed.owner(project, 'T1'), { holder: 'cid', generation: '3' })
  w.ms += 61 * minute
  assert.equal(await installed.owner(project, 'T1'), null)
})

test('two lookups that chose different tickets: the first one keeps the request, and the other caller finds it', async () => {
  const w = world(), other = { ...contact, workKey: 'sound', consumer: 'audio', needs: ['sound'] }
  await w.submit(contact)
  await w.submit(other)
  const [first, second] = [...w.saved().state.tickets.keys()], third = { ...contact, workKey: 'shared', consumer: 'replay', needs: ['marker'] }, key = JSON.stringify([project, 'shared'])
  const target = (ref: string) => ({ project, ref, expectedRevision: w.saved().state.tickets.get(ref)!.revision, claim: null })
  const before = w.saved().state.tickets.get(first)
  // Between the lookup and the write of ann, ben brings the same request to the second ticket.
  let done: Promise<unknown> = Promise.resolve()
  w.before.set('extend', () => { done = w.host({ actor: 'ben' }).installed.extend(target(second), 'change of ben', { needs: ['marker'], consumer: 'editor' }, key) })
  assert.deepEqual(await w.submit(third), { kind: 'extended', ref: second })
  assert.equal(await done, 'extended')
  assert.deepEqual([w.saved().state.keys.get(key), w.saved().state.tickets.get(first), w.saved().state.tickets.get(second)!.consumers], [second, before, ['audio', 'editor', 'replay']])
  // The same at the write itself.
  assert.equal(await w.host({ actor: 'ann' }).installed.extend(target(first), 'c', { needs: ['x'], consumer: 'x' }, key), 'stale')
  assert.deepEqual([w.saved().state.keys.get(key), w.saved().state.tickets.get(first)], [second, before])
})

test('a grant that ends or is renewed after the search writes nothing and tells nobody, and the next run finishes once', async () => {
  for (const next of [undefined, 2]) {
    const renew = (w: World) => () => { if (next) w.grants.set('ann', next); else w.grants.delete('ann') }
    for (const step of ['create', 'extend']) {
      const w = world()
      if (step === 'extend') { await w.submit(sound); w.take('T1', 'cid') }
      const { tickets, keys } = w.saved().state
      w.before.set(step, renew(w))
      assert.deepEqual([await w.submit(contact), w.saved().state.tickets, w.saved().state.keys, w.told()], [{ kind: 'denied' }, tickets, keys, []], step)
      w.grants.set('ann', 3)
      assert.deepEqual([(await w.submit(contact)).kind, w.saved().state.tickets.size, w.told()], [step === 'create' ? 'created' : 'extended', 1, step === 'create' ? [] : ['cid T1']], step)
    }
    // The change is saved, and the grant ends before the owner is read for the notice.
    const w = world()
    await w.submit(sound)
    w.take('T1', 'cid')
    w.before.set('owner', renew(w))
    assert.deepEqual([await w.submit(contact), w.told(), w.saved().state.tickets.get('T1')!.consumers], [{ kind: 'denied' }, [], ['audio', 'fighting']])
    w.grants.set('ann', 3)
    for (let run = 0; run < 2; run++) assert.deepEqual([await w.submit(contact), w.told()], [{ kind: 'already there', ref: 'T1', notice: 'sent' }, ['cid T1']])
  }
})

test('an owner that changes while the notice is on its way is not told, and the next run tells the new one once', async () => {
  const w = world()
  await w.submit(sound)
  w.take('T1', 'cid')
  w.before.set('tell', () => { w.hand('T1', 'cid', 'dee') })
  assert.deepEqual([await w.submit(contact), w.told()], [{ kind: 'extended', ref: 'T1', notice: 'sent' }, ['dee T1']])
  assert.deepEqual([await w.submit(contact), w.told()], [{ kind: 'already there', ref: 'T1', notice: 'sent' }, ['dee T1']])
  // An owner that changes each time gets nothing in this run.
  const often = world(), { desk } = often.host({ actor: 'ann' })
  await often.submit(sound)
  often.take('T1', 'cid')
  assert.deepEqual([await submitIntake(contact, { ...desk, tell: async () => 'stale' }), often.told()], [{ kind: 'extended', ref: 'T1', notice: 'not confirmed' }, []])
})

test('the sink of notices refuses a sender without its grant and an owner whose claim ran out', async () => {
  for (const next of [undefined, 2]) {
    const w = world()
    await w.submit(sound)
    w.take('T1', 'cid')
    w.before.set('tell', () => { if (next) w.grants.set('ann', next); else w.grants.delete('ann') })
    assert.deepEqual([await w.submit(contact), w.told()], [{ kind: 'denied' }, []])
    w.grants.set('ann', 3)
    for (let run = 0; run < 2; run++) assert.deepEqual([(await w.submit(contact)).kind, w.told()], ['already there', ['cid T1']])
  }
  const w = world(), { installed } = w.host({ actor: 'ann' }), message = { project, key: 'k', to: 'cid', generation: '1', owned: 'T1', ref: 'T1' }
  await w.submit(sound)
  w.take('T1', 'cid')
  // A read right is not enough, and holder and generation must both be the ones of now.
  w.access.set('ann', 'history')
  await assert.rejects(installed.tell(message), { message: 'not available' })
  w.access.set('ann', 'publish')
  assert.deepEqual([await installed.tell({ ...message, generation: '2' }), await installed.tell({ ...message, to: 'dee' }), w.told()], ['stale', 'stale', []])
  w.before.set('tell', () => { w.ms += 61 * minute })
  assert.deepEqual([await w.submit(contact), w.told()], [{ kind: 'extended', ref: 'T1' }, []])
  assert.equal(await installed.tell(message), 'stale')
})

test('a live claim alone cannot authorize a notice to a revoked or unknown recipient', async () => {
  for (const access of [false, null]) {
    const w = world()
    await w.submit(contact)
    w.take('T1', 'cid')
    const allowed = w.canReceive
    w.before.set('tell', () => {
      if (access === false) w.grants.delete('cid')
      else w.canReceive = () => null
    })
    assert.deepEqual(await w.submit(sound), { kind: 'extended', ref: 'T1', notice: 'not confirmed' })
    assert.deepEqual(w.told(), [])
    w.canReceive = allowed
    w.grants.set('cid', 2)
    for (let i = 0; i < 2; i++) assert.deepEqual(await w.submit(sound), { kind: 'already there', ref: 'T1', notice: 'sent' })
    assert.deepEqual(w.told(), ['cid T1'])
  }
})

test('a request that another caller left behind waits for the end of its claim', async () => {
  const w = world()
  await w.submit(contact, 2)
  const waiting = await w.submit({ ...contact, actor: 'ben' })
  assert.deepEqual([waiting, w.tickets()], [{ kind: 'held', key: '["combat","contact-marker"]', why: 'another request is running' }, []])
  w.ms += minute
  assert.deepEqual([(await w.submit({ ...contact, actor: 'ben' })).kind, (await w.submit(contact)).kind, w.tickets().length], ['created', 'already there', 1])
  // The same is true for an extension.
  await w.submit({ ...contact, consumer: 'audio' }, 2)
  assert.equal(Object(await w.submit({ ...contact, actor: 'ben', consumer: 'replay' })).why, 'another request is running')
})

test('only the last recorded answer of a Command makes work, and what was made for an older one is still found', async () => {
  const w = world()
  await w.submit(contact)
  w.merge('T1')
  const held = { kind: 'held', key: '["combat","correction","T1","layout","1"]', why: 'command is not current' }
  assert.deepEqual(await w.submit(change('1', ['soft marker'])), held)
  w.command(1)
  assert.deepEqual(await w.submit(change('1', ['soft marker'])), held)
  w.answer(1)
  // The answer is replaced after the approval and before the write.
  const late = world()
  await late.submit(contact); late.merge('T1'); late.command(1); late.answer(1)
  late.before.set('recorded', () => { late.before.set('recorded', () => { late.command(2) }) })
  assert.deepEqual([await late.submit(change('1', ['soft marker'])), late.tickets().length], [held, 1])
  assert.equal((await w.submit(change('1', ['soft marker']))).kind, 'created')
  w.command(2)
  assert.equal(Object(await w.submit(change('2', ['no marker']))).why, 'command is not current')
  const second = [...w.saved().state.tickets.keys()][1]
  assert.deepEqual(await w.submit(change('1', ['soft marker'])), { kind: 'already there', ref: second })
  const { desk } = w.host({ actor: 'ann' })
  w.answer(2)
  assert.equal(Object(await submitIntake(change('2', ['no marker']), { ...desk, recorded: undefined })).why, 'command is not current')
  assert.deepEqual([w.tickets(), w.asked], [['T1 false marker fighting', second + ' true soft marker fighting T1'], ['create', 'create']])
})

test('a Command or an original that changes at the write itself saves no correction', async () => {
  const ready = async () => { const w = world(); await w.submit(contact); w.merge('T1'); w.command(1); w.answer(1); return w }
  const original = (w: World, step: (ticket: IntakeTicket) => void) => w.edit(({ state }) => { step(state.tickets.get('T1')!) }), why = async (w: World, revision = '1') => Object(await w.submit(change(revision, [revision + ' marker']))).why
  const late: [string, string, (w: World) => void][] = [
    ['another answer', 'command is not current', w => { w.command(2) }], ['a reopened original', 'original is not done', w => { original(w, ticket => { ticket.open = true }) }],
    ['the owner of the Command cannot say', 'too many changes', w => { w.blind = true }]]
  for (const [name, answer, step] of late) for (const kind of ['create', 'extend']) {
    const w = await ready()
    if (kind === 'extend') { await w.submit(change('1', ['1 marker'])); w.command(2); w.answer(2) }
    const { tickets, keys } = w.saved().state, revision = kind === 'extend' ? '2' : '1'
    w.before.set(kind, () => { if (name === 'another answer') w.command(Number(revision) + 1); else step(w) })
    assert.equal(await why(w, revision), answer, name + ' ' + kind)
    assert.deepEqual([[...w.saved().state.tickets.keys()], w.saved().state.keys], [[...tickets.keys()], keys], name + ' ' + kind)
  }
  // The original was reopened and merged again. It is looked at once more, and then the correction is right.
  const again = await ready()
  again.before.set('create', () => { original(again, ticket => { ticket.revision = 'r99' }) })
  assert.deepEqual([(await again.submit(change('1', ['1 marker']))).kind, again.asked], ['created', ['create', 'create', 'create']])
  // A duplicate that was closed is no finished original.
  const moved = await duplicates()
  assert.equal((await moved.move()).result, 'closed')
  const content = { needs: [], consumer: 'x', corrects: { ref: 'T1', command: 'layout', revision: '1', done: moved.source().revision } }
  moved.w.command(1); moved.w.answer(1)
  assert.deepEqual(await moved.w.host({ actor: 'ann' }).installed.create(project, 'k', content), { kind: 'stale' })
})

test('a tracker that cannot prove one creation, or a caller without access, writes nothing', async () => {
  const w = world(), { desk } = w.host({ actor: 'ann' }), empty = w.bytes.toString('hex')
  assert.equal(Object(await submitIntake(contact, { ...desk, tracker: { ...desk.tracker, create: undefined } })).why, 'no safe create')
  for (const access of ['history', 'denied'] as const) {
    w.access.set('ann', access)
    assert.equal(Object(await w.submit(contact)).why, 'outcome unknown')
    assert.deepEqual(w.tickets(), [])
  }
  w.grants.delete('ann')
  w.access.set('ann', 'publish')
  w.ms += minute
  const before = w.bytes.toString('hex')
  assert.deepEqual([await w.submit(contact), w.bytes.toString('hex') === before], [{ kind: 'denied' }, true])
  assert.equal(before, empty)
  // A caller that can only read cannot keep others away from a request.
  const other = world()
  other.access.set('ben', 'history')
  await other.submit({ ...contact, actor: 'ben' })
  assert.equal((await other.submit(contact)).kind, 'created')
  assert.equal((await other.host({ actor: 'ben' }).installed.search(project)).tickets.length, 1)
  // An open original needs no correction, and an owner that nobody can name is no silence.
  other.command(1); other.answer(1)
  assert.equal(Object(await other.submit(change('1', ['soft marker']))).why, 'original is not done')
  const { desk: blind } = other.host({ actor: 'ann' })
  assert.deepEqual(await submitIntake({ ...contact, consumer: 'audio' }, { ...blind, tracker: { ...blind.tracker, owner: async () => 'unknown' } }), { kind: 'extended', ref: 'T1', notice: 'not confirmed' })
  // A missing ticket and a missing right give the same answer.
  other.access.set('ben', 'denied')
  await assert.rejects(other.host({ actor: 'ben' }).installed.owner(project, 'T1'), { message: 'not available' })
  await assert.rejects(w.host({ actor: 'ann' }).installed.owner(project, 'T1'), { message: 'not available' })
})

const closing = JSON.stringify(['intake request', 'close T1'])

/** T1 is a confirmed duplicate of T2. */
async function duplicates() {
  const w = world()
  await w.submit(contact)
  await w.submit({ ...contact, workKey: 'hit-marker', consumer: 'animation', needs: ['hit'] })
  const ticket = (ref: string, step: (ticket: IntakeTicket) => void) => w.edit(({ state }) => { step(state.tickets.get(ref)!) })
  ticket('T1', one => { one.rows = [{ key: 'decision', text: 'Use the clip marker' }, { key: 'blocks', text: 'T5' }] })
  const second = [...w.saved().state.tickets.keys()][1]
  // The transfer is approved once, before its first run. Later runs use the same approval.
  let record: Transfer | undefined
  const approval = () => record ??= { source: { ref: 'T1', revision: w.saved().state.tickets.get('T1')!.revision }, survivor: { ref: second, revision: w.saved().state.tickets.get(second)!.revision, claim: null } }
  return { w, ticket, second, approval, source: () => w.saved().state.tickets.get('T1')!, survivor: () => w.saved().state.tickets.get(second)!, move: (stop?: number, lost?: boolean) => { const host = w.host({ actor: 'ann', stop, lost }); return transferContext(approval(), host.shelf).then(result => ({ result, saves: host.saves() })) } }
}

test('a transfer that stops at any save keeps the duplicate open until the survivor has its context', async () => {
  const whole = await duplicates(), { result, saves } = await whole.move()
  assert.deepEqual([result, whole.source().open, whole.survivor().rows.map(({ key }) => key)], ['closed', false, ['decision', 'blocks']])
  // What the source needed, who waits for it and its request go on in the survivor.
  assert.deepEqual([whole.survivor().needs, whole.survivor().consumers], [['hit', 'marker'], ['animation', 'fighting']])
  assert.deepEqual(await whole.w.submit(contact), { kind: 'already there', ref: whole.second })
  assert.deepEqual([whole.w.saved().state.tickets.size, await whole.w.host({ actor: 'ann' }).installed.finished(project, 'T1')], [2, null])
  whole.w.merge(whole.second)
  assert.deepEqual(await whole.w.submit(contact), { kind: 'already there', ref: whole.second })
  // The closure is the one of BO-09. It is an end without a delivery, and it names what took over.
  const { intent } = whole.source().closed!
  assert.deepEqual([intent.proof.kind, JSON.parse(intent.proof.id).slice(0, 4)], ['cancelled', ['context moved', 'T1', intent.revision, whole.second]])
  for (let stop = 1; stop <= saves; stop++) for (const lost of [false, true]) {
    const one = await duplicates(), at = stop + (lost ? ' after' : ' before')
    assert.equal((await one.move(stop, lost)).result, 'interrupted', at)
    if (!one.source().open) assert.deepEqual([one.survivor().rows.length, one.survivor().needs], [2, ['hit', 'marker']], at)
    assert.equal((await one.move()).result, 'closed', at)
    assert.deepEqual([one.source().open, one.survivor().rows], [false, whole.survivor().rows], at)
  }
})

test('a transfer follows only its approval: another change of a ticket, or another owner of the survivor, stops it', async () => {
  type Pair = Awaited<ReturnType<typeof duplicates>>
  const steps: [string, (one: Pair) => unknown][] = [
    ['source changed', one => one.w.submit({ ...contact, consumer: 'late' })], ['survivor changed', one => one.w.submit({ ...contact, workKey: 'hit-marker', consumer: 'late', needs: ['hit'] })],
    ['survivor changed', one => one.w.take(one.second, 'cid')]]
  // Before the first copy, and after each save of the transfer.
  const { saves } = await (await duplicates()).move()
  for (const [answer, step] of steps) for (let stop = 0; stop < saves; stop++) {
    const one = await duplicates()
    one.approval()
    if (stop) await one.move(stop, true)
    if (!one.source().open) continue
    const rows = one.survivor().rows.length
    one.w.ms += minute
    await step(one)
    assert.deepEqual([(await one.move()).result, one.source().open, one.survivor().rows.length], [answer, true, rows], answer + ' ' + stop)
  }
  // The copies of another approved transfer are a change, too. A row that the source does not have is not copied.
  const one = await duplicates(), { shelf } = one.w.host({ actor: 'ann' }), approved = one.approval(), row = { kind: 'context', key: 'blocks', text: 'T5' } as const
  assert.equal(await shelf.copy(approved, { ...row, text: 'T6' }), 'source changed')
  for (const late of [{ revision: 'r99' }, { open: false }]) {
    const old = await duplicates(), before = old.approval()
    old.ticket('T1', ticket => { Object.assign(ticket, late) })
    assert.deepEqual([await old.w.host({ actor: 'ann' }).shelf.copy(before, row), old.survivor().rows], ['source changed', []])
  }
  const other: Transfer = { ...approved, survivor: { ...approved.survivor, claim: null }, source: { ref: one.second, revision: one.survivor().revision } }
  assert.equal(await shelf.copy({ ...other, survivor: { ref: 'T1', revision: one.source().revision, claim: null } }, { kind: 'need', text: 'hit' }), 'saved')
  assert.deepEqual([(await one.move()).result, one.source().open, one.survivor().rows], ['source changed', true, []])
  assert.equal(await shelf.copy({ source: { ref: one.second, revision: one.survivor().revision }, survivor: { ref: 'T1', revision: 'r0', claim: null } }, { kind: 'consumer', text: 'animation' }), 'survivor changed')
})

test('a ticket cannot take over from itself, and a closed source is a finished transfer only for its own survivor', async () => {
  const self = await duplicates(), { shelf } = self.w.host({ actor: 'ann' }), { source } = self.approval()
  await assert.rejects(shelf.close({ source, survivor: { ...source, claim: null } }), { message: 'same ticket' })
  assert.equal(self.source().open, true)
  const merged = await duplicates()
  merged.approval()
  merged.w.merge('T1')
  assert.deepEqual([(await merged.move()).result, merged.survivor().rows], ['closed for another reason', []])
  // The context went to a third ticket.
  const elsewhere = await duplicates()
  await elsewhere.w.submit({ ...contact, workKey: 'third', consumer: 'editor', needs: ['third'] })
  const third = [...elsewhere.w.saved().state.tickets.keys()][2], host = elsewhere.w.host({ actor: 'ann' }), approved = elsewhere.approval()
  assert.equal(await transferContext({ ...approved, survivor: { ref: third, revision: elsewhere.w.saved().state.tickets.get(third)!.revision, claim: null } }, host.shelf), 'closed')
  assert.deepEqual([(await elsewhere.move()).result, elsewhere.survivor().rows, elsewhere.source().closed!.survivor], ['closed for another reason', [], third])
})

test('free text that looks like a need, a consumer or a link does not stand for the real one', async () => {
  const one = await duplicates(), fake = [['need marker', 'marker'], ['consumer fighting', 'fighting'], ['corrects', 'T0'], ['marker', 'marker']].map(([key, text]) => ({ key, text }))
  one.ticket('T1', ticket => { ticket.corrects = 'T0' })
  one.ticket(one.second, ticket => { ticket.rows = fake })
  assert.equal((await one.move()).result, 'closed')
  assert.deepEqual([one.survivor().needs, one.survivor().consumers, one.survivor().corrects, one.survivor().rows.length], [['hit', 'marker'], ['animation', 'fighting'], 'T0', 6])
  // In the source, such a text stays a text.
  const other = await duplicates()
  other.ticket('T1', ticket => { ticket.rows = [{ key: 'need magic', text: 'magic' }, { key: 'corrects', text: 'T0' }] })
  assert.equal((await other.move()).result, 'closed')
  assert.deepEqual([other.survivor().needs, other.survivor().corrects, other.survivor().rows.length], [['hit', 'marker'], undefined, 2])
})

test('every copy rechecks the source even after an earlier row was saved', async () => {
  type Pair = Awaited<ReturnType<typeof duplicates>>
  const changes: [string, (one: Pair) => void][] = [
    ['source is owned', one => one.w.take('T1', 'cid')],
    ['source is owned', one => one.w.edit(({ busy }) => { busy.add('T1') })],
    ['source changed', one => one.ticket('T1', ticket => { ticket.held = true })],
  ]
  for (const [expected, changeSource] of changes) for (const partial of [false, true]) {
    const one = await duplicates(), approved = one.approval(), { shelf } = one.w.host({ actor: 'ann' })
    const { rows } = await shelf.read('T1')
    if (partial) assert.equal(await shelf.copy(approved, rows[0]), 'saved')
    const before = one.survivor()
    changeSource(one)
    assert.equal(await shelf.copy(approved, rows[1]), expected)
    assert.deepEqual([(await one.move()).result, one.source().open, one.survivor()], [expected, true, before])
  }
})

test('a duplicate stays open when somebody works on it, when it is held, or when a ticket changed', async () => {
  const owned = await duplicates()
  owned.w.take('T1', 'cid')
  assert.deepEqual([(await owned.move()).result, owned.source().open], ['source is owned', true])
  // Also the own claim of this caller stands for work. It is not used for the closure and not released.
  const own = await duplicates()
  own.w.take('T1', 'ann')
  const lease = own.w.saved().state.claims.leases.get('T1')
  assert.deepEqual([(await own.move()).result, own.source().open, own.w.saved().state.claims.leases.get('T1')], ['source is owned', true, lease])
  // The claim ran out, but its attempt or a pull request is still there.
  own.w.edit(({ busy }) => { busy.add('T1') })
  own.w.ms += 61 * minute
  assert.deepEqual([(await own.move()).result, own.source().open], ['source is owned', true])
  own.w.edit(({ busy }) => { busy.clear() })
  assert.equal((await own.move()).result, 'closed')
  // A correction keeps its link. Two corrections of different work are not duplicates.
  const linked = await duplicates()
  linked.ticket('T1', one => { one.corrects = 'T0' })
  assert.deepEqual([(await linked.move()).result, linked.survivor().corrects], ['closed', 'T0'])
  const crossed = await duplicates()
  crossed.ticket('T1', one => { one.corrects = 'T0' })
  crossed.ticket(crossed.second, one => { one.corrects = 'T9' })
  const beforeLink = crossed.survivor()
  assert.deepEqual([(await crossed.move()).result, crossed.source().open, crossed.survivor()], ['conflict', true, beforeLink])
  const held = await duplicates()
  held.ticket('T1', one => { one.held = true })
  assert.deepEqual([(await held.move()).result, held.source().open], ['source changed', true])
  const steps: [string, (one: Awaited<ReturnType<typeof duplicates>>) => void][] = [
    ['source changed', one => one.ticket('T1', ticket => { ticket.revision = 'r99' })], ['source changed', one => one.ticket('T1', ticket => { ticket.open = false })],
    ['survivor changed', one => one.ticket(one.second, ticket => { ticket.revision = 'r99' })], ['survivor changed', one => one.ticket(one.second, ticket => { ticket.open = false })],
    ['survivor changed', one => one.ticket(one.second, ticket => { ticket.rows = [] })], ['survivor changed', one => one.ticket(one.second, ticket => { ticket.needs = ['hit'] })],
    ['source is owned', one => one.w.take('T1', 'cid')], ['source is owned', one => one.w.take('T1', 'ann')], ['source is owned', one => one.w.edit(({ busy }) => { busy.add('T1') })]]
  for (const [answer, step] of steps) for (const during of [false, true]) {
    const one = await duplicates(), host = one.w.host({ actor: 'ann' })
    for (const row of (await host.shelf.read('T1')).rows) assert.equal(await host.shelf.copy(one.approval(), row), 'saved')
    // Before the close, or after its first check and before the change is saved.
    const store: IntakeStore<RepositoryState> = { transact: (_, decide) => { const saved = one.w.saved(), result = decide(saved.state, one.w.now(saved, 'ann')); one.w.bytes = serialize(saved); return result } }
    const slow: IntakeOwners<RepositoryState> = { claim: input => claim(input, host.leases), commit: commitEffect, close: (intent, tracker) => { if (during) step(one); return closeIfCurrent(intent, tracker) } }
    if (!during) step(one)
    const open = one.source().open
    assert.equal(await intakeTracker(store, slow, { id: 'ann', grant: '1' }, minute).shelf(project).close(one.approval()), answer)
    assert.deepEqual([one.source().closed, during || one.source().open === open], [undefined, true])
  }
  // The closure was saved and its answer was lost, or another caller took the claim before it.
  for (const [closed, answer] of [[true, 'not closed'], [false, 'not closed']] as const) {
    const one = await duplicates(), host = one.w.host({ actor: 'ann' })
    for (const row of (await host.shelf.read('T1')).rows) assert.equal(await host.shelf.copy(one.approval(), row), 'saved')
    const steal = () => one.w.edit(({ state }) => { const lease = state.claims.leases.get(closing)!; lease.holder = 'cid'; lease.generation = '9' })
    const store: IntakeStore<RepositoryState> = { transact: (_, decide) => { const saved = one.w.saved(), result = decide(saved.state, one.w.now(saved, 'ann')); one.w.bytes = serialize(saved); return result } }
    const odd: IntakeOwners<RepositoryState> = { claim: input => claim(input, host.leases), commit: commitEffect, close: (intent, tracker) => { if (closed) { closeIfCurrent(intent, tracker); return { status: 'uncertain' } } steal(); return closeIfCurrent(intent, tracker) } }
    const shelf = intakeTracker(store, odd, { id: 'ann', grant: '1' }, minute).shelf(project)
    await assert.rejects(shelf.close(one.approval()), { message: answer })
    assert.equal(one.source().open, !closed)
  }
  // An owner of attempts that cannot answer is no answer.
  const blind = await duplicates(), { shelf: real } = blind.w.host({ actor: 'ann' })
  const rows = (await real.read('T1')).rows, beforeCopy = blind.survivor()
  const unsure: IntakeStore<RepositoryState> = { transact: (_, decide) => { const saved = blind.w.saved(), result = decide(saved.state, { ...blind.w.now(saved, 'ann'), idle: () => null }); blind.w.bytes = serialize(saved); return result } }
  const cautious = intakeTracker(unsure, { claim: input => claim(input, blind.w.host({ actor: 'ann' }).leases), commit: commitEffect, close: closeIfCurrent }, { id: 'ann', grant: '1' }, minute)
  assert.deepEqual([await cautious.shelf(project).copy(blind.approval(), rows[0]), blind.survivor()], ['source is owned', beforeCopy])
  for (const row of rows) assert.equal(await real.copy(blind.approval(), row), 'saved')
  assert.deepEqual([await cautious.shelf(project).close(blind.approval()), blind.source().open], ['source is owned', true])
  // Another text under the same key is for a person.
  const other = await duplicates()
  other.ticket(other.second, one => { one.rows = [{ key: 'decision', text: 'Use the sound' }] })
  const beforeDecision = other.survivor()
  assert.deepEqual([(await other.move()).result, other.source().open, other.survivor()], ['conflict', true, beforeDecision])
})

// The installed tracker protects the operation key. The simulated provider publishes the body later.
function provider() {
  const w = world(), calls: string[] = [], reads: string[] = []
  const created: CreationReadback[] = []
  const provider = {
    w, calls, reads, created,
    afterCreate(_request: CreationReadback) {},
    inspect: async (receipt: CreationReadback): Promise<CreationReadback | null> => receipt,
    host(actor: string) {
      const { desk, installed } = w.host({ actor })
      desk.tracker.create = async (project, key, content) => {
        calls.push(key)
        const answer = await installed.create(project, key, content)
        if (answer.kind === 'created') {
          const body = 'Requested by ' + content.consumer + '\n' + content.needs.join('\n')
          const record = { project, key, ref: answer.ref, revision: 'body-1', complete: true,
            approved: { content: structuredClone(content), body }, body }
          created.push(record)
          provider.afterCreate(record)
        }
        return answer
      }
      desk.tracker.readCreation = async (project, key, ref) => {
        reads.push(ref)
        const receipt = created.find(row => row.project === project && row.key === key && row.ref === ref)
        return receipt ? provider.inspect(structuredClone(receipt)) : null
      }
      return desk
    },
    send(actor: string, input = contact) {
      return submitIntake({ ...input, actor }, provider.host(actor))
    },
  }
  return provider
}

const incidentKey = JSON.stringify([project, contact.workKey])
const unresolved = { kind: 'held', key: incidentKey, why: 'outcome unknown' }

test('OPS-12: another caller reads the same accepted ticket until the approved body is visible', async () => {
  const p = provider()
  p.afterCreate = row => { row.body = 'Requested by fighting\nother incident' }
  let other: Result | undefined
  p.inspect = async row => {
    p.inspect = async current => current
    other = await p.send('ben')
    return row
  }
  assert.deepEqual(await p.send('ann'), unresolved)
  assert.deepEqual(other, unresolved)
  assert.deepEqual(p.w.asked, ['create'])
  assert.deepEqual(p.w.told(), [])
  const [accepted] = p.created
  accepted.body = accepted.approved.body
  accepted.revision = 'body-2'
  assert.deepEqual(await p.send('ben'), { kind: 'already there', ref: 'T1' })
  assert.deepEqual([p.calls, p.reads], [[incidentKey], ['T1', 'T1', 'T1']])
  assert.deepEqual(p.w.tickets(), ['T1 true marker fighting'])
})

test('OPS-12: only a complete read of the approved request survives a lost reply', async () => {
  const p = provider()
  p.afterCreate = () => { throw Error('reply lost after ticket creation') }
  p.inspect = async () => null
  assert.deepEqual(await p.send('ann'), unresolved)
  const [original] = p.created
  const altered = { ...original.approved.content, consumer: 'other' }
  for (const changed of [{ project: 'other' }, { key: 'different' }, { ref: 'T2' }, { revision: ' ' },
    { complete: false }, { approved: { ...original.approved, content: altered } },
    { body: original.body + '\nunapproved paragraph' }, { body: '' }]) {
    p.inspect = async row => ({ ...row, ...changed })
    assert.deepEqual(await p.send('ben'), unresolved)
  }
  p.inspect = async () => { throw Error('unavailable') }
  assert.deepEqual(await p.send('ben'), unresolved)
  p.inspect = async row => row
  assert.deepEqual(await p.send('ben', sound), unresolved)
  assert.deepEqual(await p.send('ben'), { kind: 'already there', ref: 'T1' })
  assert.deepEqual([p.calls, p.w.asked, p.w.told()], [[incidentKey], ['create'], []])
})

test('OPS-12: no unverified fallback on lost capability, changed grant or another target', async () => {
  const p = provider()
  for (const change of [{ resolve: undefined }, { readCreation: null }, { readCreation: undefined }]) {
    const desk = p.host('ann')
    Object.assign(desk.tracker, change)
    assert.deepEqual(await submitIntake(contact, desk), { ...unresolved, why: 'no safe create' })
  }
  assert.deepEqual(p.calls, [])
  p.inspect = async row => { p.w.grants.set('ann', 2); return row }
  assert.deepEqual(await p.send('ann'), { kind: 'denied' })
  assert.deepEqual(p.calls, [incidentKey])
  const wrong = provider(), host = wrong.host('ann')
  const original = host.tracker.create!
  host.tracker.create = async (...args) => { await original(...args); return { kind: 'created', ref: 'T2' } }
  assert.deepEqual(await submitIntake(contact, host), unresolved)
  assert.deepEqual(wrong.reads, [])
  assert.deepEqual(wrong.calls, [incidentKey])
})

test('OPS-12: a correction waits for its own original and Command before telling the owner', async () => {
  const p = provider(), w = p.w
  assert.deepEqual(await p.send('ann'), { kind: 'created', ref: 'T1' })
  w.take('T1', 'cid')
  w.merge('T1')
  w.command(1)
  w.answer(1)
  const input = change('1', ['corrected incident'])
  p.inspect = async row => {
    row.approved.content.corrects!.revision = 'stale'
    return row
  }
  const key = JSON.stringify([project, 'correction', 'T1', 'layout', '1'])
  assert.deepEqual(await p.send('ann', input), { ...unresolved, key })
  assert.deepEqual(w.told(), [])
  p.inspect = async row => { w.command(2); return row }
  assert.deepEqual(await p.send('ben', input), { ...unresolved, key, why: 'command is not current' })
  assert.deepEqual([p.calls, w.told()], [[incidentKey, key], []])
})

test('OPS-12 bounded: both reply outcomes and every pair of body reads recover through the same reference', async () => {
  const pages = ['missing', 'partial', 'mismatch', 'match'] as const
  let checked = 0
  for (const lost of [true, false]) for (const first of pages) for (const next of pages) {
    const p = provider()
    if (lost) p.afterCreate = () => { throw Error('reply lost') }
    const reads = [first, next, 'match']
    p.inspect = async row => {
      switch (reads.shift()) {
        case 'missing': return null
        case 'partial': return { ...row, complete: false }
        case 'mismatch': return { ...row, body: 'another incident' }
        case 'match': return row
        default: throw Error('extra read')
      }
    }
    const existing = { kind: 'already there', ref: 'T1' }
    const answer = lost ? existing : { kind: 'created', ref: 'T1' }
    assert.deepEqual(await p.send('ann'), first === 'match' ? answer : unresolved)
    assert.deepEqual(await p.send('ben'), next === 'match' ? existing : unresolved)
    assert.deepEqual(await p.send('ben'), existing)
    assert.deepEqual([p.calls, p.reads, p.created.length], [[incidentKey], ['T1', 'T1', 'T1'], 1])
    checked++
  }
  assert.equal(checked, 32)
})

test('OPS-12: an acknowledged ticket appearing during the search cannot be extended in place of confirmation', async () => {
  const p = provider(), host = p.host('ben')
  p.afterCreate = row => { row.body = 'wrong content' }
  const search = host.tracker.search
  host.tracker.search = async scope => {
    host.tracker.search = search
    await p.send('ann')
    return search(scope)
  }
  assert.deepEqual(await submitIntake(sound, host), unresolved)
  assert.deepEqual([p.calls, p.w.asked, p.w.tickets()], [[incidentKey], ['create'], ['T1 true marker fighting']])
})

test('OPS-12: a destination key arriving during final validation prevents a second create call', async () => {
  const p = provider(), host = p.host('ben')
  const search = host.tracker.search
  let pages = 0
  host.tracker.search = async scope => {
    const page = await search(scope)
    if (++pages === 2) await p.send('ann')
    return page
  }
  assert.deepEqual(await submitIntake({ ...contact, actor: 'ben' }, host), { kind: 'already there', ref: 'T1' })
  assert.deepEqual([p.calls, p.created.length], [[incidentKey], 1])
})

test('OPS-12: a completed ticket alone cannot verify the missing body of an earlier submission', async () => {
  const p = provider()
  p.inspect = async () => null
  assert.deepEqual(await p.send('ann'), unresolved)
  p.w.merge('T1')
  assert.deepEqual(await p.send('ben'), unresolved)
  p.inspect = async row => row
  assert.deepEqual(await p.send('ben'), { kind: 'already there', ref: 'T1' })
  assert.deepEqual([p.calls, p.reads], [[incidentKey], ['T1', 'T1', 'T1']])
})
