// The installed Intake, Tracker, Claims and Tickets decide who hears of a changed correction. Storage, clock, logins, the merge and lost calls are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { checkPickup } from '@aiur/group-intake/pickup'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome, stepKey } from '@aiur/group-intake/outcomes'
import { submitIntake, transferContext } from '@aiur/group-intake/submit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', needs = ['level reopens'], plain = ['key', 'generation', 'owned', 'project', 'ref', 'to'].sort(), lost = () => { throw new Error('call lost') }

/** One storage with a record for each project. A paired desk has `tellOnce`, a plain one has only `tell`, a dropping one passes on just the fields that it knows, and the tracker of an older one has no `inherited`. */
function world() {
  const w = { ms: 1, count: 0, version: 0, lose: undefined, sent: [], log: [], ledger: { messages: new Map(), outcomes: new Map() }, states: new Map() }, next = () => String(++w.count)
  w.state = (name = project) => {
    if (!w.states.has(name)) w.states.set(name, { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } })
    return w.states.get(name)
  }
  const store = { transact: (_, decide) => decide(w.ledger, { ms: w.ms, access: 'publish', wording: false, release: true, next }) }
  /** Each message that the storage gains, in order. It stays here if the record changes later, and no answer of the tracker counts. */
  const logged = (name, step) => {
    const before = new Set(w.state(name).notices.keys()), answer = step()
    for (const [key, { to, ref }] of w.state(name).notices) if (!before.has(key)) w.log.push({ project: name, key, to, ref })
    return answer
  }
  /** All hosts are gone. The next one reads the saved bytes. */
  w.restart = () => { w.states = deserialize(serialize(w.states)) }
  w.tracker = login => intakeTracker({ transact: (name, decide) => logged(name, () => decide(w.state(name), { ms: w.ms, access: 'publish', grant: '1', next, canReceive: () => true, idle: () => true,
    recorded: (command, revision) => outcomeRecorded(w.ledger, command, revision) ?? null })) },
  { claim: input => claim(input, { transact: (name, decide) => decide(w.state(name).claims, w.ms) }), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
  w.desk = (kind = 'paired', login = 'ann') => {
    const own = w.tracker(login), cut = ({ inherited, ...rest }) => rest
    const tracker = kind !== 'older' ? own : { ...own, search: async name => { const found = await own.search(name); return { ...found, tickets: found.tickets.map(cut) } },
      resolve: async (...asked) => { const found = await own.resolve(...asked); return found?.done ? { ...found, done: cut(found.done) } : found } }
    /** The first notice is for the holder of the merged ticket, the second one for the worker of the correction. */
    const call = send => async message => {
      const which = message.owned === message.ref ? 'second' : 'first'
      if (w.lose === 'both') lost()
      if (w.lose === which) { w.lose = undefined; lost() }
      w.sent.push(message)
      if (w.lose === 'reply') { w.lose = undefined; await send(message); lost() }
      return send(message)
    }
    const tell = kind === 'dropping' ? ({ project, key, to, generation, owned, ref }) => tracker.tell({ project, key, to, generation, owned, ref }) : tracker.tell
    return { tracker, tell: call(tell), ...(['paired', 'older'].includes(kind) && { tellOnce: call(tracker.tellOnce) }), grant: () => 1, approve: async () => true, covers: (wanted, ticket) => wanted.filter(need => ticket.needs.includes(need)) }
  }
  w.say = (check, steps = [{ workKey: 'reopen', needs }]) => {
    const quote = 'Tim ' + ++w.version
    assert.equal(recordOutcomes({ project, source: 'chat', revision: w.version, by: 'tim', atMs: 1, text: quote, pieces: [{ part: 'one', kind: 'outcome', quote, summary: 'Levels', check, steps }] }, store).kind, 'saved')
    assert.equal(releaseOutcome({ project, ref: 'O1', version: w.version, by: 'sam', summary: 'Levels', check, steps }, store).kind, 'released')
  }
  w.withdraw = () => assert.equal(recordOutcomes({ project, source: 'chat', revision: 100, by: 'tim', atMs: 1, text: 'Tim', pieces: [{ part: 'one', kind: 'withdrawal', quote: 'Tim' }] }, store).kind, 'saved')
  w.unsettled = () => readOutcomes(project, store).outcomes[0].unsettled.length
  w.sees = ref => readTicketNeeds(project, { ref, ...w.state().tickets.get(ref) }, store)
  w.ask = (kind, login) => coverOutcome({ project, ref: 'O1', version: w.version, actor: login ?? 'ann' }, store, w.desk(kind, login))
  w.cover = async (kind, login) => {
    const { kind: answer, outcome } = await w.ask(kind, login)
    assert.equal(answer, 'covered')
    return outcome.steps[0]
  }
  /** `holder` works on this ticket from now on. Without a name nobody does. */
  w.hand = (ref, holder) => {
    const { leases } = w.state().claims, old = leases.get(ref)
    if (old) Object.assign(old, holder ? { holder, generation: String(Number(old.generation) + 1), expiresAtMs: w.ms + 1000 } : { expiresAtMs: 0 })
    else claim({ repoId: project, workKey: ref, scopes: ['work ' + ref], holder, expectedGeneration: '0', op: 'hand ' + ref, action: 'acquire', ttlMs: 1000 }, { transact: (_, decide) => decide(w.state().claims, w.ms) })
  }
  w.merge = ref => Object.assign(w.state().tickets.get(ref), { open: false, revision: 'merged ' + ref })
  /** A ticket that somebody else asked for. */
  w.other = async name => (await submitIntake({ project, actor: 'ann', workKey: name, needs: ['need of ' + name], consumer: 'outside' }, w.desk())).ref
  /** Close one ticket as a duplicate of another one. With `stop` the host ends right before the close. `holder` takes the other one, and true leaves it to its worker. */
  w.move = async (from, holder, to, stop) => {
    to ??= await w.other('other')
    const shelf = w.tracker('ann').shelf(project), at = async ref => ({ ref, revision: (await shelf.read(ref)).revision })
    w.hand(from)
    if (holder !== true && w.state().claims.leases.has(to)) w.hand(to)
    assert.equal(await transferContext({ source: await at(from), survivor: { ...await at(to), claim: (await shelf.read(to)).claim } }, { ...shelf, ...(stop && { close: lost }) }), stop ? 'interrupted' : 'closed')
    if (holder && holder !== true) w.hand(stop ? from : to, holder)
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
  w.log.length = 0
  w.say('Reopen a level on a phone')
  return { w, ticket, fix }
}

/** The same writer, Wes, hears twice of one change: first for the merged ticket, under the key of the correction, and then as the worker of the survivor, under a key with its name. */
function repeated(w, ticket, fix, to) {
  const key = JSON.stringify([project, 'correction', ticket, JSON.stringify(['outcome', 'O1', 'reopen']), '3']), [change] = w.state().tickets.get(to).applied
  assert.equal(JSON.parse(change)[0], key)
  assert.deepEqual([...w.state().notices].map(([name, { to, ref }]) => [to, ref, name]), [['wes', fix, key], ['wes', to, JSON.stringify([to, change])]])
}

const rows = [
  // Name, holder of the merged ticket, worker of the correction, what happens, who heard of which ticket.
  ['first notice lost, then plain', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'plain', 'plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['first notice lost, paired retry, then plain', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'paired', 'plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['handover after both duties are done', 'wes', 'wes', async ({ w, ticket }) => { w.lose = 'first'; await w.cover(); await w.cover(); w.hand(ticket, 'dee'); for (const kind of ['plain', 'paired']) await w.cover(kind) }, ['wes fix']],
  ['done, then the correction is moved, plain', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.cover(); await w.move(fix, 'wes'); await w.cover('plain') }, ['wes fix']],
  ['the same, moved again, and every host restarts between two covers', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; for (let at = fix, i = 0; i < 3; i++) { for (const kind of ['paired', 'paired', 'plain']) { await w.cover(kind); w.restart() } at = await w.move(at, 'wes', await w.other('next ' + i)) } }, ['wes fix']],
  ['the same, and then Eve works on the survivor', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.cover(); await w.move(fix, 'eve'); w.restart(); for (const kind of ['paired', 'paired', 'plain']) await w.cover(kind) }, ['wes fix', 'eve moved']],
  ['first reply lost, then the correction is moved twice', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'reply'; await w.cover(); await w.cover(); const to = await w.move(fix, 'wes'); await w.cover(); await w.move(to, 'wes', await w.other('third')); for (const kind of ['paired', 'plain']) await w.cover(kind) }, ['wes fix']],
  ['done after a lost first notice, then the correction is moved, paired', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.cover(); await w.move(fix, 'wes'); await w.cover(); await w.cover() }, ['wes fix']],
  ['second notice lost, then plain and paired', 'wes', 'wes', async ({ w }) => { w.lose = 'second'; for (const kind of ['paired', 'plain', 'paired', 'plain']) await w.cover(kind) }, ['wes fix']],
  ['plain first, then paired', 'wes', 'wes', async ({ w }) => { assert.equal((await w.cover('plain')).notice, 'not confirmed'); assert.equal((await w.cover()).notice, 'sent'); await w.cover('plain') }, ['wes fix']],
  ['two people, first notice lost, then plain', 'wes', 'ada', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'plain', 'plain', 'paired']) await w.cover(kind) }, ['ada fix', 'wes fix']],
  ['handover while the first duty is open', 'wes', 'wes', async ({ w, ticket }) => { w.lose = 'first'; await w.cover(); w.hand(ticket, 'dee'); await w.cover('plain'); await w.cover() }, ['wes fix', 'dee fix']],
  ['a new change of the correction is news', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; await w.cover(); await w.cover(); w.say('Reopen a level on a watch'); for (const kind of ['plain', 'paired', 'plain']) await w.cover(kind) }, ['wes fix', 'wes fix']],
  ['done, then a desk that drops the hint', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'paired', 'dropping']) await w.cover(kind) }, ['wes fix']],
  // The correction is closed as a duplicate before everybody heard. The tracker still knows the change that it had.
  ['second notice lost, moved, paired', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); for (let i = 0; i < 2; i++) assert.equal((await w.cover()).notice, 'sent') }, ['wes fix', 'ada moved']],
  ['second notice lost, moved, plain', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); assert.equal((await w.cover('plain')).notice, 'not confirmed') }, ['wes fix']],
  ['no notice at all, moved, paired', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'both'; await w.cover(); w.lose = undefined; await w.move(fix, 'ada'); await w.cover(); await w.cover() }, ['wes moved', 'ada moved']],
  ['no notice at all, moved, plain', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'both'; await w.cover(); w.lose = undefined; await w.move(fix, 'ada'); assert.equal((await w.cover('plain')).notice, 'not confirmed') }, ['wes moved']],
  ['both told, moved, then somebody else takes it', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); const to = await w.move(fix, 'eve'); for (const [kind, login] of [['paired'], ['paired', 'ben'], ['plain']]) await w.cover(kind, login); w.hand(to, 'dee'); await w.cover() }, ['wes fix', 'ada fix', 'eve moved']],
  ['both told, moved to Eve, call lost there, then merged', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); const to = await w.move(fix, 'eve'); w.lose = 'second'; await w.cover(); w.merge(to); for (let i = 0; i < 2; i++) assert.equal((await w.cover()).ticket, to) }, ['wes fix', 'ada fix', 'eve moved']],
  ['both told, moved, and Ada keeps it', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'ada'); await w.cover(); await w.cover('paired', 'ben') }, ['wes fix', 'ada fix']],
  ['both told, moved, and Wes takes it', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'wes'); await w.cover(); await w.cover('paired', 'ben') }, ['wes fix', 'ada fix']],
  ['one person, second notice lost, moved', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'wes'); await w.cover(); await w.cover('plain') }, ['wes fix']],
  ['one person, first notice lost, moved', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.move(fix, 'wes'); await w.cover('plain'); await w.cover(); await w.cover() }, ['wes fix']],
  ['second notice lost, moved, nobody has it, then Eve', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix); await w.cover(); w.hand(to, 'eve'); await w.cover(); await w.cover() }, ['wes fix', 'eve moved']],
  ['second notice lost, moved, merged', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); w.merge(to); const { ticket } = await w.cover(); assert.equal(w.state().tickets.get(ticket).corrects, to); await w.cover() }, ['wes fix', 'ada moved']],
  ['second notice lost, moved twice', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); await w.move(to, 'ada', await w.other('third')); await w.cover(); await w.cover() }, ['wes fix', 'ada moved']],
  ['moved, told, moved again', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); await w.cover(); await w.move(to, 'eve', await w.other('third')); await w.cover(); await w.cover() }, ['wes fix', 'ada moved', 'eve moved']],
  ['the move stops before the close', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada', undefined, true); await w.cover(); await w.cover() }, ['wes fix', 'ada fix']],
  ['the same words again after a move are news', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'ada'); w.say('Reopen a level on a watch'); await w.cover(); w.say('Reopen a level on a phone'); await w.cover(); await w.cover() }, ['wes fix', 'ada fix', 'wes moved', 'ada moved', 'wes moved', 'ada moved']],
  ['second notice lost, moved, a tracker without `inherited`', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); await w.cover('older'); await w.cover('older') }, ['wes fix', 'ada moved']],
  ['limit: both told, moved to Eve, a tracker without `inherited`', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'eve'); await w.cover('older') }, ['wes fix', 'ada fix']],
  // Two controls for the two limits below. Another writer has not heard, so that notice is no repeat.
  ['holder told, merged ticket handed over, Eve works on the survivor', 'wes', undefined, async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'eve'); w.hand(ticket, 'dee'); await w.cover(); await w.cover('paired', 'ben') }, ['wes fix', 'eve moved']],
  ['one person told for both, merged ticket handed over, Eve works on the survivor', 'wes', 'wes', async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'eve'); w.hand(ticket, 'dee'); await w.cover(); await w.cover('paired', 'ben') }, ['wes fix', 'eve moved']],
  // Others heard, and then one person has both tickets. Their notices say nothing about this one.
  ['Ada told on the correction, then Eve has both tickets', 'wes', 'ada', async ({ w, ticket, fix }) => { await w.cover(); w.hand(ticket, 'eve'); await w.move(fix, 'eve'); await w.cover(); await w.cover('paired', 'ben') }, ['wes fix', 'ada fix', 'eve moved']],
  ['two people told, then a third one has both tickets', 'dee', 'ada', async ({ w, ticket, fix }) => { await w.cover(); w.hand(ticket, 'wes'); await w.move(fix, 'wes'); assert.equal((await w.cover()).notice, 'sent'); await w.cover('paired', 'ben') }, ['dee fix', 'ada fix', 'wes moved']],
  ['one person told for both and on the survivor, then the merged ticket is handed over', 'wes', 'wes', async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'wes'); await w.cover(); w.hand(ticket, 'dee'); await w.cover(); await w.cover() }, ['wes fix']],
  // One message names one other notice. It can be the wrong one if the tickets changed hands, or after a lost first notice. Then a person hears again on the survivor.
  ['limit: told as holder of the merged ticket, handed over, then works on the survivor', 'wes', undefined, async ({ w, ticket, fix }) => { await w.cover(); const to = await w.move(fix, 'wes'); w.hand(ticket, 'dee'); await w.cover(); await w.cover(); repeated(w, ticket, fix, to) }, ['wes fix', 'wes moved']],
  ['one person told for both, moved, and the merged ticket handed over before the next cover', 'wes', 'wes', async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'wes'); w.hand(ticket, 'dee'); await w.cover(); await w.cover() }, ['wes fix']],
  // Known limit. Here the first duty is still open, and the tracker cannot see that this person has heard.
  ['limit: first notice lost, then a desk that drops the hint', 'wes', 'wes', async ({ w }) => { w.lose = 'first'; for (const kind of ['paired', 'dropping', 'paired']) await w.cover(kind) }, ['wes fix', 'wes fix']],
]

