import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptance, checkEarned, type Earned, type Evidence, type Facts, type PromiseSet } from './acceptance.ts'
import { repair, type Cover, type CurrentChecks, type Failure, type Place, type RepairHistory, type Run } from './repair.ts'

// Simulated: the saved history, the owners of landing, release and exposure, the ordinary-user probe with its clock, and Intake's failure facts.
const ticket = { scope: 'game', ref: 'T', generation: '1' }, step = { ...ticket, outcome: 'O1', version: 1, workKey: 'red-door' }
const desktop = { target: 'web', cohort: 'desktop' }, phone = { target: 'app', cohort: 'phone' }, tablet = { target: 'app', cohort: 'tablet' }
const end = { kind: 'live', branch: 'main', ...desktop, check: 'door is red' } as const
const original: Earned = { ...step, end, at: 7, observedMs: 20, receipt: 'first' }
const set = (change: Partial<PromiseSet> = {}): PromiseSet => ({ ...ticket, version: 'links-1', complete: true,
  steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end, agreedMs: 10 }], ...change })
const oldKey = (proof: Earned = original) => JSON.stringify(['regression', JSON.stringify(Object.values(step)), proof.at, proof.observedMs])

const failed = (place: Place, at: number | null, failedMs: number | null, source = 'report', receipt = `${source}-${failedMs}-${at}`): Failure =>
  ({ ...step, ...place, source, receipt, at, failedMs })
type Pass = Place & { at: number, ranMs: number, readMs: number }
const pass = (place: Place, at: number, ranMs: number, readMs = ranMs): Pass => ({ ...place, at, ranMs, readMs })
const receipt = ({ cohort, at, ranMs }: Pass) => `probe-${cohort}-${at}-${ranMs}`
const live = (p: Pass): Facts & { kind: 'live' } => {
  const { target, cohort, at } = p, build = 'b' + at
  return { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c1'] }, serving: { target, build, changes: ['c1'], at }, exposure: { target, cohort, enabled: true, at },
    use: { check: end.check, passed: true, independent: true, receipt: receipt(p), target, build, cohort, at } }
}
/** What the host reads now: the newest pass of each place. */
function reads(...passes: Pass[]): { evidence: Evidence[], elsewhere: (Place & { observedMs: number, facts: Facts })[], runs: Run[] } {
  const rows = passes.map(p => ({ target: p.target, cohort: p.cohort, observedMs: p.readMs, facts: live(p) as Facts })), base = (p: Place) => p.target === end.target && p.cohort === end.cohort
  return { evidence: rows.filter(base).map(({ observedMs, facts }) => ({ ...step, observedMs, facts })), elsewhere: rows.filter(p => !base(p)),
    runs: passes.map(p => ({ target: p.target, cohort: p.cohort, at: p.at, ranMs: p.ranMs, check: end.check, receipt: receipt(p) })) }
}
const history = (failures: Failure[], change: Partial<RepairHistory> = {}): RepairHistory => ({ original, failures, restored: [], reserved: [], ...change })
const say = (h: RepairHistory, checks: CurrentChecks = reads(), links = set()) => repair(h, links, checks).state

test('a check that started before the failure and was read after it keeps the repair open', () => {
  const failures = [failed(desktop, 8, 50)]
  for (const ranMs of [40, 50]) {
    const now = reads(pass(desktop, 8, ranMs, 60))
    // The ordinary answer has no start time, so it cannot see this.
    assert.equal(acceptance(ticket, set(), now.evidence).accepted, true)
    assert.deepEqual(repair(history(failures), set(), now), { state: 'open', key: oldKey(), start: true, confirmed: true, waiting: [{ ...desktop, why: 'no fresh proof' }] })
  }
  const answer = repair(history(failures), set(), reads(pass(desktop, 8, 51, 60)))
  assert.ok(answer.state === 'restored')
  assert.deepEqual([answer.key, answer.earned.at, answer.earned.observedMs, answer.covers.map(c => c.ranMs)], [oldKey(), 8, 60, [51]])
})

test('equal times do not replace the revision, the place or the binding of the check', () => {
  const failures = [failed(desktop, 7, 20.5e3), failed(phone, 8, 50)], h = history([failures[1]]), base = pass(desktop, 7, 60)
  assert.equal(say(h, reads(base, pass(phone, 8, 60))), 'restored')
  assert.equal(say(h, reads(base, pass(phone, 9, 60))), 'restored')
  assert.equal(say(h, reads(base, pass(phone, 7, 60))), 'open')
  assert.equal(say(h, reads(base)), 'open')
  assert.equal(say(h, reads(pass(phone, 8, 60))), 'open')
  assert.equal(say(h, reads(base, pass(tablet, 8, 60))), 'open')
  // A revision of one target says nothing about another one.
  assert.equal(say(history([failed(phone, 80, 50)]), reads(pass(desktop, 8, 60), pass(phone, 80, 60))), 'restored')
  for (const change of [{ receipt: 'other' }, { check: 'other' }, { target: 'other' }, { cohort: 'tablet' }, { at: 9 }, { ranMs: null }, { ranMs: 61 }, { ranMs: Number.NaN }]) {
    const now = reads(base, pass(phone, 8, 60))
    now.runs[1] = { ...now.runs[1], ...change }
    assert.equal(say(h, now), 'open', JSON.stringify(change))
  }
  const now = reads(base, pass(phone, 8, 60))
  assert.equal(say(h, { ...now, runs: [...now.runs, now.runs[1]] }), 'restored')
  assert.equal(say(h, { ...now, runs: [...now.runs, { ...now.runs[1], ranMs: 59 }] }), 'open')
  assert.equal(say(h, { ...now, runs: [] }), 'open')
})

