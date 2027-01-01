// The installed Intake, Tracker, Claims and Tickets decide. Storage, clock, logins and the merge are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as intake from '@aiur/group-intake/outcomes'
import { checkPickup } from '@aiur/group-intake/pickup'
import { submitIntake, transferContext } from '@aiur/group-intake/submit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

/** Each check has its own world. One failure does not hide another. */
const checks = new Map(), check = (name, run) => checks.set(name, run), worlds = []
const { coverOutcome, readOutcomes, recordOutcomes, releaseOutcome } = intake
const project = 'game', saved = ['saved level reopens'], offline = ['saved level reopens offline'], secret = 'Tim asked'
const request = (needs, check, more) => ({ needs, check, workKey: 'reopen', summary: 'Levels', ...more })
const first = request(saved, 'Reopen a level'), recheck = request(saved, 'Reopen a level offline'), phone = request(saved, 'Reopen a level on a phone')

function world() {
  const w = { ms: 30, count: 0, grants: { ann: 1, ben: 2, sam: 3 }, receive: true, once: true, before: {}, after: {}, version: 0,
    ledger: { messages: new Map(), outcomes: new Map() },
    state: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } } }
  const next = () => String(++w.count), leases = { transact: (_, decide) => decide(w.state.claims, w.ms) }
  // A host without the new entry cannot answer for an outcome.
  w.recorded = (command, revision) => intake.outcomeRecorded?.(w.ledger, command, revision) ?? null
  const key = step => intake.stepKey?.(project, step) ?? JSON.stringify([project, step.workKey])
  function open(login) {
    const access = () => w.grants[login] ? 'publish' : 'denied'
    const store = { transact: (_, decide) => decide(w.ledger, { ms: w.ms, access: access(), wording: false, release: true, next }) }
    const tracker = intakeTracker({ transact: (_, decide) => decide(w.state, { ms: w.ms, access: access(), grant: String(w.grants[login]), next,
      canReceive: () => w.receive, idle: () => w.idle ?? null, recorded: (...args) => w.recorded(...args) }) },
    { claim: input => claim(input, leases), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: String(w.grants[login]) })
    // One fault at a time, before the call or after it has saved its effect.
    const port = Object.fromEntries(Object.entries(w.adapt?.(tracker) ?? tracker).map(([name, call]) => [name, async (...args) => {
      const early = w.before[name]
      delete w.before[name]
      await early?.()
      const result = await call(...args), fault = w.after[name]
      delete w.after[name]
      await fault?.(result)
      return result
    }]))
    return { store, tracker, desk: { tracker: port, tell: port.tell, ...(w.once && { tellOnce: port.tellOnce }), grant: name => name === login ? w.grants[login] : undefined, approve: async () => true, covers: (needs, t) => w.missed ? [] : needs.filter(need => t.needs.includes(need)) } }
  }
  w.desk = login => open(login).desk
  w.shelf = () => open('ben').tracker.shelf(project)
  w.cover = async (login = 'ann', version = w.version, ref = 'O1') => { const { store, desk } = open(login); return coverOutcome({ project, ref, version, actor: login }, store, desk) }
  /** Sam records and releases, Ann and Ben cover. A message has another revision than the version that it makes. */
  w.say = ({ needs, check, workKey, summary, steps = [{ workKey, needs }], draft }) => {
    const { store } = open('sam'), quote = secret + ' ' + ++w.version
    assert.equal(recordOutcomes({ project, source: 'chat', revision: w.version * 10, by: 'tim', atMs: 1, link: 'chat/tim', text: quote, pieces: [{ part: 'tim 1', kind: 'outcome', quote, summary, check, steps }] }, store).kind, 'saved')
    if (!draft) assert.equal(releaseOutcome({ project, ref: 'O1', version: w.version, by: 'sam', summary, check, steps }, store).kind, 'released')
  }
  w.cancel = () => assert.equal(recordOutcomes({ project, source: 'chat', revision: ++w.version * 10, by: 'tim', atMs: 1, text: secret, pieces: [{ part: 'tim 1', kind: 'withdrawal', quote: secret }] }, open('sam').store).kind, 'saved')
  /** One outcome of another person. */
  w.other = ({ needs, check, workKey, conflicts }) => {
    const { store } = open('sam'), steps = [{ workKey: workKey + ' too', needs, ...(conflicts && { conflicts }) }], piece = { part: 'a', kind: 'outcome', quote: secret, summary: 'Lee', check, steps }
    const [{ ref }] = recordOutcomes({ project, source: 'lee', revision: 10, by: 'lee', atMs: 1, text: secret, pieces: [piece] }, store).outcomes
    assert.equal(releaseOutcome({ project, ref, version: 1, by: 'sam', summary: 'Lee', check, steps }, store).kind, 'released')
    return ref
  }
  w.withdraw = ref => assert.equal(recordOutcomes({ project, source: 'lee', revision: 20, by: 'lee', atMs: 1, text: secret, pieces: [{ part: 'a', kind: 'withdrawal', quote: secret, of: { ref, version: 1 } }] }, open('sam').store).kind, 'saved')
  w.view = ref => intake.readTicketNeeds?.(project, { ref, ...w.state.tickets.get(ref) }, open('ann').store)
  w.ask = async wanted => { w.say(wanted); return w.cover() }
  w.work = (ref, holder) => claim({ repoId: project, workKey: ref, scopes: ['work ' + ref], holder, expectedGeneration: w.state.claims.leases.get(ref)?.generation ?? '0', op: holder + ref, action: 'acquire', ttlMs: 1000 }, leases)
  /** The next worker of this ticket. Without a name nobody has it. */
  w.hand = (ref, holder) => {
    const lease = w.state.claims.leases.get(ref)
    if (!lease) { if (holder) w.work(ref, holder) } else Object.assign(lease, holder ? { holder, generation: String(Number(lease.generation) + 1), expiresAtMs: w.ms + 1000 } : { expiresAtMs: 0 })
  }
  w.told = () => [...w.state.notices.values()].map(({ to, ref }) => to + ' ' + ref)
  w.open = () => [...w.state.tickets].filter(([, ticket]) => ticket.open).map(([ref]) => ref)
  w.merge = ref => Object.assign(w.state.tickets.get(ref), { open: false, revision: 'merged' + next() })
  w.read = () => readOutcomes(project, open('sam').store).outcomes[0]
  w.earlier = () => w.read().earlier
  /** What a worker gets: only the outcome that is ready now, read in the step of its claim. */
  w.pickup = (version, actor) => {
    const { check, steps: [step] } = w.ledger.outcomes.get('O1').versions[version - 1], ticket = w.state.keys.get(key(step)), row = w.state.tickets.get(ticket)
    const pin = { workKey: step.workKey, ticket, generation: row.generation, revision: row.revision }, who = { project, actor, grant: 'g' }
    const reason = checkPickup({ ...who, ref: 'O1', version, ...pin }, { ...who, access: 'publish', complete: true, ledger: w.ledger, link: { ...pin, ...row, project, complete: true } })
    return reason === 'ready' ? { ticket, check, needs: step.needs, claimed: w.work(ticket, actor) !== 'lost' } : reason
  }
  /**
   * The words of a message, who said them, its source, link and part names stay in the ledger (`Piece` and `wording` in group-intake/src/outcomes.ts,
   * "Release" in its OUTCOMES.md). Here nobody has the right to read them, so no saved tracker field and no answer may have them.
   */
  w.settled = () => {
    const all = value => JSON.stringify(value, (_, item) => item instanceof Map ? [...item] : item), named = value => all(value).match(/tim\b|chat/gi) ?? []
    w.grants.ben = 2
    const answers = [readOutcomes(project, open('ben').store), ...[...w.state.tickets.keys()].map(w.view)]
    assert.deepEqual([answers[0].kind, named(w.ledger).length > 0, named(w.state), named(answers)], ['outcomes', true, [], []], 'private words')
    assert.deepEqual(Object.keys({ ...w.before, ...w.after }), [], 'a planned fault that never happened')
  }
  worlds.push(w)
  return w
}
/** The first version has a ticket, and Wes works on it. */
async function started(wanted = first) {
  const w = world(), { kind, outcome } = await w.ask(wanted)
  assert.equal(kind, 'covered')
  const [{ ticket }] = outcome.steps
  assert.equal(w.work(ticket, 'wes').generation, '1')
  return { w, ticket }
}
async function finished() { const found = await started(); found.w.merge(found.ticket); return found }
const lost = () => { throw new Error('reply lost') }
/** The host of Ann ends here. */
const gone = w => () => { delete w.grants.ann; lost() }
/** The same fault, but for the second notice of one change. */
const second = (w, when, fault) => { w[when].tellOnce = () => { w[when].tellOnce = fault } }
/** A correction is open, `merged` has the merged ticket and `worker` the correction. Then the check changes. Only notices of this change count. */
async function changing(merged, worker, once = true) {
  const { w, ticket } = await finished(), { outcome: { steps: [{ ticket: fix }] } } = await w.ask(recheck)
  w.hand(ticket, merged)
  w.hand(fix, worker)
  Object.assign(w, { once })
  w.state.notices.clear()
  w.say(phone)
  return { w, ticket, fix }
}
/** Three later covers by two logins. They all find the same notices. */
async function repeat(w, told, notice, why) {
  w.grants.ann = 1
  for (const login of ['ben', 'ann', 'ben']) {
    const { kind, outcome } = await w.cover(login)
    assert.deepEqual([kind, outcome.steps[0].notice, w.told()], ['covered', notice, told], why)
  }
}