/** Ada works on the open ticket F, and its check or its needs change. `cover` keeps the answers and `move` names the next ticket T, then U. */
async function open(wanted) {
  const w = world(), names = new Map(), answers = []
  w.say('Reopen a level')
  const { ticket: F } = await w.cover(), x = { w, F, answers, last: F }
  names.set(F, 'F')
  w.hand(F, 'ada')
  if (wanted) w.say('Reopen a level', [{ workKey: 'reopen', needs: wanted }])
  else w.say('Reopen a level offline')
  x.cover = async kind => { const { notice = 'none' } = await w.cover(kind); answers.push(notice) }
  x.move = async (holder, to) => { x.last = await w.move(x.last, holder, to ?? await w.other('next ' + names.size)); names.set(x.last, 'FTU'[names.size]); return x.last }
  x.told = () => w.log.map(({ to, ref }) => to + ' ' + (names.get(ref) ?? 'correction'))
  return x
}

const lostCall = async x => { x.w.lose = 'second'; await x.cover() }, merged = async x => { x.w.merge(x.last); await x.cover(); await x.cover() }
const moves = [
  // Name, changed needs, what happens, who heard of which ticket, open corrections at the end.
  ['lost on F, moved, T merged: the change is not in T', , async x => { await lostCall(x); await x.move('eve'); await merged(x) }, ['eve correction'], 1],
  ['the same with a changed need', [...needs, 'autosave'], async x => { await lostCall(x); await x.move('eve'); await merged(x) }, ['eve correction'], 1],
  ['the same through two moves', , async x => { await lostCall(x); await x.move('eve'); await x.move('eve'); await merged(x) }, ['eve correction'], 1],
  ['the same, and T is itself a correction', , async x => { const old = await x.w.other('old'), to = await x.w.other('to'); x.w.merge(old); x.w.state().tickets.get(to).corrects = old; await lostCall(x); await x.move('eve', to); await merged(x) }, ['eve correction'], 1],
  ['the same with an older tracker', , async x => { await lostCall(x); await x.move('eve'); x.w.merge(x.last); await x.cover('older'); await x.cover('older') }, ['eve correction'], 1],
  ['T has the change itself, then merged', , async x => { await lostCall(x); await x.move('eve'); await x.cover(); assert.equal(x.w.state().tickets.get(x.last).applied.length, 1); await merged(x) }, ['eve T'], 0],
  ['told on F, Ada takes T', , async x => { await x.cover(); await x.move('ada'); for (const kind of ['paired', 'plain', 'paired']) await x.cover(kind) }, ['ada F'], 0],
  ['told on F, Ada takes T, plain', , async x => { await x.cover('plain'); await x.move('ada'); for (const kind of ['plain', 'paired', 'plain']) await x.cover(kind); assert.deepEqual(x.answers, Array(4).fill('sent')) }, ['ada F'], 0],
  ['told on F, Eve takes T', , async x => { await x.cover(); await x.move('eve'); for (const kind of ['paired', 'plain', 'paired']) await x.cover(kind) }, ['ada F', 'eve T'], 0],
  ['told on F, Eve already works on T', , async x => { await x.cover(); const to = await x.w.other('hers'); x.w.hand(to, 'eve'); await x.move(true, to); await x.cover(); await x.cover('plain') }, ['ada F', 'eve T'], 0],
  ['told on F, reply lost on T', , async x => { await x.cover(); await x.move('eve'); x.w.lose = 'reply'; for (const kind of ['paired', 'paired', 'plain']) await x.cover(kind); assert.deepEqual(x.answers, ['sent', 'not confirmed', 'sent', 'sent']) }, ['ada F', 'eve T'], 0],
  ['told on F, Ada takes T, call lost there', , async x => { await x.cover(); await x.move('ada'); await lostCall(x); await x.cover('plain'); await x.cover() }, ['ada F'], 0],
  ['Ada on F, Eve on T, Ada on T', , async x => { await x.cover(); await x.move('eve'); await x.cover(); x.w.hand(x.last, 'ada'); await x.cover(); await x.cover() }, ['ada F', 'eve T'], 0],
  ['Ada on F and T, then a handover of T', , async x => { await x.cover(); await x.move('ada'); await x.cover(); x.w.hand(x.last, 'eve'); await x.cover(); await x.cover('plain') }, ['ada F'], 0],
  ['a handover of F alone', , async x => { await x.cover(); x.w.hand(x.F, 'eve'); await x.cover(); await x.cover('plain') }, ['ada F'], 0],
  ['Ada through two moves', , async x => { await x.cover(); for (let i = 0; i < 2; i++) { await x.move('ada'); await x.cover() } }, ['ada F'], 0],
  ['changed on T, then moved on', , async x => { await x.cover(); await x.move('ada'); await x.cover(); x.w.say('Reopen a level on a phone'); await x.cover(); await x.move('ada'); await x.cover(); await x.cover() }, ['ada F', 'ada T'], 0],
  ['lost on F, Eve takes T', , async x => { await lostCall(x); await x.move('eve'); await x.cover(); await x.cover() }, ['eve T'], 0],
  ['lost on F, nobody has T, then Eve', , async x => { await lostCall(x); await x.move(); await x.cover(); x.w.hand(x.last, 'eve'); await x.cover(); await x.cover() }, ['eve T'], 0],
  ['a later change on T is news', , async x => { await x.cover(); await x.move('ada'); await x.cover(); x.w.say('Reopen a level on a phone'); await x.cover(); await x.cover() }, ['ada F', 'ada T'], 0],
  // Known limits: one notice too many, and at the end one that nobody gets. The last two need no duplicate.
  ['limit: Ada on F, Eve on T and U', , async x => { await x.cover(); await x.move('eve'); await x.cover(); await x.move('eve'); await x.cover(); await x.cover() }, ['ada F', 'eve T', 'eve U'], 0],
  ['limit: a desk that drops the hint', , async x => { await x.cover(); await x.move('ada'); await x.cover('dropping'); await x.cover() }, ['ada F', 'ada T'], 0],
  ['limit: a tracker without `inherited`', , async x => { await x.cover(); await x.move('ada'); await x.cover('older'); await x.cover() }, ['ada F', 'ada T'], 0],
  ['limit: lost on F, F itself merged', , async x => { await lostCall(x); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'none', 'none']) }, [], 0],
  ['limit: the same with a changed need', [...needs, 'autosave'], async x => { await lostCall(x); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'none', 'none']) }, [], 0],
]