test('a missing or bad fact, another generation or cohort and a failed check settle nothing', () => {
  const h = history([failed(phone, 8, 50)]), good = () => reads(pass(desktop, 7, 60), pass(phone, 8, 60))
  const spoil: ((facts: Facts & { kind: 'live' }) => unknown)[] = [f => f.use = null, f => f.serving = null, f => f.exposure!.enabled = false, f => f.use!.passed = false,
    f => f.use!.independent = false, f => f.use!.cohort = 'staff', f => f.serving!.changes = [], f => f.landing!.landed = false]
  for (const change of spoil) for (const list of ['evidence', 'elsewhere'] as const) {
    const now = good()
    change(now[list][0].facts as Facts & { kind: 'live' })
    assert.equal(say(h, now), 'open', `${list} ${change}`)
  }
  const other = good()
  other.evidence[0] = { ...other.evidence[0], generation: '2' }
  assert.equal(say(h, other), 'open')
  // Two audiences of one target must describe one state of it.
  const pair = history([failed(phone, 8, 50), failed(tablet, 8, 50)])
  assert.equal(say(pair, reads(pass(desktop, 7, 60), pass(phone, 8, 60), pass(tablet, 8, 60))), 'restored')
  assert.equal(say(pair, reads(pass(desktop, 7, 60), pass(phone, 8, 60), pass(tablet, 9, 60))), 'open')
  assert.equal(say(pair, reads(pass(desktop, 7, 60), pass(phone, 8, 60))), 'open')
})

test('an unknown failure time or revision holds its place until the owner supplies it', () => {
  for (const row of [failed(phone, null, 50, 'intake', 'r'), failed(phone, 8, null, 'intake', 'r')]) {
    const now = reads(pass(desktop, 7, 60), pass(phone, 8, 60)), h = history([row])
    assert.deepEqual(repair(h, set(), now), { state: 'unresolved', waiting: [{ ...phone, why: 'unknown failure' }] })
    assert.equal(say({ ...h, failures: [row, failed(desktop, 7, 30)] }, now), 'open')
    const known = failed(phone, 8, 50, 'intake', 'r')
    assert.equal(say({ ...h, failures: [row, known] }, now), 'restored')
    assert.equal(say({ ...h, failures: [known, row] }, now), 'restored')
    // One receipt with two stories is not known either.
    assert.equal(say({ ...h, failures: [known, { ...known, failedMs: 40 }] }, now), 'unresolved')
  }
})

test('the saved step, proof and agreement must still fit', () => {
  const h = history([failed(phone, 8, 50)])
  for (const status of ['replaced', 'withdrawn'] as const) assert.equal(say(h, reads(), set({ steps: [{ ...step, status }] })), 'ended')
  const changes: PromiseSet[] = [set({ complete: false }), set({ generation: '2' }), set({ agreements: [] }), set({ steps: [{ ...step, status: 'unsettled' }] }), set({ steps: [] }),
    set({ agreements: [{ ...step, end: { ...end, cohort: 'phone' }, agreedMs: 10 }] }), set({ agreements: [{ ...step, end, agreedMs: 21 }] })]
  for (const links of changes) assert.equal(say(h, reads(), links), 'unknown')
  const later = { ...original, observedMs: 60, receipt: 'second' }, cover = { ...desktop, check: end.check, receipt: 'second', at: 7, ranMs: 55, observedMs: 60 }
  const wrong: Partial<RepairHistory>[] = [{ failures: [{ ...h.failures[0], generation: '2' }] }, { failures: [{ ...h.failures[0], version: 2 }] }, { failures: [{ ...h.failures[0], source: '' }] },
    { failures: [{ ...h.failures[0], receipt: ' ' }] }, { failures: [{ ...h.failures[0], cohort: '' }] }, { failures: [{ ...h.failures[0], at: -1 }] }, { failures: [{ ...h.failures[0], failedMs: Number.NaN }] },
    { failures: Array(1) }, { original: { ...original, at: 1.5 } }, { original: { ...original, receipt: '' } },
    ...[{ generation: '2' }, { observedMs: 20 }, { at: -1 }, { observedMs: 60.5 }, { end: { ...end, check: 'other' } }].map(change => ({ restored: [{ earned: { ...later, ...change }, covers: [cover] }] })),
    ...[[], [{ ...cover, cohort: 'phone' }], [cover, { ...cover, ranMs: -1 }], [{ ...cover, at: -1 }], [{ ...cover, observedMs: 54 }], [{ ...cover, observedMs: 60.5 }]].map(covers => ({ restored: [{ earned: later, covers }] }))]
  assert.equal(say({ ...h, restored: [{ earned: later, covers: [cover] }] }), 'unresolved')
  // Every earlier proof counts, not only the last one.
  const newest = { earned: { ...later, observedMs: 90, receipt: 'third' }, covers: [{ ...cover, receipt: 'third', ranMs: 80, observedMs: 90 }] }
  assert.equal(say({ ...h, restored: [{ earned: later, covers: [cover] }, newest] }), 'unresolved')
  for (const change of [{ generation: '2' }, { end: { ...end, check: 'other' } }]) assert.equal(say({ ...h, restored: [{ earned: { ...later, ...change }, covers: [cover] }, newest] }), 'unknown')
  for (const change of wrong) assert.equal(say({ ...h, ...change }), 'unknown', JSON.stringify(change))
})

