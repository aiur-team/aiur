import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptance, checkEarned, type AgreedEnd, type Earned, type Evidence, type Facts, type PromiseSet } from './acceptance.ts'
import { closeIfCurrent, type CloseIntent, type CloseRecord, type CloseStore } from './close.ts'
import { decide } from './decide.ts'
import { repair } from './repair.ts'

// Simulated: one serial tracker, the list of Intake, the grant, and the owners of landing, release, exposure and the ordinary-user check.
const ticket = { scope: 'game', ref: 'T', generation: '1' }
const door = { ...ticket, outcome: 'O1', version: 1, workKey: 'red-door' }, guide = { ...ticket, outcome: 'O2', version: 1, workKey: 'door-guide' }
const forPlayers = { kind: 'live', branch: 'main', target: 'prod', cohort: 'players', check: 'door is red' } as const
const asFile = { kind: 'file', name: 'guide.pdf', check: 'guide opens' } as const

type Live = Facts & { kind: 'live' }
const landed = { branch: 'main', landed: true, changes: ['c1'] }
const seen = { passed: true, independent: true, receipt: 'player-1' }
/** The facts of a target at one revision, written out by hand. Each revision has its own run of the check. */
const live = (at = 5, change: Partial<Live> = {}): Live => ({ kind: 'live', landing: landed,
  serving: { target: 'prod', build: 'b1', changes: ['c1'], at }, exposure: { target: 'prod', cohort: 'players', enabled: true, at },
  use: { ...seen, receipt: 'player-' + at, check: 'door is red', target: 'prod', build: 'b1', cohort: 'players', at }, ...change })
const off = (at: number) => live(at, { exposure: { target: 'prod', cohort: 'players', enabled: false, at }, use: null })
const pdf: Facts = { kind: 'file', file: { name: 'guide.pdf', digest: 'd1' }, use: { ...seen, check: 'guide opens', digest: 'd1' } }
const doorNow = (facts: Facts, observedMs = 20): Evidence => ({ ...door, observedMs, facts })
const guideNow = (facts: Facts = pdf, observedMs = 20): Evidence => ({ ...guide, observedMs, facts })

const both = (): PromiseSet & { steps: PromiseSet['steps'][number][], agreements: PromiseSet['agreements'][number][] } => ({ ...ticket, version: 'links-1', complete: true,
  steps: [{ ...door, status: 'active' }, { ...guide, status: 'active' }],
  agreements: [{ ...door, end: forPlayers, agreedMs: 10 }, { ...guide, end: asFile, agreedMs: 10 }] })
/** Only the door, with any agreed end. */
const one = (end: AgreedEnd = forPlayers): PromiseSet => ({ ...both(), steps: [{ ...door, status: 'active' }], agreements: [{ ...door, end, agreedMs: 10 }] })
const answer = (set: PromiseSet, ...evidence: Evidence[]) => {
  const { accepted, steps } = acceptance(ticket, set, evidence)
  return [accepted, ...steps.map(step => step.met === true ? 'met' : step.reason)]
}

const member = { id: '8', head: 'reviewed', base: 'base', commit: 'c1' }
const proof = { ...ticket, revision: 'r1', kind: 'merged', id: 'landing', target: 'main', members: [member], children: [] } as const
const intent: CloseIntent = { ...ticket, revision: 'r1', holder: 'writer', claimGeneration: '1', key: 'close-T', proof }

/** The host of the guide: one transaction for the tracker, the list and the facts. `naive` accepts the ticket as soon as it landed. */
function host(naive = false) {
  const closed = new Map<string, { accepted: boolean | null, earned: Earned[] }>()
  let record: Omit<CloseRecord, 'accepted'> = { ...ticket, revision: 'r1', atMs: 30, target: 'main', conditional: true, held: false, unpublished: false, postLanding: 'unverified',
    grant: { ...ticket, revision: 'r1', holder: 'writer', claimGeneration: '1', expiresAtMs: 1e12, action: 'close' },
    evidence: { complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self', granted: true, ready: false, automatic: false,
      competingOffer: false, labels: [], steps: [], proof, children: [], prs: [{ ...member, state: 'merged' }] } }
  const w = { set: both(), evidence: [] as Evidence[], access: true, loseReply: false, writes: 0, closed, record: () => record, now }
  function now(): CloseRecord {
    const key = record.receipt?.intent.key
    // After the closure only the saved acceptance counts.
    const accepted = key ? closed.get(key)!.accepted : naive ? true : acceptance(ticket, w.set, w.evidence).accepted
    return structuredClone({ ...record, accepted })
  }
  const store: CloseStore = {
    read: () => w.access ? now() : null,
    transact(_, apply) {
      if (!w.access) throw Error('no access')
      const draft = now()
      apply(draft, 'r2')
      if (draft.receipt && !record.receipt) {
        w.writes++
        const { accepted, steps } = acceptance(ticket, w.set, w.evidence)
        closed.set(draft.receipt.intent.key, { accepted: naive || accepted, earned: steps.flatMap(step => step.met && step.earned ? [step.earned] : []) })
      }
      record = draft
      if (w.loseReply) throw Error('lost reply')
    },
  }
  return { w, close: () => closeIfCurrent(intent, store) }
}

test('a merged change behind a disabled switch keeps a shared ticket open until both promises are met, then one closure', () => {
  const { w, close } = host(), withheld = { status: 'withheld', delivered: null }
  w.evidence = [doorNow(off(4)), guideNow({ kind: 'file', file: null, use: null })]
  assert.deepEqual(answer(w.set, ...w.evidence), [false, 'not switched on', 'no evidence'])
  assert.deepEqual([close(), w.writes], [withheld, 0])
  // The file is there. It meets its own promise and says nothing about the door.
  w.evidence = [doorNow(off(4)), guideNow()]
  assert.deepEqual(answer(w.set, ...w.evidence), [false, 'not switched on', 'met'])
  assert.deepEqual([close(), w.writes], [withheld, 0])
  // The wrong audience, an old build and an unknown audience prove nothing.
  const { use } = live()
  for (const facts of [live(5, { use: { ...use!, cohort: 'staff' } }), live(5, { use: { ...use!, build: 'b0' } }), live(5, { exposure: null })]) {
    w.evidence = [doorNow(facts), guideNow()]
    assert.equal(acceptance(ticket, w.set, w.evidence).accepted, null)
    assert.deepEqual([close(), w.writes], [withheld, 0])
  }
  // A player sees the door. The reply of the closure is lost, and the next caller finds it.
  w.evidence = [doorNow(live()), guideNow()]
  w.loseReply = true
  assert.equal(close().status, 'Done')
  w.loseReply = false
  assert.deepEqual([close().status, close().delivered, w.writes], ['Done', true, 1])
})

test('negative control: a host that accepts at the landing closes the same ticket while the switch is off', () => {
  const { w, close } = host(true)
  w.evidence = [doorNow(off(4)), guideNow()]
  assert.deepEqual([close().status, w.writes], ['Done', 1])
})

