import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'

// This records what a saved ticket hold does to two turns of one Runner session today. It does not say what it should do.
// A hold alone stops nothing. It counts only if the host passes a `canUse` that reads it. A hold is no pause, and a receipt is no stop.
// Installed owners and real files. Simulated: the receiver, the operator, the ticket facts and the clock.
const operator = { scope: 'repo', ref: '42', generation: 'g', actor: 'operator' }
const done = prompt => ({ kind: 'done', output: 'answer to ' + prompt })
const stopped = reason => ({ kind: 'stopped', reason })
const refused = { kind: 'unsupported', unmet: ['permissions'] }

/** One connection to the saved ticket. The operator and the host each have their own. */
function tickets(file) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  const load = () => deserialize(db.prepare('SELECT state FROM ticket').get().state)
  const save = ticket => db.prepare('INSERT OR REPLACE INTO ticket VALUES (1, ?)').run(serialize(ticket))
  function ask(intent, next = null) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const ticket = load(), grant = { ...operator, actions: ['pause', 'resume'], expiresAtMs: 500 }
      const answer = reconcileTicket({ ...operator, ...intent }, { transact: (_, apply) => apply(ticket, grant, next) })
      if (next !== null) save(ticket)
      return answer
    } finally { db.exec('COMMIT') }
  }
  const change = intent => {
    const { revision } = load()
    const { status, view } = ask({ ...intent, key: intent.kind + revision, revision }, revision + '+')
    assert.equal(status, 'applied')
    return view.held
  }
  return {
    create() {
      db.exec('CREATE TABLE ticket (id INTEGER PRIMARY KEY, state BLOB NOT NULL) STRICT')
      const evidence = { complete: true, closed: false, confirmedLaunch: true, attempt: 'running', owner: 'self', ready: true,
        automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
        steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }], prs: [] }
      save({ ...operator, attempt: 'writer', revision: 'r', atMs: 100, publishedHead: null, evidence,
        holds: {}, receipts: new Map(), notifications: new Map() })
    },
    hold: () => assert.equal(change({ kind: 'pause', reason: 'operator' }), true),
    lift: () => assert.equal(change({ kind: 'resume', target: load().holds.pause.version }), false),
    /** Tickets itself says if the saved ticket is held. This changes nothing. */
    held: () => ask({ kind: 'wake', attempt: 'writer' }).view.held,
    close: () => db.close(),
  }
}

/** One attempt with room for two turns. `checks` says if its host passes a `canUse` that reads the saved hold. */
async function inSession(checks, play) {
  const folder = mkdtempSync(join(tmpdir(), 'ticket-hold-'))
  const person = tickets(join(folder, 'ticket.db')), runner = new DatabaseSync(join(folder, 'runner.db'), { timeout: 5000 })
  person.create()
  const reader = tickets(join(folder, 'ticket.db'))
  try {
    const store = sessionStore(runner, 'create')
    const { attempt } = reserveAttempt({ key: 'build-42', intentDigest: 'approved' }, runner)
    const seen = { opened: 0, prompts: [] }
    let during
    const provider = {
      async open() { seen.opened++; return 'session' },
      async find() { return seen.opened ? 'session' : null },
      async restrict(session, rules) { return { ...rules, session, role: 'code', model: 'test', revision: 'H1' } },
      async receipts() { return [] },
      async deliver() { assert.fail('No guides') },
      async turn(_, { prompt }) {
        seen.prompts.push(prompt)
        await during?.()
        return { output: 'answer to ' + prompt, spent: String(seen.prompts.length) }
      },
    }
    const open = () => openSession({
      binding: { attempt, route: 'local', account: 'owner', model: 'test', role: 'code' },
      step: 'build', revision: 'H1', required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
      tools: { required: [], permitted: [] }, limits: { turns: 2, callsPerTurn: 1, deadlineMs: 500, spendCap: 'offline' },
    }, provider, store, () => 100, checks ? () => reader.held() === false : undefined)
    const row = () => {
      const { turns, turnOpen, spent, retired } = store.transact(attempt, saved => ({ result: saved }))
      return { turns, turnOpen, spent, retired }
    }
    await play({ person, seen, open, row, while: action => { during = action } })
  } finally {
    for (const db of [person, reader, runner]) db.close()
    rmSync(folder, { recursive: true, force: true })
  }
}

