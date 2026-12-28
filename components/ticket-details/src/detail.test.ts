import assert from 'node:assert/strict'
import test from 'node:test'
import { decide } from '../../group-tickets/src/decide.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { projectDetail, type Detail, type Hold, type Reading, type Sources, type TicketKey } from './detail.ts'

const noon = Date.UTC(2026, 11, 26, 12), MINUTE = 60_000
const key: TicketKey = { project: 'factory', repository: 'A', ticket: '42', generation: 'open5' }
const old: TicketKey = { ...key, generation: 'open4' }
const read = <T>(value: T, its = key, observedMs: number | null = noon - 5_000): Reading<T> => ({ status: 'read', key: its, observedMs, value })
const pause: Hold = { id: 'h1', kind: 'paused', reason: 'Waiting for a decision', release: 'The creator resumes it' }
const blocker: Hold = { id: 'h2', kind: 'blocked', reason: 'Needs #41', release: '#41 is merged' }

// The tracker-neutral ticket of the issue: Active at revision 8, a failed attempt, an outstanding review and an expired claim.
const sources: Sources = {
  lifecycle: read({ state: 'Active', revision: '8' }),
  holds: read([]),
  attempt: read({ id: 'a7', worker: 'codex-1', outcome: 'failed' }),
  claim: read({ holder: 'codex-1', acquiredMs: noon - 30 * MINUTE, expiresMs: noon - MINUTE }),
  pull: read({ number: 7, head: 'H2' }),
  checks: read([{ name: 'verify', head: 'H2', result: 'passed' }]),
  review: read({ head: 'H2', state: 'outstanding' }),
}
function show(more: Sources = {}, selected = key, atMs = noon) {
  const detail = projectDetail(selected, atMs, { ...sources, ...more })
  assert.ok(detail !== 'invalid')
  return detail
}
/** The shown value, or the status when there is none. */
const value = <T>(section: { status: string, value?: T }) => section.value ?? section.status
type Name = Exclude<keyof Detail, 'key' | 'atMs'>
const names: Name[] = ['lifecycle', 'admission', 'holds', 'steps', 'attempt', 'claim', 'pull', 'checks', 'review', 'history', 'replies', 'progress']

test('an Active ticket shows its failed attempt, passed check, open review and expired claim side by side', () => {
  const detail = show()
  assert.deepEqual(detail.lifecycle, { status: 'current', generation: 'open5', observedMs: noon - 5_000, checkedAgoMs: 5_000, value: { state: 'Active', revision: '8' } })
  assert.deepEqual(value(detail.attempt), { id: 'a7', worker: 'codex-1', outcome: 'failed' })
  assert.deepEqual(value(detail.checks), [{ name: 'verify', result: 'passed', head: 'H2', appliesTo: 'currentHead' }])
  assert.deepEqual(value(detail.review), { state: 'outstanding', head: 'H2', appliesTo: 'currentHead' })
  // The claim ended a minute ago. It names no current owner.
  assert.deepEqual(value(detail.claim), { state: 'expired', owner: null, lastHolder: 'codex-1', ageMs: 30 * MINUTE, expiresMs: noon - MINUTE })
  // Sources that were never asked are unknown, not empty.
  for (const name of ['admission', 'steps', 'history', 'replies', 'progress'] as const) assert.deepEqual(detail[name], { status: 'unknown' })
})