test('a field that a host adds to its rows cannot stand for the checks', () => {
  // TypeScript accepts such a joined row, for example with the state of an earlier read.
  for (const [facts, observedMs, reason] of [[off(5), 20, 'not switched on'], [live(), 9, 'evidence before agreement']] as const) {
    const { w, close } = host(), joined = { ...doorNow(facts, observedMs), met: true, reason: 'joined', earned: 'joined' }
    w.evidence = [joined, guideNow()]
    assert.deepEqual([close(), w.writes], [{ status: 'withheld', delivered: null }, 0])
    const [step] = acceptance(ticket, w.set, w.evidence).steps
    assert.deepEqual(step, { ...door, met: reason === 'not switched on' ? false : null, reason })
  }
  const earned: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }, joined = { ...doorNow(off(8), 50), met: true }
  assert.equal(checkEarned(earned, both(), [joined]).state, 'regressed')
})

const bell = { ...ticket, outcome: 'O3', version: 1, workKey: 'door-bell' }, forBell = { ...forPlayers, check: 'bell rings' } as const
/** The door and a second live promise on one ticket. */
const pair = (end: AgreedEnd = forBell): PromiseSet => ({ ...both(), steps: [{ ...door, status: 'active' }, { ...bell, status: 'active' }],
  agreements: [{ ...door, end: forPlayers, agreedMs: 10 }, { ...bell, end, agreedMs: 10 }] })
/** The bell passes its check at one revision and build. */
const rings = (at = 5, build = 'b1', change: Partial<Live> = {}, target = 'prod', cohort = 'players') => live(at, {
  serving: { target, build, changes: ['c1'], at }, exposure: { target, cohort, enabled: true, at },
  use: { ...seen, check: 'bell rings', target, build, cohort, at }, ...change })
const bellNow = (facts: Facts, observedMs = 20): Evidence => ({ ...bell, observedMs, facts })

test('a repeated delivery counts once whatever the host adds to it, and other facts or times stay in conflict', () => {
  const notes = [{ met: true }, { met: false, delivery: 2 }], twice = (one: Evidence, two = one) => [{ ...one, ...notes[0] }, { ...two, ...notes[1] }]
  const { w, close } = host()
  w.evidence = [...twice(doorNow(live()), structuredClone(doorNow(live()))), guideNow()]
  assert.deepEqual([close().status, w.writes], ['Done', 1])
  const earned: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }
  assert.equal(checkEarned(earned, both(), twice(doorNow(off(8), 50))).state, 'regressed')
  assert.equal(checkEarned(earned, both(), twice(doorNow(live(8), 50))).state, 'holds')
  // Each pair passes or fails alone. The third delivery is compared too.
  for (const other of [doorNow(live(), 21), doorNow(live(6)), doorNow(live(5, { use: { ...live().use!, receipt: 'player-2' } }))]) {
    const pairs = twice(doorNow(live()), other)
    assert.deepEqual(answer(one(), pairs[1]), [true, 'met'])
    for (const evidence of [pairs, pairs.toReversed(), [pairs[0], ...pairs]]) assert.deepEqual(answer(one(), ...evidence), [null, 'conflicting evidence'])
  }
  for (const other of [doorNow(off(8), 51), doorNow(off(9), 50)]) assert.equal(checkEarned(earned, both(), twice(doorNow(off(8), 50), other)).state, 'unknown')
})

test('two live promises on one target are accepted only from the same revision, build and exposure', () => {
  const split = 'conflicting evidence', staff = { ...forBell, cohort: 'staff' }
  const says = (enabled: boolean) => ({ target: 'prod', cohort: 'players', enabled, at: 5 })
  // Each promise passes alone, and the target cannot be in both states.
  for (const facts of [rings(6), rings(4), rings(5, 'b2'), rings(6, 'b2'), rings(5, 'b1', { serving: { target: 'prod', build: 'b1', changes: ['c1', 'c2'], at: 5 } })]) {
    assert.deepEqual(answer(one(forBell), { ...bellNow(facts), ...door }), [true, 'met'])
    for (const evidence of [[doorNow(live()), bellNow(facts)], [bellNow(facts), doorNow(live())]]) {
      const { w, close } = host()
      Object.assign(w, { set: pair(), evidence })
      assert.deepEqual([close(), w.writes], [{ status: 'withheld', delivered: null }, 0], JSON.stringify(facts))
      const { accepted, steps } = acceptance(ticket, w.set, evidence)
      assert.deepEqual([accepted, steps], [null, [{ ...door, met: null, reason: split }, { ...bell, met: null, reason: split }]])
    }
  }
  // A known failure from another state is not certain either. A partial read can contradict a proof too.
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(off(4))), [null, split, split])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(5, 'b1', { exposure: says(false), use: null }))), [null, split, split])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(6, 'b1', { use: null }))), [null, split, 'no evidence'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(5, 'b2', { serving: null }))), [null, split, 'no evidence'])
  // Only the promises on the split target are in doubt.
  const three = { ...pair(), steps: [...pair().steps, { ...guide, status: 'active' as const }], agreements: [...pair().agreements, both().agreements[1]] }
  assert.deepEqual(answer(three, doorNow(live()), bellNow(rings(6)), guideNow()), [null, split, split, 'met'])
  const beta = { ...guide, workKey: 'beta-door' }, forBeta = { ...forPlayers, target: 'beta' }, betaNow = { ...live(9), serving: { target: 'beta', build: 'b9', changes: ['c1'], at: 9 },
    exposure: { target: 'beta', cohort: 'players', enabled: true, at: 9 }, use: { ...seen, check: 'door is red', target: 'beta', build: 'b9', cohort: 'players', at: 9 } }
  const far = { ...pair(), steps: [...pair().steps, { ...beta, status: 'active' as const }], agreements: [...pair().agreements, { ...beta, end: forBeta, agreedMs: 10 }] }
  assert.deepEqual(answer(far, doorNow(live()), bellNow(rings(6)), { ...beta, observedMs: 20, facts: betaNow }), [null, split, split, 'met'])

  // The same state is enough. The check, the audience, the time of the read and the order of the changes can differ.
  const { w, close } = host()
  Object.assign(w, { set: pair(), evidence: [doorNow(live()), bellNow(rings(), 25)] })
  assert.deepEqual([close().status, w.writes, w.closed.get(intent.key)!.earned.map(({ at }) => at)], ['Done', 1, [5, 5]])
  assert.deepEqual(answer(pair(staff), doorNow(live()), bellNow(rings(5, 'b1', {}, 'prod', 'staff'))), [true, 'met', 'met'])
  const served = (...changes: string[]) => ({ serving: { target: 'prod', build: 'b1', changes, at: 5 } })
  assert.deepEqual(answer(pair(), doorNow(live(5, served('c1', 'c2'))), bellNow(rings(5, 'b1', served('c2', 'c1')))), [true, 'met', 'met'])
  // One audience has it and the other does not. Both are true at once.
  const noStaff = { exposure: { target: 'prod', cohort: 'staff', enabled: false, at: 5 }, use: null }
  assert.deepEqual(answer(pair(staff), doorNow(live()), bellNow(rings(5, 'b1', noStaff))), [false, 'met', 'not switched on'])
  // Another target has its own revisions and builds.
  assert.deepEqual(answer(pair({ ...forBell, target: 'beta' }), doorNow(live()), bellNow(rings(9, 'b9', {}, 'beta'))), [true, 'met', 'met'])
})

