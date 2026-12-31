import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import test from 'node:test'
import { coverOutcome, readOutcomes, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { findRepeat } from '@aiur/group-intake/repeat'
import { acceptance, checkEarned } from '@aiur/group-tickets/acceptance'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { repair } from '@aiur/group-tickets/repair'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'game', actor = 'coordinator'
const work = { workKey: 'save', needs: ['save a level'] }
const start = { kind: 'landing', branch: 'main' }
const reopen = 'levels.reopen@1'
const live = { kind: 'live', branch: 'main', target: 'editor', cohort: 'players', check: reopen }

// One isolated project. The fixture owns the clock, storage and grants. Intake and Tracker own the links.
function intake() {
  let serial = 0
  const clock = { ms: 10 }
  const next = () => String(++serial)
  const ledger = { messages: new Map(), outcomes: new Map() }
  const data = { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
    claims: { leases: new Map(), receipts: new Map() } }
  const outcomes = { transact: (scope, apply) => apply(ledger, {
    ms: clock.ms, access: scope === project ? 'publish' : 'denied', wording: false, release: true, next,
  }) }
  const tickets = { transact: (scope, apply) => apply(data, {
    ms: 20, access: scope === project ? 'publish' : 'denied', grant: '1', next,
    canReceive: () => null, idle: () => null, recorded: () => null,
  }) }
  const tracker = intakeTracker(tickets, {
    claim: input => claim(input, { transact: (scope, apply) => tickets.transact(scope, ({ claims }, now) =>
      now.access === 'publish' ? apply(claims, now.ms) : 'lost') }),
    commit: commitEffect, close: closeIfCurrent,
  }, { id: actor, grant: '1' })
  const desk = {
    tracker, tell: tracker.tell,
    grant: (name, scope) => name === actor && scope === project ? 1 : undefined,
    approve: async () => true, covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
  }
  return { outcomes, desk, clock, tickets: data.tickets }
}

async function sharedTicket() {
  const { outcomes, desk, clock, tickets: stored } = intake()
  const questions = [
    ['change', 'Add saving to the editor.', 'Save code', 'Lands on main', start],
    ['feature', 'Let players reopen saved levels.', 'Player saves', 'Players can reopen', live],
  ]
  const pieces = questions.map(([part, quote, summary, check]) => ({ part, quote, summary, check, kind: 'outcome', steps: [work] }))
  const message = { project, source: 'private', revision: 1, by: 'creator', atMs: 1,
    text: pieces.map(p => p.quote).join(' '), pieces }
  const recorded = recordOutcomes(message, outcomes)
  assert.equal(recorded.kind, 'saved')
  assert.equal(recordOutcomes(message, outcomes).kind, 'already saved')
  const ids = recorded.outcomes.map(({ ref, version }) => ({ ref, version }))
  const cover = id => coverOutcome({ project, actor, ...id }, outcomes, desk)
  for (const [i, id] of ids.entries()) {
    assert.equal((await cover(id)).kind, 'not released')
    const { summary, check, steps } = pieces[i]
    assert.equal(releaseOutcome({ project, by: actor, ...id, summary, check, steps }, outcomes).kind, 'released')
    assert.equal((await cover(id)).kind, 'covered')
  }
  for (const id of ids) assert.equal((await cover(id)).kind, 'covered')
  const { tickets, complete } = await desk.tracker.search(project)
  assert.equal(complete, true)
  assert.equal(tickets.length, 1)
  const [{ ref, revision, consumers }] = tickets
  assert.deepEqual(new Set(consumers), new Set(ids.map(id => id.ref)))
  assert.equal(JSON.stringify(tickets).includes(pieces[1].quote), false)
  const original = () => stored.get(ref)
  const ticket = { scope: project, generation: original().generation, ref }
  const links = ids.map(id => ({ ...ticket, outcome: id.ref, version: id.version, workKey: work.workKey }))
  const agreements = links.map((step, i) => ({ ...step, agreedMs: 30, end: questions[i][4] }))
  const read = () => readOutcomes(project, outcomes, message.source).outcomes
  assert.equal(read().every(row => !row.original && row.released), true)
  function edit(withdraw = false) {
    const feature = withdraw ? { kind: 'withdrawal', part: 'feature', quote: 'Cancel reopening.' } :
      { ...pieces[1], quote: 'Let everyone reopen offline.', check: 'Works offline' }
    const changed = { ...message, revision: 2, atMs: 4, pieces: [pieces[0], feature], text: pieces[0].quote + ' ' + feature.quote }
    assert.equal(recordOutcomes(changed, outcomes).kind, 'saved')
  }
  return { ticket, revision, links, agreements, read, edit, cover, ids, original, tracker: desk.tracker, outcomes, clock }
}

function release(at, enabled, run = { check: reopen, receipt: 'play-' + at }) {
  const target = { target: live.target, at }, build = 'editor-' + at
  return {
    serving: { ...target, build, changes: ['c1'] },
    exposure: { ...target, cohort: live.cohort, enabled },
    use: enabled ? { ...target, build, cohort: live.cohort, independent: true, passed: true,
      check: run.check, receipt: run.receipt } : null,
  }
}

// A single serialized owner supplies all branch and target facts at one revision.
function inspect(pair, state) {
  const { ticket, links, agreements } = pair
  const rows = pair.read()
  const steps = links.map(step => {
    const current = rows.find(row => row.ref === step.outcome)
    const active = step.version === current?.version && current.released && !current.unsettled.length &&
      current.steps.some(s => s.workKey === step.workKey && s.ticket === ticket.ref && s.state !== 'pending' && !s.disputed)
    const ended = current?.withdrawn ? 'withdrawn' : current?.version > step.version ? 'replaced' : 'unsettled'
    return { ...step, status: active ? 'active' : ended }
  })
  // A correction ends the old promise but cannot remove the replacement from the closing decision.
  for (const link of links) {
    const current = rows.find(row => row.ref === link.outcome)
    if (current?.version > link.version && !current.withdrawn) {
      steps.push({ ...link, version: current.version, status: 'unsettled' })
    }
  }
  const { generation, consumers } = pair.original()
  const complete = ticket.generation === generation && rows.length === links.length && consumers.length === links.length &&
    links.every(link => consumers.includes(link.outcome) && rows.some(row => row.ref === link.outcome))
  const set = { ...ticket, steps, complete, agreements, version: JSON.stringify(rows) }
  const landing = { branch: 'main', landed: true, changes: ['c1'] }
  const target = structuredClone(state.rollout)
  const evidence = agreements.map(({ end, ...link }) => ({
    ...link, observedMs: state.ms,
    facts: end.kind === 'landing' ? { kind: 'landing', landing } : { kind: 'live', landing, ...target },
  }))
  return { set, evidence }
}

function openTracker(pair, saved) {
  const { ticket, revision } = pair
  const current = { ...ticket, revision }
  const member = { id: '8', head: 'reviewed', base: 'base', commit: 'c1' }
  const proof = { ...current, kind: 'merged', id: 'merge', target: 'main', members: [member], children: [] }
  const intent = { ...current, holder: actor, claimGeneration: '1', key: 'close-save', proof }
  const state = saved ?? {
    inspect: true, permitted: true, loseReply: false, writes: 0, repairs: new Map(), failures: [], ms: 40, rollout: release(1, false),
  }
  const canClose = () => state.inspect === true && state.permitted === true
  function see() {
    if (state.inspect !== true) return null
    const { set, evidence } = inspect(pair, state)
    return acceptance(ticket, set, evidence)
  }
  const decideNow = () => state.committed ?? see()
  function snapshot(decision) {
    const row = pair.original()
    return structuredClone({
      ...ticket, generation: row.generation, revision: row.revision, target: 'main', receipt: state.receipt,
      atMs: state.ms, accepted: decision.accepted, conditional: true, held: row.held ?? false, unpublished: false,
      postLanding: 'unverified', grant: { ...current, holder: actor, claimGeneration: '1', expiresAtMs: 1000, action: 'close' },
      evidence: { complete: true, closed: !row.open, confirmedLaunch: true, attempt: 'stopped', owner: 'self', granted: true,
        ready: false, automatic: false, competingOffer: false, labels: [], steps: [], proof, children: [], prs: [{ ...member, state: 'merged' }] },
    })
  }
  function close(interrupt) {
    return closeIfCurrent(intent, {
      read: () => canClose() ? snapshot(decideNow()) : null,
      transact(_, apply) {
        interrupt?.()
        if (!canClose()) throw Error('access ended')
        const update = decideNow()
        const draft = snapshot(update)
        const existing = draft.receipt
        apply(draft, revision + '-closed')
        if (existing || !draft.receipt) return
        Object.assign(pair.original(), { open: false, revision: draft.revision })
        state.receipt = draft.receipt
        state.committed = structuredClone(update)
        state.earned = update.steps.flatMap(step => step.earned ?? [])
        state.writes++
        if (state.loseReply) {
          state.loseReply = false
          state.permitted = false
          throw Error('lost reply')
        }
      },
    })
  }
  function reconcile() {
    if (!canClose() || !state.earned?.length) return 'unknown'
    const { set, evidence } = inspect(pair, state)
    const [original] = state.earned, result = checkEarned(original, set, evidence)
    if (result.state === 'regressed') {
      // This is only a signal. Save the failure with the time from the release owner, and let `repair` decide.
      const { target, cohort } = original.end, row = { ...pair.links[1], target, cohort, source: 'release owner', receipt: 'change-' + result.at, at: result.at, failedMs: state.offMs }
      if (!state.failures.some(old => isDeepStrictEqual(old, row))) state.failures.push(row)
      const answer = repair({ original, failures: state.failures, restored: [], reserved: [...state.repairs.keys()] }, set, { evidence, elsewhere: [], runs: [] })
      assert.equal(answer.key, result.key)
      if (answer.start) state.repairs.set(answer.key, { ticket, outcome: original.outcome })
    }
    return result.state
  }
  return { state, see, close, reconcile }
}

async function externallyClosed(race, withdraw) {
  const pair = await sharedTicket()
  const links = pair.read(), { state, close } = openTracker(pair)
  const native = () => Object.assign(pair.original(), { open: false, revision: 'native-2' })
  if (race) state.rollout = release(2, true)
  else native()
  const uncertain = { status: 'uncertain', delivered: null }
  assert.deepEqual(close(race ? native : undefined), uncertain)
  const closed = structuredClone(pair.original())
  assert.equal((await pair.tracker.finished(project, pair.ticket.ref)).revision, 'native-2')
  assert.deepEqual((await pair.tracker.search(project)).tickets, [])
  assert.deepEqual(pair.read(), links)

  const next = openTracker(pair, state)
  for (const grant of [false, undefined]) {
    state.inspect = grant
    assert.equal(next.see(), null)
    assert.deepEqual(next.close(), uncertain)
  }
  state.inspect = true
  state.permitted = false
  state.rollout = release(3, false)
  const pending = next.see()
  assert.deepEqual(pending.steps.map(step => step.reason ?? step.met), [true, 'not switched on'])
  assert.equal(pending.accepted, false)
  for (const wrong of [null, { independent: false }, { target: 'preview' }, { cohort: 'staff' }, { build: 'old' }, { check: 'launch' }]) {
    state.rollout = release(4, true)
    state.rollout.use = wrong && { ...state.rollout.use, ...wrong }
    assert.notEqual(next.see().accepted, true)
    assert.ok(next.see().steps.every(step => !step.earned))
  }
  state.rollout = release(5, true)
  const verified = next.see()
  assert.equal(verified.accepted, true)
  const [earned] = verified.steps.flatMap(step => step.earned ?? [])
  assert.equal(earned.outcome, pair.links[1].outcome)
  assert.deepEqual(next.close(), uncertain)
  state.permitted = true
  assert.deepEqual(next.close(), uncertain)
  assert.equal(next.reconcile(), 'unknown')
  assert.equal(state.repairs.size, 0)

  pair.edit(withdraw)
  const { set, evidence } = inspect(pair, state)
  assert.equal(checkEarned(earned, set, evidence).state, 'ended')
  assert.equal(set.steps[1].status, withdraw ? 'withdrawn' : 'replaced')
  assert.equal(next.see().accepted, withdraw ? true : null)
  assert.deepEqual(next.close(), uncertain)
  assert.deepEqual(pair.original(), closed)
  assert.deepEqual([state.writes, state.receipt, state.committed], [0, undefined, undefined])
}

async function racedClosure() {
  const pair = await sharedTicket()
  const { state, close } = openTracker(pair)
  state.rollout = release(2, true)
  const original = structuredClone(pair.original())
  for (const changed of [{ generation: 'new' }, { revision: 'new' }, { held: true }, { consumers: ['lost'] }]) {
    close(() => Object.assign(pair.original(), changed))
    assert.equal(state.writes, 0)
    delete pair.original().held
    Object.assign(pair.original(), original)
  }
  const next = openTracker(pair, state)
  let winner
  const interrupted = close(() => { winner = next.close() })
  assert.equal(winner?.status, 'Done')
  assert.equal(interrupted.status, 'uncertain')
  assert.deepEqual(close(), winner)
  assert.equal((await pair.tracker.finished(project, pair.ticket.ref)).revision, winner.receipt.revision)
  assert.equal(state.writes, 1)
}

const phone = { target: 'app', cohort: 'phone players' }

// The facts of the phone app, and a probe that says when it started. The probe is simulated.
function onPhone(at, ranMs, readMs) {
  const target = { target: phone.target, at }, build = 'app-' + at, receipt = 'phone-' + at + '-' + ranMs
  return {
    row: { ...phone, observedMs: readMs, facts: { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c1'] },
      serving: { ...target, build, changes: ['c1'] }, exposure: { ...target, cohort: phone.cohort, enabled: true },
      use: { ...target, build, cohort: phone.cohort, independent: true, passed: true, check: reopen, receipt } } },
    run: { ...phone, at, check: reopen, receipt, ranMs },
  }
}

// One lock for the saved rows, the next checks, the repair and the raise. The last two have a receipt each. Every reader uses the same record. `inbox` holds each permitted report until its result is saved. `runs` keeps each permitted run, also without its start, because a later one can contradict it.
// Only `shown` leaves the audience of the promise.
function openRepairs(pair, state) {
  // A known start replaces a missing one only for the same place, receipt, check and revision. Every other difference stays.
  const complete = runs => runs.filter(run => run.ranMs !== null || !runs.some(other => other.ranMs !== null && isDeepStrictEqual({ ...other, ranMs: null }, run)))
  const saved = { history: { original: state.earned[0], failures: [], restored: [], reserved: [] }, tickets: new Map(), raises: [], inbox: [], runs: [], next: [], shown: { id: 'repair-of-a-result', status: 'fixed' } }
  const status = { settled: 'fixed', restored: 'fixed', open: 'being repaired', unresolved: 'being checked', unknown: 'being checked', ended: 'no longer promised' }
  function look(login, { failure, checks = [], runs = [], links = set => set, crash = false, lose = false } = {}) {
    if (state.inspect !== true || state.permitted !== true || login.ended) return 'denied'
    if (failure) saved.inbox.push(structuredClone(failure))
    for (const run of [...runs, ...checks.map(c => c.run)]) if (!saved.runs.some(old => isDeepStrictEqual(old, run))) saved.runs.push(structuredClone(run))
    const next = structuredClone(saved), { history } = next, seen = inspect(pair, state), { evidence } = seen, set = links(seen.set)
    for (const row of next.inbox) if (!history.failures.some(old => isDeepStrictEqual(old, row))) history.failures.push(row)
    const answer = repair(history, set, { evidence, elsewhere: checks.map(c => c.row), runs: complete(saved.runs) })
    // Nothing can be decided from an incomplete list. The reports, the next checks and the repair wait for the next read.
    if (answer.state === 'unknown') {
      saved.shown.status = status.unknown
      return 'unknown'
    }
    if (answer.state === 'open') {
      if (answer.start) history.reserved.push(answer.key)
      // The same repair goes on if its ticket was closed too early.
      next.tickets.set(answer.key, { open: true })
      // Build Queue decides with its hold of now.
      if (answer.confirmed && !state.held && !next.raises.includes(answer.key)) next.raises.push(answer.key)
    }
    if (answer.state === 'restored') {
      history.restored.push({ earned: answer.earned, covers: answer.covers })
      // Close only the repair of this occurrence, if there is one. A restoration never makes a ticket.
      const done = next.tickets.get(answer.key)
      if (done) done.open = false
    }
    // The next checks are saved for the owner of the promise in the same transaction that retires the reports.
    next.next = answer.waiting ?? []
    next.shown.status = status[answer.state]
    next.inbox = []
    if (crash) throw Error('crash')
    Object.assign(saved, next)
    if (lose) throw Error('lost reply')
    return answer.state
  }
  return { saved, look }
}

// A phone failure after a desktop proof gets one repair, and only a later phone check can finish it.
async function repairedOnPhone() {
  const pair = await sharedTicket(), { state, close } = openTracker(pair)
  state.rollout = release(2, true)
  assert.equal(close().status, 'Done')
  const [proof] = state.earned, step = pair.links[1], { saved, look } = openRepairs(pair, state)
  const first = {}, second = {}

  // The creator reports it in a message of its own. Intake confirms the repeat and names the same key.
  pair.clock.ms = 100
  const message = { project, source: 'phone-report', revision: 1, by: 'creator', atMs: 90, text: 'My levels do not reopen on my phone.',
    pieces: [{ part: 'phone', quote: 'My levels do not reopen on my phone.', summary: 'Phone saves', check: 'Reopens on a phone', kind: 'outcome', steps: [{ workKey: 'phone', needs: ['phone saves'] }] }] }
  const [report] = recordOutcomes(message, pair.outcomes).outcomes
  const repeat = findRepeat({ project, original: { project, ref: step.outcome, version: step.version, workKey: step.workKey },
    judged: { kind: 'same fault', report: { project, ref: report.ref, version: report.version }, missed: phone, proof } }, {
    transact: (scope, apply) => pair.outcomes.transact(scope, (ledger, now) => apply(ledger, { ...now, proof: () => proof, supported: () => true, priority: () => 'open' })),
  })
  assert.equal(repeat.kind, 'repeat')
  // The owner of the evidence has the observation behind this version of the report, with its time and revision. The message was sent at 90.
  const observed = { source: 'player checks', receipt: 'seen-41', at: 8, failedMs: 80 }, observations = new Map([[repeat.signal.report.ref + '@1', observed], ['a second report@1', observed]])
  const { ref, version } = repeat.signal.report, failure = { ...step, ...repeat.signal.missed, ...observations.get(ref + '@' + version) }

  // A crash before the commit keeps the report. A lost reply after it repeats nothing.
  assert.throws(() => look(first, { failure, crash: true }), /crash/)
  assert.deepEqual([saved.inbox, saved.raises, saved.history.failures], [[failure], [], []])
  assert.throws(() => look(first, { lose: true }), /lost reply/)
  assert.equal(saved.inbox.length, 0)
  first.ended = true
  // A login without the right leaves no row, effect or report for the next reader.
  const before = structuredClone(saved)
  assert.equal(look(first, { failure: { ...failure, receipt: 'from outside', failedMs: 85 } }), 'denied')
  assert.deepEqual(saved, before)
  assert.equal(look(second, { failure }), 'open')
  assert.equal(look(second, { failure: { ...step, ...phone, ...observations.get('a second report@1') } }), 'open')
  assert.deepEqual([[...saved.tickets.keys()], saved.raises, saved.history.failures.length], [[repeat.signal.key], [repeat.signal.key], 1])

  // The repair ticket closes early, and the desktop passes again.
  saved.tickets.get(repeat.signal.key).open = false
  state.ms = 120
  // Each run of the probe has a receipt of its own, on the same revision.
  const onDesktop = ranMs => {
    const receipt = 'play-3-' + ranMs
    const run = { target: live.target, cohort: live.cohort, at: 3, check: reopen, receipt, ranMs }
    state.rollout = release(3, true, run)
    return run
  }
  const desktop = onDesktop(110)
  assert.equal(look(second, { runs: [desktop] }), 'open')
  assert.deepEqual([...saved.tickets.values()], [{ open: true }])
  for (const [at, ranMs] of [[8, 70], [8, 80], [7, 110]]) assert.equal(look(second, { runs: [desktop], checks: [onPhone(at, ranMs, 120)] }), 'open')
  const good = onPhone(8, 110, 120)
  assert.equal(look(second, { runs: [desktop], checks: [{ ...good, run: { ...good.run, ranMs: null } }] }), 'open')
  state.permitted = false
  assert.equal(look(second, { runs: [desktop], checks: [good] }), 'denied')
  state.permitted = true
  assert.equal(saved.history.restored.length, 0)
  // The reply is lost after the repair was closed. The retry finds the proof and opens nothing.
  assert.throws(() => look(second, { runs: [desktop], checks: [good], lose: true }), /lost reply/)
  const third = {}, closed = [[repeat.signal.key, { open: false }]]
  assert.deepEqual([...saved.tickets], closed)
  assert.equal(look(third, { runs: [desktop], checks: [good] }), 'settled')
  assert.equal(look(third, { failure }), 'settled')
  assert.deepEqual([[...saved.tickets], saved.history.restored.length], [closed, 1])
  assert.equal(look(third, { failure: { ...failure, receipt: 'late', failedMs: 75 } }), 'settled')
  assert.equal(look(third, { failure: { ...failure, receipt: 'unknown', at: null } }), 'unresolved')
  assert.deepEqual([saved.raises.length, saved.tickets.size, saved.history.restored.length], [1, 1, 1])
  assert.deepEqual([saved.history.original, saved.history.failures.length], [proof, 3])

  // Its owner supplies the missing revision under the same receipt. The first row stays.
  assert.equal(look(third, { failure: { ...failure, receipt: 'unknown' } }), 'settled')
  assert.equal(saved.history.failures.length, 4)

  // The check started at 110 and was read at 120. A failure between them starts nothing, and its place is saved as the next check before the report goes.
  const between = { ...failure, receipt: 'between', failedMs: 115 }
  assert.throws(() => look(third, { failure: between, crash: true }), /crash/)
  assert.deepEqual([saved.inbox, saved.next], [[between], []])
  assert.equal(look(third), 'unresolved')
  assert.deepEqual([saved.inbox, saved.next.map(({ target, why }) => [target, why])], [[], [[live.target, 'no fresh proof'], [phone.target, 'no fresh proof']]])
  assert.equal(look(second, { failure: between }), 'unresolved')
  assert.equal(saved.raises.length, 1)
  // What leaves the audience has no place, receipt, time, key or word of the report.
  assert.deepEqual(saved.shown, { id: 'repair-of-a-result', status: 'being checked' })
  state.ms = 126
  assert.equal(look(second, { runs: [onDesktop(125)], checks: [onPhone(8, 125, 126)] }), 'restored')
  // It passed without a new repair. The proof stays for the host, and no ticket covers the report because of it.
  assert.deepEqual([saved.raises.length, saved.next, saved.shown.status, [...saved.tickets], saved.history.restored.length], [1, [], 'fixed', closed, 2])
  const told = readOutcomes(project, pair.outcomes).outcomes.find(row => row.ref === ref)
  assert.deepEqual(told.steps.map(row => [row.state, row.ticket ?? null]), [['pending', null]])

  // A failure after the last observation is a second occurrence. The queue is on hold, so only the repair starts, and its ticket closes too early.
  state.held = true
  // The list of links is incomplete when the report comes. It stays pending, and nobody is told that the result is fixed.
  const report130 = { ...failure, receipt: 'again', failedMs: 130 }, settled = structuredClone(saved.history)
  assert.equal(look(third, { failure: report130, links: set => ({ ...set, complete: false }) }), 'unknown')
  assert.deepEqual([saved.inbox, saved.shown.status, saved.history, saved.tickets.size], [[report130], 'being checked', settled, 1])
  // The next complete read finds it without a new report.
  assert.equal(look(second), 'open')
  assert.deepEqual([saved.inbox, saved.shown.status, saved.history.failures.at(-1)], [[], 'being repaired', report130])
  assert.equal(look(second, { failure: { ...failure, receipt: 'again too', failedMs: 131 } }), 'open')
  assert.deepEqual([saved.raises.length, saved.tickets.size], [1, 2])
  const [, again] = saved.tickets.keys()
  saved.tickets.get(again).open = false
  // The end of the hold is a reason to look by itself. No report arrives.
  state.held = false
  assert.equal(look(first), 'denied')
  assert.throws(() => look(third, { crash: true }), /crash/)
  assert.equal(saved.raises.length, 1)
  assert.throws(() => look(third, { lose: true }), /lost reply/)
  assert.equal(look(second), 'open')
  assert.deepEqual([saved.raises, [...saved.tickets]], [[repeat.signal.key, again], [...closed, [again, { open: true }]]])

  // The third occurrence is repaired before the hold ends, so nothing is raised for it.
  const passed = ms => { state.ms = ms + 1; return { runs: [onDesktop(ms)], checks: [onPhone(8, ms, ms + 1)] } }
  assert.equal(look(second, passed(140)), 'restored')
  state.held = true
  assert.equal(look(second, { failure: { ...failure, receipt: 'third', failedMs: 150 } }), 'open')
  assert.equal(look(third, passed(160)), 'restored')
  state.held = false
  assert.equal(look(third), 'settled')
  assert.deepEqual([saved.raises.length, [...saved.tickets.values()]], [2, Array(3).fill({ open: false })])

  // A phone check ran from 155 to 170 and failed, and the last observation was at 161. Its end would start a repair for a fault that can be older.
  const straddles = { ...failure, source: 'phone probe', receipt: 'run-155', failedMs: null }, { history } = saved
  const atItsEnd = repair({ ...history, failures: [...history.failures, { ...straddles, failedMs: 170 }] }, inspect(pair, state).set, { evidence: [], elsewhere: [], runs: [] })
  assert.deepEqual([atItsEnd.state, atItsEnd.start], ['open', true])
  // So its moment is unknown. A newer good check does not remove it. Only its owner can say that it was at 158.
  assert.equal(look(second, { failure: straddles }), 'unresolved')
  assert.equal(look(third, passed(180)), 'unresolved')
  assert.ok(saved.next.some(({ target, why }) => target === phone.target && why === 'unknown failure'))
  assert.equal(look(second, { failure: { ...straddles, failedMs: 158 } }), 'settled')
  assert.deepEqual([saved.raises.length, saved.tickets.size, saved.history.failures.filter(row => row.receipt === 'run-155').length], [2, 3, 2])
  // Each repair was reserved once.
  assert.deepEqual(saved.history.reserved, [...saved.tickets.keys()])
  // Every run that proved a place has its own receipt.
  const covers = saved.history.restored.flatMap(row => row.covers)
  assert.deepEqual([covers.length, new Set(covers.map(row => row.receipt)).size], [8, 8])
  // A saved cover that names another run than its proof decides nothing any more, although the last answer was `settled`.
  const spoiled = structuredClone(history)
  spoiled.restored.at(-1).covers[0].receipt = 'play-other'
  assert.equal(repair(spoiled, inspect(pair, state).set, { evidence: [], elsewhere: [], runs: [] }).state, 'unknown')
  // A run after the next failure cannot carry the receipt of an older run.
  const reused = passed(190), row = { ...failure, receipt: 'reuse', failedMs: 185 }, old = history.restored.at(-1).covers[0].receipt
  const { set, evidence } = inspect(pair, state), saw = evidence.find(item => item.outcome === step.outcome)
  saw.facts.use.receipt = old
  const now = { evidence, elsewhere: reused.checks.map(c => c.row), runs: [{ ...reused.runs[0], receipt: old }, ...reused.checks.map(c => c.run)] }
  assert.equal(repair({ ...history, failures: [...history.failures, row] }, set, now).state, 'open')

  // The first proof counts too, without any earlier repair. Its receipt cannot name a later run or another revision.
  const { original } = history, fault = { ...failure, target: live.target, cohort: live.cohort, receipt: 'at home' }
  const claim = (at, failedMs, ranMs, receipt) => {
    const seen = inspect(pair, state)
    seen.evidence.find(item => item.outcome === step.outcome).facts.use.receipt = receipt
    return repair({ original, failures: [{ ...fault, at, failedMs }], restored: [], reserved: [] }, seen.set, { evidence: seen.evidence, elsewhere: [], runs: [{ ...desktop, at, ranMs, receipt }] }).state
  }
  assert.deepEqual([claim(3, 185, 190, 'play-3-190'), claim(3, 185, 190, original.receipt)], ['restored', 'open'])
  state.rollout = release(original.at, true)
  assert.deepEqual([claim(2, 185, 190, 'play-2-190'), claim(2, 185, 190, original.receipt)], ['restored', 'open'])
  // The same run can be read again.
  assert.equal(claim(2, original.observedMs - 2, original.observedMs - 1, original.receipt), 'restored')

  // The phone was last read at 170. An older read of it proves nothing, although the desktop was read later.
  const later = structuredClone(history), fresh = passed(190)
  later.restored.at(-1).covers.find(row => row.target === phone.target).observedMs = 170
  later.failures.push({ ...failure, receipt: 'at 162', failedMs: 162 })
  const reread = ms => { const { row, run } = onPhone(8, 165, ms), seen = inspect(pair, state); return repair(later, seen.set, { evidence: seen.evidence, elsewhere: [row], runs: [...fresh.runs, run] }).state }
  assert.deepEqual([reread(169), reread(170)], ['unresolved', 'restored'])

  // The phone check that was saved with a start at 160 comes again and contradicts itself, so nobody knows if it saw the failure of 158.
  const [accepted] = saved.history.restored.at(-1).covers.filter(row => row.target === phone.target), { observedMs, ...same } = accepted
  const kept = structuredClone(saved), partial = { ...same, ranMs: null }, incomplete = set => ({ ...set, complete: false })
  // The same run says nothing new, with or without its start.
  for (const runs of [[same], [partial], [partial, same], [same, partial]]) assert.deepEqual([look(third, { runs }), look(second)], ['settled', 'settled'])
  for (const change of [{ ranMs: 157 }, { at: 9, ranMs: null }, { check: 'another check', ranMs: null }]) {
    const conflict = { ...same, ...change }
    // Known starts of another receipt and of another place are no start of this run.
    const others = [{ ...conflict, receipt: 'phone-other', ranMs: 150 }, { ...conflict, target: live.target, cohort: live.cohort, ranMs: 150 }]
    for (const runs of [[same, conflict, ...others], [...others, conflict, same]]) for (const links of [set => set, incomplete]) {
      Object.assign(saved, structuredClone(kept))
      state.permitted = false
      assert.equal(look(third, { runs }), 'denied')
      state.permitted = true
      assert.deepEqual(saved, kept)
      assert.equal(look(third), 'settled')
      state.held = true
      assert.equal(look(third, { runs, links }), links === incomplete ? 'unknown' : 'unresolved')
      state.held = false
      // The next login does not get these runs again, but the record has them. No repair, no raise and no success, however often it looks.
      assert.deepEqual([look(second), look(third), look(second, { runs: [partial, same] })], Array(3).fill('unresolved'), JSON.stringify(change))
      assert.deepEqual([saved.shown.status, saved.raises.length, [...saved.tickets.values()], saved.next.map(row => row.why)], ['being checked', 2, Array(3).fill({ open: false }), ['no fresh proof', 'no fresh proof']])
      // A new check without its start is not enough. Its start can come later, and the contradiction stays in the record.
      const now = passed(192), late = now.checks.map(check => ({ ...check, run: { ...check.run, ranMs: null } }))
      assert.equal(look(second, { ...now, checks: late }), 'unresolved')
      assert.equal(look(second, now), 'restored')
      assert.deepEqual([look(third), look(third, { checks: late }), saved.raises.length, saved.tickets.size], ['settled', 'settled', 2, 3])
    }
  }

  // The promise is withdrawn. That ends the work, but it does not mean that the fault is fixed.
  const withdrawn = set => ({ ...set, steps: set.steps.map(row => row.outcome === step.outcome ? { ...row, status: 'withdrawn' } : row) })
  assert.equal(look(third, { failure: { ...failure, receipt: 'last', failedMs: 200 }, links: withdrawn }), 'ended')
  assert.deepEqual([saved.shown.status, saved.raises.length, saved.tickets.size], ['no longer promised', 2, 3])
  assert.equal(state.writes, 1)
}

// Both versions have the display label "Reopen". Only the probe can say which definition ran.
function compareDefinitions() {
  const ticket = { scope: project, ref: '42', generation: '1' }
  const step = { ...ticket, outcome: 'saves', workKey: 'save', version: 2 }
  const file = { kind: 'file', name: 'level.zip' }
  const definitions = [reopen, 'levels.reopen@2']
  const landing = { branch: 'main', landed: true, changes: ['c1'] }
  let checks = 0, copied = 0, falsePasses = 0, falseRefusals = 0

  for (const end of [live, file]) for (const expected of definitions) {
    const agreedMs = 30
    const set = { ...ticket, version: 'links-2', complete: true, steps: [{ ...step, status: 'active' }],
      agreements: [{ ...step, end: { ...end, check: expected }, agreedMs }] }
    for (const actual of definitions) for (const current of [true, false]) for (const ranMs of [20, 40]) {
      const receipt = [end.kind, actual, current, ranMs].join('/')
      const accepts = check => {
        const run = { check, receipt }
        const facts = end.kind === 'file'
          ? { kind: 'file', file: { name: file.name, digest: 'level-2' },
              use: { ...run, digest: current ? 'level-2' : 'level-1', independent: true, passed: true } }
          : { kind: 'live', landing, ...release(2, true, run) }
        if (!current && end.kind === 'live') facts.use.at = 1
        return acceptance(ticket, set, [{ ...step, observedMs: 50, facts }]).accepted
      }
      const valid = current && actual === expected
      assert.equal(accepts(actual), valid ? true : null, receipt)
      checks++
      // Two weaker callers copy the agreement or try to repair that mistake with a start-time filter.
      const byLabel = accepts(expected) === true
      if (byLabel && !valid) copied++
      if (byLabel && ranMs >= agreedMs && !valid) falsePasses++
      if (byLabel && ranMs < agreedMs && valid) falseRefusals++
    }
  }
  assert.deepEqual({ checks, copied, falsePasses, falseRefusals }, { checks: 32, copied: 8, falsePasses: 4, falseRefusals: 4 })
}

test('a merged save feature and a usable one share a ticket but earn different proof', async () => {
  compareDefinitions()
  await racedClosure()
  for (const race of [false, true]) for (const withdraw of [false, true]) await externallyClosed(race, withdraw)
  await repairedOnPhone()
  const pair = await sharedTicket()
  const host = openTracker(pair)
  const { state, close, see } = host
  assert.deepEqual(see().steps.map(step => step.reason ?? step.met), [true, 'not switched on'])
  assert.equal(close().status, 'withheld')
  const different = { check: 'levels.reopen@2', receipt: 'offline-2' }
  state.rollout = release(2, true, different)
  assert.equal(see().accepted, null, 'a run of a different definition cannot close the ticket')
  assert.equal(close().status, 'withheld')
  state.rollout = release(2, true)
  assert.equal(see().accepted, true)
  for (const change of [
    rows => rows.pop(),
    rows => { rows[1].released = false },
    rows => { rows[1].steps[0].disputed = ['other'] },
    rows => { rows[1].steps[0].state = 'pending' },
    rows => { rows[1].steps[0].ticket = 'other' },
    rows => { rows[1].unsettled = ['no reply'] },
  ]) {
    const rows = pair.read()
    change(rows)
    const partial = openTracker({ ...pair, read: () => rows })
    partial.state.rollout = release(2, true)
    assert.equal(partial.see().accepted, null)
    assert.equal(partial.close().status, 'withheld')
    assert.equal(partial.state.writes, 0)
  }
  const changing = await sharedTicket()
  const candidate = openTracker(changing)
  candidate.state.rollout = release(2, true)
  candidate.close(() => changing.edit())
  assert.equal(candidate.state.writes, 0)
  assert.equal((await changing.cover(changing.ids[1])).kind, 'stale')
  assert.equal(candidate.see().accepted, null)
  for (const stale of [null, { independent: false }, { cohort: 'staff' }, { build: 'older' }, { at: 1 }]) {
    state.rollout = release(2, true)
    state.rollout.use = stale && { ...state.rollout.use, ...stale }
    assert.equal(close().status, 'withheld')
  }
  state.rollout = release(2, true)
  close(() => { state.rollout = release(3, false) })
  assert.equal(state.writes, 0)
  state.rollout = release(4, true)
  close(() => { state.inspect = false })
  assert.equal(see(), null)
  assert.equal(state.writes, 0)
  state.inspect = true
  close(() => { state.permitted = false })
  assert.equal(state.writes, 0)
  state.permitted = true
  state.loseReply = true
  assert.equal(close().status, 'uncertain')
  assert.equal(state.writes, 1)
  const successor = openTracker(pair, state)
  assert.equal(successor.close().receipt, undefined)
  state.permitted = true
  state.inspect = false
  assert.equal(successor.close().receipt, undefined)
  assert.equal(successor.reconcile(), 'unknown')
  state.inspect = true
  const receipt = successor.close()
  assert.equal(receipt.status, 'Done')
  assert.equal(receipt.receipt.intent.generation, pair.original().generation)
  assert.equal((await pair.tracker.search(project)).tickets.length, 0)
  assert.equal((await pair.tracker.finished(project, pair.ticket.ref)).revision, receipt.receipt.revision)
  assert.equal(state.earned.length, 1)
  assert.equal(state.earned[0].outcome, pair.links[1].outcome)
  state.ms += 2 * 86_400_000
  const earned = structuredClone(state.earned)
  state.rollout = release(1, false)
  assert.equal(host.reconcile(), 'unknown')
  state.rollout = release(5, false)
  state.offMs = state.ms - 1
  state.permitted = false
  assert.equal(host.reconcile(), 'unknown')
  assert.equal(state.repairs.size, 0)
  state.permitted = true
  assert.equal(host.reconcile(), 'regressed')
  assert.equal(successor.reconcile(), 'regressed')
  assert.deepEqual([state.repairs.size, state.failures.length], [1, 1])
  assert.deepEqual([...state.repairs.values()], [{ ticket: pair.ticket, outcome: pair.links[1].outcome }])
  state.rollout = release(6, true)
  assert.equal(host.reconcile(), 'holds')
  pair.edit(true)
  assert.equal(host.reconcile(), 'ended')
  assert.deepEqual(state.earned, earned)
  assert.equal(state.repairs.size, 1)
  assert.deepEqual(close(), receipt)
  assert.equal((await pair.tracker.finished(project, pair.ticket.ref)).revision, receipt.receipt.revision)
  assert.equal(state.writes, 1)
})