check('a changed check reaches the worker once, and new words stay quiet', async () => {
  const { w, ticket } = await started()
  assert.equal((await w.ask({ ...first, summary: 'My levels' })).kind, 'covered')
  assert.deepEqual(w.told(), [])
  const { revision } = w.state.tickets.get(ticket)
  assert.equal((await w.ask(recheck)).kind, 'covered')
  assert.deepEqual(w.told(), ['wes ' + ticket])
  assert.notEqual(w.state.tickets.get(ticket).revision, revision)
  const before = structuredClone(w.state.tickets)
  for (const login of ['ann', 'ben']) assert.equal((await w.cover(login)).kind, 'covered')
  assert.equal((await w.ask({ ...recheck, summary: 'Levels again' })).kind, 'covered')
  assert.deepEqual([w.told().length, w.state.tickets], [1, before])
})

check('every turn of A, B, A, B reaches the worker', async () => {
  // Once the check and the needs change, once only the check.
  for (const other of [request(offline, 'Reopen a level offline'), recheck]) {
    const { w, ticket } = await started()
    for (const [i, wanted] of [other, first, other, first].entries()) {
      assert.equal((await w.ask(wanted)).kind, 'covered')
      await w.cover('ben')
      assert.deepEqual([w.told(), w.state.tickets.get(ticket).applied.length], [Array(i + 1).fill('wes ' + ticket), i + 1])
      assert.deepEqual(w.view(ticket).current, [{ ref: 'O1', version: i + 2, check: wanted.check, needs: wanted.needs }])
    }
    assert.equal(w.state.tickets.size, 1)
  }
})

check('another work key gets its own ticket, and the return to the first key reaches its worker', async () => {
  const { w, ticket } = await started(), moved = await w.ask(request(offline, 'Reopen offline', { workKey: 'offline' }))
  const [step] = moved.outcome.steps
  assert.notEqual(step.ticket, ticket)
  assert.deepEqual([moved.kind, w.earlier(), w.told()], ['covered', [ticket], []])
  const back = await w.ask(first)
  assert.deepEqual([back.kind, back.outcome.steps[0].ticket, w.earlier(), w.told()], ['covered', ticket, [step.ticket], ['wes ' + ticket]])
})

check('a change after the merge gets one linked correction, and a later change of it reaches its worker', async () => {
  const { w, ticket } = await finished(), original = structuredClone(w.state.tickets.get(ticket))
  // New words ask for nothing new, so the merged ticket still covers them.
  assert.equal((await w.ask({ ...first, summary: 'My levels' })).outcome.steps[0].ticket, ticket)
  const { kind, outcome } = await w.ask(recheck), [{ ticket: correction }] = outcome.steps
  assert.deepEqual([kind, w.open(), w.state.tickets.get(correction).corrects], ['covered', [correction], ticket])
  assert.deepEqual([w.earlier(), w.told()], [[ticket], ['wes ' + correction]])
  await w.cover('ben')
  assert.equal((await w.ask({ ...recheck, summary: 'Levels again' })).outcome.steps[0].ticket, correction)
  assert.deepEqual([w.state.tickets.size, w.told().length, w.state.tickets.get(ticket)], [2, 1, original])
  assert.ok(w.work(correction, 'ada').generation)
  assert.equal((await w.ask(phone)).kind, 'covered')
  await w.cover('ben')
  // Wes still has the merged ticket and Ada makes the correction, so both hear of it.
  const told = ['wes ' + correction, 'wes ' + correction, 'ada ' + correction]
  assert.deepEqual([w.open(), w.told()], [[correction], told])
  // The correction is merged. The same request is then done, and the next change gets its own ticket.
  w.merge(correction)
  assert.deepEqual([(await w.cover()).kind, w.open()], ['covered', []])
  assert.equal((await w.ask(recheck)).kind, 'covered')
  await w.cover('ben')
  const [next, ...more] = w.open()
  assert.deepEqual([more, w.state.tickets.size, w.state.tickets.get(next).corrects, w.told()], [[], 3, ticket, [...told, 'wes ' + next]])
})

check('no correction without a merge or a known answer', async () => {
  const faults = [
    ['original is not done', (w, ticket) => { w.state.tickets.get(ticket).closed = { survivor: 'T0' } }],
    ['outcome unknown', w => { w.recorded = () => null }],
    ['outcome unknown', w => { w.after.resolve = found => { delete found.done.applied } }],
  ]
  for (const [why, spoil] of faults) {
    const { w, ticket } = await finished()
    spoil(w, ticket)
    const { kind, outcome, ready } = await w.ask(recheck)
    assert.deepEqual([kind, outcome.steps[0].why, ready, w.open(), w.told()], ['pending', why, [], [], []], why)
  }
})

check('a right that ends partway sends nothing, and the next login finishes once', async () => {
  for (const [name, start] of [['search', started], ['finished', finished]]) {
    const { w, ticket } = await start(), before = structuredClone(w.state.tickets)
    w.say(recheck)
    w.after[name] = () => { delete w.grants.ann }
    assert.equal((await w.cover()).kind, 'denied', name)
    assert.deepEqual([w.state.tickets, w.told()], [before, []], name)
    const { kind, outcome } = await w.cover('ben')
    await w.cover('ben')
    assert.deepEqual([kind, w.told()], ['covered', ['wes ' + outcome.steps[0].ticket]], name)
    assert.equal(w.state.tickets.size, start === started ? 1 : 2)
    assert.ok(w.state.tickets.has(ticket))
  }
  // The recipient has no confirmed access yet. The notice waits in sight and is sent once.
  const { w, ticket } = await started()
  w.receive = null
  assert.equal((await w.ask(recheck)).outcome.steps[0].notice, 'not confirmed')
  w.receive = true
  for (const login of ['ben', 'ann']) assert.equal((await w.cover(login)).outcome.steps[0].notice, 'sent')
  assert.deepEqual(w.told(), ['wes ' + ticket])
})

check('a lost reply or a lost notice is settled by the next login with one change and one notice', async () => {
  for (const [name, start, tickets] of [['extend', started, 1], ['tell', started, 1], ['create', finished, 2], ['tell', finished, 2]]) {
    const { w } = await start()
    w.after[name] = lost
    await w.ask(recheck)
    assert.equal(w.after[name], undefined, name)
    const { kind, outcome } = await w.cover('ben')
    assert.deepEqual([kind, w.told(), w.state.tickets.size], ['covered', ['wes ' + outcome.steps[0].ticket], tickets], name)
    assert.equal(w.state.tickets.get(outcome.steps[0].ticket).applied.length, 1)
    assert.deepEqual(outcome.unsettled, [], name)
  }
  // The correction was made and its reply was lost. After another change, its ticket is still found.
  const { w } = await finished()
  w.after.create = () => { delete w.grants.ann; lost() }
  await w.ask(recheck)
  const [made] = w.open()
  w.grants.ann = 1
  w.say(request(offline, 'Reopen offline', { workKey: 'offline' }))
  assert.equal((await w.cover('ben')).kind, 'covered')
  assert.ok(w.earlier().includes(made))
})

