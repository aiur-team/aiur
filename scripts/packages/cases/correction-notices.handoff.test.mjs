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

/** One storage with a record for each project. A paired desk has `tellOnce`, a plain one has only `tell`, a dropping one passes on just the fields that it knows, a single one knows `other` and not `earlier`, and the tracker of an older one has no `inherited`. */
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
    const tellOnce = kind === 'single' ? ({ earlier, ...message }) => tracker.tellOnce(message) : tracker.tellOnce
    return { tracker, tell: call(tell), ...(['paired', 'older', 'single'].includes(kind) && { tellOnce: call(tellOnce) }), grant: () => 1, approve: async () => true, covers: (wanted, ticket) => wanted.filter(need => ticket.needs.includes(need)) }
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
  ['told as holder of the merged ticket, handed over, then works on the survivor', 'wes', undefined, async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'wes'); w.hand(ticket, 'dee'); await w.cover(); await w.cover() }, ['wes fix']],
  ['told as worker of the survivor, then takes the merged ticket', undefined, 'ada', async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'eve'); await w.cover(); w.hand(ticket, 'eve'); await w.cover(); await w.cover() }, ['ada fix', 'eve moved']],
  ['told as worker of the correction, and as holder of the merged ticket after a move', undefined, 'ada', async ({ w, ticket, fix }) => { await w.cover(); const to = await w.move(fix, 'eve'); await w.cover(); await w.move(to, 'dee', await w.other('third')); w.hand(ticket, 'eve'); await w.cover(); await w.cover() }, ['ada fix', 'eve moved', 'dee moved']],
  ['limit: told as holder on the survivor by a host that passes on one name only', 'wes', undefined, async ({ w, ticket, fix }) => { await w.cover(); await w.move(fix, 'wes'); w.hand(ticket, 'dee'); await w.cover('single'); await w.cover() }, ['wes fix', 'wes moved']],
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
  ['Ada on F, Eve on T and U', , async x => { await x.cover(); await x.move('eve'); await x.cover(); await x.move('eve'); await x.cover(); await x.cover() }, ['ada F', 'eve T'], 0],
  ['Ada on F, Eve on T, Ada on U', , async x => { await x.cover(); await x.move('eve'); await x.cover(); await x.move('ada'); await x.cover(); await x.cover('plain') }, ['ada F', 'eve T'], 0],
  ['Ada on F, Eve on T, Dee on U', , async x => { await x.cover(); await x.move('eve'); await x.cover(); await x.move('dee'); await x.cover(); await x.cover('plain') }, ['ada F', 'eve T', 'dee U'], 0],
  // The notice is lost and its ticket is merged. The next cover sends it with the first key, to the holder of now.
  ['lost on F, F itself merged', , async x => { await lostCall(x); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'sent', 'sent']) }, ['ada F'], 0],
  ['the same with a changed need', [...needs, 'autosave'], async x => { await lostCall(x); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'sent', 'sent']) }, ['ada F'], 0],
  ['reply lost on F, F itself merged', , async x => { x.w.lose = 'reply'; await x.cover(); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'sent', 'sent']) }, ['ada F'], 0],
  ['told on F, F merged and handed over', , async x => { await x.cover(); x.w.hand(x.F, 'eve'); await merged(x) }, ['ada F'], 0],
  ['lost on F, F merged and handed over', , async x => { await lostCall(x); x.w.hand(x.F, 'eve'); await merged(x); x.w.hand(x.F, 'dee'); await x.cover() }, ['eve F'], 0],
  ['lost on T after a move, T itself merged', , async x => { await x.cover(); await x.move('eve'); await lostCall(x); await merged(x) }, ['ada F', 'eve T'], 0],
  // Nobody has the ticket when the change reaches the survivor. Ada was not told on F, and that stays in sight.
  ['lost on F, Ada leaves, T has nobody', , async x => { await lostCall(x); await x.move(); await x.cover(); await merged(x); assert.deepEqual(x.answers, Array(4).fill('not confirmed')) }, [], 0],
  ['the same with a tracker that names no duplicates', , async x => { await lostCall(x); await x.move(); await x.cover('older'); await x.cover('older'); assert.deepEqual(x.answers, Array(3).fill('not confirmed')) }, [], 0],
  // The write to T fails before its save. The open notice was known before, so that says nothing new about it.
  ...['older', 'paired'].flatMap(kind => [false, true].map(reworded => ['lost on F, Ada leaves, the write to T fails once, ' + kind + (reworded ? ', new words' : ''), , async x => {
    await lostCall(x)
    await x.move()
    const { w } = x, desk = w.desk
    // The same request in a new version. Its own step has no answer yet.
    if (reworded) w.say('Reopen a level offline')
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, extend: lost } } }
    const { kind: answer, outcome } = await w.ask(kind)
    assert.deepEqual([answer, outcome.steps[0].notice], ['pending', reworded ? undefined : 'not confirmed'])
    w.desk = desk
    for (let i = 0; i < 2; i++) await x.cover(kind)
    assert.deepEqual(x.answers, Array(3).fill('not confirmed'))
    w.hand(x.last, 'eve')
    await x.cover(kind)
    assert.equal(x.answers.at(-1), 'sent')
  }, ['eve T'], 0])),
  // Settled, and then a write fails in a version with new words. The notice from before is no open question any more.
  ...['older', 'paired'].map(kind => ['lost on F, told there, then new words and a failed write to T, ' + kind, , async x => {
    await lostCall(x)
    await x.cover(kind)
    await x.move()
    const { w } = x, desk = w.desk
    w.say('Reopen a level offline')
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, extend: lost } } }
    assert.equal((await w.ask(kind)).kind, 'pending')
    w.desk = desk
    for (let i = 0; i < 2; i++) await x.cover(kind)
    // The interrupted step is unclear, with the duplicate in sight and with a tracker that does not name any.
    assert.deepEqual(x.answers, ['not confirmed', 'sent', 'not confirmed', 'not confirmed'])
    w.say('Reopen a level on a phone')
    await x.cover(kind)
    assert.equal(x.answers.at(-1), 'none')
  }, ['ada F'], 0]),
  // The change gets a ticket of its own. Its worker reads it at pickup, so nothing is open there.
  ['lost on F, T merged without the change, and nobody has a ticket', , async x => { await lostCall(x); await x.move(); await merged(x); assert.deepEqual(x.answers, ['not confirmed', 'none', 'none']) }, [], 1],
  // Known limits: one notice too many.
  ['limit: Ada on F, Eve on T and U, a host that passes on one name only', , async x => { await x.cover(); await x.move('eve'); await x.cover(); await x.move('eve'); await x.cover('single'); await x.cover() }, ['ada F', 'eve T', 'eve U'], 0],
  ['limit: a desk that drops the hint', , async x => { await x.cover(); await x.move('ada'); await x.cover('dropping'); await x.cover() }, ['ada F', 'ada T'], 0],
  ['limit: a tracker without `inherited`', , async x => { await x.cover(); await x.move('ada'); await x.cover('older'); await x.cover() }, ['ada F', 'ada T'], 0],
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
  // The list alone is enough, and a saved notice is found at any place in it.
  await w.tracker('ann').tell({ project, key: 'listed', to: 'wes', generation: w.state().claims.leases.get(fix).generation, owned: fix, ref: fix, earlier: ['nobody saved this', 'B'] })
  x.heard('a list without one name')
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
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [[[made, change], []], [[], []], [[], []]])
  assert.equal(await w.move(fix, 'ada', to), to)
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [undefined, [[], [{ ref: fix, change: made }, { ref: fix, change }]], [[], []]])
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
  assert.deepEqual(found, { none: { missed: 0, repeated: 0, late: 0 }, first: { missed: 0, repeated: 0, late: 0 }, second: { missed: 0, repeated: 0, late: 0 }, both: { missed: 0, repeated: 0, late: 0 } })
}

