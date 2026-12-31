// The installed Intake, Tracker, Claims and Tickets decide who hears of a changed correction. Storage, clock, logins, the merge and lost calls are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { coverOutcome, outcomeRecorded, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { submitIntake, transferContext } from '@aiur/group-intake/submit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', needs = ['level reopens'], plain = ['key', 'generation', 'owned', 'project', 'ref', 'to'].sort(), lost = () => { throw new Error('call lost') }

/** One storage with a record for each project. A paired desk has `tellOnce`, a plain one has only `tell`, and a dropping one passes on just the fields that it knows. */
function world() {
  const w = { ms: 1, count: 0, version: 0, lose: undefined, sent: [], ledger: { messages: new Map(), outcomes: new Map() }, states: new Map() }, next = () => String(++w.count)
  w.state = (name = project) => {
    if (!w.states.has(name)) w.states.set(name, { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } })
    return w.states.get(name)
  }
  const store = { transact: (_, decide) => decide(w.ledger, { ms: w.ms, access: 'publish', wording: false, release: true, next }) }
  w.tracker = login => intakeTracker({ transact: (name, decide) => decide(w.state(name), { ms: w.ms, access: 'publish', grant: '1', next, canReceive: () => true, idle: () => true,
    recorded: (command, revision) => outcomeRecorded(w.ledger, command, revision) ?? null }) },
  { claim: input => claim(input, { transact: (name, decide) => decide(w.state(name).claims, w.ms) }), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
  w.desk = (kind = 'paired') => {
    const tracker = w.tracker('ann')
    /** The first notice is for the holder of the merged ticket, the second one for the worker of the correction. */
    const call = send => async message => {
      const which = message.owned === message.ref ? 'second' : 'first'
      if (w.lose === which) { w.lose = undefined; lost() }
      w.sent.push(message)
      return send(message)
    }
    const tell = kind === 'dropping' ? ({ project, key, to, generation, owned, ref }) => tracker.tell({ project, key, to, generation, owned, ref }) : tracker.tell
    return { tracker, tell: call(tell), ...(kind === 'paired' && { tellOnce: call(tracker.tellOnce) }), grant: () => 1, approve: async () => true, covers: (wanted, ticket) => wanted.filter(need => ticket.needs.includes(need)) }
  }
  w.say = check => {
    const quote = 'Tim ' + ++w.version, steps = [{ workKey: 'reopen', needs }]
    assert.equal(recordOutcomes({ project, source: 'chat', revision: w.version, by: 'tim', atMs: 1, text: quote, pieces: [{ part: 'one', kind: 'outcome', quote, summary: 'Levels', check, steps }] }, store).kind, 'saved')
    assert.equal(releaseOutcome({ project, ref: 'O1', version: w.version, by: 'sam', summary: 'Levels', check, steps }, store).kind, 'released')
  }
  w.cover = async kind => {
    const { kind: answer, outcome } = await coverOutcome({ project, ref: 'O1', version: w.version, actor: 'ann' }, store, w.desk(kind))
    assert.equal(answer, 'covered')
    return outcome.steps[0]
  }
  /** `holder` works on this ticket from now on. Without a name nobody does. */
  w.hand = (ref, holder) => {
    const { leases } = w.state().claims, old = leases.get(ref)
    if (old) Object.assign(old, holder ? { holder, generation: String(Number(old.generation) + 1), expiresAtMs: w.ms + 1000 } : { expiresAtMs: 0 })
    else claim({ repoId: project, workKey: ref, scopes: ['work ' + ref], holder, expectedGeneration: '0', op: 'hand ' + ref, action: 'acquire', ttlMs: 1000 }, { transact: (_, decide) => decide(w.state().claims, w.ms) })
  }
  /** Close the correction as a duplicate of a ticket that somebody else asked for. */
  w.move = async (from, holder) => {
    const { ref: to } = await submitIntake({ project, actor: 'ann', workKey: 'other', needs: ['something else'], consumer: 'outside' }, w.desk()), shelf = w.tracker('ann').shelf(project)
    const at = async ref => ({ ref, revision: (await shelf.read(ref)).revision })
    w.hand(from)
    assert.equal(await transferContext({ source: await at(from), survivor: { ...await at(to), claim: null } }, shelf), 'closed')
    w.hand(to, holder)
    return to
  }
  return w
}

/** The ticket is merged and has an open correction. Then the check changes. Only notices of this change count. */
async function changing(merged, worker) {
  const w = world()
  w.say('Reopen a level')
  const { ticket } = await w.cover()
  w.hand(ticket, merged)
  Object.assign(w.state().tickets.get(ticket), { open: false, revision: 'merged' })
  w.say('Reopen a level offline')
  const { ticket: fix } = await w.cover()
  assert.notEqual(fix, ticket)
  w.hand(fix, worker)
  w.first = w.sent.splice(0)
  w.state().notices.clear()
  w.say('Reopen a level on a phone')
  return { w, ticket, fix }
}

const rows = [
  // Name, holder of the merged ticket, worker of the correction, what happens, who heard of which ticket.
  ['first notice lost, then plain', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'plain', 'plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['first notice lost, paired retry, then plain', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'paired', 'plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['handover after both duties are done', 'wes', 'wes', async ({ w, ticket }) => { w.lose = 'first'; await w.cover(); await w.cover(); w.hand(ticket, 'dee'); for (const kind of ['plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['done, then the correction is moved, plain', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.cover(); await w.move(fix, 'wes'); await w.cover('plain') }, ['wes fix']],
  ['done, then the correction is moved, paired', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.cover(); await w.move(fix, 'wes'); await w.cover() }, ['wes fix']],
  ['second notice lost, then plain and paired', 'wes', 'wes', async ({ w }) => { w.lose = 'second'; for (const kind of ['paired', 'plain', 'paired', 'plain']) await w.cover(kind) }, ['wes fix']],
  ['plain first, then paired', 'wes', 'wes', async ({ w }) => { assert.equal((await w.cover('plain')).notice, 'not confirmed'); assert.equal((await w.cover()).notice, 'sent'); await w.cover('plain') }, ['wes fix']],
  ['two people, first notice lost, then plain', 'wes', 'ada', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'plain', 'plain', 'paired']) await w.cover(kind) }, ['ada fix', 'wes fix']],
  ['handover while the first duty is open', 'wes', 'wes', async ({ w, ticket }) => { w.lose = 'first'; await w.cover(); w.hand(ticket, 'dee'); await w.cover('plain'); await w.cover() }, ['wes fix', 'dee fix']],
  ['a new change of the correction is news', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; await w.cover(); await w.cover(); w.say('Reopen a level on a watch'); for (const kind of ['plain', 'paired', 'plain']) await w.cover(kind) }, ['wes fix', 'wes fix']],
  ['done, then a desk that drops the hint', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'paired', 'dropping']) await w.cover(kind) }, ['wes fix']],
  // Known limits. Here the first duty is still open, and the tracker cannot see that this person has heard.
  ['limit: first notice lost, then a desk that drops the hint', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'dropping', 'paired']) await w.cover(kind) }, ['wes fix', 'wes fix']],
  ['limit: first notice lost, then the correction is moved', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.move(fix, 'wes'); await w.cover('plain'); await w.cover() }, ['wes fix', 'wes moved']],
]