check('a ticket that was made for the correction itself needs no second change', async () => {
  for (const arrived of ['never sent', 'lost on the way']) {
    const w = world()
    w.say(first)
    if (arrived !== 'never sent') { w.before.create = lost; assert.equal((await w.cover()).kind, 'pending') }
    assert.equal(w.state.tickets.size, 0)
    const { outcome } = await w.ask(recheck), [{ ticket }] = outcome.steps, before = structuredClone(w.state.tickets)
    await w.cover('ben')
    assert.deepEqual(w.state.tickets, before, arrived)
    w.work(ticket, 'wes')
    if (arrived === 'never sent') { await w.cover('ben'); assert.deepEqual(w.told(), []) }
    const earlier = w.told()
    await w.ask(phone)
    assert.deepEqual([w.told(), w.state.tickets.size], [[...earlier, 'wes ' + ticket], 1], arrived)
  }
})

check('the next worker gets the corrected outcome, and an old plan gets nothing', async () => {
  for (const start of [started, finished]) {
    const { w } = await start()
    const { outcome } = await w.ask(recheck), [{ ticket }] = outcome.steps
    w.ms += 2000
    assert.equal(w.pickup(1, 'ada'), 'changed')
    assert.deepEqual(w.pickup(2, 'ada'), { ticket, check: recheck.check, needs: saved, claimed: true })
    assert.equal(w.state.tickets.get(ticket).consumers.includes('O1'), true)
    assert.deepEqual(w.told(), ['wes ' + ticket])
  }
})

check('records from before this rule: a merged change of needs stays done, and a missed change of the check is sent', async () => {
  const { w, ticket } = await started(), other = request(offline, 'Reopen offline')
  await w.ask(other)
  // The saved change has the form that it always had.
  assert.deepEqual(w.state.tickets.get(ticket).applied, [JSON.stringify([JSON.stringify([project, 'reopen']), 'O1', offline])])
  w.merge(ticket)
  assert.deepEqual([(await w.cover()).kind, w.state.tickets.size, w.told().length], ['covered', 1, 1])
  for (const start of [started, finished]) {
    const old = await start()
    old.w.say(recheck)
    // An earlier package saved this answer without telling anybody, also for a merged ticket.
    Object.assign(old.w.ledger.outcomes.get('O1').versions[1].steps[0], { ticket: old.ticket, how: 'existing', turn: 1 })
    const { kind, outcome } = await old.w.cover(), [{ ticket }] = outcome.steps
    assert.deepEqual([kind, old.w.told(), ticket === old.ticket], ['covered', ['wes ' + ticket], start === started])
  }
})

check('a stale version changes nothing, and only the owner at the write hears', async () => {
  const { w, ticket } = await started(), later = phone
  w.say(recheck)
  w.after.search = () => w.say(later)
  assert.equal((await w.cover('ann', 2)).kind, 'stale')
  assert.deepEqual([w.told(), w.state.tickets.get(ticket).applied], [[], []])
  w.before.extend = () => { w.ms += 2000; assert.ok(w.work(ticket, 'ada').generation) }
  assert.equal((await w.cover()).kind, 'covered')
  assert.equal((await w.cover('ben', 2)).kind, 'stale')
  assert.deepEqual([w.told(), w.state.tickets.get(ticket).applied.length], [['ada ' + ticket], 1])
})

check('a tracker from before this rule keeps its calls, and never confirms a revised request that it cannot prove', async () => {
  // It ignores the name of the change at a create. The next cover adds it once, and then all is quiet.
  const old = world()
  old.adapt = tracker => ({ ...tracker, create: (where, key, content) => tracker.create(where, key, content) })
  old.say(first)
  old.before.create = lost
  await old.cover()
  const made = (await old.ask(recheck)).outcome.steps[0].ticket
  assert.deepEqual(old.state.tickets.get(made).applied, [])
  old.work(made, 'wes')
  for (const login of ['ben', 'ann', 'ben']) assert.equal((await old.cover(login)).kind, 'covered')
  assert.deepEqual([old.told(), old.state.tickets.get(made).applied.length, old.state.tickets.size], [['wes ' + made], 1, 1])
  // It confirms the text of a ticket. The same needs with another check have the same text, so only the saved change can tell them apart.
  for (const shown of [false, true]) {
    const w = world(), approved = new Map(), calls = []
    w.adapt = tracker => ({ ...tracker,
      async create(...args) { calls.push(args.length); const answer = await tracker.create(...args); approved.set(args[1], structuredClone(args[2])); return answer },
      async readCreation(where, key, ref) {
        const body = 'text', { revision, applied } = w.state.tickets.get(ref)
        return { project: where, key, ref, revision, complete: true, approved: { content: approved.get(key), body }, body, ...(shown && { applied }) }
      } })
    assert.equal((await w.ask(first)).kind, 'covered')
    assert.equal((await w.ask({ ...first, summary: 'My levels' })).kind, 'covered')
    const { kind, outcome } = await w.ask(recheck)
    assert.deepEqual([kind, outcome.steps[0].why, w.state.tickets.size, calls], ['pending', 'outcome unknown', 1, [3]])
    // A first request that never arrived: the ticket is made for the revised one, and its content stays the plain one.
    const fresh = world()
    fresh.adapt = w.adapt
    fresh.say(first)
    fresh.before.create = lost
    await fresh.cover()
    w.state = fresh.state
    const own = await fresh.ask(recheck)
    assert.deepEqual([own.kind, w.state.tickets.size, Object.keys([...approved.values()].at(-1)).sort()], [shown ? 'covered' : 'pending', 1, ['consumer', 'needs']])
  }
})

check('the worker can tell current needs from superseded ones, also on a shared ticket', async () => {
  const red = ['door is red'], blue = ['door is blue'], door = needs => request(needs, 'See the door'), names = ({ current }) => current.map(({ ref, version, needs }) => [ref, version, ...needs])
  const { w, ticket } = await started(door(red))
  await w.ask(door(blue))
  // The ticket alone asks for both, in the order in which they came.
  assert.deepEqual(w.state.tickets.get(ticket).needs, [...red, ...blue])
  assert.deepEqual(w.view(ticket), { kind: 'needs', current: [{ ref: 'O1', version: 2, check: 'See the door', needs: blue }], superseded: red, unknown: [] })
  await w.ask(door(red))
  assert.deepEqual([names(w.view(ticket)), w.view(ticket).superseded], [[['O1', 3, ...red]], blue])

  // Another outcome shares the ticket and still wants the red door. A correction of the first one takes nothing from it.
  const shared = await started(door(red)), other = shared.w
  const lee = other.other(door(red)), { kind, outcome } = await other.cover('ann', 1, lee)
  assert.deepEqual([kind, outcome.steps[0].ticket], ['covered', shared.ticket])
  await other.ask(door(blue))
  assert.deepEqual([names(other.view(shared.ticket)), other.view(shared.ticket).superseded], [[['O1', 2, ...blue], [lee, 1, ...red]], []])
  other.withdraw(lee)
  assert.deepEqual([names(other.view(shared.ticket)), other.view(shared.ticket).superseded], [[['O1', 2, ...blue]], red])

  // A correction that is not confirmed, and a caller outside the ledger, leave the old need unknown. Neither is a reason to drop it.
  other.say(door(['door is green']))
  assert.deepEqual(other.view(shared.ticket), { kind: 'needs', current: [], superseded: [], unknown: [...red, ...blue] })
  const direct = await started(door(red))
  direct.w.state.tickets.get(direct.ticket).consumers.push('direct caller')
  await direct.w.ask(door(blue))
  assert.deepEqual([direct.w.view(direct.ticket).superseded, direct.w.view(direct.ticket).unknown], [[], red])
  delete direct.w.grants.ann
  assert.deepEqual(direct.w.view(direct.ticket), { kind: 'denied' })
})