test('a missing or future time gives an unknown age, never zero', () => {
  const claim = (acquiredMs: number | null, expiresMs: number | null = noon + MINUTE, observedMs: number | null = noon) =>
    value(show({ claim: read({ holder: 'codex-1', acquiredMs, expiresMs }, key, observedMs) }).claim) as { ageMs: number | null, state: string, owner: string | null }
  assert.deepEqual([claim(null), claim(noon + 1), claim(NaN)].map(({ ageMs }) => ageMs), [null, null, null])
  // Zero is a real age. The claim starts right now.
  assert.equal(claim(noon).ageMs, 0)
  assert.deepEqual([claim(noon - 1).state, claim(noon - 1).owner], ['valid', 'codex-1'])
  // It ends exactly at its limit. Without a limit or a check time nobody knows.
  assert.deepEqual([claim(0, noon).state, claim(0, null).state, claim(0, noon + 1, null).state, claim(0, noon + 1, noon + 1).state], ['expired', 'unknown', 'unknown', 'unknown'])
  assert.deepEqual([claim(0, null).owner, claim(0, noon + 1, null).owner], [null, null])
  // The owner left out the start. The claim is still valid, only its age is unknown.
  assert.deepEqual(claim(null), { state: 'valid', owner: 'codex-1', lastHolder: 'codex-1', ageMs: null, expiresMs: noon + MINUTE })
  const unseen = show({ attempt: read({ id: 'a7', worker: 'codex-1', outcome: 'running' }, key, null) }).attempt
  assert.ok('observedMs' in unseen)
  assert.deepEqual([unseen.observedMs, unseen.checkedAgoMs], [null, null])
})

test('a claim with an impossible start names no owner and leaves the other sections alone', () => {
  // The check was five seconds before noon. Each start is after it, after the limit, or no time at all.
  const checked = noon - 5_000, before = show()
  for (const [acquiredMs, expiresMs] of [[checked + 1, noon + MINUTE], [noon, noon + MINUTE], [noon + 1, noon + MINUTE], [noon + 90 * MINUTE, noon + 99 * MINUTE],
    [checked, checked], [checked - 1, checked - 2], [NaN, noon + MINUTE], [-1, noon + MINUTE]]) {
    const detail = show({ claim: read({ holder: 'codex-1', acquiredMs, expiresMs }, key, checked) }), claim = value(detail.claim) as { state: string, owner: string | null, lastHolder: string }
    assert.deepEqual([claim.state, claim.owner, claim.lastHolder], ['unknown', null, 'codex-1'], String([acquiredMs, expiresMs]))
    assert.deepEqual({ ...detail, claim: null }, { ...before, claim: null })
  }
  // The start and the check can be the same moment. Without a check time the viewer's clock is the limit.
  const state = (acquiredMs: number, observedMs: number | null) => (value(show({ claim: read({ holder: 'codex-1', acquiredMs, expiresMs: noon - 1 }, key, observedMs) }).claim) as { state: string }).state
  assert.deepEqual([(value(show({ claim: read({ holder: 'codex-1', acquiredMs: checked, expiresMs: noon + MINUTE }, key, checked) }).claim) as { state: string }).state,
    state(noon - 2, null), state(noon - 1, null)], ['valid', 'expired', 'unknown'])
})

test('a reopened ticket on a new host keeps both holds and shows the old claim and review as history', () => {
  // Host A is gone. Host B has the new lifecycle and only old evidence for the rest.
  const reopened = show({
    lifecycle: read({ state: 'Open', revision: '9' }), holds: read([pause, blocker]),
    claim: read({ holder: 'codex-1', acquiredMs: noon - MINUTE, expiresMs: noon + 60 * MINUTE }, old),
    review: read({ head: 'H2', state: 'approved' }, old), attempt: read({ id: 'a7', worker: 'codex-1', outcome: 'running' }, old),
    checks: read([{ name: 'verify', head: 'H2', result: 'passed' }], old), pull: { status: 'unavailable' },
  })
  assert.deepEqual(value(reopened.lifecycle), { state: 'Open', revision: '9' })
  assert.deepEqual(value(reopened.holds), [{ ...pause, active: true }, { ...blocker, active: true }])
  for (const name of ['claim', 'review', 'attempt', 'checks'] as const) assert.deepEqual([reopened[name].status, 'generation' in reopened[name] && reopened[name].generation], ['historical', 'open4'])
  // Its lease would still run for an hour, but it belongs to the earlier opening.
  assert.deepEqual(value(reopened.claim), { state: 'historical', owner: null, lastHolder: 'codex-1', ageMs: MINUTE, expiresMs: noon + 60 * MINUTE })
  assert.deepEqual(value(reopened.review), { state: 'approved', head: 'H2', appliesTo: 'unknown' })
  // The old approval stays old, also when the new opening has the same head.
  assert.deepEqual(value(show({ review: read({ head: 'H2', state: 'approved' }, old) }).review), { state: 'approved', head: 'H2', appliesTo: 'unknown' })
})

