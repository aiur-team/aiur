// A door is wanted red, then blue, then red again. A result for one color must not close the ticket while it is wanted in the other one.
// The installed Intake, Tracker, Claims and Tickets decide. Simulated: storage, clock, logins, the merge, the served build, the independent check and lost replies.
import assert from 'node:assert/strict'
import test from 'node:test'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { acceptance } from '@aiur/group-tickets/acceptance'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', place = { target: 'prod', cohort: 'players' }, landing = { kind: 'landing', branch: 'main' }
// The words that Intake keeps, and the definition that the check owner runs for them.
const red = 'See a red door', blue = 'See a blue door', definitions = { [red]: 'door.red@1', [blue]: 'door.blue@1' }
const live = check => ({ kind: 'live', branch: 'main', ...place, check })

/** One outcome with one step in one storage. Every decision of a login reads and saves one state. */
function world() {
  const w = { ms: 10, count: 0, version: 0, rights: new Set(['ann', 'ben', 'sam']), closes: 0,
    // What the owners of the build and the switch say now.
    target: { at: 1, build: 'b1', changes: ['c1'] },
    state: { ledger: { messages: new Map(), outcomes: new Map() }, tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
      claims: { leases: new Map(), receipts: new Map() }, agreements: [], closures: new Map() } }
  const next = () => String(++w.count), access = login => w.rights.has(login) ? 'publish' : 'denied'
  /** Save everything or nothing. */
  const transact = decide => { const draft = structuredClone(w.state), answer = decide(draft); w.state = draft; return answer }
  const ledger = login => ({ transact: (_, decide) => transact(state => decide(state.ledger, { ms: w.ms, access: access(login), wording: false, release: true, next })) })
  const leases = { transact: (_, decide) => transact(state => decide(state.claims, w.ms)) }
  const only = state => ({ transact: (_, decide) => decide(state.ledger, { access: 'publish' }) })

  /** The creator changes only the check. Sam releases it, and no ticket knows it yet. */
  w.say = check => {
    w.ms += 10
    const quote = 'Please: ' + check, steps = [{ workKey: 'door', needs: ['a door'] }], version = ++w.version
    assert.equal(recordOutcomes({ project, source: 'chat', revision: version, by: 'tim', atMs: 1, text: quote, pieces: [{ part: 'door', kind: 'outcome', quote, summary: 'Door', check, steps }] }, ledger('sam')).kind, 'saved')
    assert.equal(releaseOutcome({ project, ref: 'O1', version, by: 'sam', summary: 'Door', check, steps }, ledger('sam')).kind, 'released')
  }
  /** Ann takes the new check to its ticket, and Ben finds it there. With `lose` only Ann tries. Her change is saved, but the reply is lost and her grant ends. */
  w.confirm = async lose => {
    for (const login of lose ? ['ann'] : ['ann', 'ben']) {
      const tracker = intakeTracker({ transact: (_, decide) => transact(state => decide(state, { ms: w.ms, access: access(login), grant: '1', next, canReceive: () => true, idle: () => null,
        recorded: (command, version) => outcomeRecorded(state.ledger, command, version) ?? null })) }, { claim: input => claim(input, leases), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
      let grant = 1
      const port = lose ? { ...tracker, async extend(...args) { await tracker.extend(...args); grant = undefined; throw Error('reply lost') } } : tracker
      const desk = { tracker: port, tell: tracker.tell, tellOnce: tracker.tellOnce, grant: () => grant, approve: async () => true, covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)) }
      assert.equal((await coverOutcome({ project, ref: 'O1', version: w.version, actor: login }, ledger(login), desk)).kind, lose ? 'pending' : 'covered')
    }
    return readOutcomes(project, ledger('ann')).outcomes[0].steps[0].ticket
  }
  w.take = (ref, holder) => assert.equal(claim({ repoId: project, workKey: ref, scopes: ['work ' + ref], holder, expectedGeneration: '0', op: holder + ref, action: 'acquire', ttlMs: 1000 }, leases).generation, '1')
  w.row = ref => w.state.tickets.get(ref)

  const step = (ref, version) => ({ scope: project, ref, generation: w.row(ref).generation, outcome: 'O1', version, workKey: 'door' })
  /** Save what this version promises. Without `end` it is the definition for the words that Intake confirmed on this ticket. */
  w.agree = (ref, end) => {
    w.ms += 10
    transact(state => {
      const { current: [{ version, check }] } = readTicketNeeds(project, { ref, ...state.tickets.get(ref) }, only(state))
      state.agreements.push({ ...step(ref, version), end: end ?? live(definitions[check]), agreedMs: w.ms })
    })
  }
  /** The independent player runs one definition against the build of now. */
  w.run = check => ({ ...place, check: definitions[check], passed: true, independent: true, receipt: 'run-' + next(), at: w.target.at, build: w.target.build })
  /** Read a run for one version of the promise, with everything else as it is now. */
  w.look = (ref, run, version = w.version) => {
    w.ms += 10
    const { at, build, changes } = w.target, merged = { branch: 'main', landed: true, changes: [change(ref)] }
    return { ...step(ref, version), observedMs: w.ms, facts: { kind: 'live', landing: merged, serving: { target: place.target, build, changes, at }, exposure: { ...place, enabled: true, at }, use: run } }
  }
  const change = ref => w.state.tickets.get(ref).corrects ? 'c2' : 'c1'

  /** Join the version that Intake has confirmed on this ticket with the saved promises and the evidence. */
  function judge(state, ref, evidence) {
    const row = state.tickets.get(ref), ticket = { scope: project, ref, generation: row.generation }, intake = only(state)
    const seen = readTicketNeeds(project, { ref, ...row }, intake), { version: latest } = readOutcomes(project, intake).outcomes[0]
    const agreements = state.agreements.filter(one => one.ref === ref), older = agreements.filter(one => one.version < latest).map(({ version }) => ({ ...step(ref, version), status: 'replaced' }))
    const confirmed = !seen.unknown.length && seen.current.some(one => one.ref === 'O1' && one.version === latest)
    return acceptance(ticket, { ...ticket, version: row.revision, complete: row.consumers.length === 1, agreements, steps: [...older, { ...step(ref, latest), status: confirmed ? 'active' : 'unsettled' }] }, evidence)
  }
  /** Why the ticket cannot close now, or `met`. */
  w.why = (ref, ...evidence) => judge(w.state, ref, evidence).steps.map(one => one.met ? 'met' : one.reason).join()

  const member = ref => ({ id: 'pr ' + ref, head: 'reviewed', base: 'base', commit: change(ref) })
  const proofOf = (ref, { generation, revision }) => ({ scope: project, ref, generation, revision, kind: 'merged', id: 'merge ' + ref, target: 'main', members: [member(ref)], children: [] })
  /** The worker asks to close the ticket as it is now. */
  w.intent = ref => {
    const { generation, revision } = w.row(ref), { holder, generation: claimGeneration } = w.state.claims.leases.get(ref)
    return { scope: project, ref, generation, revision, holder, claimGeneration, key: 'close ' + ref + ' ' + revision, proof: proofOf(ref, w.row(ref)) }
  }
  function record(state, ref, evidence) {
    const row = state.tickets.get(ref), { generation, revision } = row, ticket = { scope: project, ref, generation, revision }, closure = state.closures.get(ref), lease = state.claims.leases.get(ref)
    return structuredClone({ ...ticket, atMs: w.ms, conditional: true, target: 'main', held: false, unpublished: false, postLanding: 'unverified',
      // A saved closure keeps the answer that it was made with.
      accepted: closure ? closure.accepted : judge(state, ref, evidence).accepted, ...closure && { receipt: closure.receipt },
      grant: { ...ticket, holder: lease.holder, claimGeneration: lease.generation, expiresAtMs: lease.expiresAtMs, action: 'close' },
      evidence: { complete: true, closed: !row.open, confirmedLaunch: true, attempt: 'stopped', owner: 'self', granted: true, ready: false, automatic: false, competingOffer: false, labels: [], steps: [],
        proof: closure ? closure.receipt.intent.proof : proofOf(ref, row), children: [], prs: [{ ...member(ref), state: 'merged' }] } })
  }
  /** One login closes the ticket. `during` happens after its first read. With `lose` the change is saved, the reply is lost and the right of this login ends. */
  w.close = (login, intent, evidence, { during, lose } = {}) => closeIfCurrent(intent, {
    read: ({ ref }) => w.rights.has(login) ? record(w.state, ref, evidence) : null,
    transact({ ref }, apply) {
      during?.()
      transact(state => {
        const draft = record(state, ref, evidence), before = draft.receipt
        apply(draft, 'r' + next())
        if (before || !draft.receipt) return
        Object.assign(state.tickets.get(ref), { open: false, revision: draft.revision })
        state.closures.set(ref, { receipt: draft.receipt, accepted: judge(w.state, ref, evidence).accepted })
        w.closes++
      })
      if (lose) { w.rights.delete(login); throw Error('reply lost') }
    },
  })
  /** This evidence closes nothing and changes nothing, for this reason. */
  w.refuse = (ref, why, evidence, { intent = w.intent(ref), status = 'withheld', ...how } = {}) => {
    const before = structuredClone([w.row(ref), w.state.closures]), { closes } = w
    assert.equal(w.close('ann', intent, evidence, how).status, status, why)
    assert.deepEqual([w.why(ref, ...evidence), [w.row(ref), w.state.closures], w.closes], [why, before, closes])
  }
  /** The reply of the one close is lost. Ben reads the same receipt later, and more often. */
  w.finish = (ref, evidence) => {
    const intent = w.intent(ref), { closes } = w
    assert.deepEqual([w.why(ref, ...evidence), w.close('ann', intent, evidence, { lose: true }).status, w.closes], ['met', 'uncertain', closes + 1])
    w.rights.add('ann')
    const { receipt } = w.state.closures.get(ref)
    for (const login of ['ben', 'ann', 'ben']) assert.deepEqual(w.close(login, intent, []), { status: 'Done', delivered: true, receipt, postLanding: 'unverified' })
    assert.deepEqual([w.closes, w.row(ref).open, w.row(ref).revision], [closes + 1, false, receipt.revision])
    return { intent, receipt }
  }
  return w
}