test('a saved proof whose covers do not fit it settles nothing', () => {
  const home: Cover = { ...desktop, check: end.check, receipt: 'r2', at: 7, ranMs: 55, observedMs: 60 }, away: Cover = { ...home, ...phone, receipt: 'p2', at: 8 }
  const earned: Earned = { ...original, receipt: 'r2', observedMs: 60 }, failures = [failed(desktop, 7, 50), failed(phone, 8, 50)]
  const kept = (...restored: RepairHistory['restored']) => say(history(failures, { restored }))
  assert.equal(kept({ earned, covers: [home, away] }), 'settled')
  const bad: [string, Cover[]][] = [['another receipt', [{ ...home, receipt: 'r3' }, away]], ['another check', [{ ...home, check: 'other' }, away]], ['another observation', [{ ...home, observedMs: 70 }, away]],
    ['another revision', [{ ...home, at: 8 }, away]], ['another target', [{ ...home, target: 'other' }, away]], ['no agreed place', [away]], ['phone with another check', [home, { ...away, check: 'other' }]],
    ['phone with a bad start', [home, { ...away, ranMs: -1 }]], ['phone with a bad observation', [home, { ...away, observedMs: 60.5 }]], ['phone observed before its start', [home, { ...away, observedMs: 54 }]],
    ['phone without a receipt', [home, { ...away, receipt: ' ' }]], ['a place without a name', [home, away, { ...away, cohort: '' }]], ['the agreed place twice', [home, home, away]],
    ['one place, two runs', [home, away, { ...away, receipt: 'p3', ranMs: 56 }]], ['one target, two revisions', [home, away, { ...away, ...tablet, receipt: 't2', at: 9 }]], ['a hole', Object.assign([home, away], { length: 3 })]]
  for (const [why, covers] of bad) assert.equal(kept({ earned, covers }), 'unknown', why)
  // Two restorations must agree too. One receipt is one run, and a target never goes back.
  const next = { ...earned, receipt: 'r4', observedMs: 90 }, again = { ...home, receipt: 'r4', ranMs: 80, observedMs: 90 }
  assert.equal(kept({ earned, covers: [home, away] }, { earned: next, covers: [again] }), 'settled')
  assert.equal(kept({ earned, covers: [home, away] }, { earned: { ...earned, observedMs: 90 }, covers: [{ ...home, observedMs: 90 }] }), 'settled')
  assert.equal(kept({ earned, covers: [home, away] }, { earned: { ...next, receipt: 'r2' }, covers: [{ ...again, receipt: 'r2' }] }), 'unknown')
  assert.equal(kept({ earned, covers: [home, away] }, { earned: next, covers: [again, { ...away, receipt: 'p4', at: 7, ranMs: 80, observedMs: 90 }] }), 'unknown')
  assert.equal(kept({ earned, covers: [home, away] }, { earned: next, covers: [again, { ...away, at: 9 }] }), 'unknown')
  // Two places can number their receipts alike.
  assert.equal(kept({ earned, covers: [home, { ...away, receipt: 'r2', ranMs: 56 }] }), 'settled')
  assert.equal(kept({ earned, covers: [home, away] }, { earned: { ...next, at: 6 }, covers: [{ ...again, at: 6 }] }), 'unknown')
  assert.equal(kept({ earned: { ...earned, at: 6 }, covers: [{ ...home, at: 6 }, away] }), 'unknown')
})

test('a new run cannot reuse the receipt of a saved one', () => {
  const earned: Earned = { ...original, receipt: 'probe-desktop-7-40', observedMs: 45 }, covers: Cover[] = [{ ...desktop, check: end.check, receipt: earned.receipt, at: 7, ranMs: 40, observedMs: 45 }]
  const now = reads(pass(desktop, 7, 60)), h = history([failed(desktop, 7, 50)], { restored: [{ earned, covers }] })
  assert.equal(say(h, now), 'restored')
  const facts = structuredClone(now.evidence[0].facts) as Facts & { kind: 'live' }
  facts.use!.receipt = earned.receipt
  assert.equal(say(h, { ...now, evidence: [{ ...now.evidence[0], facts }], runs: [{ ...now.runs[0], receipt: earned.receipt }] }), 'open')
})

