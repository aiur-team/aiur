// A door is wanted red, then blue, then red again. The ticket keeps both colors. Its worker must be told only the one that is wanted now.
// Two outcomes can share its ticket. It is then told each need with its own check.
// An outcome that leaves the ticket is named once as no longer wanted there.
// The installed Intake, Tracker, Tickets, Claims and Runner decide. Simulated: storage, clock, logins, the merge, lost calls and the worker's receiver.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual as same } from 'node:util'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome, stepKey } from '@aiur/group-intake/outcomes'
import { checkPickup } from '@aiur/group-intake/pickup'
import { transferContext } from '@aiur/group-intake/submit'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', check = 'See the level', red = 'door is red', blue = 'door is blue', wall = 'wall is tall'
const brief = { body: 'Build only what the prompt asks for.', digest: createHash('sha256').update('Build only what the prompt asks for.').digest('hex') }
const lost = () => { throw Error('reply lost') }
const prompt = (needs, see = check) => 'Build: ' + needs.join(', ') + '. Check: ' + see
/** Every current outcome of the ticket with its own check, then what the worker was told before and nobody wants here now. */
const each = (wants, gone) => {
  const words = ({ needs, check }) => [...needs, check], now = wants.flatMap(words), old = gone.flatMap(words).filter(text => !now.includes(text))
  return [...wants.map(({ needs, check }) => prompt(needs, check)), ...old.length ? ['No longer wanted here: ' + old.join(', ')] : []].join('\n')
}