/** The tracker decides on the exact key, person and ticket, and in one project. */
async function exact() {
  const { w, ticket, fix } = await changing('wes', 'wes'), { tell, tellOnce } = w.tracker('ann'), told = name => [...w.state(name).notices.values()].map(({ to, ref }) => to + ' ' + ref)
  const about = (key, owned, ref, other) => ({ project, key, to: 'wes', generation: w.state().claims.leases.get(owned).generation, owned, ref, ...(other && { other }) })
  assert.deepEqual([await tell(about('k2', fix, fix)), await tellOnce(about('k1', ticket, fix, 'k2')), await tell(about('k1', ticket, fix))], ['sent', 'sent', 'sent'])
  assert.deepEqual(told(), ['wes ' + fix])
  // A settled key stays settled for a message from before a handover, too.
  assert.equal(await tell({ ...about('k1', ticket, fix), generation: '0' }), 'sent')
  // Another key, and another ticket for the same person.
  assert.deepEqual([await tell(about('k', ticket, fix)), await tell(about('k3', ticket, ticket, 'k2'))], ['sent', 'sent'])
  assert.deepEqual(told(), ['wes ' + fix, 'wes ' + fix, 'wes ' + ticket])
  // The same key and ticket name in another project.
  const other = w.state('other')
  for (const field of ['tickets', 'claims']) other[field] = structuredClone(w.state()[field])
  assert.equal(await tell({ ...about('k1', ticket, fix, 'k2'), project: 'other' }), 'sent')
  assert.deepEqual(told('other'), ['wes ' + fix])
}

