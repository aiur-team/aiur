import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from '../group-runner/src/attempt.ts'
import { resumeStep, type Ports, type Run } from './instance.ts'
import { advance, type Step } from './graph.ts'
import { reviewRound, type ReviewInput } from './round.ts'

const steps: Step[] = [
  { id: 'code', kind: 'work', by: { id: 'A', family: 'one' }, needs: [], instructions: 'write', retries: 0 },
  { id: 'read', kind: 'review', by: { id: 'B', family: 'two' }, needs: ['code'], reviews: ['code'],
    instructions: 'review', retries: 1, differentFamily: true },
]

function snapshot(head: string, round: number, graph = steps): ReviewInput {
  const available = new Set(['B'])
  const plan = advance({ steps: graph, available })
  assert.ok(!plan.error)
  const { definition } = plan
  const target = {
    scope: 'project', repoId: 'repo', ref: 'work', generation: 'first', claimGeneration: 'claim',
    definition, step: 'read', pull: { id: '8', base: 'B', head }, round, notification: 'notice-' + head, writer: 'A', reviewer: 'B',
  }
  const approved = { target, change: 'patch-' + head, feedback: 'pages-' + head }
  return { steps: graph, available, receipts: [{ step: 'code', by: 'A', definition }],
    approved, current: structuredClone(approved), open: true, ready: true, eligible: true, complete: true, previous: [] }
}

function handoff(input: ReviewInput) {
  const result = reviewRound(input)
  assert.equal(result.status, 'ready')
  return result.handoff
}

const findings = [{ id: 'F1', revision: '1' }, { id: 'F2', revision: '1' }]
const fixed = (id: string, head: string) =>
  ({ id, revision: '1', head, outcome: 'fixed' as const, commit: 'fix-' + id, test: 'green-' + head + id })

function next(head = 'H3') {
  const first = snapshot('H1', 1)
  const prior = { handoff: handoff(first), change: first.approved.change, attempt: 'R1',
    stop: { attempt: 'R1', confirmed: true }, report: { attempt: 'R1', complete: true, findings },
    observed: [{ ...findings[0], publication: 'posted' as const, comment: 'C1', thread: 'T1' },
      { ...findings[1], publication: 'draft' as const }],
    answers: [fixed('F1', head), fixed('F2', head)] }
  const input = snapshot(head, 2)
  return { ...input, previous: [structuredClone(prior)] }
}

test('F2 remains actionable on H2. H3 must account for both H1 findings, including a superseded draft', () => {
  const partial = next('H2')
  partial.previous[0].answers.pop()
  assert.equal(reviewRound(partial).status, 'held')
  const h3 = next()
  const approved = handoff(h3)
  assert.equal(approved.round, 2)
  assert.notEqual(approved.key, h3.previous[0].handoff.key)
  h3.previous[0].answers[0].head = 'H2'
  assert.equal(reviewRound(h3).status, 'held')
})

function held(input: ReviewInput) {
  const result = reviewRound(input)
  assert.equal(result.status, 'held')
  assert.ok(!('handoff' in result))
}