test('in one place, one receipt names one run, so two promises cannot both use it for different checks', () => {
  const split = 'conflicting evidence', { receipt } = live().use!
  /** The bell passes, and its check gives this receipt. */
  const claims = (change: object = {}, target = 'prod', cohort = 'players') => { const facts = rings(5, 'b1', {}, target, cohort); return { ...facts, use: { ...facts.use!, receipt, ...change } } }
  const three = { ...pair(), steps: [...pair().steps, { ...guide, status: 'active' as const }], agreements: [...pair().agreements, both().agreements[1]] }
  const lamp = { ...guide, workKey: 'lamp' }, forLamp = { ...forPlayers, check: 'lamp is on' }
  const four = { ...three, steps: [...three.steps, { ...lamp, status: 'active' as const }], agreements: [...three.agreements, { ...lamp, end: forLamp, agreedMs: 10 }] }
  const lampNow = { ...lamp, observedMs: 20, facts: live(5, { use: { ...live().use!, check: 'lamp is on', receipt: 'lamp-5' } }) }
  const rows = [doorNow(live()), bellNow(claims()), guideNow(), lampNow]
  assert.deepEqual([answer(one(), rows[0]), answer(one(forBell), { ...rows[1], ...door })], [[true, 'met'], [true, 'met']])
  // A later read, a copy after a restart and every order change nothing. Other promises on this target keep their result.
  for (const evidence of [rows, rows.toReversed(), [...rows, ...structuredClone(rows)], [rows[0], bellNow(claims(), 25), ...rows.slice(2)]]) {
    const { w, close } = host()
    Object.assign(w, { set: four, evidence })
    for (let i = 0; i < 2; i++) assert.deepEqual([close(), w.writes, w.closed.size], [{ status: 'withheld', delivered: null }, 0, 0])
    const { accepted, steps } = acceptance(ticket, four, structuredClone(evidence))
    assert.deepEqual([accepted, steps.slice(0, 2)], [null, [{ ...door, met: null, reason: split }, { ...bell, met: null, reason: split }]])
    assert.deepEqual(steps.slice(2).map(step => step.met), [true, true])
  }
  // A result that is missing something, or failed, names its run too.
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow({ ...claims(), exposure: null })), [null, split, 'no evidence'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(claims({ passed: false }))), [null, split, split])
  assert.deepEqual(answer(three, doorNow(live()), bellNow(rings()), guideNow()), [true, 'met', 'met', 'met'])

  // The same check can serve several promises. It has one result.
  const again = (passed: boolean) => bellNow(live(5, { use: { ...live().use!, passed } }), 25)
  assert.deepEqual(answer(pair(forPlayers), doorNow(live()), again(true)), [true, 'met', 'met'])
  assert.deepEqual(answer(pair(forPlayers), doorNow(live()), again(false)), [null, split, split])
  // Another audience or target can number its runs alike. So can the check of a file, which has no place.
  for (const [target, cohort] of [['prod', 'staff'], ['beta', 'players']])
    assert.deepEqual(answer(pair({ ...forBell, target, cohort }), doorNow(live()), bellNow(claims({}, target, cohort))), [true, 'met', 'met'], target)
  const file = pdf as Facts & { kind: 'file' }
  assert.deepEqual(answer(both(), doorNow(live()), guideNow({ ...file, use: { ...file.use!, receipt } })), [true, 'met', 'met'])
  // A promise that is no longer owed, and a row that does not fit its own promise, name no run.
  assert.deepEqual(answer({ ...pair(), steps: [pair().steps[0], { ...bell, status: 'withdrawn' }] }, rows[0], rows[1]), [true, 'met'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(claims({ independent: false }))), [null, 'met', 'evidence does not match'])
})

test('acceptance and repair agree on which runs one receipt can name', () => {
  // repair reads the run again after a failure. Beside it, a second promise or a second run claims the same receipt.
  const earned: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }, { use } = live(8)
  const failure = { ...door, target: 'prod', cohort: 'players', source: 'probe', receipt: 'seen', at: 8, failedMs: 30 }
  const run = { target: 'prod', cohort: 'players', check: use!.check, receipt: use!.receipt, at: 8, ranMs: 40 }
  for (const [change, compatible] of [[{}, true], [{ check: 'bell rings' }, false], [{ at: 9 }, false], [{ check: 'bell rings', cohort: 'staff' }, true], [{ check: 'bell rings', target: 'beta', at: 9 }, true], [{ check: 'bell rings', receipt: 'bell-8' }, true]] as const) {
    const other = { ...run, ...change }, { target, cohort, check, receipt, at } = other
    const fixed = repair({ original: earned, failures: [failure], restored: [], reserved: [] }, one(), { evidence: [doorNow(live(8), 50)], elsewhere: [], runs: [run, other] })
    assert.equal(fixed.state === 'restored', compatible, JSON.stringify(change))
    const facts = rings(at, 'b1', {}, target, cohort), end = { ...forPlayers, target, cohort, check }
    assert.equal(acceptance(ticket, pair(end), [doorNow(live(8)), bellNow({ ...facts, use: { ...facts.use!, check, receipt } })]).accepted, compatible || null, JSON.stringify(change))
  }
})

/** Each order of these rows. */
const orders = <T>(rows: readonly T[]): T[][] => rows.length < 2 ? [[...rows]] : rows.flatMap((row, i) => orders(rows.toSpliced(i, 1)).map(rest => [row, ...rest]))
/** Another result for the run that the door uses, or for its own run. */
const claim = (change: object = {}, at = 5) => live(at, { use: { ...live(at).use!, ...change } })