/** One desktop pass that carries `receipt` in its facts and its run. */
function named(receipt: string, at: number, ranMs: number, readMs = ranMs): CurrentChecks & { runs: Run[] } {
  const { evidence, elsewhere, runs } = reads(pass(desktop, at, ranMs, readMs)), facts = evidence[0].facts as Facts & { kind: 'live' }
  facts.use!.receipt = receipt
  return { evidence, elsewhere, runs: [{ ...runs[0], receipt }] }
}

test('a run cannot reuse the receipt of the original proof', () => {
  const h = history([failed(desktop, 7, 50)]), { receipt } = original
  assert.equal(say(h, named('second', 7, 60)), 'restored')
  // The result with this receipt was read at 20, so its run cannot start at 60, and it was on revision 7.
  assert.equal(say(h, named(receipt, 7, 60)), 'open')
  assert.equal(say(h, named(receipt, 8, 60)), 'open')
  assert.equal(say(h, named(receipt, 8, 15, 60)), 'open')
  // The same run can be read again. It can start as late as its first observation.
  const early = history([failed(desktop, 7, 14)])
  for (const ranMs of [15, 20]) assert.equal(say(early, named(receipt, 7, ranMs, 60)), 'restored')
  assert.equal(say(early, named(receipt, 7, 21, 60)), 'unresolved')
  assert.equal(say(early, named(receipt, 8, 15, 60)), 'unresolved')
  // A saved cover follows the same rule.
  const kept = (at: number, ranMs: number) => say(history([failed(desktop, 7, 14)], { restored: [{ earned: { ...original, at, observedMs: 60 },
    covers: [{ ...desktop, check: end.check, receipt, at, ranMs, observedMs: 60 }] }] }))
  assert.deepEqual([kept(7, 15), kept(7, 20), kept(7, 21), kept(7, 55), kept(8, 15)], ['settled', 'settled', 'unknown', 'unknown', 'unknown'])
  // Another place can use the same receipt for a run of its own.
  const away = reads(pass(desktop, 7, 60), pass(phone, 8, 60)), row = away.elsewhere[0].facts as Facts & { kind: 'live' }
  row.use!.receipt = receipt
  assert.equal(say(history([failed(phone, 8, 50)]), { ...away, runs: [away.runs[0], { ...away.runs[1], receipt }] }), 'restored')
})

test('all current runs with one receipt in one place must agree', () => {
  const h = history([failed(desktop, 7, 50)]), now = named('second', 7, 60), [run] = now.runs
  const also = (change: Partial<Run>) => [[run, { ...run, ...change }], [{ ...run, ...change }, run]].map(runs => say(h, { ...now, runs }))
  assert.deepEqual(also({}), ['restored', 'restored'])
  for (const change of [{ at: 8 }, { ranMs: 59 }, { ranMs: null }, { check: 'other' }]) assert.deepEqual(also(change), ['open', 'open'], JSON.stringify(change))
  for (const change of [phone, { cohort: 'tablet' }, { receipt: 'third', at: 8, ranMs: 59 }]) assert.deepEqual(also(change), ['restored', 'restored'], JSON.stringify(change))
})

test('a saved proof that a current run contradicts covers no failure', () => {
  const at60 = { check: end.check, ranMs: 55, observedMs: 60 }, home: Cover = { ...desktop, ...at60, receipt: 'r2', at: 7 }, away: Cover = { ...phone, ...at60, receipt: 'p2', at: 8 }
  const restored = [{ earned: { ...original, receipt: 'r2', observedMs: 60 }, covers: [home, away] }], key = oldKey(restored[0].earned)
  const run = ({ observedMs, ...row }: Cover, change: Partial<Run> = {}): Run => ({ ...row, ...change }), old = run(away, { ranMs: 40 }), fresh = { ...desktop, why: 'no fresh proof' }
  const phones = [failed(phone, 8, 30), failed(phone, 8, 50)], ask = (failures: Failure[], now: CurrentChecks = reads(), h: Partial<RepairHistory> = {}) => repair(history(failures, { restored, ...h }), set(), now)

  // The saved phone check says that it started at 55, and the supplied one with its receipt says 40. So nobody knows if it saw the failure of 50.
  const now = reads(pass(desktop, 7, 80)), later = failed(desktop, 7, 70), place = { ...phone, why: 'no fresh proof' }
  const both = [[old, ...now.runs], [...now.runs, old], [run(away), old, ...now.runs], [old, run(away), ...now.runs]]
  for (const runs of both) for (const failures of [[...phones, later], [later, ...phones].reverse()])
    assert.deepEqual(ask(failures, { ...now, runs }), { state: 'open', key, start: true, confirmed: true, waiting: [place] })
  // The repair goes on without a second start, and a new phone check finishes it. The old contradiction can stay in the list.
  assert.deepEqual(ask([...phones, later], { ...now, runs: both[0] }, { reserved: [key] }), { state: 'open', key, start: false, confirmed: true, waiting: [place] })
  const good = reads(pass(desktop, 7, 80), pass(phone, 8, 80))
  assert.equal(ask([...phones, later], { ...good, runs: [old, ...good.runs] }).state, 'restored')

  // The same in the agreed place, also if the contradicting run is the present result.
  const homes = [failed(desktop, 7, 30), failed(desktop, 7, 50)], again = named('r2', 7, 40, 70)
  for (const now of [again, { ...again, evidence: [] }, { ...again, runs: [run(home), ...again.runs] }, { ...again, runs: [...again.runs, run(home)] }])
    assert.deepEqual(ask(homes, now), { state: 'unresolved', waiting: [fresh] })
  // Work that was already reserved goes on, and nothing is raised for it.
  assert.deepEqual(ask(homes, again, { reserved: [key] }), { state: 'open', key, start: false, confirmed: false, waiting: [fresh] })

  const say = (...runs: Run[]) => ask(phones, { ...reads(), runs }).state
  for (const change of [{ at: 7 }, { check: 'other' }, { ranMs: 56 }, { at: 9, ranMs: null }]) assert.equal(say(run(away, change)), 'unresolved', JSON.stringify(change))
  // An exact replay, a run without a start time, another receipt and another place contradict nothing. No phone failure needs the desktop proof.
  for (const row of [run(away), run(away, { ranMs: null }), run(away, { receipt: 'p3', ranMs: 40 }), run(away, { ...tablet, ranMs: 40 }), run(home, { ranMs: 40 })]) assert.equal(say(row), 'settled', JSON.stringify(row))
})