/**
 * Every way to hand three and four tickets in a row among three people, for an ordinary ticket and for a correction. Ada has the merged ticket, because each way also exists with the names exchanged.
 * One call for a worker can be lost, before or after its save. The wanted list asks neither Intake nor the tracker: whoever had the ticket at a cover that arrived must hear, once.
 */
async function histories() {
  const people = ['ada', 'eve', 'dee'], count = async (kind, size, lead, lose, at) => {
    const found = { ways: 0, missed: 0, repeated: 0 }
    for (let way = 0; way < 3 ** size; way++) {
      const who = Array.from({ length: size }, (_, i) => people[Math.floor(way / 3 ** i) % 3]), wanted = new Set()
      const x = lead ? await changing(lead, who[0]) : await open(), { w } = x
      let last = lead ? x.fix : x.F
      if (!lead) w.hand(last, who[0])
      for (const [i, person] of who.entries()) {
        if (i) last = await w.move(last, person, await w.other('next ' + i))
        if (i === at) w.lose = lose
        await w.cover(kind)
        assert.equal(w.lose, undefined)
        if (lead) wanted.add(lead)
        if (i !== at || lose === 'reply') wanted.add(person)
      }
      w.restart()
      for (const login of ['ann', 'ben']) await w.cover(kind, login)
      wanted.add(who.at(-1))
      const heard = w.log.map(({ to }) => to), name = [kind, lead, lose, at, ...who].join(' ')
      found.ways++
      if (new Set(heard).size < heard.length) found.repeated++
      for (const person of wanted) if (!heard.includes(person)) found.missed++
      assert.deepEqual(heard.filter(person => !wanted.has(person)), [], name)
      if (kind === 'paired' && !lead && !lose && size === 3 && way % 3 === 0 && who[1] === 'eve') assert.equal(heard.length, who[2] === 'dee' ? 3 : 2, name)
    }
    return found
  }
  for (const size of [3, 4]) for (const lead of [undefined, 'ada']) for (const [lose, at] of [[], ['second', 1], ...(size === 4 ? [['second', 2]] : [['second', 0], ['second', 2]]), ...(lead ? [] : [['reply', 1]])])
    assert.deepEqual(await count('paired', size, lead, lose, at), { ways: 3 ** size, missed: 0, repeated: 0 }, [size, lead, lose, at].join(' '))
  // Limits: a host that passes on one name only, and a tracker that names no duplicates. On an ordinary ticket nobody is missed, and some hear again.
  assert.deepEqual([await count('single', 3), await count('single', 4), await count('older', 3), await count('older', 4)], [{ ways: 27, missed: 0, repeated: 6 }, { ways: 81, missed: 0, repeated: 42 }, { ways: 27, missed: 0, repeated: 21 }, { ways: 81, missed: 0, repeated: 81 }])
}

