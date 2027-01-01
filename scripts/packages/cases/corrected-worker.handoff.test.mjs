// A door is wanted red, then blue, then red again. The ticket keeps both colors. Its worker must be told only the one that is wanted now.
// The installed Intake, Tracker, Tickets, Claims and Runner decide. Simulated: storage, clock, logins, the merge, lost calls and the worker's receiver.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome, stepKey } from '@aiur/group-intake/outcomes'
import { checkPickup } from '@aiur/group-intake/pickup'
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

  /** Each message lists both needs again. Only a changed one gets a new version. Another login can send its request. */
  w.say = door => {
    const pieces = [['door', door], ['wall', wall]].map(([part, need]) => ({ part, kind: 'outcome', quote: need, summary: part, check, steps: [{ workKey: part, needs: [need] }] }))
    const message = { project, source: 'chat', revision: ++w.message, by: 'tim', atMs: 1, text: door + '. ' + wall, pieces }
    assert.equal(recordOutcomes(message, ledger).kind, 'saved')
    assert.equal(recordOutcomes(message, ledger).kind, 'already saved')
    for (const [i, { ref, version }] of readOutcomes(project, ledger, 'chat').outcomes.entries())
      assert.equal(releaseOutcome({ project, ref, version, by: 'sam', summary: pieces[i].summary, check, steps: pieces[i].steps }, ledger).kind, 'released')
  }
  w.cover = async login => {
    const tracker = intakeTracker({ transact: (_, decide) => transact(state => decide(state, { ms: w.ms, access: 'publish', grant: '1', next, canReceive: () => true, idle: () => true,
      recorded: (command, version) => outcomeRecorded(state.ledger, command, version) ?? null })) },
    { claim: input => claim(input, { transact: (_, decide) => transact(state => decide(state.claims, w.ms)) }), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
    // The request arrives, its answer does not, and this login loses its right.
    const cut = name => async (...args) => { const answer = await tracker[name](...args); if (w.lose === name) { w.lose = undefined; w.ended = login; lost() } return answer }
    const desk = { tracker: { ...tracker, create: cut('create'), extend: cut('extend') }, tell: tracker.tell, tellOnce: tracker.tellOnce, grant: () => w.ended === login ? undefined : 1, approve: async () => true,
      covers: (wanted, ticket) => wanted.filter(need => ticket.needs.includes(need)) }
    const kinds = []
    for (const { ref, version } of outcomes()) kinds.push((await coverOutcome({ project, ref, version, actor: login }, ledger, desk)).kind)
    return kinds
  }
  w.merge = ref => transact(({ tickets }) => { Object.assign(tickets.get(ref), { open: false, revision: 'merged' }) })
  w.ticket = part => outcomes().find(({ summary }) => summary === part).steps[0].ticket
  w.row = ref => w.state.tickets.get(ref)

  /** The door as the tracker and Intake name it at this moment. */
  w.offer = () => {
    const { ref, version } = outcomes()[0], { workKey, ...saved } = w.state.ledger.outcomes.get(ref).versions[version - 1].steps[0]
    const ticket = w.state.keys.get(stepKey(project, { workKey, ...saved })), { generation, revision } = w.row(ticket)
    return { ref, version, workKey, ticket, generation, revision }
  }
  /** Is this offer still the current step? Everything comes from the one state of the transaction. */
  const current = (state, { ref, version, ...pin }, actor) => checkPickup({ project, actor, grant: 'g', ref, version, ...pin },
    { project, actor, grant: 'g', access: 'publish', complete: true, ledger: state.ledger, link: { ...pin, ...state.tickets.get(pin.ticket), project, complete: true } })
  const holds = ({ claims }, ticket, actor) => { const lease = claims.leases.get(ticket); return lease?.holder === actor && w.ms < lease.expiresAtMs ? lease.generation : undefined }
  /** Check the step, read its needs and claim it in one transaction. A worker that already has the ticket keeps its claim. */
  w.take = (offer, actor) => transact(state => {
    const answer = current(state, offer, actor), { ticket } = offer
    if (answer !== 'ready') return answer
    const seen = readTicketNeeds(project, { ref: ticket, ...state.tickets.get(ticket) }, { transact: (_, decide) => decide(state.ledger, { access: 'publish' }) })
    // A need that nobody has settled waits for its owner.
    if (seen.unknown.length) return 'unsettled'
    const needs = seen.current.flatMap(({ needs }) => needs), see = seen.current[0].check ?? null, held = holds(state, ticket, actor)
    if (held) return { needs, see, claim: held }
    const grant = claim({ repoId: project, workKey: ticket, scopes: [ticket], holder: actor, expectedGeneration: state.claims.leases.get(ticket)?.generation ?? '0', op: [actor, ticket, offer.version].join(' '), action: 'acquire', ttlMs: 1000 },
      { transact: (_, decide) => decide(state.claims, w.ms) })
    if (typeof grant === 'string') return grant
    w.admissions.push(actor + ' ' + ticket)
    return { needs, see, claim: grant.generation }
  })
  w.stop = () => { w.ms += 2000 }

  /** One worker with one Runner session. `heard` has everything that its receiver was given, in order. */
  w.worker = async actor => {
    let offer = w.offer(), job = w.take(offer, actor)
    if (typeof job === 'string') return job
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
    receiver, store, () => w.ms, () => current(w.state, offer, actor) === 'ready')
    const session = await open()
    assert.equal(session.kind, 'ready')
    return { ticket, open, session,
      /** Read the step again and send only what it asks for. `words` is a host that writes its own prompt. */
      async build(words = prompt) {
        offer = w.offer()
        job = w.take(offer, actor)
        const turn = typeof job === 'string' ? { reason: job } : await session.turn(words(job.needs, job.see))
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

test('the prompt of a corrected worker has only the need that is wanted now', async () => {
  for (const run of [busy, stopped, delivered, late, history]) await run()
})