check('an original that got the change between two reads needs no correction', async () => {
  const { w, ticket } = await finished()
  w.say(recheck)
  // Another login opened the ticket, added this change and merged it, before the revision was read.
  w.before.finished = () => { w.state.tickets.get(ticket).applied.push(JSON.stringify([JSON.stringify([project, 'reopen']), 'O1', saved, 2])); w.merge(ticket) }
  const { kind, outcome } = await w.cover()
  assert.deepEqual([kind, outcome.steps[0].ticket, w.state.tickets.size, w.ledger.outcomes.get('O1').versions[1].steps[0].corrects], ['covered', ticket, 1, undefined])
  assert.equal((await w.cover('ben')).kind, 'covered')
  assert.equal((await w.ask(phone)).kind, 'covered')
  assert.equal(w.open().length, 1)
})

check('an outdated correction is refused in its write, whatever another step still asks for', async () => {
  const other = { workKey: 'export', needs: ['level downloads'] }, one = (needs, check) => request(needs, check)
  const two = (needs, check) => ({ summary: 'Levels', check, steps: [{ workKey: 'reopen', needs }, other] })
  // The request changes while the tracker already makes the correction of the changed check. One step is the control.
  for (const wanted of [one, two]) for (const later of ['needs', 'removed', 'withdrawn']) {
    const w = world(), { outcome } = await w.ask(wanted(saved, 'Try it')), tickets = outcome.steps.map(({ ticket }) => ticket)
    for (const ticket of tickets) w.merge(ticket)
    w.say(wanted(saved, 'Try it offline'))
    w.before.create = () => later === 'needs' ? w.say(wanted(offline, 'Try it offline')) : later === 'removed' ? w.say({ summary: 'Levels', check: 'Try it offline', steps: [other] }) : w.cancel()
    const name = [tickets.length, later].join(' ')
    assert.equal((await w.cover('ann', 2)).kind, 'stale', name)
    assert.deepEqual([w.before.create, w.open()], [undefined, []], name)
    if (later !== 'needs') continue
    // The next cover makes one correction for each step, with the needs of now.
    assert.equal((await w.cover()).kind, 'covered')
    await w.cover('ben')
    const made = w.open().map(ref => w.state.tickets.get(ref)), wants = [offline, other.needs].slice(0, tickets.length)
    assert.deepEqual(made.map(({ corrects, needs }) => [corrects, needs]), tickets.map((ticket, i) => [ticket, wants[i]]), name)
  }
})

check('an outdated change of an open ticket is refused in its write, if the host can say so', async () => {
  const phone = request(['saved level reopens on a phone'], 'Reopen on a phone')
  for (const second of [recheck, request(offline, 'Reopen a level')]) for (const knows of [true, false]) {
    const { w, ticket } = await started(), row = () => w.state.tickets.get(ticket)
    if (!knows) w.recorded = () => null
    w.say(second)
    w.before.extend = () => w.say(phone)
    assert.equal((await w.cover('ann', 2)).kind, 'stale')
    // A host that cannot say saves it as before. Nobody is told of it, and the change of now follows.
    assert.deepEqual([row().applied.length, w.told()], [knows ? 0 : 1, []])
    assert.equal((await w.cover()).kind, 'covered')
    assert.deepEqual([row().applied.length, w.told()], [knows ? 1 : 2, ['wes ' + ticket]])
  }
})

check('a request that comes back before anything else was filed is no change', async () => {
  for (const start of [started, finished]) for (const between of [w => w.say(request(offline, 'Reopen offline')), w => w.cancel()]) {
    const { w, ticket } = await start()
    between(w)
    const { kind, outcome } = await w.ask({ ...first, summary: 'Levels again' })
    assert.deepEqual([kind, outcome.steps[0].ticket, w.state.tickets.size, w.told()], ['covered', ticket, 1, []])
    // The next real change is still delivered once.
    const next = await w.ask(recheck)
    await w.cover('ben')
    assert.deepEqual([next.kind, w.told(), w.state.tickets.size], ['covered', ['wes ' + next.outcome.steps[0].ticket], start === started ? 1 : 2])
  }
})

check('two logins that cover at once make one correction, whoever comes first', async () => {
  for (const [slow, quick] of [['ann', 'ben'], ['ben', 'ann']]) {
    const { w, ticket } = await finished(), kinds = []
    w.say(recheck)
    // The quick login finishes while the slow one is about to create.
    w.before.create = async () => { kinds.push((await w.cover(quick)).kind, w.open().length) }
    const { kind, outcome } = await w.cover(slow), [{ ticket: correction }] = outcome.steps
    assert.deepEqual([kinds, kind, w.open(), w.told(), w.state.tickets.get(correction).corrects], [['covered', 1], 'covered', [correction], ['wes ' + correction], ticket])
  }
})

check('a lost change stays unconfirmed until its ticket shows it, also if only the check changed', async () => {
  for (const change of [recheck, request(offline, recheck.check)]) for (const written of [false, true]) {
    const name = [change.needs, written].join(' '), lose = w => { w.say(change); w[written ? 'after' : 'before'].extend = gone(w) }
    for (const next of [w => w.say(phone), w => w.say(first), w => w.cancel()]) {
      const { w, ticket } = await started()
      lose(w)
      assert.equal((await w.cover()).kind, 'denied')
      next(w)
      const { kind, outcome } = await w.cover('ben'), [step] = w.ledger.outcomes.get('O1').versions[1].steps
      assert.deepEqual([outcome.unsettled, step.ticket, w.told()], [written ? [] : ['not confirmed'], written ? ticket : undefined, kind === 'withdrawn' ? [] : ['wes ' + ticket]], name)
    }
    // A dispute stops the lost change itself. When it ends, a change that never arrived is still open for everybody to see.
    const { w, ticket } = await started()
    lose(w)
    await w.cover()
    const rival = w.other(request(['one long level'], 'See one level', { workKey: 'end', conflicts: [{ of: 'O1', workKey: 'reopen' }] }))
    assert.equal((await w.cover('ben')).kind, 'conflict')
    w.withdraw(rival)
    assert.deepEqual([w.read().steps[0].state, w.told()], [written ? 'existing' : 'pending', []], name)
    await w.cover('ben')
    await repeat(w, ['wes ' + ticket], 'sent', name)
  }
})

check('a change of an open correction tells each person once, whatever is lost or handed over', async () => {
  const none = () => {}
  for (const [name, merged, worker, fault, later, told, answer] of [
    ['one person has both', 'wes', 'wes', none, none, ['wes']],
    ['two people', 'wes', 'ada', none, none, ['wes', 'ada']],
    ['only the merged ticket has a holder', 'wes', undefined, none, none, ['wes']],
    ['only the correction has a holder', undefined, 'ada', none, none, ['ada']],
    ['one person, the host ends after the first notice', 'wes', 'wes', ({ w }) => { w.after.tellOnce = gone(w) }, none, ['wes']],
    ['Cid heard, the host ends, Wes gets both', 'cid', 'wes', ({ w }) => { w.after.tellOnce = gone(w) }, ({ w, ticket }) => w.hand(ticket, 'wes'), ['cid', 'wes']],
    ['one person, the host ends after the second notice', 'wes', 'wes', ({ w }) => second(w, 'after', gone(w)), none, ['wes']],
    ['two people, the host ends after the second notice', 'wes', 'ada', ({ w }) => second(w, 'after', gone(w)), none, ['wes', 'ada']],
    ['only the reply of the first notice is lost', 'wes', 'wes', ({ w }) => { w.after.tellOnce = lost }, none, ['wes'], 'not confirmed'],
    ['the first notice is not saved, the second one is', 'wes', 'wes', ({ w }) => { w.before.tellOnce = lost }, none, ['wes'], 'not confirmed'],
    ['Ada gets the correction between the notices', 'wes', 'wes', ({ w, fix }) => second(w, 'before', () => w.hand(fix, 'ada')), none, ['wes', 'ada']],
    ['Wes gets the correction between the notices', 'wes', 'ada', ({ w, fix }) => second(w, 'before', () => w.hand(fix, 'wes')), none, ['wes']],
    ['access is not known yet', 'wes', 'wes', ({ w }) => { w.receive = null }, ({ w }) => { w.receive = true }, ['wes'], 'not confirmed'],
    ['the host ends after the change, and the correction is merged', 'wes', 'ada', ({ w }) => { w.after.extend = gone(w) }, ({ w, fix }) => w.merge(fix), ['wes', 'ada']],
    // Both duties are done, so no later holder hears of this change.
    ['Ada gets the correction later', 'wes', 'wes', none, ({ w, fix }) => w.hand(fix, 'ada'), ['wes']],
    ['Dee gets the merged ticket later', 'wes', 'wes', none, ({ w, ticket }) => w.hand(ticket, 'dee'), ['wes']],
    ['two people change places', 'wes', 'ada', none, ({ w, ticket, fix }) => { w.hand(ticket, 'ada'); w.hand(fix, 'wes') }, ['wes', 'ada']],
    // One duty is still open, so the holder of now hears late, once.
    ['the host ends after the first notice, then Ada gets the correction', 'wes', 'wes', ({ w }) => { w.after.tellOnce = gone(w) }, ({ w, fix }) => w.hand(fix, 'ada'), ['wes', 'ada']],
    ['nobody had the correction, then Ada gets it', 'wes', undefined, none, ({ w, fix }) => w.hand(fix, 'ada'), ['wes', 'ada']],
  ]) {
    const world = await changing(merged, worker), { w, fix } = world
    fault(world)
    const { outcome } = await w.cover()
    if (answer) assert.equal(outcome.steps[0].notice, answer, name)
    later(world)
    await repeat(w, told.map(who => who + ' ' + fix), 'sent', name)
  }
})