/** The tracker decides on the exact key, person and ticket, and in one project. */
async function exact() {
  const { w, ticket, fix } = await changing('wes', 'wes'), { tell, tellOnce } = w.tracker('ann'), told = name => [...w.state(name).notices.values()].map(({ to, ref }) => to + ' ' + ref)
  const about = (key, owned, ref, other) => ({ project, key, to: 'wes', generation: w.state().claims.leases.get(owned).generation, owned, ref, ...(other && { other }) })
  assert.deepEqual([await tell(about('k2', fix, fix)), await tellOnce(about('k1', ticket, fix, 'k2')), await tell(about('k1', ticket, fix))], ['sent', 'sent', 'sent'])
  assert.deepEqual(told(), ['wes ' + fix])
  // Another key, and another ticket for the same person.
  assert.deepEqual([await tell(about('k', ticket, fix)), await tell(about('k3', ticket, ticket, 'k2'))], ['sent', 'sent'])
  assert.deepEqual(told(), ['wes ' + fix, 'wes ' + fix, 'wes ' + ticket])
  // The same key and ticket name in another project.
  const other = w.state('other')
  for (const field of ['tickets', 'claims']) other[field] = structuredClone(w.state()[field])
  assert.equal(await tell({ ...about('k1', ticket, fix, 'k2'), project: 'other' }), 'sent')
  assert.deepEqual(told('other'), ['wes ' + fix])
}

/** Only the notices of a changed correction name each other. Everything else has the fields of before. */
async function shapes() {
  const { w, ticket } = await changing('wes', 'ada'), fields = message => Object.keys(message).sort()
  // The first correction.
  assert.deepEqual(w.first.map(fields), [plain])
  await w.cover('plain')
  assert.deepEqual(w.sent.splice(0).map(fields), [[...plain, 'other'].sort()])
  // A direct caller changes the correction. Its own Command is not in this ledger, so the write is simulated.
  const { kind } = await submitIntake({ project, actor: 'ann', workKey: 'reopen', needs, consumer: 'direct', corrects: { ref: ticket, command: 'layout', revision: '1' } },
    { ...w.desk(), recorded: async () => true, tracker: { ...w.tracker('ann'), extend: async () => 'extended' } })
  assert.equal(kind, 'extended')
  assert.deepEqual(w.sent.splice(0).map(fields), [plain])
  // A changed check of an open ticket.
  const x = world()
  x.say('Reopen a level')
  x.hand((await x.cover()).ticket, 'wes')
  x.say('Reopen a level offline')
  await x.cover('plain')
  assert.deepEqual(x.sent.map(fields), [plain])
}

test('one person hears of a changed correction once, whichever desk of one shared tracker tells them', async () => {
  const failed = []
  for (const [name, merged, worker, act, told] of rows) {
    const { w, ticket, fix } = await changing(merged, worker)
    await act({ w, ticket, fix }).catch(error => failed.push(name + ' | ' + error.message))
    const heard = [...w.state().notices.values()].map(({ to, ref }) => to + ' ' + (ref === fix ? 'fix' : 'moved'))
    if (w.lose || JSON.stringify(heard) !== JSON.stringify(told)) failed.push(name + ' | ' + heard.join(', '))
  }
  for (const run of [exact, shapes]) await run().catch(error => failed.push(run.name + ' | ' + error.message))
  assert.equal(rows.length, 13)
  assert.deepEqual(failed, [])
})