test('a disputed run that is read again proves no recovery, so two logins keep one repair until a new run passes', () => {
  const original: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }, place = { target: 'prod', cohort: 'players' }
  const failed = (failedMs: number) => ({ ...door, ...place, source: 'probe', receipt: 'seen at ' + failedMs, at: 8, failedMs })
  const run = (receipt: string, ranMs: number) => ({ ...place, check: forPlayers.check, receipt, at: 8, ranMs }), set = pair(forPlayers)
  const passed = doorNow(claim({}, 8), 50), lost = (ms: number) => bellNow(claim({ passed: false }, 8), ms), again = lost(51)
  // The bell can also be at the next revision, where its check failed or the switch is off, or still at the one before, and read that once or twice.
  const moved = [claim({ passed: false }, 9), off(9), claim({}, 7), claim({ passed: false }, 7)].flatMap(facts => [[passed, bellNow(facts, 50)], [passed, bellNow(facts, 50), bellNow(facts, 51)]])
  const readings = [...moved, [passed, lost(50)], [passed, lost(50), lost(50)], [passed, lost(50), again], [passed, lost(50), again, lost(50)], [passed, lost(50), again, lost(52)]]
  for (const evidence of readings.flatMap(orders)) {
    type History = Parameters<typeof repair>[0]
    let saved = JSON.stringify({ original, failures: [failed(30)], reserved: [], restored: [] } satisfies History)
    const keys: string[] = [], runs = [run('player-8', 40)]
    /** A login opens the saved history, adds what it found, and saves what the answer asks for. */
    const login = (found: Evidence[], ...failures: ReturnType<typeof failed>[]) => {
      const history: History = JSON.parse(saved), known = { ...history, failures: [...history.failures, ...failures] }
      const answer = repair(known, set, { evidence: structuredClone(found), elsewhere: [], runs })
      if (answer.state === 'open' && answer.start) keys.push(answer.key)
      saved = JSON.stringify({ ...known, reserved: [...new Set([...known.reserved, ...keys])],
        restored: answer.state === 'restored' ? [...known.restored, { earned: answer.earned, covers: answer.covers }] : known.restored } satisfies History)
      return answer.state
    }
    assert.equal(login([]), 'open')
    // Two logins read the same rows, and the second one brings the next failure.
    assert.deepEqual([login(evidence), login(evidence), login(evidence, failed(55)), login(evidence)], ['open', 'open', 'open', 'open'])
    assert.equal(keys.length, 1)
    // A new run passes after both failures. The rows of the disputed one are still there.
    // It is on the last revision that anybody saw, or on the next one if the switch is off there. The bell is read there too, if it was not.
    const seenAt = evidence.map(({ facts }) => facts.kind === 'live' ? facts.exposure! : { at: 0, enabled: true }), last = Math.max(...seenAt.map(({ at }) => at))
    const at = seenAt.every(({ enabled }) => enabled) ? last : last + 1, success = claim({ receipt: 'fresh' }, at), reread = evidence.every(row => row === passed || row.facts.kind !== 'live' || row.facts.exposure!.at !== at)
    runs.push({ ...run('fresh', 60), at })
    const fresh = [...evidence.filter(row => row !== passed), doorNow(success, 70), ...(reread ? [bellNow(success, 70)] : [])]
    assert.deepEqual([login(fresh), login(fresh), keys.length], ['restored', 'settled', 1])
    // Only then does another failure start another repair.
    assert.deepEqual([login([], { ...failed(80), at }), login([], { ...failed(80), at }), new Set(keys).size, keys.length], ['open', 'open', 2, 2])
  }
})

test('every reading that is about its promise names its run, also if the promise itself is in conflict', () => {
  const split = 'conflicting evidence', set = pair(forPlayers), every = (...rows: Evidence[]) => new Set(orders(rows).map(order => JSON.stringify(answer(set, ...order))))
  const only = (...expected: unknown[]) => new Set([JSON.stringify(expected)])
  // The bell reads the run of the door twice, or reads two results of it.
  assert.deepEqual(every(doorNow(live()), bellNow(claim({ passed: false })), bellNow(claim({ passed: false }), 21)), only(null, split, split))
  assert.deepEqual(every(doorNow(live()), bellNow(claim({ passed: false })), bellNow(claim(), 21)), only(null, split, split))
  // The same receipt at another revision is another run, as for repair.
  assert.deepEqual(every(doorNow(live()), bellNow(live(4, { use: { ...live(4).use!, receipt: 'player-5' } }), 18), bellNow(claim({ receipt: 'bell-5' }), 21)), only(null, split, split))
  const other = pair(forBell), rang = (ms: number) => bellNow(claim({ check: forBell.check }), ms)
  for (const order of orders([doorNow(live()), rang(20), rang(21)])) assert.deepEqual(answer(other, ...order), [null, split, split])
  // Readings that agree, that have their own receipt or that are older than the last one of the bell leave the door alone.
  for (const rows of [[bellNow(claim()), bellNow(claim(), 21)], [bellNow(claim({ passed: false, receipt: 'bell-5' })), bellNow(claim({ passed: false, receipt: 'bell-5' }), 21)], [bellNow(live(4), 18), bellNow(off(3), 17), bellNow(claim(), 21)]])
    assert.deepEqual(every(doorNow(live()), ...rows), only(null, 'met', split))
  // A row that is not about the promise names nothing. It hides no row beside it either.
  const nothing = [bellNow(claim({ check: 'another check', passed: false }), 19), bellNow(claim({ independent: false, passed: false }), 19), bellNow(claim({ passed: false }), 9), bellNow(claim({ passed: false }), NaN), bellNow(off(6), 9), bellNow(off(4), 9), bellNow(claim({ check: 'another check' }, 6), 19)]
  for (const row of nothing) {
    assert.deepEqual(every(doorNow(live()), row, bellNow(claim())), only(null, 'met', split))
    assert.deepEqual(every(doorNow(live()), row, bellNow(claim({ passed: false }))), only(null, split, split))
  }
  const withdrawn = { ...set, steps: [set.steps[0], { ...bell, status: 'withdrawn' as const }] }
  assert.deepEqual(answer(withdrawn, doorNow(live()), bellNow(claim({ passed: false })), bellNow(claim({ passed: false }), 21)), [true, 'met'])
})

test('a second reading of a switch, a build or its changes cannot take back what the first one said about that revision', () => {
  const split = 'conflicting evidence', set = pair(forPlayers), { serving } = live()
  for (const facts of [off(5), live(5, { serving: { ...serving!, build: 'b2' }, use: null }), live(5, { serving: { ...serving!, changes: ['c1', 'c2'] }, use: null })])
    for (const rows of [[bellNow(facts)], [bellNow(facts), bellNow(facts, 21)], [bellNow(facts), bellNow(live(6), 21)]]) for (const order of orders([doorNow(live()), ...rows]))
      assert.deepEqual(answer(set, ...order).slice(0, 2), [null, split])
  // A change that did not land is uncertain too, if the target has two builds at this revision.
  const missing = live(5, { landing: { ...landed, landed: false }, use: null })
  assert.deepEqual(answer(set, doorNow(missing), bellNow({ ...missing, serving: { ...serving!, build: 'b2' } })), [null, split, split])
  // If the bell is at another revision, later or earlier, they do not describe one state. A door that is read there too counts again.
  for (const facts of [off(6), live(6), claim({ passed: false, receipt: 'bell-6' }, 6), off(4), live(4)]) for (const rows of [[bellNow(facts)], [bellNow(facts), bellNow(facts, 21)]]) {
    for (const order of orders([doorNow(live()), ...rows])) assert.deepEqual(answer(set, ...order).slice(0, 2), [null, split])
    if (facts.exposure!.enabled) assert.equal(answer(set, doorNow(live(facts.exposure!.at)), ...rows)[1], 'met')
  }
  // Once the bell is read here, its earlier rows hold nothing, however many a host keeps.
  for (const order of orders([doorNow(live()), bellNow(off(4), 18), bellNow(off(4), 19), bellNow(live())])) assert.deepEqual(answer(set, ...order), [null, 'met', split])
  // For another audience the switch can be off.
  const staff = { ...forPlayers, cohort: 'staff' }, dark = live(5, { exposure: { target: 'prod', cohort: 'staff', enabled: false, at: 5 }, use: null })
  assert.deepEqual(answer(pair(staff), doorNow(live()), bellNow(dark), bellNow(dark, 21)), [null, 'met', split])
})