check('two people who swap between the notices: one notice names the correction, and pickup needs none', async () => {
  const { w, ticket, fix } = await changing('wes', 'ada')
  second(w, 'before', () => { w.hand(ticket, 'ada'); w.hand(fix, 'wes') })
  assert.equal((await w.cover()).outcome.steps[0].notice, 'sent')
  // Both duties are done. Ada has the merged ticket now, and only whoever handed it over can tell her.
  await repeat(w, ['wes ' + fix], 'sent')
  w.state.notices.clear()
  assert.deepEqual([w.view(fix).current, w.view(ticket)?.current], [[{ ref: 'O1', version: 3, check: phone.check, needs: saved }], []])
  w.ms += 2000
  assert.deepEqual([w.pickup(2, 'ada'), w.pickup(3, 'ada')], ['changed', { ticket: fix, check: phone.check, needs: saved, claimed: true }])
})

/** A tracker that confirms the approved content of a key. Without `shown` it does not say which changes were saved. */
const readback = (w, shown) => {
  const approved = new Map()
  w.adapt = tracker => ({ ...tracker,
    async create(...args) { const answer = await tracker.create(...args); if (answer.kind === 'created') approved.set(args[1], structuredClone(args[2])); return answer },
    async readCreation(where, key, ref) { const { revision, applied } = w.state.tickets.get(ref); return { project: where, key, ref, revision, complete: true, approved: { content: approved.get(key), body: 'text' }, body: 'text', ...(shown && { applied }) } } })
}
check('a ticket that a later request could have made alone proves nothing about the first one', async () => {
  const away = request(offline, 'Reopen offline', { workKey: 'offline' })
  // Did the first request arrive? What is still unsettled at the end, and is its need superseded or unknown?
  for (const [name, tracker, arrived, unsettled, need] of [
    ['never arrived, no saved change in the readback', 'hidden', false, 2, 'unknown'],
    ['never arrived, and the second one is proven', 'shown', false, 1, 'unknown'],
    ['never arrived, no readback', undefined, false, 1, 'unknown'],
    ['only its reply was lost, no saved change in the readback', 'hidden', true, 0, 'unknown'],
    ['only its reply was lost', 'shown', true, 0, 'unknown'],
    ['only its reply was lost, no readback', undefined, true, 0, 'unknown'],
  ]) {
    const w = world()
    if (tracker) readback(w, tracker === 'shown')
    w.say(first)
    w[arrived ? 'after' : 'before'].create = gone(w)
    await w.cover()
    w.grants.ann = 1
    await w.ask(recheck)
    const [ticket] = w.open()
    await w.cover('ben')
    assert.equal((await w.ask(away)).kind, 'covered', name)
    for (const login of ['ben', 'ann']) await w.cover(login)
    const { superseded, unknown } = w.view(ticket)
    assert.deepEqual([w.read().unsettled.length, superseded, unknown], [unsettled, need === 'superseded' ? saved : [], need === 'unknown' ? saved : []], name)
  }
})

check('a separate later request, or a key that somebody else gave the ticket, proves nothing either', async () => {
  const away = (workKey, check = 'Elsewhere') => request(offline, check, { workKey })
  // The same words come back after other work was filed. That request makes the ticket, and the readback hides its change.
  const w = world()
  readback(w, false)
  w.say(first)
  w.before.create = gone(w)
  await w.cover()
  w.grants.ann = 1
  await w.ask(away('one'))
  await w.ask(first)
  const made = w.state.keys.get(JSON.stringify([project, 'reopen']))
  assert.equal((await w.ask(away('two'))).kind, 'covered')
  await w.cover('ben')
  assert.deepEqual([w.view(made).unknown, w.read().unsettled.length], [saved, 2])
  // Another step of Tim made the ticket. Lee joined it with the key of the first request, lost the reply and withdrew.
  const x = world(), shared = 'reopen too'
  x.say({ ...first, workKey: shared })
  x.before.create = gone(x)
  await x.cover()
  x.grants.ann = 1
  const { outcome: { steps: [{ ticket }] } } = await x.ask(away('one')), lee = x.other({ needs: [...offline, ...saved], check: 'Lee', workKey: 'reopen' })
  x.after.extend = gone(x)
  await x.cover('ann', 1, lee)
  x.grants.ann = 1
  assert.equal(x.state.keys.get(JSON.stringify([project, shared])), ticket)
  x.withdraw(lee)
  for (const login of ['ben', 'ben']) assert.equal((await x.cover(login)).kind, 'covered')
  assert.deepEqual([x.view(ticket).unknown, x.read().unsettled.length], [saved, 1])
})

check('a first request with its own proof is still settled after a later one was sent', async () => {
  // It joined the ticket of somebody else, so its change has a name there. The next login could not look, and sent the second request.
  for (const joined of [true, false]) {
    const w = world()
    w.say(first)
    if (joined) await w.cover('ben', 1, w.other({ needs: saved, check: 'Lee', workKey: 'reopen' }))
    w.after[joined ? 'extend' : 'create'] = gone(w)
    await w.cover()
    w.say(recheck)
    w.before.resolve = lost
    assert.equal((await w.cover('ben')).kind, 'covered')
    // Without a name the ticket looks the same as one that the second request made. A person has to look.
    assert.deepEqual([(await w.cover('ben')).outcome.unsettled.length, w.state.tickets.size], [joined ? 0 : 1, 1])
  }
  // The later request has another key and nobody else uses the first one, so only the first request can have made its ticket.
  const only = world()
  only.say(first)
  only.after.create = gone(only)
  await only.cover()
  only.say(request(offline, 'Reopen offline', { workKey: 'offline' }))
  only.before.resolve = lost
  await only.cover('ben')
  assert.deepEqual([(await only.cover('ben')).outcome.unsettled, only.state.tickets.size], [[], 2])
  // The first create arrives late, right before the second one. The approved content has its needs and not the new ones.
  const w = world(), key = JSON.stringify([project, 'reopen'])
  readback(w, false)
  w.say(first)
  w.before.create = lost
  await w.cover()
  w.say(request(offline, 'Reopen offline'))
  w.before.create = async () => { await w.desk('ben').tracker.create(project, key, { needs: saved, consumer: 'O1' }) }
  assert.equal((await w.cover()).kind, 'pending')
  assert.deepEqual([w.state.tickets.size, (await w.cover('ben')).outcome.unsettled], [1, []])
})