test('holds and steps of an earlier opening stop nothing and start nothing now', () => {
  const past = show({ holds: read([pause], old), steps: read([{ id: 's1', needs: [] }], old) })
  assert.deepEqual([past.holds.status, value(past.holds)], ['historical', [{ ...pause, active: false }]])
  assert.deepEqual([past.steps.status, value(past.steps)], ['historical', [{ id: 's1', ready: false, waitsFor: [] }]])
})

test('admission of an earlier opening admits nothing now', () => {
  assert.deepEqual(value(show({ admission: read({ admitted: true, reason: 'Scoped' }, old) }).admission), { admitted: false, reason: 'Scoped' })
  assert.deepEqual(value(show({ admission: read({ admitted: true, reason: 'Scoped' }) }).admission), { admitted: true, reason: 'Scoped' })
})

test('an open ticket without admission says why, and that is no hold', () => {
  const waiting = show({ lifecycle: read({ state: 'Open', revision: '1' }), admission: read({ admitted: false, reason: 'Needs triage' }) })
  assert.deepEqual([value(waiting.admission), value(waiting.holds)], [{ admitted: false, reason: 'Needs triage' }, []])
  assert.deepEqual(value(show({ admission: read({ admitted: 'yes' as unknown as boolean, reason: 'Scoped' }) }).admission), { admitted: false, reason: 'Scoped' })
})

test('the drawer shows real answers of Tickets and Work Claims, and one lost owner leaves the rest', () => {
  // Simulated: the host that asks the owners, its clock and the store behind Work Claims.
  let state: RepositoryState = { leases: new Map(), receipts: new Map() }, now = noon
  const store: ConditionalStore = { transact(_repo, decideNow) { const draft = structuredClone(state), result = decideNow(draft, now); state = draft; return result } }
  const lease = claim({ repoId: 'A', workKey: '42', scopes: ['src'], holder: 'codex-1', op: 'pickup', expectedGeneration: '0', ttlMs: MINUTE, action: 'acquire' }, store)
  assert.ok(typeof lease === 'object')
  const ask = (generation: string, atMs: number): Sources => {
    const step = { id: 'build', prerequisiteCoverage: 'complete' as const, prerequisites: [{ id: '41', delivered: null }], deferred: 'retry later', deferredUntilMs: noon + MINUTE }
    const next = decide({ ref: 'A/42', revision: '8', generation, scope: 'A', atMs, evidence: { complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self',
      ready: true, automatic: true, granted: true, competingOffer: false, labels: ['aiur:paused', 'aiur:blocked'], steps: [step], children: [], prs: [], proof: null } })
    const its = { ...key, generation }, hold = (kind: Hold['kind']) => ({ reason }: { reason: string }): Hold => ({ id: reason, kind, reason, release: 'Remove ' + reason })
    return { lifecycle: read({ state: next.phase === 'closed' ? 'Done' : next.phase === 'open' ? 'Open' : 'Active', revision: '8' }, its, atMs),
      admission: read({ admitted: next.eligible === true, reason: next.reason }, its, atMs), holds: read([...next.pauses.map(hold('paused')), ...next.blockers.map(hold('blocked'))], its, atMs),
      claim: read({ holder: 'codex-1', acquiredMs: noon, expiresMs: lease.expiresAtMs }, its, noon) }
  }
  const early = projectDetail(key, noon, ask(key.generation, noon)) as Detail, late = projectDetail(key, noon + MINUTE, ask(key.generation, noon + MINUTE)) as Detail
  assert.deepEqual([value(early.lifecycle), value(early.admission)], [{ state: 'Active', revision: '8' }, { admitted: false, reason: 'ticket held' }])
  const reasons = (detail: Detail) => (value(detail.holds) as Hold[]).map(({ kind, reason }) => kind + ' ' + reason)
  assert.deepEqual(reasons(early), ['paused aiur:paused', 'blocked aiur:blocked', 'blocked retry later', 'blocked prerequisite:41'])
  // After a minute only the timed wait and the lease are over.
  assert.deepEqual(reasons(late), ['paused aiur:paused', 'blocked aiur:blocked', 'blocked prerequisite:41'])
  assert.deepEqual([early, late].map(detail => (value(detail.claim) as { state: string, owner: string | null })).map(({ state, owner }) => [state, owner]), [['valid', 'codex-1'], ['expired', null]])
  // Tickets does not answer. The claim is still shown.
  const alone = projectDetail(key, noon, { ...ask(key.generation, noon), lifecycle: { status: 'unavailable' }, admission: undefined, holds: { status: 'unavailable' } }) as Detail
  assert.deepEqual([alone.lifecycle.status, alone.admission.status, alone.holds.status, alone.claim], ['unavailable', 'unknown', 'unavailable', early.claim])
})