test('a repeated dispute stays with its run and audience, or with its target if the revision itself is disputed', () => {
  const split = 'conflicting evidence', twice = (facts: Facts) => [bellNow(facts), bellNow(facts, 21)]
  // The door and the bell share a run. The lamp has its own one on this target, staff have another audience there, and beta is another target.
  const own = (workKey: string, end: object, facts: Live) => ({ step: { ...guide, workKey }, end: { ...forPlayers, ...end }, facts })
  const at = (target: string, cohort: string, receipt: string) => live(5, { serving: { ...live().serving!, target }, exposure: { target, cohort, enabled: true, at: 5 }, use: { ...live().use!, target, cohort, receipt } })
  const others = [own('lamp', {}, claim({ receipt: 'lamp-5' })), own('staff-door', { cohort: 'staff' }, at('prod', 'staff', 'player-5')), own('beta-door', { target: 'beta' }, at('beta', 'players', 'player-5'))]
  const shared = pair(forPlayers), set = { ...shared, steps: [...shared.steps, ...others.map(({ step }) => ({ ...step, status: 'active' as const }))],
    agreements: [...shared.agreements, ...others.map(({ step, end }) => ({ ...step, end, agreedMs: 10 }))] }
  const rows = [doorNow(live()), ...others.map(({ step, facts }) => ({ ...step, observedMs: 20, facts }))]
  for (const bells of [twice(claim({ passed: false })), twice(off(5)), twice(off(4)), twice(off(6))].flatMap(orders)) for (const evidence of [[...rows, ...bells], [...bells, ...rows]]) {
    const { facts } = bells[0], result = answer(set, ...evidence)
    // A receipt touches its own run. A switch, or another revision, touches everything on the target.
    const expected = facts.kind === 'live' && facts.use ? [split, split, 'met', 'met', 'met'] : [split, split, split, split, 'met']
    assert.deepEqual(result.slice(1), expected, JSON.stringify(facts))
  }
  // Rows of another ticket, generation, version or step say nothing, however often they come.
  for (const other of [{ ref: 'U' }, { generation: '2' }, { scope: 'another' }, { version: 2 }, { workKey: 'other' }])
    for (const facts of [claim({ passed: false }), off(5), off(6), off(4)]) assert.deepEqual(answer(shared, doorNow(live()), bellNow(claim()), ...twice(facts).map(row => ({ ...row, ...other }))), [true, 'met', 'met'])
  // So does a corrected promise: only the readings of its present version count.
  const corrected = { ...shared, steps: [shared.steps[0], { ...bell, status: 'replaced' as const }, { ...bell, version: 2, status: 'active' as const }], agreements: [...shared.agreements, { ...bell, version: 2, end: forPlayers, agreedMs: 10 }] }
  assert.deepEqual(answer(corrected, doorNow(live()), ...twice(off(5)), ...twice(off(6)), ...twice(off(4)), ...twice(claim({ passed: false })), { ...bellNow(claim()), version: 2 }), [true, 'met', 'met'])
})

test('two receipts from two revisions are history for repair, but not one current state for acceptance', () => {
  const earned: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }, { use } = live(8)
  const failure = { ...door, target: 'prod', cohort: 'players', source: 'probe', receipt: 'seen', at: 7, failedMs: 30 }
  const r1 = { target: 'prod', cohort: 'players', check: use!.check, receipt: 'r1', at: 8, ranMs: 40 }, r2 = { ...r1, receipt: 'r2', at: 7, ranMs: 25 }
  const facts = ({ at, receipt }: typeof r1) => live(at, { use: { ...live(at).use!, receipt } }), split = 'conflicting evidence'
  for (const runs of [[r1, r2], [r2, r1]])
    assert.equal(repair({ original: earned, failures: [failure], restored: [], reserved: [] }, one(), { evidence: [doorNow(facts(r1), 50)], elsewhere: [], runs }).state, 'restored')
  // Each is fine alone. Two current promises on this target need one revision, whatever their receipts are.
  for (const run of [r1, r2]) assert.deepEqual(answer(one(), doorNow(facts(run))), [true, 'met'])
  for (const [first, second] of [[r1, r2], [r2, r1]]) assert.deepEqual(answer(pair(forPlayers), doorNow(facts(first)), bellNow(facts(second))), [null, split, split])
})

test('evidence that does not count cannot put a good proof in doubt', () => {
  for (const status of ['replaced', 'withdrawn'] as const) {
    const set = { ...pair(), steps: [{ ...door, status: 'active' as const }, { ...bell, status }] }
    assert.deepEqual(answer(set, doorNow(live()), bellNow(rings(6))), [true, 'met'])
  }
  // A step of another ticket or generation, an unreadable row and one from before the agreement.
  for (const other of [{ ref: 'U' }, { generation: '2' }, { workKey: 'other' }]) assert.deepEqual(answer(one(), doorNow(live()), { ...bellNow(rings(6)), ...other }), [true, 'met'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(6), 9)), [null, 'met', 'evidence before agreement'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(6, 'b1', {}, 'beta'))), [null, 'met', 'evidence does not match'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow(rings(6, 'b1', {}, 'prod', 'staff'))), [null, 'met', 'evidence does not match'])
  assert.deepEqual(answer(pair(), doorNow(live()), bellNow({ kind: 'live', landing: null, serving: null, exposure: null, use: null })), [null, 'met', 'no evidence'])
})

test('two days later the switch goes off: one regression for this promise, and the ticket, its proof and the other promise stay', () => {
  const { w, close } = host()
  w.evidence = [doorNow(live()), guideNow()]
  const done = close(), saved = structuredClone(w.closed.get('close-T')!), record = structuredClone(w.record())
  assert.deepEqual(saved.earned, [{ ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }])
  const [earned] = saved.earned, days = 2 * 86_400_000
  w.evidence = [doorNow(off(8), days), guideNow()]
  const lost = checkEarned(earned, w.set, w.evidence)
  assert.ok(lost.state === 'regressed')
  assert.deepEqual([lost.reason, lost.at], ['not switched on', 8])
  // The event comes again, a second caller looks later, and the build changes while the switch is still off.
  for (const again of [[doorNow(off(8), days)], [doorNow(off(8), days), doorNow(off(8), days)], [doorNow(off(9), days + 5)]]) {
    const same = checkEarned(structuredClone(earned), w.set, again)
    assert.ok(same.state === 'regressed')
    assert.equal(same.key, lost.key)
  }
  // The old closure answers as before, also with new facts. Without access it says nothing.
  assert.deepEqual([close(), w.writes, w.closed.get('close-T'), w.record()], [done, 1, saved, record])
  w.access = false
  assert.deepEqual([close(), w.writes], [{ status: 'uncertain', delivered: null }, 1])
  // It is repaired and proven again. The event of the first loss is older now, and a second real loss has its own key.
  const again = acceptance(ticket, w.set, [doorNow(live(10), days + 9), guideNow()]).steps[0]
  assert.ok(again.met && again.earned)
  assert.deepEqual(checkEarned(again.earned, w.set, [doorNow(off(8), days + 10)]), { state: 'unknown' })
  const second = checkEarned(again.earned, w.set, [doorNow(off(12), days + 20)])
  assert.ok(second.state === 'regressed' && second.key !== lost.key)
})