/** Only the lookup that follows the lost reply fails too, so the request stays open. */
const unseen = w => () => { w.before.resolve = lost; lost() }
const step = (workKey, ...needs) => ({ workKey, needs }), plan = (...steps) => ({ summary: 'Levels', check: 'Reopen a level', steps })
const shared = 'reopen too', A = step(shared, 'n1'), B = step('b', 'nb'), C = step('c', 'nc'), at = (w, workKey) => w.state.keys.get(JSON.stringify([project, workKey]))
/** Close one ticket as a duplicate of the other one. With `stop` the host ends right before the close. */
async function move(w, from, to, stop, rows = Infinity) {
  const shelf = w.shelf(), page = async ref => ({ ref, revision: (await shelf.read(ref)).revision })
  w.idle = true
  assert.equal(await transferContext({ source: await page(from), survivor: { ...await page(to), claim: null } }, { ...shelf, copy: async (...args) => rows-- > 0 ? shelf.copy(...args) : lost(), ...(stop && { close: lost }) }), stop ? 'interrupted' : 'closed')
}
/** Lee asks for the same work key. With `quiet` his reply is lost, so nothing but the first request can speak for the needs after he withdrew. */
const lee = async (w, needs, quiet) => {
  const ref = w.other({ needs, check: 'Lee', workKey: 'reopen' })
  if (quiet) w.after.create = w.after.extend = () => { w.after = {}; unseen(w)() }
  await w.cover('ben', 1, ref)
  return ref
}
const direct = (w, consumer) => submitIntake({ project, actor: 'ben', workKey: shared, needs: A.needs, consumer }, w.desk('ben'))
const both = step('b', 'n1')
check('a lost first request is linked only if every other request of its outcome lacks a need on the ticket', async () => {
  // `then` runs before the next version. That version drops A and has the steps of `next`. `last` runs before two more covers.
  for (const [name, arrived, beside, then, next, last, linked, need] of [
    ['Lee joined later, the others are elsewhere', true, [B, C], w => lee(w, ['n1']), [B, C], null, true, 'current'],
    ['the same, but his reply was lost and he left', true, [B, C], w => lee(w, ['n1'], true), [B, C], (w, ref) => w.withdraw(ref), true, 'unknown'],
    ['nobody else uses the key, another step is on the ticket', true, [both], null, [both], null, true, 'current'],
    ['another step has the same needs', true, [both], w => lee(w, ['n1']), [both], null, false, 'current'],
    ['another step shares one need, but its request was lost', true, [C], async w => { await lee(w, ['n1']); w.before.resolve = lost; w.before.extend = () => { delete w.grants.ben; lost() } }, [step('b', 'n1', 'nb')],
      w => { w.grants.ben = 2; w.say(plan(C)) }, true, 'current'],
    ['Lee joined the ticket of B', false, [B], w => lee(w, ['n1', 'nb']), [B], null, false, 'current'],
    ['Lee joined the ticket of B, and B was dropped', false, [B], w => lee(w, ['n1', 'nb']), [C], null, false, 'current'],
    ['B joined the ticket of Lee', false, [], w => lee(w, ['n1', 'nb']), [B], null, false, 'current'],
    ['B was closed as a duplicate', false, [B], async w => { const ref = await lee(w, ['n1'], true); await move(w, at(w, 'b'), at(w, shared)); return ref }, [B], (w, ref) => w.withdraw(ref), false, 'unknown'],
    ['a transfer of B stopped before the close', false, [B], async w => { const ref = await lee(w, ['n1']); await move(w, at(w, 'b'), at(w, shared), true); return ref }, [B], null, false, 'current'],
    ['the same, and Lee left', false, [B], async w => { const ref = await lee(w, ['n1'], true); await move(w, at(w, 'b'), at(w, shared), true); return ref }, [B], (w, ref) => w.withdraw(ref), false, 'unknown'],
    ['the same, and B got one more need', false, [B], async w => { const ref = await lee(w, ['n1'], true); await move(w, at(w, 'b'), at(w, shared), true); return ref }, [step('b', 'nb', 'more')], (w, ref) => w.withdraw(ref), false, 'unknown'],
    ['a transfer of a correction stopped before the close', false, [B], async w => { const ref = await lee(w, ['n1'], true); w.merge(at(w, 'b')); return ref }, [step('b', 'later')],
      async (w, ref) => { await move(w, w.open().find(one => w.state.tickets.get(one).corrects), at(w, shared), true); w.withdraw(ref) }, false, 'unknown'],
    ['an outside caller with its own name', false, [both], w => direct(w, 'outside'), [both], null, false, 'current'],
    ['the same, and nothing asks for it now', false, [both], w => direct(w, 'outside'), [both], w => w.say(plan(C)), false, 'unknown'],
    // This caller uses the name of the outcome, so its ticket looks like the one of the lost request. The need stays in sight.
    ['an outside caller with the name of this outcome', false, [B], w => direct(w, 'O1'), [B], null, true, 'unknown'],
    ['an outcome that filed nothing itself', false, [both], async w => { const ref = w.other({ needs: ['n1'], check: 'Lee', workKey: 'reopen' }); await direct(w, ref); await w.cover('ben', 1, ref) }, [both], w => w.say(plan(C)), false, 'current'],
  ]) {
    const w = world()
    w.say(plan(A, ...beside))
    w[arrived ? 'after' : 'before'].create = arrived ? unseen(w) : lost
    // With the same needs B would make a ticket that Lee then joins. It must be lost, too.
    if (beside[0] === both && !arrived) w.before.create = () => { w.before.create = lost; lost() }
    await w.cover()
    const found = await then?.(w)
    w.say(plan(...next))
    await w.cover('ben')
    await last?.(w, found)
    for (const login of ['ann', 'ben']) await w.cover(login)
    const { current, superseded, unknown } = w.view(at(w, shared)), has = list => list.includes('n1')
    assert.deepEqual([!!w.ledger.outcomes.get('O1').versions[0].steps[0].ticket, current.some(({ needs }) => has(needs)) ? 'current' : has(superseded) ? 'superseded' : has(unknown) ? 'unknown' : 'gone'], [linked, need], name)
    // The reader sees that nothing but a guess leads to this ticket.
    assert.equal(!!w.read().unproven?.includes(at(w, shared)), linked, name)
  }
})

/** What the worker of the ticket with this work key sees about one need. */
const sees = (w, workKey, need = 'n1') => { const { current, superseded, unknown } = w.view(at(w, workKey)); return current.some(({ needs }) => needs.includes(need)) ? 'current' : superseded.includes(need) ? 'superseded' : unknown.includes(need) ? 'unknown' : 'gone' }
const own = step('a', 'n1')
/** The own request answered, new words changed nothing, and then the step is dropped. */
async function dropped(...more) {
  const w = world()
  w.say(plan(own, ...more))
  await w.cover()
  w.say({ ...plan(own, ...more), summary: 'New words' })
  await w.cover()
  w.say(plan(C))
  await w.cover()
  return w
}
check('a need is superseded only by a saved result of its own request, and old records have none', async () => {
  const w = await dropped()
  assert.deepEqual([sees(w, 'a'), w.read().unproven], ['superseded', undefined])
  // An earlier package saved the same records without the result. No later cover adds it.
  for (const { steps } of w.ledger.outcomes.get('O1').versions) for (const saved of steps) delete saved.proven
  for (const login of ['ben', 'ann']) await w.cover(login)
  assert.deepEqual([sees(w, 'a'), sees(w, 'c', 'nc'), w.read().unproven], ['unknown', 'current', [at(w, 'a')]])
  // A lost reply of an extend: its own saved change is read back, by the next cover or by the look back.
  for (const again of [true, false]) {
    const x = world(), ref = (x.say(plan(own)), x.other({ needs: ['n1', 'nb'], check: 'Lee', workKey: 'reopen' }))
    await x.cover('ben', 1, ref)
    x.after.extend = unseen(x)
    await x.cover()
    if (again) assert.equal((await x.cover()).kind, 'covered')
    x.withdraw(ref)
    x.say(plan(C))
    await x.cover('ben')
    assert.deepEqual([x.read().unsettled, x.read().unproven, sees(x, 'a')], [[], undefined, 'superseded'])
  }
  // The reply of a change is lost, and the next cover reads it back from another place each time.
  for (const [name, start, act] of [
    ['a merged ticket', started, async (x, ticket) => { x.after.extend = unseen(x); await x.ask(recheck); x.merge(ticket) }],
    ['the key of a correction', finished, async x => { x.after.create = unseen(x); await x.ask(recheck) }],
    ['a readback', async () => ({ w: world() }), async x => { readback(x, true); x.say(first); x.before.create = lost; await x.cover(); x.after.create = unseen(x); await x.ask(recheck) }],
  ]) {
    const { w: x, ticket } = await start()
    await act(x, ticket)
    const { kind, outcome: { steps: [{ ticket: now }] } } = await x.cover('ben')
    x.say(plan(C))
    await x.cover('ben')
    assert.deepEqual([kind, x.earlier().includes(now), x.read().unproven], ['covered', true, undefined], name)
  }
  // The result belongs to one ticket. After a transfer the new ticket has the need, and nothing shows that this request reached it.
  const x = world()
  x.say(plan(own))
  await x.cover()
  await lee(x, ['nb'])
  await move(x, at(x, 'a'), at(x, shared))
  assert.equal((await x.cover()).kind, 'covered')
  x.say(plan(C))
  await x.cover()
  assert.deepEqual([sees(x, 'a'), x.read().unproven], ['unknown', [at(x, 'a')]])
  // The same, but the step was dropped before the transfer. No record leads to the new ticket.
  const y = await dropped()
  await lee(y, ['nb'])
  await move(y, at(y, 'a'), at(y, shared))
  assert.equal(sees(y, 'a'), 'unknown')
})