test('a drawer that still shows the old opening learns that it is stale', () => {
  assert.deepEqual(show({}, old).lifecycle, { status: 'stale' })
})

test('the same number in another project or repository shows nothing of it', () => {
  for (const other of [{ project: 'product' }, { repository: 'B' }, { ticket: '43' }]) {
    const foreign = { ...key, ...other }, all: Record<string, object> = Object.fromEntries(Object.entries({ ...sources, holds: read([pause]) }).map(([name, reading]) => [name, { ...reading, key: foreign }]))
    const detail = projectDetail(key, noon, all as Sources)
    assert.ok(detail !== 'invalid')
    for (const name of Object.keys(all)) assert.deepEqual(detail[name as Name], { status: 'missing' }, name)
    assert.doesNotMatch(JSON.stringify(detail), /codex-1|H2|decision/)
  }
})

test('each hold has its own reason and release, and only a timed wait ends by itself', () => {
  const wait: Hold = { id: 'h3', kind: 'waiting', reason: 'Retry later', release: 'At the given time', untilMs: noon }
  const at = (atMs: number, rows: Hold[]) => (value(show({ holds: read(rows) }, key, atMs).holds) as { active: boolean }[]).map(({ active }) => active)
  assert.deepEqual(at(noon - 1, [pause, blocker, wait]), [true, true, true])
  // A day later on another host.
  assert.deepEqual(at(noon + 25 * 60 * MINUTE, [pause, blocker, wait]), [true, true, false])
  assert.deepEqual(at(noon, [blocker, wait]), [true, false])
  // A ready pull request and a finished step do not release a pause.
  const ready = show({ holds: read([pause]), review: read({ head: 'H2', state: 'approved' }), steps: read([{ id: 's1', needs: [] }]) })
  assert.deepEqual([value(ready.holds), value(ready.steps)], [[{ ...pause, active: true }], [{ id: 's1', ready: true, waitsFor: [] }]])
  // A reader that failed is not a ticket without holds.
  assert.deepEqual([value(show({ holds: read([]) }).holds), show({ holds: { status: 'unavailable' } }).holds], [[], { status: 'unavailable' }])
})

test('a restricted hold is visible without its name, reason or release', () => {
  const secret: Hold = { ...blocker, id: 'secret-id', reason: 'secret reason', release: 'secret release', restricted: true }
  const detail = show({ lifecycle: read({ state: 'Open', revision: '8' }), holds: read([pause, secret]) })
  assert.deepEqual(value(detail.holds), [{ ...pause, active: true }, { kind: 'blocked', active: true, restricted: true }])
  assert.doesNotMatch(JSON.stringify(detail), /secret/)
  // The safer owner sends no words at all. The pause next to it stays visible.
  const bare = show({ holds: read<readonly Hold[]>([pause, { kind: 'blocked', restricted: true }, { kind: 'waiting', untilMs: noon, restricted: true }]) })
  assert.deepEqual(value(bare.holds), [{ ...pause, active: true }, { kind: 'blocked', active: true, restricted: true }, { kind: 'waiting', active: false, restricted: true }])
  // Without that mark the words are missing, so the answer is damaged.
  for (const restricted of [undefined, false, 'yes']) assert.deepEqual(show({ holds: read([pause, { kind: 'blocked', restricted }] as unknown as Hold[]) }).holds, { status: 'unavailable' })
})