/** Wes holds the ticket of the red door. It has landed and passed, and nobody has closed it yet. */
async function started() {
  const w = world()
  w.say(red)
  const ref = await w.confirm()
  w.take(ref, 'wes')
  w.agree(ref)
  const run = w.run(red), saved = w.look(ref, run)
  assert.equal(w.why(ref, saved), 'met')
  return { w, ref, run, saved, intent: w.intent(ref) }
}
/** The next check reaches the same ticket, and Wes keeps his claim. */
async function change(w, ref, check) {
  const lease = structuredClone(w.state.claims.leases.get(ref)), { revision } = w.row(ref)
  w.say(check)
  assert.equal(await w.confirm(), ref)
  assert.deepEqual(w.state.claims.leases.get(ref), lease)
  assert.notEqual(w.row(ref).revision, revision)
}

/** Controls: two hosts that close the blue door on the run of the red one. The same run with the right names closes nothing. */
async function wrongHosts() {
  for (const wrong of ['keeps the old check for the new version', 'writes the wanted check into the result']) {
    const { w, ref, run } = await started()
    await change(w, ref, blue)
    const keeps = wrong.startsWith('keeps')
    w.agree(ref, keeps ? live(definitions[red]) : undefined)
    const evidence = [w.look(ref, keeps ? run : { ...run, check: definitions[blue] })]
    assert.deepEqual([w.close('ann', w.intent(ref), evidence).status, w.closes, run.check], ['Done', 1, 'door.red@1'], wrong)
  }
  const { w, ref, run } = await started()
  await change(w, ref, blue)
  w.agree(ref)
  w.refuse(ref, 'evidence does not match', [w.look(ref, run)])
}