test('only a newer known loss breaks a proof', () => {
  const earned: Earned = { ...door, end: forPlayers, at: 5, observedMs: 20, receipt: 'player-5' }
  const state = (facts: Facts, observedMs = 50, set: PromiseSet = both()) => {
    const found = checkEarned(earned, set, [doorNow(facts, observedMs)])
    return found.state === 'regressed' ? found.reason : found.state
  }
  const { serving, use } = live(8)
  assert.equal(state(live(8)), 'holds')
  assert.equal(state(live()), 'holds')
  // A rollback serves a build without the change. A newer build that includes it keeps the promise.
  assert.equal(state(live(8, { serving: { ...serving!, build: 'b0', changes: [] }, use: null })), 'not served')
  assert.equal(state(live(8, { serving: { ...serving!, build: 'b2', changes: ['c1', 'c2'] }, use: { ...use!, build: 'b2' } })), 'holds')
  // The behavior broke without a rollout. A copy from the moment of the proof contradicts it and proves nothing.
  const broken = live(5, { use: { ...live().use!, passed: false, receipt: 'player-5b' } })
  assert.deepEqual([state(broken), state(broken, 20)], ['check failed', 'unknown'])
  // A failed check at a newer revision is newer, even in the same millisecond. An older read or revision is not.
  const failed = (at: number) => live(at, { use: { ...live(at).use!, passed: false, receipt: 'failed-' + at } })
  assert.deepEqual([[6, 20], [6, 21], [6, 19], [5, 21], [5, 20], [5, 19], [4, 20], [4, 21]].map(([at, ms]) => state(failed(at), ms)),
    ['check failed', 'check failed', 'unknown', 'check failed', 'unknown', 'unknown', 'unknown', 'unknown'])
  // A switch that is off needs a newer revision, not only a later read.
  assert.deepEqual([[6, 20], [6, 19], [5, 21], [4, 21]].map(([at, ms]) => state(off(at), ms)), ['not switched on', 'unknown', 'unknown', 'unknown'])
  // Missing facts, older facts, and a switch that was on and off at one revision.
  for (const facts of [live(8, { exposure: null }), live(8, { serving: null }), live(8, { use: null }), off(4), off(5), live(4), pdf,
    live(8, { landing: { ...landed, landed: false } }), live(8, { exposure: { target: 'prod', cohort: 'staff', enabled: false, at: 8 }, use: null })])
    assert.equal(state(facts), 'unknown', JSON.stringify(facts))
  assert.equal(state(off(8), 19), 'unknown')
  // Facts from two moments, or a player who passes while the switch is off or the change is missing.
  const gone = { ...serving!, build: 'b0', changes: [] }, disabled = { target: 'prod', cohort: 'players', enabled: false, at: 8 }
  for (const facts of [live(8, { exposure: disabled, use: { ...use!, at: 9 } }), live(8, { serving: gone, use: { ...use!, build: 'b0', at: 9 } }),
    live(8, { serving: null, exposure: disabled, use: { ...use!, at: 5 } }), live(8, { exposure: disabled }), live(8, { serving: gone, use: { ...use!, build: 'b0' } }),
    live(8, { exposure: disabled, use: { ...use!, passed: false, build: 'b9' } }), live(8, { exposure: disabled, use: { ...use!, passed: false, independent: false } }),
    live(8, { landing: { ...landed, landed: false }, use: null }), live(8, { landing: { ...landed, branch: 'next' }, exposure: disabled, use: null })])
    assert.equal(state(facts), 'unknown', JSON.stringify(facts))
  // Nobody has to check a switch that is off. A failed check at the same moment agrees with it.
  assert.equal(state(live(8, { landing: null, serving: null, exposure: disabled, use: null })), 'not switched on')
  assert.equal(state(live(8, { exposure: disabled, use: { ...use!, passed: false } })), 'not switched on')
  assert.equal(checkEarned(earned, both(), []).state, 'unknown')
  assert.equal(checkEarned(earned, both(), [doorNow(off(8), 50), doorNow(live(8), 50)]).state, 'unknown')
  // Nobody is owed a promise that was withdrawn or corrected. A list that was not read completely says nothing.
  for (const status of ['withdrawn', 'replaced'] as const) {
    const set = both()
    set.steps[0] = { ...door, status }
    assert.equal(state(off(8), 50, set), 'ended')
  }
  assert.equal(state(off(8), 50, { ...both(), complete: false }), 'unknown')
  assert.equal(state(off(8), 50, { ...both(), steps: [{ ...guide, status: 'active' }] }), 'unknown')
  // The agreement must still be there, once and unchanged, and the proof must be whole and newer than it.
  const set = both(), [agreed, other] = set.agreements
  for (const agreements of [[], [other], [agreed, agreed], [{ ...agreed, end: { ...forPlayers, cohort: 'beta' } }], [{ ...agreed, end: asFile }], [{ ...agreed, end: { ...forPlayers, check: 'door is blue' } }], [{ ...agreed, agreedMs: 21 }], [{ ...agreed, agreedMs: NaN }]])
    for (const facts of [off(8), live(8)]) assert.equal(state(facts, 50, { ...set, agreements }), 'unknown', JSON.stringify(agreements))
  for (const wrong of [{ at: -1 }, { at: NaN }, { observedMs: NaN }, { receipt: ' ' }, { end: { ...forPlayers, target: '' } }])
    for (const facts of [off(8), live(8)]) assert.equal(checkEarned({ ...earned, ...wrong }, { ...set, agreements: [{ ...agreed, end: wrong.end ?? agreed.end }] }, [doorNow(facts, 50)]).state, 'unknown', JSON.stringify(wrong))
})

