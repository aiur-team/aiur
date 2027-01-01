// Real: the records and findRepeat of Intake, acceptance and repair of Tickets, commitQueue and raiseRepair.
// Simulated: the host's SQLite transaction with its rows for intent, priority and reserved repairs, logins, clock, revisions, ticket T,
// the person who compares two reports, the observed failures and the live checks. No live queue, tracker or service is used.
// A restart closes and opens the host's file. The editor's request and the proof that the person compared stay in memory, as with a client that lives on.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { recordOutcomes, releaseOutcome, type Ledger, type OutcomeStore } from '../../group-intake/src/outcomes.ts'
import { findRepeat, type Repeat } from '../../group-intake/src/repeat.ts'
import { acceptance, type Earned, type Evidence, type PromiseSet } from '../../group-tickets/src/acceptance.ts'
import { repair, type CurrentChecks, type Failure, type RepairHistory } from '../../group-tickets/src/repair.ts'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from '../src/commit.ts'
import { raiseRepair, type RaiseWriter } from '../src/raise.ts'

type Raise = Parameters<Parameters<RaiseWriter['transact']>[1]>[0]
type Edit = Parameters<Parameters<QueueWriter['transact']>[1]>[0]
type Head = NonNullable<ReturnType<Edit['read']>>
type Row = { project: string, work: string, generation: string, decision: string, setter: string }
type Intake = Parameters<Parameters<OutcomeStore['transact']>[1]>[1]
/** How the host decides that an edit was about D. Only `intent` is right. `late` saves the intent in a second transaction. */
type Rule = 'intent' | 'displaced counts' | 'displaced never counts' | 'late'

const ticket = { scope: 'P', ref: 'T', generation: '1' }, step = { ...ticket, outcome: 'O1', version: 1, workKey: 'D' }
const desktop = { target: 'prod', cohort: 'desktop' }, phone = { target: 'prod', cohort: 'phone' }, check = 'open saved work'
const end = { kind: 'live', branch: 'main', ...desktop, check } as const
const links: PromiseSet = { ...ticket, version: 'links', complete: true, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end, agreedMs: 1 }] }
const nothing: CurrentChecks = { evidence: [], elsewhere: [], runs: [] }
const facts = (place: typeof desktop, at: number): Evidence['facts'] => ({ kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] },
  serving: { target: 'prod', build: 'b' + at, changes: ['c'], at }, exposure: { ...place, enabled: true, at },
  use: { ...place, check, passed: true, independent: true, receipt: place.cohort + at, build: 'b' + at, at } })
const failed = (at: number, failedMs: number): Failure => ({ ...step, ...phone, source: 'probe', receipt: 'failure ' + failedMs, at, failedMs })
const name = (...parts: string[]) => JSON.stringify(parts)