test('a complete, current, independently assigned review of the same ticket and pull is required', () => {
  const input = next()
  for (const change of [{ current: null }, { complete: false }, { open: false }, { ready: false },
    { eligible: false }, { receipts: [] }, { available: new Set<string>() }, { previous: [] }])
    held({ ...input, ...change })

  const { target } = input.approved
  const changed = (patch: Partial<typeof target>) => ({ ...input.approved, target: { ...target, ...patch } })
  for (const patch of [{ scope: 'another' }, { repoId: 'fork' }, { ref: 'other' }, { generation: 'reopened' },
    { claimGeneration: 'reassigned' }, { definition: 'policy' }, { notification: 'replacement' }, { round: 3 },
    { pull: { ...target.pull, base: 'new base' } }, { pull: { ...target.pull, head: 'H4' } }])
    held({ ...input, current: changed(patch) })
  for (const patch of [{ notification: ' ' }, { reviewer: 'A' }, { reviewer: 'C' }, { writer: 'D' },
    { definition: 'wrong' }, { step: 'code' }, { round: 0 }, { round: 2.5 }, { round: Number.MAX_SAFE_INTEGER + 1 }])
    held({ ...input, approved: changed(patch), current: changed(patch) })
  const same = structuredClone(steps)
  same[1].by.family = 'one'
  held(snapshot('H1', 1, same))
  held({ ...input, current: { ...input.approved, feedback: 'late' } })
  held({ ...input, current: { ...input.approved, change: 'new' } })

  // Reopening readiness or changing delivery metadata cannot create a second run.
  const sweep = { ...input, event: 'sweep', received: 12 }
  const webhook = { ...input, event: 'webhook', received: 6 }
  assert.deepEqual(handoff(sweep), handoff(webhook))
  assert.equal(handoff(sweep).notification, target.notification)
  const newGrant = changed({ claimGeneration: 'reauthorized' })
  assert.equal(handoff({ ...input, approved: newGrant, current: newGrant }).key, handoff(input).key)
})

test('a live reviewer, ambiguous post, missing or edited finding and a reply alone all block', () => {
  const input = next(), [old] = input.previous
  const [f1, f2] = old.observed, [a1, a2] = old.answers
  const refused = (patch: Partial<ReviewInput['previous'][number]>) => held({ ...input, previous: [{ ...old, ...patch }] })
  refused({ stop: null })
  refused({ stop: { attempt: 'R1', confirmed: false } })
  refused({ stop: { attempt: 'R0', confirmed: true } })
  refused({ report: null })
  refused({ report: { ...old.report, complete: false } })
  refused({ report: { ...old.report, attempt: 'R0' } })
  refused({ report: { ...old.report, findings: [findings[0]] } })
  refused({ observed: [f1] })
  refused({ observed: undefined })
  refused({ observed: [f1, { ...f2, publication: 'unknown' }] })
  refused({ observed: [f1, { ...f2, publication: 'human' }] })
  refused({ observed: [f1, { ...f2, revision: '2' }] })
  refused({ observed: [f1, f2, { ...f2, revision: '2' }] })
  refused({ observed: [f1, { ...f2, publication: 'posted', comment: 'C1', thread: 'T1' }] })
  refused({ answers: [a1, { ...a2, test: '' }] })
  refused({ answers: [a1, { ...a2, revision: 'old' }] })
  refused({ answers: [a1, a2, { ...a1, head: 'H2' }] })
  const late = { id: 'F3', revision: '1', publication: 'human' as const }
  refused({ observed: [f1, f2, late] })
  const resolved = { ...old, observed: [f2, f1, f2, late], answers: [a2, a1, a1, fixed('F3', 'H3')] }
  assert.deepEqual(handoff({ ...input, previous: [resolved] }), handoff(input))
})

test('a dispute goes to human judgment even without new code. A base-only change cannot count', () => {
  const input = next('H1'), [old] = input.previous
  const disputed = { ...findings[1], head: 'H1', outcome: 'disputed' as const }
  const previous = [{ ...old, answers: [old.answers[0], disputed] }]
  assert.deepEqual(reviewRound({ ...input, previous }), { status: 'human', reason: 'disputed' })
  held(input)
  const h3 = next()
  const adjudicated = { ...findings[1], head: 'H3', outcome: 'adjudicated' as const, decision: 'owner-decision' }
  const answers = [fixed('F1', 'H3'), adjudicated]
  assert.equal(handoff({ ...h3, previous: [{ ...old, answers }] }).round, 2)
  const rebased = { ...h3.approved, change: old.change }
  held({ ...h3, approved: rebased, current: rebased })
})

const dispute = (id: string, head: string) => ({ id, revision: '1', head, outcome: 'disputed' as const })

function withoutNotice(input: ReviewInput): ReviewInput {
  const approved = { ...input.approved, target: { ...input.approved.target, notification: null } }
  return { ...input, approved, current: structuredClone(approved) }
}