test('the run that earned a proof cannot fail later or move to another revision, and a caller starts no repair from it', () => {
  const beta = { ...forPlayers, target: 'beta' }, betaDoor = { ...door, workKey: 'beta-door' }
  const set: PromiseSet = { ...one(), steps: [door, betaDoor].map(step => ({ ...step, status: 'active' as const })),
    agreements: [{ ...door, end: forPlayers, agreedMs: 10 }, { ...betaDoor, end: beta, agreedMs: 10 }] }
  const on = (facts: Live): Live => ({ ...facts, serving: { ...facts.serving!, target: 'beta' }, exposure: { ...facts.exposure!, target: 'beta' }, use: { ...facts.use!, target: 'beta' } })
  const run = (at: number, passed: boolean, receipt = 'player-5', change: Partial<Live> = {}) => live(at, { use: { ...live(at).use!, passed, receipt }, ...change })
  const first = [doorNow(live()), { ...doorNow(on(run(5, true, 'beta-5'))), ...betaDoor }]
  const [earned, other] = acceptance(ticket, set, first).steps.map(step => step.met && step.earned ? step.earned : assert.fail()), before = structuredClone(earned)
  /** A caller that saves a failure only for a regression, and then asks for its one repair. */
  function look(facts: Live, proof = earned, rest: Evidence[] = []) {
    const evidence = [{ ...doorNow(facts, 50), workKey: proof.workKey }, ...rest], found = checkEarned(proof, set, evidence)
    if (found.state !== 'regressed') return found.state
    const { target, cohort } = proof.end, failure = { ...door, workKey: proof.workKey, target, cohort, source: 'probe', receipt: facts.use?.receipt ?? 'switch', at: found.at, failedMs: 50 }
    const answer = repair({ original: proof, failures: [failure], restored: [], reserved: [] }, set, { evidence, elsewhere: [], runs: [] })
    assert.ok(answer.state === 'open' && answer.confirmed && answer.key === found.key)
    return answer.start && found.reason
  }
  const dark = { exposure: { ...live(8).exposure!, enabled: false } }, gone = { serving: { ...live(8).serving!, changes: [] } }
  // The same run read again changes nothing. With another result or revision it is a contradiction, also beside a loss that would count alone.
  assert.equal(look(live()), 'holds')
  for (const facts of [run(5, false), run(8, true), run(8, false), run(8, false, 'player-5', dark), run(8, false, 'player-5', gone)]) assert.equal(look(facts), 'unknown', JSON.stringify(facts))
  // A later run has its own receipt. It can fail on the same version, and a switch that is off needs no run.
  assert.equal(look(run(8, true, 'player-8')), 'holds')
  assert.equal(look(run(5, false, 'player-6')), 'check failed')
  assert.equal(look(run(8, false, 'player-8', dark)), 'not switched on')
  assert.equal(look(off(8)), 'not switched on')
  // In another place the same receipt names another run.
  const far = on(run(5, false))
  assert.equal(look(far, other), 'check failed')
  assert.equal(look(live(), earned, [{ ...doorNow(far, 50), ...betaDoor }]), 'holds')
  assert.deepEqual(earned, before)
})

test('a live promise needs every fact for the exact change, target, audience, build and moment', () => {
  const { serving, exposure, use } = live(), set = one()
  assert.deepEqual(answer(set, doorNow(live())), [true, 'met'])
  const cases: [Partial<Live>, boolean | null, string][] = [
    [{ landing: null }, null, 'no evidence'],
    [{ landing: { ...landed, landed: false, changes: [] }, use: null }, false, 'not landed'],
    [{ landing: { ...landed, landed: false, changes: [] } }, null, 'evidence does not match'],
    [{ landing: { ...landed, branch: 'next' } }, null, 'evidence does not match'],
    [{ landing: { ...landed, changes: [] } }, null, 'evidence does not match'],
    // The build has the first change of the ticket and not the second one.
    [{ landing: { ...landed, changes: ['c1', 'c2'] }, use: null }, false, 'not served'],
    // A list that is a text, has a hole or an empty name is not readable. A text could contain the name of a change by chance.
    ...['c1', [, 'c1'], ['c1', ''], undefined].flatMap(list => [[{ landing: { ...landed, changes: list as string[] } }, null, 'evidence does not match'],
      [{ serving: { ...serving!, changes: list as string[] } }, null, 'evidence does not match']] as [Partial<Live>, null, string][]),
    [{ landing: { ...landed, landed: 'yes' as unknown as boolean } }, null, 'evidence does not match'],
    [{ serving: null }, null, 'no evidence'],
    [{ serving: { ...serving!, target: 'staging' } }, null, 'evidence does not match'],
    [{ serving: { ...serving!, build: ' ' }, use: { ...use!, build: ' ' } }, null, 'evidence does not match'],
    [{ exposure: { ...exposure!, target: 'staging', enabled: false } }, null, 'evidence does not match'],
    [{ exposure: { ...exposure!, cohort: 'staff' } }, null, 'evidence does not match'],
    [{ exposure: { ...exposure!, enabled: undefined as unknown as boolean } }, null, 'evidence does not match'],
    // The target changed between two reads.
    [{ exposure: { ...exposure!, at: 6 } }, null, 'evidence does not match'],
    [{ use: null }, null, 'no evidence'],
    [{ use: { ...use!, at: 4 } }, null, 'evidence does not match'],
    [{ use: { ...use!, target: 'staging' } }, null, 'evidence does not match'],
    [{ use: { ...use!, check: 'page loads' } }, null, 'evidence does not match'],
    [{ use: { ...use!, independent: false } }, null, 'evidence does not match'],
    [{ use: { ...use!, receipt: '' } }, null, 'evidence does not match'],
    [{ use: { ...use!, passed: 'yes' as unknown as boolean } }, null, 'evidence does not match'],
    [live(-1), null, 'evidence does not match'],
    [{ use: { ...use!, passed: false } }, false, 'check failed'],
  ]
  for (const [change, accepted, reason] of cases) assert.deepEqual(answer(set, doorNow(live(5, change))), [accepted, reason], JSON.stringify(change))
})

test('an answer, a file and a landing need only their own result, and never a release', () => {
  const reply = { kind: 'answer', request: 'q', revision: 2 } as const, said = { request: 'q', revision: 2, receipt: 'reply-1' }
  assert.deepEqual(answer(one(reply), doorNow({ kind: 'answer', answer: said })), [true, 'met'])
  for (const wrong of [{ ...said, revision: 1 }, { ...said, request: 'other' }, { ...said, receipt: ' ' }])
    assert.deepEqual(answer(one(reply), doorNow({ kind: 'answer', answer: wrong })), [null, 'evidence does not match'])
  assert.deepEqual(answer(one(reply), doorNow({ kind: 'answer', answer: null })), [null, 'no evidence'])

  assert.deepEqual(answer(one(asFile), doorNow(pdf)), [true, 'met'])
  const { file, use } = pdf as Facts & { kind: 'file' }
  assert.deepEqual(answer(one(asFile), doorNow({ kind: 'file', file: { ...file!, digest: '' }, use: { ...use!, digest: '' } })), [null, 'evidence does not match'])
  // The check opened another copy of the file.
  assert.deepEqual(answer(one(asFile), doorNow({ kind: 'file', file: { ...file!, digest: 'd2' }, use })), [null, 'evidence does not match'])
  assert.deepEqual(answer(one(asFile), doorNow({ kind: 'file', file: { ...file!, name: 'other.pdf' }, use })), [null, 'evidence does not match'])
  assert.deepEqual(answer(one(asFile), doorNow({ kind: 'file', file, use: { ...use!, passed: false } })), [false, 'check failed'])

  const merge = { kind: 'landing', branch: 'main' } as const
  assert.deepEqual(answer(one(merge), doorNow({ kind: 'landing', landing: landed })), [true, 'met'])
  assert.deepEqual(answer(one(merge), doorNow({ kind: 'landing', landing: { ...landed, landed: false } })), [false, 'not landed'])
  // The kind of the evidence must fit the promise.
  assert.deepEqual(answer(one(), doorNow({ kind: 'landing', landing: landed })), [null, 'evidence does not match'])
})

