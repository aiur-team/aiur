// The installed Intake, Tracker, Claims and Tickets decide who hears of a changed correction. Storage, clock, logins, the merge and lost calls are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { submitIntake, transferContext } from '@aiur/group-intake/submit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', needs = ['level reopens'], plain = ['key', 'generation', 'owned', 'project', 'ref', 'to'].sort(), lost = () => { throw new Error('call lost') }

/** One storage with a record for each project. A paired desk has `tellOnce`, a plain one has only `tell`, a dropping one passes on just the fields that it knows, and the tracker of an older one has no `inherited`. */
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
    const own = w.tracker('ann'), cut = ({ inherited, ...rest }) => rest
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
  w.unsettled = () => readOutcomes(project, store).outcomes[0].unsettled.length
  w.sees = ref => readTicketNeeds(project, { ref, ...w.state().tickets.get(ref) }, store)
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
  // The correction is closed as a duplicate before everybody heard. The tracker still knows the change that it had.
  ['second notice lost, moved, paired', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); for (let i = 0; i < 2; i++) assert.equal((await w.cover()).notice, 'sent') }, ['wes fix', 'ada moved']],
  ['second notice lost, moved, plain', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); assert.equal((await w.cover('plain')).notice, 'not confirmed') }, ['wes fix']],
  ['no notice at all, moved, paired', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'both'; await w.cover(); w.lose = undefined; await w.move(fix, 'ada'); await w.cover(); await w.cover() }, ['wes moved', 'ada moved']],
  ['no notice at all, moved, plain', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'both'; await w.cover(); w.lose = undefined; await w.move(fix, 'ada'); assert.equal((await w.cover('plain')).notice, 'not confirmed') }, ['wes moved']],
  ['both told, moved, then somebody else takes it', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'eve'); await w.cover(); await w.cover('plain') }, ['wes fix', 'ada fix']],
  ['one person, second notice lost, moved', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'wes'); await w.cover(); await w.cover('plain') }, ['wes fix']],
  ['one person, first notice lost, moved', 'wes', 'wes', async ({ w, fix }) => { w.lose = 'first'; await w.cover(); await w.move(fix, 'wes'); await w.cover('plain'); await w.cover() }, ['wes fix']],
  ['second notice lost, moved, nobody has it, then Eve', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix); await w.cover(); w.hand(to, 'eve'); await w.cover(); await w.cover() }, ['wes fix', 'eve moved']],
  ['second notice lost, moved, merged', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); Object.assign(w.state().tickets.get(to), { open: false, revision: 'merged too' }); await w.cover() }, ['wes fix', 'ada moved']],
  ['second notice lost, moved twice', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); await w.move(to, 'ada', await w.other('third')); await w.cover(); await w.cover() }, ['wes fix', 'ada moved']],
  ['moved, told, moved again', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); const to = await w.move(fix, 'ada'); await w.cover(); await w.move(to, 'eve', await w.other('third')); await w.cover() }, ['wes fix', 'ada moved']],
  ['the move stops before the close', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada', undefined, true); await w.cover(); await w.cover() }, ['wes fix', 'ada fix']],
  ['the same words again after a move are news', 'wes', 'ada', async ({ w, fix }) => { await w.cover(); await w.move(fix, 'ada'); w.say('Reopen a level on a watch'); await w.cover(); w.say('Reopen a level on a phone'); await w.cover(); await w.cover() }, ['wes fix', 'ada fix', 'wes moved', 'ada moved', 'wes moved', 'ada moved']],
  ['limit: second notice lost, moved, a tracker without `inherited`', 'wes', 'ada', async ({ w, fix }) => { w.lose = 'second'; await w.cover(); await w.move(fix, 'ada'); assert.equal((await w.cover('older')).notice, 'sent') }, ['wes fix']],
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
  x.told = () => [...w.state().notices.values()].map(({ to, ref }) => to + ' ' + (names.get(ref) ?? 'correction'))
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

/** A tracker names the changes of a duplicate on its survivor only after the close, and on no other ticket. They never count as changes of the survivor. */
async function survivors() {
  const { w, fix } = await changing('wes', 'ada'), shown = async ref => { const found = (await w.tracker('ann').search(project)).tickets.find(ticket => ticket.ref === ref); return found && [found.applied, found.inherited] }
  await w.cover()
  const [[change]] = await shown(fix), unrelated = await w.other('unrelated'), to = await w.move(fix, 'ada', undefined, true)
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [[[change], undefined], [[], undefined], [[], undefined]])
  assert.equal(await w.move(fix, 'ada', to), to)
  assert.deepEqual([await shown(fix), await shown(to), await shown(unrelated)], [undefined, [[], [{ ref: fix, change }]], [[], undefined]])
  // The farthest duplicate is first, also if it was made last.
  const { tickets } = w.state(), last = tickets.get(fix), own = JSON.stringify(['own'])
  tickets.get(to).applied.push(own)
  tickets.delete(fix)
  tickets.set(fix, last)
  assert.deepEqual(await shown(await w.move(to, undefined, unrelated)), [[], [{ ref: fix, change }, { ref: to, change: own }]])
  w.merge(unrelated)
  assert.equal((await w.cover()).ticket, unrelated)
  assert.deepEqual((await w.tracker('ann').resolve(project, [...w.state().keys].find(([, ref]) => ref === unrelated)[0])).done.applied, [])
  // An unchanged correction is no news for the worker, also after a move.
  const x = world()
  x.say('Reopen a level')
  const { ticket } = await x.cover()
  x.hand(ticket, 'wes')
  Object.assign(x.state().tickets.get(ticket), { open: false, revision: 'merged' })
  x.say('Reopen a level offline')
  const { ticket: first } = await x.cover()
  x.state().tickets.get(first).applied.push(JSON.stringify(['another request']))
  await x.move(first, 'ada')
  for (const kind of ['paired', 'plain']) assert.equal((await x.cover(kind)).notice, 'sent')
  assert.deepEqual([...x.state().notices.values()].map(({ to }) => to), ['wes'])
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
    const heard = [...w.state().notices.values()].map(({ to, ref }) => to + ' ' + (ref === fix ? 'fix' : 'moved'))
    if (w.lose || JSON.stringify(heard) !== JSON.stringify(told)) failed.push(name + ' | ' + heard.join(', '))
  }
  for (const [name, wanted, act, told, corrections] of moves) {
    const x = await open(wanted)
    await act(x).catch(error => failed.push(name + ' | ' + error.message))
    const left = [...x.w.state().tickets.values()].filter(ticket => ticket.open && ticket.corrects).length
    if (x.w.lose || JSON.stringify([x.told(), left]) !== JSON.stringify([told, corrections])) failed.push(name + ' | ' + x.told().join(', ') + ' | corrections ' + left)
  }
  for (const run of [exact, survivors, evidence, shapes]) await run().catch(error => failed.push(run.name + ' | ' + error.message))
  assert.deepEqual([rows.length, moves.length], [26, 24])
  assert.deepEqual(failed, [])
})