/**
 * What a cover says about the notice when nobody has the ticket any more. Applied and told are two things: the step is covered each time.
 * The records do not say whether somebody had the ticket, so some answers are more careful than they had to be. `extra` marks those.
 */
async function uncertain() {
  const found = []
  for (const worker of ['none', 'left', 'stays']) for (const fault of ['none', 'before the write', 'after the write', ...(worker === 'none' ? [] : ['call lost', 'reply lost', 'repeat lost'])]) for (const end of ['open', 'merged']) {
    const x = await open(), { w } = x, desk = w.desk
    w.hand(x.F, worker === 'none' ? undefined : 'ada')
    if (fault.endsWith('write')) w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked); return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, extend: async (...args) => { if (fault === 'after the write') await tracker.extend(...args); w.ended = true; lost() } } } }
    if (fault === 'repeat lost') await w.cover()
    if (fault === 'call lost' || fault === 'repeat lost') w.lose = 'second'
    if (fault === 'reply lost') w.lose = 'reply'
    await w.ask()
    Object.assign(w, { desk, ended: false, lose: undefined })
    const before = w.log.length
    if (worker === 'left') w.hand(x.F)
    // Without the write there is nothing that a merge could finish.
    if (end === 'merged' && fault !== 'before the write') w.merge(x.F)
    const answers = new Set()
    for (const login of ['ann', 'ben', 'ann']) { answers.add((await w.cover('paired', login)).notice ?? 'quiet'); w.restart() }
    const missing = worker === 'left' && !before
    found.push([worker, fault, end, [...answers].join(' then '), w.log.length, ...(answers.has('not confirmed') && !missing ? ['extra'] : [])].join(' | '))
  }
  const both = (line, ...rest) => ['open', 'merged'].map(end => [line, end, ...rest].join(' | '))
  assert.deepEqual(found, [
    // A new change is no open question, and the first answer says so. Somebody who takes the ticket later still hears.
    ...both('none | none', 'quiet', 0), ...both('none | before the write', 'quiet', 0),
    // These two cannot be told apart from the two with the same fault below. Nobody was missed here.
    ...both('none | after the write', 'not confirmed', 0, 'extra'),
    ...both('left | none', 'quiet', 1), ...both('left | before the write', 'quiet', 0), ...both('left | after the write', 'not confirmed', 0), ...both('left | call lost', 'not confirmed', 0),
    // The notice was saved, and only the last answer about it was lost. Without a holder nobody can ask again with the same key.
    ...both('left | reply lost', 'not confirmed', 1, 'extra'), ...both('left | repeat lost', 'not confirmed', 1, 'extra'),
    ...['none', 'before the write', 'after the write', 'call lost', 'reply lost', 'repeat lost'].flatMap(fault => both('stays | ' + fault, 'sent', 1)),
  ])
  // The pair itself: one ticket had a worker and the other one never had. Everything that a cover reads is the same.
  const pair = []
  for (const worker of ['ada', undefined]) {
    const x = await open(), { w } = x, desk = w.desk
    w.hand(x.F, worker)
    w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked); return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, extend: async (...args) => { await tracker.extend(...args); w.ended = true; lost() } } } }
    await w.ask()
    Object.assign(w, { desk, ended: false })
    w.hand(x.F)
    // The same after a move. The survivor gets the change now, and its duplicate had it before.
    const moved = structuredClone({ states: w.states, ledger: w.ledger, count: w.count })
    const restore = ({ ledger, ...rest }) => { Object.assign(w, rest); for (const name of ['messages', 'outcomes']) { w.ledger[name].clear(); for (const [key, value] of ledger[name]) w.ledger[name].set(key, value) } }
    await x.move()
    assert.equal((await w.cover()).notice, 'not confirmed')
    assert.equal(w.state().tickets.get(x.last).applied.length, 1)
    restore(moved)
    const { tickets, keys, notices } = w.state(), plain = text => JSON.stringify(text, (_, value) => value instanceof Map ? [...value] : value).replace(/"[gr]\d+"/g, '""')
    pair.push([plain([w.ledger, tickets, keys, notices]), (await w.cover()).notice])
    // New words alone change nothing about it. The next holder hears once, and then nothing is open.
    w.say('Reopen a level offline', [{ workKey: 'reopen', needs }])
    assert.equal((await w.cover()).notice, 'not confirmed')
    w.hand(x.F, 'eve')
    assert.equal((await w.cover()).notice, 'sent')
    w.hand(x.F)
    assert.equal((await w.cover()).notice, undefined)
    // Another change is a new request.
    w.say('Reopen a level on a phone')
    assert.equal((await w.cover()).notice, undefined)
    assert.equal(w.log.length, 1)
  }
  assert.deepEqual(pair[0], pair[1])
  assert.equal(pair[0][1], 'not confirmed')
  // The holder of the merged ticket was not told and left. A notice for the worker of the correction does not settle that.
  const { w, ticket } = await changing('wes', 'ada')
  w.lose = 'first'
  await w.cover()
  w.hand(ticket)
  for (const login of ['ann', 'ben']) assert.equal((await w.cover('paired', login)).notice, 'not confirmed')
  assert.deepEqual(w.log.map(({ to }) => to), ['ada'])
  // The other way round: the worker of the correction was not told and left, and the holder of the merged ticket has heard.
  const v = await changing('wes', 'ada')
  v.w.lose = 'second'
  await v.w.cover()
  v.w.hand(v.fix)
  for (const login of ['ann', 'ben']) assert.equal((await v.w.cover('paired', login)).notice, 'not confirmed')
  assert.deepEqual(v.w.log.map(({ to }) => to), ['wes'])
  // An unclear read about the holder never counts as an answer. "Nobody" is not an answer either if a notice is open.
  const reads = { error: () => { throw new Error('read failed') }, missing: () => undefined, unknown: () => 'unknown', nobody: () => null }
  for (const [kind, read] of Object.entries(reads)) for (const end of ['open', 'merged']) for (const before of ['not confirmed', 'sent', 'new']) {
    const x = await open(), { w } = x, desk = w.desk, name = [kind, end, before].join(' ')
    if (before === 'not confirmed') await lostCall(x)
    if (before === 'sent') await x.cover()
    if (end === 'merged') { if (before === 'new') continue; w.merge(x.F) }
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, owner: async () => read() } } }
    const first = await w.ask(), again = await w.ask(), said = ({ kind, outcome: { steps: [{ notice, why }] } }) => [kind, kind === 'covered' ? notice : why]
    const wanted = kind === 'error' ? ['pending', 'outcome unknown'] : ['covered', kind !== 'nobody' || before === 'not confirmed' ? 'not confirmed' : undefined]
    assert.deepEqual([said(first), said(again)], [wanted, wanted], name)
    // A clear read later settles it, with one notice at most.
    w.desk = desk
    assert.equal((await w.cover()).notice, 'sent', name)
    assert.equal(w.log.length, 1, name)
  }
  // The same for the holder of the merged ticket, while the worker of the correction is told.
  for (const claim of [undefined, 'unknown', null]) {
    const { w, ticket } = await changing('wes', 'ada'), desk = w.desk
    w.lose = 'first'
    await w.cover()
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, finished: async (...args) => { const found = await own.tracker.finished(...args); return found && { ...found, claim } } } } }
    for (let i = 0; i < 2; i++) assert.equal((await w.cover()).notice, 'not confirmed', String(claim))
    w.desk = desk
    assert.equal((await w.cover()).notice, 'sent')
    assert.deepEqual(w.log.map(({ to }) => to), ['ada', 'wes'])
    w.hand(ticket)
    assert.equal((await w.cover()).notice, 'sent')
  }
  // A direct caller that does not say what changed gets the answers of before, also for an unclear read.
  const z = world(), old = await z.other('old'), made = await z.other('made')
  z.merge(old)
  const tracker = { ...z.tracker('ann'), resolve: async () => ({ ref: made, done: { needs } }), finished: async () => ({ revision: 'merged' }) }
  assert.deepEqual(await submitIntake({ project, actor: 'ann', workKey: 'reopen', needs, consumer: 'direct', corrects: { ref: old, command: 'layout', revision: '1' } }, { ...z.desk(), tracker, recorded: async () => true }), { kind: 'already there', ref: made })
  // Extra: here nobody had the merged ticket, and the lost call was for the worker, who has heard since. The record does not say which call it was.
  const y = await changing('wes', 'ada')
  y.w.hand(y.ticket)
  assert.equal((await y.w.cover()).notice, 'sent')
  y.w.say('Reopen a level on a watch')
  y.w.lose = 'second'
  for (let i = 0; i < 2; i++) assert.equal((await y.w.cover()).notice, 'not confirmed')
  assert.deepEqual(y.w.log.map(({ to }) => to), ['ada', 'ada'])
}