test('a waiting step names its producer and milestone, and an unknown result is not a result', () => {
  const need = { producer: 'sound-worker', milestone: 'clip exported', met: true }
  const steps = show({ steps: read([{ id: 'mix', needs: [need, { ...need, milestone: 'clip approved', met: null }] }, { id: 'draw', needs: [need] }]) }).steps
  assert.deepEqual(value(steps), [{ id: 'mix', ready: false, waitsFor: [{ producer: 'sound-worker', milestone: 'clip approved', met: null }] }, { id: 'draw', ready: true, waitsFor: [] }])
  // Only a clear yes or no counts.
  const waits = (met: unknown) => (value(show({ steps: read([{ id: 'mix', needs: [{ ...need, met: met as boolean }] }]) }).steps) as { waitsFor: { met: unknown }[] }[])[0].waitsFor[0].met
  assert.deepEqual([waits('yes'), waits(undefined), waits(false)], [null, null, false])
  assert.ok('checkedAgoMs' in steps)
  assert.equal(steps.checkedAgoMs, 5_000)
})

test('a check or review of another head stays there', () => {
  const pushed = show({ pull: read({ number: 7, head: 'H3' }), review: read({ head: 'H2', state: 'approved' }) })
  assert.equal((value(pushed.review) as { appliesTo: string }).appliesTo, 'otherHead')
  assert.equal((value(pushed.checks) as { appliesTo: string }[])[0].appliesTo, 'otherHead')
  for (const pull of [undefined, { status: 'denied' } as const, read({ number: 7, head: 'H2' }, old)])
    assert.equal((value(show({ pull }).review) as { appliesTo: string }).appliesTo, 'unknown')
})

test('a closed ticket without proof has an unknown delivery', () => {
  const done = (delivered?: boolean | null) => value(show({ lifecycle: read({ state: 'Done', revision: '9', delivered }) }).lifecycle)
  assert.deepEqual([done(), done(null), done(false), done(true)].map(shown => (shown as { delivery: string }).delivery), ['unknown', 'unknown', 'unknown', 'confirmed'])
})

test('only the receipt of the same message and attempt shows that a reply was read', () => {
  const sent = { id: 'm1', attempt: 'a7', worker: 'codex-1', queued: true }, receipt = { message: 'm1', attempt: 'a7', turn: 't9' }
  const delivery = (more: object) => {
    // A later turn of the worker is always there. It proves nothing.
    const detail = show({ replies: read([{ ...sent, ...more }]), progress: read({ attempt: 'a7', turn: 't9', text: 'Running tests' }), history: read({ attempts: ['a6', 'a7'], gap: true }) })
    assert.deepEqual([value(detail.progress), value(detail.history)], [{ attempt: 'a7', turn: 't9', text: 'Running tests' }, { attempts: ['a6', 'a7'], gap: true }])
    return (value(detail.replies) as { delivery: string }[])[0].delivery
  }
  assert.deepEqual([delivery({}), delivery({ queued: false }), delivery({ receipt: null }), delivery({ receipt })], ['queued', 'unknown', 'queued', 'consumed'])
  for (const wrong of [{ message: 'm2' }, { attempt: 'a8' }, { turn: '' }]) assert.equal(delivery({ receipt: { ...receipt, ...wrong } }), 'queued')
  // A history that does not say whether it is whole has a gap.
  assert.deepEqual(value(show({ history: read({ attempts: [], gap: undefined as unknown as boolean }) }).history), { attempts: [], gap: true })
})

test('a current endpoint observation proves delivery but only a matching turn proves consumption', () => {
  const address = { message: 'm1', attempt: 'a7', worker: 'codex-1' }
  const reply = { id: address.message, attempt: address.attempt, worker: address.worker }
  const endpoint = { ...address, observedMs: noon - 5_000 }
  const turn = { message: 'm1', attempt: 'a7', turn: 't9' }
  const states = [
    [{ queued: false }, 'unknown'], [{ queued: true }, 'queued'],
    [{ queued: false, endpoint }, 'delivered'],
    [{ queued: true, endpoint, receipt: { ...turn, message: 'another' } }, 'delivered'],
    [{ queued: false, endpoint, receipt: turn }, 'consumed'],
    [{ queued: false, receipt: turn }, 'consumed'],
  ] as const
  for (const [input, delivery] of states) {
    const section = show({ replies: read([{ ...reply, ...input }]) }).replies
    assert.deepEqual(value(section), [{ ...reply, delivery }])
  }
})