test('the observation of a place never goes back', () => {
  const at60 = { check: end.check, ranMs: 40, observedMs: 60 }, home: Cover = { ...desktop, ...at60, receipt: 'r2', at: 7 }, away: Cover = { ...phone, ...at60, receipt: 'p2', at: 8 }
  const first = { earned: { ...original, receipt: 'r2', observedMs: 60 }, covers: [home, away] }, h = history([failed(phone, 8, 50)], { restored: [first] })
  // The phone was read at 60 already. A read at 55 is older, although its run started after the failure.
  assert.equal(say(h, reads(pass(desktop, 7, 70), pass(phone, 8, 55))), 'unresolved')
  assert.equal(say(h, reads(pass(desktop, 7, 70), pass(phone, 8, 55, 59))), 'unresolved')
  // An equal time is enough there, and the later read of the desktop plays no part.
  assert.equal(say(h, reads(pass(desktop, 7, 70), pass(phone, 8, 55, 60))), 'restored')
  // A later read of the tablet, on the same target, plays no part either.
  const beside = { ...first, covers: [home, away, { ...away, ...tablet, receipt: 't2', observedMs: 65 }] }
  assert.equal(say({ ...h, restored: [beside] }, reads(pass(desktop, 7, 70), pass(phone, 8, 55, 60))), 'restored')
  // Saved covers follow the same rule.
  const next = { ...original, receipt: 'r3', observedMs: 90 }, again: Cover = { ...home, receipt: 'r3', ranMs: 80, observedMs: 90 }
  const kept = (cover: Cover) => say(history([failed(phone, 8, 30)], { restored: [first, { earned: next, covers: [again, cover] }] }))
  assert.deepEqual([kept(away), kept({ ...away, receipt: 'p3', ranMs: 55 }), kept({ ...away, receipt: 'p3', ranMs: 55, observedMs: 59 })], ['settled', 'settled', 'unknown'])
  assert.equal(kept({ ...away, ...tablet, receipt: 't3', ranMs: 30, observedMs: 40 }), 'settled')
})

test('the agreed place needs a current check of its own, and the first proof covers no failure', () => {
  const h = history([failed(phone, 8, 50)]), away = pass(phone, 8, 60), now = reads(pass(desktop, 7, 40, 60), away)
  assert.equal(say(h, now), 'restored')
  assert.equal(say(h, { ...now, runs: [{ ...now.runs[0], ranMs: null }, now.runs[1]] }), 'open')
  assert.equal(say(h, reads(pass(desktop, 6, 60), away)), 'open')
  assert.equal(say(h, reads(pass(desktop, 7, 15, 20), away)), 'open')
  assert.equal(say(history([failed(desktop, 7, 15)])), 'unresolved')
  // Each audience has its own latest failure.
  const both = history([failed(phone, 8, 50), failed(tablet, 8, 70)])
  assert.equal(say(both, reads(pass(desktop, 7, 90), pass(phone, 8, 60, 90), pass(tablet, 8, 80, 90))), 'restored')
  assert.equal(say(both, reads(pass(desktop, 7, 90), pass(phone, 8, 80, 90), pass(tablet, 8, 60, 90))), 'open')
})

test('a reserved repair stays open when its failure becomes unclear or cannot be read', () => {
  for (const failures of [[], [failed(phone, null, 50)]]) {
    const answer = repair(history(failures, { reserved: [oldKey()] }), set(), reads())
    assert.ok(answer.state === 'open')
    // The repair goes on, but nothing here permits a raise.
    assert.deepEqual([answer.key, answer.start, answer.confirmed], [oldKey(), false, false])
  }
})