/** Red, blue, red, while Wes holds the ticket. */
async function held() {
  const { w, ref, run, saved, intent } = await started()
  // The change arrives while Ann closes the red door. Its ticket does not know the new check yet, so its revision is still the same.
  w.refuse(ref, 'link not settled', [saved], { during: () => w.say(blue), status: 'uncertain' })
  w.refuse(ref, 'link not settled', [saved, w.look(ref, w.run(blue))])
  // Now the ticket has the new check, but the reply is lost. So Intake has not confirmed it.
  const { revision } = w.row(ref)
  await w.confirm(true)
  assert.notEqual(w.row(ref).revision, revision)
  w.refuse(ref, 'link not settled', [saved, w.look(ref, w.run(blue))])
  assert.equal(await w.confirm(), ref)
  const early = w.look(ref, w.run(blue))
  w.refuse(ref, 'no agreed end', [early])
  w.agree(ref)
  w.refuse(ref, 'evidence before agreement', [early])
  // The run of the red door, as it was saved, with a new version, with a new label and read again. A later run of the old check is no better.
  const again = w.look(ref, run)
  for (const [why, row] of [['no evidence', saved], ['evidence before agreement', { ...saved, version: 2 }], ['evidence does not match', { ...again, label: blue, facts: { ...again.facts, use: { ...run, label: blue } } }],
    ['evidence does not match', again], ['evidence does not match', w.look(ref, w.run(red))]]) w.refuse(ref, why, [row])
  const second = w.look(ref, w.run(blue))
  // Now the blue door has its result. The old request to close still names the older ticket.
  w.refuse(ref, 'met', [second], { intent })
  const middle = w.intent(ref)

  await change(w, ref, red)
  // The first promise for this check belongs to another version.
  w.refuse(ref, 'no agreed end', [w.look(ref, w.run(red))])
  w.agree(ref)
  for (const [why, row] of [['no evidence', saved], ['evidence before agreement', { ...saved, version: 3 }], ['no evidence', second], ['evidence does not match', w.look(ref, second.facts.use)]]) w.refuse(ref, why, [row])
  const third = w.look(ref, w.run(red))
  for (const old of [intent, middle]) w.refuse(ref, 'met', [third], { intent: old })
  w.finish(ref, [saved, second, third])
  assert.deepEqual([w.closes, w.state.tickets.size], [1, 1])
}