test('Tickets withheld the H2 notice for unresolved H1 F2. An authorized F1 dispute still reaches a human', () => {
  const changed = next('H2'), [old] = changed.previous
  const prior = { ...old, answers: [dispute('F1', 'H2')] }
  const input = withoutNotice({ ...changed, previous: [prior] })
  assert.deepEqual(reviewRound(input), { status: 'human', reason: 'disputed' })
  for (const patch of [{ current: null }, { current: changed.current }, { eligible: false }, { complete: false },
    { open: false }, { ready: false }, { receipts: [] }, { available: new Set<string>() }])
    held({ ...input, ...patch })
  for (const patch of [{ claimGeneration: '' }, { reviewer: 'A' }, { notification: ' ' }]) {
    const approved = { ...input.approved, target: { ...input.approved.target, ...patch } }
    held({ ...input, approved, current: approved })
  }
  const missing = { ...input.approved, target: { ...input.approved.target, notification: undefined } }
  // @ts-expect-error A missing field cannot establish that Tickets withheld the notice.
  held({ ...input, approved: missing, current: missing })
  held({ ...input, current: { ...input.approved, feedback: 'late' } })
  held({ ...input, previous: [{ ...prior, stop: null }] })
  held({ ...input, previous: [{ ...prior, report: null }] })
  held({ ...input, previous: [{ ...prior, handoff: { ...old.handoff, notification: '' } }] })
  // @ts-expect-error Only the current target can explicitly lack a notice.
  held({ ...input, previous: [{ ...prior, handoff: { ...old.handoff, notification: null } }] })
})

test('a missing notice never permits a first review or a settled repeat', () => {
  held(withoutNotice(snapshot('H1', 1)))
  const settled = next('H2')
  held(withoutNotice(settled))
  assert.equal(handoff(settled).notification, 'notice-H2')
})

for (const reversed of [false, true]) {
  for (const partial of ['missing', 'stale']) {
    test(`a current dispute still needs a human with a ${partial} fix, F1 observed ${reversed ? 'last' : 'first'}`, () => {
      const input = next(), [prior] = input.previous
      if (reversed) prior.observed.reverse()
      const current = dispute('F1', 'H3'), stale = fixed('F2', 'H2')
      const orders = partial === 'missing' ? [[current]] : [[current, stale], [stale, current]]
      for (const answers of orders) {
        const previous = [{ ...prior, answers }]
        assert.deepEqual(reviewRound({ ...input, previous }), { status: 'human', reason: 'disputed' })
      }
    })
  }

  test(`only authenticated disputes reach a human, F1 observed ${reversed ? 'last' : 'first'}`, () => {
    const input = next(), [prior] = input.previous
    if (reversed) prior.observed.reverse()
    const current = dispute('F1', 'H3')
    for (const answers of [[dispute('F1', 'H2')], [{ ...current, revision: 'old' }],
      [dispute('unknown', 'H3')], [current, dispute('unknown', 'H3')], [current, fixed('F1', 'H3')],
      [current, { ...fixed('F2', 'H3'), test: '' }], [current, dispute('F2', '')]])
      held({ ...input, previous: [{ ...prior, answers }] })
  })
}

for (const round of [1, 2]) test(`a dispute in round ${round} needs a human only with a verified ledger`, () => {
  const first = next(), [prior] = first.previous
  const latest = snapshot('H4', 3)
  const second = { ...prior, handoff: handoff(first), change: first.approved.change, attempt: 'R2',
    report: { attempt: 'R2', complete: true, findings: [findings[1]] }, stop: { attempt: 'R2', confirmed: true },
    observed: [prior.observed[1]] }
  const previous = [
    { ...prior, answers: round === 1 ? [dispute('F1', 'H4'), fixed('F2', 'H4')] : [] },
    { ...second, answers: round === 2 ? [dispute('F2', 'H4')] : [] },
  ]
  assert.deepEqual(reviewRound({ ...latest, previous }), { status: 'human', reason: 'disputed' })
  const blocked = withoutNotice({ ...latest, previous })
  assert.deepEqual(reviewRound(blocked), { status: 'human', reason: 'disputed' })
  held({ ...blocked, previous: [previous[0], { ...previous[1], stop: null }] })
  held({ ...blocked, previous: [{ ...previous[0], stop: null }, previous[1]] })
  held({ ...latest, previous: previous.toReversed() })
  held({ ...latest, previous: [previous[0], { ...previous[1], stop: null }] })
  held({ ...latest, previous: [previous[0], { ...previous[1], observed: [] }] })
  const unknown = { ...findings[1], publication: 'unknown' as const }
  held({ ...latest, previous: [previous[0], { ...previous[1], observed: [unknown] }] })
})