async function ready(open) {
  const session = await open()
  assert.deepEqual([session.kind, session.session], ['ready', 'session'])
  return session
}

/** The receiver still works on turn 1. The hold is saved, and another turn has to wait as always. */
const holdAndAsk = (person, session) => async () => {
  person.hold()
  assert.deepEqual(await session.turn('too early'), stopped('busy'))
}

/** Without canUse a saved hold stops neither the running turn nor the next one. */
async function withoutCanUse() {
  for (const when of ['during turn 1', 'between the turns']) await inSession(false, async host => {
    const { person, seen, open, row } = host, session = await ready(open)
    if (when === 'during turn 1') host.while(holdAndAsk(person, session))
    assert.deepEqual(await session.turn('one'), done('one'), when)
    host.while(undefined)
    if (when === 'between the turns') person.hold()
    assert.equal(person.held(), true)
    assert.deepEqual(await session.turn('two'), done('two'), when)
    await ready(open)
    assert.equal(person.held(), true)
    assert.deepEqual([seen, row()], [{ opened: 1, prompts: ['one', 'two'] }, { turns: 2, turnOpen: false, spent: '2', retired: false }])
  })
}

/** With canUse a hold saved during turn 1 keeps its answer back and ends the handle. */
async function heldDuringTurn() {
  await inSession(true, async ({ person, seen, open, row, ...host }) => {
    const session = await ready(open)
    host.while(holdAndAsk(person, session))
    // The turn ran to its end, and its cost is saved. Only the answer is missing.
    assert.deepEqual(await session.turn('one'), { kind: 'done', retired: true })
    host.while(undefined)
    const held = [{ opened: 1, prompts: ['one'] }, { turns: 1, turnOpen: false, spent: '1', retired: true }]
    assert.deepEqual([seen, row()], held)
    assert.deepEqual(await session.turn('two'), stopped('stale'))
    assert.deepEqual(await open(), refused)
    assert.deepEqual([seen, row()], held)

    person.lift()
    assert.deepEqual(await session.turn('two'), stopped('stale'))
    assert.deepEqual([seen, row()], held)
    const again = await ready(open)
    assert.deepEqual(await again.turn('two'), done('two'))
    assert.deepEqual(await session.turn('two'), stopped('stale'))
    assert.deepEqual([seen, row()], [{ opened: 1, prompts: ['one', 'two'] }, { turns: 2, turnOpen: false, spent: '2', retired: false }])
  })
}

/** With canUse a hold saved between the turns stops turn 2. The handle lives on unless somebody tried to reopen. */
async function heldBetweenTurns() {
  for (const reopened of [false, true]) await inSession(true, async ({ person, seen, open, row }) => {
    const session = await ready(open)
    assert.deepEqual(await session.turn('one'), done('one'))
    person.hold()
    for (let i = 0; i < 2; i++) assert.deepEqual(await session.turn('two'), stopped('permissions'))
    const held = [{ opened: 1, prompts: ['one'] }, { turns: 1, turnOpen: false, spent: '1', retired: false }]
    assert.deepEqual([seen, row()], held)
    if (reopened) {
      // The refused opening ends the old handle, too.
      assert.deepEqual(await open(), refused)
      assert.deepEqual([seen, row()], [held[0], { ...held[1], retired: true }])
    }

    person.lift()
    let current = session
    if (reopened) {
      assert.deepEqual(await session.turn('two'), stopped('stale'))
      current = await ready(open)
    }
    assert.deepEqual(await current.turn('two'), done('two'))
    assert.deepEqual([seen, row()], [{ opened: 1, prompts: ['one', 'two'] }, { turns: 2, turnOpen: false, spent: '2', retired: false }])
  })
}

test('a saved ticket hold reaches the turns of a Runner session only through canUse', async () => {
  await withoutCanUse()
  await heldDuringTurn()
  await heldBetweenTurns()
})