test('the key is the one that Intake and checkEarned use', () => {
  const off = live(pass(desktop, 8, 30))
  const lost = checkEarned(original, set(), [{ ...step, observedMs: 30, facts: { ...off, exposure: { ...off.exposure!, enabled: false }, use: null } }])
  const answer = repair(history([failed(desktop, 8, 30)]), set(), reads())
  assert.ok(lost.state === 'regressed' && answer.state === 'open')
  assert.equal(answer.key, lost.key)
})

/** One lock around the saved rows. `reply` can be lost after the commit. */
function host() {
  const saved: RepairHistory & { failures: Failure[], restored: { earned: Earned, covers: Cover[] }[], reserved: string[] } = { original, failures: [], restored: [], reserved: [] }
  const w = { saved, repairs: [] as string[], raises: [] as string[], granted: new Set(['a', 'b']), held: false, loseReply: false, look, seeing }
  function look(actor: string, checks: CurrentChecks = reads(), ...facts: Failure[]) { return seeing(set(), actor, checks, ...facts) }
  function seeing(links: PromiseSet, actor: string, checks: CurrentChecks, ...facts: Failure[]) {
    if (!w.granted.has(actor)) return 'denied'
    for (const row of facts) if (!saved.failures.some(old => JSON.stringify(old) === JSON.stringify(row))) saved.failures.push(row)
    const answer = repair(saved, links, checks)
    if (answer.state === 'open' && answer.start) { saved.reserved.push(answer.key); w.repairs.push(answer.key) }
    // Build Queue has its own hold and its own receipt.
    if (answer.state === 'open' && answer.confirmed && !w.held && !w.raises.includes(answer.key)) w.raises.push(answer.key)
    if (answer.state === 'restored') saved.restored.push({ earned: answer.earned, covers: [...answer.covers] })
    if (w.loseReply) throw Error('lost reply')
    return answer.state
  }
  return w
}

test('two readers, lost replies and an ended right give one repair and one raise for each true occurrence', () => {
  const w = host(), a = failed(desktop, 7, 30, 'A'), b = failed(desktop, 7, 31, 'B')
  w.loseReply = true
  assert.throws(() => w.look('a', reads(), a), /lost/)
  w.loseReply = false
  // The check at 25 and the other report at 31 change nothing.
  assert.equal(w.look('b', reads(pass(desktop, 7, 25, 40)), a, b), 'open')
  w.granted.delete('a')
  assert.equal(w.look('a', reads(pass(desktop, 7, 50))), 'denied')
  // The repair ticket can close before this proof. Its reservation stays.
  assert.equal(w.look('b', reads()), 'open')
  assert.deepEqual([w.repairs, w.raises, w.saved.restored.length], [[oldKey()], [oldKey()], 0])
  w.loseReply = true
  assert.throws(() => w.look('b', reads(pass(desktop, 7, 50))), /lost/)
  w.loseReply = false
  assert.equal(w.look('b', reads(pass(desktop, 7, 50))), 'settled')
  assert.equal(w.saved.restored.length, 1)
  // A late older report is history. A failure after the good check was observed is a second occurrence.
  assert.equal(w.look('b', reads(), failed(desktop, 7, 35, 'C')), 'settled')
  assert.equal(w.look('b', reads(), a), 'settled')
  assert.equal(w.repairs.length, 1)
  assert.equal(w.look('b', reads(), failed(desktop, 7, 60, 'A')), 'open')
  assert.equal(w.look('b', reads(pass(desktop, 7, 50, 70)), failed(desktop, 7, 61, 'B')), 'open')
  assert.deepEqual([w.repairs, w.raises], [[oldKey(), oldKey(w.saved.restored[0].earned)], w.repairs])
  assert.equal(new Set(w.repairs).size, 2)
  assert.deepEqual([w.saved.original, w.saved.failures.length], [original, 5])
})

test('a late report on a higher revision stays unresolved and keeps the proof', () => {
  const w = host()
  w.look('a', reads(), failed(desktop, 8, 50))
  assert.equal(w.look('a', reads(pass(desktop, 8, 60))), 'restored')
  const proofs = structuredClone(w.saved.restored)
  assert.equal(w.look('b', reads(pass(desktop, 8, 60, 70)), failed(desktop, 9, 30)), 'unresolved')
  assert.equal(w.look('b', reads(), failed(desktop, 7, 90)), 'unresolved')
  // The same revision and moment cannot be ordered.
  assert.equal(w.look('b', reads(), failed(desktop, 8, 60)), 'unresolved')
  assert.deepEqual([w.saved.restored, w.repairs.length], [proofs, 1])
  // Only a check after all of them, on at least the highest revision, ends it.
  assert.equal(w.look('b', reads(pass(desktop, 8, 95))), 'unresolved')
  assert.equal(w.look('b', reads(pass(desktop, 9, 95))), 'restored')
  assert.equal(w.repairs.length, 1)
})