/** One message can settle many keys, one after the other. Each step names the people who must have a message after it, and only the log of the storage answers. */
async function settled() {
  const start = async () => {
    const { w, fix } = await changing('wes', 'wes'), x = { w, fix, at: fix, wanted: [] }
    /** `[key, other]` for the person who works on the ticket now. `fault` loses this call before or after the save, and then it is sent again. */
    x.tell = async (key, other, { ref = x.at, fault, entry = other ? 'tellOnce' : 'tell', name = project } = {}) => {
      const { holder: to, generation } = w.state(name).claims.leases.get(ref), send = () => w.tracker('ann')[entry]({ project: name, key, to, generation, owned: ref, ref, ...(other && { other }) })
      if (fault === 'after') assert.equal(await send(), 'sent')
      if (fault) w.restart()
      assert.equal(await send(), 'sent', key)
    }
    /** Nobody is missing and nobody hears twice, and the saved records agree. `person` is new in this step. */
    x.heard = (step, person) => {
      if (person) x.wanted.push(person)
      assert.deepEqual(w.log.map(({ to }) => to), x.wanted, step)
      assert.equal([...w.states.values()].reduce((sum, { notices }) => sum + notices.size, 0), x.wanted.length + (x.before ?? 0), step)
    }
    return x
  }
  const sequences = { chain: [['A'], ['B', 'A'], ['C', 'B'], ['D', 'C']], star: [['A'], ['B', 'A'], ['C', 'A'], ['D', 'A']], back: [['A'], ['B', 'A'], ['C', 'A'], ['D', 'B']] }
  for (const [name, steps] of Object.entries(sequences)) for (const fault of [undefined, 'before', 'after']) for (const move of [false, true]) for (const entry of ['tellOnce', 'tell']) {
    const x = await start(), { w } = x, label = [name, fault, move, entry].join(' ')
    for (const [i, [key, other]] of steps.entries()) {
      // The last two steps come after a first and a second transfer.
      if (move && i > 1) x.at = await w.move(x.at, 'wes', await w.other('next ' + i))
      await x.tell(key, other, { fault, entry })
      x.heard(label + key, i ? undefined : 'wes')
    }
    w.restart()
    // Every settled key stays settled: with a hint, without one, and after Eve took the ticket.
    for (const holder of ['wes', 'eve']) {
      if (holder === 'eve') w.hand(x.at, holder)
      for (const [key, other] of steps) { await x.tell(key); await x.tell(key, other); x.heard(label + holder + key) }
    }
    // Eve has heard of nothing. A new key is a duty of its own, and the next one names it.
    await x.tell('E', 'D')
    x.heard(label + 'E', 'eve')
    await x.tell('F', 'E')
    x.heard(label + 'F')
  }
  // Records of before: one settled key each. Two of them settled the same one for two people.
  for (const person of ['wes', 'ada', 'eve']) {
    const x = await start(), { w, fix } = x, notices = () => w.state().notices, old = to => ({ to, generation: '1', ref: fix, also: 'B' })
    notices().set('A', old('wes')).set('C', old('ada'))
    x.before = 2
    w.hand(fix, person)
    w.restart()
    await x.tell('D', 'B')
    x.heard(person, person === 'eve' ? 'eve' : undefined)
    w.restart()
    for (const key of ['A', 'B', 'C', 'D']) await x.tell(key)
    x.heard(person)
    assert.deepEqual(['A', 'C'].map(key => notices().get(key).also), ['B', 'B'])
    assert.equal(notices().has('D'), person === 'eve')
  }
  // An older host knows only `also` and writes its own key over it. The keys from before stay settled, and its key does, too.
  for (const keep of [true, false]) for (const saved of ['now', 'before']) {
    const x = await start(), { w } = x
    await x.tell('A')
    await x.tell('B', 'A')
    // The first key can be from before the list, too.
    if (saved === 'before') delete w.state().notices.get('A').settled
    await x.tell('C', 'A')
    x.heard('before the older host', 'wes')
    const record = w.state().notices.get('A')
    assert.deepEqual([record.also, record.settled], ['B', ['B', 'C']])
    record.also = 'older'
    // Limit: one that also drops the field leaves only its own key. The next retry of an earlier one is a repeat.
    if (!keep) delete record.settled
    w.restart()
    for (const key of ['older', 'D']) await x.tell(key, 'A')
    w.restart()
    for (const key of ['older', 'D']) await x.tell(key)
    x.heard('the older host')
    for (const key of ['B', 'C']) { await x.tell(key); x.heard(key + ' after the older host', keep ? undefined : 'wes') }
  }
  // These are no repeats. Each one gets a message of its own.
  const x = await start(), { w, fix } = x
  await x.tell('A')
  await x.tell('B', 'A')
  x.heard('A and B', 'wes')
  // A hint that nobody saved settles nothing, also not its own key.
  await x.tell('new', 'never')
  x.heard('never saved', 'wes')
  await x.tell('never')
  x.heard('the hint itself', 'wes')
  await x.tell('another change')
  x.heard('another change', 'wes')
  // The settled key is about another ticket.
  const apart = await w.other('apart')
  w.hand(apart, 'wes')
  await x.tell('apart', 'B', { ref: apart })
  x.heard('another ticket', 'wes')
  // The same names in another project.
  for (const field of ['tickets', 'claims']) w.state('other')[field] = structuredClone(w.state()[field])
  await x.tell('C', 'B', { name: 'other' })
  x.heard('another project', 'wes')
  // No access and an old claim settle nothing and save nothing.
  w.hand(fix, 'eve')
  assert.equal(await w.tracker('ann').tellOnce({ project, key: 'late', to: 'wes', generation: '1', owned: fix, ref: fix, other: 'B' }), 'stale')
  await x.tell('late', 'B')
  x.heard('after the handover', 'eve')
}