/**
 * A change is interrupted, and then nobody has its ticket. Whoever reads first, a tracker with `inherited` or one without it, the open question stays for the next reader.
 * Only a write that is known to be the first one answers it. Every way writes the change at most once and saves no further notice before the next holder, who gets one.
 */
async function readers() {
  for (const corrected of [false, true]) for (const moved of [true, false]) for (const order of [['older', 'older'], ['older', 'paired'], ['paired', 'older'], ['paired', 'paired']])
    for (const worker of ['ada', undefined]) for (const fault of ['none', 'before', 'after', ...(worker ? ['call', 'reply'] : [])]) {
      const x = corrected ? await changing('wes', worker ?? 'ada') : await open(), { w } = x, from = x.fix ?? x.F, desk = w.desk, name = [corrected, moved, ...order, worker, fault].join(' ')
      if (corrected) w.hand(x.ticket)
      w.hand(from, worker)
      // The host ends before the tracker saves the change, or after that.
      if (fault === 'before' || fault === 'after') w.desk = (...asked) => { const { tracker, ...rest } = desk(...asked); return { ...rest, grant: () => w.ended ? undefined : 1, tracker: { ...tracker, extend: async (...args) => { if (fault === 'after') await tracker.extend(...args); w.ended = true; lost() } } } }
      w.lose = { call: 'second', reply: 'reply' }[fault]
      await w.ask()
      assert.equal(w.lose, undefined, name)
      let writes = 0
      Object.assign(w, { ended: false, desk: (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, extend: (...args) => { writes++; return own.tracker.extend(...args) } } } } })
      w.hand(from)
      const ref = moved ? await w.move(from) : from, heard = w.log.length, answers = []
      for (const kind of order) answers.push((await w.cover(kind)).notice ?? 'quiet')
      const unclear = fault !== 'none' && !(fault === 'before' && order[0] === 'paired')
      assert.deepEqual([answers, writes, w.log.length], [Array(2).fill(unclear ? 'not confirmed' : 'quiet'), moved || fault === 'before' ? 1 : 0, heard], name)
      // For a correction somebody must hold the merged ticket, too, before the answer can end.
      for (const one of corrected ? [x.ticket, ref] : [ref]) w.hand(one, 'eve')
      for (let i = 0; i < 2; i++) assert.equal((await w.cover()).notice, 'sent', name)
      assert.deepEqual([writes <= 1, w.log.slice(heard).map(({ to }) => to)], [true, corrected || moved || !heard ? ['eve'] : []], name)
    }
}