test('a missing or delayed round cannot skip an earlier obligation or mint a duplicate', () => {
  const first = next(), [old] = first.previous
  const latest = snapshot('H4', 3)
  const revised = { ...old, answers: [fixed('F1', 'H4'), fixed('F2', 'H4')] }
  const second = { handoff: handoff(first), attempt: 'R2', change: first.approved.change, stop: { attempt: 'R2', confirmed: true },
    report: { attempt: 'R2', complete: true, findings: [] }, observed: [], answers: [] }
  const previous = [revised, second]
  assert.equal(handoff({ ...latest, previous }).round, 3)
  held({ ...latest, previous: [second] })
  held({ ...latest, previous: [second, revised] })
  held({ ...latest, previous: [revised, revised] })
  held({ ...latest, previous: [old, second] })
  held({ ...first, previous })
  held({ ...first, previous: [{ ...old, handoff: { ...old.handoff, key: 'other' } }] })
  const repeated = { ...second, attempt: 'R1', stop: old.stop, report: { ...second.report, attempt: 'R1' } }
  held({ ...latest, previous: [revised, repeated] })
  const foreign = snapshot('H1', 1)
  foreign.approved.target.scope = 'foreign'
  held({ ...first, previous: [{ ...old, handoff: handoff({ ...foreign, current: foreign.approved }) }] })
})

test('two hosts, a lost save and a restarted consumer offer one new Runner child and admit once', async () => {
  const input = next(), review = handoff(input)
  const writer = { key: 'verified-code-for-H3', deadlineMs: 10, verified: true }
  const old: Run = { id: input.previous[0].handoff.key, version: 2, definition: review.definition, attempts: {
    code: [{ ...writer, key: 'verified-code-for-H1' }], read: [{ ...writer, key: 'original-review' }] } }
  let run: Run = old
  let state: 'unknown' | 'notStarted' | 'verified' = 'unknown'
  const resume = () => {
    const ports: Ports = {
      async load() { return structuredClone(run) },
      async mayStart() { return reviewRound(input).status === 'ready' },
      async lookup(key) { return { key, state } },
      async commit(next, expected) {
        if (expected !== run.version || next.id !== run.id) return false
        run = structuredClone(next)
        if (expected === 0) throw Error('lost after saving')
        return true
      },
    }
    return resumeStep({ steps, step: review.step, available: input.available, nowMs: 20, deadlineMs: 40 }, ports)
  }

  assert.equal((await resume()).status, 'verified')
  run = { id: review.key, version: 0, definition: review.definition, attempts: { code: [writer] } }
  const results = await Promise.all([resume(), resume()])
  assert.deepEqual(results.map(result => result.status).sort(), ['stale', 'start'])
  const [saved] = run.attempts.read
  assert.equal(run.attempts.read.length, 1)
  assert.notEqual(saved.key, old.attempts.read[0].key)
  run = structuredClone(run)
  assert.equal((await resume()).status, 'unknown')
  state = 'notStarted'
  input.eligible = false
  assert.equal((await resume()).status, 'held')
  input.eligible = true
  assert.deepEqual(await resume(), { status: 'start', ...saved })

  const db = new DatabaseSync(':memory:')
  try {
    const scope = { work: review.ref, generation: review.claimGeneration, child: saved.key }
    const intent = { key: saved.key, intentDigest: review.key, coordinated: scope }
    const prior = { key: old.attempts.read[0].key, intentDigest: old.id, coordinated: { ...scope, child: old.attempts.read[0].key } }
    assert.equal(typeof reserveAttempt(prior, db), 'object')
    assert.equal(reserveAttempt({ ...intent, coordinated: prior.coordinated }, db), 'conflict')
    const reservation = reserveAttempt(intent, db)
    assert.ok(typeof reservation === 'object')
    const { attempt } = reservation
    const binding = { attempt, payload: { inputHash: 'review-input', revision: review.pull.head, deadlineMs: saved.deadlineMs, limitRef: 'limit' },
      grant: { ...scope, attempt, owned: true, holdsClear: true, host: true, spend: true } }
    assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: true })
    // A lost admission reply and duplicate deliveries still find the original attempt.
    assert.deepEqual(reserveAttempt(intent, db), reservation)
    assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: false })
  } finally { db.close() }
  state = 'verified'
  assert.equal((await resume()).status, 'verified')
  assert.equal((await resume()).status, 'verified')
  assert.equal(run.attempts.read.length, 1)
  assert.equal(old.version, 2)
})