test('endpoint evidence cannot follow a replacement, outlive its reading or cross a ticket opening', () => {
  const reply = { id: 'm1', attempt: 'a7', worker: 'codex-1' }
  const checked = noon - 5_000
  const endpoint = { message: reply.id, attempt: reply.attempt, worker: reply.worker, observedMs: checked }
  const delivery = (row: typeof endpoint, queued: boolean, observedMs: number | null = checked, ticket = key, extra: Sources = {}) => {
    const section = show({ replies: read([{ ...reply, queued, endpoint: row }], ticket, observedMs), ...extra }).replies
    assert('value' in section)
    return section.value[0].delivery
  }
  for (const wrong of [{ message: 'm2' }, { attempt: 'a8' }, { worker: 'replacement' }, { observedMs: checked - 1 }]) {
    assert.equal(delivery({ ...endpoint, ...wrong }, false), 'unknown')
    assert.equal(delivery({ ...endpoint, ...wrong }, true), 'queued')
  }
  for (const observedMs of [noon + 1, -1, 0.5]) assert.equal(delivery({ ...endpoint, observedMs }, true, observedMs), 'queued')
  assert.equal(delivery(endpoint, false, null), 'unknown')
  assert.equal(delivery(endpoint, false, checked, old), 'unknown')
  const recipient = (id: string): Sources => ({ attempt: read({ id, worker: 'replacement', outcome: 'running' }) })
  assert.equal(delivery(endpoint, false, checked, key, recipient('a7')), 'unknown')
  assert.equal(delivery(endpoint, false, checked, key, recipient('a8')), 'delivered')
  const receipt = { message: reply.id, attempt: reply.attempt, turn: 't7' }
  const replies = read([{ ...reply, endpoint, receipt, queued: true }])
  for (const [attempt, expected] of [['a7', 'unknown'], ['a8', 'consumed']]) {
    const section = show({ ...recipient(attempt), replies }).replies
    assert('value' in section)
    assert.equal(section.value[0].delivery, expected)
  }
  assert.deepEqual(show({ replies: { status: 'stale' } }).replies, { status: 'stale' })
})

test('an unusable answer or selection is no evidence, and private fields never pass', () => {
  const bad: [Name, unknown][] = [['lifecycle', { state: 'Paused', revision: '8' }], ['lifecycle', { state: 'Open', revision: '' }], ['attempt', { id: 'a7', worker: '', outcome: 'failed' }],
    ['attempt', { id: 'a7', worker: 'w', outcome: 'ok' }], ['claim', { holder: ' ', acquiredMs: 1, expiresMs: 2 }], ['pull', { number: 1.5, head: 'H' }], ['pull', { number: 1, head: '' }],
    ['checks', [{ name: 'verify', head: 'H2', result: 'green' }]], ['checks', { length: 0 }], ['review', { head: 'H2', state: 'ok' }], ['review', { head: '', state: 'approved' }],
    ['holds', [pause, { ...blocker, reason: '' }]], ['holds', [{ ...pause, kind: 'other' }]], ['holds', [{ ...pause, untilMs: noon }]], ['holds', [{ ...pause, kind: 'waiting', untilMs: NaN }]],
    ['steps', [{ id: 's1', needs: [{ producer: '', milestone: 'm', met: true }] }]], ['steps', [{ id: '', needs: [] }]], ['history', { attempts: [''], gap: false }],
    ['replies', [{ id: 'm1', attempt: '', worker: 'w', queued: true }]], ['progress', { attempt: 'a7', turn: 't1', text: '' }], ['admission', { admitted: true, reason: '' }],
    ['lifecycle', null], ['holds', [null]], ['steps', [{ id: 's1' }]]]
  for (const [name, wrong] of bad) assert.deepEqual(show({ [name]: read(wrong) })[name], { status: 'unavailable' }, JSON.stringify([name, wrong]))
  assert.deepEqual(show({ attempt: { status: 'broken' } as unknown as Sources['attempt'] }).attempt, { status: 'unavailable' })
  assert.deepEqual(show({ attempt: read({ id: 'a7', worker: 'w', outcome: 'failed' }, { ...key, generation: '' }) }).attempt, { status: 'missing' })
  for (const name of Object.keys(key)) assert.equal(projectDetail({ ...key, [name]: ' ' }, noon, sources), 'invalid')
  assert.notEqual(projectDetail(key, 0, sources), 'invalid')
  for (const atMs of [NaN, -1, 1.5]) assert.equal(projectDetail(key, atMs, sources), 'invalid')

  const loud = Object.fromEntries(Object.entries(sources).map(([name, reading]) => {
    const { value } = reading as { value: object }
    return [name, { ...reading, token: 'private', value: Array.isArray(value) ? value.map(row => ({ ...row, token: 'private' })) : { ...value, token: 'private' } }]
  }))
  assert.deepEqual(projectDetail({ ...key, token: 'private' } as TicketKey, noon, loud), show())
})