/** A tracker names the changes of a duplicate on its survivor only after the close, and on no other ticket. They never count as changes of the survivor. */
async function survivors() {
  const { w, fix } = await changing('wes', 'ada'), shown = async ref => { const found = (await w.tracker('ann').search(project)).tickets.find(ticket => ticket.ref === ref); return found && [found.applied, found.inherited] }
  await w.cover()
  const [[made, change]] = await shown(fix), unrelated = await w.other('unrelated'), to = await w.move(fix, 'ada', undefined, true)
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [[[made, change], undefined], [[], undefined], [[], undefined]])
  assert.equal(await w.move(fix, 'ada', to), to)
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [undefined, [[], [{ ref: fix, change: made }, { ref: fix, change }]], [[], undefined]])
  // The farthest duplicate is first, also if it was made last.
  const { tickets } = w.state(), last = tickets.get(fix), own = JSON.stringify(['own'])
  tickets.get(to).applied.push(own)
  tickets.delete(fix)
  tickets.set(fix, last)
  assert.deepEqual(await shown(await w.move(to, undefined, unrelated)), [[], [{ ref: fix, change: made }, { ref: fix, change }, { ref: to, change: own }]])
  w.merge(unrelated)
  assert.deepEqual((await w.tracker('ann').resolve(project, [...w.state().keys].find(([, ref]) => ref === unrelated)[0])).done.applied, [])
  // An unchanged correction is no news for the worker of its ticket. The worker of the survivor hears once.
  const x = world()
  x.say('Reopen a level')
  const { ticket } = await x.cover()
  x.hand(ticket, 'wes')
  Object.assign(x.state().tickets.get(ticket), { open: false, revision: 'merged' })
  x.say('Reopen a level offline')
  const { ticket: first } = await x.cover()
  x.state().tickets.get(first).applied.push(JSON.stringify(['another request']))
  x.hand(first, 'ada')
  for (const kind of ['paired', 'plain']) assert.equal((await x.cover(kind)).notice, 'sent')
  const told = () => [...x.state().notices.values()].map(({ to }) => to)
  assert.deepEqual(told(), ['wes'])
  await x.move(first, 'eve')
  for (const [kind, login] of [['paired'], ['paired', 'ben'], ['plain']]) await x.cover(kind, login)
  assert.deepEqual(told(), ['wes', 'eve'])
}