check('another request that may still ask for a need keeps it in sight', async () => {
  // In the same outcome: one request answered, the other one has no answer.
  const w = world()
  w.say(plan(own, A))
  w.before.extend = gone(w)
  await w.cover()
  w.grants.ann = 1
  w.say(plan(C))
  assert.equal((await w.cover()).kind, 'covered')
  assert.deepEqual([sees(w, 'a'), w.read().unsettled.length], ['unknown', 1])
  // In another outcome, although it is not on the ticket.
  for (const [name, act, before, after, left] of [
    ['his request never arrived', async (x, ref) => { x.before.extend = () => { delete x.grants.ben; lost() }; await x.cover('ben', 1, ref); x.grants.ben = 2 }, 'unknown', 'current', 'unknown'],
    ['his request was not sent yet', () => {}, 'unknown', 'current', 'superseded'],
  ]) {
    for (const leaves of [false, true]) {
      const x = await dropped(), ref = x.other({ needs: ['n1'], check: 'Lee', workKey: 'reopen' })
      await act(x, ref)
      assert.equal(sees(x, 'a'), before, name)
      if (leaves) x.withdraw(ref); else assert.equal((await x.cover('ben', 1, ref)).kind, 'covered')
      assert.equal(sees(x, 'a'), leaves ? left : after, name)
    }
  }
})

check('a need that a current request asks for is never superseded, on whatever ticket that request is', async () => {
  // Lee has the same need on his own ticket and leaves. Then the ticket of Tim is closed as a duplicate of it, or that stops on the way.
  for (const [name, stop, rows, consumer, after] of [['closed', false, Infinity, true, 'current'], ['stopped before the close', true, Infinity, true, 'unknown'], ['stopped before the consumer', true, 1, false, 'unknown']]) {
    const w = world()
    w.say(plan(step('a', 'n1', 'nb')))
    w.missed = true // The comparison does not see that both are the same work.
    await w.cover()
    w.withdraw(await lee(w, ['n1', 'nl']))
    w.missed = false
    // Until the correction of Tim is released, his last request counts. Then he asks for the same as before.
    w.say({ ...plan(C), draft: true })
    assert.equal(sees(w, shared), 'unknown', name)
    w.say(plan(step('a', 'n1', 'nb')))
    assert.equal((await w.cover()).kind, 'covered')
    const from = at(w, 'a'), to = at(w, shared)
    await move(w, from, to, stop, rows)
    assert.deepEqual([w.state.tickets.get(to).consumers.includes('O1'), sees(w, shared)], [consumer, 'unknown'], name)
    await w.cover()
    assert.deepEqual([sees(w, shared), sees(w, shared, 'nl')], [after, 'superseded'], name)
    // Nobody asks for it any more. The need that only Lee had is superseded all the time.
    w.say(plan(C))
    await w.cover()
    assert.deepEqual([sees(w, shared), sees(w, shared, 'nl')], [consumer && !stop ? 'unknown' : 'superseded', 'superseded'], name)
  }
  // One outcome, nothing lost: a drops the need and b takes it. Then the ticket of b is closed as a duplicate of the one of a.
  const w = world()
  for (const [a, b] of [['n2', 'n1'], ['n3', 'n2']]) { w.say(plan(step('a', a), step('b', b))); assert.equal((await w.cover()).kind, 'covered') }
  await move(w, at(w, 'b'), at(w, 'a'))
  assert.deepEqual(['n3', 'n2', 'n1'].map(need => sees(w, 'a', need)), ['current', 'unknown', 'unknown'])
  await w.cover()
  assert.equal(sees(w, 'a', 'n2'), 'current')
  // A correction asks for it, so the merged ticket does not call it superseded.
  const { w: x, ticket } = await finished()
  await x.ask(recheck)
  assert.deepEqual(x.view(ticket).unknown, saved)
})

check('an ordinary cover that only meets the name of its outcome on a ticket proves nothing', async () => {
  const w = world()
  w.say(plan(A))
  await direct(w, 'O1')
  assert.equal((await w.cover()).kind, 'covered')
  assert.equal(sees(w, shared), 'current')
  w.say(plan(C))
  await w.cover()
  assert.deepEqual([sees(w, shared), w.read().unproven], ['unknown', [at(w, shared)]])
  // The same with a change that this caller saved. This outcome never sent one.
  const x = world(), ref = (x.say(plan(A)), x.other({ needs: ['n1', 'nb'], check: 'Lee', workKey: 'b' }))
  await x.cover('ben', 1, ref)
  await direct(x, 'O1')
  assert.equal((await x.cover()).kind, 'covered')
  x.withdraw(ref)
  x.say(plan(C))
  await x.cover()
  assert.equal(sees(x, shared), 'unknown')
})

check('answers that disagree settle nothing, and an older look never replaces a newer one', async () => {
  // The change was saved. The page shows it, but the key leads nowhere or to another ticket.
  for (const wrong of [() => null, () => ({ ref: 'T99' })]) {
    const { w, ticket } = await started()
    let spoiled = false
    w.adapt = tracker => ({ ...tracker, resolve: async (...args) => spoiled ? wrong() : tracker.resolve(...args) })
    w.after.extend = gone(w)
    await w.ask(recheck)
    w.grants.ann = 1
    w.say(plan(C))
    spoiled = true
    await w.cover()
    assert.equal(w.read().unsettled.length, 1)
    spoiled = false
    await w.cover()
    assert.deepEqual([w.read().unsettled, w.ledger.outcomes.get('O1').versions[1].steps[0].ticket], [[], ticket])
  }
  // An ordinary cover still finds the change on the page, but without the key it is no proof.
  const { w: x, ticket } = await started()
  let spoiled = false
  x.adapt = tracker => ({ ...tracker, resolve: async (...args) => spoiled ? null : tracker.resolve(...args) })
  x.after.extend = unseen(x)
  await x.ask(recheck)
  spoiled = true
  assert.equal((await x.cover('ben')).kind, 'covered')
  spoiled = false
  x.say(plan(C))
  await x.cover('ben')
  assert.deepEqual([x.read().unproven, x.view(ticket).unknown], [[ticket], saved])
  // Ann has read her page. Then the ticket is closed as a duplicate, and Ben settles the request on the other one.
  const w = world()
  w.say(plan(A))
  w.after.create = unseen(w)
  await w.cover()
  const ref = w.other({ needs: ['nb'], check: 'Lee', workKey: 'b' })
  await w.cover('ben', 1, ref)
  w.say(plan(C))
  w.after.search = async () => { await move(w, at(w, shared), at(w, 'b too')); await w.cover('ben') }
  await w.cover()
  assert.equal(w.ledger.outcomes.get('O1').versions[0].steps[0].ticket, at(w, 'b too'))
})