/** The blue door closes once on its own result. */
async function corrected() {
  const { w, ref } = await started()
  await change(w, ref, blue)
  w.agree(ref)
  w.finish(ref, [w.look(ref, w.run(blue))])
}

/** Two results that count, although they are older than the last change. */
async function limits() {
  // The first run of the red door counts again after a new read, as long as the same build is served.
  for (const moved of [false, true]) {
    const { w, ref, run } = await started()
    await change(w, ref, blue)
    await change(w, ref, red)
    w.agree(ref)
    if (moved) w.target = { at: 2, build: 'b2', changes: ['c1'] }
    const evidence = [w.look(ref, run)]
    if (moved) w.refuse(ref, 'evidence does not match', evidence)
    else w.finish(ref, evidence)
  }
  // A landing has no check. So the old landing meets the new version after a new read.
  const { w, ref } = await started()
  await change(w, ref, blue)
  w.agree(ref, landing)
  const row = w.look(ref, null)
  w.finish(ref, [{ ...row, facts: { kind: 'landing', landing: row.facts.landing } }])
}

/** The check changes after the ticket is Done. Only the linked correction needs the new result. */
async function afterMerge() {
  const { w, ref, run, saved } = await started(), { intent, receipt } = w.finish(ref, [saved]), original = structuredClone([w.row(ref), w.state.closures.get(ref)])
  w.say(blue)
  const fix = await w.confirm()
  assert.deepEqual([w.state.tickets.size, w.row(fix).corrects, w.row(fix).open], [2, ref, true])
  w.take(fix, 'ada')
  w.agree(fix)
  w.target = { at: 2, build: 'b2', changes: ['c1', 'c2'] }
  for (const [why, row] of [['no evidence', saved], ['evidence does not match', w.look(fix, run)], ['evidence does not match', w.look(fix, w.run(red))]]) w.refuse(fix, why, [row])
  // The request that closed the original cannot close the correction.
  w.refuse(fix, 'met', [w.look(fix, w.run(blue))], { intent: { ...intent, ref: fix, proof: { ...intent.proof, ref: fix } } })
  w.finish(fix, [w.look(fix, w.run(blue))])
  assert.deepEqual([w.row(ref), w.state.closures.get(ref)], original)
  assert.deepEqual(w.close('ben', intent, []).receipt, receipt)
  assert.deepEqual([w.closes, w.state.tickets.size], [2, 2])
}

test('a result for the old check never closes a corrected ticket, and a new one closes it once', async () => {
  for (const run of [wrongHosts, held, corrected, limits, afterMerge]) await run()
})