test('bounded: each source changes only its own section, for every status of every other source', () => {
  // Each source is current, historical, foreign, denied, unavailable or absent. The heads depend on pull, so it is checked above.
  const all: Sources = { ...sources, admission: read({ admitted: true, reason: 'Scoped' }), holds: read([pause]), steps: read([{ id: 's1', needs: [] }]), history: read({ attempts: ['a7'], gap: false }),
    replies: read([{ id: 'm1', attempt: 'a7', worker: 'codex-1', queued: true }]), progress: read({ attempt: 'a7', turn: 't9', text: 'Running tests' }) }
  const forms = [(r: object) => r, (r: object) => ({ ...r, key: old }), (r: object) => ({ ...r, key: { ...key, repository: 'B' } }), () => ({ status: 'denied' }), () => ({ status: 'unavailable' }), () => undefined]
  const statuses = ['current', 'historical', 'missing', 'denied', 'unavailable', 'unknown']
  const free = names.filter(name => name !== 'pull')
  let checked = 0
  for (const name of free) for (const other of free) for (const [i, form] of forms.entries()) for (const [j, otherForm] of forms.entries()) {
    if (name === other) continue
    const detail = projectDetail(key, noon, { ...all, [name]: form(all[name]!), [other]: otherForm(all[other]!) } as Sources)
    assert.ok(detail !== 'invalid')
    const alone = projectDetail(key, noon, { pull: all.pull, [name]: form(all[name]!) } as Sources) as Detail
    assert.deepEqual(detail[name], alone[name], [name, i, other, j].join())
    assert.equal(detail[name].status, name === 'lifecycle' && i === 1 ? 'stale' : statuses[i])
    checked++
  }
  assert.equal(checked, 11 * 10 * 36)
})

test('negative control: a drawer with one merged status loses what the sections keep apart', () => {
  // The direct path: the newest word wins, and a claim holder is the owner.
  const merged = ({ lifecycle, attempt, claim, holds }: Sources) => {
    const word = (reading: Reading<unknown> | undefined, name: string) => reading?.status === 'read' ? (reading.value as Record<string, unknown>)[name] : undefined
    const first = holds?.status === 'read' ? holds.value[0]?.kind : undefined
    return { status: first ?? word(attempt, 'outcome') ?? word(lifecycle, 'state'), owner: word(claim, 'holder') }
  }
  assert.deepEqual(merged(sources), { status: 'failed', owner: 'codex-1' })
  assert.deepEqual(merged({ ...sources, holds: read([pause, blocker]) }).status, 'paused')
  const detail = show({ holds: read([pause, blocker]) })
  assert.deepEqual([(value(detail.lifecycle) as { state: string }).state, (value(detail.holds) as object[]).length, (value(detail.claim) as { owner: null }).owner], ['Active', 2, null])
})