test('a raise waits for the end of a hold, and is lost only if the occurrence ended before', () => {
  const start = () => { const w = host(); w.held = true; assert.equal(w.look('a', reads(), failed(desktop, 7, 30)), 'open'); assert.deepEqual([w.repairs, w.raises], [[oldKey()], []]); w.held = false; return w }
  // The hold ends without a new report. Both readers look again, and one reply is lost.
  const late = start()
  late.loseReply = true
  assert.throws(() => late.look('a'), /lost/)
  late.loseReply = false
  for (const actor of ['b', 'a']) assert.equal(late.look(actor), 'open')
  assert.deepEqual([late.repairs, late.raises], [[oldKey()], [oldKey()]])
  // The right ended with the hold.
  const denied = start()
  denied.granted.clear()
  assert.equal(denied.look('a'), 'denied')
  // The look at the end of the hold finds a good check, or the promise is no longer owed.
  const fixed = start(), withdrawn = start(), taken = start()
  assert.equal(fixed.look('b', reads(pass(desktop, 7, 40))), 'restored')
  assert.equal(fixed.look('b'), 'settled')
  assert.equal(withdrawn.seeing(set({ steps: [{ ...step, status: 'withdrawn' }] }), 'b', reads()), 'ended')
  // The owner of the failure took it back. The repair still has to prove the place, but there is no fault to raise.
  taken.saved.failures.length = 0
  assert.equal(taken.look('b'), 'open')
  for (const w of [denied, fixed, withdrawn, taken]) assert.deepEqual([w.repairs, w.raises], [[oldKey()], []])
  // A new failure is a new occurrence with receipts of its own.
  assert.equal(fixed.look('a', reads(), failed(desktop, 7, 50)), 'open')
  assert.deepEqual([fixed.repairs.length, fixed.raises], [2, [fixed.repairs[1]]])
})

test('a failure is covered before the start, new after the observation, and unclear between them', () => {
  const states = { 39: 'settled', 40: 'unresolved', 41: 'unresolved', 59: 'unresolved', 60: 'unresolved', 61: 'open' }
  for (const [ms, state] of Object.entries(states)) {
    const w = host()
    w.look('a', reads(), failed(desktop, 7, 30))
    assert.equal(w.look('a', reads(pass(desktop, 7, 40, 60))), 'restored')
    assert.equal(w.look('b', reads(pass(desktop, 7, 40, 70)), failed(desktop, 7, Number(ms), 'late')), state, ms)
    assert.equal(w.repairs.length, state === 'open' ? 2 : 1)
    // Two reports of one moment, and one from each side of the observation, still give one more raise at most.
    w.look('b', reads(), failed(desktop, 7, Number(ms), 'other'), failed(desktop, 7, 61, 'C'))
    w.look('a', reads(), failed(desktop, 7, 59, 'D'))
    assert.equal(w.repairs.length, 2)
    assert.equal(w.look('a', reads(pass(desktop, 7, 62))), 'restored')
  }
  // One occurrence can break several places, so the last observation of any place is the limit for each of them.
  for (const [ms, state] of [[61, 'unresolved'], [62, 'unresolved'], [63, 'open']] as const) {
    const w = host()
    w.look('a', reads(), failed(phone, 8, 30))
    assert.equal(w.look('a', reads(pass(desktop, 7, 40, 60), pass(phone, 8, 40, 62))), 'restored')
    assert.equal(w.look('a', reads(), failed(phone, 8, ms, 'late')), state)
    assert.equal(w.look('a', reads(), failed(tablet, 8, ms, 'late')), state)
    assert.equal(w.look('a', reads(), failed(desktop, 7, ms, 'late')), state)
    assert.equal(w.repairs.length, state === 'open' ? 2 : 1)
  }
})

test('a late phone report names its next check, and the result of that check settles it or starts one repair', () => {
  for (const passes of [true, false]) {
    const w = host()
    w.look('a', reads(), failed(desktop, 7, 30))
    assert.equal(w.look('a', reads(pass(desktop, 7, 60, 65))), 'restored')
    const late = failed(phone, 8, 50, 'intake')
    assert.equal(w.look('a', reads(), late), 'unresolved')
    assert.deepEqual(repair(w.saved, set(), reads()), { state: 'unresolved', waiting: [{ ...desktop, why: 'no fresh proof' }, { ...phone, why: 'no fresh proof' }] })
    if (!passes) {
      assert.equal(w.look('b', reads(), failed(phone, 8, 70, 'probe')), 'open')
      assert.equal(w.look('a', reads(), failed(phone, 8, 70, 'probe'), late), 'open')
    }
    assert.equal(w.look('b', reads(pass(desktop, 7, 60, 80), pass(phone, 8, 80))), 'restored')
    assert.equal(w.repairs.length, passes ? 1 : 2)
  }
})