/** The holder of one finished ticket cannot be read for a while. Only that step waits, nobody is guessed, and a later read settles what is open. */
async function unread() {
  for (const settled of [false, true]) {
    const w = world(), desk = w.desk, two = [{ workKey: 'reopen', needs }, { workKey: 'save', needs: ['autosave'] }], said = ({ kind, outcome, ready }) => [kind, outcome.steps.map(({ notice, why }) => why ?? notice), ready]
    w.say('Reopen a level', two)
    const { outcome: { steps } } = await w.ask(), [one, other] = steps.map(({ ticket }) => ticket)
    w.hand(one, 'ada')
    w.hand(other, 'dee')
    w.say('Reopen a level offline', two)
    if (!settled) w.lose = 'second'
    await w.ask()
    w.merge(one)
    // The other ticket is closed as a duplicate, so its step has a write and a notice of its own to do during the failure.
    const next = await w.move(other, 'kim', await w.other('next')), before = w.log.length
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, owner: async (where, ref) => ref === one ? lost() : own.tracker.owner(where, ref) } } }
    for (const login of ['ann', 'ben']) assert.deepEqual(said(await w.ask('paired', login)), ['pending', ['outcome unknown', 'sent'], ['save']])
    // No notice to a guessed person, such as the one who had it before.
    assert.deepEqual(w.log.slice(before).map(({ to, ref }) => [to, ref]), [['kim', next]])
    w.hand(one, 'eve')
    w.desk = desk
    for (const login of ['ann', 'ben']) assert.deepEqual(said(await w.ask('paired', login)), ['covered', ['sent', 'sent'], undefined])
    // A settled duty stays quiet, and a missing one goes to the holder of now.
    assert.deepEqual(w.log.map(({ to, ref }) => to + ' ' + (ref === one ? 'one' : ref === other ? 'other' : 'next')), settled ? ['ada one', 'dee other', 'kim next'] : ['dee other', 'kim next', 'eve one'])
  }
}