/** A change was saved and its reply lost. Its ticket was closed as a duplicate, and nobody asks for the need any more. The survivor alone proves nothing about the request. */
async function evidence() {
  for (const arrived of [true, false]) {
    const w = world()
    w.say('Reopen a level')
    const { ticket } = await w.cover()
    w.say('Reopen it after a crash', [{ workKey: 'reopen', needs: ['autosave'] }])
    const desk = w.desk
    w.desk = kind => { const { tracker, ...rest } = desk(kind); return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, extend: async (...args) => { if (arrived) await tracker.extend(...args); w.ended = true; lost() } } } }
    await assert.rejects(w.cover())
    Object.assign(w, { desk, ended: false })
    const to = await w.move(ticket)
    if (!arrived) w.state().tickets.get(to).needs.push('autosave')
    w.say('Something else', [{ workKey: 'else', needs: ['colours'] }])
    await w.cover()
    w.state().tickets.get(to).consumers = ['O1']
    assert.deepEqual([w.sees(to).superseded, w.unsettled()], [[], 1], String(arrived))
  }
  // The same for a new correction. Its key leads to the survivor, and only its own ticket shows that it arrived.
  for (const moved of [false, true]) {
    const w = world()
    w.say('Reopen a level')
    w.merge((await w.cover()).ticket)
    w.say('Reopen it after a crash', [{ workKey: 'reopen', needs: ['autosave'] }])
    const desk = w.desk
    w.desk = kind => { const { tracker, ...rest } = desk(kind); return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, create: async (...args) => { await tracker.create(...args); w.ended = true; lost() } } } }
    await assert.rejects(w.cover())
    Object.assign(w, { desk, ended: false })
    const [fix] = [...w.state().tickets].find(([, ticket]) => ticket.open), to = moved ? await w.move(fix) : fix
    w.say('Something else', [{ workKey: 'else', needs: ['colours'] }])
    await w.cover()
    w.state().tickets.get(to).consumers = ['O1']
    assert.deepEqual([w.sees(to).superseded, w.sees(to).unknown.includes('autosave')], moved ? [[], true] : [['autosave'], false], 'correction ' + moved)
  }
}

/**
 * A merged survivor covers a correction only if exactly this version was written to it. This check keeps its own log of accepted writes
 * and asks neither Intake nor `applied`. `first` is a new correction, the other one was changed.
 */
async function written() {
  for (const first of [true, false]) for (const early of [true, false]) {
    const w = world(), log = [], desk = w.desk, name = [first ? 'first' : 'changed', early ? 'covered while open' : 'not covered'].join(', ')
    w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked); return { ...rest, tracker: { ...tracker,
      async create(where, key, content, revised) { const answer = await tracker.create(where, key, content, revised); if (answer.kind === 'created') log.push(answer.ref + ' v' + revised?.revision); return answer },
      async extend(target, change, content, key, revised) { const answer = await tracker.extend(target, change, content, key, revised); if (answer === 'extended') log.push(target.ref + ' v' + revised?.revision); return answer } } } }
    w.say('Reopen a level')
    w.merge((await w.cover()).ticket)
    w.say('Reopen a level offline')
    let { ticket: fix } = await w.cover()
    if (!first) { w.say('Reopen a level on a phone'); await w.cover() }
    const now = ' v' + w.version, to = await w.move(fix, 'eve'), open = () => [...w.state().tickets].filter(([, ticket]) => ticket.open && ticket.corrects).map(([ref]) => ref)
    if (early) await w.cover()
    assert.equal(log.includes(to + now), early, name)
    w.merge(to)
    const found = new Set()
    for (const [kind, login] of [['paired'], ['plain', 'ben'], ['older', 'ben'], ['paired']]) found.add((await w.cover(kind, login)).ticket)
    const [last, ...more] = found
    assert.deepEqual([more, log.filter(row => row === last + now).length, open()], [[], 1, early ? [] : [last]], name)
    assert.equal(last === to, early, name)
    // The survivor stays Done. The worker of the new correction ends it, and that is the way out.
    assert.equal(w.state().tickets.get(to).open, false)
    const step = w.ledger.outcomes.get('O1').versions.at(-1).steps[0], { needs: wanted, ...row } = w.state().tickets.get(last), pin = { workKey: 'reopen', ticket: last, generation: row.generation, revision: row.revision }, who = { project, actor: 'eve', grant: 'g' }
    assert.equal(w.state().keys.get(stepKey(project, step)), last, name)
    if (!early) {
      assert.equal(checkPickup({ ...who, ref: 'O1', version: w.version, ...pin }, { ...who, access: 'publish', complete: true, ledger: w.ledger, link: { ...pin, ...row, needs: wanted, project, complete: true } }), 'ready', name)
      w.merge(last)
      for (const login of ['ann', 'ben']) assert.equal((await w.cover('paired', login)).ticket, last, name)
      assert.deepEqual([open(), log.filter(line => line.endsWith(now)).length], [[], 2], name)
    }
  }
}

/** Every change of hands among three people: who had the merged ticket and the correction, and who has the merged ticket and the survivor. The worker of the survivor always hears. */
async function holders() {
  const people = ['dee', 'ada', 'wes'], found = {}
  for (const lose of ['none', 'first', 'second', 'both']) {
    const count = found[lose] = { missed: 0, repeated: 0, late: 0 }
    for (const lead of people) for (const worker of people) for (const next of people) for (const last of people) {
      const { w, ticket, fix } = await changing(lead, worker)
      if (lose !== 'none') w.lose = lose
      await w.cover()
      w.lose = undefined
      w.hand(ticket, next)
      await w.move(fix, last)
      await w.cover()
      await w.cover('paired', 'ben')
      const told = () => w.log.map(({ to }) => to), heard = told()
      if (!heard.includes(last)) count.missed++
      if (new Set(heard).size < heard.length) count.repeated++
      w.hand(ticket, 'zoe')
      await w.cover()
      if (told().length > heard.length) count.late++
    }
  }
  assert.deepEqual(found, { none: { missed: 0, repeated: 18, late: 0 }, first: { missed: 0, repeated: 0, late: 0 }, second: { missed: 0, repeated: 18, late: 0 }, both: { missed: 0, repeated: 0, late: 0 } })
}