/** One message with two needs, one storage and one Runner database. */
function world() {
  const db = new DatabaseSync(':memory:'), sessions = sessionStore(db, 'create')
  const w = { ms: 1, count: 0, message: 0, lose: undefined, admissions: [], heard: [], close: () => db.close(),
    state: { ledger: { messages: new Map(), outcomes: new Map() }, tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } } }
  const next = () => String(++w.count)
  /** Save everything or nothing. */
  const transact = decide => { const draft = structuredClone(w.state), answer = decide(draft); w.state = draft; return answer }
  const ledger = { transact: (_, decide) => transact(state => decide(state.ledger, { ms: w.ms, access: 'publish', wording: false, release: true, next })) }
  const outcomes = () => readOutcomes(project, ledger).outcomes

  /** Each message lists all needs again. Only a changed one gets a new version. Another login can send its request. The wall comes last, unless `doors` names it. All `doors` share one ticket, unless one names another key. One without a check is withdrawn. */
  w.say = (door, doors = [['door', door, check]]) => {
    const pieces = [...doors, ...doors.some(([part]) => part === 'wall') ? [] : [['wall', wall, check]]].map(([part, need, see, workKey = part === 'wall' ? part : 'door']) => see ? { part, kind: 'outcome', quote: need, summary: part, check: see, steps: [{ workKey, needs: [need] }] } : { part, kind: 'withdrawal', quote: need })
    const message = { project, source: 'chat', revision: ++w.message, by: 'tim', atMs: 1, text: pieces.map(({ quote }) => quote).join('. '), pieces }
    assert.equal(recordOutcomes(message, ledger).kind, 'saved')
    assert.equal(recordOutcomes(message, ledger).kind, 'already saved')
    for (const [i, { ref, version, withdrawn }] of readOutcomes(project, ledger, 'chat').outcomes.entries())
      if (!withdrawn) assert.equal(releaseOutcome({ project, ref, version, by: 'sam', summary: pieces[i].summary, check: pieces[i].check, steps: pieces[i].steps }, ledger).kind, 'released')
  }
  const trackerFor = login => intakeTracker({ transact: (_, decide) => transact(state => decide(state, { ms: w.ms, access: 'publish', grant: '1', next, canReceive: () => true, idle: () => true,
    recorded: (command, version) => outcomeRecorded(state.ledger, command, version) ?? null })) },
  { claim: input => claim(input, { transact: (_, decide) => transact(state => decide(state.claims, w.ms)) }), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
  /** Close one ticket into another one as its duplicate. */
  w.merged = async (from, into) => {
    const shelf = trackerFor('ann').shelf(project), pages = [await shelf.read(from), await shelf.read(into)]
    return transferContext({ source: { ref: from, revision: pages[0].revision }, survivor: { ref: into, revision: pages[1].revision, claim: pages[1].claim } }, shelf)
  }
  w.cover = async (login, parts) => {
    const tracker = trackerFor(login)
    // The request arrives, its answer does not, and this login loses its right.
    const cut = name => async (...args) => { const answer = await tracker[name](...args); if (w.lose === name) { w.lose = undefined; w.ended = login; lost() } return answer }
    const desk = { tracker: { ...tracker, create: cut('create'), extend: cut('extend') }, tell: tracker.tell, tellOnce: tracker.tellOnce, grant: () => w.ended === login ? undefined : 1, approve: async () => true,
      covers: (wanted, ticket) => wanted.filter(need => ticket.needs.includes(need)) }
    const kinds = []
    // A withdrawn outcome can still have an open request.
    for (const { ref, version, summary } of w.all()) if (!parts || parts.includes(summary)) kinds.push((await coverOutcome({ project, ref, version, actor: login }, ledger, desk)).kind)
    return kinds
  }
  w.merge = ref => transact(({ tickets }) => { Object.assign(tickets.get(ref), { open: false, revision: 'merged' }) })
  w.ticket = part => outcomes().find(({ summary }) => summary === part).steps[0].ticket
  w.row = ref => w.state.tickets.get(ref)

  /** The door as the tracker and Intake name it at this moment. For a worker with a ticket it is an outcome that is still on it. A changed one has no confirmed ticket, but its work key still leads there. */
  w.offer = held => {
    const all = outcomes(), step = ({ ref, version }) => w.state.ledger.outcomes.get(ref).versions[version - 1].steps[0], on = one => w.state.keys.get(stepKey(project, step(one)))
    const one = all.find(({ steps }) => held && steps[0].ticket === held) ?? all.find(one => held && on(one) === held) ?? all[0], ticket = on(one), { generation, revision } = w.row(ticket) ?? {}
    return { ref: one.ref, version: one.version, workKey: step(one).workKey, ticket, generation, revision }
  }
  /** Is this offer still the current step? Everything comes from the one state of the transaction. */
  const current = (state, { ref, version, ...pin }, actor) => checkPickup({ project, actor, grant: 'g', ref, version, ...pin },
    { project, actor, grant: 'g', access: 'publish', complete: true, ledger: state.ledger, link: { ...pin, ...state.tickets.get(pin.ticket), project, complete: true } })
  const holds = ({ claims }, ticket, actor) => { const lease = claims.leases.get(ticket); return lease?.holder === actor && w.ms < lease.expiresAtMs ? lease.generation : undefined }
  /** The outcomes that this ticket names and that have not left it. One leaves if it is withdrawn or another ticket has confirmed it, and no earlier request for it is open. If that ticket was closed as a duplicate, the work can be here again. */
  const staying = (state, ref) => {
    const all = readOutcomes(project, { transact: (_, decide) => decide(state.ledger, { access: 'publish' }) }, 'chat').outcomes
    const left = all.filter(({ withdrawn, steps, unsettled }) => !unsettled.length && (withdrawn || steps.every(step => step.state !== 'pending' && step.ticket !== ref && !state.tickets.get(step.ticket).closed))).map(one => one.ref)
    return state.tickets.get(ref).consumers.filter(one => !left.includes(one))
  }
  /** What each current outcome on the ticket of this offer asks for, or why nobody gets it now. */
  const read = (state, offer, actor) => {
    const answer = current(state, offer, actor), ticket = { ref: offer.ticket, ...state.tickets.get(offer.ticket) }
    if (answer !== 'ready') return answer
    const seen = readTicketNeeds(project, ticket, { transact: (_, decide) => decide(state.ledger, { access: 'publish' }) })
    // A need that nobody has settled waits for its owner. So does an outcome whose ticket has not confirmed its new check.
    // If another outcome has the same need, `unknown` stays empty and only the missing row shows it.
    return seen.unknown.length || staying(state, ticket.ref).some(ref => !seen.current.some(one => one.ref === ref)) ? 'unsettled' : seen.current
  }
  w.read = (offer, actor) => read(w.state, offer, actor)
  /** Check the step, read its needs and claim it in one transaction. A worker that already has the ticket keeps its claim. */
  w.take = (offer, actor) => transact(state => {
    const wants = read(state, offer, actor), { ticket } = offer
    if (typeof wants === 'string') return wants
    const held = holds(state, ticket, actor)
    if (held) return { wants, claim: held }
    const grant = claim({ repoId: project, workKey: ticket, scopes: [ticket], holder: actor, expectedGeneration: state.claims.leases.get(ticket)?.generation ?? '0', op: [actor, ticket, offer.version].join(' '), action: 'acquire', ttlMs: 1000 },
      { transact: (_, decide) => decide(state.claims, w.ms) })
    if (typeof grant === 'string') return grant
    w.admissions.push(actor + ' ' + ticket)
    return { wants, claim: grant.generation }
  })
  /** Every outcome, also a withdrawn one. */
  w.all = () => readOutcomes(project, ledger, 'chat').outcomes
  /** What Runner has saved of the sessions. */
  w.saved = () => db.prepare('SELECT attempt, state FROM sessions').all().map(({ attempt, state }) => [attempt, state])
  w.stop = () => { w.ms += 2000 }

  /** One worker with one Runner session, for the `wanted` ticket or the first one. `heard` has everything that its receiver was given, in order. */
  w.worker = async (actor, wanted) => {
    let offer = w.offer(wanted), wants = w.read(offer, actor), job = w.take(offer, actor)
    if (typeof job === 'string') return job
    let told = []
    const { ticket } = offer, receipts = [], receiver = {
      async open() { return actor }, async find() { return actor },
      async restrict(session, rules) { await w.during?.(); return { ...rules, session, role: 'code', model: 'm', revision: 'r' } },
      async deliver(session, step, { digest, body }, scope) { w.heard.push([actor, body]); receipts.push({ session, step, digest, scope }) },
      async receipts() { return receipts },
      async turn(_, input) { w.heard.push([actor, input.prompt]); if (w.lose === 'turn') { w.lose = undefined; lost() } return { output: 'built', spent: '1' } },
    }
    const store = { ...sessions, owns: (_, generation) => holds(w.state, ticket, actor) === generation }
    const open = () => openSession({ binding: { attempt: ticket + '/' + job.claim, generation: job.claim, route: 'local', account: 'a', model: 'm', role: 'code' }, step: 'build', revision: 'r', required: [brief], optional: [],
      maxGuideBytes: 100, tools: { required: [], permitted: [] }, limits: { turns: 5, callsPerTurn: 1, deadlineMs: 9000, spendCap: 'x' }, hosted: false, progressIntervalMs: 0 },
    receiver, store, () => w.ms, () => same(w.read(offer, actor), wants))
    const session = await open()
    assert.equal(session.kind, 'ready')
    return { ticket, open, session,
      /** Read the step again and send only what it asks for. `words` is a host that writes its own prompt. */
      async build(words = each) {
        offer = w.offer(ticket)
        // Nothing asks for his ticket now. Other work needs its own session.
        if (offer.ticket !== ticket) return staying(w.state, ticket).length ? 'unsettled' : 'no work here'
        wants = w.read(offer, actor)
        job = w.take(offer, actor)
        const turn = typeof job === 'string' ? { reason: job } : await session.turn(words(job.wants, told.filter(old => !job.wants.some(({ ref }) => ref === old.ref))))
        if (turn.kind === 'done') told = job.wants
        return turn.reason ?? turn.kind
      } }
  }
  return w
}

/** The red door and the wall have their tickets, and Wes has built with the first prompt. */
async function started() {
  const w = world()
  w.say(red)
  assert.deepEqual(await w.cover('ann'), ['covered', 'covered'])
  const wes = await w.worker('wes')
  assert.equal(await wes.build(), 'done')
  return { w, wes, first: w.offer(), side: structuredClone(w.row(w.ticket('wall'))) }
}
/** The next color. The answer of this tracker call is lost, and another login finds its effect. */
async function change(w, door, call) {
  w.say(door)
  // Until its ticket confirms the new color, nobody gets it or the old one.
  assert.equal(w.take(w.offer(), 'wes'), 'pending')
  w.lose = call
  assert.deepEqual([await w.cover('ann'), w.lose], [['pending', 'pending'], undefined])
  w.ended = undefined
  // The first cover finds the effect, and the second one has nothing left to do.
  for (let i = 0; i < 2; i++) assert.deepEqual(await w.cover('ben'), ['covered', 'covered'])
}
/** Everything that the receivers got, the claims, the notices and the tickets. The wall is as it was. */
function settled({ w, side }, { heard, admissions, told, needs }) {
  assert.deepEqual(w.heard, heard)
  assert.deepEqual(w.admissions, admissions)
  assert.deepEqual([...w.state.notices.values()].map(({ to, ref }) => to + ' ' + ref), told)
  assert.deepEqual(Object.fromEntries([...w.state.tickets].map(([ref, row]) => [ref, row.needs])), needs)
  assert.deepEqual(w.row(w.ticket('wall')), side)
  w.close()
}

/** An older version of the step, or an older look at its ticket, gives no claim and no needs, also to the worker that holds the ticket. */
function refused(w, older, actor) {
  const now = w.offer(), claims = structuredClone(w.state.claims)
  for (const { version, revision } of older) for (const old of [{ version }, { revision }]) assert.equal(w.take({ ...now, ...old }, actor), 'changed')
  assert.deepEqual(w.state.claims, claims)
}

async function busy() {
  const found = await started(), { w, wes, first } = found, { ticket } = wes, wallTicket = w.ticket('wall')
  await change(w, blue, 'extend')
  const second = w.offer()
  assert.equal(await wes.build(), 'done')
  await change(w, red, 'extend')
  refused(w, [first, second], 'wes')
  assert.equal(await wes.build(), 'done')
  // Another worker cannot get the same ticket.
  assert.equal(await w.worker('ada'), 'lost')
  settled(found, { heard: [brief.body, prompt([red]), prompt([blue]), prompt([red])].map(text => ['wes', text]), admissions: ['wes ' + ticket], told: ['wes ' + ticket, 'wes ' + ticket],
    needs: { [ticket]: [red, blue], [wallTicket]: [wall] } })
}

async function stopped() {
  const found = await started(), { w, wes, first } = found, { ticket } = wes, wallTicket = w.ticket('wall')
  w.stop()
  await change(w, blue, 'extend')
  const second = w.offer()
  await change(w, red, 'extend')
  refused(w, [first, second], 'ada')
  const ada = await w.worker('ada')
  assert.equal(await ada.build(), 'done')
  // Wes comes back with his old session.
  assert.equal(await wes.build(), 'lost')
  // Runner refuses it too, if his host asks nobody.
  assert.equal((await wes.session.turn(prompt([blue]))).reason, 'permissions')
  settled(found, { heard: [['wes', brief.body], ['wes', prompt([red])], ['ada', brief.body], ['ada', prompt([red])]], admissions: ['wes ' + ticket, 'ada ' + ticket], told: [],
    needs: { [ticket]: [red, blue], [wallTicket]: [wall] } })
}

async function delivered() {
  const found = await started(), { w, wes } = found, { ticket } = wes, wallTicket = w.ticket('wall')
  w.merge(ticket)
  w.stop()
  await change(w, blue, 'create')
  const fix = w.ticket('door')
  await change(w, red, 'extend')
  assert.equal(w.ticket('door'), fix)
  const ada = await w.worker('ada')
  w.lose = 'turn'
  assert.equal(await ada.build(), 'uncertain')
  // Nobody knows whether she has built it, so nothing is sent again.
  assert.deepEqual([await ada.build(), (await ada.open()).kind], ['busy', 'uncertain'])
  settled(found, { heard: [['wes', brief.body], ['wes', prompt([red])], ['ada', brief.body], ['ada', prompt([red])]], admissions: ['wes ' + ticket, 'ada ' + fix], told: [],
    needs: { [ticket]: [red], [wallTicket]: [wall], [fix]: [blue, red] } })
}

/** The color changes after the prompt is written and before it is sent. */
async function late() {
  const found = await started(), { w, wes } = found, { ticket } = wes, wallTicket = w.ticket('wall')
  await change(w, blue, 'extend')
  w.during = async () => { w.during = undefined; await change(w, red, 'extend') }
  assert.equal(await wes.build(), 'permissions')
  assert.equal(await wes.build(), 'done')
  settled(found, { heard: [brief.body, prompt([red]), prompt([red])].map(text => ['wes', text]), admissions: ['wes ' + ticket], told: ['wes ' + ticket, 'wes ' + ticket],
    needs: { [ticket]: [red, blue], [wallTicket]: [wall] } })
}

/** Control: a host that writes the prompt from the ticket sends both colors, with the same claim and the same checks. */
async function history() {
  const { w, wes } = await started()
  await change(w, blue, 'extend')
  await change(w, red, 'extend')
  assert.equal(await wes.build(() => prompt(w.row(wes.ticket).needs)), 'done')
  assert.deepEqual(w.heard.at(-1), ['wes', prompt([red, blue])])
  w.close()
}

/** Two outcomes need the door and share its ticket. Only the check of one of them changes, and it is the first or the second of the two. */
async function shared(need, first) {
  const noon = 'See the door at noon', night = 'See the door at night', dusk = 'See the door at dusk'
  const say = (w, see) => { const doors = [['day', red, noon], ['late', need, see]]; w.say(red, first ? doors.reverse() : doors) }
  const wanted = see => { const lines = [prompt([red], noon), prompt([need], see)]; return (first ? lines.reverse() : lines).join('\n') }
  const start = async () => {
    const w = world()
    say(w, night)
    assert.deepEqual(await w.cover('ann'), ['covered', 'covered', 'covered'])
    return { w, wes: await w.worker('wes'), side: structuredClone(w.row(w.ticket('wall'))) }
  }
  // Control: a host that sends all needs with only the first check. If the second one changes, the worker hears the same prompt twice.
  const old = wants => prompt(wants.flatMap(({ needs }) => needs), wants[0].check), { w: before, wes: misled } = await start()
  assert.equal(await misled.build(old), 'done')
  say(before, dusk)
  await before.cover('ann')
  assert.equal(await misled.build(old), 'done')
  const [, one, two] = before.heard.map(([, text]) => text)
  assert.deepEqual([one === two, two.includes(noon), two.includes(dusk)], first ? [false, false, true] : [true, true, false])
  before.close()

  const found = await start(), { w, wes } = found, { ticket } = wes, { generation } = w.state.claims.leases.get(ticket), { consumers } = w.row(ticket)
  assert.equal(await wes.build(), 'done')
  // The new check arrives after the prompt is written and before it is sent.
  w.during = async () => { w.during = undefined; say(w, dusk) }
  assert.equal(await wes.build(), 'permissions')
  // Until the ticket confirms it, nobody gets one check alone or the old one.
  assert.equal(await wes.build(), 'unsettled')
  for (let i = 0; i < 2; i++) assert.deepEqual(await w.cover('ben'), ['covered', 'covered', 'covered'])
  // Intake has both outcomes, each with its own need and its current check.
  const rows = [[1, noon, [red]], [2, dusk, [need]]]
  assert.deepEqual(w.read(w.offer(ticket), 'wes').map(({ version, check, needs }) => [version, check, needs]), first ? rows.reverse() : rows)
  assert.equal(await wes.build(), 'done')
  assert.deepEqual([w.state.claims.leases.get(ticket).generation, w.row(ticket).consumers], [generation, consumers])
  // The unchanged second outcome joined the ticket before Wes had it. Tracker tells him about that once too, if its turn comes after the change.
  settled(found, { heard: [brief.body, wanted(night), wanted(dusk)].map(text => ['wes', text]), admissions: ['wes ' + ticket], told: Array(first ? 2 : 1).fill('wes ' + ticket),
    needs: { [ticket]: [...new Set(first ? [need, red] : [red, need])], [w.ticket('wall')]: [wall] } })
}

/** One of the two outcomes leaves the ticket, and the worker goes on with the other one alone. */
async function leaves(how, need, first) {
  const noon = 'See the door at noon', night = 'See the door at night', w = world()
  const say = late => { const doors = [['day', red, noon], late]; w.say(red, first ? doors.reverse() : doors) }
  say(['late', need, night])
  await w.cover('ann')
  const wes = await w.worker('wes'), { ticket } = wes, { generation } = w.state.claims.leases.get(ticket), both = [prompt([red], noon), prompt([need], night)], row = structuredClone(w.row(ticket))
  assert.equal(await wes.build(), 'done')
  const before = [brief.body, (first ? both.reverse() : both).join('\n')], heard = () => w.heard.map(([, text]) => text)
  w.during = async () => { w.during = undefined; say(how === 'withdrawn' ? ['late', need] : ['late', need, night, 'wall']) }
  assert.equal(await wes.build(), 'permissions')
  // A withdrawal is final at once. A move counts after the other ticket has confirmed it.
  if (how === 'moved') assert.equal(await wes.build(), 'unsettled')
  for (let i = 0; i < 2; i++) await w.cover('ben')
  if (how === 'moved' && need !== red) {
    // The other ticket has its need now, but Intake still calls it unknown here. So the worker waits.
    assert.equal(w.row(w.ticket('wall')).needs.includes(need), true)
    assert.equal(await wes.build(), 'unsettled')
    assert.deepEqual(heard(), before)
  } else {
    const alone = prompt([red], noon), gone = 'No longer wanted here: ' + [...need === red ? [] : [need], night].join(', ')
    // He hears of it once.
    assert.deepEqual([await wes.build(), await wes.build(), heard()], ['done', 'done', [...before, alone + '\n' + gone, alone]])
  }
  // Tracker still has both on this ticket. The host only reads them.
  assert.deepEqual([row.consumers.length, w.row(ticket)], [2, row])
  if (how === 'moved' && need === red) {
    // The other ticket was a duplicate and comes back here. Until Intake has confirmed that, its record still names the other ticket.
    assert.equal(await w.merged(w.ticket('wall'), ticket), 'closed')
    await w.cover('ben', ['wall'])
    assert.equal(await wes.build(), 'unsettled')
    await w.cover('ben')
    assert.equal(await wes.build(), 'done')
    assert.equal(heard().at(-1).includes(prompt([need], night)), true)
  }
  assert.deepEqual([w.admissions, w.state.claims.leases.get(ticket).generation], [['wes ' + ticket], generation])
  w.close()
}

/** Everything leaves the ticket of Wes. He gets no other work in this session. */
async function empty(how, count) {
  const w = world(), parts = [['day', red, check], ['late', red + ' inside', check]].slice(0, count)
  w.say(red, parts)
  await w.cover('ann')
  const wes = await w.worker('wes')
  assert.equal(await wes.build(), 'done')
  const before = structuredClone([w.heard, w.admissions, w.saved()])
  if (how === 'moved') {
    // First to a ticket that nobody has made yet.
    w.say(red, parts.map(row => [...row, 'attic']))
    assert.equal(await wes.build(), 'unsettled')
  }
  w.say(red, parts.map(([part, need, see]) => how === 'withdrawn' ? [part, need] : [part, need, see, 'wall']))
  // A withdrawal is final at once. A move counts after the other ticket has confirmed it.
  assert.equal(await wes.build(), how === 'moved' ? 'unsettled' : 'no work here')
  for (let i = 0; i < 2; i++) {
    await w.cover('ben')
    assert.equal(await wes.build(), 'no work here')
  }
  if (how === 'moved') {
    // A later change there does not bring it back to him.
    w.say(red, parts.map(([part, need]) => [part, need, 'See it at dusk', 'wall']))
    assert.equal(await wes.build(), 'unsettled')
    await w.cover('ben')
    assert.equal(await wes.build(), 'no work here')
  }
  // No claim, no admission, no prompt and no turn. Runner's own record of his session is the same too.
  assert.deepEqual([[w.heard, w.admissions, w.saved()], w.state.claims.leases.has(w.ticket('wall'))], [before, false])
  w.close()
}

/** The outcome that is left on the ticket of Wes gets a new check. He waits for it, also if an outcome of the other ticket is listed first: the wall, or one that has moved there. */
async function rest(moved, first) {
  const w = world(), other = moved ? ['day', red, check] : ['wall', wall, check]
  const say = (see, key) => { const all = [[...other, key], ['late', red, see]]; w.say(red, first ? all : all.reverse()) }
  say(check)
  await w.cover('ann')
  const ticket = w.ticket('late'), wes = await w.worker('wes', ticket)
  say(check, 'wall')
  await w.cover('ann')
  assert.equal(await wes.build(), 'done')
  say('See the door at noon', 'wall')
  assert.equal(await wes.build(), 'pending')
  await w.cover('ben')
  assert.equal(await wes.build(), 'done')
  assert.deepEqual([w.heard.map(([, text]) => text), w.admissions], [[brief.body, prompt([red]), prompt([red], 'See the door at noon')], ['wes ' + ticket]])
  w.close()
}

/** The new check reaches the ticket, its answer is lost, and then the outcome is withdrawn. Intake settles that request once. */
async function unanswered(need, first) {
  const w = world(), say = (late, see = check) => { const doors = [['day', red, see], ['late', need, ...late]]; w.say(red, first ? doors.reverse() : doors) }
  say(['See the door at night'])
  await w.cover('ann')
  const wes = await w.worker('wes')
  assert.equal(await wes.build(), 'done')
  const [, both] = w.heard.map(([, text]) => text), { ticket } = wes
  say(['See the door at dusk'])
  w.lose = 'extend'
  await w.cover('ann')
  assert.equal(w.lose, undefined)
  const row = structuredClone(w.row(ticket)), sent = structuredClone(w.state.effects), session = w.saved()
  say([])
  assert.equal(await wes.build(), 'unsettled')
  // Only a cover of the withdrawn outcome can settle its request.
  await w.cover('ben', ['day', 'wall'])
  assert.equal(await wes.build(), 'unsettled')
  await w.cover('ben')
  const once = w.all(), { ref } = once.find(({ summary }) => summary === 'day')
  assert.deepEqual([once.flatMap(({ unsettled }) => unsettled), w.read(w.offer(ticket), 'wes')], [[], [{ ref, version: 1, check, needs: [red] }]])
  // A second look changes nothing in Intake, Tracker or Runner. The request is still in Tracker once.
  await w.cover('ben')
  assert.deepEqual([w.all(), w.row(ticket), w.state.effects, w.saved()], [once, row, sent, session])
  // A need that nobody in Intake asked for still makes him wait.
  w.row(ticket).needs.push('door has a bell')
  assert.equal(await wes.build(), 'unsettled')
  w.row(ticket).needs.pop()
  // This prompt is refused, so the next one still says what is gone.
  w.during = async () => { w.during = undefined; say([], 'See the door at noon'); await w.cover('ben') }
  assert.equal(await wes.build(), 'permissions')
  assert.equal(await wes.build(), 'done')
  const gone = [...need === red ? [] : [need], 'See the door at night'].join(', ')
  assert.deepEqual([w.heard.map(([, text]) => text), w.admissions], [[brief.body, both, prompt([red], 'See the door at noon') + '\nNo longer wanted here: ' + gone], ['wes ' + ticket]])
  w.close()
}

test('the prompt of a corrected worker has only the need that is wanted now', async () => {
  for (const run of [busy, stopped, delivered, late, history]) await run()
  for (const how of ['withdrawn', 'moved']) for (const count of [1, 2]) await empty(how, count)
  for (const moved of [false, true]) for (const first of [false, true]) await rest(moved, first)
  for (const need of [red, red + ' inside']) for (const first of [false, true]) {
    await shared(need, first)
    await unanswered(need, first)
    for (const how of ['withdrawn', 'moved']) await leaves(how, need, first)
  }
})