check('a request that was sent during the look back counts, and an unclear page proves nothing', async () => {
  const w = world()
  w.say(plan(A))
  w.before.create = lost
  await w.cover()
  await lee(w, ['n1', 'nb'])
  w.say(plan(B))
  // Ann looks back. Before her page is read, Ben sends B, and it joins the ticket.
  w.before.search = () => w.cover('ben')
  await w.cover()
  assert.deepEqual([w.state.tickets.get(at(w, shared)).consumers.includes('O1'), w.read().unsettled.length], [true, 1])
  // The first request arrived. A page that is not complete, or a right that ends with it, links nothing. The next look does.
  for (const spoil of [() => page => { page.complete = false }, x => () => { delete x.grants.ann }, () => () => lost()]) {
    const x = world()
    x.say(plan(A, B))
    x.after.create = unseen(x)
    await x.cover()
    x.say(plan(B))
    x.after.search = spoil(x)
    await x.cover()
    assert.equal(x.read().unsettled.length, 1)
    assert.deepEqual((await x.cover('ben')).outcome.unsettled, [])
  }
})

check('a later request with the same key counts by its exact needs', async () => {
  for (const needs of [['n1', 'n2'], ['n1']]) {
    const w = world()
    w.say(plan(A))
    w.before.create = lost
    await w.cover()
    w.say({ ...plan(step(shared, ...needs)), check: 'Reopen it offline' })
    for (const login of ['ann', 'ben']) assert.equal((await w.cover(login)).kind, 'covered')
    assert.equal(w.read().unsettled.length, 1)
  }
  // The first request arrived and the second one never did. The ticket lacks its need.
  const w = world()
  w.say(plan(A))
  w.after.create = unseen(w)
  await w.cover()
  w.say(plan(step(shared, 'n2')))
  w.before.resolve = lost
  w.before.extend = gone(w)
  await w.cover()
  w.grants.ann = 1
  assert.equal(w.read().unsettled.length, 1)
  w.say(plan(C))
  assert.deepEqual([(await w.cover()).kind, w.state.tickets.get(at(w, shared)).needs, w.ledger.outcomes.get('O1').versions.map(({ steps: [{ ticket }] }) => ticket === at(w, shared))], ['covered', ['n1'], [true, false, false]])
})

check('a written change stays unsettled if its ticket was merged before the next look', async () => {
  const { w, ticket } = await started()
  w.after.extend = gone(w)
  await w.ask(recheck)
  w.merge(ticket)
  w.say(phone)
  for (const login of ['ben', 'ben']) assert.deepEqual([(await w.cover(login)).kind, w.read().unsettled.length], ['covered', 1])
  assert.equal(w.state.tickets.get(ticket).applied.length, 1)
})

check('a person who heard of another ticket still hears of the correction', async () => {
  const { w, ticket, fix } = await changing('wes', 'wes'), message = { project, key: 'k2', to: 'wes', generation: '1', owned: fix, ref: fix, other: 'k1' }, { tell, tellOnce } = w.desk('ann')
  assert.equal(await tell({ ...message, key: 'k1', owned: ticket, ref: ticket, generation: w.state.claims.leases.get(ticket).generation }), 'sent')
  for (let i = 0; i < 2; i++) assert.equal(await tellOnce?.(message), 'sent')
  assert.deepEqual(w.told(), ['wes ' + ticket, 'wes ' + fix])
})

check('a host with only the old entry says that the worker was not confirmed, and tells nobody twice', async () => {
  for (const [merged, worker, later] of [['wes', 'wes'], ['wes', 'ada'], [undefined, 'ada'], ['wes', undefined], ['wes', 'ada', ({ w, ticket, fix }) => { w.hand(ticket, 'ada'); w.hand(fix, 'wes') }], ['wes', 'wes', ({ w, fix }) => w.hand(fix, 'ada')]]) {
    const world = await changing(merged, worker, false), { w, fix } = world, notice = worker ? 'not confirmed' : 'sent', told = merged ? [merged + ' ' + fix] : []
    assert.deepEqual([(await w.cover()).outcome.steps[0].notice, w.told()], [notice, told])
    later?.(world)
    await repeat(w, told, notice, [merged, worker].join(' '))
  }
})

check('a correction that did not change is no news for whoever takes it, also after new words', async () => {
  for (const once of [true, false]) for (const worker of ['ada', 'wes']) {
    const { w } = await finished(), { outcome: { steps: [{ ticket: fix }] } } = await w.ask(recheck)
    w.once = once
    w.work(fix, worker)
    await repeat(w, ['wes ' + fix], 'sent', worker)
    await w.ask({ ...recheck, summary: 'Levels again' })
    await repeat(w, ['wes ' + fix], 'sent', worker)
  }
})

/** A correction by a caller without an outcome, as before this rule. With `revised` it is the call that `coverOutcome` makes for a change. */
const correct = (w, ref, login, more, tracker) => {
  const desk = w.desk(login)
  return submitIntake({ project, actor: login, workKey: 'reopen', needs: saved, consumer: 'O1', ...more, corrects: { ref, command: 'layout', revision: '1', ...more?.corrects } }, { ...desk, recorded: async () => true, ...(tracker && { tracker: { ...desk.tracker, ...tracker } }), ...(!more?.revised && { tellOnce: assert.fail }) })
}
check('a direct correction tells only the holder of the merged ticket, with the records of before', async () => {
  for (const merged of ['wes', undefined]) for (const worker of ['ada', 'wes', undefined]) {
    const { w, ticket } = await finished()
    w.recorded = () => true
    w.hand(ticket, merged)
    const { kind, ref } = await correct(w, ticket, 'ann'), told = merged ? [merged + ' ' + ref] : [], notice = merged && 'sent'
    // An earlier package saved exactly this record.
    const notices = structuredClone([...w.state.notices]), { generation } = w.state.claims.leases.get(ticket)
    assert.deepEqual([kind, notices], ['created', merged ? [[JSON.stringify([project, 'correction', ticket, 'layout', '1']), { to: merged, generation, ref }]] : []])
    w.hand(ref, worker)
    for (const login of ['ben', 'ann']) assert.deepEqual(await correct(w, ticket, login), { kind: 'already there', ref, ...(notice && { notice }) })
    assert.deepEqual([...w.state.notices], notices)
    for (const kind of ['extended', 'already there']) assert.deepEqual(await correct(w, ticket, 'ann', { needs: offline, corrects: { revision: '2' } }), { kind, ref, ...(notice && { notice }) })
    assert.deepEqual(w.told(), [...told, ...told])
  }
})

check('a readback that hides the saved change never confirms the notice, and one that shows it tells each person once', async () => {
  for (const shown of [true, false]) for (const worker of ['ada', 'wes']) {
    const { w, ticket, fix } = await changing('wes', worker), approved = new Map(), revised = { command: 'layout', version: 3, seen: true }
    w.recorded = () => true
    // The change is saved, and the first login ends before it tells anybody.
    const tracker = login => { const { extend } = w.desk(login).tracker; return {
      async extend(target, change, content, key, ...rest) { approved.set(key, structuredClone(content)); const answer = await extend(target, change, content, key, ...rest); gone(w)(); return answer },
      async readCreation(where, key, ref) { const { revision, applied } = w.state.tickets.get(ref); return { project: where, key, ref, revision, complete: true, approved: { content: approved.get(key), body: 'text' }, body: 'text', ...(shown && { applied }) } } } }
    const send = login => correct(w, ticket, login, { revised, corrects: { revision: '3' } }, tracker(login))
    assert.equal((await send('ann')).kind, 'denied')
    assert.deepEqual([w.state.tickets.get(fix).applied.length, w.told()], [2, []])
    for (let i = 0; i < 2; i++) {
      const { kind, notice, why } = await send('ben')
      assert.deepEqual([w.state.tickets.get(fix).applied.length, kind, notice ?? why, w.told()], shown ? [2, 'already there', 'sent', [...new Set(['wes', worker])].map(who => who + ' ' + fix)] : [2, 'held', 'outcome unknown', []], [shown, worker].join(' '))
    }
  }
})

test('a correction reaches its worker or gets one ticket, for every way that it can change', async () => {
  const failed = []
  for (const [name, run] of checks) {
    worlds.length = 0
    await run().then(() => worlds.forEach(w => w.settled())).catch(error => failed.push(name + ': ' + error.message))
  }
  assert.equal(checks.size, 38)
  assert.deepEqual(failed, [])
})