test('bounded model: only the last of five independent events permits an H3 review, in every order', () => {
  const input = next(), [old] = input.previous
  const events = ['report', 'stop', 'post', 'F1', 'F2']
  const keys = new Set<string>()
  let checked = 0, allowed = 0, caught = 0
  function visit(prefix: string[]) {
    const got = new Set(prefix)
    const observed = old.observed.map(row => row.id === 'F1' && !got.has('post')
      ? { ...row, publication: 'unknown' as const } : row)
    const prior = { ...old, report: got.has('report') ? old.report : null, stop: got.has('stop') ? old.stop : null,
      observed, answers: old.answers.filter(row => got.has(row.id)) }
    const result = reviewRound({ ...input, previous: [prior] })
    const expected = got.size === events.length
    assert.equal(result.status, expected ? 'ready' : 'held', prefix.join(','))
    checked++
    if (result.status === 'ready') { allowed++; keys.add(result.handoff.key) }
    // Negative control: forgetting F2 would admit a partial response.
    if (!expected && events.every(event => event === 'F2' || got.has(event))) caught++
    for (const event of events) if (!got.has(event)) visit([...prefix, event])
  }
  visit([])
  assert.deepEqual({ checked, allowed, caught, runs: keys.size }, { checked: 326, allowed: 120, caught: 24, runs: 1 })
})

test('the round rechecks the source at commit and persists the retry debit with the replacement', async () => {
  const input = next(), review = handoff(input)
  let run: Run = { id: review.key, version: 0, definition: review.definition, attempts: {
    code: [{ key: 'writer-H3', deadlineMs: 10, verified: true }] } }
  const resume = () => resumeStep({ steps, available: input.available, step: review.step, nowMs: 20, deadlineMs: 40 }, {
    async load() { return structuredClone(run) },
    async mayStart() { return true },
    async lookup(key) { return { key, state: 'failed', retryable: true, evidence: 'failure-' + run.version } },
    async commit(next, expected) {
      const fresh = reviewRound(input)
      if (expected !== run.version || fresh.status !== 'ready' || fresh.handoff.key !== next.id) return false
      run = next
      if (run.version === 2) throw Error('lost replacement reply')
      return true
    },
  })
  assert.equal((await resume()).status, 'start')
  input.current = null
  assert.equal((await resume()).status, 'stale')
  assert.equal(run.version, 1)
  input.current = input.approved
  assert.equal((await resume()).status, 'start')
  run = structuredClone(run)
  const [initial, replacement] = run.attempts.read
  assert.equal(initial.failure, 'failure-1')
  assert.notEqual(initial.key, replacement.key)
  assert.deepEqual(await resume(), { status: 'failed', reason: 'noRetries' })
  assert.deepEqual(await resume(), { status: 'failed', reason: 'noRetries' })
  assert.equal(run.attempts.read.length, 2)
})