/** One project with A, B, D, C in this order. D was fixed once, and its check passed on a desktop at 20. */
function host(t: TestContext, rule: Rule = 'intent') {
  const root = mkdtempSync(join(tmpdir(), 'repeat-')), path = join(root, 'queue.db')
  let db = new DatabaseSync(path), ms = 10, historyReads = 0, writesLeft = Infinity, compared: Pick<Earned, 'ref' | 'generation' | 'at' | 'observedMs'>
  const sent = new Map<string, QueueCommit>()
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE state(id TEXT PRIMARY KEY, data BLOB NOT NULL)')
  const get = <T,>(id: string): T | undefined => {
    if (id === 'history') historyReads++
    const row = db.prepare('SELECT data FROM state WHERE id=?').get(id)
    return row && deserialize(row.data as Uint8Array)
  }
  /** Every write of the host goes through here, so a crash can follow each one. */
  const store = (sql: string, ...values: (string | Uint8Array)[]) => {
    db.prepare(sql).run(...values)
    if (--writesLeft === 0) throw Error('host stopped')
  }
  const put = (id: string, data: unknown) => store('INSERT OR REPLACE INTO state VALUES (?, ?)', id, serialize(data))
  const once = (id: string, data: unknown) => store('INSERT INTO state VALUES (?, ?)', id, serialize(data))
  const queue = () => get<Head>('queue')!, row = (work: string) => get<Row>(name('row', work))!
  /** The last explicit decision on this work. Undefined means that nobody saved what an edit was about. */
  const explicit = (work: string) => get<string>(name('explicit', work))
  const access = (login: string) => get<string[]>('logins')!.includes(login)
  /** This login still sees the queue and the history, and may no longer act on a repair. */
  const reader = (login: string) => get('reader') === login

  /** `lost` saves everything and drops the reply. */
  function locked<T>(run: () => T, lost = false): T {
    db.exec('BEGIN IMMEDIATE')
    let result
    try { result = run(); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
    if (lost) throw Error('reply lost')
    return result
  }
  const common = (login: string) => ({
    actor: login, nextRevision: 'r' + (Number(queue().revision.slice(1)) + 1), allowed: (id: string) => id === 'main' && access(login), read: queue,
    receipt: (id: string) => get<QueueReceipt>(name('edit', id)), priorities: (_: string, works: readonly string[]) => works.map(row),
  })
  function write([id, next, receipt]: Parameters<Edit['save']>) {
    put('queue', { ...queue(), ...next })
    once(name('edit', id), receipt)
    for (const { work } of receipt.priority!.changes) put(name('row', work), { ...row(work), decision: next.revision, setter: receipt.actor })
  }

  /** An editor saves a complete order. `about` is the ticket that they chose to move. The others only made room. */
  function edit(login: string, order: string, about: string | undefined, { key = 'move', lost }: { key?: string, lost?: boolean } = {}) {
    const head = queue(), id = name('intent', login, key)
    const moved = [...order].filter((work, i) => head.order[i] !== work)
    const prior = Object.fromEntries(moved.map(work => [work, { generation: row(work).generation, decision: row(work).decision }])), { holds, weights, weeklyBps } = head
    // The editor's own client repeats its first request unchanged.
    const request = sent.get(id) ?? { queue: 'main', actor: login, key, expected: head.revision, preview: false, change: 'order', order: [...order], holds, weights, weeklyBps,
      priority: { project: 'P', reason: 'Reviewed move', prior } } as const
    sent.set(id, request)
    const mark = (receipt: QueueReceipt) => {
      once(id, about ?? null)
      for (const { work } of receipt.priority!.changes) {
        const meant = rule === 'displaced counts' || (rule !== 'displaced never counts' && about === work)
        if (meant) put(name('explicit', work), receipt.revision)
        else if (about === undefined) store('DELETE FROM state WHERE id=?', name('explicit', work))
      }
    }
    const result = commitQueue(request, {
      transact: (_, decide) => locked(() => {
        const answer = decide({ ...common(login), save(...change) { write(change); if (rule !== 'late') mark(change[2]) } })
        // commitQueue does not know the intent, so its replay cannot notice another one. The host has to.
        return typeof answer === 'object' && rule !== 'late' && get(id) !== (about ?? null) ? 'conflict' : answer
      }, lost),
    })
    if (rule === 'late' && typeof result === 'object') locked(() => mark(result))
    return result
  }

  const intake = (login: string): Intake => ({ ms, access: !access(login) ? 'denied' : reader(login) ? 'history' : 'publish', wording: false, release: true, next: () => {
    const next = (get<number>('count') ?? 0) + 1
    put('count', next)
    return String(next)
  } })
  const record: OutcomeStore = { transact: (_, decide) => locked(() => {
    const ledger = get<Ledger>('ledger')!, answer = decide(ledger, intake('two'))
    put('ledger', ledger)
    return answer
  }) }
  function say(source: string, atMs: number, quote: string) {
    ms = Math.max(ms, atMs)
    assert.equal(recordOutcomes({ project: 'P', source, revision: 1, by: 'kim', atMs, text: quote,
      pieces: [{ part: 'p', quote, kind: 'outcome', summary: 'Saved work opens', check, steps: [{ workKey: 'D', needs: ['open'] }] }] }, record).kind, 'saved')
  }
  const last = () => { const { original, restored } = get<RepairHistory>('history')!; return restored.at(-1)?.earned ?? original }
  /** Save a failure that an independent probe saw. */
  const fail = (at: number, failedMs: number) => locked(() => {
    const history = get<RepairHistory>('history')!
    ms = Math.max(ms, failedMs)
    put('history', { ...history, failures: [...history.failures, failed(at, failedMs)] })
  })
  /** Compare the report with the proof that the person saw and, in the same transaction, reserve its one repair. */
  const find = (login: string, report = 'O2', lost?: boolean): Repeat => locked(() => {
    const { ref, generation, at, observedMs } = compared
    const found = findRepeat({ project: 'P', original: { project: 'P', ref: 'O1', version: 1, workKey: 'D' },
      judged: { kind: 'same fault', report: { project: 'P', ref: report, version: 1 }, missed: phone, proof: { ref, generation, at, observedMs } } }, {
      transact: (_, decide) => decide(get<Ledger>('ledger')!, { ...intake(login), proof: last, supported: () => true, priority() {
        const now = explicit('D'), opened = get<string>(name('open', state().key))
        return now === undefined ? 'unknown' : now === (opened ?? now) ? 'open' : 'ordered'
      } }),
    })
    if (found.kind !== 'repeat') return found
    const now = state()
    if (now.start) {
      assert.equal(now.key, found.signal.key)
      const history = get<RepairHistory>('history')!
      put('history', { ...history, reserved: [...history.reserved, now.key] })
      once(name('open', now.key), explicit('D'))
    }
    return found
  }, lost)
  const status = (checks = nothing) => repair(get<RepairHistory>('history')!, links, checks)
  const state = () => { const now = status(); assert.ok(now.state === 'open'); return now }

  const raise = (login: string, key: string, lost?: boolean) => raiseRepair({ project: 'P', queue: 'main', actor: login, key }, {
    transact: (_, decide) => locked(() => decide({ ...common(login),
      grant: project => project === 'P' && access(login) && !reader(login) ? 'current' : undefined,
      effect: (project, id) => get<ReturnType<Raise['effect']>>(name('raise', project, id)) ?? null,
      review() {
        const now = explicit('D'), atOpen = get<string>(name('open', key))
        if (now === undefined || atOpen === undefined) return
        const answer = status()
        return { project: 'P', queue: 'main', revision: queue().revision, work: 'D', generation: '1', atOpen, explicit: now, policy: 'allow', maxPlaces: 1,
          reason: 'Restore saved work', repair: answer.state === 'open' ? answer : { state: answer.state } }
      },
      saveRaise(effect, change) {
        if (change) write(change)
        once(name('raise', effect.project, effect.key), effect)
      },
    }), lost),
  })
  /** The agreed check passes in both places. Tickets proves the repair, and the host saves that proof. */
  const restore = (at: number, ranMs: number) => locked(() => {
    const observedMs = ranMs + 1, run = (place: typeof desktop) => ({ ...place, check, receipt: place.cohort + at, at, ranMs })
    const answer = status({ evidence: [{ ...step, observedMs, facts: facts(desktop, at) }], elsewhere: [{ ...phone, observedMs, facts: facts(phone, at) }], runs: [run(desktop), run(phone)] })
    assert.ok(answer.state === 'restored')
    const history = get<RepairHistory>('history')!
    put('history', { ...history, restored: [...history.restored, { earned: answer.earned, covers: answer.covers }] })
    compared = answer.earned
  })

  put('logins', ['one', 'two'])
  put('ledger', { messages: new Map(), outcomes: new Map() })
  put('queue', { queue: 'main', revision: 'r0', order: [...'ABDC'], projects: { A: 'P', B: 'P', C: 'P', D: 'P' }, holds: [], weights: { P: 1 }, weeklyBps: {}, accounts: [] })
  for (const work of 'ABCD') { put(name('row', work), { project: 'P', work, generation: '1', decision: 'initial', setter: 'owner ' + work }); put(name('explicit', work), 'initial') }
  say('chat 1', 5, 'I cannot open my saved work.')
  assert.equal(releaseOutcome({ project: 'P', ref: 'O1', version: 1, by: 'one', summary: 'Saved work opens', check, steps: [{ workKey: 'D', needs: ['open'] }] }, record).kind, 'released')
  const ledger = get<Ledger>('ledger')!
  Object.assign(ledger.outcomes.get('O1')!.versions[0].steps[0], { ticket: 'T', how: 'new' })
  put('ledger', ledger)
  const proof = acceptance(ticket, links, [{ ...step, observedMs: 20, facts: facts(desktop, 7) }]).steps[0]
  assert.ok(proof.met && proof.earned)
  compared = proof.earned
  put('history', { original: proof.earned, failures: [], restored: [], reserved: [] } satisfies RepairHistory)
  return {
    edit, say, fail, find, raise, restore, status, explicit, order: () => queue().order.join(''), head: queue, rows: () => [...'ABCD'].map(row),
    put, effect: (key: string) => get<{ outcome: string }>(name('raise', 'P', key))?.outcome, reads: () => historyReads,
    /** Everything that the host saved. */
    saved: () => db.prepare('SELECT id, data FROM state ORDER BY id').all().map(({ id, data }) => [id, deserialize(data as Uint8Array)]),
    crashAfter(writes: number) { writesLeft = writes }, crashed: () => writesLeft === 0,
    allow: (...logins: string[]) => put('logins', logins), restart() { db.close(); db = new DatabaseSync(path) },
  }
}

/**
 * Stop the host after each write of one operation. Nothing of it may stay, so a split transaction shows here. The last run saves all and loses its reply.
 * @returns The number of writes that were interrupted.
 */
function interrupt(w: ReturnType<typeof host>, operation: () => unknown) {
  const before = w.saved()
  for (let writes = 1; ; writes++) {
    w.crashAfter(writes)
    try { assert.equal(operation(), 'unavailable') } catch (error) { if (!/^(?:host stopped|reply lost)$/.test((error as Error).message)) throw error }
    const crashed = w.crashed()
    w.crashAfter(Infinity)
    w.restart()
    if (!crashed) return writes - 1
    assert.deepEqual(w.saved(), before, 'after write ' + writes)
  }
}

/** The fault comes back on a phone at 30. Its repair opens before the editor changes the order. */
function opened(t: TestContext, rule?: Rule, stop = false) {
  const w = host(t, rule)
  w.say('chat 2', 30, 'My saved work does not open on my phone.')
  w.fail(8, 31)
  // Without its opening decision, a reserved repair could never be raised.
  if (stop) assert.equal(interrupt(w, () => w.find('one', 'O2', true)), 2)
  const found = w.find('one')
  assert.ok(found.kind === 'repeat' && found.raise)
  return { ...w, key: found.signal.key }
}
const histories = [{ about: 'D', outcome: 'superseded', after: 'ABCD', later: 'ABDC' }, { about: 'C', outcome: 'applied', after: 'ABDC', later: 'ADBC' }]

test('the same final order and the same receipt need two decisions, and only the saved intent tells them apart, before and after a restart', t => {
  for (const restarted of [false, true]) {
    const worlds = histories.map(({ about, ...want }) => { const w = opened(t); return { w, about, ...want, receipt: w.edit('one', 'ABCD', about) } })
    const [down, past] = worlds
    assert.equal(typeof down.receipt, 'object')
    assert.deepEqual([down.receipt, down.w.head(), down.w.rows()], [past.receipt, past.w.head(), past.w.rows()])
    for (const { w, about, outcome, after } of worlds) {
      const moved = () => [...'ABCD'].filter(work => w.explicit(work) !== 'initial')
      assert.deepEqual(moved(), [about])
      if (restarted) w.restart()
      assert.deepEqual(moved(), [about])
      const found = w.find('two')
      assert.ok(found.kind === 'repeat')
      assert.equal(found.signal.key, w.key)
      assert.deepEqual(found.raise || found.why, outcome === 'applied' || 'ordered')
      assert.deepEqual([w.raise('two', w.key), w.order()], [outcome, after])
    }
  }
})

test('a host that judges by displacement gets one of the two histories wrong', t => {
  const answers = (rule: Rule) => histories.map(({ about }) => { const w = opened(t, rule); w.edit('one', 'ABCD', about); return [w.raise('two', w.key), w.order()] })
  const right = histories.map(({ outcome, after }) => [outcome, after])
  assert.deepEqual(answers('intent'), right)
  // The legitimate raise is lost.
  assert.deepEqual(answers('displaced counts'), [right[0], ['superseded', 'ABCD']])
  // The editor's decision is undone.
  assert.deepEqual(answers('displaced never counts'), [['applied', 'ABDC'], right[1]])
})

test('intent and order survive a rollback, a lost reply, a restart and another login together', t => {
  for (const { about, outcome, after, later } of histories) {
    const w = opened(t, 'intent', true)
    // The order, its receipt, two priority rows, the intent and the decision.
    assert.equal(interrupt(w, () => w.edit('one', 'ABCD', about, { lost: true })), 6)
    assert.deepEqual([w.order(), w.explicit(about), w.explicit(about === 'D' ? 'C' : 'D')], ['ABCD', 'r1', 'initial'])
    const replay = w.edit('one', 'ABCD', about)
    assert.ok(typeof replay === 'object' && replay.revision === 'r1')
    // The same key cannot change what the editor meant.
    assert.equal(w.edit('one', 'ABCD', about === 'D' ? 'C' : 'D'), 'conflict')
    assert.equal(w.explicit(about), 'r1')

    // A raise saves the order with its receipt and rows, and always the effect.
    assert.equal(interrupt(w, () => w.raise('one', w.key, true)), outcome === 'applied' ? 5 : 1)
    assert.deepEqual([w.order(), w.effect(w.key)], [after, outcome])
    const saved = w.head()
    assert.equal(w.raise('two', w.key), outcome)
    assert.deepEqual(w.head(), saved)

    // The login that made the edit first loses only the repair, and then all access. It learns nothing, not even from its own receipts.
    const reads = w.reads()
    w.put('reader', 'one')
    assert.deepEqual([w.raise('one', w.key), w.find('one'), w.reads()], ['denied', { kind: 'denied' }, reads])
    w.allow('two')
    assert.deepEqual([w.raise('one', w.key), w.edit('one', 'ABCD', about), w.find('one'), w.reads()], ['denied', 'denied', { kind: 'denied' }, reads])

    // A proven recovery ends this occurrence. The next failure is a new one with a raise of its own.
    w.restore(8, 50)
    assert.equal(w.status().state, 'settled')
    assert.equal(w.raise('two', w.key), outcome)
    w.say('chat 3', 60, 'It is broken on my phone again.')
    w.fail(9, 61)
    const next = w.find('two', 'O3')
    assert.ok(next.kind === 'repeat' && next.raise)
    assert.notEqual(next.signal.key, w.key)
    w.restart()
    for (let i = 0; i < 2; i++) assert.deepEqual([w.raise('two', next.signal.key), w.order()], ['applied', later])
  }
})

test('a retry of a counted raise never moves D again after somebody passes it', t => {
  const w = opened(t)
  w.edit('one', 'ABCD', 'C')
  assert.equal(w.raise('one', w.key, true), 'unavailable')
  assert.equal(typeof w.edit('one', 'ABCD', 'C', { key: 'again' }), 'object')
  w.restart()
  assert.deepEqual([w.raise('two', w.key), w.order()], ['applied', 'ABCD'])
})

test('without a saved intent the host waits and keeps the raise, and saving it later loses it in a crash', t => {
  const w = opened(t)
  assert.equal(typeof w.edit('one', 'ABCD', undefined), 'object')
  const found = w.find('two')
  assert.ok(found.kind === 'repeat' && !found.raise && found.why === 'unknown')
  assert.deepEqual([w.raise('two', w.key), w.order(), w.effect(w.key)], ['unavailable', 'ABCD', undefined])
  // The editor explains that C was meant.
  w.put(name('explicit', 'D'), 'initial')
  assert.deepEqual([w.raise('two', w.key), w.order()], ['applied', 'ABDC'])

  // The wrong order of writes: the edit is saved, its reply is lost and the intent never arrives.
  const late = opened(t, 'late')
  assert.equal(late.edit('one', 'ABCD', 'D', { lost: true }), 'unavailable')
  late.restart()
  assert.deepEqual([late.raise('two', late.key), late.order()], ['applied', 'ABDC'])
})