/** The survivor is finished and has an open correction. Each later change goes to that one, whoever covers and whatever reply is lost. */
async function later() {
  for (const words of [['B', 'C', 'D'], ['A', 'B', 'A']]) for (const lose of [undefined, 'create', 'extend']) {
    const w = world(), desk = w.desk, name = words.join('') + ' ' + lose, open = () => [...w.state().tickets].filter(([, ticket]) => ticket.open && ticket.corrects)
    // The reply of one write is lost, and its host has no grant any more.
    w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked), call = kind => async (...args) => { const answer = await tracker[kind](...args); if (w.gone === kind) { w.gone = undefined; w.ended = true; lost() } return answer }
      return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, create: call('create'), extend: call('extend') } } }
    const cover = async (login, kind) => { w.gone = kind; if (kind) { assert.notEqual((await w.ask('paired', login)).kind, 'covered', name); assert.equal(w.ended, true, name); w.ended = false } else return (await w.cover('paired', login)).ticket }
    w.say('A')
    w.merge(await cover())
    // The first version of the correction names the merged ticket, and the later ones name its survivor.
    w.say('X')
    await cover()
    w.say('Y')
    const to = await w.move(await cover(), 'eve')
    w.merge(to)
    // With a lost reply, the check changes before anybody covers again.
    await cover('ann', lose === 'create' ? lose : undefined)
    const [[fix, { corrects }]] = open()
    assert.equal(corrects, to, name)
    w.hand(fix, 'nia')
    for (const [i, word] of words.entries()) {
      w.say(word)
      if (i === 1 && lose === 'extend') await cover('ann', 'extend')
      else for (const login of ['ann', 'ben']) assert.equal(await cover(login), fix, name)
      assert.deepEqual(open().map(([ref]) => ref), [fix], name)
    }
    const heard = [...w.state().notices.values()].filter(({ to }) => to === 'nia').length
    // A change whose host ended before the notice, and that was replaced before the next cover, is old when somebody covers again.
    assert.equal(heard, lose === 'extend' ? 2 : 3, name)
    // After it is finished, the next change gets one new correction of the same survivor.
    w.merge(fix)
    w.say('Z')
    const next = await cover('ben')
    assert.deepEqual([next === fix, await cover(), open().map(([, ticket]) => ticket.corrects)], [false, next, [to]], name)
  }
}

/** The notice under the key of the survivor is sent only while its change is current and this worker has none. */
async function owed() {
  // Ada heard on the correction, the survivor is with Eve, and nobody has covered since.
  const start = async () => { const x = await changing('wes', 'ada'); await x.w.cover(); const to = await x.w.move(x.fix, 'eve'); return { ...x, to, sent: () => [...x.w.state().notices].filter(([key]) => key.startsWith('["' + to + '",')).map(([key, { to: who }]) => who + ' v' + JSON.parse(JSON.parse(JSON.parse(key)[1])[0])[4]) } }
  const { w, ticket, to, sent } = await start()
  await w.cover()
  assert.deepEqual(sent(), ['eve v3'])
  // Settled. Another login, a handover of either ticket and the end of the survivor add nothing.
  for (const act of [() => {}, () => w.hand(ticket, 'dee'), () => w.hand(to, 'kim'), () => w.merge(to)]) { act(); for (const login of ['ann', 'ben']) await w.cover('paired', login) }
  assert.deepEqual(sent(), ['eve v3'])
  // Replaced before the next cover. The survivor had the new change first, so Eve hears of that one only, and the old version is refused.
  const x = await start()
  x.w.say('Reopen a level on a watch')
  await x.w.cover()
  x.w.version--
  assert.equal((await x.w.ask()).kind, 'stale')
  assert.deepEqual([x.sent(), [...x.w.state().notices].filter(([, { to }]) => to === 'eve').map(([key]) => JSON.parse(JSON.parse(JSON.parse(key)[1])[0])[4])], [[], ['4']])
  // Withdrawn, or the step is no longer asked for.
  for (const end of [w => w.withdraw(), w => w.say('Something else', [{ workKey: 'else', needs: ['colours'] }])]) {
    const y = await start()
    end(y.w)
    for (const login of ['ann', 'ben']) await y.w.ask('paired', login)
    assert.deepEqual(y.sent(), [])
  }
}

/** Random orders of changes, covers, closes, merges and handovers, with lost writes and notices. The open corrections are counted in the storage of the tracker. */
async function generated() {
  let most = 0, made = 0, closes = 0, ends = 0
  for (let seed = 1; seed <= 300; seed++) {
    let state = seed, gone
    const random = () => (state = Math.imul(state, 48271) % 2147483647 >>> 0) / 4294967296, pick = list => list[Math.floor(random() * list.length)]
    const w = world(), desk = w.desk, people = ['dee', 'ada', 'wes', 'eve', undefined], count = () => [...w.state().tickets].filter(([, ticket]) => ticket.open && ticket.corrects)
    // One write is lost before or after it is saved, and then this host has no grant.
    w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked); let ended
      const call = kind => async (...args) => { const fault = gone; gone = undefined; if (fault === 'before') { ended = true; lost() } const answer = await tracker[kind](...args); if (fault === 'after') { ended = true; lost() } return answer }
      return { ...rest, grant: () => ended ? undefined : 1, tracker: { ...tracker, create: call('create'), extend: call('extend') } } }
    w.say('A')
    w.merge((await w.cover()).ticket)
    for (let i = 0; i < 16; i++) {
      const act = random(), [[ref] = []] = count()
      if (act < 0.3) w.say(pick(['A', 'B', 'C']))
      else if (act < 0.6) { gone = pick([undefined, undefined, 'before', 'after']); w.lose = pick([undefined, undefined, 'first', 'second']); await w.ask('paired', pick(['ann', 'ben'])); gone = w.lose = undefined }
      else if (act < 0.75 && ref) { const to = await w.other('other ' + i); closes++; await w.move(ref, pick(people), to) }
      else if (act < 0.9 && ref) { ends++; w.hand(ref); w.merge(ref) }
      else for (const name of w.state().tickets.keys()) w.hand(name, pick(people))
      most = Math.max(most, count().length)
      made += count().length
    }
  }
  assert.equal(most, 1)
  assert.ok(made > 1000 && closes > 200 && ends > 200, [made, closes, ends].join(' '))
}