test('a correction needs its own read of the check that actually ran', () => {
  const next = { ...door, version: 2 }
  const set = (check: string): PromiseSet => ({
    ...ticket, version: 'links-2', complete: true, steps: [{ ...next, status: 'active' }],
    agreements: [{ ...next, agreedMs: 40, end: { ...forPlayers, check } }],
  })
  const result = (check: string, receipt: string, observedMs: number): Evidence => ({
    ...next, observedMs, facts: live(5, { use: { ...live().use!, check, receipt } }),
  })
  const sameMeaning = set('color@1')
  const prior = result('color@1', 'r1', 30)
  assert.deepEqual(answer(sameMeaning, prior), [null, 'evidence before agreement'])
  const readAgain = result('color@1', 'r1', 45)
  assert.deepEqual(answer(sameMeaning, readAgain, structuredClone(readAgain)), [true, 'met'])

  const corrected = set('color@2')
  assert.deepEqual(answer(corrected, readAgain), [null, 'evidence does not match'])
  assert.deepEqual(answer(corrected, result('color@1', 'r2', 50)), [null, 'evidence does not match'])
  const proof = result('color@2', 'r3', 55)
  const [step] = acceptance(ticket, corrected, [proof]).steps
  assert.equal(step.met && step.earned?.receipt, 'r3')
})

test('a promise without a testable end, and evidence from before the agreement, prove nothing', () => {
  const good = doorNow(live())
  assert.deepEqual(answer({ ...one(), agreements: [] }, good), [null, 'no agreed end'])
  const [agreed] = one().agreements
  assert.deepEqual(answer({ ...one(), agreements: [agreed, { ...agreed, end: { kind: 'landing', branch: 'main' } }] }, good), [null, 'no agreed end'])
  for (const wrong of [{ version: 2 }, { generation: '2' }, { scope: 'other' }, { ref: 'U' }, { workKey: 'x' }, { agreedMs: NaN }, { end: undefined }, { end: { kind: 'later' } },
    { end: { ...forPlayers, cohort: ' ' } }, { end: { kind: 'file', name: 'guide.pdf' } }, { end: { kind: 'landing', only: 'main' } }, { end: { ...forPlayers, only: 'beta' } }])
    assert.deepEqual(answer({ ...one(), agreements: [{ ...agreed, ...wrong } as typeof agreed] }, good), [null, 'no agreed end'], JSON.stringify(wrong))
  assert.deepEqual(answer(one(), doorNow(live(), 9)), [null, 'evidence before agreement'])
  assert.deepEqual(answer(one(), doorNow(live(), NaN)), [null, 'evidence before agreement'])
  // Evidence for another version, ticket or generation is no evidence here. Two different reports are a conflict, and a copy is not.
  for (const other of [{ version: 2 }, { generation: '2' }, { ref: 'U' }, { outcome: 'O9' }]) assert.deepEqual(answer(one(), { ...good, ...other }), [null, 'no evidence'])
  assert.deepEqual(answer(one(), good, doorNow(off(5))), [null, 'conflicting evidence'])
  assert.deepEqual(answer(one(), good, structuredClone(good)), [true, 'met'])
})

test('an empty, partial, unsettled or foreign list never accepts a ticket', () => {
  const good = [doorNow(live()), guideNow()], set = both()
  assert.deepEqual(answer(set, ...good), [true, 'met', 'met'])
  for (const wrong of [{ complete: false }, { steps: [] }, { version: ' ' }, { generation: '2' }, { scope: 'other' }, { ref: 'U' }, { steps: [...set.steps, set.steps[0]] },
    { steps: [...set.steps, { ...door, version: 2, status: 'active' as const }] }, { steps: [...set.steps, { ...door, ref: 'U', status: 'active' as const }] },
    { steps: [{ ...door, status: 'done' }] } as unknown as PromiseSet])
    assert.deepEqual(answer({ ...set, ...wrong }, ...good), [null], JSON.stringify(wrong))
  assert.deepEqual(answer({ ...set, steps: [set.steps[0], { ...guide, status: 'unsettled' }] }, ...good), [null, 'met', 'link not settled'])
  // A known failure is shown beside a gap.
  assert.deepEqual(answer({ ...set, steps: [set.steps[0], { ...guide, status: 'unsettled' }] }, doorNow(off(5))), [false, 'not switched on', 'link not settled'])
})

test('a withdrawn promise no longer counts, a correction needs its own agreement and proof, and withdrawal alone is no delivery', () => {
  const set = both(), good = [doorNow(live()), guideNow()]
  assert.deepEqual(answer({ ...set, steps: [{ ...door, status: 'withdrawn' }, set.steps[1]] }, doorNow(off(5)), guideNow()), [true, 'met'])
  assert.deepEqual(answer({ ...set, steps: [{ ...door, status: 'withdrawn' }, { ...guide, status: 'withdrawn' }] }, ...good), [null])
  const next = { ...door, version: 2 }, corrected = { ...set, steps: [{ ...door, status: 'replaced' as const }, { ...next, status: 'active' as const }, set.steps[1]] }
  assert.deepEqual(answer(corrected, ...good), [null, 'no agreed end', 'met'])
  const agreements = [...set.agreements, { ...next, end: { ...forPlayers, check: 'door is blue' }, agreedMs: 40 }]
  assert.deepEqual(answer({ ...corrected, agreements }, ...good), [null, 'no evidence', 'met'])
  const blue = { ...next, observedMs: 50, facts: live(6, { use: { ...live(6).use!, check: 'door is blue' } }) }
  assert.deepEqual(answer({ ...corrected, agreements }, ...good, blue), [true, 'met', 'met'])
})

test('a step with a narrow end finishes first, so the ticket that needs it can start', () => {
  // One outcome on two tickets. The first one adds the paint, and the second one switches it on.
  const paint = { ...ticket, ref: 'A', outcome: 'O1', version: 1, workKey: 'paint' }
  const set = (end: AgreedEnd): PromiseSet => ({ scope: 'game', ref: 'A', generation: '1', version: 'l', complete: true, steps: [{ ...paint, status: 'active' }], agreements: [{ ...paint, end, agreedMs: 10 }] })
  const next = (delivered: boolean | null) => decide({ ...ticket, ref: 'B', revision: 'r', atMs: 30, evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free',
    ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], prs: [], proof: null,
    steps: [{ id: 'switch', prerequisiteCoverage: 'complete', prerequisites: [{ id: 'A', delivered }] }] } }).action
  const merge: Evidence = { ...paint, observedMs: 20, facts: { kind: 'landing', landing: landed } }
  assert.equal(next(acceptance(paint, set({ kind: 'landing', branch: 'main' }), [merge]).accepted), 'start')
  // With the live end on the first step, both tickets would wait for each other.
  assert.equal(next(acceptance(paint, set(forPlayers), [{ ...paint, observedMs: 20, facts: off(4) }]).accepted), 'none')
})