/** A look for an old request tells nobody about it, also if the tracker knows an earlier notice. What is still owed goes out with the cover itself. */
async function looked() {
  for (const words of ['Reopen a level on a phone', 'Reopen a level offline']) for (const kind of ['paired', 'plain']) {
    const x = await open(), { w } = x, desk = w.desk, version = ({ key }) => JSON.parse(JSON.parse(key)[1])[3]
    await x.cover(kind)
    await x.move('dee')
    // The change reaches T, and then its holder cannot be read.
    w.desk = (...asked) => { const own = desk(...asked); return { ...own, tracker: { ...own.tracker, owner: lost } } }
    assert.equal((await w.ask(kind)).kind, 'pending')
    w.desk = desk
    w.say(words)
    for (let i = 0; i < 2; i++) assert.equal((await w.cover(kind)).notice, 'sent')
    // The same request with new words is still owed to Dee. Another one replaces it.
    assert.deepEqual(w.log.map(one => one.to + ' v' + version(one)), ['ada v2', words.endsWith('phone') ? 'dee v3' : 'dee v2'], words + ' ' + kind)
    assert.equal(w.unsettled(), 0)
  }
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
  for (const run of [exact, settled, survivors, holders, histories, uncertain, readers, unread, looked, owed, written, later, generated, unknown, older, evidence, shapes]) await run().catch(error => failed.push(run.name + ' | ' + error.message))
  assert.deepEqual([rows.length, moves.length], [43, 41])
  assert.deepEqual(failed, [])
})