/** What cannot be read stays open, and nothing is written for it. */
async function unknown() {
  const start = async () => { const w = world(); w.say('Reopen a level'); const { ticket } = await w.cover(); w.merge(ticket); w.say('Reopen a level offline'); const { ticket: fix } = await w.cover(), to = await w.move(fix, 'eve'); return { w, ticket, fix, to } }
  const size = w => JSON.stringify([...w.state().tickets].map(([ref, { applied, revision }]) => [ref, applied, revision]))
  const over = (w, change) => { const desk = w.desk; w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, ...change(own.tracker) } } } }
  // A merged survivor whose saved changes this host cannot see, and a lookup that fails.
  for (const [hide, why] of [[found => ({ ...found, done: { needs: found.done.needs } }), 'outcome unknown'], [() => 'unknown', 'outcome unknown']]) {
    const { w, to } = await start()
    w.merge(to)
    const before = size(w)
    over(w, tracker => ({ resolve: async (...asked) => { const found = await tracker.resolve(...asked); return found?.ref === to ? hide(found) : found } }))
    for (const login of ['ann', 'ben']) { const { kind, outcome } = await w.ask('paired', login); assert.deepEqual([kind, outcome.steps[0].why, size(w)], ['pending', why, before]) }
  }
  // A tracker that leads back to a ticket which the search has passed.
  const { w, ticket, to } = await start()
  w.merge(to)
  const before = size(w)
  over(w, tracker => ({ resolve: async (where, key) => { const found = await tracker.resolve(where, key); return found ?? (key.includes('"correction","' + to + '"') ? { ref: ticket, done: { needs: w.state().tickets.get(ticket).needs, applied: [] } } : null) } }))
  for (const login of ['ann', 'ben']) { const { kind, outcome } = await w.ask('paired', login); assert.deepEqual([kind, outcome.steps[0].why, size(w)], ['pending', 'finished without this', before]) }
}

/** Corrections from before their name was saved, and direct callers that do not say what changed. */
async function older() {
  const start = async () => { const w = world(); w.say('Reopen a level'); const { ticket } = await w.cover(); w.hand(ticket, 'wes'); w.merge(ticket); w.say('Reopen a level offline'); const { ticket: fix } = await w.cover(); w.state().tickets.get(fix).applied = []; w.hand(fix, 'ada'); return { w, ticket, fix } }
  // An open one gets the change once, with one notice for its worker.
  const { w, fix } = await start()
  for (const login of ['ann', 'ben', 'ann']) assert.equal((await w.cover('paired', login)).ticket, fix)
  assert.deepEqual([w.state().tickets.get(fix).applied.length, [...w.state().notices.values()].map(({ to }) => to)], [1, ['wes', 'ada']])
  // A merged one shows nothing, so it gets one correction.
  const { w: x, fix: done } = await start()
  x.merge(done)
  const found = new Set()
  for (const login of ['ann', 'ben', 'ann']) found.add((await x.cover('paired', login)).ticket)
  assert.deepEqual([...found].map(ref => x.state().tickets.get(ref).corrects), [done])
  // A direct caller without `revised` is told what it was told before.
  const y = world(), old = await y.other('old'), direct = { project, actor: 'ann', workKey: 'reopen', needs, consumer: 'direct', corrects: { ref: old, command: 'layout', revision: '1' } }
  y.hand(old, 'wes')
  y.merge(old)
  const call = () => submitIntake(direct, { ...y.desk(), recorded: async () => true, tracker: { ...y.tracker('ann'), create: async (where, key, content, ...rest) => { assert.deepEqual(rest, []); const ref = 'T' + ++y.count; y.state().tickets.set(ref, { generation: 'g', revision: 'r' + y.count, open: true, needs: [...content.needs], consumers: [content.consumer], applied: [], corrects: old, rows: [] }); y.state().keys.set(key, ref); return { kind: 'created', ref } } } })
  const { kind, ref } = await call(), to = await y.move(ref, 'eve'), before = JSON.stringify(y.state().tickets.get(to))
  assert.equal(kind, 'created')
  assert.deepEqual(await call(), { kind: 'already there', ref: to, notice: 'sent' })
  y.merge(to)
  assert.deepEqual(await call(), { kind: 'already there', ref: to, notice: 'sent' })
  assert.deepEqual([JSON.parse(before).applied, y.state().tickets.get(to).applied, [...y.state().notices.values()].map(({ to }) => to)], [[], [], ['wes']])
}

/** Only the notices of a changed correction and of a change from a duplicate name another one. Everything else has the fields of before. */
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
  assert.deepEqual(x.sent.splice(0).map(fields), [plain])
  // The same change after its ticket was closed as a duplicate.
  await x.move([...x.state().tickets.keys()][0], 'wes')
  await x.cover('plain')
  assert.deepEqual(x.sent.map(fields), [[...plain, 'other'].sort()])
}

test('one person hears of a changed correction or a moved change once, whichever desk of one shared tracker tells them', async () => {
  const failed = []
  for (const [name, merged, worker, act, told] of rows) {
    const { w, ticket, fix } = await changing(merged, worker)
    await act({ w, ticket, fix }).catch(error => failed.push(name + ' | ' + error.message))
    const heard = w.log.map(({ to, ref }) => to + ' ' + (ref === fix ? 'fix' : 'moved'))
    if (w.lose || JSON.stringify(heard) !== JSON.stringify(told)) failed.push(name + ' | ' + heard.join(', '))
  }
  for (const [name, wanted, act, told, corrections] of moves) {
    const x = await open(wanted)
    await act(x).catch(error => failed.push(name + ' | ' + error.message))
    const left = [...x.w.state().tickets.values()].filter(ticket => ticket.open && ticket.corrects).length
    if (x.w.lose || JSON.stringify([x.told(), left]) !== JSON.stringify([told, corrections])) failed.push(name + ' | ' + x.told().join(', ') + ' | corrections ' + left)
  }
  for (const run of [exact, settled, survivors, holders, owed, written, later, generated, unknown, older, evidence, shapes]) await run().catch(error => failed.push(run.name + ' | ' + error.message))
  assert.deepEqual([rows.length, moves.length], [40, 25])
  assert.deepEqual(failed, [])
})