test('only the owner of a wrong fact can replace it, and the code never picks one of two values', () => {
  const wrong = failed(desktop, 9, 30, 'intake', 'r1'), checks = reads(pass(desktop, 8, 60))
  assert.equal(say(history([wrong]), checks), 'open')
  assert.equal(say(history([wrong, { ...wrong, at: 8 }]), checks), 'unresolved')
  // The owner keeps both rows and names the replaced one. The host then passes the rows that still count.
  const owner = [{ ...wrong, replacedBy: 'r2' }, { ...failed(desktop, 8, 30, 'intake', 'r2'), replacedBy: undefined }]
  assert.equal(say(history(owner.filter(row => !row.replacedBy)), checks), 'restored')
  assert.equal(owner.length, 2)
})

test('a place that only an earlier repair proved stays proven, and a new place is judged after the last proof', () => {
  const w = host()
  w.look('a', reads(), failed(phone, 8, 50))
  assert.equal(w.look('a', reads(pass(desktop, 7, 40, 60))), 'open')
  assert.equal(w.look('a', reads(pass(desktop, 7, 40, 65), pass(phone, 8, 60, 65))), 'restored')
  w.look('a', reads(), failed(desktop, 7, 70))
  assert.equal(w.look('a', reads(pass(desktop, 7, 80))), 'restored')
  assert.equal(w.look('a', reads(), failed(phone, 8, 55, 'late')), 'settled')
  assert.equal(w.look('a', reads(), failed(tablet, 8, 75, 'late')), 'unresolved')
  assert.equal(w.look('a', reads(), failed(tablet, 7, 90, 'backward')), 'unresolved')
  assert.equal(w.repairs.length, 2)
  assert.equal(w.look('a', reads(), failed(tablet, 8, 90, 'new')), 'open')
  assert.equal(w.repairs.length, 3)
})

const orders = <T>(list: readonly T[]): T[][] => list.length < 2 ? [[...list]] : list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map(rest => [x, ...rest]))
type Receipt = { fail: Failure } | { pass: Pass }

test('every arrival order of a whole set of receipts ends as a direct reading of that set', () => {
  const fail = (at: number | null, ms: number | null, place: Place = desktop): Receipt => ({ fail: failed(place, at, ms) }), ok = (at: number, start: number, read = start, place: Place = desktop): Receipt => ({ pass: pass(place, at, start, read) })
  const pool = [fail(8, 30), fail(8, 50), fail(8, 35), fail(9, 30), fail(null, 50), fail(7, 60), fail(8, 50, phone), ok(8, 40, 41), ok(8, 40, 61), ok(8, 50, 62), ok(7, 60), ok(8, 60), ok(9, 60), ok(8, 60, 60, phone)]
  const sets = pool.flatMap((a, i) => pool.slice(i + 1).flatMap((b, j) => pool.slice(i + j + 2).flatMap((c, k) => [[a, b, c], ...pool.slice(i + j + k + 3).map(d => [a, b, c, d])])))
  let replays = 0, twice = 0
  for (const receipts of sets) for (const order of orders(receipts)) {
    const w = host(), seen: Receipt[] = []
    for (const next of [...order, order[0]]) {
      seen.push(next)
      const passes = seen.flatMap(r => 'pass' in r ? [r.pass] : []), fails = seen.flatMap(r => 'fail' in r ? [r.fail] : [])
      // One target has one state at each read, so each saved pass is offered alone. A phone pass comes with each desktop pass.
      const [own, away] = [desktop, phone].map(p => passes.filter(row => row.target === p.target))
      let last = ''
      for (const main of own.length ? own : [undefined]) {
        // The host reads again after the last proof.
        const seenMs = Math.max(0, ...w.saved.restored.flatMap(r => r.covers.map(c => c.observedMs))), started = w.repairs.length
        const offer = [...(main ? [main] : []), ...away].map(p => ({ ...p, readMs: Math.max(p.readMs, seenMs + 1) }))
        last = w.look(started % 2 ? 'a' : 'b', reads(...offer), ...fails)
        if (w.repairs.length > started) assert.ok(fails.some(f => f.at !== null && f.failedMs !== null && f.failedMs > Math.max(20, seenMs)), JSON.stringify(seen))
      }
      // Written from the full set and never from the saved state or an answer of `repair`.
      const proves = (place: Place) => { const bad = fails.filter(f => f.target === place.target); return !bad.length ||
        passes.some(p => p.target === place.target && bad.every(f => f.at !== null && f.failedMs !== null && p.ranMs > f.failedMs && p.at >= f.at)) }
      const sound = fails.length === 0 || (own.length > 0 && proves(desktop) && proves(phone))
      assert.equal(last === 'settled' || last === 'restored', sound, JSON.stringify([seen, last]))
      assert.ok(w.repairs.length <= 1 + w.saved.restored.length && new Set(w.repairs).size === w.repairs.length)
      if (fails.every(f => f.at === null)) assert.equal(w.repairs.length, 0)
      replays++
    }
    if (w.repairs.length > 1) twice++
    const rows = new Set(order.flatMap(r => 'fail' in r ? [JSON.stringify(r.fail)] : []))
    assert.equal(w.saved.failures.length, rows.size)
  }
  assert.ok(twice > 0)
  assert.deepEqual([sets.length, replays], [1_365, 128_856])
})
